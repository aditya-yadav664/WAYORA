package com.wayora.app;

import android.Manifest;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Build;
import android.util.Log;

import androidx.core.app.NotificationCompat;

/**
 * Re-arms the Hey Wayora / Wavy wake service on device boot when both the user's
 * closed-app background execution setting and Hey Wayora wake toggle are enabled.
 */
public class BootCompletedReceiver extends BroadcastReceiver {
    private static final String TAG = "WayoraBoot";
    private static final String CHANNEL_ID = "wayora_wake_rearm_v1";

    @Override
    public void onReceive(Context context, Intent intent) {
        if (intent == null || !Intent.ACTION_BOOT_COMPLETED.equals(intent.getAction())) return;
        if (!WayoraActivity.isBackgroundExecutionAllowed(context)
                || !WayoraWakeWordService.isWakeEnabledPref(context)) {
            return;
        }
        if (context.checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            return;
        }

        // Android 14+ prevents starting microphone foreground services directly from BOOT_COMPLETED;
        // attempt cleanly and fall back to a tap-to-rearm notification when OS restricts it.
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            try {
                Intent svc = new Intent(context, WayoraWakeWordService.class)
                        .setAction(WayoraWakeWordService.ACTION_START);
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    context.startForegroundService(svc);
                } else {
                    context.startService(svc);
                }
                return;
            } catch (Throwable t) {
                Log.w(TAG, "Direct wake start on boot blocked; falling back to notification", t);
            }
        }

        postRearmNotification(context);
    }

    private void postRearmNotification(Context context) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
                && context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            return;
        }
        NotificationManager nm = context.getSystemService(NotificationManager.class);
        if (nm == null) return;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel ch = new NotificationChannel(
                    CHANNEL_ID,
                    "Hey Wayora Re-arm",
                    NotificationManager.IMPORTANCE_DEFAULT
            );
            nm.createNotificationChannel(ch);
        }
        Intent launch = new Intent(context, WayoraActivity.class)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent pi = PendingIntent.getActivity(
                context,
                7112,
                launch,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
        NotificationCompat.Builder b = new NotificationCompat.Builder(context, CHANNEL_ID)
                .setSmallIcon(R.mipmap.ic_launcher)
                .setContentTitle("Re-arm Hey Wayora Assistant")
                .setContentText("Tap once after restart to resume listening for Wayora / Wavy.")
                .setAutoCancel(true)
                .setContentIntent(pi);
        nm.notify(7112, b.build());
    }
}
