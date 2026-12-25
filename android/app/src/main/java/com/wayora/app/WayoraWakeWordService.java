package com.wayora.app;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.content.pm.ServiceInfo;
import android.media.AudioFormat;
import android.media.AudioRecord;
import android.media.MediaRecorder;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.speech.RecognitionListener;
import android.speech.RecognitionService;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import android.util.Base64;
import android.util.Log;

import androidx.core.app.NotificationCompat;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * Foreground Android SpeechRecognizer loop for "Wayora", "Hey Wayora", "Wavy", and "Hey Wavyora".
 * Speech recognition stays active while minimized, and short recognition sessions restart after each
 * utterance. Voice wake detection does not send audio to Gemini or require a Gemini API key on-device.
 */
public class WayoraWakeWordService extends Service {
    private static final String TAG = "WayoraWakeWord";

    public static final String ACTION_START = "com.wayora.app.wake.START";
    public static final String ACTION_STOP = "com.wayora.app.wake.STOP";
    public static final String ACTION_PAUSE = "com.wayora.app.wake.PAUSE";
    public static final String ACTION_RESUME = "com.wayora.app.wake.RESUME";
    public static final String ACTION_WAKE_TRIGGERED = "com.wayora.app.wake.TRIGGERED";
    public static final String ACTION_WAKE_STATE = "com.wayora.app.wake.STATE";
    public static final String EXTRA_TRANSCRIPT = "transcript";
    public static final String EXTRA_COMMAND = "command";
    public static final String EXTRA_STATE = "state";

    private static final String CHANNEL_ID = "wayora_wake_word_v1";
    private static final String ALERT_CHANNEL_ID = "wayora_wake_alert_v2";
    private static final int NOTIFICATION_ID = 7102;
    private static final int ALERT_NOTIFICATION_ID = 7103;
    private static final String PREFS = "wayora_wake_prefs";
    private static final String PREF_ENABLED = "wake_enabled";
    private static final String PREF_GEMINI_KEY = "wake_gemini_key";

    private static final int SAMPLE_RATE = 16000;
    private static final int FRAME_SAMPLES = 3200; // 200 ms standby block (halves CPU wakeups vs 100 ms)
    private static final int PRE_ROLL_FRAMES = 3; // 600 ms pre-roll
    private static final int MAX_CAPTURE_FRAMES = 12; // ~2.4 s max spoken clip
    private static final int MIN_VOICED_FRAMES = 1; // >= 200 ms speech
    private static final int SILENCE_END_FRAMES = 2; // ~400 ms trailing pause

    private static final String[] WAKE_PHRASES = new String[] {
            "hey wavyora", "hey wayoraa", "hey wayora", "hey wavyy", "hey wavy",
            "wavyora", "wayoraa", "wayora", "wavyy", "wavy", "wavy y",
            "hi wayora", "hi wavy", "hi wavyy", "ok wayora", "okay wayora",
            "ok wavy", "okay wavy", "ok wavyy", "hello wayora", "hello wavy",
            "hey vayora", "vayora", "veora", "way aura", "wavy aura", "vyora"
    };

    public static volatile String currentState = "stopped";
    private static volatile WayoraWakeWordService activeInstance;

    private Handler mainHandler;
    private ExecutorService checkExecutor;
    private final AtomicBoolean runningDesired = new AtomicBoolean(false);
    private final AtomicBoolean micCaptureActive = new AtomicBoolean(false);
    private final AtomicBoolean pausedForWebMedia = new AtomicBoolean(false);
    private final AtomicBoolean checkInFlight = new AtomicBoolean(false);

    private Thread audioThread;
    private AudioRecord audioRecord;
    private SpeechRecognizer fallbackRecognizer;
    private PowerManager.WakeLock wakeLock;
    private long lastTriggerMs = 0L;
    private long lastCheckMs = 0L;

