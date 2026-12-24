package io.github.muhakmal.kuereader.parser

import android.nfc.Tag
import android.nfc.tech.IsoDep
import android.util.Log
import io.github.muhakmal.kuereader.CardParser
import io.github.muhakmal.kuereader.model.CardData
import io.github.muhakmal.kuereader.model.Transaction
import io.github.muhakmal.kuereader.util.TxDates
import java.nio.ByteBuffer
import java.nio.ByteOrder

class MandiriParser : EmoneyParser {

    private companion object {
        const val MAX_LOG_RECORDS = 32
        // Mandiri keeps the last 20 transactions on newer cards, 10 on older ones.
        const val MAX_SFI_RECORDS = 20
        val TOP_UP_TYPES = setOf(100, 256, 336)
    }

    private val STANDARD_AID = byteArrayOf(0xA0.toByte(), 0x00, 0x00, 0x00, 0x18, 0x30, 0x00, 0x01)
    private val FALLBACK_AID = byteArrayOf(0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x01)

    override fun canHandle(tag: Tag): Boolean {
        return tag.techList.contains(IsoDep::class.java.name)
    }

    override fun parse(tag: Tag, logBuilder: StringBuilder): CardData? {
        val isoDep = CardParser.getSharedIsoDep(tag) ?: return null
        return parseChannel(isoDep.asChannel(), tag.id.toHexString(), logBuilder)
    }

    internal fun parseChannel(channel: ApduChannel, rawId: String, logBuilder: StringBuilder): CardData? {
        try {
            if (!selectApplet(channel, STANDARD_AID) && !selectApplet(channel, FALLBACK_AID)) {
                return null
            }

            logBuilder.append("Detected: Mandiri e-money\n")
            Log.d("MandiriParser", "Reading Mandiri e-money...")

            val balance = readBalance(channel, logBuilder)
            val history = readHistory(channel, logBuilder)

            return CardData(
                cardName = "Mandiri e-money",
                balance = balance ?: 0.0,
                transactionHistory = history,
                rawId = rawId,
                debugLog = logBuilder.toString(),
                balanceKnown = balance != null
            )

        } catch (e: Exception) {
            e.rethrowIfLost()
            logBuilder.append("MandiriParser Error: ${e.message}\n")
        }
        return null
    }

    private fun readBalance(channel: ApduChannel, log: StringBuilder): Double? {
        try {
            // Get Balance from Record 1 (SFI 4)
            val cmdBalRecord = byteArrayOf(0x00, 0xB2.toByte(), 0x01, 0x04, 0x00)
            val resp = channel.transceive(cmdBalRecord)
            log.append("Mandiri Rec1 Resp: ${resp.toHexString()}\n")

            // Changed for Jatahin: the record is a log entry, little-endian like the rest of the log (balance after
            // at bytes 12..15). A value outside what a card can hold means the layout is different: ask 00B5.
            if (resp.isSuccess() && resp.payload().size >= 16) {
                val bal = le(resp, 12, 4).toDouble()
                if (bal <= CardParser.MAX_PLAUSIBLE_BALANCE) return bal
                log.append("Rec1 balance not plausible: $bal\n")
            }

            log.append("Rec1 failed, trying 00B5...\n")
            val cmdBalDirect = byteArrayOf(0x00, 0xB5.toByte(), 0x00, 0x00, 0x0A)
            val respDirect = channel.transceive(cmdBalDirect)
            log.append("Mandiri 00B5 Resp: ${respDirect.toHexString()}\n")
            if (respDirect.isSuccess() && respDirect.payload().size >= 4) {
                return ByteBuffer.wrap(respDirect.sliceArray(0..3)).order(ByteOrder.LITTLE_ENDIAN).int.toDouble()
            }
        } catch (e: Exception) {
            e.rethrowIfLost()
            log.append("Mandiri Bal Err: ${e.message}\n")
        }
        return null
    }

