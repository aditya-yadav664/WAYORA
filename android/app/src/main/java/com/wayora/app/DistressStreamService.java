package com.wayora.app;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ServiceInfo;
import android.graphics.ImageFormat;
import android.graphics.Rect;
import android.graphics.YuvImage;
import android.hardware.camera2.CameraCaptureSession;
import android.hardware.camera2.CameraCharacteristics;
import android.hardware.camera2.CameraDevice;
import android.hardware.camera2.CameraManager;
import android.hardware.camera2.CaptureRequest;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.media.AudioFormat;
import android.media.AudioRecord;
import android.media.Image;
import android.media.ImageReader;
import android.media.MediaRecorder;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.IBinder;
import android.os.PowerManager;
import android.util.Base64;
import android.util.Log;

import androidx.annotation.NonNull;
import androidx.core.app.NotificationCompat;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.Collections;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * Explicit user-triggered Foreground SOS Service with independent GPS, Camera, Mic, and Video Quality
 * channels ("battery" relay vs "hd_video" smooth video) streaming even when minimized or screen-off.
 */
public class DistressStreamService extends Service implements LocationListener {
    private static final String TAG = "WayoraDistressStream";

    public static final String ACTION_START = "com.wayora.app.sos.START";
    public static final String ACTION_UPDATE_CHANNELS = "com.wayora.app.sos.UPDATE_CHANNELS";
    public static final String ACTION_STOP = "com.wayora.app.sos.STOP";
    public static final String ACTION_STATE_BROADCAST = "com.wayora.app.sos.STATE";
    public static final String EXTRA_SESSION_ID = "session_id";
    public static final String EXTRA_SUPABASE_URL = "supabase_url";
    public static final String EXTRA_SUPABASE_KEY = "supabase_key";
    public static final String EXTRA_SHARE_CAMERA = "share_camera";
    public static final String EXTRA_SHARE_MIC = "share_mic";
    public static final String EXTRA_SHARE_GPS = "share_gps";
    public static final String EXTRA_VIDEO_QUALITY = "video_quality";
    public static final String EXTRA_ACTIVE = "active";

    private static final String CHANNEL_ID = "wayora_sos_stream_v1";
    private static final int NOTIFICATION_ID = 7201;
    private static final int AUDIO_SAMPLE_RATE = 16000;
    private static final int AUDIO_CHUNK_SAMPLES = AUDIO_SAMPLE_RATE * 2 + (AUDIO_SAMPLE_RATE / 2);

    private static volatile boolean streamingActive = false;
    private static volatile String activeSessionId = "";

    private final AtomicBoolean running = new AtomicBoolean(false);
    private final RealtimeBroadcastClient mediaClient = new RealtimeBroadcastClient();
    private final RealtimeBroadcastClient trackClient = new RealtimeBroadcastClient();

    private PowerManager.WakeLock wakeLock;
    private LocationManager locationManager;
    private boolean shareCamera = true;
    private boolean shareMic = true;
    private boolean shareGps = true;
    private String videoQuality = "battery"; // "battery" | "hd_video"

    private HandlerThread cameraThread;
    private Handler cameraHandler;
    private CameraDevice cameraDevice;
    private CameraCaptureSession captureSession;
    private ImageReader imageReader;
    private int cameraSensorOrientation = 90;
    private boolean cameraFrontFacing = false;
    private long lastFrameSentAt = 0L;
    private long lastReadySentAt = 0L;
    private long lastGpsSentAt = 0L;

    private Thread audioThread;
    private AudioRecord audioRecord;

