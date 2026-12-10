package com.wayora.app;

import android.Manifest;
import android.content.Context;
import android.content.pm.PackageManager;
import android.media.AudioFormat;
import android.media.AudioRecord;
import android.media.MediaRecorder;
import android.os.Process;
import android.util.Log;

import org.json.JSONException;
import org.json.JSONObject;

import java.util.ArrayDeque;
import java.util.Arrays;
import java.util.Deque;

/**
 * Privacy-preserving On-Device Acoustic Street Activity Classifier.
 * - Activates ONLY during explicitly started sessions with RECORD_AUDIO granted.
 * - Captures short in-memory 0.96s windows at 16 kHz, classifies broad urban soundscape
 *   categories locally on a background thread, and zeroes/discards the PCM buffer immediately.
 * - Never performs speech recognition, transcription, raw audio storage, or audio upload.
 */
public final class AcousticActivityClassifier implements Runnable {
    public interface ObservationListener {
        void onObservation(String jsonPayload);
        void onStateChanged(String state, String detail);
    }

    private static final String TAG = "WayoraAcoustic";
    private static final int SAMPLE_RATE = 16000;
    private static final int WINDOW_SAMPLES = 15360; // 0.96 seconds (YAMNet native input length)

    private final Context appContext;
    private final ObservationListener listener;
    private volatile boolean running;
    private volatile boolean paused;
    private volatile boolean batteryConscious = true;
    private volatile double minConfidence = 0.55;
    private Thread workerThread;
    private volatile AudioRecord activeRecorder;
    private final Deque<String> smoothingQueue = new ArrayDeque<>(3);

    public AcousticActivityClassifier(Context context, ObservationListener listener) {
        this.appContext = context.getApplicationContext();
        this.listener = listener;
    }

    public boolean isRunning() {
        return running;
    }

    public boolean isPaused() {
        return paused;
    }

    public boolean isBatteryConscious() {
        return batteryConscious;
    }

    public synchronized void start(boolean batteryConsciousMode) {
        if (appContext.checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            notifyState("permission_required", "Microphone permission not granted");
            return;
        }
        this.batteryConscious = batteryConsciousMode;
        this.paused = false;
        if (running) {
            notifyState("active", batteryConscious ? "Battery-conscious sampling" : "Standard sampling");
            return;
        }
        running = true;
        smoothingQueue.clear();
        workerThread = new Thread(this, "WayoraAcousticClassifier");
        workerThread.start();
        notifyState("active", batteryConscious ? "Battery-conscious sampling" : "Standard sampling");
    }

    public synchronized void pause() {
        if (!running) return;
        paused = true;
        AudioRecord rec = activeRecorder;
        if (rec != null) {
            try {
                rec.stop();
            } catch (Exception ignored) {
            }
        }
        notifyState("paused", "Acoustic sensing paused");
    }

    public synchronized void resume() {
        if (!running) return;
        paused = false;
        notifyState("active", batteryConscious ? "Battery-conscious sampling" : "Standard sampling");
    }

    public synchronized void stop() {
        running = false;
        paused = false;
        AudioRecord rec = activeRecorder;
        if (rec != null) {
            try {
                rec.stop();
            } catch (Exception ignored) {
            }
        }
        if (workerThread != null && workerThread != Thread.currentThread()) {
            workerThread.interrupt();
            try {
                workerThread.join(400);
            } catch (InterruptedException ignored) {
                Thread.currentThread().interrupt();
            }
            workerThread = null;
        }
        smoothingQueue.clear();
        notifyState("stopped", "Acoustic sensing stopped");
    }

    public void setBatteryConscious(boolean enabled) {
        this.batteryConscious = enabled;
    }