    private fun readHistory(channel: ApduChannel, log: StringBuilder): List<Transaction> {
        val history = mutableListOf<Transaction>()
        try {
            // Card info (card number). Read only for the raw data view.
            channel.transceive(hex("00B300003F"))

            // Newer cards keep the log as records in SFI 4 (P2 24) or SFI 8 (P2 44).
            for (p2 in intArrayOf(0x24, 0x44)) {
                for (rec in 1..MAX_SFI_RECORDS) {
                    val resp = channel.transceive(byteArrayOf(0x00, 0xB2.toByte(), rec.toByte(), p2.toByte(), 0x00))
                    if (!resp.isSuccess()) break
                    val data = resp.payload()
                    if (data.isEmpty()) break
                    sfiRecord(data)?.let { history.add(it) }
                }
                if (history.isNotEmpty()) {
                    log.append("Mandiri log: ${history.size} catatan dari P2 %02X\n".format(p2))
                    return history
                }
            }

            // Older cards: 00 D1 returns 24-byte records.
            val newLogBuilder = StringBuilder()
            for (i in 0 until MAX_LOG_RECORDS) {
                val resp = channel.transceive(byteArrayOf(0x00, 0xD1.toByte(), i.toByte(), 0x00, 0x00))
                if (!resp.isSuccess()) break
                val data = resp.payload()
                if (data.isEmpty() || data.all { it == 0.toByte() }) break
                newLogBuilder.append(data.toHexString())
            }
            val newLogStr = newLogBuilder.toString()
            if (newLogStr.isNotEmpty() && newLogStr.length % 48 == 0) {
                for (j in 0 until newLogStr.length step 48) {
                    d1Record(newLogStr.substring(j, j + 48))?.let { history.add(it) }
                }
            }
            if (history.isNotEmpty()) return history.distinctBy { "${it.date}_${it.amount}" }

            // Last try, logged for the raw data view: a 16-byte log entry.
            channel.transceive(hex("00B7000010"))
        } catch (e: Exception) {
            e.rethrowIfLost()
            log.append("Mandiri Hist Err: ${e.message}\n")
        }
        return history
    }

    /** date DDMMYY, time HHMMSS (BCD), type LE 2, amount LE 4, balance after LE 4, terminal 4. */
    internal fun sfiRecord(d: ByteArray): Transaction? {
        if (d.size < 20) return null
        val raw = d.sliceArray(0 until 6).toHexString()
        if (raw == "000000000000" || raw == "FFFFFFFFFFFF") return null
        val date = parseDate(raw.substring(0, 6), raw.substring(6, 12)) ?: return null
        val type = le(d, 6, 2).toInt()
        val amount = le(d, 8, 4)
        if (amount <= 0) return null
        return Transaction(
            TxDates.format(date), amount.toDouble(),
            if (type in TOP_UP_TYPES) "Top Up" else "Payment",
            terminalId = d.sliceArray(16 until 20).toHexString()
        )
    }

    private fun d1Record(record: String): Transaction? {
        val dateObj = parseDate(record.substring(0, 6), record.substring(6, 12)) ?: return null
        val terminalIdHex = record.substring(14, 28)
        val ascii = try {
            String(terminalIdHex.chunked(2).map { it.toInt(16).toByte() }.toByteArray(), Charsets.US_ASCII)
                .replace(Regex("[^\\x20-\\x7E]"), "").trim()
        } catch (_: Exception) { "" }
        val location = if (ascii.length >= 3) ascii else terminalIdHex
        val isTopUp = (record.substring(28, 32).toIntOrNull() ?: 0) == 100
        val amount = reverseHex(record.substring(32, 40)).toLongOrNull(16)?.toDouble() ?: 0.0
        return Transaction(
            TxDates.format(dateObj), amount, if (isTopUp) "Top Up" else "Payment",
            location.takeIf { it.isNotBlank() }, terminalIdHex
        )
    }

    private fun le(d: ByteArray, at: Int, n: Int): Long {
        var v = 0L
        for (i in 0 until n) v = v or ((d[at + i].toLong() and 0xFF) shl (8 * i))
        return v
    }

    private fun hex(s: String) = s.chunked(2).map { it.toInt(16).toByte() }.toByteArray()

    private fun parseDate(dateHex: String, timeHex: String): java.util.Date? {
        try {
            val d = Integer.parseInt(dateHex.substring(0, 2), 10)
            val m = Integer.parseInt(dateHex.substring(2, 4), 10) - 1
            val y = Integer.parseInt(dateHex.substring(4, 6), 10) + 2000

            val h = Integer.parseInt(timeHex.substring(0, 2), 10)
            val min = Integer.parseInt(timeHex.substring(2, 4), 10)
            val s = Integer.parseInt(timeHex.substring(4, 6), 10)
            if (d !in 1..31 || m !in 0..11 || h > 23 || min > 59 || s > 59) return null

            val cal = java.util.Calendar.getInstance(TxDates.JAKARTA)
            cal.set(y, m, d, h, min, s)
            cal.set(java.util.Calendar.MILLISECOND, 0)
            return cal.time
        } catch (e: Exception) {
            return null
        }
    }

    private fun reverseHex(hex: String): String {
        val reversed = java.lang.StringBuilder()
        for (i in hex.length - 2 downTo 0 step 2) {
            reversed.append(hex.substring(i, i + 2))
        }
        return reversed.toString()
    }
}
