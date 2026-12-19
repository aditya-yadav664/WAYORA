package com.wayora.app;

import android.content.Context;
import android.hardware.Sensor;
import android.hardware.SensorEvent;
import android.hardware.SensorEventListener;
import android.hardware.SensorManager;
import android.util.Log;

import org.json.JSONException;
import org.json.JSONObject;

/**
 * Transparent rule-based Two-Wheeler Passive Road-Condition Anomaly Detector.
 * - Uses SensorManager Accelerometer + Gyroscope ONLY when explicitly enabled during a ride session.
 * - Filters out phone pickup / rotation / normal handling via gyroscope angular velocity threshold.
 * - Never uploads raw sensor streams; emits only compact candidate anomalies after cooldown debouncing.
 */
public final class RoadConditionSensorManager implements SensorEventListener {
    public interface AnomalyListener {
        void onCandidateAnomaly(String jsonPayload);
    }

    private static final String TAG = "WayoraRoadSensors";
    private static final double GRAVITY = 9.80665;
    private static final double GYRO_HANDLING_LIMIT_RAD_S = 1.65;
    private static final long CANDIDATE_COOLDOWN_MS = 4000L;

    private final SensorManager sensorManager;
    private final Sensor accelSensor;
    private final Sensor gyroSensor;
    private final AnomalyListener listener;

    private volatile boolean enabled;
    private double lastGyroNorm;
    private long lastGyroUpdatedAt;
    private long lastCandidateAt;
    private int sustainedRoughCount;
    private double filteredMag = GRAVITY;

    public RoadConditionSensorManager(Context context, AnomalyListener listener) {
        this.sensorManager = (SensorManager) context.getApplicationContext().getSystemService(Context.SENSOR_SERVICE);
        this.accelSensor = sensorManager != null ? sensorManager.getDefaultSensor(Sensor.TYPE_ACCELEROMETER) : null;
        this.gyroSensor = sensorManager != null ? sensorManager.getDefaultSensor(Sensor.TYPE_GYROSCOPE) : null;
        this.listener = listener;
    }

    public boolean isHardwareSupported() {
        return accelSensor != null;
    }

    public boolean isRunning() {
        return enabled;
    }

    public synchronized boolean startRideMonitoring() {
        if (sensorManager == null || accelSensor == null) return false;
        if (enabled) return true;
        enabled = true;
        sustainedRoughCount = 0;
        filteredMag = GRAVITY;
        sensorManager.registerListener(this, accelSensor, SensorManager.SENSOR_DELAY_NORMAL);
        if (gyroSensor != null) {
            sensorManager.registerListener(this, gyroSensor, SensorManager.SENSOR_DELAY_NORMAL);
        }
        Log.i(TAG, "Two-wheeler road-condition sensor monitoring started.");
        return true;
    }

    public synchronized void stopRideMonitoring() {
        if (!enabled) return;
        enabled = false;
        if (sensorManager != null) {
            sensorManager.unregisterListener(this);
        }
        sustainedRoughCount = 0;
        Log.i(TAG, "Two-wheeler road-condition sensor monitoring stopped.");
    }

    @Override
    public void onSensorChanged(SensorEvent event) {
        if (!enabled || event == null) return;
        long now = System.currentTimeMillis();

        if (event.sensor.getType() == Sensor.TYPE_GYROSCOPE) {
            double wx = event.values[0];
            double wy = event.values[1];
            double wz = event.values[2];
            lastGyroNorm = Math.sqrt(wx * wx + wy * wy + wz * wz);
            lastGyroUpdatedAt = now;
            return;
        }

        if (event.sensor.getType() != Sensor.TYPE_ACCELEROMETER) return;
        double ax = event.values[0];
        double ay = event.values[1];
        double az = event.values[2];
        double mag = Math.sqrt(ax * ax + ay * ay + az * az);

        // Exponential baseline to adapt gently to road slope & steady riding gravity
        filteredMag = filteredMag * 0.88 + mag * 0.12;
        double deltaG = Math.abs(mag - filteredMag) / GRAVITY;

        // Filter out phone handling / rotation using fresh gyroscope reading
        boolean phoneBeingRotated = (now - lastGyroUpdatedAt < 600L) && (lastGyroNorm > GYRO_HANDLING_LIMIT_RAD_S);
        if (phoneBeingRotated) {
            sustainedRoughCount = 0;
            return;
        }

        if (deltaG >= 0.42 && deltaG <= 1.25) {
            sustainedRoughCount++;
        } else if (deltaG < 0.25) {
            sustainedRoughCount = Math.max(0, sustainedRoughCount - 1);
        }

        if (now - lastCandidateAt < CANDIDATE_COOLDOWN_MS) return;

        String candidateType = null;
        if (deltaG > 1.45) {
            candidateType = "pothole";
        } else if (deltaG > 0.85) {
            candidateType = "speed_breaker";
        } else if (sustainedRoughCount >= 8) {
            candidateType = "rough_road";
            sustainedRoughCount = 0;
        }

        if (candidateType != null) {
            lastCandidateAt = now;
            emitCandidate(candidateType, deltaG, now);
        }
    }

    private void emitCandidate(String anomalyType, double peakG, long timestampMs) {
        if (listener == null) return;
        try {
            JSONObject obj = new JSONObject();
            obj.put("anomalyType", anomalyType);
            obj.put("peakG", Math.round(peakG * 100.0) / 100.0);
            obj.put("gyroStability", Math.round(lastGyroNorm * 100.0) / 100.0);
            obj.put("observedAtMs", timestampMs);
            listener.onCandidateAnomaly(obj.toString());
        } catch (JSONException ignored) {
        }
    }

    @Override
    public void onAccuracyChanged(Sensor sensor, int accuracy) {
    }
}
