package app.sleepnudge;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.Collection;
import java.util.Locale;
import java.util.Map;
import java.util.TreeMap;

/** Pure logic (no Android types) so it can be unit tested on the JVM. */
final class SleepLog {
    // shortcut: the nudge window always ends at 06:00; make it a setting if users ask
    static final int WINDOW_END = 6 * 60;
    static final int KEEP_NIGHTS = 14;

    private SleepLog() {}

    /** Minutes since midnight: is `now` inside [bedtime, 06:00)? Handles windows that cross midnight. */
    static boolean inWindow(int now, int bedtime) {
        return bedtime < WINDOW_END
                ? now >= bedtime && now < WINDOW_END
                : now >= bedtime || now < WINDOW_END;
    }

    /** Records a sleep time; a time before noon belongs to the previous night, and the last tap of a night wins. */
    static String record(String log, LocalDateTime t) {
        TreeMap<String, String> nights = parse(log);
        LocalDate night = t.getHour() < 12 ? t.toLocalDate().minusDays(1) : t.toLocalDate();
        nights.put(night.toString(), String.format(Locale.ROOT, "%02d:%02d", t.getHour(), t.getMinute()));
        while (nights.size() > KEEP_NIGHTS) nights.pollFirstEntry();
        StringBuilder sb = new StringBuilder();
        for (Map.Entry<String, String> e : nights.entrySet()) {
            if (sb.length() > 0) sb.append(';');
            sb.append(e.getKey()).append('=').append(e.getValue());
        }
        return sb.toString();
    }

    /** Night date (yyyy-MM-dd) -> "HH:mm", oldest first. Malformed entries are skipped. */
    static TreeMap<String, String> parse(String log) {
        TreeMap<String, String> nights = new TreeMap<>();
        if (log == null || log.isEmpty()) return nights;
        for (String entry : log.split(";")) {
            String[] kv = entry.split("=");
            if (kv.length == 2 && kv[1].matches("\\d{2}:\\d{2}")) nights.put(kv[0], kv[1]);
        }
        return nights;
    }

    /** Average clock time, counted from noon so 23:30 and 01:30 average to 00:30. Null when empty. */
    static String average(Collection<String> times) {
        if (times.isEmpty()) return null;
        long sum = 0;
        for (String t : times) {
            int m = Integer.parseInt(t.substring(0, 2)) * 60 + Integer.parseInt(t.substring(3));
            sum += (m - 720 + 1440) % 1440;
        }
        int avg = (int) ((sum / times.size() + 720) % 1440);
        return String.format(Locale.ROOT, "%02d:%02d", avg / 60, avg % 60);
    }
}
