import { createClient } from "npm:@supabase/supabase-js@2";

const service = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  { auth: { persistSession: false } },
);

// Backend-only secret; never expose to frontend or Android assets.
const OPENTOPOGRAPHY_API_KEY = Deno.env.get("OPENTOPOGRAPHY_API_KEY") || "";

const headers = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Cache-Control": "public, max-age=300",
};

// Simple per-isolate rate limiter to protect OpenTopography upstream quota
const tileFetchTimestamps: number[] = [];
const MAX_UPSTREAM_PER_MINUTE = 12;

function roundGridCoord(val: number): number {
  // 0.02° × 0.02° grid cells (~2.2 km) over Bengaluru for maximum cache reuse
  return Math.floor(val * 50) / 50;
}

function parseAsciiGrid(text: string) {
  const lines = text.trim().split(/\r?\n/);
  const meta: Record<string, number> = {};
  const rows: number[][] = [];
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const m = /^([a-zA-Z_]+)\s+([-+0-9.eE]+)$/.exec(trimmed);
    if (m && rows.length === 0) {
      meta[m[1].toLowerCase()] = Number(m[2]);
    } else {
      const vals = trimmed.split(/\s+/).map(Number);
      if (vals.length > 0 && vals.every((n) => Number.isFinite(n))) {
        rows.push(vals);
      }
    }
  }
  if (!meta.ncols || !meta.nrows || !rows.length) return null;
  return {
    ncols: meta.ncols,
    nrows: meta.nrows,
    xllcorner: meta.xllcorner ?? 0,
    yllcorner: meta.yllcorner ?? 0,
    cellsize: meta.cellsize ?? 0.0002777778,
    nodata: meta.nodata_value ?? -9999,
    rows,
  };
}

function sampleGridElevation(
  grid: {
    ncols: number;
    nrows: number;
    south: number;
    north: number;
    west: number;
    east: number;
    rows: number[][];
    nodata?: number;
  },
  lon: number,
  lat: number,
): number | null {
  const { ncols, nrows, south, north, west, east, rows, nodata = -9999 } = grid;
  if (!nrows || !ncols || east <= west || north <= south) return null;
  const fx = Math.max(0, Math.min(1, (lon - west) / (east - west)));
  const fy = Math.max(0, Math.min(1, (north - lat) / (north - south)));
  const col = Math.min(ncols - 1, Math.max(0, Math.round(fx * (ncols - 1))));
  const row = Math.min(nrows - 1, Math.max(0, Math.round(fy * (nrows - 1))));
  const val = rows[row]?.[col];
  if (!Number.isFinite(val) || val === nodata || val < -500 || val > 9000) {
    return null;
  }
  return Math.round(val * 10) / 10;
}

