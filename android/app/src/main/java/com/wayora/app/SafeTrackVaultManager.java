package com.wayora.app;

import android.content.Context;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import android.util.Log;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.util.HashSet;
import java.util.Set;

import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/**
 * Manages SafeTrack offline continuity, local encrypted Incident Timeline Vault,
 * deduplicated event queueing, and Android Keystore AES-256-GCM key protection.
 * Strictly zero SMS and zero covert capture functionality.
 */
public final class SafeTrackVaultManager {
    private static final String TAG = "WayoraVault";
    private static final String KEY_ALIAS = "WayoraIncidentVaultAesKey";
    private static final String ANDROID_KEYSTORE = "AndroidKeyStore";
    private static final String TRANSFORMATION = "AES/GCM/NoPadding";
    private static final String QUEUE_FILE = "safetrack_offline_queue.json";
    private static final String VAULT_FILE = "safetrack_vault_entries.json";
    private static final String ROUTE_FILE = "safetrack_active_route.json";

    public interface ConnectivityListener {
        void onConnectivityChanged(boolean online);
    }

    private final Context appContext;
    private final Object lock = new Object();
    private ConnectivityManager.NetworkCallback networkCallback;

    public SafeTrackVaultManager(Context context) {
        this.appContext = context.getApplicationContext();
    }

