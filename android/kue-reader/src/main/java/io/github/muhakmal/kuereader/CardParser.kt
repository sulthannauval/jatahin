package io.github.muhakmal.kuereader

import android.nfc.Tag
import android.nfc.tech.IsoDep
import android.nfc.tech.NfcA
import android.nfc.tech.NfcB
import android.util.Log
import io.github.muhakmal.kuereader.model.CardData
import io.github.muhakmal.kuereader.parser.*

object CardParser {

    private val defaultParsers: List<EmoneyParser> = listOf(
        FelicaParser(),
        MandiriParser(),
        TapCashParser(),
        BrizziParser(),
        FlazzParser(),
        JakCardParser(),
        MifareLegacyParser()
    )

    private val customParsers = mutableListOf<EmoneyParser>()

    /** Register a custom card parser at runtime. */
    fun registerParser(parser: EmoneyParser) {
        customParsers.add(parser)
    }

    private var sharedIsoDep: IsoDep? = null
    private var currentTag: Tag? = null

    fun getSharedIsoDep(tag: Tag): IsoDep? {
        if (currentTag != tag || sharedIsoDep?.isConnected != true) {
            sharedIsoDep = IsoDep.get(tag)
            try {
                if (sharedIsoDep?.isConnected == false) {
                    sharedIsoDep?.connect()
                }
            } catch (e: Exception) {
                Log.d("CardParser", "Shared IsoDep connect error: ${e.message}")
            }
            sharedIsoDep?.timeout = 5000
            currentTag = tag
        }
        return sharedIsoDep
    }

    private fun closeSharedIsoDep() {
        try { sharedIsoDep?.close() } catch (_: Exception) {}
        sharedIsoDep = null
        currentTag = null
    }

    /** Changed for Jatahin: the APDU trace of the read in progress, appended to the outcome's log. */
    private var traceLog: StringBuilder? = null

    /** Card numbers seen in the read in progress, hex. They are masked wherever they show up in the log. */
    private val cardNumbers = mutableSetOf<String>()

    internal fun trace(cmd: ByteArray, resp: ByteArray?, error: String?) {
        val t = traceLog ?: return
        t.append("> ").append(cmd.toHexString()).append('\n')
        if (resp == null) t.append("< error: ").append(error).append('\n')
        else t.append("< ").append(maskResponse(cmd, resp, cardNumbers)).append('\n')
    }

    /**
     * Keeps card numbers out of the trace:
     * - Mandiri 00 B3 answers the card info, which starts with the card number. Its payload is masked whole.
     * - A CEPAS purse (90 32 without a record offset) carries the card number (CAN) in bytes 8..15.
     * Each number found is also added to [found], so it is masked anywhere else it appears.
     */
    internal fun maskResponse(cmd: ByteArray, resp: ByteArray, found: MutableSet<String>): String {
        val hex = resp.toHexString()
        if (hex.length <= 4 || cmd.size < 4) return hex
        val body = hex.dropLast(4)
        val sw = hex.takeLast(4)
        if (cmd[0] == 0x00.toByte() && cmd[1] == 0xB3.toByte()) {
            remember(body.take(16), found)
            return "x".repeat(body.length) + sw
        }
        val purseRead = cmd[0] == 0x90.toByte() && cmd[1] == 0x32.toByte() && (cmd.size <= 5 || cmd[4] == 0x00.toByte())
        if (purseRead && body.length >= 32) {
            remember(body.substring(16, 32), found)
            return body.substring(0, 16) + "x".repeat(16) + body.substring(32) + sw
        }
        return hex
    }

    private fun remember(number: String, found: MutableSet<String>) {
        if (number.length >= 8 && number.any { it != '0' } && number.any { it != 'F' }) found.add(number)
    }

    /** [text] with every number in [numbers] replaced by x's. */
    internal fun redact(text: String, numbers: Set<String>): String =
        numbers.fold(text) { acc, n -> acc.replace(n, "x".repeat(n.length), ignoreCase = true) }

    private fun describe(tag: Tag): String = buildString {
        append("UID length: ${tag.id.size}\n")
        NfcA.get(tag)?.let { append("NfcA ATQA ${it.atqa.toHexString()} SAK ${"%02X".format(it.sak)}\n") }
        NfcB.get(tag)?.let { append("NfcB app ${it.applicationData.toHexString()} proto ${it.protocolInfo.toHexString()}\n") }
        IsoDep.get(tag)?.let {
            append("IsoDep hist ${it.historicalBytes?.toHexString() ?: "-"} hiLayer ${it.hiLayerResponse?.toHexString() ?: "-"}\n")
        }
    }

    internal const val MAX_PLAUSIBLE_BALANCE = 20_000_000.0

    /**
     * Detailed read outcome containing the card data (if recognized), detected tech list,
     * and APDU diagnostic log.
     */
    data class Outcome(val card: CardData?, val techList: List<String>, val log: String)

    /**
     * Reads card balance and transaction history.
     * Returns null if no parser recognizes the card.
     */
    fun parse(tag: Tag): CardData? = parseDetailed(tag).card

    @Synchronized
    fun parseDetailed(tag: Tag): Outcome {
        val techList = tag.techList.map { it.substringAfterLast(".") }
        val sb = StringBuilder()
        val trace = StringBuilder()
        traceLog = trace
        cardNumbers.clear()
        try {
            sb.append("Tech: ${techList.joinToString()}\n")
            sb.append(describe(tag))
            Log.d("CardParser", "Tag Discovered: ${techList.joinToString()}")

            val allParsers = customParsers + defaultParsers

            for (parser in allParsers) {
                if (parser is MifareLegacyParser && sharedIsoDep?.isConnected == true) {
                    try { sharedIsoDep?.close() } catch (_: Exception) {}
                }
                if (parser.canHandle(tag)) {
                    val result = parser.parse(tag, sb)
                    if (result != null) {
                        Log.d("CardParser", "Final Result: ${result.cardName}")
                        return Outcome(sanityCheck(result), techList, withTrace(sb, trace))
                    }
                }
            }

            Log.d("CardParser", "Final Result: Card unrecognized")
            return Outcome(null, techList, withTrace(sb, trace))
        } finally {
            traceLog = null
            cardNumbers.clear()
            closeSharedIsoDep()
        }
    }

    private fun withTrace(sb: StringBuilder, trace: StringBuilder): String =
        redact(if (trace.isEmpty()) sb.toString() else sb.toString() + "\nAPDU:\n" + trace, cardNumbers)

    internal fun sanityCheck(card: CardData): CardData =
        if (card.balanceKnown && (card.balance < 0 || card.balance > MAX_PLAUSIBLE_BALANCE)) {
            card.copy(
                balanceKnown = false,
                debugLog = card.debugLog + "\nBalance outside plausible limits: ${card.balance}"
            )
        } else card
}
