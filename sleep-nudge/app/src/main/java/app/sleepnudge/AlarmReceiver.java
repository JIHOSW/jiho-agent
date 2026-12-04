package app.sleepnudge;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** Bedtime alarm, reboot and app update all just re-apply the schedule. */
public class AlarmReceiver extends BroadcastReceiver {
    @Override public void onReceive(Context c, Intent i) {
        String a = i.getAction();
        if (!Night.ACTION_BEDTIME.equals(a) && !Intent.ACTION_BOOT_COMPLETED.equals(a)
                && !Intent.ACTION_MY_PACKAGE_REPLACED.equals(a)) return;
        Night.apply(c);
    }
}
