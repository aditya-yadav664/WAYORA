package com.wayora.app;

import android.Manifest;
import android.app.Activity;
import android.app.PictureInPictureParams;
import android.content.BroadcastReceiver;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.PackageManager;
import android.content.res.ColorStateList;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.graphics.Color;
import android.graphics.Rect;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.media.AudioFormat;
import android.media.AudioRecord;
import android.media.MediaRecorder;
import android.net.Uri;
import android.os.BatteryManager;
import android.os.Build;
import android.os.Bundle;
import android.os.CancellationSignal;
import android.os.Handler;
import android.os.Looper;
import android.os.PowerManager;
import android.os.Process;
import android.os.SystemClock;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.util.Log;
import android.util.Rational;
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
import androidx.core.content.ContextCompat;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.credentials.Credential;
import androidx.credentials.CredentialManager;
import androidx.credentials.CredentialManagerCallback;
import androidx.credentials.CustomCredential;
import androidx.credentials.GetCredentialRequest;
import androidx.credentials.GetCredentialResponse;
import androidx.credentials.exceptions.GetCredentialCancellationException;
import androidx.credentials.exceptions.GetCredentialException;

import com.google.android.libraries.identity.googleid.GetSignInWithGoogleOption;
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential;

import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.URLConnection;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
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
    public static final String ACTION_OPEN_LIVE_NAVIGATION =
            "com.wayora.app.action.OPEN_LIVE_NAVIGATION";
    private static final String TAG = "Wayora";
    private static final String APP_HOST = "wayora.ai.studio";
    private static final String APP_URL = "https://wayora.ai.studio/explore";
    private static final int LOCATION_PERMISSION_REQUEST = 7101;
    private static final int MEDIA_PERMISSION_REQUEST = 7102;
    private static final int FILE_PICKER_REQUEST = 7103;
    private static final int NAVIGATION_NOTIFICATION_PERMISSION_REQUEST = 7104;
    private static final int VEHICLE_SCANNER_REQUEST = 7105;
    private static final int DRIVE_AUTH_REQUEST = 7106;
    private static final int ACOUSTIC_PERMISSION_REQUEST = 7106;
    private static final int CAMERA_PERMISSION_REQUEST = 7107;
    private static final int SETTINGS_PERMISSION_REQUEST = 7108;
    private static final int WAKE_WORD_PERMISSION_REQUEST = 7109;

    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private TextToSpeech wavyTextToSpeech;
    private volatile boolean wavyTextToSpeechReady;
    private WebView webView;
    private View pipDirectionsView;
    private TextView pipInstructionView;
    private TextView pipDetailView;
    private boolean navigationProgressReceiverRegistered;
    private boolean pageReady;
    private Uri pendingOAuthCallback;
    private int callbackAttempts;
    private String pendingTrackUrl;
    private boolean nativeGoogleSignInInFlight;
    private CancellationSignal nativeGoogleCancellation;
    private String pendingNativeGoogleToken;
    private String pendingNativeGoogleNonce;
    private String pendingNativeGoogleError;
    private int nativeGoogleDeliveryAttempts;
    private GeolocationPermissions.Callback pendingLocationCallback;
    private String pendingLocationOrigin;
    private PermissionRequest pendingMediaRequest;
    private ValueCallback<Uri[]> pendingFileCallback;
    private LocationManager locationManager;
    private SafeTrackVaultManager vaultManager;
    private AcousticActivityClassifier acousticClassifier;
    private RoadConditionSensorManager roadSensorManager;
    private boolean pendingAcousticBatteryMode = true;
    private static final String APP_PREFS = "wayora_app_prefs";
    private static final String PREF_ALLOW_BG = "allow_background_execution";
    private boolean wakeReceiverRegistered;
    private String pendingWakeTranscript;
    private String pendingWakeCommand;
    private int wakeDeliveryAttempts;
    private String pendingSharedPlaceJson;
    private int sharedPlaceDeliveryAttempts;
    private boolean pendingOpenExploreResume;
    private int exploreResumeAttempts;
    private boolean acousticPausedForWebMedia;
    private boolean wakePausedForWebMedia;
    private long lastBackToastAt;
    private android.window.OnBackInvokedCallback backInvokedCallback;
    private boolean locationPermissionInFlight;
    private boolean startupLocationPermissionRequested;
    private final Map<Integer, NativeLocationSpec> pendingNativeLocations = new HashMap<>();
    private final Map<Integer, NativeLocationRequest> activeNativeLocations = new HashMap<>();
    private final Map<Integer, NativeAudioCapture> activeNativeAudio = new HashMap<>();
    private int pendingMicPermissionId = -1;
    private int pendingLocPermissionId = -1;
    private String pendingNavigationPayload;
    private boolean navigationTrackingStarted;
    private boolean pendingNativeNavigationStop;
    private int navigationStopAttempts;
    private View splashOverlay;
    private long splashShownAt;
    private boolean splashDismissScheduled;
    private NativeMapUnderlayController nativeMap;
    private boolean touchOwnedByNativeMap;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        initializeWavyTextToSpeech();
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

        nativeMap = new NativeMapUnderlayController(this, root, webView, mainHandler);

        pipDirectionsView = createPipDirectionsView();
        pipDirectionsView.setVisibility(View.GONE);
        root.addView(pipDirectionsView, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT
        ));

        ViewCompat.setOnApplyWindowInsetsListener(root, (view, windowInsets) -> {
            Insets insets = windowInsets.getInsets(WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.ime());
            FrameLayout.LayoutParams content = (FrameLayout.LayoutParams) webView.getLayoutParams();
            content.setMargins(insets.left, insets.top, insets.right, insets.bottom);
            webView.setLayoutParams(content);
            return WindowInsetsCompat.CONSUMED;
        });
        ViewCompat.requestApplyInsets(root);

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && isInPictureInPictureMode()) {
            setPictureInPictureContent(true);
        }

        handleIntent(getIntent());
        if (!NavigationTrackingService.hasActiveNavigation(this)) {
            NavigationTrackingService.clearStalePersistedNavigation(this);
        }
        vaultManager = new SafeTrackVaultManager(this);
        acousticClassifier = new AcousticActivityClassifier(this, new AcousticActivityClassifier.ObservationListener() {
            @Override
            public void onObservation(String jsonPayload) {
                mainHandler.post(() -> {
                    if (webView != null) {
                        webView.evaluateJavascript(
                                "window.WAYORA_NATIVE_ACOUSTIC_OBSERVATION&&window.WAYORA_NATIVE_ACOUSTIC_OBSERVATION("
                                        + JSONObject.quote(jsonPayload) + ");",
                                null
                        );
                    }
                });
            }

            @Override
            public void onStateChanged(String state, String detail) {
                mainHandler.post(() -> {
                    if (webView != null) {
                        webView.evaluateJavascript(
                                "window.WAYORA_NATIVE_ACOUSTIC_STATE&&window.WAYORA_NATIVE_ACOUSTIC_STATE("
                                        + JSONObject.quote(state) + "," + JSONObject.quote(detail) + ");",
                                null
                        );
                    }
                });
            }
        });
        roadSensorManager = new RoadConditionSensorManager(this, jsonPayload -> mainHandler.post(() -> {
            if (webView != null) {
                webView.evaluateJavascript(
                        "window.WAYORA_NATIVE_ROAD_ANOMALY&&window.WAYORA_NATIVE_ROAD_ANOMALY("
                                + JSONObject.quote(jsonPayload) + ");",
                        null
                );
            }
        }));
        vaultManager.registerConnectivityMonitor(online -> mainHandler.post(() -> {
            if (webView != null) {
                webView.evaluateJavascript(
                        "window.WAYORA_NATIVE_CONNECTIVITY_CHANGE&&window.WAYORA_NATIVE_CONNECTIVITY_CHANGE("
                                + online + ");",
                        null
                );
            }
        }));
        registerWakeWordReceiver();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            backInvokedCallback = this::handleBackGesture;
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                    android.window.OnBackInvokedDispatcher.PRIORITY_DEFAULT,
                    backInvokedCallback
            );
        }
        webView.loadUrl(pendingTrackUrl != null ? pendingTrackUrl : APP_URL);
        pendingTrackUrl = null;
        // Guarantee splash dismissal even if external webfonts or tiles stall offline.
        mainHandler.postDelayed(this::dismissSplashWhenReady, 2200L);
    }

    @Override
    protected void onStart() {
        super.onStart();
        IntentFilter filter = new IntentFilter(NavigationTrackingService.ACTION_PROGRESS);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            registerReceiver(navigationProgressReceiver, filter, ContextCompat.RECEIVER_NOT_EXPORTED);
        } else {
            registerReceiver(navigationProgressReceiver, filter);
        }
        navigationProgressReceiverRegistered = true;
        boolean actuallyActive = NavigationTrackingService.hasActiveNavigation(this);
        navigationTrackingStarted = actuallyActive;
        String savedProgress = actuallyActive ? NavigationTrackingService.readLatestProgress(this) : null;
        if (savedProgress != null) updatePipDirections(savedProgress);
        updatePictureInPictureParams();
        if (WayoraWakeWordService.isWakeEnabledPref(this)
                && checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED
                && !wakePausedForWebMedia) {
            dispatchWakeServiceAction(WayoraWakeWordService.ACTION_START);
        }
        android.content.SharedPreferences wakePrefs = getSharedPreferences("wayora_wake_prefs", MODE_PRIVATE);
        long pendingWakeTs = wakePrefs.getLong("pending_wake_ts", 0L);
        if (pendingWakeTs > 0L && (System.currentTimeMillis() - pendingWakeTs) < 20000L) {
            pendingWakeTranscript = wakePrefs.getString("pending_wake_transcript", "Wayora");
            pendingWakeCommand = wakePrefs.getString("pending_wake_command", "");
            wakePrefs.edit().remove("pending_wake_ts").apply();
            deliverPendingWakeTrigger();
        }
        if (navigationTrackingStarted) {
            updatePictureInPictureParams();
        }
        if (nativeMap != null) nativeMap.onStart();
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (nativeMap != null) nativeMap.onResume();
        if (webView != null) {
            try {
                webView.onResume();
                webView.resumeTimers();
            } catch (Throwable ignored) {}
        }
    }

    @Override
    protected void onPause() {
        if (nativeMap != null) nativeMap.onPause();
        // If user minimizes while Wavy background wake-word is enabled, ensure native
        // foreground mic service resumes immediately so "Hey Wavy" stays live.
        if (WayoraWakeWordService.isWakeEnabledPref(this)
                && checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED
                && wakePausedForWebMedia
                && !DistressStreamService.isStreaming()) {
            wakePausedForWebMedia = false;
            dispatchWakeServiceAction(WayoraWakeWordService.ACTION_RESUME);
        }
        // Pause WebView rendering & JS animation timers when idle in background
        // so the phone stays cool and saves battery. Keep active during live nav, SOS stream, or Wavy voice.
        boolean keepAlive = navigationTrackingStarted
                || DistressStreamService.isStreaming()
                || wakePausedForWebMedia
                || WayoraWakeWordService.isWakeEnabledPref(this);
        if (webView != null && !keepAlive) {
            try {
                webView.onPause();
                webView.pauseTimers();
            } catch (Throwable ignored) {}
        }
        super.onPause();
    }

    @Override
    protected void onStop() {
        if (nativeMap != null) nativeMap.onStop();
        if (navigationProgressReceiverRegistered) {
            unregisterReceiver(navigationProgressReceiver);
            navigationProgressReceiverRegistered = false;
        }
        // Minimizing must keep live navigation, PiP, sensors, and wake listener active even if
        // background-after-close is turned off; stopping on close happens in onTaskRemoved / onDestroy.
        super.onStop();
    }

    @Override
    public void onLowMemory() {
        super.onLowMemory();
        if (nativeMap != null) nativeMap.onLowMemory();
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        super.onSaveInstanceState(outState);
        if (nativeMap != null) nativeMap.onSaveInstanceState(outState);
    }

    @Override
    public boolean dispatchTouchEvent(android.view.MotionEvent ev) {
        if (nativeMap != null && nativeMap.isEnabled() && splashOverlay == null) {
            int action = ev.getActionMasked();
            if (action == android.view.MotionEvent.ACTION_DOWN) {
                touchOwnedByNativeMap = nativeMap.shouldRouteTouchToNative(ev);
            }
            if (touchOwnedByNativeMap) {
                boolean handled = nativeMap.dispatchTouchEvent(ev);
                if (action == android.view.MotionEvent.ACTION_UP
                        || action == android.view.MotionEvent.ACTION_CANCEL) {
                    touchOwnedByNativeMap = false;
                }
                return handled || super.dispatchTouchEvent(ev);
            }
        }
        return super.dispatchTouchEvent(ev);
    }

    @Override
    protected void onUserLeaveHint() {
        super.onUserLeaveHint();
        Log.i(TAG, "User left WAYORA; navigation PiP active=" + navigationTrackingStarted);
        if (navigationTrackingStarted && Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                && !isInPictureInPictureMode()) {
            updatePictureInPictureParams();
            try {
                enterPictureInPictureMode(buildPictureInPictureParams());
            } catch (RuntimeException failure) {
                Log.w(TAG, "Could not enter picture-in-picture for live directions.", failure);
            }
        }
    }

    @Override
    public void onPictureInPictureModeChanged(boolean inPictureInPictureMode, android.content.res.Configuration configuration) {
        super.onPictureInPictureModeChanged(inPictureInPictureMode, configuration);
        Log.i(TAG, "Picture-in-picture mode changed: " + inPictureInPictureMode);
        setPictureInPictureContent(inPictureInPictureMode);
        if (inPictureInPictureMode) updatePictureInPictureParams();
    }

    @Override
    public void onTrimMemory(int level) {
        super.onTrimMemory(level);
        if (level >= android.content.ComponentCallbacks2.TRIM_MEMORY_RUNNING_MODERATE
                || level >= android.content.ComponentCallbacks2.TRIM_MEMORY_BACKGROUND) {
            if (nativeMap != null) nativeMap.onLowMemory();
            if (webView != null && level >= android.content.ComponentCallbacks2.TRIM_MEMORY_BACKGROUND) {
                try {
                    webView.clearCache(false);
                } catch (Throwable ignored) {}
            }
        }
    }

    @Override
    public void onConfigurationChanged(android.content.res.Configuration configuration) {
        super.onConfigurationChanged(configuration);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            setPictureInPictureContent(isInPictureInPictureMode());
        }
    }

    private void setPictureInPictureContent(boolean inPictureInPictureMode) {
        if (webView != null) {
            webView.setVisibility(View.VISIBLE);
            initializeWebPipDirections(inPictureInPictureMode);
            String pipScript = "document.documentElement.classList.toggle('wayora-pip-mode',"
                    + inPictureInPictureMode
                    + ");window.dispatchEvent(new Event('resize'));"
                    + "window.dispatchEvent(new CustomEvent('wayora:pip-changed',{detail:{active:"
                    + inPictureInPictureMode + "}}));";
            webView.evaluateJavascript(pipScript, null);
            mainHandler.postDelayed(() -> {
                if (webView != null && !isFinishing()) {
                    webView.evaluateJavascript(pipScript, null);
                }
            }, 180L);
        }
        if (pipDirectionsView != null) {
            // Directions are rendered inside the WebView so the map and text
            // share the exact PiP viewport and cannot overlap as separate panels.
            pipDirectionsView.setVisibility(View.GONE);
        }
    }

    private final BroadcastReceiver wakeWordReceiver = new BroadcastReceiver() {
        @Override
        public void onReceive(android.content.Context context, Intent intent) {
            if (intent == null) return;
            String action = intent.getAction();
            if (WayoraWakeWordService.ACTION_WAKE_TRIGGERED.equals(action)) {
                pendingWakeTranscript = intent.getStringExtra(WayoraWakeWordService.EXTRA_TRANSCRIPT);
                pendingWakeCommand = intent.getStringExtra(WayoraWakeWordService.EXTRA_COMMAND);
                deliverPendingWakeTrigger();
            } else if (WayoraWakeWordService.ACTION_WAKE_STATE.equals(action)) {
                String st = intent.getStringExtra(WayoraWakeWordService.EXTRA_STATE);
                if (webView != null && st != null) {
                    webView.evaluateJavascript(
                            "window.WAYORA_WAKE_WORD_STATE&&window.WAYORA_WAKE_WORD_STATE(" + JSONObject.quote(st) + ");",
                            null
                    );
                }
            }
        }
    };

    private void registerWakeWordReceiver() {
        if (wakeReceiverRegistered) return;
        IntentFilter wf = new IntentFilter();
        wf.addAction(WayoraWakeWordService.ACTION_WAKE_TRIGGERED);
        wf.addAction(WayoraWakeWordService.ACTION_WAKE_STATE);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            registerReceiver(wakeWordReceiver, wf, ContextCompat.RECEIVER_NOT_EXPORTED);
        } else {
            registerReceiver(wakeWordReceiver, wf);
        }
        wakeReceiverRegistered = true;
    }

    private void deliverPendingSharedPlace() {
        if (!pageReady || webView == null || pendingSharedPlaceJson == null) return;
        String json = pendingSharedPlaceJson;
        String script = "(function(){if(typeof window.WAYORA_OPEN_SHARED_PLACE==='function'){window.WAYORA_OPEN_SHARED_PLACE("
                + JSONObject.quote(json) + ");return true;}return false;})()";
        webView.evaluateJavascript(script, result -> {
            if ("true".equals(result)) {
                pendingSharedPlaceJson = null;
                sharedPlaceDeliveryAttempts = 0;
            } else if (++sharedPlaceDeliveryAttempts < 40) {
                mainHandler.postDelayed(this::deliverPendingSharedPlace, 250);
            } else {
                pendingSharedPlaceJson = null;
                sharedPlaceDeliveryAttempts = 0;
            }
        });
    }

    private void handleSharedGoogleMapsText(String sharedText, String subject) {
        new Thread(() -> {
            String resolvedUrl = sharedText;
            java.util.regex.Matcher urlMatcher = java.util.regex.Pattern
                    .compile("(https?://\\S+)")
                    .matcher(sharedText);
            String extractedUrl = urlMatcher.find() ? urlMatcher.group(1) : "";
            if (extractedUrl.contains("maps.app.goo.gl") || extractedUrl.contains("goo.gl/maps")) {
                String current = extractedUrl;
                for (int hop = 0; hop < 6; hop++) {
                    try {
                        java.net.HttpURLConnection conn = (java.net.HttpURLConnection) new java.net.URL(current).openConnection();
                        conn.setInstanceFollowRedirects(false);
                        conn.setRequestProperty("User-Agent", "Mozilla/5.0 (Linux; Android 14) WAYORA");
                        conn.setConnectTimeout(4500);
                        conn.setReadTimeout(4500);
                        int code = conn.getResponseCode();
                        String loc = conn.getHeaderField("Location");
                        if ((code >= 300 && code < 400) && loc != null && !loc.isEmpty()) {
                            conn.disconnect();
                            current = loc;
                            resolvedUrl = loc;
                        } else if (code == 200) {
                            try (java.io.BufferedReader br = new java.io.BufferedReader(
                                    new java.io.InputStreamReader(conn.getInputStream()))) {
                                StringBuilder html = new StringBuilder();
                                String line;
                                while ((line = br.readLine()) != null && html.length() < 16384) {
                                    html.append(line).append('\n');
                                }
                                java.util.regex.Matcher og = java.util.regex.Pattern
                                        .compile("property=[\"']og:url[\"']\\s+content=[\"']([^\"']+)[\"']")
                                        .matcher(html.toString());
                                if (og.find()) {
                                    resolvedUrl = android.text.Html.fromHtml(og.group(1), android.text.Html.FROM_HTML_MODE_LEGACY).toString();
                                }
                            } catch (Exception ignored) {
                            }
                            conn.disconnect();
                            break;
                        } else {
                            conn.disconnect();
                            break;
                        }
                    } catch (Exception ignored) {
                        break;
                    }
                }
            }

            Double lat = null;
            Double lng = null;
            Double originLat = null;
            Double originLng = null;
            String originName = "";
            String name = subject != null ? subject.trim() : "";

            // Google Maps stores exact pinned/destination coords in !3d<lat>!4d<lng>
            // (whereas @lat,lng is only the map viewport center!). Always parse !3d!4d FIRST.
            java.util.List<double[]> dataPins = new java.util.ArrayList<>();
            java.util.regex.Matcher dataPinMatcher = java.util.regex.Pattern
                    .compile("!3d(-?\\d+\\.\\d+)!4d(-?\\d+\\.\\d+)")
                    .matcher(resolvedUrl);
            while (dataPinMatcher.find()) {
                try {
                    dataPins.add(new double[]{
                            Double.parseDouble(dataPinMatcher.group(1)),
                            Double.parseDouble(dataPinMatcher.group(2))
                    });
                } catch (Exception ignored) {
                }
            }
            if (dataPins.size() >= 2) {
                originLat = dataPins.get(0)[0];
                originLng = dataPins.get(0)[1];
                lat = dataPins.get(dataPins.size() - 1)[0];
                lng = dataPins.get(dataPins.size() - 1)[1];
            } else if (dataPins.size() == 1) {
                lat = dataPins.get(0)[0];
                lng = dataPins.get(0)[1];
            }

            // Parse Google Maps /maps/dir/<origin>/<destination> routes
            java.util.regex.Matcher dirMatcher = java.util.regex.Pattern
                    .compile("/maps/dir/([^/?#]+)/([^/?#]+)")
                    .matcher(resolvedUrl);
            if (dirMatcher.find()) {
                try {
                    String rawO = java.net.URLDecoder.decode(dirMatcher.group(1).replace('+', ' '), "UTF-8").trim();
                    String rawD = java.net.URLDecoder.decode(dirMatcher.group(2).replace('+', ' '), "UTF-8").trim();
                    boolean oIsCurrent = rawO.isEmpty() || rawO.equalsIgnoreCase("Current Location")
                            || rawO.equalsIgnoreCase("My Location") || rawO.startsWith("@");
                    if (!oIsCurrent) {
                        java.util.regex.Matcher oc = java.util.regex.Pattern
                                .compile("^(-?\\d+\\.\\d+),\\s*(-?\\d+\\.\\d+)$").matcher(rawO);
                        if (oc.find() && originLat == null) {
                            originLat = Double.parseDouble(oc.group(1));
                            originLng = Double.parseDouble(oc.group(2));
                        } else if (originName.isEmpty()) {
                            originName = rawO;
                        }
                    }
                    if (!rawD.isEmpty() && !rawD.startsWith("@") && !rawD.startsWith("data=")) {
                        java.util.regex.Matcher dc = java.util.regex.Pattern
                                .compile("^(-?\\d+\\.\\d+),\\s*(-?\\d+\\.\\d+)$").matcher(rawD);
                        if (dc.find() && lat == null) {
                            lat = Double.parseDouble(dc.group(1));
                            lng = Double.parseDouble(dc.group(2));
                        } else if (name.isEmpty()) {
                            name = rawD;
                        }
                    }
                } catch (Exception ignored) {
                }
            }

            // Parse query-param origin/destination (?saddr=...&daddr=... or ?origin=...&destination=...)
            try {
                Uri parsedUri = Uri.parse(resolvedUrl);
                String qDest = parsedUri.getQueryParameter("destination");
                if (qDest == null || qDest.isEmpty()) qDest = parsedUri.getQueryParameter("daddr");
                String qOrig = parsedUri.getQueryParameter("origin");
                if (qOrig == null || qOrig.isEmpty()) qOrig = parsedUri.getQueryParameter("saddr");
                if (qOrig != null && !qOrig.isEmpty() && originLat == null && originName.isEmpty()) {
                    java.util.regex.Matcher oc = java.util.regex.Pattern
                            .compile("^(-?\\d+\\.\\d+),\\s*(-?\\d+\\.\\d+)$").matcher(qOrig.trim());
                    if (oc.find()) {
                        originLat = Double.parseDouble(oc.group(1));
                        originLng = Double.parseDouble(oc.group(2));
                    } else {
                        originName = qOrig.trim();
                    }
                }
                if (qDest != null && !qDest.isEmpty() && lat == null && name.isEmpty()) {
                    java.util.regex.Matcher dc = java.util.regex.Pattern
                            .compile("^(-?\\d+\\.\\d+),\\s*(-?\\d+\\.\\d+)$").matcher(qDest.trim());
                    if (dc.find()) {
                        lat = Double.parseDouble(dc.group(1));
                        lng = Double.parseDouble(dc.group(2));
                    } else {
                        name = qDest.trim();
                    }
                }
            } catch (Exception ignored) {
            }

            if (lat == null || lng == null) {
                java.util.regex.Matcher geoMatcher = java.util.regex.Pattern
                        .compile("(?:@|q=|ll=|geo:)(-?\\d+\\.\\d+),\\s*(-?\\d+\\.\\d+)")
                        .matcher(resolvedUrl);
                if (geoMatcher.find()) {
                    try {
                        lat = Double.parseDouble(geoMatcher.group(1));
                        lng = Double.parseDouble(geoMatcher.group(2));
                    } catch (Exception ignored) {
                    }
                }
            }
            if (name.isEmpty()) {
                java.util.regex.Matcher placeMatcher = java.util.regex.Pattern
                        .compile("/maps/place/([^/@?]+)")
                        .matcher(resolvedUrl);
                if (placeMatcher.find()) {
                    try {
                        name = java.net.URLDecoder.decode(placeMatcher.group(1).replace('+', ' '), "UTF-8");
                    } catch (Exception ignored) {
                    }
                } else if (!extractedUrl.isEmpty()) {
                    name = sharedText.replace(extractedUrl, "").replaceAll("[\\r\\n]+", " ").trim();
                }
            }

            JSONObject payload = new JSONObject();
            try {
                if (lat != null && lng != null) {
                    payload.put("lat", lat);
                    payload.put("lng", lng);
                }
                if (originLat != null && originLng != null) {
                    payload.put("originLat", originLat);
                    payload.put("originLng", originLng);
                }
                if (!originName.isEmpty()) {
                    payload.put("originName", originName);
                }
                payload.put("name", name.isEmpty() ? "Shared Google Maps Location" : name);
                payload.put("rawUrl", resolvedUrl);
            } catch (Exception ignored) {
            }

            final String jsonStr = payload.toString();
            runOnUiThread(() -> {
                pendingSharedPlaceJson = jsonStr;
                sharedPlaceDeliveryAttempts = 0;
                if (webView != null) {
                    String cur = webView.getUrl();
                    if (cur == null || !cur.contains("/explore")) {
                        webView.loadUrl(APP_URL);
                    } else {
                        deliverPendingSharedPlace();
                    }
                }
            });
        }).start();
    }

    private void deliverPendingWakeTrigger() {
        if (!pageReady || webView == null || pendingWakeTranscript == null) return;
        String transcript = pendingWakeTranscript;
        String command = pendingWakeCommand != null ? pendingWakeCommand : "";
        String script = "(function(){if(typeof window.WAYORA_WAKE_WORD_TRIGGERED==='function'){window.WAYORA_WAKE_WORD_TRIGGERED("
                + JSONObject.quote(transcript) + "," + JSONObject.quote(command) + ");return true;}return false;})()";
        webView.evaluateJavascript(script, result -> {
            if ("true".equals(result)) {
                pendingWakeTranscript = null;
                pendingWakeCommand = null;
                wakeDeliveryAttempts = 0;
            } else if (++wakeDeliveryAttempts < 40) {
                mainHandler.postDelayed(this::deliverPendingWakeTrigger, 250);
            } else {
                pendingWakeTranscript = null;
                pendingWakeCommand = null;
                wakeDeliveryAttempts = 0;
            }
        });
    }

    private final BroadcastReceiver navigationProgressReceiver = new BroadcastReceiver() {
        @Override
        public void onReceive(android.content.Context context, Intent intent) {
            String progress = intent.getStringExtra(NavigationTrackingService.EXTRA_PROGRESS);
            if (progress != null) updatePipDirections(progress);
        }
    };

    private View createPipDirectionsView() {
        FrameLayout frame = new FrameLayout(this);
        frame.setBackgroundColor(Color.TRANSPARENT);
        frame.setClickable(false);
        LinearLayout card = new LinearLayout(this);
        card.setOrientation(LinearLayout.VERTICAL);
        card.setGravity(Gravity.CENTER_VERTICAL);
        card.setPadding(dp(10), dp(6), dp(10), dp(6));
        GradientDrawable background = new GradientDrawable(
                GradientDrawable.Orientation.TL_BR,
                new int[]{Color.argb(238, 24, 43, 48), Color.argb(242, 9, 20, 25)}
        );
        background.setCornerRadius(dp(14));
        background.setStroke(dp(1), Color.argb(150, 197, 243, 106));
        card.setBackground(background);
        FrameLayout.LayoutParams cardParams = new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.WRAP_CONTENT,
                Gravity.BOTTOM | Gravity.CENTER_HORIZONTAL
        );
        cardParams.setMargins(dp(5), dp(5), dp(5), dp(5));
        frame.addView(card, cardParams);

        TextView eyebrow = new TextView(this);
        eyebrow.setText("WAYORA  ·  LIVE DIRECTIONS");
        eyebrow.setTextColor(Color.rgb(197, 243, 106));
        eyebrow.setTextSize(7);
        eyebrow.setLetterSpacing(.1f);
        card.addView(eyebrow);

        pipInstructionView = new TextView(this);
        pipInstructionView.setText("Preparing directions…");
        pipInstructionView.setTextColor(Color.WHITE);
        pipInstructionView.setTextSize(15);
        pipInstructionView.setTypeface(Typeface.create("sans-serif", Typeface.BOLD));
        pipInstructionView.setMaxLines(1);
        pipInstructionView.setEllipsize(android.text.TextUtils.TruncateAt.END);
        LinearLayout.LayoutParams instructionParams = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT
        );
        instructionParams.topMargin = dp(2);
        card.addView(pipInstructionView, instructionParams);

        pipDetailView = new TextView(this);
        pipDetailView.setTextColor(Color.rgb(190, 209, 207));
        pipDetailView.setTextSize(9);
        pipDetailView.setMaxLines(1);
        pipDetailView.setEllipsize(android.text.TextUtils.TruncateAt.END);
        LinearLayout.LayoutParams detailParams = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT
        );
        detailParams.topMargin = dp(1);
        card.addView(pipDetailView, detailParams);
        frame.setContentDescription("WAYORA live turn-by-turn directions");
        return frame;
    }

    private PictureInPictureParams buildPictureInPictureParams() {
        PictureInPictureParams.Builder builder = new PictureInPictureParams.Builder()
                .setAspectRatio(new Rational(9, 16));
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            builder.setAutoEnterEnabled(navigationTrackingStarted);
            builder.setSeamlessResizeEnabled(true);
        }
        if (webView != null && webView.getWidth() > 0 && webView.getHeight() > 0) {
            builder.setSourceRectHint(new Rect(0, 0, webView.getWidth(), webView.getHeight()));
        }
        return builder.build();
    }

    private void updatePictureInPictureParams() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        try {
            setPictureInPictureParams(buildPictureInPictureParams());
        } catch (RuntimeException failure) {
            Log.w(TAG, "Could not update picture-in-picture layout.", failure);
        }
    }

    private void updatePipDirections(String progressJson) {
        if (pipInstructionView == null || pipDetailView == null) return;
        try {
            JSONObject progress = new JSONObject(progressJson);
            if (progress.optBoolean("stopped", false)) {
                navigationTrackingStarted = false;
                pipInstructionView.setText("Navigation ended");
                pipDetailView.setText("Return to WAYORA to plan another route");
                updateWebPipDirections("Navigation ended", "Return to WAYORA to plan another route");
                updatePictureInPictureParams();
                return;
            }
            boolean arrived = progress.optBoolean("arrived", false);
            boolean offRoute = progress.optBoolean("offRoute", false);
            String instruction = progress.optString("instruction", "Continue along the route");
            int turnMetres = progress.optInt("distanceToTurnMetres", -1);
            double remainingKm = Math.max(0, progress.optDouble("remainingKm", 0));
            int remainingSeconds = Math.max(0, progress.optInt("remainingSeconds", 0));
            pipInstructionView.setText(arrived ? "You have arrived" : instruction);
            String turn = arrived ? "Destination reached"
                    : offRoute ? "Route update needed"
                    : turnMetres >= 0 ? "In " + formatPipDistance(turnMetres)
                    : "Continue on route";
            String remaining = arrived ? "Navigation complete"
                    : formatPipDistance((int) Math.round(remainingKm * 1000)) + " left · "
                    + formatPipDuration(remainingSeconds);
            pipDetailView.setText(turn + "  ·  " + remaining);
            updateWebPipDirections(instruction, turn + "  ·  " + remaining);
            updatePictureInPictureParams();
        } catch (org.json.JSONException invalidProgress) {
            Log.w(TAG, "Ignoring invalid directions for the picture-in-picture card.");
        }
    }

    private void updateWebPipDirections(String instruction, String detail) {
        if (webView == null || Build.VERSION.SDK_INT < Build.VERSION_CODES.KITKAT) return;
        String script = "if(window.WayoraPipDirections)window.WayoraPipDirections.update("
                + JSONObject.quote(instruction) + "," + JSONObject.quote(detail) + ");";
        webView.evaluateJavascript(script, null);
    }

    private void initializeWebPipDirections(boolean visible) {
        if (webView == null || Build.VERSION.SDK_INT < Build.VERSION_CODES.KITKAT) return;
        String instruction = pipInstructionView == null ? "Preparing directions…" : pipInstructionView.getText().toString();
        String detail = pipDetailView == null ? "" : pipDetailView.getText().toString();
        String script = "(()=>{"
                + "let card=document.getElementById('wayora-pip-directions');"
                + "if(!card){card=document.createElement('div');card.id='wayora-pip-directions';card.className='wayora-pip-directions';"
                + "card.innerHTML='<div class=\"wayora-pip-instruction\"></div><div class=\"wayora-pip-detail\"></div>';"
                + "(document.querySelector('.mapspace')||document.body).appendChild(card)}"
                + "const instruction=card.querySelector('.wayora-pip-instruction'),detail=card.querySelector('.wayora-pip-detail');"
                + "window.WayoraPipDirections={update:(i,d)=>{instruction.textContent=i||'Continue along the route';detail.textContent=d||''},setVisible:v=>{card.style.display=v?'block':'none'}};"
                + "window.WayoraPipDirections.update(" + JSONObject.quote(instruction) + "," + JSONObject.quote(detail) + ");"
                + "window.WayoraPipDirections.setVisible(" + visible + ");})()";
        webView.evaluateJavascript(script, null);
    }

    private String formatPipDistance(int metres) {
        if (metres < 1000) return Math.max(0, metres) + " m";
        return String.format(Locale.getDefault(), "%.1f km", metres / 1000d);
    }

    private String formatPipDuration(int seconds) {
        int minutes = Math.max(0, (int) Math.round(seconds / 60d));
        if (minutes < 60) return minutes + " min";
        return (minutes / 60) + " hr " + (minutes % 60) + " min";
    }

    private View createSplashOverlay() {
        // Pure solid dark curtain matching WavyAppSplash background so the user sees
        // ONLY the single real cute in-app Wavy + WAYORA symbol animation with zero double flash.
        FrameLayout splash = new FrameLayout(this);
        splash.setBackgroundColor(Color.rgb(9, 15, 14));
        splash.setClickable(true);
        splash.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_YES);
        splash.setContentDescription("WAYORA is loading");
        return splash;
    }

    private int dp(float value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }

    private void dismissSplashWhenReady() {
        if (splashOverlay == null || splashDismissScheduled) return;
        splashDismissScheduled = true;
        // Hand off quickly to the real in-app WavyAppSplash (exact cute WavyDropMascot + WAYORA symbol)
        mainHandler.postDelayed(() -> {
            View overlay = splashOverlay;
            if (overlay == null) return;
            overlay.animate().alpha(0f).setDuration(200).withEndAction(() -> {
                if (overlay.getParent() instanceof FrameLayout) {
                    ((FrameLayout) overlay.getParent()).removeView(overlay);
                }
                if (splashOverlay == overlay) splashOverlay = null;
            }).start();
        }, 120L);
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
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setCacheMode(WebSettings.LOAD_DEFAULT);
        view.setLayerType(View.LAYER_TYPE_HARDWARE, null);
        view.setOverScrollMode(View.OVER_SCROLL_NEVER);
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
            if ("GET".equalsIgnoreCase(request.getMethod())) {
                WebResourceResponse cachedTile = MapTileCache.fetchCached(WayoraActivity.this, request.getUrl());
                if (cachedTile != null) return cachedTile;
            }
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
                initializeWebPipDirections(isInPictureInPictureMode());
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && isInPictureInPictureMode()) {
                    setPictureInPictureContent(true);
                }
                dismissSplashWhenReady();
                deliverPendingOAuthCallback();
                deliverPendingNativeGoogleResult();
                deliverPendingNativeNavigationStop();
                deliverPendingWakeTrigger();
                deliverPendingSharedPlace();
                deliverPendingExploreResume();
                if ("/explore".equals(Uri.parse(url).getPath())
                        && getSharedPreferences("wayora_prefs", MODE_PRIVATE).getBoolean("onboarding_done", false)) {
                    requestStartupLocationPermission();
                }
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
            if (androidPermissions.contains(Manifest.permission.RECORD_AUDIO) && pauseConflictingMicClientsForWeb()) {
                mainHandler.postDelayed(() -> {
                    if (!isFinishing()) {
                        try {
                            request.grant(request.getResources());
                        } catch (Exception ignored) {
                        }
                    }
                }, 360L);
            } else {
                request.grant(request.getResources());
            }
            return;
        }

        pendingMediaRequest = request;
        requestPermissions(androidPermissions.toArray(new String[0]), MEDIA_PERMISSION_REQUEST);
    }

    private boolean pauseConflictingMicClientsForWeb() {
        boolean pausedAny = false;
        if (!activeNativeAudio.isEmpty()) {
            for (Integer streamId : new ArrayList<>(activeNativeAudio.keySet())) {
                stopNativeMicrophone(streamId);
                pausedAny = true;
            }
        }
        if (acousticClassifier != null && acousticClassifier.isRunning() && !acousticClassifier.isPaused()) {
            acousticClassifier.pause();
            acousticPausedForWebMedia = true;
            pausedAny = true;
        }
        if (WayoraWakeWordService.pauseSynchronously()) {
            wakePausedForWebMedia = true;
            pausedAny = true;
        } else if (WayoraWakeWordService.isWakeEnabledPref(this)
                && !"paused".equals(WayoraWakeWordService.currentState)
                && !"stopped".equals(WayoraWakeWordService.currentState)) {
            dispatchWakeServiceAction(WayoraWakeWordService.ACTION_PAUSE);
            wakePausedForWebMedia = true;
            pausedAny = true;
        }
        try {
            android.media.AudioManager am = (android.media.AudioManager) getSystemService(AUDIO_SERVICE);
            if (am != null) am.setMode(android.media.AudioManager.MODE_NORMAL);
        } catch (Exception ignored) {
        }
        return pausedAny;
    }

    private void restoreMicClientsAfterWeb() {
        if (acousticPausedForWebMedia) {
            acousticPausedForWebMedia = false;
            if (acousticClassifier != null && acousticClassifier.isRunning() && acousticClassifier.isPaused()) {
                acousticClassifier.resume();
            }
        }
        if (wakePausedForWebMedia) {
            wakePausedForWebMedia = false;
            if (WayoraWakeWordService.isWakeEnabledPref(this)
                    && checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
                dispatchWakeServiceAction(WayoraWakeWordService.ACTION_RESUME);
            }
        }
    }

    private boolean hasLocationPermission() {
        return checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
                || checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED;
    }

    private void requestStartupLocationPermission() {
        if (startupLocationPermissionRequested) return;
        startupLocationPermissionRequested = true;
        if (hasLocationPermission() || locationPermissionInFlight) return;
        locationPermissionInFlight = true;
        requestPermissions(
                new String[]{Manifest.permission.ACCESS_COARSE_LOCATION, Manifest.permission.ACCESS_FINE_LOCATION},
                LOCATION_PERMISSION_REQUEST
        );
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
        if (requestCode == ACOUSTIC_PERMISSION_REQUEST) {
            boolean granted = checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED;
            if (granted && acousticClassifier != null) {
                acousticClassifier.start(pendingAcousticBatteryMode);
            } else if (webView != null) {
                webView.evaluateJavascript(
                        "window.WAYORA_NATIVE_ACOUSTIC_STATE&&window.WAYORA_NATIVE_ACOUSTIC_STATE('permission_denied','Microphone permission denied');",
                        null
                );
            }
            if (webView != null) {
                webView.evaluateJavascript("window.WAYORA_NATIVE_PERM_REFRESH&&window.WAYORA_NATIVE_PERM_REFRESH();", null);
            }
            return;
        }
        if (requestCode == CAMERA_PERMISSION_REQUEST || requestCode == SETTINGS_PERMISSION_REQUEST) {
            boolean allGranted = grantResults.length > 0;
            for (int res : grantResults) {
                if (res != PackageManager.PERMISSION_GRANTED) allGranted = false;
            }
            if (!allGranted && permissions.length > 0 && Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                boolean blockedForever = false;
                for (int i = 0; i < permissions.length; i++) {
                    if (grantResults[i] != PackageManager.PERMISSION_GRANTED
                            && !shouldShowRequestPermissionRationale(permissions[i])) {
                        blockedForever = true;
                        break;
                    }
                }
                if (blockedForever) {
                    Toast.makeText(
                            this,
                            "Permission blocked in Android Settings — opening App Settings so you can Allow it.",
                            Toast.LENGTH_LONG
                    ).show();
                    mainHandler.postDelayed(() -> {
                        Intent intent = new Intent(android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
                        intent.setData(Uri.fromParts("package", getPackageName(), null));
                        startActivity(intent);
                    }, 350L);
                }
            }
            if (webView != null) {
                webView.evaluateJavascript("window.WAYORA_NATIVE_PERM_REFRESH&&window.WAYORA_NATIVE_PERM_REFRESH();", null);
            }
            return;
        }
        if (requestCode == WAKE_WORD_PERMISSION_REQUEST) {
            if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
                dispatchWakeServiceAction(WayoraWakeWordService.ACTION_START);
            } else if (webView != null) {
                webView.evaluateJavascript(
                        "window.WAYORA_WAKE_WORD_STATE&&window.WAYORA_WAKE_WORD_STATE('permission_denied');",
                        null
                );
            }
            if (webView != null) {
                webView.evaluateJavascript("window.WAYORA_NATIVE_PERM_REFRESH&&window.WAYORA_NATIVE_PERM_REFRESH();", null);
            }
            return;
        }
        if (requestCode == LOCATION_PERMISSION_REQUEST) {
            boolean granted = hasLocationPermission();
            if (pendingLocPermissionId >= 0) {
                int id = pendingLocPermissionId;
                pendingLocPermissionId = -1;
                notifyNativePermission(id, granted);
            }
            if (pendingLocationCallback != null) {
                pendingLocationCallback.invoke(pendingLocationOrigin, granted, false);
                pendingLocationCallback = null;
                pendingLocationOrigin = null;
            }
        } else if (requestCode == MEDIA_PERMISSION_REQUEST && pendingMediaRequest != null) {
            PermissionRequest request = pendingMediaRequest;
            pendingMediaRequest = null;
            if (webPermissionsGranted(request.getResources())) {
                if (pauseConflictingMicClientsForWeb()) {
                    mainHandler.postDelayed(() -> {
                        if (!isFinishing()) {
                            try {
                                request.grant(request.getResources());
                            } catch (Exception ignored) {
                            }
                        }
                    }, 360L);
                } else {
                    request.grant(request.getResources());
                }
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
        if (webView != null) {
            webView.evaluateJavascript("window.WAYORA_NATIVE_PERM_REFRESH&&window.WAYORA_NATIVE_PERM_REFRESH();", null);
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
        } else if (requestCode == VEHICLE_SCANNER_REQUEST) {
            JSONObject out = new JSONObject();
            try {
                if (resultCode == RESULT_OK && data != null) {
                    out.put("status", "ok");
                    out.put("rawText", data.getStringExtra(VehiclePlateScannerActivity.EXTRA_RAW_TEXT));
                    out.put("candidatePlate", data.getStringExtra(VehiclePlateScannerActivity.EXTRA_CANDIDATE_PLATE));
                    out.put("previewDataUrl", data.getStringExtra(VehiclePlateScannerActivity.EXTRA_PREVIEW_DATA_URL));
                } else {
                    out.put("status", "cancelled");
                }
            } catch (Exception ignored) {
            }
            if (webView != null) {
                webView.evaluateJavascript(
                        "window.WAYORA_NATIVE_OCR_RESULT&&window.WAYORA_NATIVE_OCR_RESULT(" + out + ");",
                        null
                );
            }
        } else if (requestCode == DRIVE_AUTH_REQUEST) {
            if (resultCode == RESULT_OK && data != null) {
                try {
                    com.google.android.gms.auth.api.identity.AuthorizationResult res =
                            com.google.android.gms.auth.api.identity.Identity.getAuthorizationClient(this)
                                    .getAuthorizationResultFromIntent(data);
                    String accessToken = res.getAccessToken();
                    if (accessToken != null && !accessToken.isEmpty()) {
                        deliverNativeDriveToken(accessToken);
                        return;
                    }
                } catch (Exception err) {
                    Log.w(TAG, "Native Drive auth result parse failed", err);
                }
            }
            deliverNativeDriveFallback("Drive authorization was cancelled.");
        }
    }

    private void deliverNativeDriveToken(String accessToken) {
        if (webView == null) return;
        String quoted = JSONObject.quote(accessToken);
        runOnUiThread(() -> webView.evaluateJavascript(
                "window.WAYORA_NATIVE_DRIVE_TOKEN&&window.WAYORA_NATIVE_DRIVE_TOKEN(" + quoted + ");",
                null
        ));
    }

    private void deliverNativeDriveFallback(String reason) {
        if (webView == null) return;
        String quoted = JSONObject.quote(reason == null ? "" : reason);
        runOnUiThread(() -> webView.evaluateJavascript(
                "window.WAYORA_NATIVE_DRIVE_FALLBACK&&window.WAYORA_NATIVE_DRIVE_FALLBACK(" + quoted + ");",
                null
        ));
    }

    private void startNativeGoogleDriveAuthFlow() {
        try {
            com.google.android.gms.auth.api.identity.AuthorizationRequest request =
                    com.google.android.gms.auth.api.identity.AuthorizationRequest.builder()
                            .setRequestedScopes(java.util.Collections.singletonList(
                                    new com.google.android.gms.common.api.Scope("https://www.googleapis.com/auth/drive.file")))
                            .build();
            com.google.android.gms.auth.api.identity.Identity.getAuthorizationClient(this)
                    .authorize(request)
                    .addOnSuccessListener(result -> {
                        if (result.hasResolution() && result.getPendingIntent() != null) {
                            try {
                                startIntentSenderForResult(
                                        result.getPendingIntent().getIntentSender(),
                                        DRIVE_AUTH_REQUEST,
                                        null, 0, 0, 0);
                            } catch (Exception err) {
                                Log.w(TAG, "Could not launch native Drive consent sheet", err);
                                deliverNativeDriveFallback(err.getMessage());
                            }
                        } else if (result.getAccessToken() != null && !result.getAccessToken().isEmpty()) {
                            deliverNativeDriveToken(result.getAccessToken());
                        } else {
                            deliverNativeDriveFallback("No Drive access token returned.");
                        }
                    })
                    .addOnFailureListener(err -> {
                        Log.w(TAG, "Native Google Drive authorize() failed; falling back to browser OAuth", err);
                        deliverNativeDriveFallback(err.getMessage());
                    });
        } catch (Throwable err) {
            Log.w(TAG, "Native Google Drive authorize() unavailable", err);
            deliverNativeDriveFallback(err.getMessage());
        }
    }

    private void initializeWavyTextToSpeech() {
        wavyTextToSpeech = new TextToSpeech(this, status -> {
            wavyTextToSpeechReady = status == TextToSpeech.SUCCESS;
            if (wavyTextToSpeechReady && wavyTextToSpeech != null) {
                int languageResult = wavyTextToSpeech.setLanguage(Locale.getDefault());
                if (languageResult == TextToSpeech.LANG_MISSING_DATA
                        || languageResult == TextToSpeech.LANG_NOT_SUPPORTED) {
                    wavyTextToSpeech.setLanguage(Locale.US);
                }
            }
        });
        wavyTextToSpeech.setOnUtteranceProgressListener(new UtteranceProgressListener() {
            @Override
            public void onStart(String utteranceId) {
                notifyWavyTts(utteranceId, "start");
            }

            @Override
            public void onDone(String utteranceId) {
                notifyWavyTts(utteranceId, "done");
            }

            @Override
            public void onError(String utteranceId) {
                notifyWavyTts(utteranceId, "error");
            }

            @Override
            public void onStop(String utteranceId, boolean interrupted) {
                notifyWavyTts(utteranceId, interrupted ? "stopped" : "done");
            }
        });
    }

    private void notifyWavyTts(String utteranceId, String event) {
        if (utteranceId == null || webView == null) return;
        String idJson = JSONObject.quote(utteranceId);
        String eventJson = JSONObject.quote(event);
        mainHandler.post(() -> {
            if (webView != null) {
                webView.evaluateJavascript(
                        "window.WAYORA_NATIVE_TTS_EVENT&&window.WAYORA_NATIVE_TTS_EVENT(" + idJson + "," + eventJson + ");",
                        null
                );
            }
        });
    }

    private final class NativeBridge {
        @JavascriptInterface
        public boolean isNativeMapSupported() {
            return nativeMap != null && nativeMap.isSupported();
        }

        @JavascriptInterface
        public int getDeviceRamMb() {
            try {
                android.app.ActivityManager am = (android.app.ActivityManager) getSystemService(android.content.Context.ACTIVITY_SERVICE);
                if (am != null) {
                    android.app.ActivityManager.MemoryInfo mi = new android.app.ActivityManager.MemoryInfo();
                    am.getMemoryInfo(mi);
                    return (int) (mi.totalMem / (1024L * 1024L));
                }
            } catch (Throwable ignored) {}
            return 0;
        }

        @JavascriptInterface
        public int getBatteryPercent() {
            try {
                android.content.IntentFilter filter = new android.content.IntentFilter(android.content.Intent.ACTION_BATTERY_CHANGED);
                android.content.Intent status = registerReceiver(null, filter);
                if (status != null) {
                    int level = status.getIntExtra(android.os.BatteryManager.EXTRA_LEVEL, -1);
                    int scale = status.getIntExtra(android.os.BatteryManager.EXTRA_SCALE, -1);
                    if (level >= 0 && scale > 0) {
                        return Math.round((level * 100f) / scale);
                    }
                }
                android.os.BatteryManager bm = (android.os.BatteryManager) getSystemService(android.content.Context.BATTERY_SERVICE);
                if (bm != null) {
                    int pct = bm.getIntProperty(android.os.BatteryManager.BATTERY_PROPERTY_CAPACITY);
                    if (pct >= 0 && pct <= 100) return pct;
                }
            } catch (Throwable ignored) {}
            return -1;
        }

        @JavascriptInterface
        public boolean isBatteryCharging() {
            try {
                android.content.IntentFilter filter = new android.content.IntentFilter(android.content.Intent.ACTION_BATTERY_CHANGED);
                android.content.Intent status = registerReceiver(null, filter);
                if (status != null) {
                    int st = status.getIntExtra(android.os.BatteryManager.EXTRA_STATUS, -1);
                    return st == android.os.BatteryManager.BATTERY_STATUS_CHARGING
                            || st == android.os.BatteryManager.BATTERY_STATUS_FULL;
                }
            } catch (Throwable ignored) {}
            return false;
        }

        @JavascriptInterface
        public void setNativeMapEnabled(boolean enabled) {
            runOnUiThread(() -> {
                if (nativeMap != null) nativeMap.setEnabled(enabled);
            });
        }

        @JavascriptInterface
        public void setNativeMapSurfaceLight(boolean light) {
            runOnUiThread(() -> {
                if (nativeMap != null) nativeMap.setSurfaceLight(light);
            });
        }

        @JavascriptInterface
        public void setNativeMapStyleJson(String styleJson) {
            runOnUiThread(() -> {
                if (nativeMap != null) nativeMap.setStyleJson(styleJson);
            });
        }

        @JavascriptInterface
        public void setNativeMapCamera(double lng, double lat, double zoom, double bearing, double pitch, boolean animate) {
            runOnUiThread(() -> {
                if (nativeMap != null) nativeMap.setCamera(lng, lat, zoom, bearing, pitch, animate);
            });
        }

        @JavascriptInterface
        public void setNativeMapTiltEnabled(boolean allowTilt) {
            runOnUiThread(() -> {
                if (nativeMap != null) nativeMap.setTiltEnabled(allowTilt);
            });
        }

        @JavascriptInterface
        public void fitNativeMapBounds(double west, double south, double east, double north,
                                       int padLeftDp, int padTopDp, int padRightDp, int padBottomDp) {
            runOnUiThread(() -> {
                if (nativeMap != null) {
                    nativeMap.fitBounds(west, south, east, north, padLeftDp, padTopDp, padRightDp, padBottomDp);
                }
            });
        }

        @JavascriptInterface
        public void zoomNativeMapBy(double delta) {
            runOnUiThread(() -> {
                if (nativeMap != null) nativeMap.zoomBy(delta);
            });
        }

        @JavascriptInterface
        public void resetNativeMapNorth() {
            runOnUiThread(() -> {
                if (nativeMap != null) nativeMap.resetNorth();
            });
        }

        @JavascriptInterface
        public void setNativeMapData(String layerName, String geoJson) {
            runOnUiThread(() -> {
                if (nativeMap != null) nativeMap.setGeoJsonData(layerName, geoJson);
            });
        }

        @JavascriptInterface
        public void setNativeMapUiRects(String rectsJson) {
            if (nativeMap != null) nativeMap.updateUiRectsJson(rectsJson);
        }

        @JavascriptInterface
        public boolean isWavyTtsReady() {
            return wavyTextToSpeechReady && wavyTextToSpeech != null;
        }

        @JavascriptInterface
        public boolean speakWavy(String text, String languageTag, String utteranceId) {
            if (!wavyTextToSpeechReady || wavyTextToSpeech == null) return false;
            if (text == null || text.trim().isEmpty() || text.length() > 4000) return false;
            runOnUiThread(() -> {
                TextToSpeech tts = wavyTextToSpeech;
                if (tts == null || !wavyTextToSpeechReady) {
                    notifyWavyTts(utteranceId, "error");
                    return;
                }
                try {
                    Locale requested = languageTag == null || languageTag.trim().isEmpty()
                            ? Locale.getDefault() : Locale.forLanguageTag(languageTag.trim());
                    int languageResult = tts.setLanguage(requested);
                    if (languageResult == TextToSpeech.LANG_MISSING_DATA
                            || languageResult == TextToSpeech.LANG_NOT_SUPPORTED) {
                        tts.setLanguage(Locale.getDefault());
                    }
                    int result = tts.speak(text.trim(), TextToSpeech.QUEUE_FLUSH, null, utteranceId);
                    if (result == TextToSpeech.ERROR) notifyWavyTts(utteranceId, "error");
                } catch (RuntimeException failure) {
                    Log.w(TAG, "Native Wavy speech failed.", failure);
                    notifyWavyTts(utteranceId, "error");
                }
            });
            return true;
        }

        @JavascriptInterface
        public void stopWavySpeech() {
            runOnUiThread(() -> {
                if (wavyTextToSpeech != null) {
                    try { wavyTextToSpeech.stop(); } catch (RuntimeException ignored) {}
                }
            });
        }

        @JavascriptInterface
        public boolean startNativeGoogleSignIn() {
            runOnUiThread(WayoraActivity.this::startNativeGoogleSignInFlow);
            return true;
        }

        @JavascriptInterface
        public boolean requestNativeGoogleDriveAuth() {
            runOnUiThread(WayoraActivity.this::startNativeGoogleDriveAuthFlow);
            return true;
        }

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
        public void requestLocationPermission(int requestId) {
            runOnUiThread(() -> {
                if (hasLocationPermission()) {
                    notifyNativePermission(requestId, true);
                    return;
                }
                if (pendingLocPermissionId >= 0) {
                    notifyNativePermission(requestId, false);
                    return;
                }
                pendingLocPermissionId = requestId;
                locationPermissionInFlight = true;
                requestPermissions(
                        new String[]{Manifest.permission.ACCESS_COARSE_LOCATION, Manifest.permission.ACCESS_FINE_LOCATION},
                        LOCATION_PERMISSION_REQUEST
                );
            });
        }

        @JavascriptInterface
        public void markOnboardingDone() {
            getSharedPreferences("wayora_prefs", MODE_PRIVATE)
                    .edit()
                    .putBoolean("onboarding_done", true)
                    .apply();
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

        // Phase 2: SafeTrack Resilience & Android Keystore Incident Timeline Vault
        @JavascriptInterface
        public boolean isNetworkOnline() {
            return vaultManager != null && vaultManager.isOnline();
        }

        @JavascriptInterface
        public void saveOfflineRoute(String routeJson) {
            if (vaultManager != null) vaultManager.savePlannedRoute(routeJson);
        }

        @JavascriptInterface
        public String loadOfflineRoute() {
            return vaultManager != null ? vaultManager.loadPlannedRoute() : "";
        }

        @JavascriptInterface
        public int queueSafeTrackEvent(String eventJson) {
            return vaultManager != null ? vaultManager.queueEvent(eventJson) : 0;
        }

        @JavascriptInterface
        public String getQueuedSafeTrackEvents() {
            return vaultManager != null ? vaultManager.getQueuedEventsJson() : "[]";
        }

        @JavascriptInterface
        public int getQueuedSafeTrackCount() {
            return vaultManager != null ? vaultManager.getQueueCount() : 0;
        }

        @JavascriptInterface
        public int ackSyncedSafeTrackEvents(String idsJsonArray) {
            return vaultManager != null ? vaultManager.acknowledgeSyncedEvents(idsJsonArray) : 0;
        }

        @JavascriptInterface
        public boolean appendVaultEvent(String entryJson, int retentionDays) {
            return vaultManager != null && vaultManager.appendVaultEntry(entryJson, retentionDays);
        }

        @JavascriptInterface
        public String listVaultEvents(boolean decryptForExport) {
            return vaultManager != null ? vaultManager.listVaultEntries(decryptForExport) : "[]";
        }

        @JavascriptInterface
        public int purgeExpiredVault() {
            return vaultManager != null ? vaultManager.purgeExpiredVault(System.currentTimeMillis()) : 0;
        }

        @JavascriptInterface
        public void clearVault() {
            if (vaultManager != null) vaultManager.clearAllVaultEntries();
        }

        // Phase 3: Vehicle Journey Verification (CameraX + ML Kit OCR)
        @JavascriptInterface
        public void launchVehiclePlateScanner() {
            runOnUiThread(() -> {
                Intent scanIntent = new Intent(WayoraActivity.this, VehiclePlateScannerActivity.class);
                startActivityForResult(scanIntent, VEHICLE_SCANNER_REQUEST);
            });
        }

        // Phase 4: Acoustic Street Activity Intelligence
        @JavascriptInterface
        public void startAcousticSensing(boolean batteryConscious) {
            runOnUiThread(() -> {
                pendingAcousticBatteryMode = batteryConscious;
                if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
                    requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO}, ACOUSTIC_PERMISSION_REQUEST);
                    return;
                }
                if (acousticClassifier != null) acousticClassifier.start(batteryConscious);
            });
        }

        @JavascriptInterface
        public void pauseAcousticSensing() {
            runOnUiThread(() -> {
                if (acousticClassifier != null) acousticClassifier.pause();
            });
        }

        @JavascriptInterface
        public void resumeAcousticSensing() {
            runOnUiThread(() -> {
                if (acousticClassifier != null) acousticClassifier.resume();
            });
        }

        @JavascriptInterface
        public void stopAcousticSensing() {
            runOnUiThread(() -> {
                if (acousticClassifier != null) acousticClassifier.stop();
            });
        }

        @JavascriptInterface
        public String getAcousticStatus() {
            JSONObject st = new JSONObject();
            try {
                boolean perm = checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED;
                st.put("permissionGranted", perm);
                st.put("running", acousticClassifier != null && acousticClassifier.isRunning());
                st.put("paused", acousticClassifier != null && acousticClassifier.isPaused());
                st.put("batteryConscious", acousticClassifier == null || acousticClassifier.isBatteryConscious());
            } catch (Exception ignored) {
            }
            return st.toString();
        }

        // Phase 5: Two-Wheeler Passive Road-Condition Intelligence (SensorManager)
        @JavascriptInterface
        public boolean isRoadSensorSupported() {
            return roadSensorManager != null && roadSensorManager.isHardwareSupported();
        }

        @JavascriptInterface
        public boolean isRoadSensorRunning() {
            return roadSensorManager != null && roadSensorManager.isRunning();
        }

        @JavascriptInterface
        public boolean startRoadConditionSensing() {
            return roadSensorManager != null && roadSensorManager.startRideMonitoring();
        }

        @JavascriptInterface
        public void stopRoadConditionSensing() {
            if (roadSensorManager != null) roadSensorManager.stopRideMonitoring();
        }

        // Google Maps Share + Companion Overlay & Notification Listener bridges
        @JavascriptInterface
        public boolean hasOverlayPermission() {
            return android.provider.Settings.canDrawOverlays(WayoraActivity.this);
        }

        @JavascriptInterface
        public boolean hasNotificationAccess() {
            String flat = android.provider.Settings.Secure.getString(
                    getContentResolver(), "enabled_notification_listeners");
            return flat != null && flat.contains(getPackageName());
        }

        @JavascriptInterface
        public void requestNotificationAccess() {
            runOnUiThread(() -> {
                try {
                    startActivity(new Intent(android.provider.Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS));
                } catch (Exception ignored) {
                }
            });
        }

        @JavascriptInterface
        public void setMapsCompanionEnabled(boolean enabled) {
            getSharedPreferences("wayora_prefs", MODE_PRIVATE)
                    .edit()
                    .putBoolean("maps_companion_enabled", enabled)
                    .apply();
            if (!enabled) {
                Intent hide = new Intent(WayoraActivity.this, WayoraCompanionOverlayService.class);
                hide.setAction(WayoraCompanionOverlayService.ACTION_HIDE);
                startService(hide);
            }
        }

        // Settings Permissions & Privacy Panel Bridges
        @JavascriptInterface
        public String getAllPermissionStatuses() {
            JSONObject st = new JSONObject();
            try {
                boolean loc = hasLocationPermission();
                boolean cam = checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED;
                boolean mic = checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED;
                boolean notif = Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU
                        || checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED;
                boolean motion = roadSensorManager != null && roadSensorManager.isHardwareSupported();
                boolean batteryOk = isBatteryOptimizationIgnored();
                st.put("location", loc ? "granted" : "prompt");
                st.put("camera", cam ? "granted" : "prompt");
                st.put("microphone", mic ? "granted" : "prompt");
                st.put("notifications", notif ? "granted" : "prompt");
                st.put("motionSensors", motion ? "granted" : "denied");
                st.put("backgroundBattery", batteryOk ? "granted" : "prompt");
                st.put("overlay", canDrawOverlaysSync() ? "granted" : "prompt");
                st.put("wakeStatus", WayoraWakeWordService.currentState);
            } catch (Exception ignored) {
            }
            return st.toString();
        }

        @JavascriptInterface
        public void requestCameraPermission() {
            runOnUiThread(() -> requestPermissions(new String[]{Manifest.permission.CAMERA}, CAMERA_PERMISSION_REQUEST));
        }

        @JavascriptInterface
        public void requestLocationPermission() {
            runOnUiThread(() -> requestPermissions(
                    new String[]{Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION},
                    SETTINGS_PERMISSION_REQUEST
            ));
        }

        @JavascriptInterface
        public void requestNotificationPermission() {
            runOnUiThread(() -> {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                    requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, SETTINGS_PERMISSION_REQUEST);
                } else if (webView != null) {
                    webView.evaluateJavascript("window.WAYORA_NATIVE_PERM_REFRESH&&window.WAYORA_NATIVE_PERM_REFRESH();", null);
                }
            });
        }

        @JavascriptInterface
        public void requestAllSafetyPermissions() {
            runOnUiThread(() -> {
                List<String> perms = new ArrayList<>();
                perms.add(Manifest.permission.ACCESS_FINE_LOCATION);
                perms.add(Manifest.permission.ACCESS_COARSE_LOCATION);
                perms.add(Manifest.permission.CAMERA);
                perms.add(Manifest.permission.RECORD_AUDIO);
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                    perms.add(Manifest.permission.POST_NOTIFICATIONS);
                }
                requestPermissions(perms.toArray(new String[0]), SETTINGS_PERMISSION_REQUEST);
            });
        }

        @JavascriptInterface
        public void openAppSettings() {
            runOnUiThread(() -> {
                Intent intent = new Intent(android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
                intent.setData(Uri.fromParts("package", getPackageName(), null));
                startActivity(intent);
            });
        }

        @JavascriptInterface
        public String getActiveNavigationSnapshot() {
            JSONObject out = new JSONObject();
            try {
                boolean active = NavigationTrackingService.hasActiveNavigation(WayoraActivity.this);
                String routeJson = active ? NavigationTrackingService.readActiveRouteJson(WayoraActivity.this) : "";
                String progressJson = active ? NavigationTrackingService.readLatestProgress(WayoraActivity.this) : "";
                out.put("active", active);
                out.put("routeJson", routeJson != null ? routeJson : "");
                out.put("progressJson", progressJson != null ? progressJson : "");
            } catch (Exception ignored) {
            }
            return out.toString();
        }

        @JavascriptInterface
        public void setDistressForegroundMode(boolean enabled) {
            runOnUiThread(() -> {
                Intent intent = new Intent(WayoraActivity.this, NavigationTrackingService.class);
                intent.setAction(enabled
                        ? NavigationTrackingService.ACTION_START_DISTRESS
                        : NavigationTrackingService.ACTION_STOP_DISTRESS);
                try {
                    if (enabled && Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                        startForegroundService(intent);
                    } else {
                        startService(intent);
                    }
                } catch (Exception ignored) {
                }
            });
        }

        @JavascriptInterface
        public void bringAppToForeground(String targetPath) {
            runOnUiThread(() -> {
                String cleanPath = (targetPath != null && targetPath.startsWith("/")) ? targetPath : "/explore";
                Intent launch = new Intent(WayoraActivity.this, WayoraActivity.class)
                        .setAction(ACTION_OPEN_LIVE_NAVIGATION)
                        .putExtra("open_explore", "/explore".equals(cleanPath))
                        .putExtra("target_path", cleanPath)
                        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK
                                | Intent.FLAG_ACTIVITY_SINGLE_TOP
                                | Intent.FLAG_ACTIVITY_CLEAR_TOP
                                | Intent.FLAG_ACTIVITY_REORDER_TO_FRONT);
                try {
                    startActivity(launch);
                } catch (Throwable ignored) {}
                if (webView != null && !"/explore".equals(cleanPath)) {
                    webView.loadUrl("https://" + APP_HOST + cleanPath);
                } else {
                    pendingOpenExploreResume = true;
                    deliverPendingExploreResume();
                }
            });
        }

        @JavascriptInterface
        public void startNativeDistressStream(String sessionId, String supabaseUrl, String supabaseAnonKey) {
            startNativeDistressStream(sessionId, supabaseUrl, supabaseAnonKey, true, true, true, "battery");
        }

        @JavascriptInterface
        public void startNativeDistressStream(
                String sessionId,
                String supabaseUrl,
                String supabaseAnonKey,
                boolean shareCamera,
                boolean shareMic,
                boolean shareGps,
                String videoQuality
        ) {
            runOnUiThread(() -> {
                if (shareMic) pauseConflictingMicClientsForWeb();
                List<String> needed = new ArrayList<>();
                if (shareCamera && checkSelfPermission(Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) {
                    needed.add(Manifest.permission.CAMERA);
                }
                if (shareMic && checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
                    needed.add(Manifest.permission.RECORD_AUDIO);
                }
                if (shareGps && checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) != PackageManager.PERMISSION_GRANTED
                        && checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) != PackageManager.PERMISSION_GRANTED) {
                    needed.add(Manifest.permission.ACCESS_FINE_LOCATION);
                }
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
                        && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
                    needed.add(Manifest.permission.POST_NOTIFICATIONS);
                }
                if (!needed.isEmpty()) {
                    requestPermissions(needed.toArray(new String[0]), SETTINGS_PERMISSION_REQUEST);
                    Toast.makeText(WayoraActivity.this, "Allow permissions, then retry SOS stream.", Toast.LENGTH_LONG).show();
                    return;
                }
                Intent svc = new Intent(WayoraActivity.this, DistressStreamService.class)
                        .setAction(DistressStreamService.ACTION_START)
                        .putExtra(DistressStreamService.EXTRA_SESSION_ID, sessionId)
                        .putExtra(DistressStreamService.EXTRA_SUPABASE_URL, supabaseUrl)
                        .putExtra(DistressStreamService.EXTRA_SUPABASE_KEY, supabaseAnonKey)
                        .putExtra(DistressStreamService.EXTRA_SHARE_CAMERA, shareCamera)
                        .putExtra(DistressStreamService.EXTRA_SHARE_MIC, shareMic)
                        .putExtra(DistressStreamService.EXTRA_SHARE_GPS, shareGps)
                        .putExtra(DistressStreamService.EXTRA_VIDEO_QUALITY, videoQuality != null ? videoQuality : "battery");
                try {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) startForegroundService(svc);
                    else startService(svc);
                } catch (Throwable failure) {
                    Log.e(TAG, "Could not start DistressStreamService", failure);
                }
            });
        }

        @JavascriptInterface
        public void updateNativeDistressChannels(boolean shareCamera, boolean shareMic, boolean shareGps, String videoQuality) {
            runOnUiThread(() -> {
                if (!DistressStreamService.isStreaming()) return;
                if (shareMic) pauseConflictingMicClientsForWeb();
                else restoreMicClientsAfterWeb();
                Intent svc = new Intent(WayoraActivity.this, DistressStreamService.class)
                        .setAction(DistressStreamService.ACTION_UPDATE_CHANNELS)
                        .putExtra(DistressStreamService.EXTRA_SHARE_CAMERA, shareCamera)
                        .putExtra(DistressStreamService.EXTRA_SHARE_MIC, shareMic)
                        .putExtra(DistressStreamService.EXTRA_SHARE_GPS, shareGps)
                        .putExtra(DistressStreamService.EXTRA_VIDEO_QUALITY, videoQuality != null ? videoQuality : "battery");
                try {
                    startService(svc);
                } catch (Throwable ignored) {}
            });
        }

        @JavascriptInterface
        public void stopNativeDistressStream() {
            runOnUiThread(() -> {
                Intent svc = new Intent(WayoraActivity.this, DistressStreamService.class)
                        .setAction(DistressStreamService.ACTION_STOP);
                try {
                    startService(svc);
                } catch (Throwable ignored) {
                    stopService(new Intent(WayoraActivity.this, DistressStreamService.class));
                }
                restoreMicClientsAfterWeb();
            });
        }

        @JavascriptInterface
        public boolean isNativeDistressStreamActive() {
            return DistressStreamService.isStreaming();
        }

        @JavascriptInterface
        public boolean isIgnoringBatteryOptimizations() {
            return isBatteryOptimizationIgnored();
        }

        @JavascriptInterface
        public String getBatteryStatus() {
            JSONObject obj = new JSONObject();
            try {
                int level = -1;
                boolean charging = false;
                Intent batteryStatus = registerReceiver(null, new IntentFilter(Intent.ACTION_BATTERY_CHANGED));
                if (batteryStatus != null) {
                    int rawLevel = batteryStatus.getIntExtra(BatteryManager.EXTRA_LEVEL, -1);
                    int scale = batteryStatus.getIntExtra(BatteryManager.EXTRA_SCALE, -1);
                    if (rawLevel >= 0 && scale > 0) {
                        level = Math.round((rawLevel * 100f) / scale);
                    }
                    int status = batteryStatus.getIntExtra(BatteryManager.EXTRA_STATUS, -1);
                    charging = status == BatteryManager.BATTERY_STATUS_CHARGING
                            || status == BatteryManager.BATTERY_STATUS_FULL;
                }
                if (level < 0) {
                    BatteryManager bm = (BatteryManager) getSystemService(BATTERY_SERVICE);
                    if (bm != null) {
                        int cap = bm.getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY);
                        if (cap >= 0 && cap <= 100) level = cap;
                    }
                }
                PowerManager pm = (PowerManager) getSystemService(POWER_SERVICE);
                boolean powerSave = pm != null && pm.isPowerSaveMode();
                if (level >= 0) obj.put("level", level);
                else obj.put("level", JSONObject.NULL);
                obj.put("charging", charging);
                obj.put("powerSaveMode", powerSave);
            } catch (Exception ignored) {
            }
            return obj.toString();
        }

        @JavascriptInterface
        public void requestIgnoreBatteryOptimizations() {
            runOnUiThread(() -> {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && !isBatteryOptimizationIgnored()) {
                    try {
                        Intent intent = new Intent(
                                android.provider.Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS,
                                Uri.parse("package:" + getPackageName())
                        );
                        startActivity(intent);
                        return;
                    } catch (Exception ignored) {
                    }
                }
                openAppSettings();
            });
        }

        // Hey Wayora Wake-Word Background Service Bridges
        @JavascriptInterface
        public boolean isBackgroundExecutionAllowed() {
            return WayoraActivity.isBackgroundExecutionAllowed(WayoraActivity.this);
        }

        @JavascriptInterface
        public void setAllowBackgroundExecution(boolean allowed) {
            runOnUiThread(() -> {
                WayoraActivity.setAllowBackgroundExecutionPref(WayoraActivity.this, allowed);
                // Preference controls whether services survive after closing the app (onTaskRemoved);
                // active open/minimized features continue running until closed.
                updatePictureInPictureParams();
            });
        }

        @JavascriptInterface
        public void setWakeGeminiKey(String apiKey) {
            WayoraWakeWordService.setGeminiKeyPref(WayoraActivity.this, apiKey);
        }

        @JavascriptInterface
        public void startWakeWordService() {
            runOnUiThread(() -> {
                List<String> needed = new ArrayList<>();
                if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
                    needed.add(Manifest.permission.RECORD_AUDIO);
                }
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
                        && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
                    needed.add(Manifest.permission.POST_NOTIFICATIONS);
                }
                if (!needed.isEmpty()) {
                    requestPermissions(needed.toArray(new String[0]), WAKE_WORD_PERMISSION_REQUEST);
                    return;
                }
                dispatchWakeServiceAction(WayoraWakeWordService.ACTION_START);
            });
        }

        @JavascriptInterface
        public void stopWakeWordService() {
            runOnUiThread(() -> {
                WayoraWakeWordService.setWakeEnabledPref(WayoraActivity.this, false);
                Intent intent = new Intent(WayoraActivity.this, WayoraWakeWordService.class)
                        .setAction(WayoraWakeWordService.ACTION_STOP)
                        .putExtra("user_disable", true);
                try {
                    startService(intent);
                } catch (RuntimeException ignored) {
                    stopService(new Intent(WayoraActivity.this, WayoraWakeWordService.class));
                }
            });
        }

        @JavascriptInterface
        public void pauseWakeWordService() {
            runOnUiThread(() -> dispatchWakeServiceAction(WayoraWakeWordService.ACTION_PAUSE));
        }

        @JavascriptInterface
        public void resumeWakeWordService() {
            runOnUiThread(() -> dispatchWakeServiceAction(WayoraWakeWordService.ACTION_RESUME));
        }

        @JavascriptInterface
        public boolean isWakeWordRunning() {
            return !"stopped".equals(WayoraWakeWordService.currentState);
        }

        @JavascriptInterface
        public void prepareWebMediaCapture(boolean active) {
            runOnUiThread(() -> {
                if (active) {
                    pauseConflictingMicClientsForWeb();
                } else {
                    restoreMicClientsAfterWeb();
                }
            });
        }

        @JavascriptInterface
        public boolean canDrawOverlays() {
            return canDrawOverlaysSync();
        }

        @JavascriptInterface
        public void requestOverlayPermission() {
            runOnUiThread(() -> {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && !canDrawOverlaysSync()) {
                    try {
                        Intent intent = new Intent(
                                android.provider.Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                                Uri.parse("package:" + getPackageName())
                        );
                        startActivity(intent);
                        return;
                    } catch (Exception ignored) {
                    }
                }
                openAppSettings();
            });
        }
    }

    private boolean canDrawOverlaysSync() {
        return Build.VERSION.SDK_INT < Build.VERSION_CODES.M || android.provider.Settings.canDrawOverlays(this);
    }

    private void dispatchWakeServiceAction(String action) {
        Intent intent = new Intent(this, WayoraWakeWordService.class).setAction(action);
        try {
            if (WayoraWakeWordService.ACTION_START.equals(action) && Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                startForegroundService(intent);
            } else {
                startService(intent);
            }
        } catch (Exception ignored) {
        }
    }

    private boolean isBatteryOptimizationIgnored() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return true;
        android.os.PowerManager pm = (android.os.PowerManager) getSystemService(POWER_SERVICE);
        return pm != null && pm.isIgnoringBatteryOptimizations(getPackageName());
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
            updatePictureInPictureParams();
        } catch (RuntimeException failure) {
            navigationTrackingStarted = false;
            updatePictureInPictureParams();
            Log.e(TAG, "Could not start background navigation tracking.", failure);
            Toast.makeText(this, "Background directions could not start. Keep WAYORA open and retry.", Toast.LENGTH_LONG).show();
        }
    }

    private void stopNavigationTrackingFromApp() {
        pendingNavigationPayload = null;
        navigationTrackingStarted = false;
        updatePictureInPictureParams();
        NavigationTrackingService.clearStalePersistedNavigation(this);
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

    private void deliverPendingExploreResume() {
        if (!pageReady || webView == null || !pendingOpenExploreResume) return;
        webView.evaluateJavascript(
                "(function(){if(location.pathname==='/explore'){window.dispatchEvent(new CustomEvent('wayora:resume-active-nav'));return true;}return false;})()",
                res -> {
                    if ("true".equals(res)) {
                        pendingOpenExploreResume = false;
                        exploreResumeAttempts = 0;
                    } else if (++exploreResumeAttempts < 25) {
                        mainHandler.postDelayed(this::deliverPendingExploreResume, 250L);
                    } else {
                        pendingOpenExploreResume = false;
                        exploreResumeAttempts = 0;
                    }
                }
        );
    }

    private void handleIntent(Intent intent) {
        if (intent == null) return;
        if (ACTION_STOP_NAVIGATION_FROM_NOTIFICATION.equals(intent.getAction())) {
            stopNavigationTrackingFromNotification();
            return;
        }
        if (ACTION_OPEN_LIVE_NAVIGATION.equals(intent.getAction()) || intent.getBooleanExtra("open_explore", false)) {
            pendingOpenExploreResume = true;
            String exploreUrl = APP_URL + "?resume_nav=1";
            if (webView != null) {
                String cur = webView.getUrl();
                if (cur == null || !cur.contains("/explore")) {
                    webView.loadUrl(exploreUrl);
                } else {
                    deliverPendingExploreResume();
                }
            } else {
                pendingTrackUrl = exploreUrl;
            }
            return;
        }
        if (WayoraWakeWordService.ACTION_WAKE_TRIGGERED.equals(intent.getAction())
                || intent.getBooleanExtra("wayora_wake_triggered", false)) {
            pendingWakeTranscript = intent.getStringExtra(WayoraWakeWordService.EXTRA_TRANSCRIPT);
            pendingWakeCommand = intent.getStringExtra(WayoraWakeWordService.EXTRA_COMMAND);
            deliverPendingWakeTrigger();
            return;
        }
        if (Intent.ACTION_SEND.equals(intent.getAction())) {
            String sharedText = intent.getStringExtra(Intent.EXTRA_TEXT);
            String sharedSubject = intent.getStringExtra(Intent.EXTRA_SUBJECT);
            if (sharedText != null && !sharedText.trim().isEmpty()) {
                handleSharedGoogleMapsText(sharedText.trim(), sharedSubject);
                return;
            }
        }
        if (intent.getData() == null) return;
        Uri incoming = intent.getData();
        if ("geo".equalsIgnoreCase(incoming.getScheme())) {
            handleSharedGoogleMapsText(incoming.toString(), null);
            return;
        }
        if ("https".equalsIgnoreCase(incoming.getScheme())
                && APP_HOST.equalsIgnoreCase(incoming.getHost())
                && "/track".equals(incoming.getPath())) {
            String trackUrl = "https://" + APP_HOST + "/track"
                    + (incoming.getEncodedQuery() == null ? "" : "?" + incoming.getEncodedQuery());
            if (webView != null) webView.loadUrl(trackUrl);
            else pendingTrackUrl = trackUrl;
            return;
        }
        Uri callback = normalizeOAuthCallback(intent.getData());
        if (callback != null) {
            pendingOAuthCallback = callback;
            callbackAttempts = 0;
            deliverPendingOAuthCallback();
        }
    }

    private Uri normalizeOAuthCallback(Uri uri) {
        if (uri == null || !"wayora".equalsIgnoreCase(uri.getScheme())) return null;
        String host = uri.getHost() == null ? "" : uri.getHost().toLowerCase(Locale.ROOT);
        String path = uri.getPath() == null ? "" : uri.getPath().toLowerCase(Locale.ROOT);
        while (path.length() > 1 && path.endsWith("/")) {
            path = path.substring(0, path.length() - 1);
        }

        boolean standard = "auth".equals(host)
                && ("/callback".equals(path) || "/auth/callback".equals(path));
        boolean browserNormalized = host.isEmpty()
                && ("/auth/callback".equals(path) || "/callback".equals(path));
        boolean shortHost = "callback".equals(host) && (path.isEmpty() || "/".equals(path));
        boolean oauthResult = uri.getQueryParameter("code") != null
                || uri.getQueryParameter("error") != null
                || uri.getQueryParameter("error_description") != null;
        if (!standard && !browserNormalized && !shortHost && !oauthResult) {
            // Deliberately log only the URI shape. OAuth codes and tokens must never enter logs.
            Log.w(TAG, "Ignored non-callback WAYORA link: host=" + host + ", path=" + path);
            return null;
        }
        Log.i(TAG, "Accepted Google sign-in return link and normalized it for WAYORA.");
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

    private void startNativeGoogleSignInFlow() {
        if (nativeGoogleSignInInFlight) return;
        if (BuildConfig.GOOGLE_WEB_CLIENT_ID.isEmpty()) {
            deliverNativeGoogleError("Google sign-in is not configured for this build.");
            return;
        }

        final String rawNonce;
        final String hashedNonce;
        try {
            rawNonce = createGoogleNonce();
            hashedNonce = hashGoogleNonce(rawNonce);
        } catch (Exception failure) {
            deliverNativeGoogleError("Could not prepare secure Google sign-in.");
            return;
        }

        nativeGoogleSignInInFlight = true;
        try {
            GetSignInWithGoogleOption googleOption =
                    new GetSignInWithGoogleOption.Builder(BuildConfig.GOOGLE_WEB_CLIENT_ID)
                            .setNonce(hashedNonce)
                            .build();
            GetCredentialRequest request = new GetCredentialRequest.Builder()
                    .addCredentialOption(googleOption)
                    .build();
            CredentialManager manager = CredentialManager.create(this);
            nativeGoogleCancellation = new CancellationSignal();
            manager.getCredentialAsync(
                    this,
                    request,
                    nativeGoogleCancellation,
                    ContextCompat.getMainExecutor(this),
                    new CredentialManagerCallback<GetCredentialResponse, GetCredentialException>() {
                        @Override
                        public void onResult(GetCredentialResponse result) {
                            nativeGoogleSignInInFlight = false;
                            nativeGoogleCancellation = null;
                            Credential credential = result.getCredential();
                            if (!(credential instanceof CustomCredential)
                                    || !GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL
                                            .equals(((CustomCredential) credential).getType())) {
                                deliverNativeGoogleError("Google did not return a valid sign-in credential.");
                                return;
                            }
                            try {
                                GoogleIdTokenCredential googleCredential =
                                        GoogleIdTokenCredential.createFrom(
                                                ((CustomCredential) credential).getData());
                                deliverNativeGoogleToken(googleCredential.getIdToken(), rawNonce);
                            } catch (RuntimeException invalidCredential) {
                                deliverNativeGoogleError("Google returned an unreadable sign-in credential.");
                            }
                        }

                        @Override
                        public void onError(GetCredentialException error) {
                            nativeGoogleSignInInFlight = false;
                            nativeGoogleCancellation = null;
                            if (error instanceof GetCredentialCancellationException) {
                                deliverNativeGoogleError("Google sign-in was cancelled.");
                            } else {
                                deliverNativeGoogleError("Google sign-in could not be completed. Please try again.");
                            }
                        }
                    });
        } catch (RuntimeException failure) {
            nativeGoogleSignInInFlight = false;
            nativeGoogleCancellation = null;
            deliverNativeGoogleError("Google sign-in could not be started on this device.");
        }
    }

    private String createGoogleNonce() {
        byte[] bytes = new byte[32];
        new SecureRandom().nextBytes(bytes);
        return Base64.encodeToString(
                bytes, Base64.URL_SAFE | Base64.NO_WRAP | Base64.NO_PADDING);
    }

    private String hashGoogleNonce(String nonce) throws Exception {
        byte[] digest = MessageDigest.getInstance("SHA-256")
                .digest(nonce.getBytes(StandardCharsets.UTF_8));
        StringBuilder hex = new StringBuilder(digest.length * 2);
        for (byte value : digest) hex.append(String.format(Locale.ROOT, "%02x", value & 0xff));
        return hex.toString();
    }

    private void deliverNativeGoogleToken(String token, String nonce) {
        pendingNativeGoogleToken = token;
        pendingNativeGoogleNonce = nonce;
        pendingNativeGoogleError = null;
        nativeGoogleDeliveryAttempts = 0;
        deliverPendingNativeGoogleResult();
    }

    private void deliverNativeGoogleError(String error) {
        pendingNativeGoogleToken = null;
        pendingNativeGoogleNonce = null;
        pendingNativeGoogleError = error;
        nativeGoogleDeliveryAttempts = 0;
        deliverPendingNativeGoogleResult();
    }

    private void deliverPendingNativeGoogleResult() {
        if (!pageReady || webView == null) return;
        final String script;
        if (pendingNativeGoogleError != null) {
            script = "(function(){if(typeof window.WAYORA_NATIVE_GOOGLE_ERROR==='function'){window.WAYORA_NATIVE_GOOGLE_ERROR("
                    + JSONObject.quote(pendingNativeGoogleError)
                    + ");return true;}return false;})()";
        } else if (pendingNativeGoogleToken != null && pendingNativeGoogleNonce != null) {
            script = "(function(){if(typeof window.WAYORA_COMPLETE_NATIVE_GOOGLE==='function'){window.WAYORA_COMPLETE_NATIVE_GOOGLE("
                    + JSONObject.quote(pendingNativeGoogleToken) + ","
                    + JSONObject.quote(pendingNativeGoogleNonce)
                    + ");return true;}return false;})()";
        } else {
            return;
        }

        webView.evaluateJavascript(script, result -> {
            if ("true".equals(result)) {
                clearPendingNativeGoogleResult();
            } else if (++nativeGoogleDeliveryAttempts < 40) {
                mainHandler.postDelayed(this::deliverPendingNativeGoogleResult, 250);
            } else {
                clearPendingNativeGoogleResult();
                Toast.makeText(this, "WAYORA could not finish Google sign-in.", Toast.LENGTH_LONG).show();
            }
        });
    }

    private void clearPendingNativeGoogleResult() {
        pendingNativeGoogleToken = null;
        pendingNativeGoogleNonce = null;
        pendingNativeGoogleError = null;
        nativeGoogleDeliveryAttempts = 0;
    }

    private void stopNavigationTrackingFromNotification() {
        pendingNavigationPayload = null;
        navigationTrackingStarted = false;
        updatePictureInPictureParams();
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
        handleBackGesture();
    }

    private void handleBackGesture() {
        if (webView == null || !pageReady) {
            finishOrMinimizeOnBack();
            return;
        }
        webView.evaluateJavascript(
                "(function(){try{if(typeof window.WAYORA_HANDLE_ANDROID_BACK==='function'){return Boolean(window.WAYORA_HANDLE_ANDROID_BACK());}}catch(e){}return false;})()",
                res -> runOnUiThread(() -> {
                    if ("true".equals(res)) return;
                    if (webView != null && webView.canGoBack()) {
                        webView.goBack();
                    } else {
                        finishOrMinimizeOnBack();
                    }
                })
        );
    }

    private void finishOrMinimizeOnBack() {
        long now = SystemClock.elapsedRealtime();
        if (navigationTrackingStarted || WayoraWakeWordService.isWakeEnabledPref(this)) {
            // Keep active tracking / Hey Wayora alive while minimized; background-after-close
            // preference is enforced when the user closes/swipes away the app (onTaskRemoved).
            moveTaskToBack(true);
            return;
        }
        if (now - lastBackToastAt < 2000L) {
            moveTaskToBack(true);
        } else {
            lastBackToastAt = now;
            Toast.makeText(this, "Press back again to minimize WAYORA.", Toast.LENGTH_SHORT).show();
        }
    }

    public static boolean isBackgroundExecutionAllowed(android.content.Context context) {
        return context.getSharedPreferences(APP_PREFS, MODE_PRIVATE).getBoolean(PREF_ALLOW_BG, true);
    }

    public static void setAllowBackgroundExecutionPref(android.content.Context context, boolean allowed) {
        context.getSharedPreferences(APP_PREFS, MODE_PRIVATE).edit().putBoolean(PREF_ALLOW_BG, allowed).apply();
    }

    @Override
    protected void onDestroy() {
        mainHandler.removeCallbacksAndMessages(null);
        wavyTextToSpeechReady = false;
        if (wavyTextToSpeech != null) {
            try { wavyTextToSpeech.stop(); } catch (RuntimeException ignored) {}
            try { wavyTextToSpeech.shutdown(); } catch (RuntimeException ignored) {}
            wavyTextToSpeech = null;
        }
        if (!isChangingConfigurations() && isFinishing() && !isBackgroundExecutionAllowed(this)) {
            dispatchWakeServiceAction(WayoraWakeWordService.ACTION_STOP);
            stopNavigationTrackingFromApp();
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU && backInvokedCallback != null) {
            try { getOnBackInvokedDispatcher().unregisterOnBackInvokedCallback(backInvokedCallback); } catch (Exception ignored) {}
            backInvokedCallback = null;
        }
        if (wakeReceiverRegistered) {
            try { unregisterReceiver(wakeWordReceiver); } catch (Exception ignored) {}
            wakeReceiverRegistered = false;
        }
        if (vaultManager != null) vaultManager.unregisterConnectivityMonitor();
        if (acousticClassifier != null) acousticClassifier.stop();
        if (roadSensorManager != null) roadSensorManager.stopRideMonitoring();
        if (nativeGoogleCancellation != null) nativeGoogleCancellation.cancel();
        clearPendingNativeGoogleResult();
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
        if (nativeMap != null) {
            nativeMap.onDestroy();
            nativeMap = null;
        }
        super.onDestroy();
    }
}
