package com.wayora.app;

import android.app.Activity;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.RectF;
import android.os.Bundle;
import android.os.Handler;
import android.util.Log;
import android.view.MotionEvent;
import android.view.View;
import android.webkit.WebView;
import android.widget.FrameLayout;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;

import org.json.JSONArray;
import org.json.JSONObject;
import org.maplibre.android.MapLibre;
import org.maplibre.android.camera.CameraPosition;
import org.maplibre.android.camera.CameraUpdateFactory;
import org.maplibre.android.geometry.LatLng;
import org.maplibre.android.geometry.LatLngBounds;
import org.maplibre.android.maps.MapLibreMap;
import org.maplibre.android.maps.MapView;
import org.maplibre.android.maps.Style;
import org.maplibre.android.style.expressions.Expression;
import org.maplibre.android.style.layers.CircleLayer;
import org.maplibre.android.style.layers.LineLayer;
import org.maplibre.android.style.layers.Property;
import org.maplibre.android.style.layers.PropertyFactory;
import org.maplibre.android.style.layers.SymbolLayer;
import org.maplibre.android.style.sources.GeoJsonSource;
import org.maplibre.geojson.Feature;

import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.CopyOnWriteArrayList;

/**
 * Native C++ MapLibre underlay renderer (Vulkan on modern phones with automatic
 * OpenGL ES 3 fallback on older devices) positioned underneath the transparent WebView.
 *
 * Delivers locked 60-120Hz pinch, pan, zoom, fling, razor-sharp DPR vector text,
 * and native SQLite offline tile caching while keeping Wayora's entire React UI on top.
 */
final class NativeMapUnderlayController {
    private static final String TAG = "WayoraNativeMap";

    static final String SRC_ALT = "wayora-alt-routes";
    static final String SRC_ROUTE = "wayora-active-route";
    static final String SRC_ROUTE_SEGS = "wayora-route-segments";
    static final String SRC_TRAFFIC = "wayora-traffic";
    static final String SRC_TRANSIT = "wayora-transit-lines";
    static final String SRC_WALK = "wayora-walk-lines";
    static final String SRC_HAZARDS = "wayora-hazards";
    static final String SRC_COMMUNITY = "wayora-community";
    static final String SRC_CAMERAS = "wayora-cameras";
    static final String SRC_VIAS = "wayora-vias";
    static final String SRC_PINS = "wayora-pins";
    static final String SRC_ENDPOINTS = "wayora-endpoints";
    static final String SRC_USER = "wayora-user-loc";
    static final String SRC_NAV_ARROW = "wayora-nav-arrow";

    private static final String EMPTY_FC = "{\"type\":\"FeatureCollection\",\"features\":[]}";

    private final Activity activity;
    private final FrameLayout root;
    private final WebView webView;
    private final Handler mainHandler;
    private final float density;

    private MapView mapView;
    private MapLibreMap mapLibreMap;
    private Style activeStyle;
    private boolean initialized;
    private boolean enabled;
    private boolean surfaceLight;
    private boolean styleLoaded;
    private String pendingStyleJson;

    private String lastAltGeoJson = EMPTY_FC;
    private String lastRouteGeoJson = EMPTY_FC;
    private String lastRouteSegsGeoJson = EMPTY_FC;
    private String lastTrafficGeoJson = EMPTY_FC;
    private String lastTransitGeoJson = EMPTY_FC;
    private String lastWalkGeoJson = EMPTY_FC;
    private String lastHazardsGeoJson = EMPTY_FC;
    private String lastCommunityGeoJson = EMPTY_FC;
    private String lastCamerasGeoJson = EMPTY_FC;
    private String lastViasGeoJson = EMPTY_FC;
    private String lastPinsGeoJson = EMPTY_FC;
    private String lastEndpointsGeoJson = EMPTY_FC;
    private String lastUserGeoJson = EMPTY_FC;
    private String lastNavArrowGeoJson = EMPTY_FC;

    private double pendingLng = 77.595;
    private double pendingLat = 12.974;
    private double pendingZoom = 13.0;
    private double pendingBearing = 0.0;
    private double pendingPitch = 0.0;
    private boolean hasPendingCamera;

    private final CopyOnWriteArrayList<RectF> uiRectsPx = new CopyOnWriteArrayList<>();

    NativeMapUnderlayController(Activity activity, FrameLayout root, WebView webView, Handler mainHandler) {
        this.activity = activity;
        this.root = root;
        this.webView = webView;
        this.mainHandler = mainHandler;
        this.density = activity.getResources().getDisplayMetrics().density;
        try {
            MapLibre.getInstance(activity);
            mapView = new MapView(activity);
            mapView.setVisibility(View.GONE);
            mapView.onCreate(null);
            root.addView(mapView, 0, new FrameLayout.LayoutParams(
                    FrameLayout.LayoutParams.MATCH_PARENT,
                    FrameLayout.LayoutParams.MATCH_PARENT
            ));
            mapView.getMapAsync(this::onMapReady);
            initialized = true;
            Log.i(TAG, "Native MapLibre Vulkan/OpenGL underlay initialized.");
        } catch (Throwable t) {
            Log.e(TAG, "Could not initialize Native MapLibre underlay; falling back to WebGL.", t);
            initialized = false;
        }
    }

