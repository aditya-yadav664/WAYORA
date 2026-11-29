# Wayora — Setup Guide for Steps 1, 3, and 5

All application code, SQL migrations, Edge Functions, and the Overture Maps importer are ready in this repository. Follow the steps below to activate the Supabase PostGIS database, shared API cache, Overture Maps data, and higher Google Maps quota.

---

## Step 1 & 3 — Supabase PostGIS Database + Shared Edge Cache

### 1. Apply the SQL migrations
Run all migrations in `supabase/migrations/` in order via **Supabase Dashboard → SQL Editor** (or `supabase db push` if linked via CLI):

1. `supabase/migrations/202611280001_street_reports.sql`
2. `supabase/migrations/202611290001_place_suggestions.sql`
3. `supabase/migrations/202611290002_street_pulse.sql`
4. **`supabase/migrations/202611290003_places_catalog_and_cache.sql`** *(enables PostGIS, creates `public.places_catalog`, `places_in_bbox()`, `places_along_route()`, and `wayora_private.api_cache`)*

### 2. Deploy the `places-proxy` Edge Function (Shared Cache)
From `c:\Users\adity\OneDrive\Desktop\Wayora`:

```powershell
supabase login
supabase link --project-ref qmknmiyqwwlgjpalapig
supabase secrets set GEOAPIFY_API_KEY=<your-geoapify-key> GOOGLE_MAPS_API_KEY=<your-google-key>
supabase functions deploy places-proxy --no-verify-jwt
```

Then add `VITE_ENABLE_PLACES_PROXY=true` to `.env.local` so the frontend routes Geoapify & Google Places requests through the shared `wayora_private.api_cache` table.

### 3. Import Overture Maps Places for Bengaluru (Malleshpalya, Indiranagar, etc.)
Install Python dependencies (`duckdb`) and run the importer using your **Supabase Service Role Key** (found in **Supabase Dashboard → Project Settings → API**):

```powershell
pip install duckdb
$env:SUPABASE_URL="https://qmknmiyqwwlgjpalapig.supabase.co"
$env:SUPABASE_SERVICE_ROLE_KEY="<your-service-role-key>"
python scripts/import_overture_bengaluru.py
```

- Default bounding box covers all of Bengaluru (`77.45,12.82,77.78,13.15`).
- You can test without uploading first: `python scripts/import_overture_bengaluru.py --dry-run`

---

## Step 5 — Raise Google Places Quota (`HTTP 429` Fix)

Your Google Cloud project (`362471943629`) hit the unbilled/low daily limit for `SearchNearbyRequest per day`.

1. Open **Google Cloud Console** → select project **`362471943629`**.
2. Go to **Billing** and link a billing account (Google Maps Platform includes **\$200/month free credit**).
3. Go to **Billing → Budgets & alerts** and set a budget alert (e.g. **\$25** or **\$150**) so you are notified before exceeding the free credit.
4. Go to **APIs & Services → Enabled APIs & services → Places API (New) → Quotas & System Limits** and verify:
   - `SearchNearbyRequest per day`
   - `SearchTextRequest per day`
   - `SearchNearbyRequest per minute`
5. Ensure **HTTP referrer restrictions** are enabled on your browser key (`http://localhost:5174/*` and your production domain).
