package com.wayora.app;

import android.Manifest;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Color;
import android.os.Bundle;
import android.util.Base64;
import android.util.Log;
import android.view.Gravity;
import android.view.ViewGroup;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

import androidx.activity.ComponentActivity;
import androidx.annotation.NonNull;
import androidx.camera.core.CameraSelector;
import androidx.camera.core.ImageCapture;
import androidx.camera.core.ImageCaptureException;
import androidx.camera.core.ImageProxy;
import androidx.camera.core.Preview;
import androidx.camera.lifecycle.ProcessCameraProvider;
import androidx.camera.view.PreviewView;
import androidx.core.content.ContextCompat;

import com.google.common.util.concurrent.ListenableFuture;
import com.google.mlkit.vision.common.InputImage;
import com.google.mlkit.vision.text.TextRecognition;
import com.google.mlkit.vision.text.TextRecognizer;
import com.google.mlkit.vision.text.latin.TextRecognizerOptions;

import java.io.ByteArrayOutputStream;
import java.nio.ByteBuffer;
import java.util.concurrent.ExecutionException;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Native CameraX + Google ML Kit on-device text recognition scanner for vehicle plates.
 * Extracted text is strictly returned as an editable candidate for user confirmation;
 * captured photos remain local and are never uploaded automatically.
 */
public final class VehiclePlateScannerActivity extends ComponentActivity {
    public static final String EXTRA_RAW_TEXT = "raw_ocr_text";
    public static final String EXTRA_CANDIDATE_PLATE = "candidate_plate";
    public static final String EXTRA_PREVIEW_DATA_URL = "preview_data_url";

    private static final String TAG = "WayoraPlateScanner";
    private static final int CAMERA_REQ = 7201;
    private static final Pattern PLATE_PATTERN = Pattern.compile(
            "\\b([A-Z]{2}[\\s-]?[0-9]{1,2}[\\s-]?[A-Z]{0,3}[\\s-]?[0-9]{3,4}|[0-9]{2}[\\s-]?BH[\\s-]?[0-9]{4}[\\s-]?[A-Z]{1,2})\\b"
    );