    boolean isSupported() {
        return initialized && mapView != null;
    }

    boolean isEnabled() {
        return isSupported() && enabled && mapView.getVisibility() == View.VISIBLE;
    }

    private void onMapReady(@NonNull MapLibreMap map) {
        this.mapLibreMap = map;
        try {
            map.getUiSettings().setAttributionEnabled(false);
            map.getUiSettings().setLogoEnabled(false);
            map.getUiSettings().setCompassEnabled(false);
            map.getUiSettings().setRotateGesturesEnabled(true);
            map.getUiSettings().setTiltGesturesEnabled(true);
            map.getUiSettings().setZoomGesturesEnabled(true);
            map.getUiSettings().setScrollGesturesEnabled(true);
            map.getUiSettings().setDoubleTapGesturesEnabled(true);
            map.getUiSettings().setQuickZoomGesturesEnabled(true);
            map.setMinZoomPreference(4.5);
            map.setMaxZoomPreference(20.0);
            map.setLatLngBoundsForCameraTarget(
                    new LatLngBounds.Builder()
                            .include(new LatLng(6.0, 67.5))
                            .include(new LatLng(37.5, 98.0))
                            .build()
            );

            map.setCameraPosition(new CameraPosition.Builder()
                    .target(new LatLng(pendingLat, pendingLng))
                    .zoom(pendingZoom)
                    .bearing(pendingBearing)
                    .tilt(pendingPitch)
                    .build());

            map.addOnCameraMoveStartedListener(reason -> {
                if (!enabled) return;
                if (reason == MapLibreMap.OnCameraMoveStartedListener.REASON_API_GESTURE) {
                    evalJs("window.WAYORA_NATIVE_MAP_GESTURE&&window.WAYORA_NATIVE_MAP_GESTURE();");
                }
            });

            map.addOnCameraIdleListener(() -> {
                if (!enabled || mapLibreMap == null) return;
                try {
                    CameraPosition pos = mapLibreMap.getCameraPosition();
                    if (pos == null || pos.target == null) return;
                    JSONObject payload = new JSONObject();
                    payload.put("lng", pos.target.getLongitude());
                    payload.put("lat", pos.target.getLatitude());
                    payload.put("zoom", pos.zoom);
                    payload.put("bearing", pos.bearing);
                    payload.put("pitch", pos.tilt);
                    evalJs("window.WAYORA_NATIVE_MAP_CAMERA_IDLE&&window.WAYORA_NATIVE_MAP_CAMERA_IDLE("
                            + JSONObject.quote(payload.toString()) + ");");
                } catch (Throwable ignored) {}
            });

            map.addOnMapClickListener(point -> {
                if (!enabled || mapLibreMap == null) return false;
                try {
                    android.graphics.PointF screenPt = mapLibreMap.getProjection().toScreenLocation(point);
                    float hit = 32f * density; // 64x64dp generous thumb touch hitbox
                    RectF tapBox = new RectF(screenPt.x - hit, screenPt.y - hit, screenPt.x + hit, screenPt.y + hit);
                    JSONObject payload = new JSONObject();
                    payload.put("lng", point.getLongitude());
                    payload.put("lat", point.getLatitude());

                    List<Feature> camHits = mapLibreMap.queryRenderedFeatures(tapBox, "wayora-cameras-layer");
                    if (camHits != null && !camHits.isEmpty()) {
                        Feature f = camHits.get(0);
                        String cid = safeFeatureId(f);
                        if (cid != null) payload.put("cameraId", cid);
                    } else {
                        List<Feature> commHits = mapLibreMap.queryRenderedFeatures(tapBox, "wayora-community-layer");
                        if (commHits != null && !commHits.isEmpty()) {
                            Feature f = commHits.get(0);
                            String rid = safeFeatureId(f);
                            if (rid != null) payload.put("communityId", rid);
                        } else {
                            List<Feature> hits = mapLibreMap.queryRenderedFeatures(tapBox, "wayora-pins-layer");
                            if (hits != null && !hits.isEmpty()) {
                                Feature f = hits.get(0);
                                String pid = safeFeatureId(f);
                                if (pid != null) payload.put("pinId", pid);
                                if (f.hasProperty("name")) payload.put("pinName", f.getStringProperty("name"));
                            }
                        }
                    }
                    evalJs("window.WAYORA_NATIVE_MAP_CLICK&&window.WAYORA_NATIVE_MAP_CLICK("
                            + JSONObject.quote(payload.toString()) + ");");
                } catch (Throwable ignored) {}
                return true;
            });

            if (pendingStyleJson != null && !pendingStyleJson.isEmpty()) {
                applyStyleInternal(pendingStyleJson);
            }
        } catch (Throwable t) {
            Log.e(TAG, "Error configuring native MapLibre map", t);
        }
    }

