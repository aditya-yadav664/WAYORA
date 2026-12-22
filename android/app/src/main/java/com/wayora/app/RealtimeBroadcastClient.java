package com.wayora.app;

import android.os.Handler;
import android.os.Looper;
import android.util.Log;

import androidx.annotation.NonNull;

import org.json.JSONObject;

import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;

import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.Response;
import okhttp3.WebSocket;
import okhttp3.WebSocketListener;

/**
 * Shared lightweight Supabase Realtime Broadcast WebSocket client used by
 * DistressStreamService (SOS video/audio/GPS) and NavigationTrackingService (background GPS).
 */
public final class RealtimeBroadcastClient {
    public interface MessageListener {
        void onBroadcast(String eventName, JSONObject payload);
    }

    private static final String TAG = "WayoraRealtime";
    private static OkHttpClient sharedHttpClient;

    private final Handler handler = new Handler(Looper.getMainLooper());
    private final AtomicBoolean active = new AtomicBoolean(false);
    private final AtomicInteger refSeq = new AtomicInteger(1);

    private WebSocket socket;
    private volatile boolean ready;
    private volatile MessageListener messageListener;
    private String wsUrl = "";
    private String topic = "";
    private Runnable heartbeatRunnable;

    public void setMessageListener(MessageListener listener) {
        this.messageListener = listener;
    }

    private static synchronized OkHttpClient client() {
        if (sharedHttpClient == null) {
            sharedHttpClient = new OkHttpClient.Builder()
                    .pingInterval(25, TimeUnit.SECONDS)
                    .connectTimeout(8, TimeUnit.SECONDS)
                    .readTimeout(0, TimeUnit.MILLISECONDS)
                    .build();
        }
        return sharedHttpClient;
    }

    public synchronized void connect(String supabaseUrl, String supabaseKey, String channelTopic) {
        if (supabaseUrl == null || supabaseUrl.trim().isEmpty()
                || supabaseKey == null || supabaseKey.trim().isEmpty()
                || channelTopic == null || channelTopic.trim().isEmpty()) {
            return;
        }
        String cleanHttp = supabaseUrl.trim().replaceAll("/+$", "");
        String wsBase = cleanHttp.startsWith("https://")
                ? "wss://" + cleanHttp.substring(8)
                : cleanHttp.startsWith("http://")
                ? "ws://" + cleanHttp.substring(7)
                : "wss://" + cleanHttp;
        String nextUrl = wsBase + "/realtime/v1/websocket?apikey=" + supabaseKey.trim() + "&vsn=1.0.0";
        String nextTopic = channelTopic.startsWith("realtime:") ? channelTopic : "realtime:" + channelTopic;

        if (active.get() && nextUrl.equals(wsUrl) && nextTopic.equals(topic) && socket != null) {
            return;
        }
        wsUrl = nextUrl;
        topic = nextTopic;
        active.set(true);
        openSocket();
    }

    private void openSocket() {
        ready = false;
        if (socket != null) {
            try { socket.close(1000, "reconnect"); } catch (Throwable ignored) {}
            socket = null;
        }
        Request req = new Request.Builder().url(wsUrl).build();
        socket = client().newWebSocket(req, new WebSocketListener() {
            @Override
            public void onOpen(@NonNull WebSocket ws, @NonNull Response response) {
                try {
                    JSONObject join = new JSONObject();
                    join.put("topic", topic);
                    join.put("event", "phx_join");
                    join.put("ref", String.valueOf(refSeq.getAndIncrement()));
                    join.put("payload", new JSONObject().put("config",
                            new JSONObject().put("broadcast", new JSONObject().put("self", false))));
                    ws.send(join.toString());
                    ready = true;
                    scheduleHeartbeat();
                } catch (Throwable t) {
                    Log.w(TAG, "Realtime join error", t);
                }
            }

            @Override
            public void onMessage(@NonNull WebSocket ws, @NonNull String text) {
                MessageListener listener = messageListener;
                if (listener == null) return;
                try {
                    JSONObject envelope = new JSONObject(text);
                    if (!"broadcast".equals(envelope.optString("event"))) return;
                    JSONObject wrapper = envelope.optJSONObject("payload");
                    if (wrapper == null) return;
                    String eventName = wrapper.optString("event", "");
                    JSONObject payload = wrapper.optJSONObject("payload");
                    if (!eventName.isEmpty() && payload != null) {
                        handler.post(() -> listener.onBroadcast(eventName, payload));
                    }
                } catch (Throwable ignored) {}
            }

            @Override
            public void onFailure(@NonNull WebSocket ws, @NonNull Throwable t, Response response) {
                ready = false;
                if (active.get()) {
                    handler.postDelayed(() -> {
                        if (active.get()) openSocket();
                    }, 3500L);
                }
            }

            @Override
            public void onClosed(@NonNull WebSocket ws, int code, @NonNull String reason) {
                ready = false;
            }
        });
    }

    private void scheduleHeartbeat() {
        if (heartbeatRunnable != null) handler.removeCallbacks(heartbeatRunnable);
        heartbeatRunnable = new Runnable() {
            @Override
            public void run() {
                if (!active.get()) return;
                WebSocket ws = socket;
                if (ws != null && ready) {
                    try {
                        JSONObject hb = new JSONObject();
                        hb.put("topic", "phoenix");
                        hb.put("event", "heartbeat");
                        hb.put("payload", new JSONObject());
                        hb.put("ref", String.valueOf(refSeq.getAndIncrement()));
                        ws.send(hb.toString());
                    } catch (Throwable ignored) {}
                }
                handler.postDelayed(this, 25000L);
            }
        };
        handler.postDelayed(heartbeatRunnable, 25000L);
    }

    public boolean isReady() {
        return ready;
    }

    public void sendBroadcast(String eventName, JSONObject payload) {
        WebSocket ws = socket;
        if (ws == null || !ready || payload == null) return;
        try {
            JSONObject envelope = new JSONObject();
            envelope.put("topic", topic);
            envelope.put("event", "broadcast");
            envelope.put("ref", String.valueOf(refSeq.getAndIncrement()));
            envelope.put("payload", new JSONObject()
                    .put("type", "broadcast")
                    .put("event", eventName)
                    .put("payload", payload));
            ws.send(envelope.toString());
        } catch (Throwable ignored) {}
    }

    public synchronized void disconnect() {
        active.set(false);
        ready = false;
        if (heartbeatRunnable != null) handler.removeCallbacks(heartbeatRunnable);
        handler.removeCallbacksAndMessages(null);
        if (socket != null) {
            try { socket.close(1000, "disconnect"); } catch (Throwable ignored) {}
            socket = null;
        }
    }
}