    @Override
    public void onCreate() {
        super.onCreate();
        createNotificationChannel();
        locationManager = (LocationManager) getSystemService(LOCATION_SERVICE);
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        String action = intent != null && intent.getAction() != null ? intent.getAction() : ACTION_START;
        if (ACTION_STOP.equals(action)) {
            stopAll();
            return START_NOT_STICKY;
        }

        if (ACTION_UPDATE_CHANNELS.equals(action)) {
            if (!running.get() || intent == null) return START_NOT_STICKY;
            boolean nextCam = intent.getBooleanExtra(EXTRA_SHARE_CAMERA, shareCamera);
            boolean nextMic = intent.getBooleanExtra(EXTRA_SHARE_MIC, shareMic);
            boolean nextGps = intent.getBooleanExtra(EXTRA_SHARE_GPS, shareGps);
            String nextQual = intent.getStringExtra(EXTRA_VIDEO_QUALITY);
            if (nextQual == null || (!nextQual.equals("hd_video") && !nextQual.equals("battery"))) {
                nextQual = videoQuality;
            }
            applyChannelUpdates(nextCam, nextMic, nextGps, nextQual);
            return START_STICKY;
        }

        String sid = intent != null ? intent.getStringExtra(EXTRA_SESSION_ID) : "";
        String sbUrl = intent != null ? intent.getStringExtra(EXTRA_SUPABASE_URL) : "";
        String sbKey = intent != null ? intent.getStringExtra(EXTRA_SUPABASE_KEY) : "";
        if (sid == null || sid.trim().isEmpty() || sbUrl == null || sbUrl.trim().isEmpty()
                || sbKey == null || sbKey.trim().isEmpty()) {
            stopAll();
            return START_NOT_STICKY;
        }

        activeSessionId = sid.trim();
        shareCamera = intent.getBooleanExtra(EXTRA_SHARE_CAMERA, true);
        shareMic = intent.getBooleanExtra(EXTRA_SHARE_MIC, true);
        shareGps = intent.getBooleanExtra(EXTRA_SHARE_GPS, true);
        String q = intent.getStringExtra(EXTRA_VIDEO_QUALITY);
        videoQuality = "hd_video".equals(q) ? "hd_video" : "battery";

        if (!shareCamera && !shareMic && !shareGps) {
            stopAll();
            return START_NOT_STICKY;
        }

        if (!promoteForeground()) {
            stopAll();
            return START_NOT_STICKY;
        }

        running.set(true);
        streamingActive = true;
        acquireWakeLock();
        if (shareCamera || shareMic) {
            mediaClient.connect(sbUrl, sbKey, "wayora-distress-rtc-" + activeSessionId);
        } else {
            mediaClient.disconnect();
        }
        if (shareGps) {
            trackClient.connect(sbUrl, sbKey, "wayora-track-" + activeSessionId);
        } else {
            trackClient.disconnect();
        }
        syncHardwareChannels();
        emitStateBroadcast(true);
        return START_STICKY;
    }

    private void applyChannelUpdates(boolean nextCam, boolean nextMic, boolean nextGps, String nextQual) {
        boolean qualChanged = !nextQual.equals(videoQuality);
        shareCamera = nextCam;
        shareMic = nextMic;
        shareGps = nextGps;
        videoQuality = nextQual;

        if (!shareCamera && !shareMic && !shareGps) {
            stopAll();
            return;
        }
        if (qualChanged && cameraDevice != null) {
            stopCameraCapture();
        }
        syncHardwareChannels();
        updateOngoingNotification();
        emitStateBroadcast(true);
    }

    private void syncHardwareChannels() {
        if (shareCamera && checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) {
            if (cameraDevice == null) startCameraCapture();
        } else {
            stopCameraCapture();
        }

        if (shareMic && checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
            if (audioThread == null || !audioThread.isAlive()) startAudioCapture();
        } else {
            stopAudioCapture();
        }

        if (shareGps) {
            startLocationUpdates();
        } else {
            stopLocationUpdates();
        }
    }