    @Override
    public void run() {
        Process.setThreadPriority(Process.THREAD_PRIORITY_BACKGROUND);
        short[] windowBuffer = new short[WINDOW_SAMPLES];

        while (running) {
            if (paused) {
                sleepQuietly(800L);
                continue;
            }
            if (appContext.checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
                running = false;
                notifyState("permission_revoked", "Microphone permission revoked");
                break;
            }

            AudioRecord recorder = null;
            try {
                int minBuf = AudioRecord.getMinBufferSize(
                        SAMPLE_RATE, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT);
                if (minBuf <= 0) {
                    notifyState("error", "Audio input unsupported on this hardware");
                    break;
                }
                int bufSize = Math.max(minBuf * 2, WINDOW_SAMPLES * 2);
                recorder = new AudioRecord(
                        MediaRecorder.AudioSource.UNPROCESSED,
                        SAMPLE_RATE,
                        AudioFormat.CHANNEL_IN_MONO,
                        AudioFormat.ENCODING_PCM_16BIT,
                        bufSize
                );
                if (recorder.getState() != AudioRecord.STATE_INITIALIZED) {
                    recorder.release();
                    recorder = new AudioRecord(
                            MediaRecorder.AudioSource.MIC,
                            SAMPLE_RATE,
                            AudioFormat.CHANNEL_IN_MONO,
                            AudioFormat.ENCODING_PCM_16BIT,
                            bufSize
                    );
                }
                if (recorder.getState() != AudioRecord.STATE_INITIALIZED) {
                    notifyState("mic_conflict", "Microphone unavailable or in use by another app");
                    sleepQuietly(4000L);
                    continue;
                }

                activeRecorder = recorder;
                recorder.startRecording();
                if (recorder.getRecordingState() != AudioRecord.RECORDSTATE_RECORDING) {
                    notifyState("mic_conflict", "Microphone busy (call or another audio session active)");
                    sleepQuietly(4000L);
                    continue;
                }

                int readTotal = 0;
                while (running && !paused && readTotal < WINDOW_SAMPLES) {
                    int chunk = recorder.read(windowBuffer, readTotal, WINDOW_SAMPLES - readTotal);
                    if (chunk <= 0) break;
                    readTotal += chunk;
                }

                activeRecorder = null;
                try {
                    recorder.stop();
                } catch (IllegalStateException ignored) {
                }
                recorder.release();
                recorder = null;

                if (running && !paused && readTotal >= SAMPLE_RATE / 2) {
                    ClassificationResult res = classifyInMemoryWindow(windowBuffer, readTotal);
                    if (res.confidence >= minConfidence) {
                        String smoothedCategory = smoothCategory(res.category);
                        emitObservation(smoothedCategory, res.confidence, res.dbBand);
                    }
                }
            } catch (SecurityException denied) {
                running = false;
                notifyState("permission_revoked", "Microphone permission denied");
                break;
            } catch (RuntimeException e) {
                Log.w(TAG, "Acoustic window error", e);
                notifyState("mic_conflict", "Could not capture ambient acoustic sample");
            } finally {
                activeRecorder = null;
                // Immediately zero out audio samples in memory so zero raw audio lingers
                Arrays.fill(windowBuffer, (short) 0);
                if (recorder != null) {
                    try {
                        recorder.release();
                    } catch (RuntimeException ignored) {
                    }
                }
            }

            long pauseIntervalMs = batteryConscious ? 14000L : 5000L;
            sleepQuietly(pauseIntervalMs);
        }
    }

