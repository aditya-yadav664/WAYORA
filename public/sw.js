// WAYORA Mobile Web Tile Cache Service Worker
// Caches Geoapify vector tiles, sprites, and font glyphs persistently so
// revisited neighborhoods load instantaneously in mobile Chrome/Safari.
const TILE_CACHE = "wayora-web-tiles-v1";
const STYLE_CACHE = "wayora-web-style-v1";
const MAX_TILE_ENTRIES = 260;

function isGeoapifyTileAsset(url) {
  if (url.hostname !== "maps.geoapify.com") return false;
  const p = url.pathname;
  return (
    p.startsWith("/v1/tile/") ||
    p.startsWith("/v1/styles/osm-bright/sprite") ||
    p.startsWith("/v1/fonts/") ||
    p.includes("/fonts/") ||
    p.endsWith(".pbf") ||
    p.endsWith(".mvt")
  );
}

function isGeoapifyStyleJson(url) {
  return (
    url.hostname === "maps.geoapify.com" &&
    url.pathname.includes("/styles/") &&
    url.pathname.endsWith("/style.json")
  );
}

async function trimCache(cacheName, maxItems) {
  try {
    const cache = await caches.open(cacheName);
    const keys = await cache.keys();
    if (keys.length <= maxItems) return;
    const drop = keys.length - Math.floor(maxItems * 0.8);
    await Promise.all(keys.slice(0, drop).map((k) => cache.delete(k)));
  } catch {
    /* ignore quota errors */
  }
}

self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((names) =>
        Promise.all(
          names
            .filter((n) => n.startsWith("wayora-web-") && n !== TILE_CACHE && n !== STYLE_CACHE)
            .map((n) => caches.delete(n)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  let url;
  try {
    url = new URL(req.url);
  } catch {
    return;
  }

  // Cache-first for immutable-ish vector tiles, sprites & glyphs
  if (isGeoapifyTileAsset(url)) {
    event.respondWith(
      caches.open(TILE_CACHE).then(async (cache) => {
        const hit = await cache.match(req);
        if (hit) return hit;
        try {
          const resp = await fetch(req);
          if (resp && resp.ok) {
            cache.put(req, resp.clone()).then(() => trimCache(TILE_CACHE, MAX_TILE_ENTRIES));
          }
          return resp;
        } catch (err) {
          throw err;
        }
      }),
    );
    return;
  }

  // Stale-while-revalidate for Geoapify style.json
  if (isGeoapifyStyleJson(url)) {
    event.respondWith(
      caches.open(STYLE_CACHE).then(async (cache) => {
        const hit = await cache.match(req);
        const network = fetch(req)
          .then((resp) => {
            if (resp && resp.ok) cache.put(req, resp.clone());
            return resp;
          })
          .catch(() => hit);
        return hit || network;
      }),
    );
  }
});