    private String safeFeatureId(Feature f) {
        if (f == null || !f.hasProperty("id")) return null;
        try {
            return f.getStringProperty("id");
        } catch (Throwable ignored) {
            try {
                com.google.gson.JsonElement el = f.getProperty("id");
                return (el != null && !el.isJsonNull()) ? el.getAsString() : null;
            } catch (Throwable ignored2) {
                return null;
            }
        }
    }

    void setSurfaceLight(boolean light) {
        this.surfaceLight = light;
        if (!enabled && webView != null) {
            webView.setBackgroundColor(light ? Color.rgb(244, 247, 245) : Color.rgb(11, 16, 17));
        }
    }

    void setEnabled(boolean nextEnabled) {
        if (!isSupported()) return;
        this.enabled = nextEnabled;
        if (nextEnabled) {
            mapView.setAlpha(1f);
            mapView.setVisibility(View.VISIBLE);
            webView.setBackgroundColor(Color.TRANSPARENT);
            if (hasPendingCamera && mapLibreMap != null) {
                setCamera(pendingLng, pendingLat, pendingZoom, pendingBearing, pendingPitch, false);
            }
        } else {
            mapView.setAlpha(0f);
            mapView.setVisibility(View.GONE);
            webView.setBackgroundColor(surfaceLight ? Color.rgb(244, 247, 245) : Color.rgb(11, 16, 17));
            uiRectsPx.clear();
        }
        try {
            mapView.invalidate();
            root.invalidate();
        } catch (Throwable ignored) {}
    }

    void setStyleJson(String styleJson) {
        if (!isSupported() || styleJson == null || styleJson.isEmpty()) return;
        this.pendingStyleJson = styleJson;
        if (mapLibreMap != null) {
            applyStyleInternal(styleJson);
        }
    }

    private void applyStyleInternal(String styleJson) {
        styleLoaded = false;
        activeStyle = null;
        try {
            mapLibreMap.setStyle(new Style.Builder().fromJson(styleJson), style -> {
                activeStyle = style;
                ensureOverlayLayers(style);
                styleLoaded = true;
                pushAllCachedData();
                evalJs("window.WAYORA_NATIVE_MAP_READY&&window.WAYORA_NATIVE_MAP_READY(true);");
                try {
                    CameraPosition pos = mapLibreMap.getCameraPosition();
                    if (pos != null && pos.target != null) {
                        JSONObject payload = new JSONObject();
                        payload.put("lng", pos.target.getLongitude());
                        payload.put("lat", pos.target.getLatitude());
                        payload.put("zoom", pos.zoom);
                        payload.put("bearing", pos.bearing);
                        payload.put("pitch", pos.tilt);
                        evalJs("window.WAYORA_NATIVE_MAP_CAMERA_IDLE&&window.WAYORA_NATIVE_MAP_CAMERA_IDLE("
                                + JSONObject.quote(payload.toString()) + ");");
                    }
                } catch (Throwable ignored) {}
            });
        } catch (Throwable t) {
            Log.e(TAG, "Failed to apply native MapLibre style JSON", t);
        }
    }

