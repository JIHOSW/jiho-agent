package app.sleepnudge;

import static org.junit.Assert.*;

import java.time.LocalDateTime;
import java.util.Arrays;
import java.util.Collections;
import org.junit.Test;

public class SleepLogTest {
    @Test public void windowCrossingMidnight() {
        int bed = 23 * 60;
        assertTrue(SleepLog.inWindow(23 * 60, bed));
        assertTrue(SleepLog.inWindow(2 * 60, bed));
        assertFalse(SleepLog.inWindow(6 * 60, bed));
        assertFalse(SleepLog.inWindow(22 * 60 + 59, bed));
    }

    @Test public void windowAfterMidnight() {
        int bed = 30;
        assertTrue(SleepLog.inWindow(30, bed));
        assertTrue(SleepLog.inWindow(5 * 60 + 59, bed));
        assertFalse(SleepLog.inWindow(29, bed));
        assertFalse(SleepLog.inWindow(23 * 60, bed));
    }

    @Test public void earlyMorningCountsAsPreviousNightAndLastTapWins() {
        String log = SleepLog.record("", LocalDateTime.of(2026, 12, 4, 0, 40));
        log = SleepLog.record(log, LocalDateTime.of(2026, 12, 4, 1, 15));
        assertEquals("2026-12-03=01:15", log);
    }

    @Test public void keepsOnlyRecentNights() {
        String log = "";
        for (int d = 1; d <= 20; d++) log = SleepLog.record(log, LocalDateTime.of(2026, 11, d, 23, 0));
        assertEquals(SleepLog.KEEP_NIGHTS, SleepLog.parse(log).size());
        assertEquals("2026-11-07", SleepLog.parse(log).firstKey());
    }

    @Test public void averageAcrossMidnight() {
        assertEquals("00:30", SleepLog.average(Arrays.asList("23:30", "01:30")));
        assertNull(SleepLog.average(Collections.emptyList()));
    }

    @Test public void parseSkipsGarbage() {
        assertEquals(1, SleepLog.parse("bad;2026-12-01=01:00;x=yy").size());
    }
}