    private boolean promoteForeground() {
        Notification notification = buildOngoingNotification();
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                int types = 0;
                if (shareCamera && checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) {
                    types |= ServiceInfo.FOREGROUND_SERVICE_TYPE_CAMERA;
                }
                if (shareMic && checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
                    types |= ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE;
                }
                if (shareGps && (checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
                        || checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED)) {
                    types |= ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION;
                }
                if (types == 0) types = ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC;
                try {
                    startForeground(NOTIFICATION_ID, notification, types);
                } catch (SecurityException elevatedDenied) {
                    Log.w(TAG, "Elevated FGS type denied from background; falling back to dataSync", elevatedDenied);
                    startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC);
                }
            } else {
                startForeground(NOTIFICATION_ID, notification);
            }
            return true;
        } catch (Throwable failure) {
            Log.e(TAG, "Could not promote DistressStreamService foreground", failure);
            return false;
        }
    }

    @SuppressLint("MissingPermission")
    private void startCameraCapture() {
        if (cameraDevice != null || checkSelfPermission(Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) return;
        cameraThread = new HandlerThread("WayoraSosCam");
        cameraThread.start();
        cameraHandler = new Handler(cameraThread.getLooper());

        CameraManager cm = (CameraManager) getSystemService(CAMERA_SERVICE);
        if (cm == null) return;
        final boolean isHd = "hd_video".equals(videoQuality);
        final int width = isHd ? 480 : 320;
        final int height = isHd ? 360 : 240;
        final int jpegQual = isHd ? 58 : 45;
        final long intervalMs = isHd ? 140L : 1600L; // ~7 fps smooth stream vs 1.6s battery relay

        try {
            String chosenId = null;
            int chosenOrient = 90;
            boolean chosenFront = false;
            for (String id : cm.getCameraIdList()) {
                CameraCharacteristics chars = cm.getCameraCharacteristics(id);
                Integer facing = chars.get(CameraCharacteristics.LENS_FACING);
                Integer orient = chars.get(CameraCharacteristics.SENSOR_ORIENTATION);
                if (facing != null && facing == CameraCharacteristics.LENS_FACING_BACK) {
                    chosenId = id;
                    chosenOrient = orient != null ? orient : 90;
                    chosenFront = false;
                    break;
                }
                if (chosenId == null) {
                    chosenId = id;
                    chosenOrient = orient != null ? orient : 90;
                    chosenFront = facing != null && facing == CameraCharacteristics.LENS_FACING_FRONT;
                }
            }
            if (chosenId == null) return;
            cameraSensorOrientation = chosenOrient;
            cameraFrontFacing = chosenFront;

            imageReader = ImageReader.newInstance(width, height, ImageFormat.YUV_420_888, 2);
            imageReader.setOnImageAvailableListener(reader -> {
                Image image = null;
                try {
                    image = reader.acquireLatestImage();
                    if (image == null || !running.get() || !shareCamera) return;
                    long now = System.currentTimeMillis();
                    if (now - lastReadySentAt >= 3200L) {
                        lastReadySentAt = now;
                        mediaClient.sendBroadcast("host_ready", new JSONObject().put("ts", now));
                    }
                    if (now - lastFrameSentAt < intervalMs || !mediaClient.isReady()) return;
                    lastFrameSentAt = now;
                    String dataUrl = yuvImageToJpegDataUrl(image, jpegQual);
                    if (dataUrl != null) {
                        mediaClient.sendBroadcast("distress_frame", new JSONObject()
                                .put("frame", dataUrl)
                                .put("ts", now));
                    }
                } catch (Throwable ignored) {
                } finally {
                    if (image != null) image.close();
                }
            }, cameraHandler);

            cm.openCamera(chosenId, new CameraDevice.StateCallback() {
                @Override
                public void onOpened(@NonNull CameraDevice camera) {
                    if (!running.get() || !shareCamera) {
                        camera.close();
                        return;
                    }
                    cameraDevice = camera;
                    try {
                        CaptureRequest.Builder req = camera.createCaptureRequest(CameraDevice.TEMPLATE_PREVIEW);
                        req.addTarget(imageReader.getSurface());
                        req.set(CaptureRequest.CONTROL_AF_MODE, CaptureRequest.CONTROL_AF_MODE_CONTINUOUS_PICTURE);
                        camera.createCaptureSession(
                                Collections.singletonList(imageReader.getSurface()),
                                new CameraCaptureSession.StateCallback() {
                                    @Override
                                    public void onConfigured(@NonNull CameraCaptureSession session) {
                                        if (!running.get() || !shareCamera) return;
                                        captureSession = session;
                                        try {
                                            session.setRepeatingRequest(req.build(), null, cameraHandler);
                                        } catch (Throwable ignored) {}
                                    }

                                    @Override public void onConfigureFailed(@NonNull CameraCaptureSession session) {}
                                },
                                cameraHandler
                        );
                    } catch (Throwable t) {
                        Log.w(TAG, "SOS camera repeating capture failed", t);
                    }
                }

                @Override
                public void onDisconnected(@NonNull CameraDevice camera) {
                    camera.close();
                    if (cameraDevice == camera) cameraDevice = null;
                }

                @Override
                public void onError(@NonNull CameraDevice camera, int error) {
                    camera.close();
                    if (cameraDevice == camera) cameraDevice = null;
                }
            }, cameraHandler);
        } catch (Throwable t) {
            Log.w(TAG, "SOS Camera2 init failed", t);
        }
    }

    private void stopCameraCapture() {
        if (captureSession != null) {
            try { captureSession.close(); } catch (Throwable ignored) {}
            captureSession = null;
        }
        if (cameraDevice != null) {
            try { cameraDevice.close(); } catch (Throwable ignored) {}
            cameraDevice = null;
        }
        if (imageReader != null) {
            try { imageReader.close(); } catch (Throwable ignored) {}
            imageReader = null;
        }
        if (cameraThread != null) {
            cameraThread.quitSafely();
            cameraThread = null;
        }
    }

    /**
     * Converts Camera2 YUV_420_888 to tightly-packed NV21 respecting rowStride & pixelStride
     * (fixes diagonal/horizontal glitch lines on 480x360 HD streams where hardware rowStride != width)
     * and rotates upright using camera sensor orientation.
     */
    private String yuvImageToJpegDataUrl(Image image, int jpegQual) {
        Image.Plane[] planes = image.getPlanes();
        if (planes.length < 3) return null;
        int w = image.getWidth();
        int h = image.getHeight();
        if (w <= 0 || h <= 0) return null;

        byte[] nv21 = new byte[w * h * 3 / 2];

        ByteBuffer yBuf = planes[0].getBuffer();
        int yRowStride = planes[0].getRowStride();
        int yPixelStride = planes[0].getPixelStride();
        int dst = 0;
        if (yPixelStride == 1 && yRowStride == w) {
            yBuf.get(nv21, 0, w * h);
            dst = w * h;
        } else {
            byte[] rowData = new byte[yRowStride];
            for (int r = 0; r < h; r++) {
                yBuf.position(r * yRowStride);
                if (yPixelStride == 1) {
                    yBuf.get(nv21, dst, w);
                    dst += w;
                } else {
                    int toRead = Math.min(yRowStride, yBuf.remaining());
                    yBuf.get(rowData, 0, toRead);
                    for (int c = 0; c < w; c++) {
                        nv21[dst++] = rowData[c * yPixelStride];
                    }
                }
            }
        }

        ByteBuffer uBuf = planes[1].getBuffer();
        ByteBuffer vBuf = planes[2].getBuffer();
        int uRowStride = planes[1].getRowStride();
        int uPixelStride = planes[1].getPixelStride();
        int vRowStride = planes[2].getRowStride();
        int vPixelStride = planes[2].getPixelStride();
        int chromaH = h / 2;
        int chromaW = w / 2;

        // Fast path when UV planes are standard semi-planar NV21 without row padding.
        if (uPixelStride == 2 && vPixelStride == 2 && uRowStride == w && vRowStride == w && yRowStride == w) {
            int uvCopy = Math.min(vBuf.remaining(), (w * h) / 2);
            vBuf.get(nv21, dst, uvCopy);
        } else {
            for (int r = 0; r < chromaH; r++) {
                int vBase = r * vRowStride;
                int uBase = r * uRowStride;
                for (int c = 0; c < chromaW; c++) {
                    nv21[dst++] = vBuf.get(vBase + c * vPixelStride);
                    nv21[dst++] = uBuf.get(uBase + c * uPixelStride);
                }
            }
        }

        YuvImage yuv = new YuvImage(nv21, ImageFormat.NV21, w, h, null);
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        yuv.compressToJpeg(new Rect(0, 0, w, h), jpegQual, out);
        byte[] jpegBytes = out.toByteArray();

        if (cameraSensorOrientation != 0) {
            try {
                android.graphics.Bitmap bmp = android.graphics.BitmapFactory.decodeByteArray(jpegBytes, 0, jpegBytes.length);
                if (bmp != null) {
                    android.graphics.Matrix m = new android.graphics.Matrix();
                    m.postRotate(cameraSensorOrientation);
                    if (cameraFrontFacing) m.postScale(-1f, 1f);
                    android.graphics.Bitmap rotated = android.graphics.Bitmap.createBitmap(
                            bmp, 0, 0, bmp.getWidth(), bmp.getHeight(), m, true);
                    ByteArrayOutputStream rotOut = new ByteArrayOutputStream();
                    rotated.compress(android.graphics.Bitmap.CompressFormat.JPEG, jpegQual, rotOut);
                    if (rotated != bmp) rotated.recycle();
                    bmp.recycle();
                    jpegBytes = rotOut.toByteArray();
                }
            } catch (Throwable ignored) {}
        }

        return "data:image/jpeg;base64," + Base64.encodeToString(jpegBytes, Base64.NO_WRAP);
    }

    @SuppressLint("MissingPermission")
    private void startAudioCapture() {
        if ((audioThread != null && audioThread.isAlive())
                || checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) return;
        audioThread = new Thread(() -> {
            int minBuf = AudioRecord.getMinBufferSize(
                    AUDIO_SAMPLE_RATE, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT);
            int bufBytes = Math.max(minBuf * 2, 16384);
            AudioRecord rec = null;
            for (int src : new int[]{MediaRecorder.AudioSource.VOICE_RECOGNITION, MediaRecorder.AudioSource.MIC}) {
                try {
                    AudioRecord c = new AudioRecord(
                            src, AUDIO_SAMPLE_RATE, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT, bufBytes);
                    if (c.getState() == AudioRecord.STATE_INITIALIZED) {
                        rec = c;
                        break;
                    }
                    c.release();
                } catch (Throwable ignored) {}
            }
            if (rec == null) return;
            audioRecord = rec;
            try {
                rec.startRecording();
            } catch (Throwable t) {
                rec.release();
                audioRecord = null;
                return;
            }

            short[] chunk = new short[AUDIO_CHUNK_SAMPLES];
            short[] frame = new short[1600];
            int offset = 0;
            while (running.get() && shareMic) {
                int r = rec.read(frame, 0, frame.length);
                if (r <= 0) {
                    if (r < 0) break;
                    continue;
                }
                int copy = Math.min(r, chunk.length - offset);
                System.arraycopy(frame, 0, chunk, offset, copy);
                offset += copy;
                if (offset >= chunk.length) {
                    String dataUrl = encodeWavDataUrl(chunk, chunk.length);
                    Arrays.fill(chunk, (short) 0);
                    offset = 0;
                    if (mediaClient.isReady()) {
                        try {
                            mediaClient.sendBroadcast("distress_audio", new JSONObject()
                                    .put("dataUrl", dataUrl)
                                    .put("ts", System.currentTimeMillis()));
                        } catch (Throwable ignored) {}
                    }
                }
            }
            try { rec.stop(); } catch (Throwable ignored) {}
            try { rec.release(); } catch (Throwable ignored) {}
            if (audioRecord == rec) audioRecord = null;
        }, "WayoraSosAudio");
        audioThread.start();
    }

    private void stopAudioCapture() {
        AudioRecord rec = audioRecord;
        audioRecord = null;
        if (rec != null) {
            try { rec.stop(); } catch (Throwable ignored) {}
            try { rec.release(); } catch (Throwable ignored) {}
        }
        if (audioThread != null && audioThread.isAlive()) {
            audioThread.interrupt();
            try { audioThread.join(350L); } catch (InterruptedException ignored) {}
            audioThread = null;
        }
    }

    private String encodeWavDataUrl(short[] samples, int count) {
        int dataBytes = count * 2;
        ByteBuffer buf = ByteBuffer.allocate(44 + dataBytes).order(ByteOrder.LITTLE_ENDIAN);
        buf.put("RIFF".getBytes(StandardCharsets.US_ASCII));
        buf.putInt(36 + dataBytes);
        buf.put("WAVE".getBytes(StandardCharsets.US_ASCII));
        buf.put("fmt ".getBytes(StandardCharsets.US_ASCII));
        buf.putInt(16);
        buf.putShort((short) 1);
        buf.putShort((short) 1);
        buf.putInt(AUDIO_SAMPLE_RATE);
        buf.putInt(AUDIO_SAMPLE_RATE * 2);
        buf.putShort((short) 2);
        buf.putShort((short) 16);
        buf.put("data".getBytes(StandardCharsets.US_ASCII));
        buf.putInt(dataBytes);
        for (int i = 0; i < count; i++) buf.putShort(samples[i]);
        return "data:audio/wav;base64," + Base64.encodeToString(buf.array(), Base64.NO_WRAP);
    }

    @SuppressLint("MissingPermission")
    private void startLocationUpdates() {
        if (locationManager == null) return;
        try {
            if (checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
                    && locationManager.isProviderEnabled(LocationManager.GPS_PROVIDER)) {
                locationManager.requestLocationUpdates(LocationManager.GPS_PROVIDER, 4000L, 6f, this);
            } else if (checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED
                    && locationManager.isProviderEnabled(LocationManager.NETWORK_PROVIDER)) {
                locationManager.requestLocationUpdates(LocationManager.NETWORK_PROVIDER, 5000L, 10f, this);
            }
        } catch (Throwable ignored) {}
    }

    private void stopLocationUpdates() {
        if (locationManager != null) {
            try { locationManager.removeUpdates(this); } catch (Throwable ignored) {}
        }
    }

    @Override
    public void onLocationChanged(@NonNull Location loc) {
        if (!running.get() || !shareGps || !trackClient.isReady()) return;
        long now = System.currentTimeMillis();
        if (now - lastGpsSentAt < 3800L) return;
        lastGpsSentAt = now;
        try {
            JSONObject payload = new JSONObject();
            payload.put("sid", activeSessionId);
            payload.put("travelerName", "Wayora Commuter");
            payload.put("destinationLabel", "Live Guardian Session");
            payload.put("coords", new JSONArray().put(loc.getLongitude()).put(loc.getLatitude()));
            payload.put("accuracyM", loc.hasAccuracy() ? Math.round(loc.getAccuracy()) : 25);
            payload.put("speedMs", loc.hasSpeed() ? loc.getSpeed() : JSONObject.NULL);
            payload.put("connectionState", "online");
            payload.put("updatedAt", now);
            trackClient.sendBroadcast("loc", payload);
        } catch (Throwable ignored) {}
    }

    @Override public void onStatusChanged(String provider, int status, Bundle extras) {}
    @Override public void onProviderEnabled(@NonNull String provider) {}
    @Override public void onProviderDisabled(@NonNull String provider) {}

    private void stopAll() {
        running.set(false);
        streamingActive = false;
        activeSessionId = "";
        try {
            mediaClient.sendBroadcast("host_stopped", new JSONObject().put("ts", System.currentTimeMillis()));
        } catch (Throwable ignored) {}
        mediaClient.disconnect();
        trackClient.disconnect();
        stopCameraCapture();
        stopAudioCapture();
        stopLocationUpdates();
        if (wakeLock != null && wakeLock.isHeld()) {
            try { wakeLock.release(); } catch (Throwable ignored) {}
        }
        emitStateBroadcast(false);
        stopForeground(STOP_FOREGROUND_REMOVE);
        stopSelf();
    }

    private void emitStateBroadcast(boolean active) {
        sendBroadcast(new Intent(ACTION_STATE_BROADCAST)
                .setPackage(getPackageName())
                .putExtra(EXTRA_ACTIVE, active)
                .putExtra(EXTRA_SESSION_ID, activeSessionId));
    }

    private void acquireWakeLock() {
        try {
            PowerManager pm = (PowerManager) getSystemService(POWER_SERVICE);
            if (pm != null && (wakeLock == null || !wakeLock.isHeld())) {
                wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "wayora:sos_stream");
                wakeLock.setReferenceCounted(false);
                wakeLock.acquire(60 * 60 * 1000L);
            }
        } catch (Throwable ignored) {}
    }

    private String channelSummary() {
        StringBuilder sb = new StringBuilder("Sharing: ");
        if (shareGps) sb.append("GPS ");
        if (shareCamera) sb.append("Camera(").append("hd_video".equals(videoQuality) ? "HD" : "Battery").append(") ");
        if (shareMic) sb.append("Mic");
        return sb.toString().trim() + " · works minimized/screen off";
    }

    private Notification buildOngoingNotification() {
        Intent openIntent = new Intent(this, WayoraActivity.class)
                .setAction(WayoraActivity.ACTION_OPEN_LIVE_NAVIGATION)
                .putExtra("open_explore", true)
                .addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent openPi = PendingIntent.getActivity(
                this, 7202, openIntent, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);

        Intent stopIntent = new Intent(this, DistressStreamService.class).setAction(ACTION_STOP);
        PendingIntent stopPi = PendingIntent.getService(
                this, 7203, stopIntent, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);

        return new NotificationCompat.Builder(this, CHANNEL_ID)
                .setSmallIcon(R.mipmap.ic_launcher)
                .setContentTitle("WAYORA Guardian Stream Active")
                .setContentText(channelSummary())
                .setOngoing(true)
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setContentIntent(openPi)
                .addAction(0, "Stop", stopPi)
                .build();
    }

    private void updateOngoingNotification() {
        NotificationManager nm = getSystemService(NotificationManager.class);
        if (nm != null) nm.notify(NOTIFICATION_ID, buildOngoingNotification());
    }

    private void createNotificationChannel() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager nm = getSystemService(NotificationManager.class);
        if (nm == null) return;
        NotificationChannel ch = new NotificationChannel(
                CHANNEL_ID, "WAYORA SOS Live Stream", NotificationManager.IMPORTANCE_HIGH);
        nm.createNotificationChannel(ch);
    }

    @Override
    public void onDestroy() {
        running.set(false);
        streamingActive = false;
        stopCameraCapture();
        stopAudioCapture();
        stopLocationUpdates();
        mediaClient.disconnect();
        trackClient.disconnect();
        super.onDestroy();
    }

    @Override public IBinder onBind(Intent intent) { return null; }
    public static boolean isStreaming() { return streamingActive; }
    public static String getActiveSessionId() { return activeSessionId; }
}