    @Override
    public void onCreate() {
        super.onCreate();
        activeInstance = this;
        mainHandler = new Handler(Looper.getMainLooper());
        checkExecutor = Executors.newSingleThreadExecutor();
        createNotificationChannels();
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        String action = intent != null && intent.getAction() != null ? intent.getAction() : ACTION_START;

        if (ACTION_STOP.equals(action)) {
            boolean fromUser = intent != null && intent.getBooleanExtra("user_disable", false);
            if (fromUser) {
                setWakeEnabledPref(this, false);
                emitState("stopped_by_user");
            }
            stopAll(false);
            return START_NOT_STICKY;
        }

        if (ACTION_PAUSE.equals(action)) {
            pausedForWebMedia.set(true);
            stopMicLoopSync();
            stopFallbackRecognizer();
            emitState("paused");
            if (runningDesired.get()) {
                updateOngoingNotification("Hey Wayora paused while mic is active in app");
            }
            return START_STICKY;
        }

        if (ACTION_RESUME.equals(action)) {
            pausedForWebMedia.set(false);
            if (!isWakeEnabledPref(this)) {
                stopAll(false);
                return START_NOT_STICKY;
            }
            if (promoteForegroundIfPermitted()) {
                startMicLoopIfNeeded();
            }
            return START_STICKY;
        }

        // ACTION_START
        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            emitState("permission_missing");
            stopSelf();
            return START_NOT_STICKY;
        }

        setWakeEnabledPref(this, true);
        runningDesired.set(true);
        pausedForWebMedia.set(false);

