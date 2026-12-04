package app.sleepnudge;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;
import android.util.Log;
import java.time.LocalTime;
import java.time.ZonedDateTime;

/** Settings plus scheduling of the nightly bedtime alarm. */
final class Night {
    static final String ACTION_BEDTIME = "app.sleepnudge.BEDTIME";

    private Night() {}

    static SharedPreferences prefs(Context c) {
        return c.getSharedPreferences("sleep", Context.MODE_PRIVATE);
    }

    static int bedtime(Context c) { return prefs(c).getInt("bedtime", 30); }

    static boolean enabled(Context c) { return prefs(c).getBoolean("enabled", false); }

    static boolean inWindow(Context c) {
        LocalTime t = LocalTime.now();
        return enabled(c) && SleepLog.inWindow(t.getHour() * 60 + t.getMinute(), bedtime(c));
    }

    /** Idempotent: (re)schedules tomorrow's alarm and starts/stops the service to match the current time. */
    static void apply(Context c) {
        AlarmManager am = c.getSystemService(AlarmManager.class);
        PendingIntent pi = PendingIntent.getBroadcast(c, 0,
                new Intent(c, AlarmReceiver.class).setAction(ACTION_BEDTIME),
                PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        Intent svc = new Intent(c, NightService.class);
        if (!enabled(c)) {
            am.cancel(pi);
            c.stopService(svc);
            return;
        }
        int b = bedtime(c);
        ZonedDateTime now = ZonedDateTime.now();
        ZonedDateTime next = now.withHour(b / 60).withMinute(b % 60).withSecond(0).withNano(0);
        if (!next.isAfter(now)) next = next.plusDays(1);
        long at = next.toInstant().toEpochMilli();
        if (Build.VERSION.SDK_INT < 31 || am.canScheduleExactAlarms()) {
            am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi);
        } else {
            am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi);
        }
        if (!inWindow(c)) {
            c.stopService(svc);
            return;
        }
        try {
            c.startForegroundService(svc);
        } catch (RuntimeException e) {
            // Android 12+ can refuse a background start (e.g. inexact alarm); the next app open or exact alarm retries.
            Log.w("SleepNudge", "could not start bedtime service", e);
        }
    }
}
