package io.github.muhakmal.kuereader.parser

import io.github.muhakmal.kuereader.util.TxDates
import org.junit.Assert.assertEquals
import org.junit.Test

class FelicaParserTest {

    private fun at(s: String) = java.util.Date(TxDates.parse(s)!!)

    @Test
    fun historyAmountsAreTheChangeBetweenBalances() {
        // Newest first: 1.200 after a 300 ride, 1.500 after a 1.000 top up, 500 to start from.
        val rows = FelicaParser().historyFromBalances(listOf(
            at("03/12/2026 00:00:00") to 1_200,
            at("02/12/2026 00:00:00") to 1_500,
            at("01/12/2026 00:00:00") to 500,
        ))
        assertEquals(2, rows.size)
        assertEquals("Payment", rows[0].type)
        assertEquals(300.0, rows[0].amount, 0.0)
        assertEquals("03/12/2026 00:00:00", rows[0].date)
        assertEquals("Top Up", rows[1].type)
        assertEquals(1_000.0, rows[1].amount, 0.0)
    }
}