        if (!promoteForegroundIfPermitted()) {
            return START_NOT_STICKY;
        }
        startMicLoopIfNeeded();
        return START_STICKY;
    }

    private boolean promoteForegroundIfPermitted() {
        try {
            Notification notification = buildOngoingNotification(
                    "Wavy standby listening for \"Wavy\" / \"Wayora\"");
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                startForeground(
                        NOTIFICATION_ID,
                        notification,
                        ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE
                );
            } else {
                startForeground(NOTIFICATION_ID, notification);
            }
            return true;
        } catch (Throwable failure) {
            Log.w(TAG, "Could not start wake foreground service", failure);
            emitState("foreground_blocked");
            stopSelf();
            return false;
        }
    }

    @SuppressLint("MissingPermission")
    private void startMicLoopIfNeeded() {
        if (!runningDesired.get() || pausedForWebMedia.get()) return;
        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            emitState("permission_missing");
            return;
        }
        if (fallbackRecognizer != null || (audioThread != null && audioThread.isAlive() && micCaptureActive.get())) return;
        // Keep Android's own recognizer listening continuously. Starting it only after
        // VAD has captured an utterance misses the wake phrase that just finished.
        micCaptureActive.set(true);
        emitState("listening");
        tryFallbackOfflineRecognizerOnce();
    }

    @SuppressLint("MissingPermission")
    private void runAudioWakeLoop() {
        int minBuf = AudioRecord.getMinBufferSize(
                SAMPLE_RATE,
                AudioFormat.CHANNEL_IN_MONO,
                AudioFormat.ENCODING_PCM_16BIT
        );
        int bufBytes = Math.max(minBuf * 2, FRAME_SAMPLES * 2 * 8);

        AudioRecord recorder = null;
        int[] sources = new int[] {
                MediaRecorder.AudioSource.VOICE_RECOGNITION,
                MediaRecorder.AudioSource.MIC
        };
        for (int src : sources) {
            try {
                AudioRecord candidate = new AudioRecord(
                        src,
                        SAMPLE_RATE,
                        AudioFormat.CHANNEL_IN_MONO,
                        AudioFormat.ENCODING_PCM_16BIT,
                        bufBytes
                );
                if (candidate.getState() == AudioRecord.STATE_INITIALIZED) {
                    recorder = candidate;
                    break;
                }
                candidate.release();
            } catch (Throwable ignored) {}
        }

        if (recorder == null) {
            Log.w(TAG, "AudioRecord could not initialize for wake listening");
            micCaptureActive.set(false);
            emitState("mic_busy");
            mainHandler.post(this::tryFallbackOfflineRecognizerOnce);
            return;
        }

        audioRecord = recorder;
        try {
            recorder.startRecording();
        } catch (Throwable t) {
            Log.w(TAG, "AudioRecord startRecording failed", t);
            releaseRecorder(recorder);
            micCaptureActive.set(false);
            emitState("mic_busy");
            return;
        }

        short[] frame = new short[FRAME_SAMPLES];
        short[][] preRoll = new short[PRE_ROLL_FRAMES][FRAME_SAMPLES];
        int preRollIdx = 0;

        boolean capturingSpeech = false;
        int silentStreak = 0;
        int voicedCount = 0;
        List<short[]> utteranceFrames = new ArrayList<>();
        double noiseFloor = 110.0;

        while (micCaptureActive.get() && runningDesired.get() && !pausedForWebMedia.get()) {
            int read = recorder.read(frame, 0, FRAME_SAMPLES);
            if (read <= 0) {
                if (read < 0) {
                    if (runningDesired.get() && !pausedForWebMedia.get()) {
                        mainHandler.postDelayed(this::startMicLoopIfNeeded, 900L);
                    }
                    break;
                }
                continue;
            }

            long sumSq = 0;
            for (int i = 0; i < read; i++) {
                long s = frame[i];
                sumSq += s * s;
            }
            double rms = Math.sqrt((double) sumSq / read);
            double speechGate = Math.max(120.0, noiseFloor * 1.75);
            boolean voiced = rms > speechGate;

            if (!capturingSpeech) {
                noiseFloor = noiseFloor * 0.94 + Math.min(rms, 1200.0) * 0.06;
                System.arraycopy(frame, 0, preRoll[preRollIdx], 0, FRAME_SAMPLES);
                preRollIdx = (preRollIdx + 1) % PRE_ROLL_FRAMES;

                if (voiced && (System.currentTimeMillis() - lastCheckMs > 450L)) {
                    voicedCount++;
                    if (voicedCount >= 2) {
                        capturingSpeech = true;
                        silentStreak = 0;
                        utteranceFrames.clear();
                        for (int k = 0; k < PRE_ROLL_FRAMES; k++) {
                            int idx = (preRollIdx + k) % PRE_ROLL_FRAMES;
                            utteranceFrames.add(preRoll[idx].clone());
                        }
                        utteranceFrames.add(frame.clone());
                    }
                } else if (!voiced) {
                    voicedCount = 0;
                }
            } else {
                utteranceFrames.add(frame.clone());
                if (voiced) {
                    voicedCount++;
                    silentStreak = 0;
                } else {
                    silentStreak++;
                }

                boolean finished = silentStreak >= SILENCE_END_FRAMES || utteranceFrames.size() >= MAX_CAPTURE_FRAMES;
                if (finished) {
                    int totalVoiced = voicedCount;
                    List<short[]> clipFrames = new ArrayList<>(utteranceFrames);
                    utteranceFrames.clear();
                    capturingSpeech = false;
                    silentStreak = 0;
                    voicedCount = 0;

                    if (totalVoiced >= MIN_VOICED_FRAMES && isLikelyHumanSpeech(clipFrames, read) && !checkInFlight.get()) {
                        lastCheckMs = System.currentTimeMillis();
                        byte[] wavBytes = encodeWav(clipFrames, read);
                        clipFrames.clear();
                        dispatchSpeechCheck(wavBytes);
                    } else {
                        clipFrames.clear();
                    }
                }
            }
        }

        releaseRecorder(recorder);
        if (audioRecord == recorder) {
            audioRecord = null;
        }
    }

    /**
     * Local zero-crossing + voiced-energy speech check so wind/fan hum/clicks stay 100% local
     * without waking network radio or calling Gemini API.
     */
    private boolean isLikelyHumanSpeech(List<short[]> frames, int frameLen) {
        if (frames == null || frames.isEmpty()) return false;
        long totalSamples = 0;
        long zeroCrossings = 0;
        short prev = 0;
        for (short[] f : frames) {
            int n = Math.min(f.length, frameLen);
            for (int i = 0; i < n; i++) {
                short s = f[i];
                if ((s >= 0 && prev < 0) || (s < 0 && prev >= 0)) zeroCrossings++;
                prev = s;
                totalSamples++;
            }
        }
        if (totalSamples == 0) return false;
        double zcr = (double) zeroCrossings / totalSamples;
        return zcr >= 0.004 && zcr <= 0.65;
    }

    private byte[] encodeWav(List<short[]> frames, int frameLen) {
        int sampleCount = frames.size() * frameLen;
        int dataBytes = sampleCount * 2;
        ByteBuffer buf = ByteBuffer.allocate(44 + dataBytes).order(ByteOrder.LITTLE_ENDIAN);

        buf.put("RIFF".getBytes(StandardCharsets.US_ASCII));
        buf.putInt(36 + dataBytes);
        buf.put("WAVE".getBytes(StandardCharsets.US_ASCII));
        buf.put("fmt ".getBytes(StandardCharsets.US_ASCII));
        buf.putInt(16);
        buf.putShort((short) 1);
        buf.putShort((short) 1);
        buf.putInt(SAMPLE_RATE);
        buf.putInt(SAMPLE_RATE * 2);
        buf.putShort((short) 2);
        buf.putShort((short) 16);
        buf.put("data".getBytes(StandardCharsets.US_ASCII));
        buf.putInt(dataBytes);

        for (short[] f : frames) {
            int n = Math.min(f.length, frameLen);
            for (int i = 0; i < n; i++) {
                buf.putShort(f[i]);
            }
        }
        return buf.array();
    }

    private void dispatchSpeechCheck(final byte[] wavBytes) {
        final String apiKey = getGeminiKeyPref(this);
        if (apiKey == null || apiKey.trim().isEmpty()) {
            // Keep the Gemini API key server-side. Android SpeechRecognizer checks the captured phrase.
            mainHandler.post(this::tryFallbackOfflineRecognizerOnce);
            return;
        }
        if (!checkInFlight.compareAndSet(false, true)) return;

        checkExecutor.execute(() -> {
            try {
                emitState("checking");
                String audioB64 = Base64.encodeToString(wavBytes, Base64.NO_WRAP);
                // Zero local audio buffer immediately after base64 conversion
                java.util.Arrays.fill(wavBytes, (byte) 0);

                JSONObject body = new JSONObject();
                JSONArray parts = new JSONArray();
                parts.put(new JSONObject().put("text",
                        "Listen carefully to this short voice clip. Did the speaker say any WAYORA wake word: "
                                + "'Wayora', 'Hey Wayora', 'Wavy', 'Wavyy', 'Hey Wavy', 'Hey Wavyy', 'Wavyora', or 'Hey Wavyora' "
                                + "(including natural or Indian English accents)? "
                                + "Respond ONLY with JSON {\"wake\":true|false,\"phrase\":\"...\",\"cmd\":\"...\"}. "
                                + "Put any trailing request right after the wake word into cmd, otherwise empty string."));
                parts.put(new JSONObject().put("inlineData", new JSONObject()
                        .put("mimeType", "audio/wav")
                        .put("data", audioB64)));

                body.put("contents", new JSONArray().put(new JSONObject()
                        .put("role", "user")
                        .put("parts", parts)));
                body.put("generationConfig", new JSONObject()
                        .put("temperature", 0.0)
                        .put("responseMimeType", "application/json"));

                URL url = new URL("https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key="
                        + apiKey.trim());
                HttpURLConnection conn = (HttpURLConnection) url.openConnection();
                conn.setRequestMethod("POST");
                conn.setRequestProperty("Content-Type", "application/json");
                conn.setConnectTimeout(4000);
                conn.setReadTimeout(6500);
                conn.setDoOutput(true);
                try (OutputStream os = conn.getOutputStream()) {
                    os.write(body.toString().getBytes(StandardCharsets.UTF_8));
                }

                int code = conn.getResponseCode();
                InputStream is = code >= 200 && code < 300 ? conn.getInputStream() : conn.getErrorStream();
                String raw = "";
                if (is != null) {
                    ByteArrayOutputStream baos = new ByteArrayOutputStream();
                    byte[] tmp = new byte[1024];
                    int r;
                    while ((r = is.read(tmp)) != -1) baos.write(tmp, 0, r);
                    raw = baos.toString(StandardCharsets.UTF_8.name());
                }
                conn.disconnect();

                if (code >= 200 && code < 300) {
                    JSONObject resp = new JSONObject(raw);
                    String textOut = resp.optJSONArray("candidates") != null
                            ? resp.getJSONArray("candidates").getJSONObject(0)
                            .getJSONObject("content").getJSONArray("parts")
                            .getJSONObject(0).optString("text", "")
                            : "";
                    JSONObject parsed = extractJsonObject(textOut);
                    boolean wake = parsed != null && parsed.optBoolean("wake", false);
                    String phrase = parsed != null ? parsed.optString("phrase", "") : "";
                    String cmd = parsed != null ? parsed.optString("cmd", "") : "";
                    if (wake || containsWakePhrase(phrase)) {
                        String fullTranscript = (phrase + " " + cmd).trim();
                        if (fullTranscript.isEmpty()) fullTranscript = "Wayora";
                        final String transcriptFinal = fullTranscript;
                        final String cmdFinal = !cmd.isEmpty() ? cmd : extractCommandAfterWake(fullTranscript.toLowerCase(Locale.US));
                        mainHandler.post(() -> triggerWakeFromService(transcriptFinal, cmdFinal));
                    } else if (runningDesired.get() && !pausedForWebMedia.get()) {
                        emitState("listening");
                    }
                } else {
                    Log.w(TAG, "Wake check HTTP " + code + "; staying ready");
                    if (runningDesired.get() && !pausedForWebMedia.get()) emitState("listening");
                }
            } catch (Throwable error) {
                Log.w(TAG, "Wake audio check failed (offline?): " + error.getMessage());
                if (runningDesired.get() && !pausedForWebMedia.get()) emitState("listening");
            } finally {
                checkInFlight.set(false);
            }
        });
    }

    private JSONObject extractJsonObject(String text) {
        if (text == null) return null;
        int start = text.indexOf('{');
        int end = text.lastIndexOf('}');
        if (start < 0 || end <= start) return null;
        try {
            return new JSONObject(text.substring(start, end + 1));
        } catch (Throwable ignored) {
            return null;
        }
    }

    private void tryFallbackOfflineRecognizerOnce() {
        if (!runningDesired.get() || pausedForWebMedia.get()) return;
        stopMicLoopSync();
        ComponentName component = resolveRecognitionComponent();
        try {
            fallbackRecognizer = component != null
                    ? SpeechRecognizer.createSpeechRecognizer(this, component)
                    : SpeechRecognizer.createSpeechRecognizer(this);
            if (fallbackRecognizer == null) {
                emitState("mic_busy");
                mainHandler.postDelayed(this::startMicLoopIfNeeded, 1500L);
                return;
            }
            fallbackRecognizer.setRecognitionListener(new RecognitionListener() {
                @Override public void onReadyForSpeech(Bundle params) { emitState("listening"); }
                @Override public void onBeginningOfSpeech() {}
                @Override public void onRmsChanged(float rmsdB) {}
                @Override public void onBufferReceived(byte[] buffer) {}
                @Override public void onEndOfSpeech() {}
                @Override public void onEvent(int eventType, Bundle params) {}

                @Override
                public void onError(int error) {
                    stopFallbackRecognizer();
                    if (runningDesired.get() && !pausedForWebMedia.get()) {
                        mainHandler.postDelayed(() -> startMicLoopIfNeeded(), error == SpeechRecognizer.ERROR_RECOGNIZER_BUSY ? 900L : 250L);
                    }
                }

                @Override
                public void onResults(Bundle results) {
                    boolean matched = handleSpeechBundle(results);
                    stopFallbackRecognizer();
                    if (!matched && runningDesired.get() && !pausedForWebMedia.get()) {
                        mainHandler.postDelayed(() -> startMicLoopIfNeeded(), 180L);
                    }
                }

                @Override
                public void onPartialResults(Bundle partialResults) {
                    // Wait for final results so a trailing destination is captured with the wake phrase.
                }
            });

            Intent recogIntent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
            recogIntent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
            recogIntent.putExtra(RecognizerIntent.EXTRA_LANGUAGE, Locale.getDefault().toLanguageTag());
            recogIntent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_PREFERENCE, Locale.getDefault().toLanguageTag());
            recogIntent.putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE, false);
            recogIntent.putExtra("android.speech.extra.ENABLE_LANGUAGE_DETECTION", true);
            recogIntent.putExtra("android.speech.extra.LANGUAGE_DETECTION_ALLOWED_LANGUAGES",
                    new String[]{"en-IN", "hi-IN", "kn-IN", "ta-IN", "te-IN"});
            recogIntent.putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS, 1000L);
            recogIntent.putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_POSSIBLY_COMPLETE_SILENCE_LENGTH_MILLIS, 600L);
            recogIntent.putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true);
            recogIntent.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 4);
            fallbackRecognizer.startListening(recogIntent);
        } catch (Throwable ignored) {
            stopFallbackRecognizer();
            if (runningDesired.get() && !pausedForWebMedia.get()) {
                emitState("mic_busy");
                mainHandler.postDelayed(this::startMicLoopIfNeeded, 1000L);
            }
        }
    }

    private ComponentName resolveRecognitionComponent() {
        PackageManager pm = getPackageManager();
        List<ResolveInfo> services = pm.queryIntentServices(
                new Intent(RecognitionService.SERVICE_INTERFACE),
                0
        );
        if (services == null || services.isEmpty()) return null;
        for (ResolveInfo info : services) {
            if (info.serviceInfo != null && info.serviceInfo.packageName != null
                    && info.serviceInfo.packageName.contains("google")) {
                return new ComponentName(info.serviceInfo.packageName, info.serviceInfo.name);
            }
        }
        ResolveInfo first = services.get(0);
        return first.serviceInfo != null
                ? new ComponentName(first.serviceInfo.packageName, first.serviceInfo.name)
                : null;
    }

    private boolean handleSpeechBundle(Bundle bundle) {
        if (bundle == null) return false;
        ArrayList<String> list = bundle.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
        if (list == null) return false;
        for (String item : list) {
            if (item == null) continue;
            if (containsWakePhrase(item)) {
                String cmd = extractCommandAfterWake(item.toLowerCase(Locale.US));
                triggerWakeFromService(item, cmd);
                return true;
            }
        }
        return false;
    }

    private void triggerWakeFromService(String transcript, String cmd) {
        long now = System.currentTimeMillis();
        if (now - lastTriggerMs < 3500L) return;
        lastTriggerMs = now;

        Log.i(TAG, "Wake phrase detected: " + transcript + " -> command: " + cmd);
        emitState("triggered");
        pausedForWebMedia.set(true);
        stopMicLoopSync();
        stopFallbackRecognizer();
        acquireBriefWakeLock();
        mainHandler.postDelayed(() -> {
            if (runningDesired.get() && pausedForWebMedia.get() && (System.currentTimeMillis() - lastTriggerMs >= 9500L)) {
                pausedForWebMedia.set(false);
                startMicLoopIfNeeded();
            }
        }, 10000L);

        getSharedPreferences(PREFS, MODE_PRIVATE).edit()
                .putString("pending_wake_command", cmd != null ? cmd : "")
                .putString("pending_wake_transcript", transcript != null ? transcript : "")
                .putLong("pending_wake_ts", now)
                .apply();

        sendBroadcast(new Intent(ACTION_WAKE_TRIGGERED)
                .setPackage(getPackageName())
                .putExtra(EXTRA_TRANSCRIPT, transcript)
                .putExtra(EXTRA_COMMAND, cmd));

        Intent launch = new Intent(this, WayoraActivity.class);
        launch.setAction(ACTION_WAKE_TRIGGERED);
        launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK
                | Intent.FLAG_ACTIVITY_SINGLE_TOP
                | Intent.FLAG_ACTIVITY_CLEAR_TOP
                | Intent.FLAG_ACTIVITY_REORDER_TO_FRONT);
        launch.putExtra("wayora_wake_triggered", true);
        launch.putExtra(EXTRA_COMMAND, cmd);
        launch.putExtra(EXTRA_TRANSCRIPT, transcript);

        PendingIntent launchPi = PendingIntent.getActivity(
                this,
                7109,
                launch,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        try {
            NotificationManager nm = getSystemService(NotificationManager.class);
            NotificationCompat.Builder b = new NotificationCompat.Builder(this, ALERT_CHANNEL_ID)
                    .setSmallIcon(R.mipmap.ic_launcher)
                    .setContentTitle("Wavy Activated")
                    .setContentText(cmd != null && !cmd.isEmpty() ? cmd : "Opening Wavy voice...")
                    .setPriority(NotificationCompat.PRIORITY_HIGH)
                    .setCategory(NotificationCompat.CATEGORY_CALL)
                    .setAutoCancel(true)
                    .setTimeoutAfter(8000L)
                    .setContentIntent(launchPi)
                    .setFullScreenIntent(launchPi, true);
            if (nm != null) nm.notify(ALERT_NOTIFICATION_ID, b.build());
        } catch (Throwable ignored) {}

        try {
            startActivity(launch);
        } catch (Throwable failure) {
            Log.w(TAG, "Direct activity launch from wake service restricted; full-screen notification posted", failure);
        }
    }

    @SuppressWarnings("deprecation")
    private void acquireBriefWakeLock() {
        try {
            PowerManager pm = (PowerManager) getSystemService(POWER_SERVICE);
            if (pm == null) return;
            if (wakeLock != null && wakeLock.isHeld()) {
                wakeLock.release();
            }
            int flags = PowerManager.SCREEN_BRIGHT_WAKE_LOCK | PowerManager.ACQUIRE_CAUSES_WAKEUP;
            wakeLock = pm.newWakeLock(flags, "wayora:wake_trigger");
            wakeLock.setReferenceCounted(false);
            wakeLock.acquire(5500L);
        } catch (Throwable ignored) {}
    }

    private static boolean containsWakePhrase(String raw) {
        if (raw == null) return false;
        String lower = raw.toLowerCase(Locale.US).replaceAll("[^a-z\\s]", " ").replaceAll("\\s+", " ").trim();
        for (String p : WAKE_PHRASES) {
            if (lower.equals(p) || lower.contains(p)) return true;
        }
        return false;
    }

    private static String extractCommandAfterWake(String lower) {
        if (lower == null) return "";
        String norm = lower.replaceAll("[^a-z0-9\\s]", " ").replaceAll("\\s+", " ").trim();
        for (String p : WAKE_PHRASES) {
            int idx = norm.indexOf(p);
            if (idx >= 0) {
                return norm.substring(idx + p.length()).trim();
            }
        }
        return "";
    }

    private void stopMicLoopSync() {
        micCaptureActive.set(false);
        AudioRecord rec = audioRecord;
        audioRecord = null;
        if (rec != null) {
            try { rec.stop(); } catch (Throwable ignored) {}
            try { rec.release(); } catch (Throwable ignored) {}
        }
        Thread t = audioThread;
        audioThread = null;
        if (t != null && t != Thread.currentThread() && t.isAlive()) {
            t.interrupt();
            try { t.join(350L); } catch (InterruptedException ignored) {}
        }
    }

    private void releaseRecorder(AudioRecord recorder) {
        if (recorder == null) return;
        try { recorder.stop(); } catch (Throwable ignored) {}
        try { recorder.release(); } catch (Throwable ignored) {}
    }

    private void stopFallbackRecognizer() {
        if (fallbackRecognizer != null) {
            try { fallbackRecognizer.stopListening(); } catch (Throwable ignored) {}
            try { fallbackRecognizer.cancel(); } catch (Throwable ignored) {}
            try { fallbackRecognizer.destroy(); } catch (Throwable ignored) {}
            fallbackRecognizer = null;
        }
    }

    private void stopAll() {
        stopAll(true);
    }

    private void stopAll(boolean emitStoppedState) {
        runningDesired.set(false);
        pausedForWebMedia.set(false);
        stopMicLoopSync();
        stopFallbackRecognizer();
        if (emitStoppedState) {
            emitState("stopped");
        } else {
            currentState = "stopped";
        }
        stopForeground(STOP_FOREGROUND_REMOVE);
        stopSelf();
    }

    private void emitState(String state) {
        currentState = state;
        sendBroadcast(new Intent(ACTION_WAKE_STATE)
                .setPackage(getPackageName())
                .putExtra(EXTRA_STATE, state));
    }

    private Notification buildOngoingNotification(String subtitle) {
        Intent openIntent = new Intent(this, WayoraActivity.class)
                .addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent openPi = PendingIntent.getActivity(
                this,
                7105,
                openIntent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        Intent stopIntent = new Intent(this, WayoraWakeWordService.class)
                .setAction(ACTION_STOP)
                .putExtra("user_disable", true);
        PendingIntent stopPi = PendingIntent.getService(
                this,
                7106,
                stopIntent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        return new NotificationCompat.Builder(this, CHANNEL_ID)
                .setSmallIcon(R.mipmap.ic_launcher)
                .setContentTitle("Wavy Standby Ready")
                .setContentText(subtitle)
                .setOngoing(true)
                .setSilent(true)
                .setPriority(NotificationCompat.PRIORITY_LOW)
                .setContentIntent(openPi)
                .addAction(0, "Turn Off", stopPi)
                .build();
    }

    private void updateOngoingNotification(String subtitle) {
        NotificationManager nm = getSystemService(NotificationManager.class);
        if (nm != null) {
            nm.notify(NOTIFICATION_ID, buildOngoingNotification(subtitle));
        }
    }

    private void createNotificationChannels() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager nm = getSystemService(NotificationManager.class);
        if (nm == null) return;
        NotificationChannel bg = new NotificationChannel(CHANNEL_ID, "Hey Wayora Voice Wake", NotificationManager.IMPORTANCE_LOW);
        bg.setShowBadge(false);
        bg.setSound(null, null);
        nm.createNotificationChannel(bg);

        NotificationChannel alert = new NotificationChannel(ALERT_CHANNEL_ID, "Wayora Wake Triggers", NotificationManager.IMPORTANCE_HIGH);
        alert.enableVibration(true);
        nm.createNotificationChannel(alert);
    }

    @Override
    public void onTaskRemoved(Intent rootIntent) {
        if (!WayoraActivity.isBackgroundExecutionAllowed(this)) {
            stopAll();
        }
        super.onTaskRemoved(rootIntent);
    }

    @Override
    public void onDestroy() {
        runningDesired.set(false);
        stopMicLoopSync();
        stopFallbackRecognizer();
        if (checkExecutor != null) {
            checkExecutor.shutdownNow();
        }
        if (wakeLock != null && wakeLock.isHeld()) {
            try { wakeLock.release(); } catch (Throwable ignored) {}
        }
        activeInstance = null;
        currentState = "stopped";
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    public static boolean pauseSynchronously() {
        WayoraWakeWordService instance = activeInstance;
        if (instance == null) return false;
        boolean wasActive = instance.micCaptureActive.get() || instance.fallbackRecognizer != null;
        instance.pausedForWebMedia.set(true);
        instance.stopMicLoopSync();
        instance.mainHandler.post(instance::stopFallbackRecognizer);
        instance.emitState("paused");
        return wasActive;
    }

    public static void setWakeEnabledPref(Context context, boolean enabled) {
        context.getSharedPreferences(PREFS, MODE_PRIVATE).edit().putBoolean(PREF_ENABLED, enabled).apply();
    }

    public static boolean isWakeEnabledPref(Context context) {
        return context.getSharedPreferences(PREFS, MODE_PRIVATE).getBoolean(PREF_ENABLED, false);
    }

    public static void setGeminiKeyPref(Context context, String apiKey) {
        String clean = apiKey != null ? apiKey.trim() : "";
        context.getSharedPreferences(PREFS, MODE_PRIVATE).edit().putString(PREF_GEMINI_KEY, clean).apply();
    }

    public static String getGeminiKeyPref(Context context) {
        return context.getSharedPreferences(PREFS, MODE_PRIVATE).getString(PREF_GEMINI_KEY, "");
    }
}
