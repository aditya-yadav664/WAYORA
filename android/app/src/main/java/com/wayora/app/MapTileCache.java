package com.wayora.app;

import android.content.Context;
import android.net.Uri;
import android.util.Log;
import android.util.LruCache;
import android.webkit.WebResourceResponse;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.Arrays;
import java.util.Comparator;
import java.util.HashMap;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Two-tier on-device cache for Geoapify map tiles, font glyphs, and sprites:
 * - L1: In-memory LRU byte cache (~6 MB cap) -> 0ms instant pan-back-and-forth
 * - L2: Persistent flash disk cache (45 MB cap, 14-day TTL) -> ~2ms cold/offline load
 * Disk pruning runs strictly on a single background thread so WebView never stalls.
 */
final class MapTileCache {
    private static final String TAG = "WayoraTileCache";
    private static final String DIR_NAME = "wayora_map_tiles";
    private static final long MAX_DISK_BYTES = 45L * 1024L * 1024L;
    private static final int MAX_MEM_BYTES = 6 * 1024 * 1024;
    private static final long TTL_MS = 14L * 24L * 60L * 60L * 1000L;
    private static final int MAX_SINGLE_FILE = 1536 * 1024;
    private static final ExecutorService BG_IO = Executors.newSingleThreadExecutor();
    private static long lastPruneAt;

    private static final class CachedEntry {
        final byte[] bytes;
        final String mime;
        final String encoding;
        CachedEntry(byte[] bytes, String mime, String encoding) {
            this.bytes = bytes;
            this.mime = mime;
            this.encoding = encoding;
        }
    }

    private static final LruCache<String, CachedEntry> MEM_CACHE =
            new LruCache<String, CachedEntry>(MAX_MEM_BYTES) {
                @Override
                protected int sizeOf(String key, CachedEntry value) {
                    return value == null || value.bytes == null ? 0 : value.bytes.length;
                }
            };

    private MapTileCache() {}

    static boolean isCacheableGeoapifyAsset(Uri uri) {
        if (uri == null) return false;
        String host = uri.getHost();
        if (host == null || !host.equalsIgnoreCase("maps.geoapify.com")) return false;
        String path = uri.getPath();
        if (path == null) return false;
        return path.startsWith("/v1/tile/")
                || path.startsWith("/v1/styles/osm-bright/sprite")
                || path.startsWith("/v1/fonts/")
                || path.contains("/fonts/")
                || path.endsWith(".pbf")
                || path.endsWith(".mvt");
    }

    private static WebResourceResponse buildResponse(CachedEntry entry) {
        Map<String, String> headers = new HashMap<>();
        headers.put("Access-Control-Allow-Origin", "*");
        headers.put("Cache-Control", "public, max-age=1209600");
        if (entry.encoding != null && !entry.encoding.isEmpty()) {
            headers.put("Content-Encoding", entry.encoding);
        }
        return new WebResourceResponse(
                entry.mime,
                "UTF-8",
                200,
                "OK",
                headers,
                new ByteArrayInputStream(entry.bytes)
        );
    }

