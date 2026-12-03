package com.wayora.app;

import android.Manifest;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.res.ColorStateList;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.media.AudioFormat;
import android.media.AudioRecord;
import android.media.MediaRecorder;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.Bundle;
import android.os.Process;
import android.os.SystemClock;
import android.util.Log;
import android.util.Base64;
import android.view.View;
import android.view.Gravity;
import android.view.Window;
import android.view.animation.DecelerateInterpolator;
import android.webkit.CookieManager;
import android.webkit.GeolocationPermissions;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;
import android.widget.Toast;

import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;

import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.URLConnection;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

public final class WayoraActivity extends Activity {
    public static final String ACTION_STOP_NAVIGATION_FROM_NOTIFICATION =
            "com.wayora.app.action.STOP_NAVIGATION_FROM_NOTIFICATION";
    private static final String TAG = "Wayora";
    private static final String APP_HOST = "wayora.app";
    private static final String APP_URL = "https://wayora.app/explore";
    private static final int LOCATION_PERMISSION_REQUEST = 7101;
    private static final int MEDIA_PERMISSION_REQUEST = 7102;
    private static final int FILE_PICKER_REQUEST = 7103;
    private static final int NAVIGATION_NOTIFICATION_PERMISSION_REQUEST = 7104;

    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private WebView webView;
    private boolean pageReady;
    private Uri pendingOAuthCallback;
    private int callbackAttempts;
    private GeolocationPermissions.Callback pendingLocationCallback;
    private String pendingLocationOrigin;
    private PermissionRequest pendingMediaRequest;
    private ValueCallback<Uri[]> pendingFileCallback;
    private LocationManager locationManager;
    private boolean locationPermissionInFlight;
    private final Map<Integer, NativeLocationSpec> pendingNativeLocations = new HashMap<>();
    private final Map<Integer, NativeLocationRequest> activeNativeLocations = new HashMap<>();
    private final Map<Integer, NativeAudioCapture> activeNativeAudio = new HashMap<>();
    private int pendingMicPermissionId = -1;
    private String pendingNavigationPayload;
    private boolean navigationTrackingStarted;
    private boolean pendingNativeNavigationStop;
    private int navigationStopAttempts;
    private View splashOverlay;
    private long splashShownAt;
    private boolean splashDismissScheduled;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        prepareSystemBars();

        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.rgb(11, 16, 17));
        splashOverlay = createSplashOverlay();
        splashShownAt = SystemClock.elapsedRealtime();
        root.addView(splashOverlay, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT
        ));
        setContentView(root);

        webView = new WebView(this);
        webView.setBackgroundColor(Color.rgb(11, 16, 17));
        webView.setOverScrollMode(View.OVER_SCROLL_NEVER);
        configureWebView(webView);
        root.addView(webView, 0, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT
        ));

        ViewCompat.setOnApplyWindowInsetsListener(root, (view, windowInsets) -> {
            Insets insets = windowInsets.getInsets(WindowInsetsCompat.Type.systemBars());
            FrameLayout.LayoutParams content = (FrameLayout.LayoutParams) webView.getLayoutParams();
            content.setMargins(insets.left, insets.top, insets.right, insets.bottom);
            webView.setLayoutParams(content);
            return WindowInsetsCompat.CONSUMED;
        });
        ViewCompat.requestApplyInsets(root);

        handleIntent(getIntent());
        webView.loadUrl(APP_URL);
    }

    private View createSplashOverlay() {
        FrameLayout splash = new FrameLayout(this);
        splash.setBackgroundColor(Color.rgb(11, 16, 17));
        splash.setClickable(true);
        splash.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_YES);
        splash.setContentDescription("WAYORA is loading");

        LinearLayout stack = new LinearLayout(this);
        stack.setGravity(Gravity.CENTER_HORIZONTAL);
        stack.setOrientation(LinearLayout.VERTICAL);

        FrameLayout logoHalo = new FrameLayout(this);
        GradientDrawable halo = new GradientDrawable();
        halo.setShape(GradientDrawable.OVAL);
        halo.setColor(Color.rgb(20, 36, 34));
        halo.setStroke(dp(1), Color.argb(90, 197, 243, 106));
        logoHalo.setBackground(halo);
        logoHalo.setElevation(dp(12));
        ImageView logo = new ImageView(this);
        logo.setImageResource(R.drawable.ic_launcher_foreground);
        logo.setScaleType(ImageView.ScaleType.FIT_CENTER);
        FrameLayout.LayoutParams logoParams = new FrameLayout.LayoutParams(dp(74), dp(74), Gravity.CENTER);
        logoHalo.addView(logo, logoParams);
        LinearLayout.LayoutParams haloParams = new LinearLayout.LayoutParams(dp(108), dp(108));
        stack.addView(logoHalo, haloParams);

        TextView name = new TextView(this);
        name.setText("WAYORA");
        name.setTextColor(Color.rgb(244, 248, 240));
        name.setTextSize(25);
        name.setTypeface(Typeface.create("sans-serif", Typeface.BOLD));
        name.setLetterSpacing(0.18f);
        name.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams nameParams = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        nameParams.topMargin = dp(18);
        stack.addView(name, nameParams);

        TextView tagline = new TextView(this);
        tagline.setText("Know more than the way.");
        tagline.setTextColor(Color.rgb(157, 178, 169));
        tagline.setTextSize(13);
        tagline.setLetterSpacing(0.035f);
        tagline.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams taglineParams = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        taglineParams.topMargin = dp(5);
        stack.addView(tagline, taglineParams);

        ProgressBar progress = new ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal);
        progress.setIndeterminate(true);
        progress.setIndeterminateTintList(ColorStateList.valueOf(Color.rgb(197, 243, 106)));
        LinearLayout.LayoutParams progressParams = new LinearLayout.LayoutParams(dp(112), dp(3));
        progressParams.topMargin = dp(32);
        stack.addView(progress, progressParams);

        FrameLayout.LayoutParams stackParams = new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.WRAP_CONTENT,
                FrameLayout.LayoutParams.WRAP_CONTENT,
                Gravity.CENTER
        );
        splash.addView(stack, stackParams);

        logoHalo.setAlpha(0f);
        logoHalo.setScaleX(0.72f);
        logoHalo.setScaleY(0.72f);
        logoHalo.animate().alpha(1f).scaleX(1f).scaleY(1f)
                .setDuration(620).setInterpolator(new DecelerateInterpolator(1.6f)).start();
        name.setAlpha(0f);
        name.setTranslationY(dp(9));
        name.animate().alpha(1f).translationY(0f).setStartDelay(160)
                .setDuration(480).setInterpolator(new DecelerateInterpolator()).start();
        tagline.setAlpha(0f);
        tagline.animate().alpha(1f).setStartDelay(330).setDuration(420).start();
        return splash;
    }

    private int dp(float value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }

    private void dismissSplashWhenReady() {
        if (splashOverlay == null || splashDismissScheduled) return;
        splashDismissScheduled = true;
        long readyAt = SystemClock.elapsedRealtime();
        long remaining = Math.max(900, 1050 - (readyAt - splashShownAt));
        mainHandler.postDelayed(() -> {
            View overlay = splashOverlay;
            if (overlay == null) return;
            overlay.animate().alpha(0f).setDuration(300).withEndAction(() -> {
                if (overlay.getParent() instanceof FrameLayout) {
                    ((FrameLayout) overlay.getParent()).removeView(overlay);
                }
                if (splashOverlay == overlay) splashOverlay = null;
            }).start();
        }, remaining);
    }

    private void prepareSystemBars() {
        Window window = getWindow();
        window.setStatusBarColor(Color.rgb(11, 16, 17));
        window.setNavigationBarColor(Color.rgb(11, 16, 17));
        WindowCompat.setDecorFitsSystemWindows(window, false);
        int flags = window.getDecorView().getSystemUiVisibility();
        flags &= ~View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
        flags &= ~View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
        window.getDecorView().setSystemUiVisibility(flags);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            window.setStatusBarContrastEnforced(false);
            window.setNavigationBarContrastEnforced(false);
        }
    }

    private void configureWebView(WebView view) {
        WebSettings settings = view.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setGeolocationEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        settings.setSupportMultipleWindows(false);
        settings.setMediaPlaybackRequiresUserGesture(true);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            settings.setSafeBrowsingEnabled(true);
        }

        CookieManager cookies = CookieManager.getInstance();
        cookies.setAcceptCookie(true);
        cookies.setAcceptThirdPartyCookies(view, true);
        view.addJavascriptInterface(new NativeBridge(), "WayoraNative");
        view.setWebViewClient(new AppWebViewClient());
        view.setWebChromeClient(new AppWebChromeClient());
        WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG);
    }

    private final class AppWebViewClient extends WebViewClient {
        @Override
        public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            return interceptAppAsset(request.getUrl(), request.isForMainFrame());
        }

        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            Uri uri = request.getUrl();
            if (isAppUrl(uri)) return false;
            if ("wayora".equalsIgnoreCase(uri.getScheme())) {
                handleOAuthCallback(uri);
                return true;
            }
            return openExternal(uri);
        }

        @Override
        public void onPageFinished(WebView view, String url) {
            super.onPageFinished(view, url);
            if (isAppUrl(Uri.parse(url))) {
                pageReady = true;
                dismissSplashWhenReady();
                deliverPendingOAuthCallback();
                deliverPendingNativeNavigationStop();
            }
        }
    }

    private WebResourceResponse interceptAppAsset(Uri uri, boolean isMainFrame) {
        if (!isAppUrl(uri)) return null;

        String path = uri.getPath();
        if (path == null || path.isEmpty() || "/".equals(path)) path = "/index.html";
        String relativePath = path.replaceFirst("^/+", "");
        if (relativePath.contains("..") || relativePath.indexOf('\\') >= 0) {
            return notFound();
        }

        String assetPath = "www/" + relativePath;
        try {
            InputStream stream = getAssets().open(assetPath);
            String mimeType = mimeType(relativePath);
            String encoding = isTextMime(mimeType) ? "UTF-8" : null;
            return new WebResourceResponse(mimeType, encoding, stream);
        } catch (IOException missingAsset) {
            if (isMainFrame) {
                try {
                    return new WebResourceResponse(
                            "text/html",
                            "UTF-8",
                            getAssets().open("www/index.html")
                    );
                } catch (IOException missingIndex) {
                    Log.e(TAG, "The bundled WAYORA web app is missing index.html.", missingIndex);
                }
            }
            return notFound();
        }
    }

    private WebResourceResponse notFound() {
        byte[] body = "Not found".getBytes(java.nio.charset.StandardCharsets.UTF_8);
        return new WebResourceResponse(
                "text/plain",
                "UTF-8",
                404,
                "Not Found",
                Collections.emptyMap(),
                new ByteArrayInputStream(body)
        );
    }

    private String mimeType(String path) {
        String mime = URLConnection.guessContentTypeFromName(path);
        String lower = path.toLowerCase(Locale.ROOT);
        if (lower.endsWith(".js") || lower.endsWith(".mjs")) return "application/javascript";
        if (lower.endsWith(".css")) return "text/css";
        if (lower.endsWith(".svg")) return "image/svg+xml";
        if (lower.endsWith(".json") || lower.endsWith(".geojson")) return "application/json";
        if (lower.endsWith(".woff2")) return "font/woff2";
        if (mime != null) return mime;
        return "application/octet-stream";
    }

    private boolean isTextMime(String mime) {
        return mime.startsWith("text/") || mime.contains("javascript") || mime.contains("json") || mime.contains("xml");
    }

    private boolean isAppUrl(Uri uri) {
        return "https".equalsIgnoreCase(uri.getScheme()) && APP_HOST.equalsIgnoreCase(uri.getHost());
    }

    private boolean openExternal(Uri uri) {
        String scheme = uri.getScheme();
        if (!"http".equalsIgnoreCase(scheme) && !"https".equalsIgnoreCase(scheme)) return true;
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, uri));
        } catch (ActivityNotFoundException missingBrowser) {
            Toast.makeText(this, "No browser is available to open this link.", Toast.LENGTH_SHORT).show();
        }
        return true;
    }

    private final class AppWebChromeClient extends WebChromeClient {
        @Override
        public void onGeolocationPermissionsShowPrompt(String origin, GeolocationPermissions.Callback callback) {
            if (!APP_URL.startsWith(origin)) {
                callback.invoke(origin, false, false);
                return;
            }
            if (hasLocationPermission()) {
                callback.invoke(origin, true, false);
                return;
            }
            pendingLocationOrigin = origin;
            pendingLocationCallback = callback;
            requestPermissions(
                    new String[]{Manifest.permission.ACCESS_COARSE_LOCATION, Manifest.permission.ACCESS_FINE_LOCATION},
                    LOCATION_PERMISSION_REQUEST
            );
        }

        @Override
        public void onPermissionRequest(PermissionRequest request) {
            runOnUiThread(() -> requestWebPermissions(request));
        }

        @Override
        public void onPermissionRequestCanceled(PermissionRequest request) {
            if (pendingMediaRequest == request) pendingMediaRequest = null;
        }

        @Override
        public boolean onShowFileChooser(
                WebView view,
                ValueCallback<Uri[]> filePathCallback,
                FileChooserParams fileChooserParams
        ) {
            if (pendingFileCallback != null) pendingFileCallback.onReceiveValue(null);
            pendingFileCallback = filePathCallback;

            Intent pickImage = new Intent(Intent.ACTION_GET_CONTENT);
            pickImage.addCategory(Intent.CATEGORY_OPENABLE);
            pickImage.setType("image/*");
            pickImage.putExtra(
                    Intent.EXTRA_ALLOW_MULTIPLE,
                    fileChooserParams.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE
            );
            try {
                startActivityForResult(Intent.createChooser(pickImage, "Choose a photo"), FILE_PICKER_REQUEST);
                return true;
            } catch (ActivityNotFoundException noPicker) {
                pendingFileCallback = null;
                filePathCallback.onReceiveValue(null);
                Toast.makeText(WayoraActivity.this, "No photo picker is available.", Toast.LENGTH_SHORT).show();
                return false;
            }
        }
    }

    private void requestWebPermissions(PermissionRequest request) {
        if (request == null || isFinishing()) return;
        if (!isAppUrl(request.getOrigin())) {
            request.deny();
            return;
        }
        List<String> androidPermissions = new ArrayList<>();
        for (String resource : request.getResources()) {
            if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(resource)) {
                androidPermissions.add(Manifest.permission.RECORD_AUDIO);
            } else if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(resource)) {
                androidPermissions.add(Manifest.permission.CAMERA);
            } else {
                request.deny();
                return;
            }
        }

        boolean allGranted = true;
        for (String permission : androidPermissions) {
            allGranted &= checkSelfPermission(permission) == PackageManager.PERMISSION_GRANTED;
        }
        if (allGranted) {
            request.grant(request.getResources());
            return;
        }

        pendingMediaRequest = request;
        requestPermissions(androidPermissions.toArray(new String[0]), MEDIA_PERMISSION_REQUEST);
    }

    private boolean hasLocationPermission() {
        return checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
                || checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED;
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == NAVIGATION_NOTIFICATION_PERMISSION_REQUEST) {
            if (checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
                Toast.makeText(this,
                        "Allow notifications to see live directions while WAYORA is minimized.",
                        Toast.LENGTH_LONG).show();
            }
            startPendingNavigationService();
            return;
        }
        if (requestCode == LOCATION_PERMISSION_REQUEST) {
            boolean granted = hasLocationPermission();
            if (pendingLocationCallback != null) {
                pendingLocationCallback.invoke(pendingLocationOrigin, granted, false);
                pendingLocationCallback = null;
                pendingLocationOrigin = null;
            }
        } else if (requestCode == MEDIA_PERMISSION_REQUEST && pendingMediaRequest != null) {
            PermissionRequest request = pendingMediaRequest;
            pendingMediaRequest = null;
            if (webPermissionsGranted(request.getResources())) {
                request.grant(request.getResources());
            } else {
                request.deny();
            }
        }
        if (requestCode == MEDIA_PERMISSION_REQUEST && pendingMicPermissionId >= 0) {
            int requestId = pendingMicPermissionId;
            pendingMicPermissionId = -1;
            notifyNativePermission(requestId,
                    checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED);
        }
        if (requestCode == LOCATION_PERMISSION_REQUEST) {
            locationPermissionInFlight = false;
            Map<Integer, NativeLocationSpec> pending = new HashMap<>(pendingNativeLocations);
            pendingNativeLocations.clear();
            for (NativeLocationSpec spec : pending.values()) {
                if (hasLocationPermission()) beginNativeLocation(spec);
                else notifyNativeLocationError(spec.id, 1, "Allow location access to use your live position.");
            }
            if (pendingNavigationPayload != null) {
                if (hasLocationPermission()) requestNavigationNotificationPermissionOrStart();
                else {
                    pendingNavigationPayload = null;
                    Toast.makeText(this, "Allow location access to start live directions.", Toast.LENGTH_LONG).show();
                }
            }
        }
    }

    private boolean webPermissionsGranted(String[] resources) {
        for (String resource : resources) {
            if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(resource)
                    && checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
                return false;
            }
            if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(resource)
                    && checkSelfPermission(Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) {
                return false;
            }
        }
        return true;
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == FILE_PICKER_REQUEST && pendingFileCallback != null) {
            Uri[] results = WebChromeClient.FileChooserParams.parseResult(resultCode, data);
            pendingFileCallback.onReceiveValue(results);
            pendingFileCallback = null;
        }
    }

    private final class NativeBridge {
        @JavascriptInterface
        public boolean openAuth(String rawUrl) {
            Uri uri;
            try {
                uri = Uri.parse(rawUrl);
            } catch (RuntimeException invalidUrl) {
                Log.w(TAG, "Could not parse the Google sign-in URL.", invalidUrl);
                return false;
            }
            if (!"https".equalsIgnoreCase(uri.getScheme())
                    || uri.getHost() == null
                    || uri.getPath() == null
                    || !uri.getPath().contains("/auth/v1/authorize")) {
                Log.w(TAG, "Blocked an unexpected native sign-in URL.");
                return false;
            }
            runOnUiThread(() -> {
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, uri));
                } catch (ActivityNotFoundException missingBrowser) {
                    Toast.makeText(WayoraActivity.this, "A browser is needed to sign in with Google.", Toast.LENGTH_LONG).show();
                }
            });
            return true;
        }

        @JavascriptInterface
        public void startNavigationTracking(String routeJson) {
            runOnUiThread(() -> queueNavigationStart(routeJson));
        }

        @JavascriptInterface
        public void updateNavigationProgress(String progressJson) {
            runOnUiThread(() -> {
                if (!navigationTrackingStarted) return;
                Intent update = new Intent(WayoraActivity.this, NavigationTrackingService.class)
                        .setAction(NavigationTrackingService.ACTION_UPDATE)
                        .putExtra(NavigationTrackingService.EXTRA_PROGRESS, progressJson);
                startService(update);
            });
        }

        @JavascriptInterface
        public void stopNavigationTracking() {
            runOnUiThread(WayoraActivity.this::stopNavigationTrackingFromApp);
        }

        @JavascriptInterface
        public void getCurrentPosition(int id, boolean highAccuracy, int maximumAge, int timeout) {
            runOnUiThread(() -> requestNativeLocation(
                    new NativeLocationSpec(id, highAccuracy, maximumAge, timeout, 0, false)));
        }

        @JavascriptInterface
        public void watchPosition(int id, boolean highAccuracy, int maximumAge, int timeout, int minimumDistance) {
            runOnUiThread(() -> requestNativeLocation(
                    new NativeLocationSpec(id, highAccuracy, maximumAge, timeout, minimumDistance, true)));
        }

        @JavascriptInterface
        public void clearWatch(int id) {
            runOnUiThread(() -> stopNativeLocation(id));
        }

        @JavascriptInterface
        public void requestMicrophonePermission(int requestId) {
            runOnUiThread(() -> {
                if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
                    notifyNativePermission(requestId, true);
                    return;
                }
                if (pendingMicPermissionId >= 0) {
                    notifyNativePermission(requestId, false);
                    return;
                }
                pendingMicPermissionId = requestId;
                requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO}, MEDIA_PERMISSION_REQUEST);
            });
        }

        @JavascriptInterface
        public void startMicrophone(int streamId) {
            runOnUiThread(() -> startNativeMicrophone(streamId));
        }

        @JavascriptInterface
        public void stopMicrophone(int streamId) {
            runOnUiThread(() -> stopNativeMicrophone(streamId));
        }
    }

    private void queueNavigationStart(String routeJson) {
        if (routeJson == null || routeJson.length() > 500_000) {
            Toast.makeText(this, "This route could not start background directions.", Toast.LENGTH_LONG).show();
            return;
        }
        pendingNavigationPayload = routeJson;
        if (!hasLocationPermission()) {
            if (!locationPermissionInFlight) {
                locationPermissionInFlight = true;
                requestPermissions(
                        new String[]{Manifest.permission.ACCESS_COARSE_LOCATION, Manifest.permission.ACCESS_FINE_LOCATION},
                        LOCATION_PERMISSION_REQUEST
                );
            }
            return;
        }
        requestNavigationNotificationPermissionOrStart();
    }

    private void requestNavigationNotificationPermissionOrStart() {
        if (pendingNavigationPayload == null) return;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
                && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(
                    new String[]{Manifest.permission.POST_NOTIFICATIONS},
                    NAVIGATION_NOTIFICATION_PERMISSION_REQUEST
            );
            return;
        }
        startPendingNavigationService();
    }

    private void startPendingNavigationService() {
        String routeJson = pendingNavigationPayload;
        if (routeJson == null) return;
        pendingNavigationPayload = null;
        Intent start = new Intent(this, NavigationTrackingService.class)
                .setAction(NavigationTrackingService.ACTION_START)
                .putExtra(NavigationTrackingService.EXTRA_ROUTE, routeJson);
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) startForegroundService(start);
            else startService(start);
            navigationTrackingStarted = true;
        } catch (RuntimeException failure) {
            navigationTrackingStarted = false;
            Log.e(TAG, "Could not start background navigation tracking.", failure);
            Toast.makeText(this, "Background directions could not start. Keep WAYORA open and retry.", Toast.LENGTH_LONG).show();
        }
    }

    private void stopNavigationTrackingFromApp() {
        pendingNavigationPayload = null;
        if (!navigationTrackingStarted) return;
        navigationTrackingStarted = false;
        Intent stop = new Intent(this, NavigationTrackingService.class)
                .setAction(NavigationTrackingService.ACTION_STOP);
        try {
            startService(stop);
        } catch (RuntimeException failure) {
            stopService(new Intent(this, NavigationTrackingService.class));
        }
    }

    private final class NativeAudioCapture implements Runnable {
        final int streamId;
        final AudioRecord recorder;
        volatile boolean running = true;
        Thread thread;

        NativeAudioCapture(int streamId, AudioRecord recorder) {
            this.streamId = streamId;
            this.recorder = recorder;
        }

        @Override public void run() {
            Process.setThreadPriority(Process.THREAD_PRIORITY_AUDIO);
            short[] samples = new short[1280]; // 80 ms of mono 16 kHz PCM
            byte[] bytes = new byte[samples.length * 2];
            while (running) {
                int count = recorder.read(samples, 0, samples.length, AudioRecord.READ_BLOCKING);
                if (count <= 0) {
                    if (running) notifyNativeAudioError(streamId, "Android could not read microphone audio.");
                    break;
                }
                double sumSquares = 0;
                for (int i = 0; i < count; i++) {
                    short sample = samples[i];
                    bytes[i * 2] = (byte) (sample & 0xff);
                    bytes[i * 2 + 1] = (byte) ((sample >>> 8) & 0xff);
                    double normalized = sample / 32768.0;
                    sumSquares += normalized * normalized;
                }
                String pcm = Base64.encodeToString(Arrays.copyOf(bytes, count * 2), Base64.NO_WRAP);
                double rms = Math.sqrt(sumSquares / count);
                String script = "window.WAYORA_NATIVE_AUDIO_FRAME&&window.WAYORA_NATIVE_AUDIO_FRAME("
                        + streamId + "," + JSONObject.quote(pcm) + "," + rms + ");";
                mainHandler.post(() -> {
                    if (webView != null && activeNativeAudio.containsKey(streamId)) {
                        webView.evaluateJavascript(script, null);
                    }
                });
            }
        }

        void stop() {
            running = false;
            try { recorder.stop(); } catch (IllegalStateException ignored) {}
            recorder.release();
            if (thread != null && thread != Thread.currentThread()) {
                try { thread.join(250); } catch (InterruptedException interrupted) { Thread.currentThread().interrupt(); }
            }
        }
    }

    private void startNativeMicrophone(int streamId) {
        stopNativeMicrophone(streamId);
        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            notifyNativeAudioError(streamId, "Allow microphone access to speak with Gemini.");
            return;
        }
        int minBuffer = AudioRecord.getMinBufferSize(
                16000, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT);
        if (minBuffer <= 0) {
            notifyNativeAudioError(streamId, "This device cannot start microphone audio capture.");
            return;
        }
        int bufferSize = Math.max(minBuffer * 2, 8192);
        AudioRecord recorder;
        try {
            recorder = new AudioRecord(
                    MediaRecorder.AudioSource.VOICE_RECOGNITION,
                    16000,
                    AudioFormat.CHANNEL_IN_MONO,
                    AudioFormat.ENCODING_PCM_16BIT,
                    bufferSize
            );
            if (recorder.getState() != AudioRecord.STATE_INITIALIZED) {
                recorder.release();
                notifyNativeAudioError(streamId, "Android could not initialize the microphone.");
                return;
            }
            recorder.startRecording();
            if (recorder.getRecordingState() != AudioRecord.RECORDSTATE_RECORDING) {
                recorder.release();
                notifyNativeAudioError(streamId, "Android did not start microphone recording.");
                return;
            }
        } catch (SecurityException | IllegalStateException failure) {
            notifyNativeAudioError(streamId, "Microphone access is unavailable. Check WAYORA app permissions.");
            return;
        }
        NativeAudioCapture capture = new NativeAudioCapture(streamId, recorder);
        activeNativeAudio.put(streamId, capture);
        capture.thread = new Thread(capture, "WayoraMicrophone");
        capture.thread.start();
    }

    private void stopNativeMicrophone(int streamId) {
        NativeAudioCapture capture = activeNativeAudio.remove(streamId);
        if (capture != null) capture.stop();
    }

    private void notifyNativeAudioError(int streamId, String message) {
        String script = "window.WAYORA_NATIVE_AUDIO_ERROR&&window.WAYORA_NATIVE_AUDIO_ERROR("
                + streamId + "," + JSONObject.quote(message) + ");";
        mainHandler.post(() -> { if (webView != null) webView.evaluateJavascript(script, null); });
    }

    private static final class NativeLocationSpec {
        final int id;
        final boolean highAccuracy;
        final int maximumAge;
        final int timeout;
        final int minimumDistance;
        final boolean watch;

        NativeLocationSpec(int id, boolean highAccuracy, int maximumAge, int timeout, int minimumDistance, boolean watch) {
            this.id = id;
            this.highAccuracy = highAccuracy;
            this.maximumAge = maximumAge;
            this.timeout = timeout;
            this.minimumDistance = minimumDistance;
            this.watch = watch;
        }
    }

    private final class NativeLocationRequest implements LocationListener {
        final NativeLocationSpec spec;
        Runnable timeoutTask;
        boolean receivedFix;

        NativeLocationRequest(NativeLocationSpec spec) { this.spec = spec; }

        @Override public void onLocationChanged(Location location) {
            if (location == null || !location.hasAccuracy()) return;
            receivedFix = true;
            notifyNativeLocation(spec.id, location);
            if (!spec.watch) stopNativeLocation(spec.id);
            else if (timeoutTask != null) {
                mainHandler.removeCallbacks(timeoutTask);
                timeoutTask = null;
            }
        }

        @Override public void onProviderEnabled(String provider) {}
        @Override public void onProviderDisabled(String provider) {}
        @Override public void onStatusChanged(String provider, int status, Bundle extras) {}
    }

    private void requestNativeLocation(NativeLocationSpec spec) {
        if (activeNativeLocations.containsKey(spec.id) || pendingNativeLocations.containsKey(spec.id)) return;
        if (!hasLocationPermission()) {
            pendingNativeLocations.put(spec.id, spec);
            if (!locationPermissionInFlight) {
                locationPermissionInFlight = true;
                requestPermissions(
                        new String[]{Manifest.permission.ACCESS_COARSE_LOCATION, Manifest.permission.ACCESS_FINE_LOCATION},
                        LOCATION_PERMISSION_REQUEST
                );
            }
            return;
        }
        beginNativeLocation(spec);
    }

    private void beginNativeLocation(NativeLocationSpec spec) {
        if (!hasLocationPermission()) {
            notifyNativeLocationError(spec.id, 1, "Allow location access to use your live position.");
            return;
        }
        if (locationManager == null) locationManager = (LocationManager) getSystemService(LOCATION_SERVICE);
        NativeLocationRequest request = new NativeLocationRequest(spec);
        activeNativeLocations.put(spec.id, request);

        Location cached = newestLastKnownLocation();
        long cacheAge = cached == null ? Long.MAX_VALUE : Math.max(0, System.currentTimeMillis() - cached.getTime());
        if (cached != null && cacheAge <= Math.max(0, spec.maximumAge)) {
            notifyNativeLocation(spec.id, cached);
            request.receivedFix = true;
            if (!spec.watch) {
                stopNativeLocation(spec.id);
                return;
            }
        }

        List<String> providers = new ArrayList<>();
        try {
            if (checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
                    && locationManager.isProviderEnabled(LocationManager.GPS_PROVIDER)) {
                providers.add(LocationManager.GPS_PROVIDER);
            }
            if (locationManager.isProviderEnabled(LocationManager.NETWORK_PROVIDER)) {
                providers.add(LocationManager.NETWORK_PROVIDER);
            }
            for (String provider : providers) {
                long interval = spec.watch ? (spec.highAccuracy ? 1000L : 3000L) : 0L;
                float distance = spec.watch ? Math.max(0, spec.minimumDistance) : 0f;
                locationManager.requestLocationUpdates(provider, interval, distance, request, Looper.getMainLooper());
            }
        } catch (SecurityException denied) {
            stopNativeLocation(spec.id);
            notifyNativeLocationError(spec.id, 1, "Allow location access to use your live position.");
            return;
        }

        if (providers.isEmpty()) {
            stopNativeLocation(spec.id);
            notifyNativeLocationError(spec.id, 2, "Turn on device location and try again.");
            return;
        }

        if (spec.timeout > 0) {
            request.timeoutTask = () -> {
                if (!request.receivedFix) {
                    if (!spec.watch) stopNativeLocation(spec.id);
                    notifyNativeLocationError(spec.id, 3, "Location is taking longer than expected. Try again outdoors.");
                }
            };
            mainHandler.postDelayed(request.timeoutTask, Math.max(1000, spec.timeout));
        }
    }

    private Location newestLastKnownLocation() {
        if (locationManager == null) locationManager = (LocationManager) getSystemService(LOCATION_SERVICE);
        Location newest = null;
        try {
            if (checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED) {
                Location gps = locationManager.getLastKnownLocation(LocationManager.GPS_PROVIDER);
                if (gps != null) newest = gps;
            }
            Location network = locationManager.getLastKnownLocation(LocationManager.NETWORK_PROVIDER);
            if (network != null && (newest == null || network.getTime() > newest.getTime())) newest = network;
        } catch (SecurityException ignored) {}
        return newest;
    }

    private void stopNativeLocation(int id) {
        pendingNativeLocations.remove(id);
        NativeLocationRequest request = activeNativeLocations.remove(id);
        if (request == null) return;
        if (request.timeoutTask != null) mainHandler.removeCallbacks(request.timeoutTask);
        if (locationManager != null) {
            try { locationManager.removeUpdates(request); }
            catch (SecurityException ignored) {}
        }
    }

    private void notifyNativeLocation(int id, Location location) {
        String script = "window.WAYORA_NATIVE_LOCATION&&window.WAYORA_NATIVE_LOCATION(" + id + ","
                + location.getLatitude() + "," + location.getLongitude() + ","
                + location.getAccuracy() + "," + location.getTime() + ",0,'');";
        if (webView != null) webView.evaluateJavascript(script, null);
    }

    private void notifyNativeLocationError(int id, int code, String message) {
        String script = "window.WAYORA_NATIVE_LOCATION&&window.WAYORA_NATIVE_LOCATION(" + id
                + ",0,0,0,0," + code + "," + JSONObject.quote(message) + ");";
        if (webView != null) webView.evaluateJavascript(script, null);
    }

    private void notifyNativePermission(int id, boolean granted) {
        if (webView != null) webView.evaluateJavascript(
                "window.WAYORA_NATIVE_PERMISSION&&window.WAYORA_NATIVE_PERMISSION(" + id + "," + granted + ");",
                null
        );
    }

    private void handleIntent(Intent intent) {
        if (intent == null) return;
        if (ACTION_STOP_NAVIGATION_FROM_NOTIFICATION.equals(intent.getAction())) {
            stopNavigationTrackingFromNotification();
            return;
        }
        if (intent.getData() == null) return;
        Uri callback = normalizeOAuthCallback(intent.getData());
        if (callback != null) {
            pendingOAuthCallback = callback;
            callbackAttempts = 0;
            deliverPendingOAuthCallback();
        }
    }

    private Uri normalizeOAuthCallback(Uri uri) {
        if (uri == null || !"wayora".equalsIgnoreCase(uri.getScheme())) return null;
        String host = uri.getHost();
        String path = uri.getPath();
        boolean standard = "auth".equalsIgnoreCase(host)
                && ("/callback".equals(path) || "/callback/".equals(path));
        boolean browserNormalized = (host == null || host.isEmpty())
                && ("/auth/callback".equals(path) || "/callback".equals(path));
        if (!standard && !browserNormalized) return null;
        return new Uri.Builder()
                .scheme("wayora")
                .authority("auth")
                .path("/callback")
                .encodedQuery(uri.getEncodedQuery())
                .encodedFragment(uri.getEncodedFragment())
                .build();
    }

    private void deliverPendingOAuthCallback() {
        if (!pageReady || pendingOAuthCallback == null || webView == null) return;
        String encoded = JSONObject.quote(pendingOAuthCallback.toString());
        String script = "(function(){if(typeof window.WAYORA_COMPLETE_NATIVE_AUTH==='function'){"
                + "window.WAYORA_COMPLETE_NATIVE_AUTH(" + encoded + ");return true;}return false;})()";
        webView.evaluateJavascript(script, result -> {
            if ("true".equals(result)) {
                pendingOAuthCallback = null;
            } else if (++callbackAttempts < 40) {
                mainHandler.postDelayed(this::deliverPendingOAuthCallback, 250);
            } else {
                Log.e(TAG, "The page did not become ready to finish Google sign-in.");
            }
        });
    }

    private void handleOAuthCallback(Uri uri) {
        Uri callback = normalizeOAuthCallback(uri);
        if (callback != null) {
            pendingOAuthCallback = callback;
            callbackAttempts = 0;
            deliverPendingOAuthCallback();
        }
    }

    private void stopNavigationTrackingFromNotification() {
        pendingNavigationPayload = null;
        navigationTrackingStarted = false;
        pendingNativeNavigationStop = true;
        navigationStopAttempts = 0;
        Intent stop = new Intent(this, NavigationTrackingService.class)
                .setAction(NavigationTrackingService.ACTION_STOP);
        try {
            startService(stop);
        } catch (RuntimeException failure) {
            stopService(new Intent(this, NavigationTrackingService.class));
        }
        deliverPendingNativeNavigationStop();
    }

    private void deliverPendingNativeNavigationStop() {
        if (!pendingNativeNavigationStop || !pageReady || webView == null) return;
        webView.evaluateJavascript(
                "(function(){if(typeof window.WAYORA_STOP_NAVIGATION_FROM_NATIVE==='function'){"
                        + "window.WAYORA_STOP_NAVIGATION_FROM_NATIVE();return true;}return false;})()",
                result -> {
                    if ("true".equals(result)) {
                        pendingNativeNavigationStop = false;
                    } else if (++navigationStopAttempts < 40) {
                        mainHandler.postDelayed(this::deliverPendingNativeNavigationStop, 250);
                    } else {
                        Log.w(TAG, "The app screen did not become ready to close live directions.");
                    }
                }
        );
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleIntent(intent);
    }

    @Override
    public void onBackPressed() {
        if (webView != null && webView.canGoBack()) {
            webView.goBack();
        } else {
            super.onBackPressed();
        }
    }

    @Override
    protected void onDestroy() {
        mainHandler.removeCallbacksAndMessages(null);
        for (Integer id : new ArrayList<>(activeNativeLocations.keySet())) stopNativeLocation(id);
        for (Integer id : new ArrayList<>(activeNativeAudio.keySet())) stopNativeMicrophone(id);
        if (pendingFileCallback != null) pendingFileCallback.onReceiveValue(null);
        if (webView != null) {
            webView.stopLoading();
            webView.setWebChromeClient(null);
            webView.setWebViewClient(null);
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }
}
