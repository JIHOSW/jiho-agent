package app.sleepnudge;

import android.Manifest;
import android.app.Activity;
import android.app.TimePickerDialog;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.Settings;
import android.view.View;
import android.widget.Button;
import android.widget.Switch;
import android.widget.TextView;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.TreeMap;

public class MainActivity extends Activity {
    private Button bedtime, permNotif, permOverlay;
    private Switch enabled;
    private TextView stats;

    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        setContentView(R.layout.activity_main);
        bedtime = findViewById(R.id.bedtime);
        enabled = findViewById(R.id.enabled);
        permNotif = findViewById(R.id.perm_notif);
        permOverlay = findViewById(R.id.perm_overlay);
        stats = findViewById(R.id.stats);

        bedtime.setOnClickListener(v -> {
            int m = Night.bedtime(this);
            new TimePickerDialog(this, (tp, h, min) -> {
                Night.prefs(this).edit().putInt("bedtime", h * 60 + min).apply();
                Night.apply(this);
                refresh();
            }, m / 60, m % 60, true).show();
        });
        enabled.setOnCheckedChangeListener((s, on) -> {
            if (on == Night.enabled(this)) return;
            Night.prefs(this).edit().putBoolean("enabled", on).apply();
            Night.apply(this);
        });
        permNotif.setOnClickListener(v -> {
            if (Build.VERSION.SDK_INT >= 33) requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, 1);
        });
        permOverlay.setOnClickListener(v -> startActivity(new Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                Uri.parse("package:" + getPackageName()))));
        findViewById(R.id.preview).setOnClickListener(v -> startActivity(new Intent(this, NudgeActivity.class)));
    }

    @Override protected void onResume() {
        super.onResume();
        Night.apply(this); // also restarts the service if Android killed it
        refresh();
    }

    @Override public void onRequestPermissionsResult(int code, String[] p, int[] r) {
        refresh();
    }

    private void refresh() {
        int m = Night.bedtime(this);
        bedtime.setText(String.format(Locale.ROOT, "%02d:%02d", m / 60, m % 60));
        enabled.setChecked(Night.enabled(this));

        boolean notifOk = Build.VERSION.SDK_INT < 33
                || checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED;
        markGranted(permNotif, notifOk, R.string.perm_notif);
        markGranted(permOverlay, Settings.canDrawOverlays(this), R.string.perm_overlay);

        TreeMap<String, String> nights = SleepLog.parse(Night.prefs(this).getString("log", ""));
        if (nights.isEmpty()) {
            stats.setText(R.string.stats_empty);
            return;
        }
        StringBuilder sb = new StringBuilder();
        List<String> last7 = new ArrayList<>();
        for (Map.Entry<String, String> e : nights.descendingMap().entrySet()) {
            if (last7.size() == 7) break;
            last7.add(e.getValue());
            sb.append(e.getKey().substring(5).replace('-', '/')).append(" 밤   ").append(e.getValue()).append('\n');
        }
        sb.append('\n').append(getString(R.string.stats_avg, SleepLog.average(last7)));
        stats.setText(sb);
    }

    private void markGranted(Button b, boolean ok, int label) {
        b.setEnabled(!ok);
        b.setText(ok ? getString(label) + " · " + getString(R.string.perm_ok) : getString(label));
        b.setVisibility(View.VISIBLE);
    }
}