async function fetchOrLoadGridCell(south: number, west: number) {
  const north = Number((south + 0.02).toFixed(4));
  const east = Number((west + 0.02).toFixed(4));
  const gridKey = `ot_srtm_${south.toFixed(2)}_${west.toFixed(2)}`;

  const { data: cached } = await service
    .schema("wayora_private")
    .from("elevation_grid_cache")
    .select("*")
    .eq("grid_key", gridKey)
    .gt("expires_at", new Date().toISOString())
    .maybeSingle();

  if (cached?.elevations_json) {
    return {
      gridKey,
      south: cached.south,
      north: cached.north,
      west: cached.west,
      east: cached.east,
      nrows: cached.nrows,
      ncols: cached.ncols,
      rows: cached.elevations_json as number[][],
      source: cached.source,
      cached: true,
    };
  }

  if (!OPENTOPOGRAPHY_API_KEY) {
    return { error: "OPENTOPOGRAPHY_API_KEY not configured", status: 503 };
  }

  const now = Date.now();
  while (tileFetchTimestamps.length && now - tileFetchTimestamps[0] > 60_000) {
    tileFetchTimestamps.shift();
  }
  if (tileFetchTimestamps.length >= MAX_UPSTREAM_PER_MINUTE) {
    return { error: "Elevation throttle limit reached, retry shortly", status: 429 };
  }
  tileFetchTimestamps.push(now);

  const url =
    `https://portal.opentopography.org/API/globaldem?demtype=SRTMGL1` +
    `&south=${south.toFixed(4)}&north=${north.toFixed(4)}` +
    `&west=${west.toFixed(4)}&east=${east.toFixed(4)}` +
    `&outputFormat=AAIGrid&API_KEY=${encodeURIComponent(OPENTOPOGRAPHY_API_KEY)}`;

  const upstream = await fetch(url, {
    signal: AbortSignal.timeout(12_000),
  });
  if (!upstream.ok) {
    return {
      error: `OpenTopography HTTP ${upstream.status}`,
      status: upstream.status === 429 ? 429 : 502,
    };
  }

  const text = await upstream.text();
  const parsed = parseAsciiGrid(text);
  if (!parsed) {
    return { error: "Invalid AAIGrid response from OpenTopography", status: 502 };
  }

  // Downsample large 0.02° grid (~72x72) to max 36x36 for compact Supabase storage & fast reads
  const strideR = Math.max(1, Math.ceil(parsed.nrows / 36));
  const strideC = Math.max(1, Math.ceil(parsed.ncols / 36));
  const compactRows: number[][] = [];
  for (let r = 0; r < parsed.nrows; r += strideR) {
    const rowSlice: number[] = [];
    for (let c = 0; c < parsed.ncols; c += strideC) {
      rowSlice.push(parsed.rows[r][c]);
    }
    compactRows.push(rowSlice);
  }

  const entry = {
    grid_key: gridKey,
    south,
    north,
    west,
    east,
    step_deg: 0.02 / Math.max(1, compactRows.length),
    nrows: compactRows.length,
    ncols: compactRows[0]?.length || 0,
    elevations_json: compactRows,
    source: "OpenTopography-SRTMGL1",
    fetched_at: new Date().toISOString(),
    expires_at: new Date(Date.now() + 180 * 86400 * 1000).toISOString(),
  };

  await service
    .schema("wayora_private")
    .from("elevation_grid_cache")
    .upsert(entry, { onConflict: "grid_key" });

  return {
    gridKey,
    south,
    north,
    west,
    east,
    nrows: entry.nrows,
    ncols: entry.ncols,
    rows: compactRows,
    source: entry.source,
    cached: false,
  };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers });
  if (req.method !== "POST") {
    return Response.json({ error: "Method not allowed" }, { status: 405, headers });
  }

  const body = await req.json().catch(() => null);
  const points = Array.isArray(body?.points) ? body.points.slice(0, 32) : [];
  if (!points.length) {
    return Response.json({ error: "Missing coordinates list" }, { status: 400, headers });
  }

  const cellMap = new Map<string, { south: number; west: number }>();
  for (const pt of points) {
    const lon = Number(pt?.[0]);
    const lat = Number(pt?.[1]);
    if (!Number.isFinite(lon) || !Number.isFinite(lat)) continue;
    const south = Number(roundGridCoord(lat).toFixed(2));
    const west = Number(roundGridCoord(lon).toFixed(2));
    cellMap.set(`${south}_${west}`, { south, west });
  }

  const loadedCells = new Map<string, any>();
  let anyCached = false;
  let upstreamError = "";

  // Limit distinct upstream tile fetches per single route lookup to avoid quota spikes
  let upstreamCount = 0;
  for (const [k, cell] of cellMap.entries()) {
    const res = await fetchOrLoadGridCell(cell.south, cell.west);
    if ("error" in res) {
      upstreamError = res.error;
      continue;
    }
    if (res.cached) anyCached = true;
    else upstreamCount++;
    loadedCells.set(k, res);
    if (upstreamCount >= 4) break;
  }

  const elevations = points.map((pt: any) => {
    const lon = Number(pt?.[0]);
    const lat = Number(pt?.[1]);
    if (!Number.isFinite(lon) || !Number.isFinite(lat)) return null;
    const k = `${roundGridCoord(lat).toFixed(2)}_${roundGridCoord(lon).toFixed(2)}`;
    const cell = loadedCells.get(k);
    if (!cell) return null;
    return sampleGridElevation(cell, lon, lat);
  });

  return Response.json(
    {
      elevations,
      source: "OpenTopography-SRTMGL1",
      cached: anyCached,
      warning: upstreamError || null,
    },
    { status: 200, headers },
  );
});
