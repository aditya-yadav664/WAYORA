package com.wayora.app;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.widget.RemoteViews;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ServiceInfo;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.os.Build;
import android.os.Bundle;
import android.os.IBinder;
import android.os.PowerManager;
import android.util.Log;

import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.graphics.drawable.IconCompat;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.time.ZoneId;
import java.time.ZonedDateTime;
import java.time.format.DateTimeFormatter;

/** Owns route location updates and the live directions notification while WAYORA is minimized. */
public final class NavigationTrackingService extends Service implements LocationListener {
    public static final String ACTION_START = "com.wayora.app.navigation.START";
    public static final String ACTION_UPDATE = "com.wayora.app.navigation.UPDATE";
    public static final String ACTION_STOP = "com.wayora.app.navigation.STOP";
    public static final String ACTION_START_DISTRESS = "com.wayora.app.navigation.START_DISTRESS";
    public static final String ACTION_STOP_DISTRESS = "com.wayora.app.navigation.STOP_DISTRESS";
    public static final String ACTION_PROGRESS = "com.wayora.app.navigation.PROGRESS";
    public static final String EXTRA_ROUTE = "route";
    public static final String EXTRA_PROGRESS = "progress";

    private static final String TAG = "WayoraNavigation";
    private static final String CHANNEL_ID = "wayora_live_navigation_v2";
    private static final int NOTIFICATION_ID = 7401;
    private static final String PREFS = "wayora_navigation_service";
    private static final String PREF_ROUTE = "active_route_json";
    private static final String PREF_PROGRESS = "latest_progress_json";
    private static final long UPDATE_INTERVAL_MS = 4500L;
    private static final float UPDATE_DISTANCE_METRES = 10f;
    private static volatile boolean serviceRunning = false;

    private LocationManager locationManager;
    private PowerManager.WakeLock wakeLock;
    private boolean distressMode;
    private long lastAppProgressAt;
    private String lastRoutePayloadHash = "";
    private SafeTrackVaultManager vaultManager;
    private final RealtimeBroadcastClient trackClient = new RealtimeBroadcastClient();
    private String activeJourneyId = "";
    private String travelerName = "Wayora Commuter";
    private String destinationLabel = "Planned destination";
    private boolean guardianShareGps = true;
    private long lastVaultQueuedAt;
    private long lastTrackSentAt;
    private final List<RoutePoint> route = new ArrayList<>();
    private final List<RouteStep> steps = new ArrayList<>();
    private String routeTitle = "Live route";
    private double routeKm;
    private double routeSeconds;
    private double travelledMetres;
    private long lastNotificationAt;
    private boolean arrived;
    private boolean offRoute;
    private String instruction = "Waiting for GPS location…";
    private int distanceToTurnMetres = -1;
    private double remainingSeconds;

    @Override
    public void onCreate() {
        super.onCreate();
        createNotificationChannel();
        locationManager = (LocationManager) getSystemService(LOCATION_SERVICE);
        vaultManager = new SafeTrackVaultManager(this);
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent == null && !WayoraActivity.isBackgroundExecutionAllowed(this)) {
            stopTracking();
            return START_NOT_STICKY;
        }
        String action = intent == null ? ACTION_START : intent.getAction();
        if (ACTION_STOP.equals(action)) {
            distressMode = false;
            stopTracking();
            return START_NOT_STICKY;
        }
        if (ACTION_START_DISTRESS.equals(action)) {
            distressMode = true;
            acquireWakeLock();
            startForegroundSafe();
            if (hasActiveNavigation(this)) publishNotification(true);
            return START_STICKY;
        }
        if (ACTION_STOP_DISTRESS.equals(action)) {
            distressMode = false;
            if (!hasActiveNavigation(this)) {
                releaseWakeLock();
                stopForeground(STOP_FOREGROUND_REMOVE);
                stopSelf();
                return START_NOT_STICKY;
            }
            startForegroundSafe();
            publishNotification(true);
            return START_STICKY;
        }

