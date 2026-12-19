package com.wayora.app;

import android.app.Service;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.PixelFormat;
import android.graphics.drawable.GradientDrawable;
import android.os.Build;
import android.os.IBinder;
import android.provider.Settings;
import android.text.TextUtils;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.WindowManager;
import android.widget.LinearLayout;
import android.widget.TextView;

/**
 * Compact draggable floating WAYORA Companion overlay displayed over Google Maps
 * during active navigation (opt-in via Settings -> Maps Companion).
 */
public class WayoraCompanionOverlayService extends Service {

    public static final String ACTION_UPDATE = "com.wayora.app.COMPANION_UPDATE";
    public static final String ACTION_HIDE = "com.wayora.app.COMPANION_HIDE";
    public static final String EXTRA_TITLE = "title";
    public static final String EXTRA_DETAIL = "detail";

    private WindowManager windowManager;
    private View overlayView;
    private WindowManager.LayoutParams layoutParams;
    private TextView titleView;
    private TextView detailView;

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent != null && ACTION_HIDE.equals(intent.getAction())) {
            removeOverlay();
            stopSelf();
            return START_NOT_STICKY;
        }
        if (!Settings.canDrawOverlays(this)) {
            removeOverlay();
            stopSelf();
            return START_NOT_STICKY;
        }

        ensureOverlay();
        if (intent != null) {
            String title = intent.getStringExtra(EXTRA_TITLE);
            String detail = intent.getStringExtra(EXTRA_DETAIL);
            if (titleView != null) {
                titleView.setText(!TextUtils.isEmpty(title) ? title : "Google Maps Active");
            }
            if (detailView != null) {
                detailView.setText(!TextUtils.isEmpty(detail)
                        ? detail + " · WAYORA SafeTrack Ready"
                        : "WAYORA SafeTrack & Wavy Ready");
            }
        }
        return START_STICKY;
    }

    private int dp(int v) {
        return Math.round(TypedValue.applyDimension(
                TypedValue.COMPLEX_UNIT_DIP, v, getResources().getDisplayMetrics()));
    }

    private void ensureOverlay() {
        if (overlayView != null) return;
        windowManager = (WindowManager) getSystemService(WINDOW_SERVICE);
        if (windowManager == null) return;

        int overlayType = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                ? WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
                : WindowManager.LayoutParams.TYPE_PHONE;

        layoutParams = new WindowManager.LayoutParams(
                WindowManager.LayoutParams.WRAP_CONTENT,
                WindowManager.LayoutParams.WRAP_CONTENT,
                overlayType,
                WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE
                        | WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
                PixelFormat.TRANSLUCENT);
        layoutParams.gravity = Gravity.TOP | Gravity.START;
        layoutParams.x = dp(12);
        layoutParams.y = dp(92);

        LinearLayout card = new LinearLayout(this);
        card.setOrientation(LinearLayout.VERTICAL);
        card.setPadding(dp(12), dp(9), dp(12), dp(9));
        GradientDrawable bg = new GradientDrawable();
        bg.setColor(Color.parseColor("#E80D1619"));
        bg.setCornerRadius(dp(14));
        bg.setStroke(dp(1), Color.parseColor("#80C5F36A"));
        card.setBackground(bg);

        LinearLayout topRow = new LinearLayout(this);
        topRow.setOrientation(LinearLayout.HORIZONTAL);
        topRow.setGravity(Gravity.CENTER_VERTICAL);

        TextView badge = new TextView(this);
        badge.setText("WAYORA COMPANION");
        badge.setTextColor(Color.parseColor("#C5F36A"));
        badge.setTextSize(TypedValue.COMPLEX_UNIT_SP, 10);
        badge.setPadding(0, 0, dp(10), 0);
        topRow.addView(badge);

        TextView openBtn = new TextView(this);
        openBtn.setText("Open");
        openBtn.setTextColor(Color.parseColor("#0B140D"));
        openBtn.setTextSize(TypedValue.COMPLEX_UNIT_SP, 10);
        openBtn.setPadding(dp(8), dp(2), dp(8), dp(2));
        GradientDrawable openBg = new GradientDrawable();
        openBg.setColor(Color.parseColor("#C5F36A"));
        openBg.setCornerRadius(dp(99));
        openBtn.setBackground(openBg);
        openBtn.setOnClickListener(v -> {
            Intent launch = new Intent(this, WayoraActivity.class);
            launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
            launch.putExtra("open_path", "/explore");
            startActivity(launch);
        });
        topRow.addView(openBtn);

        TextView closeBtn = new TextView(this);
        closeBtn.setText("  ✕");
        closeBtn.setTextColor(Color.parseColor("#94A3B8"));
        closeBtn.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
        closeBtn.setPadding(dp(6), 0, dp(2), 0);
        closeBtn.setOnClickListener(v -> {
            removeOverlay();
            stopSelf();
        });
        topRow.addView(closeBtn);
        card.addView(topRow);

        titleView = new TextView(this);
        titleView.setText("Google Maps Active");
        titleView.setTextColor(Color.parseColor("#F8FAFC"));
        titleView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
        titleView.setMaxWidth(dp(230));
        titleView.setSingleLine(true);
        titleView.setEllipsize(TextUtils.TruncateAt.END);
        titleView.setPadding(0, dp(3), 0, 0);
        card.addView(titleView);

        detailView = new TextView(this);
        detailView.setText("WAYORA SafeTrack Ready");
        detailView.setTextColor(Color.parseColor("#A7F3D0"));
        detailView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 10.5f);
        detailView.setMaxWidth(dp(230));
        detailView.setSingleLine(true);
        detailView.setEllipsize(TextUtils.TruncateAt.END);
        card.addView(detailView);

        card.setOnTouchListener(new View.OnTouchListener() {
            private int startX, startY;
            private float touchX, touchY;

            @Override
            public boolean onTouch(View v, MotionEvent event) {
                switch (event.getAction()) {
                    case MotionEvent.ACTION_DOWN:
                        startX = layoutParams.x;
                        startY = layoutParams.y;
                        touchX = event.getRawX();
                        touchY = event.getRawY();
                        return true;
                    case MotionEvent.ACTION_MOVE:
                        layoutParams.x = startX + Math.round(event.getRawX() - touchX);
                        layoutParams.y = startY + Math.round(event.getRawY() - touchY);
                        if (windowManager != null && overlayView != null) {
                            windowManager.updateViewLayout(overlayView, layoutParams);
                        }
                        return true;
                    default:
                        return false;
                }
            }
        });

        overlayView = card;
        windowManager.addView(overlayView, layoutParams);
    }

    private void removeOverlay() {
        if (windowManager != null && overlayView != null) {
            try {
                windowManager.removeView(overlayView);
            } catch (Exception ignored) {
            }
            overlayView = null;
        }
    }

    @Override
    public void onDestroy() {
        removeOverlay();
        super.onDestroy();
    }
}