    private void ensureOverlayLayers(Style style) {
        try {
            registerMarkerSprites(style);
            style.addSource(new GeoJsonSource(SRC_ALT, lastAltGeoJson));
            style.addSource(new GeoJsonSource(SRC_ROUTE, lastRouteGeoJson));
            style.addSource(new GeoJsonSource(SRC_ROUTE_SEGS, lastRouteSegsGeoJson));
            style.addSource(new GeoJsonSource(SRC_TRAFFIC, lastTrafficGeoJson));
            style.addSource(new GeoJsonSource(SRC_TRANSIT, lastTransitGeoJson));
            style.addSource(new GeoJsonSource(SRC_WALK, lastWalkGeoJson));
            style.addSource(new GeoJsonSource(SRC_HAZARDS, lastHazardsGeoJson));
            style.addSource(new GeoJsonSource(SRC_COMMUNITY, lastCommunityGeoJson));
            style.addSource(new GeoJsonSource(SRC_CAMERAS, lastCamerasGeoJson));
            style.addSource(new GeoJsonSource(SRC_VIAS, lastViasGeoJson));
            style.addSource(new GeoJsonSource(SRC_PINS, lastPinsGeoJson));
            style.addSource(new GeoJsonSource(SRC_ENDPOINTS, lastEndpointsGeoJson));
            style.addSource(new GeoJsonSource(SRC_USER, lastUserGeoJson));
            style.addSource(new GeoJsonSource(SRC_NAV_ARROW, lastNavArrowGeoJson));

            // 1. Alternate routes (subtle neutral slate)
            LineLayer altLayer = new LineLayer("wayora-alt-layer", SRC_ALT).withProperties(
                    PropertyFactory.lineColor(Expression.coalesce(Expression.get("color"), Expression.literal("#64748b"))),
                    PropertyFactory.lineWidth(4.5f),
                    PropertyFactory.lineOpacity(0.62f),
                    PropertyFactory.lineCap(Property.LINE_CAP_ROUND),
                    PropertyFactory.lineJoin(Property.LINE_JOIN_ROUND)
            );
            style.addLayer(altLayer);

            // 2. Active route dark casing + base core + per-segment safety coloring
            LineLayer routeCasing = new LineLayer("wayora-route-casing", SRC_ROUTE).withProperties(
                    PropertyFactory.lineColor("#0b1210"),
                    PropertyFactory.lineWidth(10.5f),
                    PropertyFactory.lineOpacity(0.88f),
                    PropertyFactory.lineCap(Property.LINE_CAP_ROUND),
                    PropertyFactory.lineJoin(Property.LINE_JOIN_ROUND)
            );
            LineLayer routeCore = new LineLayer("wayora-route-core", SRC_ROUTE).withProperties(
                    PropertyFactory.lineColor(Expression.coalesce(Expression.get("color"), Expression.literal("#b8f15c"))),
                    PropertyFactory.lineWidth(6.2f),
                    PropertyFactory.lineCap(Property.LINE_CAP_ROUND),
                    PropertyFactory.lineJoin(Property.LINE_JOIN_ROUND)
            );
            LineLayer routeSegs = new LineLayer("wayora-route-segments-layer", SRC_ROUTE_SEGS).withProperties(
                    PropertyFactory.lineColor(Expression.coalesce(Expression.get("color"), Expression.literal("#b8f15c"))),
                    PropertyFactory.lineWidth(6.4f),
                    PropertyFactory.lineCap(Property.LINE_CAP_ROUND),
                    PropertyFactory.lineJoin(Property.LINE_JOIN_ROUND)
            );
            style.addLayer(routeCasing);
            style.addLayer(routeCore);
            style.addLayer(routeSegs);

            // 2b. Live traffic colored overlay segments
            LineLayer trafficLayer = new LineLayer("wayora-traffic-layer", SRC_TRAFFIC).withProperties(
                    PropertyFactory.lineColor(Expression.coalesce(Expression.get("color"), Expression.literal("#eab308"))),
                    PropertyFactory.lineWidth(3.8f),
                    PropertyFactory.lineOpacity(0.92f),
                    PropertyFactory.lineCap(Property.LINE_CAP_ROUND),
                    PropertyFactory.lineJoin(Property.LINE_JOIN_ROUND)
            );
            style.addLayer(trafficLayer);

            // 3. Metro & Bus transit overlays (Purple/Green/Yellow/Amber)
            LineLayer transitCasing = new LineLayer("wayora-transit-casing", SRC_TRANSIT).withProperties(
                    PropertyFactory.lineColor("#090d11"),
                    PropertyFactory.lineWidth(11.0f),
                    PropertyFactory.lineOpacity(0.82f),
                    PropertyFactory.lineCap(Property.LINE_CAP_ROUND),
                    PropertyFactory.lineJoin(Property.LINE_JOIN_ROUND)
            );
            LineLayer transitCore = new LineLayer("wayora-transit-core", SRC_TRANSIT).withProperties(
                    PropertyFactory.lineColor(Expression.coalesce(Expression.get("color"), Expression.literal("#c084fc"))),
                    PropertyFactory.lineWidth(6.4f),
                    PropertyFactory.lineCap(Property.LINE_CAP_ROUND),
                    PropertyFactory.lineJoin(Property.LINE_JOIN_ROUND)
            );
            style.addLayer(transitCasing);
            style.addLayer(transitCore);

            // 3a. Dotted walking route legs (crisp sky-blue dots)
            LineLayer walkDots = new LineLayer("wayora-walk-layer", SRC_WALK).withProperties(
                    PropertyFactory.lineColor(Expression.coalesce(Expression.get("color"), Expression.literal("#38bdf8"))),
                    PropertyFactory.lineWidth(5.0f),
                    PropertyFactory.lineDasharray(new Float[] { 0.4f, 1.8f }),
                    PropertyFactory.lineCap(Property.LINE_CAP_ROUND),
                    PropertyFactory.lineJoin(Property.LINE_JOIN_ROUND)
            );
            style.addLayer(walkDots);

            // 3b. Environmental hazards / flood / anomaly markers
            CircleLayer hazardsLayer = new CircleLayer("wayora-hazards-layer", SRC_HAZARDS).withProperties(
                    PropertyFactory.circleRadius(Expression.coalesce(Expression.get("radius"), Expression.literal(10.0f))),
                    PropertyFactory.circleColor(Expression.coalesce(Expression.get("color"), Expression.literal("#f59e0b"))),
                    PropertyFactory.circleOpacity(0.32f),
                    PropertyFactory.circleStrokeWidth(1.8f),
                    PropertyFactory.circleStrokeColor(Expression.coalesce(Expression.get("color"), Expression.literal("#f59e0b")))
            );
            style.addLayer(hazardsLayer);

            // 4. Route POIs / safety spots (crisp readable category icon badges)
            SymbolLayer pins = new SymbolLayer("wayora-pins-layer", SRC_PINS).withProperties(
                    PropertyFactory.iconImage(Expression.coalesce(Expression.get("icon"), Expression.literal("poi-retail"))),
                    PropertyFactory.iconSize(0.58f),
                    PropertyFactory.iconAllowOverlap(true),
                    PropertyFactory.iconIgnorePlacement(true)
            );
            style.addLayer(pins);

            // 4b. Community street report markers (alert badges)
            SymbolLayer communityLayer = new SymbolLayer("wayora-community-layer", SRC_COMMUNITY).withProperties(
                    PropertyFactory.iconImage(Expression.coalesce(Expression.get("icon"), Expression.literal("icon-community"))),
                    PropertyFactory.iconSize(0.66f),
                    PropertyFactory.iconAllowOverlap(true),
                    PropertyFactory.iconIgnorePlacement(true)
            );
            style.addLayer(communityLayer);

            // 4c. CCTV Camera badges
            SymbolLayer camerasLayer = new SymbolLayer("wayora-cameras-layer", SRC_CAMERAS).withProperties(
                    PropertyFactory.iconImage("icon-camera"),
                    PropertyFactory.iconSize(0.64f),
                    PropertyFactory.iconAllowOverlap(true),
                    PropertyFactory.iconIgnorePlacement(true)
            );
            style.addLayer(camerasLayer);

            // 4d. Custom "Prefer road" via points
            SymbolLayer viasLayer = new SymbolLayer("wayora-vias-layer", SRC_VIAS).withProperties(
                    PropertyFactory.iconImage("icon-via"),
                    PropertyFactory.iconSize(0.64f),
                    PropertyFactory.iconAllowOverlap(true),
                    PropertyFactory.iconIgnorePlacement(true)
            );
            style.addLayer(viasLayer);

            // 5. Start / Destination markers
            CircleLayer endpoints = new CircleLayer("wayora-endpoints-layer", SRC_ENDPOINTS).withProperties(
                    PropertyFactory.circleRadius(8.5f),
                    PropertyFactory.circleColor(Expression.coalesce(Expression.get("color"), Expression.literal("#22c55e"))),
                    PropertyFactory.circleStrokeWidth(2.8f),
                    PropertyFactory.circleStrokeColor("#ffffff")
            );
            style.addLayer(endpoints);

            // 6. Live User GPS dot + soft halo
            CircleLayer userHalo = new CircleLayer("wayora-user-halo", SRC_USER).withProperties(
                    PropertyFactory.circleRadius(16.0f),
                    PropertyFactory.circleColor("#38bdf8"),
                    PropertyFactory.circleOpacity(0.24f)
            );
            CircleLayer userDot = new CircleLayer("wayora-user-dot", SRC_USER).withProperties(
                    PropertyFactory.circleRadius(7.0f),
                    PropertyFactory.circleColor("#0ea5e9"),
                    PropertyFactory.circleStrokeWidth(2.5f),
                    PropertyFactory.circleStrokeColor("#ffffff")
            );
            style.addLayer(userHalo);
            style.addLayer(userDot);

            // 7. Live Turn-by-Turn directional navigation arrow puck
            SymbolLayer navArrow = new SymbolLayer("wayora-nav-arrow-layer", SRC_NAV_ARROW).withProperties(
                    PropertyFactory.iconImage("icon-nav-arrow"),
                    PropertyFactory.iconSize(1.18f),
                    PropertyFactory.iconRotate(Expression.coalesce(Expression.get("bearing"), Expression.literal(0f))),
                    PropertyFactory.iconRotationAlignment(Property.ICON_ROTATION_ALIGNMENT_MAP),
                    PropertyFactory.iconAllowOverlap(true),
                    PropertyFactory.iconIgnorePlacement(true)
            );
            style.addLayer(navArrow);
        } catch (Throwable t) {
            Log.e(TAG, "Error adding native overlay layers", t);
        }
    }