    static WebResourceResponse fetchCached(Context context, Uri uri) {
        if (!isCacheableGeoapifyAsset(uri)) return null;
        try {
            String key = sha256(uri.toString());
            // L1: Instant RAM hit (0ms)
            CachedEntry memHit = MEM_CACHE.get(key);
            if (memHit != null) {
                return buildResponse(memHit);
            }

            File dir = new File(context.getCacheDir(), DIR_NAME);
            if (!dir.exists() && !dir.mkdirs()) return null;
            File file = new File(dir, key);
            String mime = guessMime(uri);
            long now = System.currentTimeMillis();

            // L2: Flash disk hit (~2ms) -> promote to L1 RAM cache
            if (file.exists() && file.length() > 0 && file.length() <= MAX_SINGLE_FILE
                    && (now - file.lastModified()) < TTL_MS) {
                byte[] diskBytes = readFileBytes(file);
                if (diskBytes != null && diskBytes.length > 0) {
                    CachedEntry entry = new CachedEntry(diskBytes, mime, null);
                    MEM_CACHE.put(key, entry);
                    return buildResponse(entry);
                }
            }

            // Network miss: fetch once, populate L1 synchronously, write L2 asynchronously
            HttpURLConnection conn = (HttpURLConnection) new URL(uri.toString()).openConnection();
            conn.setConnectTimeout(6000);
            conn.setReadTimeout(10000);
            conn.setRequestMethod("GET");
            conn.setRequestProperty("Accept-Encoding", "identity");
            int code = conn.getResponseCode();
            if (code != 200) {
                conn.disconnect();
                return null;
            }
            String contentType = conn.getContentType();
            if (contentType != null && contentType.contains(";")) {
                contentType = contentType.substring(0, contentType.indexOf(';')).trim();
            }
            if (contentType != null && !contentType.isEmpty()) mime = contentType;
            String contentEncoding = conn.getContentEncoding();

            ByteArrayOutputStream buf = new ByteArrayOutputStream();
            try (InputStream in = conn.getInputStream()) {
                byte[] chunk = new byte[8192];
                int n;
                while ((n = in.read(chunk)) != -1) {
                    buf.write(chunk, 0, n);
                    if (buf.size() > MAX_SINGLE_FILE) {
                        conn.disconnect();
                        return null;
                    }
                }
            } finally {
                conn.disconnect();
            }

            byte[] bytes = buf.toByteArray();
            if (bytes.length > 0) {
                CachedEntry entry = new CachedEntry(bytes, mime, contentEncoding);
                MEM_CACHE.put(key, entry);
                // Write & prune off the intercept thread so tile delivery is never blocked
                BG_IO.execute(() -> {
                    try {
                        File tmp = new File(dir, key + ".tmp");
                        try (FileOutputStream out = new FileOutputStream(tmp)) {
                            out.write(bytes);
                        }
                        //noinspection ResultOfMethodCallIgnored
                        tmp.renameTo(file);
                        pruneIfNeeded(dir, System.currentTimeMillis());
                    } catch (Throwable ignored) {}
                });
                return buildResponse(entry);
            }
            return null;
        } catch (Throwable t) {
            Log.w(TAG, "Tile cache fallback: " + t.getMessage());
            return null;
        }
    }

    private static byte[] readFileBytes(File file) {
        try (FileInputStream in = new FileInputStream(file);
             ByteArrayOutputStream out = new ByteArrayOutputStream((int) file.length())) {
            byte[] buf = new byte[8192];
            int n;
            while ((n = in.read(buf)) != -1) out.write(buf, 0, n);
            return out.toByteArray();
        } catch (Throwable ignored) {
            return null;
        }
    }

    private static void pruneIfNeeded(File dir, long now) {
        if (now - lastPruneAt < 5 * 60 * 1000L) return;
        lastPruneAt = now;
        try {
            File[] files = dir.listFiles();
            if (files == null) return;
            long total = 0L;
            for (File f : files) total += f.length();
            if (total <= MAX_DISK_BYTES) return;
            Arrays.sort(files, Comparator.comparingLong(File::lastModified));
            for (File f : files) {
                long len = f.length();
                if (f.delete()) total -= len;
                if (total <= MAX_DISK_BYTES * 0.75) break;
            }
        } catch (Throwable ignored) {}
    }

    private static String guessMime(Uri uri) {
        String p = String.valueOf(uri.getPath()).toLowerCase();
        if (p.endsWith(".pbf") || p.endsWith(".mvt")) return "application/x-protobuf";
        if (p.endsWith(".png")) return "image/png";
        if (p.endsWith(".json")) return "application/json";
        if (p.endsWith(".webp")) return "image/webp";
        return "application/octet-stream";
    }

    private static String sha256(String input) throws Exception {
        MessageDigest md = MessageDigest.getInstance("SHA-256");
        byte[] digest = md.digest(input.getBytes(StandardCharsets.UTF_8));
        StringBuilder sb = new StringBuilder(32);
        for (int i = 0; i < 16; i++) {
            sb.append(String.format("%02x", digest[i]));
        }
        return sb.toString();
    }
}
