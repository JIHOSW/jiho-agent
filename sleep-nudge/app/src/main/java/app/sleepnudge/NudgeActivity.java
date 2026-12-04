package app.sleepnudge;

import android.app.Activity;
import android.content.Intent;
import android.media.AudioAttributes;
import android.media.AudioFormat;
import android.media.AudioTrack;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.View;
import android.view.WindowManager;
import android.view.inputmethod.InputMethodManager;
import android.widget.EditText;
import java.time.LocalDateTime;
import java.util.Random;

/** "Time to sleep" prompt; "sleep" logs the time, dims the screen and plays soft noise. */
public class NudgeActivity extends Activity {
    private static final long NOISE_MS = 30 * 60 * 1000L;
    private static final long SNOOZE_MS = 5 * 60 * 1000L;

    private final Handler handler = new Handler(Looper.getMainLooper());
    private AudioTrack noise;

    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        setContentView(R.layout.activity_nudge);
        findViewById(R.id.sleep).setOnClickListener(v -> goToSleep());
        findViewById(R.id.snooze).setOnClickListener(v -> {
            Night.prefs(this).edit().putLong("snoozeUntil", System.currentTimeMillis() + SNOOZE_MS).apply();
            finish();
        });
        findViewById(R.id.dark).setOnClickListener(v -> finish());
    }

    /** Unlocked again while this screen exists: the user picked the phone back up, so ask again. */
    @Override protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        stopNoise();
        handler.removeCallbacksAndMessages(null);
        setBrightness(WindowManager.LayoutParams.BRIGHTNESS_OVERRIDE_NONE);
        findViewById(R.id.dark).setVisibility(View.GONE);
        findViewById(R.id.ask).setVisibility(View.VISIBLE);
    }

    private void goToSleep() {
        Night.prefs(this).edit()
                .putString("log", SleepLog.record(Night.prefs(this).getString("log", ""), LocalDateTime.now()))
                .apply();
        EditText thought = findViewById(R.id.thought);
        thought.setText(""); // the thought is let go, never stored
        getSystemService(InputMethodManager.class).hideSoftInputFromWindow(thought.getWindowToken(), 0);
        findViewById(R.id.ask).setVisibility(View.GONE);
        findViewById(R.id.dark).setVisibility(View.VISIBLE);
        setBrightness(0.01f);
        noise = startBrownNoise();
        handler.postDelayed(this::finish, NOISE_MS);
    }

    private void setBrightness(float value) {
        WindowManager.LayoutParams lp = getWindow().getAttributes();
        lp.screenBrightness = value;
        getWindow().setAttributes(lp);
    }

    /** Two seconds of looped brown noise: softer than white noise and needs no audio file. */
    private static AudioTrack startBrownNoise() {
        int rate = 22050, len = rate * 2;
        short[] pcm = new short[len];
        Random r = new Random();
        double last = 0;
        for (int i = 0; i < len; i++) {
            last = (last + 0.02 * (r.nextDouble() * 2 - 1)) / 1.02;
            pcm[i] = (short) Math.max(-32767, Math.min(32767, last * 3.5 * 32767 * 0.35));
        }
        AudioTrack t = new AudioTrack.Builder()
                .setAudioAttributes(new AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_MEDIA)
                        .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC).build())
                .setAudioFormat(new AudioFormat.Builder().setSampleRate(rate)
                        .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                        .setChannelMask(AudioFormat.CHANNEL_OUT_MONO).build())
                .setTransferMode(AudioTrack.MODE_STATIC)
                .setBufferSizeInBytes(len * 2)
                .build();
        t.write(pcm, 0, len);
        t.setLoopPoints(0, len, -1);
        t.play();
        return t;
    }

    private void stopNoise() {
        if (noise == null) return;
        noise.stop();
        noise.release();
        noise = null;
    }

    @Override protected void onDestroy() {
        handler.removeCallbacksAndMessages(null);
        stopNoise();
        super.onDestroy();
    }
}
