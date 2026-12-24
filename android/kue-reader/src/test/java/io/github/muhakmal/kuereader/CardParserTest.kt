package io.github.muhakmal.kuereader

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Test

class CardParserTest {

    private fun bytes(h: String) = h.replace(" ", "").chunked(2).map { it.toInt(16).toByte() }.toByteArray()

    @Test
    fun masksTheMandiriCardInfoAndRemembersTheNumber() {
        val found = mutableSetOf<String>()
        val out = CardParser.maskResponse(bytes("00B300003F"), bytes("6032981234567890 0102 9000"), found)
        assertEquals("x".repeat(20) + "9000", out)
        assertEquals(setOf("6032981234567890"), found)
        assertEquals("Rec1 xxxxxxxxxxxxxxxx", CardParser.redact("Rec1 6032981234567890", found))
    }

    @Test
    fun masksTheCepasNumberWhateverTheLeAndLeavesLogRecords() {
        val purse = "0701009A4C000000 7546990012345678 " + "00".repeat(8)
        for (cmd in listOf("90320300", "9032030000", "9032030020")) {
            val found = mutableSetOf<String>()
            val out = CardParser.maskResponse(bytes(cmd), bytes(purse + "9000"), found)
            assertFalse(out.contains("7546990012345678"))
            assertEquals(setOf("7546990012345678"), found)
        }
        val rec = "01FFC5683BF9706B00009A4C12240040" + "9000"
        assertEquals(rec, CardParser.maskResponse(bytes("90320300010000"), bytes(rec), mutableSetOf()))
    }
}