    private PreviewView previewView;
    private ImageCapture imageCapture;
    private TextView statusLabel;
    private Button captureBtn;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.BLACK);

        previewView = new PreviewView(this);
        root.addView(previewView, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
        ));

        LinearLayout footer = new LinearLayout(this);
        footer.setOrientation(LinearLayout.VERTICAL);
        footer.setPadding(36, 28, 36, 48);
        footer.setBackgroundColor(Color.argb(215, 8, 15, 18));

        statusLabel = new TextView(this);
        statusLabel.setText("Align the vehicle number plate inside view. You will review & edit the result.");
        statusLabel.setTextColor(Color.rgb(226, 232, 240));
        statusLabel.setTextSize(13f);
        footer.addView(statusLabel);

        LinearLayout buttons = new LinearLayout(this);
        buttons.setOrientation(LinearLayout.HORIZONTAL);
        buttons.setPadding(0, 20, 0, 0);

        Button cancelBtn = new Button(this);
        cancelBtn.setText("Cancel");
        cancelBtn.setOnClickListener(v -> {
            setResult(RESULT_CANCELED);
            finish();
        });

        captureBtn = new Button(this);
        captureBtn.setText("Scan Plate");
        captureBtn.setBackgroundColor(Color.rgb(197, 243, 106));
        captureBtn.setTextColor(Color.rgb(15, 24, 10));
        captureBtn.setOnClickListener(v -> captureAndRecognize());

        LinearLayout.LayoutParams btnLp = new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f);
        btnLp.setMarginEnd(16);
        buttons.addView(cancelBtn, btnLp);
        buttons.addView(captureBtn, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));
        footer.addView(buttons);

        FrameLayout.LayoutParams footerLp = new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT,
                Gravity.BOTTOM
        );
        root.addView(footer, footerLp);
        setContentView(root);

        if (checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) {
            startCamera();
        } else {
            requestPermissions(new String[]{Manifest.permission.CAMERA}, CAMERA_REQ);
        }
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, @NonNull String[] permissions, @NonNull int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == CAMERA_REQ) {
            if (grantResults.length > 0 && grantResults[0] == PackageManager.PERMISSION_GRANTED) {
                startCamera();
            } else {
                Toast.makeText(this, "Camera permission is required to scan a vehicle plate.", Toast.LENGTH_LONG).show();
                setResult(RESULT_CANCELED);
                finish();
            }
        }
    }

    private void startCamera() {
        ListenableFuture<ProcessCameraProvider> future = ProcessCameraProvider.getInstance(this);
        future.addListener(() -> {
            try {
                ProcessCameraProvider provider = future.get();
                Preview preview = new Preview.Builder().build();
                preview.setSurfaceProvider(previewView.getSurfaceProvider());

                imageCapture = new ImageCapture.Builder()
                        .setCaptureMode(ImageCapture.CAPTURE_MODE_MINIMIZE_LATENCY)
                        .build();

                provider.unbindAll();
                provider.bindToLifecycle(this, CameraSelector.DEFAULT_BACK_CAMERA, preview, imageCapture);
            } catch (ExecutionException | InterruptedException | RuntimeException e) {
                Log.e(TAG, "CameraX initialization failed.", e);
                statusLabel.setText("Camera preview unavailable; enter plate manually.");
                if (e instanceof InterruptedException) Thread.currentThread().interrupt();
            }
        }, ContextCompat.getMainExecutor(this));
    }

    private void captureAndRecognize() {
        if (imageCapture == null) {
            Toast.makeText(this, "Camera is still starting…", Toast.LENGTH_SHORT).show();
            return;
        }
        captureBtn.setEnabled(false);
        statusLabel.setText("Reading registration text on-device…");

        imageCapture.takePicture(ContextCompat.getMainExecutor(this), new ImageCapture.OnImageCapturedCallback() {
            @Override
            public void onCaptureSuccess(@NonNull ImageProxy imageProxy) {
                try {
                    Bitmap bitmap = imageProxyToBitmap(imageProxy);
                    if (bitmap == null) {
                        returnResult("", "", "");
                        return;
                    }
                    int rot = imageProxy.getImageInfo().getRotationDegrees();
                    InputImage input = InputImage.fromBitmap(bitmap, rot);
                    TextRecognizer recognizer = TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS);
                    recognizer.process(input)
                            .addOnSuccessListener(text -> {
                                String raw = text == null ? "" : text.getText();
                                String candidate = extractPlate(raw);
                                String previewUrl = encodeSmallPreview(bitmap);
                                recognizer.close();
                                returnResult(raw, candidate, previewUrl);
                            })
                            .addOnFailureListener(err -> {
                                Log.w(TAG, "ML Kit OCR failed.", err);
                                recognizer.close();
                                returnResult("", "", encodeSmallPreview(bitmap));
                            });
                } finally {
                    imageProxy.close();
                }
            }

            @Override
            public void onError(@NonNull ImageCaptureException exception) {
                Log.w(TAG, "Plate capture failed.", exception);
                captureBtn.setEnabled(true);
                statusLabel.setText("Capture failed — retry or close to enter manually.");
            }
        });
    }

    private void returnResult(String raw, String candidate, String previewDataUrl) {
        Intent out = new Intent();
        out.putExtra(EXTRA_RAW_TEXT, raw == null ? "" : raw);
        out.putExtra(EXTRA_CANDIDATE_PLATE, candidate == null ? "" : candidate);
        out.putExtra(EXTRA_PREVIEW_DATA_URL, previewDataUrl == null ? "" : previewDataUrl);
        setResult(RESULT_OK, out);
        finish();
    }

    private static Bitmap imageProxyToBitmap(ImageProxy proxy) {
        ImageProxy.PlaneProxy[] planes = proxy.getPlanes();
        if (planes.length == 0) return null;
        ByteBuffer buffer = planes[0].getBuffer();
        byte[] bytes = new byte[buffer.remaining()];
        buffer.get(bytes);
        return BitmapFactory.decodeByteArray(bytes, 0, bytes.length);
    }

    private static String encodeSmallPreview(Bitmap src) {
        try {
            int maxDim = 480;
            int w = src.getWidth();
            int h = src.getHeight();
            float scale = Math.min(1f, (float) maxDim / Math.max(w, h));
            Bitmap scaled = Bitmap.createScaledBitmap(src, Math.max(1, Math.round(w * scale)), Math.max(1, Math.round(h * scale)), true);
            ByteArrayOutputStream baos = new ByteArrayOutputStream();
            scaled.compress(Bitmap.CompressFormat.JPEG, 68, baos);
            return "data:image/jpeg;base64," + Base64.encodeToString(baos.toByteArray(), Base64.NO_WRAP);
        } catch (RuntimeException ignored) {
            return "";
        }
    }

    private static String extractPlate(String raw) {
        if (raw == null) return "";
        String clean = raw.toUpperCase().replaceAll("[^A-Z0-9\\s-]", " ").replaceAll("\\s+", " ").trim();
        Matcher m = PLATE_PATTERN.matcher(clean);
        if (m.find()) return m.group(1).trim();
        return "";
    }
}