    public boolean isOnline() {
        ConnectivityManager cm = (ConnectivityManager) appContext.getSystemService(Context.CONNECTIVITY_SERVICE);
        if (cm == null) return false;
        Network active = cm.getActiveNetwork();
        if (active == null) return false;
        NetworkCapabilities caps = cm.getNetworkCapabilities(active);
        return caps != null && caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET);
    }

    public void registerConnectivityMonitor(ConnectivityListener listener) {
        ConnectivityManager cm = (ConnectivityManager) appContext.getSystemService(Context.CONNECTIVITY_SERVICE);
        if (cm == null || networkCallback != null) return;
        networkCallback = new ConnectivityManager.NetworkCallback() {
            @Override
            public void onAvailable(Network network) {
                if (listener != null) listener.onConnectivityChanged(true);
            }

            @Override
            public void onLost(Network network) {
                if (listener != null) listener.onConnectivityChanged(isOnline());
            }
        };
        try {
            cm.registerDefaultNetworkCallback(networkCallback);
        } catch (RuntimeException failure) {
            Log.w(TAG, "Could not register network callback.", failure);
        }
    }

    public void unregisterConnectivityMonitor() {
        ConnectivityManager cm = (ConnectivityManager) appContext.getSystemService(Context.CONNECTIVITY_SERVICE);
        if (cm != null && networkCallback != null) {
            try {
                cm.unregisterNetworkCallback(networkCallback);
            } catch (RuntimeException ignored) {
            }
            networkCallback = null;
        }
    }

    private SecretKey getOrCreateKey() throws Exception {
        KeyStore ks = KeyStore.getInstance(ANDROID_KEYSTORE);
        ks.load(null);
        if (ks.containsAlias(KEY_ALIAS)) {
            KeyStore.Entry entry = ks.getEntry(KEY_ALIAS, null);
            if (entry instanceof KeyStore.SecretKeyEntry) {
                return ((KeyStore.SecretKeyEntry) entry).getSecretKey();
            }
        }
        KeyGenerator keyGen = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, ANDROID_KEYSTORE);
        keyGen.init(
                new KeyGenParameterSpec.Builder(
                        KEY_ALIAS,
                        KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT
                )
                        .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                        .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                        .setKeySize(256)
                        .build()
        );
        return keyGen.generateKey();
    }

    public String encryptString(String plaintext) {
        if (plaintext == null) return "";
        try {
            SecretKey key = getOrCreateKey();
            Cipher cipher = Cipher.getInstance(TRANSFORMATION);
            cipher.init(Cipher.ENCRYPT_MODE, key);
            byte[] iv = cipher.getIV();
            byte[] encrypted = cipher.doFinal(plaintext.getBytes(StandardCharsets.UTF_8));
            return Base64.encodeToString(iv, Base64.NO_WRAP)
                    + ":"
                    + Base64.encodeToString(encrypted, Base64.NO_WRAP);
        } catch (Exception e) {
            Log.e(TAG, "Keystore encryption failed.", e);
            return "";
        }
    }

    public String decryptString(String token) {
        if (token == null || !token.contains(":")) return "";
        try {
            String[] parts = token.split(":", 2);
            byte[] iv = Base64.decode(parts[0], Base64.NO_WRAP);
            byte[] cipherBytes = Base64.decode(parts[1], Base64.NO_WRAP);
            SecretKey key = getOrCreateKey();
            Cipher cipher = Cipher.getInstance(TRANSFORMATION);
            cipher.init(Cipher.DECRYPT_MODE, key, new GCMParameterSpec(128, iv));
            byte[] plain = cipher.doFinal(cipherBytes);
            return new String(plain, StandardCharsets.UTF_8);
        } catch (Exception e) {
            Log.w(TAG, "Keystore decryption failed.", e);
            return "";
        }
    }

    public void savePlannedRoute(String routeJson) {
        synchronized (lock) {
            writeTextFile(ROUTE_FILE, routeJson == null ? "" : routeJson);
        }
    }

    public String loadPlannedRoute() {
        synchronized (lock) {
            return readTextFile(ROUTE_FILE);
        }
    }

    /** Enqueues a SafeTrack/GPS event locally with duplicate ID prevention. */
    public int queueEvent(String eventJson) {
        synchronized (lock) {
            try {
                JSONObject incoming = new JSONObject(eventJson);
                String cid = incoming.optString("clientEventId", "");
                JSONArray queue = readJsonArray(QUEUE_FILE);
                if (!cid.isEmpty()) {
                    for (int i = 0; i < queue.length(); i++) {
                        JSONObject existing = queue.optJSONObject(i);
                        if (existing != null && cid.equals(existing.optString("clientEventId", ""))) {
                            return queue.length();
                        }
                    }
                }
                queue.put(incoming);
                // Cap local offline ring buffer cleanly at 2500 items
                while (queue.length() > 2500) {
                    queue.remove(0);
                }
                writeTextFile(QUEUE_FILE, queue.toString());
                return queue.length();
            } catch (JSONException e) {
                Log.w(TAG, "Ignoring malformed queued event.", e);
                return getQueueCount();
            }
        }
    }

    public String getQueuedEventsJson() {
        synchronized (lock) {
            return readJsonArray(QUEUE_FILE).toString();
        }
    }

    public int getQueueCount() {
        synchronized (lock) {
            return readJsonArray(QUEUE_FILE).length();
        }
    }

    /** Marks uploaded clientEventIds as synced by removing them from the offline queue. */
    public int acknowledgeSyncedEvents(String idsJsonArray) {
        synchronized (lock) {
            try {
                JSONArray ack = new JSONArray(idsJsonArray);
                Set<String> ackSet = new HashSet<>();
                for (int i = 0; i < ack.length(); i++) {
                    ackSet.add(ack.optString(i, ""));
                }
                JSONArray queue = readJsonArray(QUEUE_FILE);
                JSONArray remaining = new JSONArray();
                for (int i = 0; i < queue.length(); i++) {
                    JSONObject item = queue.optJSONObject(i);
                    if (item == null) continue;
                    if (!ackSet.contains(item.optString("clientEventId", ""))) {
                        remaining.put(item);
                    }
                }
                writeTextFile(QUEUE_FILE, remaining.toString());
                return remaining.length();
            } catch (JSONException e) {
                return getQueueCount();
            }
        }
    }

    /** Stores an encrypted sensitive timeline vault entry protected by Android Keystore. */
    public boolean appendVaultEntry(String entryJson, int retentionDays) {
        synchronized (lock) {
            try {
                JSONObject entry = new JSONObject(entryJson);
                String cid = entry.optString("clientEventId", "");
                String sensitive = entry.optString("sensitiveJson", "{}");
                long occurredMs = entry.optLong("occurredAtMs", System.currentTimeMillis());
                int safeRetention = Math.max(1, Math.min(365, retentionDays));
                long expiresAtMs = occurredMs + (long) safeRetention * 86_400_000L;

                JSONArray existing = purgeExpiredArray(readJsonArray(VAULT_FILE), System.currentTimeMillis());
                for (int i = 0; i < existing.length(); i++) {
                    JSONObject item = existing.optJSONObject(i);
                    if (item != null && !cid.isEmpty() && cid.equals(item.optString("clientEventId", ""))) {
                        return true; // already recorded
                    }
                }

                JSONObject stored = new JSONObject();
                stored.put("clientEventId", cid);
                stored.put("journeyId", entry.optString("journeyId", ""));
                stored.put("eventType", entry.optString("eventType", "gps_update"));
                stored.put("summaryPublic", entry.optString("summaryPublic", ""));
                stored.put("occurredAtMs", occurredMs);
                stored.put("expiresAtMs", expiresAtMs);
                stored.put("encryptedBlob", encryptString(sensitive));
                existing.put(stored);

                writeTextFile(VAULT_FILE, existing.toString());
                return true;
            } catch (Exception e) {
                Log.w(TAG, "Failed to write encrypted vault entry.", e);
                return false;
            }
        }
    }

    public String listVaultEntries(boolean decryptForExport) {
        synchronized (lock) {
            long now = System.currentTimeMillis();
            JSONArray raw = purgeExpiredArray(readJsonArray(VAULT_FILE), now);
            writeTextFile(VAULT_FILE, raw.toString());
            if (!decryptForExport) return raw.toString();

            JSONArray exported = new JSONArray();
            for (int i = 0; i < raw.length(); i++) {
                JSONObject obj = raw.optJSONObject(i);
                if (obj == null) continue;
                try {
                    JSONObject copy = new JSONObject(obj.toString());
                    String encrypted = copy.optString("encryptedBlob", "");
                    copy.put("decryptedPayload", decryptString(encrypted));
                    exported.put(copy);
                } catch (JSONException ignored) {
                }
            }
            return exported.toString();
        }
    }

    public int purgeExpiredVault(long nowMs) {
        synchronized (lock) {
            JSONArray current = readJsonArray(VAULT_FILE);
            JSONArray kept = purgeExpiredArray(current, nowMs);
            int removed = Math.max(0, current.length() - kept.length());
            if (removed > 0) writeTextFile(VAULT_FILE, kept.toString());
            return removed;
        }
    }

    public void clearAllVaultEntries() {
        synchronized (lock) {
            writeTextFile(VAULT_FILE, "[]");
        }
    }

    private JSONArray purgeExpiredArray(JSONArray arr, long nowMs) {
        JSONArray kept = new JSONArray();
        for (int i = 0; i < arr.length(); i++) {
            JSONObject obj = arr.optJSONObject(i);
            if (obj == null) continue;
            long exp = obj.optLong("expiresAtMs", Long.MAX_VALUE);
            if (exp > nowMs) kept.put(obj);
        }
        return kept;
    }

    private JSONArray readJsonArray(String filename) {
        String text = readTextFile(filename);
        if (text.isEmpty()) return new JSONArray();
        try {
            return new JSONArray(text);
        } catch (JSONException e) {
            return new JSONArray();
        }
    }

    private String readTextFile(String filename) {
        File file = new File(appContext.getFilesDir(), filename);
        if (!file.exists()) return "";
        StringBuilder sb = new StringBuilder();
        try (BufferedReader reader = new BufferedReader(
                new InputStreamReader(new FileInputStream(file), StandardCharsets.UTF_8))) {
            String line;
            while ((line = reader.readLine()) != null) sb.append(line);
            return sb.toString();
        } catch (Exception e) {
            Log.w(TAG, "Error reading " + filename, e);
            return "";
        }
    }

    private void writeTextFile(String filename, String content) {
        File file = new File(appContext.getFilesDir(), filename);
        try (FileOutputStream fos = new FileOutputStream(file, false)) {
            fos.write(content.getBytes(StandardCharsets.UTF_8));
        } catch (Exception e) {
            Log.w(TAG, "Error writing " + filename, e);
        }
    }
}