    private void registerMarkerSprites(Style style) {
        style.addImage("poi-large", makeBadgeBitmap("#77e0d1", "grid"));
        style.addImage("poi-retail", makeBadgeBitmap("#c5f36a", "shop"));
        style.addImage("poi-food", makeBadgeBitmap("#ffcb91", "food"));
        style.addImage("poi-clinic", makeBadgeBitmap("#8ddcfe", "cross"));
        style.addImage("poi-hospital", makeBadgeBitmap("#dba3fd", "cross"));
        style.addImage("poi-support", makeBadgeBitmap("#f4a1a2", "diamond"));
        style.addImage("poi-transport", makeBadgeBitmap("#eee598", "transit"));
        style.addImage("poi-fuel", makeBadgeBitmap("#f4b285", "fuel"));
        style.addImage("poi-landmark", makeBadgeBitmap("#a5b4fc", "star"));
        style.addImage("icon-camera", makeBadgeBitmap("#38bdf8", "camera"));
        style.addImage("icon-community", makeBadgeBitmap("#fb923c", "alert"));
        style.addImage("icon-community-hazard", makeBadgeBitmap("#ef4444", "alert"));
        style.addImage("icon-via", makeBadgeBitmap("#a3e635", "diamond"));
        style.addImage("icon-nav-arrow", makeNavArrowBitmap());
    }

    private Bitmap makeNavArrowBitmap() {
        int size = 96;
        Bitmap bmp = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888);
        Canvas c = new Canvas(bmp);
        Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
        float cx = size / 2f;
        float cy = size / 2f;