        if (intent != null && ACTION_UPDATE.equals(action)) {
            boolean stateChanged = applyProgress(intent.getStringExtra(EXTRA_PROGRESS));
            if (serviceRunning) {
                publishNotification(stateChanged);
            }
            return START_STICKY;
        }

        String json = intent == null ? null : intent.getStringExtra(EXTRA_ROUTE);
        if (json == null || json.isEmpty()) {
            json = getSharedPreferences(PREFS, MODE_PRIVATE).getString(PREF_ROUTE, null);
        }
        if (json == null || !applyRoute(json)) {
            // Ensure foreground contract if OS started this service via startForegroundService.
            try { startForegroundSafe(); } catch (Throwable ignored) {}
            stopTracking();
            return START_NOT_STICKY;
        }

        serviceRunning = true;
        getSharedPreferences(PREFS, MODE_PRIVATE).edit().putString(PREF_ROUTE, json).apply();
        if (vaultManager != null) vaultManager.savePlannedRoute(json);
        acquireWakeLock();
        startForegroundSafe();
        publishNotification(true);
        startLocationUpdates();
        return START_STICKY;
    }

    private void acquireWakeLock() {
        try {
            if (wakeLock == null) {
                PowerManager pm = (PowerManager) getSystemService(POWER_SERVICE);
                if (pm != null) {
                    wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "WAYORA:SafeTrackNav");
                    wakeLock.setReferenceCounted(false);
                }
            }
            if (wakeLock != null && !wakeLock.isHeld()) {
                wakeLock.acquire(4 * 60 * 60 * 1000L);
            }
        } catch (Exception ignored) {
        }
    }

    private void releaseWakeLock() {
        try {
            if (wakeLock != null && wakeLock.isHeld()) wakeLock.release();
        } catch (Exception ignored) {
        }
    }

    private void startForegroundSafe() {
        Notification notification = buildNotification();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            int types = 0;
            if (hasLocationPermission()) {
                types |= ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION;
            }
            if (distressMode) {
                if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
                    types |= ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE;
                }
                if (checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) {
                    types |= ServiceInfo.FOREGROUND_SERVICE_TYPE_CAMERA;
                }
            }
            if (types == 0) {
                types = ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC;
            }
            try {
                startForeground(NOTIFICATION_ID, notification, types);
            } catch (SecurityException fallbackNeeded) {
                try {
                    startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC);
                } catch (Throwable ignored) {
                    startForeground(NOTIFICATION_ID, notification);
                }
            }
        } else {
            startForeground(NOTIFICATION_ID, notification);
        }
    }

    public static void clearStalePersistedNavigation(Context context) {
        if (serviceRunning) return;
        context.getSharedPreferences(PREFS, MODE_PRIVATE).edit()
                .remove(PREF_ROUTE)
                .remove(PREF_PROGRESS)
                .apply();
    }

    public static String readActiveRouteJson(Context context) {
        return context.getSharedPreferences(PREFS, MODE_PRIVATE).getString(PREF_ROUTE, null);
    }

    private boolean applyRoute(String json) {
        try {
            JSONObject data = new JSONObject(json);
            JSONArray coordinates = data.optJSONArray("coordinates");
            JSONArray routeSteps = data.optJSONArray("steps");
            if (coordinates == null || coordinates.length() < 2) return false;

            route.clear();
            steps.clear();
            for (int i = 0; i < coordinates.length(); i++) {
                JSONArray coordinate = coordinates.optJSONArray(i);
                if (coordinate == null || coordinate.length() < 2) continue;
                double lon = coordinate.optDouble(0, Double.NaN);
                double lat = coordinate.optDouble(1, Double.NaN);
                if (Double.isFinite(lon) && Double.isFinite(lat)) route.add(new RoutePoint(lon, lat));
            }
            if (route.size() < 2) return false;

            routeTitle = data.optString("title", "Live route");
            activeJourneyId = data.optString("journeyId", "");
            travelerName = data.optString("travelerName", "Wayora Commuter");
            destinationLabel = data.optString("destinationLabel", routeTitle);
            guardianShareGps = data.optBoolean("guardianShareGps", true);
            String sbUrl = data.optString("supabaseUrl", "");
            String sbKey = data.optString("supabaseKey", "");
            if (guardianShareGps && !activeJourneyId.isEmpty() && !sbUrl.isEmpty() && !sbKey.isEmpty()) {
                trackClient.connect(sbUrl, sbKey, "wayora-track-" + activeJourneyId);
            } else {
                trackClient.disconnect();
            }
            routeKm = Math.max(0, data.optDouble("totalKm", 0));
            routeSeconds = Math.max(0, data.optDouble("totalSeconds", 0));
            if (routeKm <= 0) {
                for (int i = 1; i < route.size(); i++) routeKm += distanceMetres(route.get(i - 1), route.get(i)) / 1000d;
            }
            if (routeSteps != null) {
                for (int i = 0; i < routeSteps.length(); i++) {
                    JSONObject step = routeSteps.optJSONObject(i);
                    if (step == null) continue;
                    steps.add(new RouteStep(
                            Math.max(0, step.optDouble("startKm", 0)),
                            Math.max(0, step.optDouble("endKm", 0)),
                            step.optString("maneuver", "straight"),
                            step.optString("instruction", "Continue along the route")
                    ));
                }
            }
            if (steps.isEmpty()) steps.add(new RouteStep(0, routeKm, "straight", "Follow the highlighted route"));
            String hash = routeTitle + "|" + route.size() + "|" + Math.round(routeKm * 100d);
            boolean sameRunningRoute = serviceRunning && hash.equals(lastRoutePayloadHash) && lastAppProgressAt > 0;
            lastRoutePayloadHash = hash;
            if (!sameRunningRoute) {
                travelledMetres = 0;
                remainingSeconds = routeSeconds;
                arrived = false;
                offRoute = false;
                instruction = steps.get(0).instruction;
                distanceToTurnMetres = -1;
            }
            return true;
        } catch (JSONException | RuntimeException invalidRoute) {
            Log.e(TAG, "Could not load route data for background guidance.", invalidRoute);
            return false;
        }
    }

    private boolean applyProgress(String json) {
        if (json == null || json.isEmpty()) return false;
        try {
            String prevInst = instruction;
            int prevDist = distanceToTurnMetres;
            boolean prevArrived = arrived;
            boolean prevOffRoute = offRoute;
            JSONObject progress = new JSONObject(json);
            if (progress.has("remainingKm")) {
                travelledMetres = Math.max(travelledMetres,
                        Math.max(0, routeKm - progress.optDouble("remainingKm", routeKm)) * 1000d);
            }
            remainingSeconds = Math.max(0, progress.optDouble("remainingSeconds", remainingSeconds));
            instruction = progress.optString("instruction", instruction);
            distanceToTurnMetres = progress.optInt("distanceToTurnMetres", distanceToTurnMetres);
            arrived = progress.optBoolean("arrived", arrived);
            offRoute = progress.optBoolean("offRoute", offRoute);
            lastAppProgressAt = System.currentTimeMillis();
            return !instruction.equals(prevInst)
                    || distanceToTurnMetres != prevDist
                    || arrived != prevArrived
                    || offRoute != prevOffRoute;
        } catch (JSONException invalidProgress) {
            Log.w(TAG, "Ignoring an invalid live navigation update.", invalidProgress);
            return false;
        }
    }

    private void startLocationUpdates() {
        if (!hasLocationPermission()) {
            instruction = "Allow location access to continue directions";
            publishNotification(true);
            stopTracking();
            return;
        }
        try {
            if (checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
                    && locationManager.isProviderEnabled(LocationManager.GPS_PROVIDER)) {
                locationManager.requestLocationUpdates(
                        LocationManager.GPS_PROVIDER, UPDATE_INTERVAL_MS, UPDATE_DISTANCE_METRES, this);
            }
            if (locationManager.isProviderEnabled(LocationManager.NETWORK_PROVIDER)) {
                locationManager.requestLocationUpdates(
                        LocationManager.NETWORK_PROVIDER, UPDATE_INTERVAL_MS, UPDATE_DISTANCE_METRES, this);
            }
        } catch (SecurityException | IllegalArgumentException failure) {
            Log.e(TAG, "Could not start background location updates.", failure);
        }
    }

    private boolean hasLocationPermission() {
        return checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
                || checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED;
    }

    private Location newestLastKnownLocation() {
        Location newest = null;
        try {
            if (checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED) {
                newest = locationManager.getLastKnownLocation(LocationManager.GPS_PROVIDER);
            }
            Location network = locationManager.getLastKnownLocation(LocationManager.NETWORK_PROVIDER);
            if (network != null && (newest == null || network.getTime() > newest.getTime())) newest = network;
        } catch (SecurityException ignored) {
            // Permission can be revoked while the service is alive.
        }
        return newest;
    }

    @Override
    public void onLocationChanged(Location location) {
        if (location == null || route.size() < 2) return;
        long now = System.currentTimeMillis();
        // Only fall back to Java progress estimation when the active WebView is sleeping/closed (>6s stale)
        if (now - lastAppProgressAt > 6000L) {
            updateRouteProgress(location);
            publishNotification(false);
        }
        if (guardianShareGps && !activeJourneyId.isEmpty() && trackClient.isReady() && (now - lastTrackSentAt >= 3800L || offRoute)) {
            lastTrackSentAt = now;
            try {
                JSONObject locPayload = new JSONObject();
                locPayload.put("sid", activeJourneyId);
                locPayload.put("travelerName", travelerName);
                locPayload.put("destinationLabel", destinationLabel);
                locPayload.put("coords", new JSONArray().put(location.getLongitude()).put(location.getLatitude()));
                locPayload.put("offRouteMetres", Math.round(offRoute ? 100 : 0));
                locPayload.put("accuracyM", location.hasAccuracy() ? Math.round(location.getAccuracy()) : 25);
                locPayload.put("speedMs", location.hasSpeed() ? location.getSpeed() : JSONObject.NULL);
                locPayload.put("connectionState", "online");
                locPayload.put("updatedAt", now);
                trackClient.sendBroadcast("loc", locPayload);
            } catch (JSONException ignored) {}
        }
        if (vaultManager != null && now - lastVaultQueuedAt >= 12000L) {
            lastVaultQueuedAt = now;
            try {
                String jId = activeJourneyId.isEmpty() ? "bg-" + (now / 86_400_000L) : activeJourneyId;
                JSONObject ev = new JSONObject();
                ev.put("clientEventId", "bg-gps-" + jId + "-" + now);
                ev.put("journeyId", jId);
                ev.put("eventType", offRoute ? "route_deviation" : "gps_update");
                ev.put("latitude", location.getLatitude());
                ev.put("longitude", location.getLongitude());
                ev.put("accuracyM", location.hasAccuracy() ? Math.round(location.getAccuracy()) : 35);
                ev.put("summaryPublic", offRoute ? "Background GPS fix (off route)" : "Background GPS fix");
                ev.put("occurredAt", now);
                vaultManager.queueEvent(ev.toString());
            } catch (JSONException ignored) {
            }
        }
    }

    private void updateRouteProgress(Location location) {
        double bestDistance = Double.MAX_VALUE;
        double bestAlongMetres = travelledMetres;
        double cumulativeMetres = 0;
        RoutePoint fix = new RoutePoint(location.getLongitude(), location.getLatitude());

        for (int i = 1; i < route.size(); i++) {
            RoutePoint a = route.get(i - 1);
            RoutePoint b = route.get(i);
            double segmentMetres = distanceMetres(a, b);
            double latitudeRadians = Math.toRadians((a.lat + b.lat + fix.lat) / 3d);
            double scaleX = Math.cos(latitudeRadians) * 111320d;
            double scaleY = 110574d;
            double ax = (a.lon - fix.lon) * scaleX;
            double ay = (a.lat - fix.lat) * scaleY;
            double bx = (b.lon - fix.lon) * scaleX;
            double by = (b.lat - fix.lat) * scaleY;
            double dx = bx - ax;
            double dy = by - ay;
            double denom = dx * dx + dy * dy;
            double fraction = denom <= 0 ? 0 : Math.max(0, Math.min(1, -(ax * dx + ay * dy) / denom));
            double distance = Math.hypot(ax + fraction * dx, ay + fraction * dy);
            if (distance < bestDistance && cumulativeMetres + fraction * segmentMetres >= travelledMetres - 100) {
                bestDistance = distance;
                bestAlongMetres = cumulativeMetres + fraction * segmentMetres;
            }
            cumulativeMetres += segmentMetres;
        }

        double accuracy = location.hasAccuracy() ? location.getAccuracy() : 35;
        offRoute = bestDistance > Math.max(65, Math.min(accuracy * 2.2, 150));
        if (!offRoute) travelledMetres = Math.max(travelledMetres, Math.min(routeKm * 1000d, bestAlongMetres));
        double remainingMetres = Math.max(0, routeKm * 1000d - travelledMetres);
        arrived = !offRoute && remainingMetres <= 25;
        double ratio = routeKm <= 0 ? 0 : Math.min(1, travelledMetres / (routeKm * 1000d));
        remainingSeconds = arrived ? 0 : routeSeconds * (1 - ratio);

        int activeStep = 0;
        double travelledKm = travelledMetres / 1000d;
        while (activeStep + 1 < steps.size() && travelledKm >= steps.get(activeStep).endKm - 0.008) activeStep++;
        RouteStep active = steps.get(Math.min(activeStep, steps.size() - 1));
        RouteStep nextTurn = null;
        double nextTurnMetres = remainingMetres;
        for (int i = activeStep + 1; i < steps.size(); i++) {
            RouteStep candidate = steps.get(i);
            double distance = Math.max(0, (candidate.startKm - travelledKm) * 1000d);
            if (!"straight".equals(candidate.maneuver)) {
                if (i == activeStep + 1 || distance <= 165) {
                    nextTurn = candidate;
                    nextTurnMetres = distance;
                }
                break;
            }
            if (distance > 165) break;
        }
        if (arrived) {
            instruction = "You have arrived at your destination";
            distanceToTurnMetres = 0;
        } else if (offRoute) {
            instruction = "Off route · Open WAYORA for rerouting";
            distanceToTurnMetres = -1;
        } else if (nextTurn != null) {
            instruction = nextTurn.instruction;
            distanceToTurnMetres = (int) Math.round(nextTurnMetres);
        } else {
            instruction = active.instruction;
            distanceToTurnMetres = -1;
        }
    }

    private void publishNotification(boolean force) {
        long now = System.currentTimeMillis();
        if (!force && now - lastNotificationAt < 750) return;
        lastNotificationAt = now;
        publishProgress();
        try {
            NotificationManagerCompat.from(this).notify(NOTIFICATION_ID, buildNotification());
        } catch (SecurityException denied) {
            Log.w(TAG, "Notification permission is off; navigation continues in the system task manager.");
        }
    }

    private void publishProgress() {
        try {
            double remainingKm = Math.max(0, routeKm - travelledMetres / 1000d);
            JSONObject progress = new JSONObject();
            progress.put("instruction", instruction);
            progress.put("distanceToTurnMetres", distanceToTurnMetres);
            progress.put("remainingKm", remainingKm);
            progress.put("remainingSeconds", Math.max(0, Math.round(remainingSeconds)));
            progress.put("arrived", arrived);
            progress.put("offRoute", offRoute);
            progress.put("routeTitle", routeTitle);
            String json = progress.toString();
            getSharedPreferences(PREFS, MODE_PRIVATE).edit().putString(PREF_PROGRESS, json).apply();
            sendBroadcast(new Intent(ACTION_PROGRESS)
                    .setPackage(getPackageName())
                    .putExtra(EXTRA_PROGRESS, json));
        } catch (JSONException failure) {
            Log.w(TAG, "Could not publish directions to the picture-in-picture card.", failure);
        }
    }

    public static String readLatestProgress(android.content.Context context) {
        return context.getSharedPreferences(PREFS, MODE_PRIVATE).getString(PREF_PROGRESS, null);
    }

    public static boolean hasActiveNavigation(android.content.Context context) {
        return serviceRunning && context.getSharedPreferences(PREFS, MODE_PRIVATE).contains(PREF_ROUTE);
    }

    private Notification buildNotification() {
        String direction = instruction;
        String turnDistance = distanceToTurnMetres >= 0 && !arrived && !offRoute
                ? "In " + formatDistance(distanceToTurnMetres)
                : (offRoute ? "Route update" : "Continue on route");
        double remainingKm = Math.max(0, routeKm - travelledMetres / 1000d);
        String detail = arrived ? "You have reached your destination" : String.format(
                Locale.getDefault(), "%s left · %s remaining", formatDistance((int) (remainingKm * 1000)), formatDuration(remainingSeconds));
        String eta = arrived ? "Arrived · now" : "Arrive " + ZonedDateTime.now(ZoneId.of("Asia/Kolkata"))
                .plusSeconds(Math.max(0, Math.round(remainingSeconds)))
                .format(DateTimeFormatter.ofPattern("h:mm a", Locale.getDefault())) + " · now";
        Intent open = new Intent(this, WayoraActivity.class)
                .setAction(WayoraActivity.ACTION_OPEN_LIVE_NAVIGATION)
                .putExtra("open_explore", true)
                .addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent openApp = PendingIntent.getActivity(
                this, NOTIFICATION_ID, open, pendingIntentFlags());
        Intent exit = new Intent(this, WayoraActivity.class)
                .setAction(WayoraActivity.ACTION_STOP_NAVIGATION_FROM_NOTIFICATION)
                .addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent exitNavigation = PendingIntent.getActivity(
                this, NOTIFICATION_ID + 1, exit, pendingIntentFlags());
        int progress = routeKm <= 0 ? 0 : (int) Math.max(0, Math.min(100,
                Math.round((travelledMetres / (routeKm * 1000d)) * 100d)));
        RemoteViews navigationCard = new RemoteViews(getPackageName(), R.layout.notification_navigation);
        RemoteViews compactCard = new RemoteViews(getPackageName(), R.layout.notification_navigation_compact);
        navigationCard.setTextViewText(R.id.nav_notification_eta, eta);
        navigationCard.setTextViewText(R.id.nav_notification_distance, turnDistance);
        navigationCard.setTextViewText(R.id.nav_notification_instruction, direction);
        navigationCard.setTextViewText(R.id.nav_notification_remaining, detail);
        navigationCard.setProgressBar(R.id.nav_notification_progress, 100, progress, false);
        navigationCard.setOnClickPendingIntent(R.id.nav_notification_exit, exitNavigation);
        navigationCard.setOnClickPendingIntent(R.id.nav_notification_root, openApp);
        navigationCard.setImageViewResource(R.id.nav_notification_arrow, maneuverIcon());
        compactCard.setTextViewText(R.id.nav_compact_eta, eta);
        compactCard.setTextViewText(R.id.nav_compact_instruction,
                distanceToTurnMetres >= 0 && !arrived && !offRoute
                        ? turnDistance + " · " + direction
                        : direction);
        compactCard.setTextViewText(R.id.nav_compact_remaining, detail);
        compactCard.setProgressBar(R.id.nav_compact_progress, 100, progress, false);
        compactCard.setImageViewResource(R.id.nav_compact_arrow, maneuverIcon());
        compactCard.setOnClickPendingIntent(R.id.nav_compact_exit, exitNavigation);
        compactCard.setOnClickPendingIntent(R.id.nav_compact_root, openApp);

        NotificationCompat.Builder builder = new NotificationCompat.Builder(this, CHANNEL_ID)
                .setSmallIcon(android.R.drawable.ic_menu_directions)
                .setContentTitle(direction)
                .setContentText(eta + " · " + detail)
                .setSubText("WAYORA · " + routeTitle)
                .setColor(android.graphics.Color.rgb(16, 185, 129))
                .setOnlyAlertOnce(true)
                .setProgress(100, progress, false)
                .addAction(android.R.drawable.ic_menu_close_clear_cancel, "Exit navigation", exitNavigation)
                .setCategory(NotificationCompat.CATEGORY_NAVIGATION)
                .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setOnlyAlertOnce(true)
                .setOngoing(true)
                .setShowWhen(false)
                .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
                .setContentIntent(openApp);

        if (Build.VERSION.SDK_INT >= 36) {
            // Android 16 Live Updates Dynamic Island: strictly ordered, deduplicated progress points.
            try {
                NotificationCompat.ProgressStyle progressStyle = new NotificationCompat.ProgressStyle()
                        .setProgress(progress)
                        .setStyledByProgress(true)
                        .setProgressTrackerIcon(IconCompat.createWithResource(this, maneuverIcon()))
                        .addProgressSegment(new NotificationCompat.ProgressStyle.Segment(100)
                                .setColor(android.graphics.Color.rgb(196, 242, 92)));
                int lastPointPos = progress;
                int addedPoints = 0;
                for (RouteStep step : steps) {
                    if (addedPoints >= 6) break;
                    int pointPosition = routeKm <= 0 ? 100 : (int) Math.round(step.startKm / routeKm * 100d);
                    if (pointPosition > lastPointPos && pointPosition < 100) {
                        progressStyle.addProgressPoint(new NotificationCompat.ProgressStyle.Point(pointPosition)
                                .setColor(android.graphics.Color.rgb(228, 232, 216)));
                        lastPointPos = pointPosition;
                        addedPoints++;
                    }
                }
                if (progress < 100) {
                    progressStyle.addProgressPoint(new NotificationCompat.ProgressStyle.Point(100)
                            .setColor(android.graphics.Color.rgb(196, 242, 92)));
                }
                builder.setStyle(progressStyle)
                        .setRequestPromotedOngoing(true)
                        .setShortCriticalText(compactEta(remainingSeconds, arrived));
            } catch (Throwable styleFallback) {
                Log.w(TAG, "ProgressStyle live update fallback.", styleFallback);
                builder.setRequestPromotedOngoing(true)
                        .setShortCriticalText(compactEta(remainingSeconds, arrived));
            }
        } else {
            // Compact <=56dp custom layout for Android 8-15 shade & OEM islands.
            builder.setCustomContentView(compactCard)
                    .setCustomBigContentView(navigationCard)
                    .setCustomHeadsUpContentView(navigationCard);
        }
        return builder.build();
    }

    private static String compactEta(double seconds, boolean hasArrived) {
        if (hasArrived) return "Here";
        int minutes = Math.max(0, (int) Math.round(seconds / 60d));
        if (minutes < 60) return minutes + " min";
        return (minutes / 60) + " hr";
    }

    private int maneuverIcon() {
        if (arrived) return R.drawable.ic_nav_arrive;
        if (offRoute) return R.drawable.ic_nav_uturn;
        if (instruction == null) return R.drawable.ic_nav_arrow;
        String normalized = instruction.toLowerCase(Locale.ROOT);
        if (normalized.contains("uturn") || normalized.contains("u-turn") || normalized.contains("u turn")) {
            return R.drawable.ic_nav_uturn;
        }
        if (normalized.contains("left")) return R.drawable.ic_nav_left;
        if (normalized.contains("right")) return R.drawable.ic_nav_right;
        return R.drawable.ic_nav_arrow;
    }

    private int pendingIntentFlags() {
        return Build.VERSION.SDK_INT >= Build.VERSION_CODES.M
                ? PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
                : PendingIntent.FLAG_UPDATE_CURRENT;
    }

    private void createNotificationChannel() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationChannel channel = new NotificationChannel(
                CHANNEL_ID, "Live navigation", NotificationManager.IMPORTANCE_HIGH);
        channel.setDescription("Ongoing route directions while WAYORA is minimized");
        channel.setSound(null, null);
        channel.enableVibration(false);
        NotificationManager manager = getSystemService(NotificationManager.class);
        if (manager != null) manager.createNotificationChannel(channel);
    }

    private void stopTracking() {
        serviceRunning = false;
        lastAppProgressAt = 0L;
        lastRoutePayloadHash = "";
        releaseWakeLock();
        trackClient.disconnect();
        if (locationManager != null) {
            try { locationManager.removeUpdates(this); }
            catch (SecurityException ignored) {}
        }
        getSharedPreferences(PREFS, MODE_PRIVATE).edit().remove(PREF_ROUTE).remove(PREF_PROGRESS).apply();
        sendBroadcast(new Intent(ACTION_PROGRESS)
                .setPackage(getPackageName())
                .putExtra(EXTRA_PROGRESS, "{\"stopped\":true}"));
        stopForeground(STOP_FOREGROUND_REMOVE);
        stopSelf();
    }

    private static double distanceMetres(RoutePoint a, RoutePoint b) {
        double lat1 = Math.toRadians(a.lat);
        double lat2 = Math.toRadians(b.lat);
        double dLat = lat2 - lat1;
        double dLon = Math.toRadians(b.lon - a.lon);
        double h = Math.sin(dLat / 2) * Math.sin(dLat / 2)
                + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
        return 6371000d * 2d * Math.atan2(Math.sqrt(h), Math.sqrt(1d - h));
    }

    private static String formatDistance(int metres) {
        if (metres >= 1000) return String.format(Locale.getDefault(), "%.1f km", metres / 1000d);
        return Math.max(0, (int) Math.round(metres / 10d) * 10) + " m";
    }

    private static String formatDuration(double seconds) {
        int minutes = Math.max(0, (int) Math.round(seconds / 60d));
        if (minutes < 60) return minutes + " min";
        int hours = minutes / 60;
        int remainder = minutes % 60;
        return remainder == 0 ? hours + " hr" : hours + " hr " + remainder + " min";
    }

    @Override public void onProviderEnabled(String provider) {}
    @Override public void onProviderDisabled(String provider) {}
    @Override public void onStatusChanged(String provider, int status, Bundle extras) {}
    @Override public IBinder onBind(Intent intent) { return null; }

    @Override
    public void onTaskRemoved(Intent rootIntent) {
        // Closing/swiping the app ends navigation cleanly so no stuck notification remains
        // (keep alive only during active SOS distress streaming).
        if (!distressMode) {
            stopTracking();
        }
        super.onTaskRemoved(rootIntent);
    }

    @Override
    public void onDestroy() {
        serviceRunning = false;
        releaseWakeLock();
        trackClient.disconnect();
        if (locationManager != null) {
            try { locationManager.removeUpdates(this); }
            catch (SecurityException ignored) {}
        }
        super.onDestroy();
    }

    private static final class RoutePoint {
        final double lon;
        final double lat;
        RoutePoint(double lon, double lat) { this.lon = lon; this.lat = lat; }
    }

    private static final class RouteStep {
        final double startKm;
        final double endKm;
        final String maneuver;
        final String instruction;
        RouteStep(double startKm, double endKm, String maneuver, String instruction) {
            this.startKm = startKm;
            this.endKm = endKm;
            this.maneuver = maneuver;
            this.instruction = instruction;
        }
    }
}
