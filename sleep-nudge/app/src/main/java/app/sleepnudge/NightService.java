package app.sleepnudge;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;
import android.provider.Settings;

/** Runs during the sleep window and shows the nudge whenever the phone is unlocked. */
public class NightService extends Service {
    static final String CHANNEL = "bedtime";

    private final BroadcastReceiver unlock = new BroadcastReceiver() {
        @Override public void onReceive(Context c, Intent i) { onUnlock(); }
    };

    @Override public void onCreate() {
        super.onCreate();
        NotificationManager nm = getSystemService(NotificationManager.class);
        nm.createNotificationChannel(new NotificationChannel(CHANNEL,
                getString(R.string.channel_name), NotificationManager.IMPORTANCE_HIGH));
        Notification n = builder(this).setContentTitle(getString(R.string.notif_title))
                .setContentText(getString(R.string.notif_text)).setOngoing(true).build();
        if (Build.VERSION.SDK_INT >= 34) {
            startForeground(1, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE);
        } else {
            startForeground(1, n);
        }
        IntentFilter f = new IntentFilter(Intent.ACTION_USER_PRESENT);
        if (Build.VERSION.SDK_INT >= 33) registerReceiver(unlock, f, Context.RECEIVER_NOT_EXPORTED);
        else registerReceiver(unlock, f);
    }

    @Override public int onStartCommand(Intent intent, int flags, int startId) {
        return START_STICKY;
    }

    private void onUnlock() {
        // shortcut: the service only notices the window ended at the next unlock; fine since it is idle until then
        if (!Night.inWindow(this)) {
            stopSelf();
            return;
        }
        nudge(this);
    }

    /** Shows the nudge screen (or a notification if Android won't let us open a screen from the background). */
    static void nudge(Context c) {
        if (System.currentTimeMillis() < Night.prefs(c).getLong("snoozeUntil", 0)) return;
        if (Settings.canDrawOverlays(c)) {
            c.startActivity(new Intent(c, NudgeActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
        } else {
            // without the overlay permission Android blocks opening a screen from the background, so ask via notification
            c.getSystemService(NotificationManager.class).notify(2, builder(c)
                    .setContentTitle(c.getString(R.string.nudge_title))
                    .setContentText(c.getString(R.string.btn_sleep)).setAutoCancel(true).build());
        }
    }

    static Notification.Builder builder(Context c) {
        PendingIntent open = PendingIntent.getActivity(c, 0, new Intent(c, NudgeActivity.class),
                PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        return new Notification.Builder(c, CHANNEL).setSmallIcon(R.drawable.ic_moon).setContentIntent(open);
    }

    @Override public void onDestroy() {
        unregisterReceiver(unlock);
        super.onDestroy();
    }

    @Override public IBinder onBind(Intent intent) { return null; }
}