        // Soft sky-blue outer halo
        p.setColor(Color.argb(65, 56, 189, 248));
        c.drawCircle(cx, cy, 44f, p);

        // Crisp white base puck
        p.setColor(Color.WHITE);
        c.drawCircle(cx, cy, 31f, p);

        // Vivid Wayora sky-blue directional chevron pointing UP (north = 0 deg)
        p.setColor(Color.parseColor("#0284c7"));
        Path arrow = new Path();
        arrow.moveTo(cx, cy - 20f);
        arrow.lineTo(cx + 16f, cy + 14f);
        arrow.lineTo(cx, cy + 7f);
        arrow.lineTo(cx - 16f, cy + 14f);
        arrow.close();
        c.drawPath(arrow, p);
        return bmp;
    }

    private Bitmap makeBadgeBitmap(String hexColor, String glyph) {
        int size = 64;
        Bitmap bmp = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888);
        Canvas c = new Canvas(bmp);
        Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
        float cx = size / 2f;
        float cy = size / 2f;

        // Crisp dark outer rim
        p.setColor(Color.parseColor("#0b1210"));
        p.setStyle(Paint.Style.FILL);
        c.drawCircle(cx, cy, 29f, p);

        // Category colored disc
        p.setColor(Color.parseColor(hexColor));
        c.drawCircle(cx, cy, 24.5f, p);

        // Dark high-contrast vector glyph
        p.setColor(Color.parseColor("#0b1210"));
        p.setStrokeCap(Paint.Cap.ROUND);
        p.setStrokeJoin(Paint.Join.ROUND);

        switch (glyph) {
            case "cross": {
                c.drawRoundRect(new RectF(cx - 4f, cy - 12f, cx + 4f, cy + 12f), 2f, 2f, p);
                c.drawRoundRect(new RectF(cx - 12f, cy - 4f, cx + 12f, cy + 4f), 2f, 2f, p);
                break;
            }
            case "grid": {
                c.drawRoundRect(new RectF(cx - 10f, cy - 10f, cx - 2f, cy - 2f), 2f, 2f, p);
                c.drawRoundRect(new RectF(cx + 2f, cy - 10f, cx + 10f, cy - 2f), 2f, 2f, p);
                c.drawRoundRect(new RectF(cx - 10f, cy + 2f, cx - 2f, cy + 10f), 2f, 2f, p);
                c.drawRoundRect(new RectF(cx + 2f, cy + 2f, cx + 10f, cy + 10f), 2f, 2f, p);
                break;
            }
            case "shop": {
                p.setStyle(Paint.Style.STROKE);
                p.setStrokeWidth(3.6f);
                c.drawLine(cx - 10f, cy - 7f, cx + 10f, cy - 7f, p);
                c.drawLine(cx - 10f, cy, cx + 10f, cy, p);
                c.drawLine(cx - 10f, cy + 7f, cx + 10f, cy + 7f, p);
                break;
            }
            case "food": {
                p.setStyle(Paint.Style.STROKE);
                p.setStrokeWidth(3.2f);
                c.drawArc(new RectF(cx - 10f, cy - 4f, cx + 10f, cy + 11f), 0f, 180f, false, p);
                c.drawLine(cx - 6f, cy - 11f, cx - 6f, cy - 5f, p);
                c.drawLine(cx, cy - 12f, cx, cy - 5f, p);
                c.drawLine(cx + 6f, cy - 11f, cx + 6f, cy - 5f, p);
                break;
            }
            case "diamond": {
                Path path = new Path();
                path.moveTo(cx, cy - 12f);
                path.lineTo(cx + 11f, cy);
                path.lineTo(cx, cy + 12f);
                path.lineTo(cx - 11f, cy);
                path.close();
                c.drawPath(path, p);
                break;
            }
            case "transit": {
                c.drawRoundRect(new RectF(cx - 9f, cy - 11f, cx + 9f, cy + 9f), 4f, 4f, p);
                p.setColor(Color.parseColor(hexColor));
                c.drawRoundRect(new RectF(cx - 6f, cy - 7f, cx + 6f, cy + 1f), 2f, 2f, p);
                c.drawCircle(cx - 4.5f, cy + 5.5f, 1.8f, p);
                c.drawCircle(cx + 4.5f, cy + 5.5f, 1.8f, p);
                break;
            }
            case "fuel": {
                c.drawRoundRect(new RectF(cx - 9f, cy - 11f, cx + 5f, cy + 11f), 3f, 3f, p);
                p.setColor(Color.parseColor(hexColor));
                c.drawRect(new RectF(cx - 6f, cy - 7f, cx + 2f, cy - 1f), p);
                p.setColor(Color.parseColor("#0b1210"));
                p.setStyle(Paint.Style.STROKE);
                p.setStrokeWidth(3f);
                c.drawLine(cx + 5f, cy - 4f, cx + 10f, cy + 1f, p);
                c.drawLine(cx + 10f, cy + 1f, cx + 10f, cy + 8f, p);
                break;
            }
            case "star": {
                Path path = new Path();
                path.moveTo(cx, cy - 13f);
                path.lineTo(cx + 4f, cy - 4f);
                path.lineTo(cx + 13f, cy);
                path.lineTo(cx + 4f, cy + 4f);
                path.lineTo(cx, cy + 13f);
                path.lineTo(cx - 4f, cy + 4f);
                path.lineTo(cx - 13f, cy);
                path.lineTo(cx - 4f, cy - 4f);
                path.close();
                c.drawPath(path, p);
                break;
            }
            case "camera": {
                c.drawRoundRect(new RectF(cx - 12f, cy - 7f, cx + 5f, cy + 7f), 3f, 3f, p);
                Path lens = new Path();
                lens.moveTo(cx + 5f, cy - 3f);
                lens.lineTo(cx + 13f, cy - 7f);
                lens.lineTo(cx + 13f, cy + 7f);
                lens.lineTo(cx + 5f, cy + 3f);
                lens.close();
                c.drawPath(lens, p);
                p.setColor(Color.parseColor(hexColor));
                c.drawCircle(cx - 3.5f, cy, 3f, p);
                break;
            }
            case "alert": {
                c.drawRoundRect(new RectF(cx - 3.2f, cy - 12f, cx + 3.2f, cy + 3.5f), 3f, 3f, p);
                c.drawCircle(cx, cy + 9.5f, 3.2f, p);
                break;
            }
            default: {
                c.drawCircle(cx, cy, 6f, p);
                break;
            }
        }
        return bmp;
    }

    private void pushAllCachedData() {
        setGeoJsonData(SRC_ALT, lastAltGeoJson);
        setGeoJsonData(SRC_ROUTE, lastRouteGeoJson);
        setGeoJsonData(SRC_ROUTE_SEGS, lastRouteSegsGeoJson);
        setGeoJsonData(SRC_TRAFFIC, lastTrafficGeoJson);
        setGeoJsonData(SRC_TRANSIT, lastTransitGeoJson);
        setGeoJsonData(SRC_WALK, lastWalkGeoJson);
        setGeoJsonData(SRC_HAZARDS, lastHazardsGeoJson);
        setGeoJsonData(SRC_COMMUNITY, lastCommunityGeoJson);
        setGeoJsonData(SRC_CAMERAS, lastCamerasGeoJson);
        setGeoJsonData(SRC_VIAS, lastViasGeoJson);
        setGeoJsonData(SRC_PINS, lastPinsGeoJson);
        setGeoJsonData(SRC_ENDPOINTS, lastEndpointsGeoJson);
        setGeoJsonData(SRC_USER, lastUserGeoJson);
        setGeoJsonData(SRC_NAV_ARROW, lastNavArrowGeoJson);
    }

    void setGeoJsonData(String layerName, String geoJson) {
        if (!isSupported()) return;
        String safeJson = (geoJson == null || geoJson.trim().isEmpty()) ? EMPTY_FC : geoJson;
        switch (layerName) {
            case SRC_ALT: lastAltGeoJson = safeJson; break;
            case SRC_ROUTE: lastRouteGeoJson = safeJson; break;
            case SRC_ROUTE_SEGS: lastRouteSegsGeoJson = safeJson; break;
            case SRC_TRAFFIC: lastTrafficGeoJson = safeJson; break;
            case SRC_TRANSIT: lastTransitGeoJson = safeJson; break;
            case SRC_WALK: lastWalkGeoJson = safeJson; break;
            case SRC_HAZARDS: lastHazardsGeoJson = safeJson; break;
            case SRC_COMMUNITY: lastCommunityGeoJson = safeJson; break;
            case SRC_CAMERAS: lastCamerasGeoJson = safeJson; break;
            case SRC_VIAS: lastViasGeoJson = safeJson; break;
            case SRC_PINS: lastPinsGeoJson = safeJson; break;
            case SRC_ENDPOINTS: lastEndpointsGeoJson = safeJson; break;
            case SRC_USER: lastUserGeoJson = safeJson; break;
            case SRC_NAV_ARROW: lastNavArrowGeoJson = safeJson; break;
            default: return;
        }
        if (!styleLoaded || activeStyle == null) return;
        try {
            GeoJsonSource src = activeStyle.getSourceAs(layerName);
            if (src != null) src.setGeoJson(safeJson);
        } catch (Throwable ignored) {}
    }

    void setCamera(double lng, double lat, double zoom, double bearing, double pitch, boolean animate) {
        pendingLng = lng;
        pendingLat = lat;
        pendingZoom = zoom;
        pendingBearing = bearing;
        pendingPitch = pitch;
        hasPendingCamera = true;
        if (!isSupported() || mapLibreMap == null) return;
        try {
            CameraPosition pos = new CameraPosition.Builder()
                    .target(new LatLng(lat, lng))
                    .zoom(zoom)
                    .bearing(bearing)
                    .tilt(pitch)
                    .build();
            if (animate) {
                mapLibreMap.animateCamera(CameraUpdateFactory.newCameraPosition(pos), 450);
            } else {
                mapLibreMap.moveCamera(CameraUpdateFactory.newCameraPosition(pos));
            }
        } catch (Throwable ignored) {}
    }

    void setTiltEnabled(boolean allowTilt) {
        if (!isSupported() || mapLibreMap == null) return;
        try {
            // Always allow two-finger rotation (bearing/angle) on every device
            mapLibreMap.getUiSettings().setRotateGesturesEnabled(true);
            mapLibreMap.getUiSettings().setTiltGesturesEnabled(allowTilt);
            if (!allowTilt && mapLibreMap.getCameraPosition().tilt > 0.1) {
                CameraPosition flat = new CameraPosition.Builder(mapLibreMap.getCameraPosition())
                        .tilt(0).build();
                mapLibreMap.animateCamera(CameraUpdateFactory.newCameraPosition(flat), 250);
            }
        } catch (Throwable ignored) {}
    }

    void fitBounds(double west, double south, double east, double north,
                   int padLeftDp, int padTopDp, int padRightDp, int padBottomDp) {
        if (!isSupported() || mapLibreMap == null) return;
        try {
            LatLngBounds bounds = new LatLngBounds.Builder()
                    .include(new LatLng(south, west))
                    .include(new LatLng(north, east))
                    .build();
            mapLibreMap.animateCamera(
                    CameraUpdateFactory.newLatLngBounds(
                            bounds,
                            Math.round(padLeftDp * density),
                            Math.round(padTopDp * density),
                            Math.round(padRightDp * density),
                            Math.round(padBottomDp * density)
                    ),
                    520
            );
        } catch (Throwable ignored) {}
    }

    void zoomBy(double delta) {
        if (!isSupported() || mapLibreMap == null) return;
        try {
            CameraPosition cur = mapLibreMap.getCameraPosition();
            if (cur == null) return;
            double nextZoom = Math.max(2.0, Math.min(20.5, cur.zoom + delta));
            CameraPosition next = new CameraPosition.Builder(cur).zoom(nextZoom).build();
            mapLibreMap.animateCamera(CameraUpdateFactory.newCameraPosition(next), 220);
        } catch (Throwable ignored) {}
    }

    void resetNorth() {
        if (!isSupported() || mapLibreMap == null) return;
        try {
            CameraPosition cur = mapLibreMap.getCameraPosition();
            if (cur == null) return;
            CameraPosition next = new CameraPosition.Builder(cur).bearing(0).tilt(0).build();
            mapLibreMap.animateCamera(CameraUpdateFactory.newCameraPosition(next), 320);
        } catch (Throwable ignored) {}
    }

    void updateUiRectsJson(String rectsJson) {
        List<RectF> next = new ArrayList<>();
        if (rectsJson != null && !rectsJson.isEmpty()) {
            try {
                // JS reports CSS px relative to WebView; shift by WebView's screen location
                int[] loc = new int[2];
                webView.getLocationOnScreen(loc);
                JSONArray arr = new JSONArray(rectsJson);
                for (int i = 0; i < arr.length(); i++) {
                    JSONObject o = arr.optJSONObject(i);
                    if (o == null) continue;
                    float l = loc[0] + (float) o.optDouble("l", 0) * density;
                    float t = loc[1] + (float) o.optDouble("t", 0) * density;
                    float r = loc[0] + (float) o.optDouble("r", 0) * density;
                    float b = loc[1] + (float) o.optDouble("b", 0) * density;
                    if (r > l && b > t) next.add(new RectF(l, t, r, b));
                }
            } catch (Throwable ignored) {}
        }
        uiRectsPx.clear();
        uiRectsPx.addAll(next);
    }

    boolean shouldRouteTouchToNative(MotionEvent ev) {
        if (!isEnabled() || ev == null) return false;
        float x = ev.getRawX();
        float y = ev.getRawY();
        for (RectF rect : uiRectsPx) {
            if (rect.contains(x, y)) return false;
        }
        return true;
    }

    boolean dispatchTouchEvent(MotionEvent ev) {
        if (mapView == null || !isEnabled()) return false;
        return mapView.dispatchTouchEvent(ev);
    }

    private void evalJs(String script) {
        mainHandler.post(() -> {
            if (webView != null) {
                try {
                    webView.evaluateJavascript(script, null);
                } catch (Throwable ignored) {}
            }
        });
    }

    void onStart() { if (mapView != null) try { mapView.onStart(); } catch (Throwable ignored) {} }
    void onResume() { if (mapView != null) try { mapView.onResume(); } catch (Throwable ignored) {} }
    void onPause() { if (mapView != null) try { mapView.onPause(); } catch (Throwable ignored) {} }
    void onStop() { if (mapView != null) try { mapView.onStop(); } catch (Throwable ignored) {} }
    void onLowMemory() { if (mapView != null) try { mapView.onLowMemory(); } catch (Throwable ignored) {} }
    void onSaveInstanceState(@Nullable Bundle out) {
        if (mapView != null && out != null) try { mapView.onSaveInstanceState(out); } catch (Throwable ignored) {}
    }
    void onDestroy() {
        if (mapView != null) {
            try { mapView.onDestroy(); } catch (Throwable ignored) {}
            mapView = null;
        }
        mapLibreMap = null;
        activeStyle = null;
    }
}
