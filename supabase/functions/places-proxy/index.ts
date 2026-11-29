import { createClient } from "npm:@supabase/supabase-js@2";

const service = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  { auth: { persistSession: false } },
);

const GEOAPIFY_KEY = Deno.env.get("GEOAPIFY_API_KEY") || "";
const GOOGLE_KEY = Deno.env.get("GOOGLE_MAPS_API_KEY") || "";

const FIELD_MASK = [
  "places.id",
  "places.displayName",
  "places.formattedAddress",
  "places.location",
  "places.regularOpeningHours",
  "places.currentOpeningHours",
  "places.businessStatus",
  "places.rating",
  "places.userRatingCount",
  "places.types",
].join(",");

const headers = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Cache-Control": "public, max-age=300",
};

async function sha256(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

async function readCache(cacheKey: string) {
  const { data } = await service
    .schema("wayora_private")
    .from("api_cache")
    .select("payload, expires_at")
    .eq("cache_key", cacheKey)
    .gt("expires_at", new Date().toISOString())
    .maybeSingle();
  return data?.payload ?? null;
}

async function writeCache(
  cacheKey: string,
  provider: "geoapify" | "google",
  payload: unknown,
  ttlHours: number,
) {
  const expiresAt = new Date(Date.now() + ttlHours * 3600 * 1000).toISOString();
  await service
    .schema("wayora_private")
    .from("api_cache")
    .upsert(
      { cache_key: cacheKey, provider, payload, expires_at: expiresAt },
      { onConflict: "cache_key" },
    );
}

function mapGoogleTypes(types: string[] = []): {
  display_group: string;
  place_group: string;
} {
  const t = new Set(types);
  if (t.has("hospital"))
    return { display_group: "hospital", place_group: "hospital" };
  if (
    t.has("pharmacy") ||
    t.has("drugstore") ||
    t.has("doctor") ||
    t.has("medical_clinic")
  )
    return { display_group: "clinic", place_group: "clinic" };
  if (t.has("police") || t.has("fire_station"))
    return { display_group: "support", place_group: "support" };
  if (
    t.has("bus_station") ||
    t.has("bus_stop") ||
    t.has("subway_station") ||
    t.has("train_station") ||
    t.has("transit_station")
  )
    return { display_group: "transport", place_group: "transport" };
  if (t.has("gas_station") || t.has("parking"))
    return { display_group: "fuel", place_group: "fuel" };
  if (
    t.has("restaurant") ||
    t.has("cafe") ||
    t.has("bakery") ||
    t.has("meal_takeaway") ||
    t.has("bar") ||
    t.has("fast_food_restaurant")
  )
    return { display_group: "food", place_group: "activity" };
  if (
    t.has("supermarket") ||
    t.has("shopping_mall") ||
    t.has("department_store")
  )
    return { display_group: "large", place_group: "activity" };
  return { display_group: "retail", place_group: "activity" };
}

async function persistGoogleIntoCatalog(places: any[]) {
  const rows = places
    .filter((p) => p?.id && Number.isFinite(p?.location?.latitude))
    .map((p) => {
      const { display_group, place_group } = mapGoogleTypes(p.types);
      const reg = p.regularOpeningHours || p.currentOpeningHours;
      return {
        id: "google:" + p.id,
        source: "google",
        name: p.displayName?.text || "Local Business",
        category: (p.types && p.types[0]) || "",
        display_group,
        place_group,
        address: p.formattedAddress || "",
        opening_hours: "",
        google_place_id: p.id,
        google_rating: p.rating ?? null,
        google_review_count: p.userRatingCount ?? null,
        google_periods: reg?.periods ?? null,
        google_weekday_descriptions: reg?.weekdayDescriptions ?? null,
        longitude: p.location.longitude,
        latitude: p.location.latitude,
        updated_at: new Date().toISOString(),
      };
    });
  if (!rows.length) return;
  await service
    .from("places_catalog")
    .upsert(rows, { onConflict: "id" });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers });
  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: "Method not allowed" }), {
      status: 405,
      headers,
    });
  }

  const body = await req.json().catch(() => null);
  const action = body?.action;
  if (!action) {
    return Response.json({ error: "Missing action" }, { status: 400, headers });
  }

  // ── 1. Cached Geoapify /v2/places proxy ───────────────────────────────────
  if (action === "geoapify_places") {
    if (!GEOAPIFY_KEY) {
      return Response.json(
        { error: "GEOAPIFY_API_KEY not configured on Edge Function" },
        { status: 503, headers },
      );
    }
    const cacheKey = "geo:" + (await sha256(JSON.stringify(body.payload || {})));
    const cached = await readCache(cacheKey);
    if (cached) {
      return Response.json({ ...cached, cached: true }, { headers });
    }

    const upstream = body.method === "GET"
      ? await fetch(
          `https://api.geoapify.com/v2/places?${new URLSearchParams({
            ...(body.params || {}),
            apiKey: GEOAPIFY_KEY,
          })}`,
        )
      : await fetch(
          `https://api.geoapify.com/v2/places?apiKey=${encodeURIComponent(GEOAPIFY_KEY)}`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body.payload),
          },
        );

    if (!upstream.ok) {
      return Response.json(
        { error: `Geoapify status ${upstream.status}` },
        { status: upstream.status, headers },
      );
    }
    const data = await upstream.json();
    await writeCache(cacheKey, "geoapify", data, 24);
    return Response.json({ ...data, cached: false }, { headers });
  }

  // ── 2. Cached Google Places (New) searchNearby / searchText proxy ─────────
  if (action === "google_nearby" || action === "google_text") {
    if (!GOOGLE_KEY) {
      return Response.json(
        { error: "GOOGLE_MAPS_API_KEY not configured on Edge Function" },
        { status: 503, headers },
      );
    }
    const endpoint =
      action === "google_nearby"
        ? "https://places.googleapis.com/v1/places:searchNearby"
        : "https://places.googleapis.com/v1/places:searchText";

    const cacheKey =
      action + ":" + (await sha256(JSON.stringify(body.payload || {})));
    const cached = await readCache(cacheKey);
    if (cached) {
      return Response.json({ ...cached, cached: true }, { headers });
    }

    const upstream = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Goog-Api-Key": GOOGLE_KEY,
        "X-Goog-FieldMask": FIELD_MASK,
      },
      body: JSON.stringify(body.payload),
    });

    if (!upstream.ok) {
      const errText = await upstream.text().catch(() => "");
      return Response.json(
        { error: errText || `Google status ${upstream.status}` },
        { status: upstream.status, headers },
      );
    }
    const data = await upstream.json();
    await writeCache(cacheKey, "google", data, 12);
    if (Array.isArray(data?.places) && data.places.length) {
      await persistGoogleIntoCatalog(data.places).catch(() => {});
    }
    return Response.json({ ...data, cached: false }, { headers });
  }

  return Response.json({ error: "Unknown action" }, { status: 400, headers });
});
