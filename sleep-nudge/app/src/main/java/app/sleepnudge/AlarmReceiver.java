package app.sleepnudge;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.os.PowerManager;

/** Bedtime alarm, reboot and app update all just re-apply the schedule. */
public class AlarmReceiver extends BroadcastReceiver {
    @Override public void onReceive(Context c, Intent i) {
        String a = i.getAction();
        if (!Night.ACTION_BEDTIME.equals(a) && !Intent.ACTION_BOOT_COMPLETED.equals(a)
                && !Intent.ACTION_MY_PACKAGE_REPLACED.equals(a)) return;
        Night.apply(c);
        // at bedtime, if the user is already on the phone there is no unlock to catch, so open the nudge now;
        // a dark screen means they may be asleep, so leave it for the next unlock
        if (Night.ACTION_BEDTIME.equals(a) && Night.inWindow(c)
                && c.getSystemService(PowerManager.class).isInteractive()) {
            NightService.nudge(c);
        }
    }
}
