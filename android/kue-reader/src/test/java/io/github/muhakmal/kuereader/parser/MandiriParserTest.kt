package io.github.muhakmal.kuereader.parser

import android.nfc.TagLostException
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** A Mandiri e-money card as a fake: the commands it answers and what it sent back. */
class MandiriParserTest {

    private class FakeCard(private val answers: Map<String, String>) : ApduChannel {
        val sent = mutableListOf<String>()
        override fun transceive(command: ByteArray): ByteArray {
            val c = command.toHexString()
            sent.add(c)
            val a = answers[c] ?: "6A82"
            return a.replace(" ", "").chunked(2).map { it.toInt(16).toByte() }.toByteArray()
        }
    }

    // What a real card answered: the standard AID is missing, the fallback one selects, balance 59.203.
    private val base = mapOf(
        "00A40400080000000000000001" + "00" to "9000",
        "00B2010400" to "9000",
        "00B500000A" to "43E70000 051226 130731 9000",
    )

    @Test
    fun readsTheLogFromSfi4Records() {
        val card = FakeCard(base + mapOf(
            // Payment of 10.000 on 05/12/2026 13:07:31, balance after 59.203.
            "00B2012400" to "051226 130731 0000 10270000 43E70000 01020304 9000",
            // Top up of 50.000 on 01/12/2026 08:00:00.
            "00B2022400" to "011226 080000 6400 50C30000 53D00100 0A0B0C0D 9000",
            "00B2032400" to "6A83",
        ))
        val r = MandiriParser().parseChannel(card, "AABBCCDD", StringBuilder())!!

        assertEquals("Mandiri e-money", r.cardName)
        assertEquals(59_203.0, r.balance, 0.0)

        val (pay, top) = r.transactionHistory
        assertEquals("Payment", pay.type)
        assertEquals(10_000.0, pay.amount, 0.0)
        assertEquals("05/12/2026 13:07:31", pay.date)
        assertEquals("01020304", pay.terminalId)

        assertEquals("Top Up", top.type)
        assertEquals(50_000.0, top.amount, 0.0)
        assertEquals("01/12/2026 08:00:00", top.date)
        assertEquals(2, r.transactionHistory.size)
        assertTrue("SFI 8 is not tried once SFI 4 has the log", card.sent.none { it.endsWith("4400") && it.startsWith("00B201") })
    }

    @Test
    fun skipsRecordsThatAreNotDates() {
        val card = FakeCard(base + mapOf(
            "00B2012400" to "FFFFFFFFFFFF 0000 10270000 43E70000 01020304 9000",
            "00B2022400" to "991399 250000 0000 10270000 43E70000 01020304 9000",
        ))
        val r = MandiriParser().parseChannel(card, "", StringBuilder())!!
        assertEquals(emptyList<Any>(), r.transactionHistory)
    }

    @Test
    fun withNoLogStillShowsTheBalanceAndTriesEveryCommand() {
        val card = FakeCard(base + mapOf("00D1000000" to "6D00"))
        val r = MandiriParser().parseChannel(card, "", StringBuilder())!!
        assertEquals(59_203.0, r.balance, 0.0)
        assertEquals(emptyList<Any>(), r.transactionHistory)
        assertTrue(card.sent.containsAll(listOf("00B300003F", "00B2012400", "00B2014400", "00D1000000", "00B7000010")))
    }

    @Test
    fun readsTheBalanceFromRecord1LittleEndian() {
        val card = FakeCard(base + mapOf("00B2010400" to "051226 130731 0000 10270000 43E70000 01020304 9000"))
        val r = MandiriParser().parseChannel(card, "", StringBuilder())!!
        assertEquals(59_203.0, r.balance, 0.0)
        assertFalse("00B5 is not needed", card.sent.contains("00B500000A"))
    }

    @Test
    fun fallsBackTo00B5WhenRecord1IsNotABalance() {
        val card = FakeCard(base + mapOf("00B2010400" to "051226 130731 0000 10270000 FFFFFF7F 01020304 9000"))
        val r = MandiriParser().parseChannel(card, "", StringBuilder())!!
        assertTrue(r.balanceKnown)
        assertEquals(59_203.0, r.balance, 0.0)
    }

    @Test(expected = TagLostException::class)
    fun aCardTakenAwayMidReadIsNotACompleteHistory() {
        val answers = base + mapOf("00B2012400" to "051226 130731 0000 10270000 43E70000 01020304 9000")
        val card = ApduChannel { cmd ->
            val c = cmd.toHexString()
            if (c == "00B2022400") throw TagLostException("Tag was lost.")
            (answers[c] ?: "6A82").replace(" ", "").chunked(2).map { it.toInt(16).toByte() }.toByteArray()
        }
        MandiriParser().parseChannel(card, "", StringBuilder())
    }
}