    /**
     * Classifies broad non-speech urban acoustic categories from an in-memory PCM window
     * using energy envelope, temporal stationarity, zero-crossing rate, and crest factor.
     */
    public static ClassificationResult classifyInMemoryWindow(short[] samples, int count) {
        if (samples == null || count <= 0) {
            return new ClassificationResult("quiet_ambient", 0.4, "quiet");
        }
        double sumSq = 0;
        double peak = 0;
        int zcrCount = 0;
        int subFrameSize = Math.max(1, count / 12);
        double[] frameRms = new double[12];
        int fIdx = 0;
        double fSumSq = 0;
        int fSamples = 0;

        for (int i = 0; i < count; i++) {
            double norm = samples[i] / 32768.0;
            double abs = Math.abs(norm);
            if (abs > peak) peak = abs;
            sumSq += norm * norm;
            fSumSq += norm * norm;
            fSamples++;
            if (fSamples >= subFrameSize && fIdx < 12) {
                frameRms[fIdx++] = Math.sqrt(fSumSq / fSamples);
                fSumSq = 0;
                fSamples = 0;
            }
            if (i > 0 && ((samples[i] >= 0 && samples[i - 1] < 0) || (samples[i] < 0 && samples[i - 1] >= 0))) {
                zcrCount++;
            }
        }

        double rms = Math.sqrt(sumSq / count);
        double dbfs = rms > 1e-6 ? 20.0 * Math.log10(rms) : -90.0;
        double approxDba = Math.max(25.0, Math.min(105.0, dbfs + 98.0));
        double crestFactor = rms > 1e-6 ? peak / rms : 1.0;
        double zcrRate = (double) zcrCount / count;

        double meanFrame = 0;
        for (double v : frameRms) meanFrame += v;
        meanFrame /= 12.0;
        double varFrame = 0;
        for (double v : frameRms) varFrame += (v - meanFrame) * (v - meanFrame);
        double stdRatio = meanFrame > 1e-5 ? Math.sqrt(varFrame / 12.0) / meanFrame : 0;

        String dbBand = approxDba < 46
                ? "quiet"
                : approxDba < 62
                    ? "moderate"
                    : approxDba < 76
                        ? "elevated"
                        : "loud";

        String category;
        double confidence;

        if (approxDba < 45.0) {
            category = "quiet_ambient";
            confidence = 0.82;
        } else if (approxDba >= 80.0 && crestFactor > 4.5 && stdRatio > 0.35) {
            category = "construction_activity";
            confidence = 0.72;
        } else if (approxDba >= 82.0) {
            category = "unusually_loud";
            confidence = 0.74;
        } else if (approxDba >= 69.0) {
            category = stdRatio < 0.28 ? "heavy_traffic" : "general_crowd";
            confidence = 0.71;
        } else if (approxDba >= 57.0) {
            category = zcrRate > 0.14 && stdRatio > 0.26 ? "general_crowd" : "moderate_traffic";
            confidence = 0.68;
        } else {
            category = "light_traffic";
            confidence = 0.66;
        }

        return new ClassificationResult(category, confidence, dbBand);
    }

    private String smoothCategory(String latest) {
        if (smoothingQueue.size() >= 3) smoothingQueue.removeFirst();
        smoothingQueue.addLast(latest);
        int matches = 0;
        for (String s : smoothingQueue) {
            if (s.equals(latest)) matches++;
        }
        if (matches >= 2 || smoothingQueue.size() < 2) return latest;
        return smoothingQueue.peekFirst();
    }

    private void emitObservation(String category, double confidence, String dbBand) {
        if (listener == null) return;
        try {
            JSONObject obj = new JSONObject();
            obj.put("soundCategory", category);
            obj.put("confidence", Math.round(confidence * 1000.0) / 1000.0);
            obj.put("soundLevelBand", dbBand);
            obj.put("sourceType", "ondevice_dsp");
            obj.put("observedAtMs", System.currentTimeMillis());
            listener.onObservation(obj.toString());
        } catch (JSONException ignored) {
        }
    }

    private void notifyState(String state, String detail) {
        if (listener != null) listener.onStateChanged(state, detail);
    }

    private void sleepQuietly(long ms) {
        try {
            Thread.sleep(ms);
        } catch (InterruptedException ignored) {
            Thread.currentThread().interrupt();
        }
    }

    public static final class ClassificationResult {
        public final String category;
        public final double confidence;
        public final String dbBand;

        public ClassificationResult(String category, double confidence, String dbBand) {
            this.category = category;
            this.confidence = confidence;
            this.dbBand = dbBand;
        }
    }
}
