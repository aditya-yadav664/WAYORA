package com.wayora.app;

import android.app.Notification;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Bundle;
import android.provider.Settings;
import android.service.notification.NotificationListenerService;
import android.service.notification.StatusBarNotification;
import android.text.TextUtils;

/**
 * Listens exclusively to Google Maps ongoing navigation notifications when the user
 * opts into Google Maps Companion Mode, updating the floating WAYORA overlay.
 */
public class WayoraMapsNotificationListener extends NotificationListenerService {

    private static final String GMAPS_PACKAGE = "com.google.android.apps.maps";
    private static final String PREFS_NAME = "wayora_prefs";
    private static final String KEY_COMPANION_ENABLED = "maps_companion_enabled";

    @Override
    public void onNotificationPosted(StatusBarNotification sbn) {
        if (sbn == null || !GMAPS_PACKAGE.equals(sbn.getPackageName())) return;
        SharedPreferences prefs = getSharedPreferences(PREFS_NAME, MODE_PRIVATE);
        if (!prefs.getBoolean(KEY_COMPANION_ENABLED, false)) return;
        if (!Settings.canDrawOverlays(this)) return;

        Notification notif = sbn.getNotification();
        if (notif == null) return;

        Bundle extras = notif.extras;
        if (extras == null) return;
        CharSequence titleCs = extras.getCharSequence(Notification.EXTRA_TITLE);
        CharSequence textCs = extras.getCharSequence(Notification.EXTRA_TEXT);
        CharSequence subCs = extras.getCharSequence(Notification.EXTRA_SUB_TEXT);

        String title = titleCs != null ? titleCs.toString().trim() : "";
        String text = textCs != null ? textCs.toString().trim() : "";
        String sub = subCs != null ? subCs.toString().trim() : "";
        if (TextUtils.isEmpty(title) && TextUtils.isEmpty(text)) return;

        boolean isNavNotif = (notif.flags & Notification.FLAG_ONGOING_EVENT) != 0
                || Notification.CATEGORY_NAVIGATION.equals(notif.category)
                || text.matches(".*\\b(min|hr|km|m|ETA|arrival)\\b.*");
        if (!isNavNotif) return;

        Intent svc = new Intent(this, WayoraCompanionOverlayService.class);
        svc.setAction(WayoraCompanionOverlayService.ACTION_UPDATE);
        svc.putExtra(WayoraCompanionOverlayService.EXTRA_TITLE, title);
        svc.putExtra(WayoraCompanionOverlayService.EXTRA_DETAIL,
                !TextUtils.isEmpty(text) ? text : sub);
        startService(svc);
    }

    @Override
    public void onNotificationRemoved(StatusBarNotification sbn) {
        if (sbn == null || !GMAPS_PACKAGE.equals(sbn.getPackageName())) return;
        Notification notif = sbn.getNotification();
        if (notif == null) return;
        if ((notif.flags & Notification.FLAG_ONGOING_EVENT) == 0
                && !Notification.CATEGORY_NAVIGATION.equals(notif.category)) return;

        Intent svc = new Intent(this, WayoraCompanionOverlayService.class);
        svc.setAction(WayoraCompanionOverlayService.ACTION_HIDE);
        startService(svc);
    }
}
