"""
Import Overture Maps Places for Bengaluru (or any Indian city bbox) into
Supabase PostGIS `public.places_catalog` AND/OR export compact spatial grid
tiles into `public/data/blr` for instant zero-API-limit local map coverage.

Requirements:
    pip install duckdb

Usage:
    # Export local grid tiles for Bengaluru right now:
    python scripts/import_overture_bengaluru.py --export-tiles public/data/blr

    # Upload to Supabase PostGIS:
    set SUPABASE_URL=https://qmknmiyqwwlgjpalapig.supabase.co
    set SUPABASE_SERVICE_ROLE_KEY=your_service_role_key
    python scripts/import_overture_bengaluru.py
"""

import argparse
import json
import math
import os
import sys
import urllib.request
from collections import defaultdict
from pathlib import Path
from typing import Optional, Tuple

try:
    import duckdb
except ImportError:
    print("Missing dependency: run `pip install duckdb` first.", file=sys.stderr)
    sys.exit(1)


STAC_CATALOG = "https://stac.overturemaps.org/catalog.json"

LARGE_CATEGORIES = {
    "supermarket", "shopping_mall", "department_store", "discount_store",
    "wholesale_store", "hypermarket", "flea_market", "farmers_market",
    "shopping_center",
}
FOOD_CATEGORIES = {
    "restaurant", "cafe", "coffee_shop", "bakery", "fast_food_restaurant",
    "indian_restaurant", "south_indian_restaurant", "north_indian_restaurant",
    "biryani_restaurant", "pizza_restaurant", "chinese_restaurant",
    "ice_cream_shop", "juice_bar", "tea_room", "sweet_shop", "bar", "pub",
    "food_court", "dessert_shop", "breakfast_and_brunch_restaurant",
    "eat_and_drink", "dining",
}
CLINIC_CATEGORIES = {
    "pharmacy", "chemist", "medical_shop", "drugstore", "medical_clinic", "clinic",
    "doctor", "doctors_office", "dentist", "dental_clinic", "diagnostic_center",
    "diagnostic_imaging", "optician", "veterinarian", "ayurvedic_clinic",
    "health_and_medical", "health_care", "medical_supply",
}
HOSPITAL_CATEGORIES = {
    "hospital", "emergency_room", "medical_center", "urgent_care_clinic", "maternity_hospital",
}
SUPPORT_CATEGORIES = {
    "police_station", "police_outpost", "police", "fire_station", "post_office",
    "ambulance_service", "security_services",
}
TRANSPORT_CATEGORIES = {
    "bus_station", "bus_stop", "bus_shelter", "train_station", "subway_station",
    "metro_station", "transit_station", "light_rail_station", "taxi_stand",
    "auto_rickshaw_stand", "public_transportation",
}
FUEL_CATEGORIES = {
    "gas_station", "petrol_station", "petrol_pump", "fuel", "cng_station",
    "electric_vehicle_charging_station", "ev_charging", "parking", "parking_garage",
    "automotive_repair",
}
RETAIL_KEYWORDS = (
    "store", "shop", "market", "mall", "boutique", "salon", "spa", "gym",
    "atm", "bank", "credit_union", "financial_service", "hotel", "hostel", "motel",
    "lodging", "hardware", "jewelry", "electronics", "clothing", "shoe", "book",
    "furniture", "florist", "laundry", "dry_cleaning", "tailor", "optical",
    "mobile", "appliances", "bicycle", "sporting", "toy", "gift", "stationery",
    "cinema", "movie_theater", "bowling", "fitness", "shopping", "convenience",
    "kirana", "dairy", "super_market", "department_store", "provision",
)
EXCLUDE_KEYWORDS = (
    "lake", "river", "park", "historic", "place_of_worship", "temple", "church",
    "mosque", "religious", "cemetery", "apartment", "residential", "villa",
    "real_estate", "software", "information_technology", "b2b", "manufacturer",
    "industrial", "home_developer", "interior_design", "preschool", "school",
    "college", "university", "tutoring", "education", "badminton", "cricket",
    "swimming", "playground", "event_planning", "photographer", "wedding",
    "travel_service", "logistics", "warehouse", "factory", "farm",
)


def classify_overture_category(primary: str, basic: str = "") -> Optional[Tuple[str, str]]:
    c = (primary or "").lower().strip()
    b = (basic or "").lower().strip()
    if not c and not b:
        return None
    combined = f"{c} {b}"
    if any(k in combined for k in EXCLUDE_KEYWORDS):
        return None

    if c in HOSPITAL_CATEGORIES or "hospital" in combined:
        return "hospital", "hospital"
    if (
        c in CLINIC_CATEGORIES
        or "pharmacy" in combined
        or "clinic" in combined
        or "doctor" in combined
        or "dentist" in combined
        or "medical" in combined
        or "diagnostic" in combined
    ):
        return "clinic", "clinic"
    if (
        c in SUPPORT_CATEGORIES
        or "police" in combined
        or "fire_station" in combined
        or "ambulance" in combined
        or "security_services" in combined
        or "outpost" in combined
    ):
        return "support", "support"
    if (
        c in TRANSPORT_CATEGORIES
        or "bus_" in combined
        or "metro" in combined
        or "train_station" in combined
        or "transit" in combined
        or "railway" in combined
        or "bus_shelter" in combined
    ):
        return "transport", "transport"
    if (
        c in FUEL_CATEGORIES
        or "gas_station" in combined
        or "fuel" in combined
        or "charging_station" in combined
    ):
        return "fuel", "fuel"
    if (
        c in FOOD_CATEGORIES
        or "restaurant" in combined
        or "cafe" in combined
        or "bakery" in combined
        or "coffee" in combined
        or "food" in combined
        or "eat_and_drink" in combined
        or "ice_cream" in combined
        or "sweet_shop" in combined
    ):
        return "food", "activity"
    if c in LARGE_CATEGORIES or "mall" in combined or "supermarket" in combined:
        return "large", "activity"
    if any(k in combined for k in RETAIL_KEYWORDS):
        return "retail", "activity"
    return None


def latest_overture_release() -> str:
    req = urllib.request.Request(STAC_CATALOG, headers={"User-Agent": "WayoraImporter/1.0"})
    with urllib.request.urlopen(req, timeout=15) as resp:
        catalog = json.loads(resp.read().decode("utf-8"))
    latest = catalog.get("latest")
    if not latest:
        links = [l.get("href", "") for l in catalog.get("links", []) if l.get("rel") == "child"]
        latest = sorted(links)[-1].strip("/").split("/")[0]
    return latest


def fetch_overture_places(bbox: Tuple[float, float, float, float], min_conf: float):
    w, s, e, n = bbox
    release = latest_overture_release()
    s3_glob = f"s3://overturemaps-us-west-2/release/{release}/theme=places/type=place/*.parquet"
    print(f"Querying Overture Maps release {release} for bbox ({w}, {s}, {e}, {n})...")

    con = duckdb.connect()
    con.execute("INSTALL spatial; LOAD spatial;")
    con.execute("INSTALL httpfs; LOAD httpfs;")
    con.execute("SET s3_region='us-west-2';")

    query = f"""
    SELECT
        p.id,
        p.names.primary AS name,
        COALESCE(p.taxonomy.primary, p.basic_category, '') AS category,
        COALESCE(p.basic_category, '') AS basic_cat,
        COALESCE(p.addresses[1].freeform, '') AS freeform,
        COALESCE(p.addresses[1].locality, '') AS locality,
        ST_X(p.geometry) AS longitude,
        ST_Y(p.geometry) AS latitude,
        p.confidence
    FROM read_parquet('{s3_glob}', filename=true, hive_partitioning=1) AS p
    WHERE p.bbox.xmin >= {w} AND p.bbox.xmax <= {e}
      AND p.bbox.ymin >= {s} AND p.bbox.ymax <= {n}
      AND p.confidence >= {min_conf}
      AND p.names.primary IS NOT NULL
      AND (p.operating_status IS NULL OR p.operating_status != 'closed')
    """
    rows = con.execute(query).fetchall()
    print(f"Scanned {len(rows)} raw Overture places; filtering to street-safety relevant shops & services...")

    records = []
    for pid, name, category, basic_cat, freeform, locality, lng, lat, _conf in rows:
        if not name or lng is None or lat is None:
            continue
        classified = classify_overture_category(category, basic_cat)
        if not classified:
            continue
        display_group, place_group = classified
        addr = ", ".join(x for x in [freeform, locality, "Bengaluru"] if x)
        records.append({
            "id": f"overture:{pid}",
            "source": "overture",
            "name": str(name)[:200],
            "category": str(category or basic_cat or "")[:120],
            "display_group": display_group,
            "place_group": place_group,
            "address": addr[:300],
            "opening_hours": "",
            "longitude": round(float(lng), 6),
            "latitude": round(float(lat), 6),
        })
    print(f"Kept {len(records)} street-safety relevant Bengaluru places.")
    return records


def export_grid_tiles(records, out_dir: str, tile_deg: float = 0.03):
    target = Path(out_dir)
    target.mkdir(parents=True, exist_ok=True)
    for old in target.glob("*.json"):
        if old.name == "manifest.json" or "_" in old.stem:
            old.unlink()

    buckets = defaultdict(list)
    for r in records:
        tx = math.floor(r["longitude"] / tile_deg)
        ty = math.floor(r["latitude"] / tile_deg)
        key = f"{tx}_{ty}"
        buckets[key].append([
            r["id"],
            r["name"],
            r["category"],
            r["display_group"],
            r["place_group"],
            r["address"],
            r["longitude"],
            r["latitude"],
        ])

    for key, items in buckets.items():
        (target / f"{key}.json").write_text(
            json.dumps(items, separators=(",", ":"), ensure_ascii=False),
            encoding="utf-8",
        )

    manifest = {
        "tileDeg": tile_deg,
        "count": len(records),
        "tiles": sorted(buckets.keys()),
    }
    (target / "manifest.json").write_text(
        json.dumps(manifest, separators=(",", ":")),
        encoding="utf-8",
    )
    print(f"Exported {len(records)} places across {len(buckets)} grid tiles to {target}")


def upsert_supabase(records, supabase_url: str, service_key: str):
    endpoint = f"{supabase_url.rstrip('/')}/rest/v1/places_catalog"
    batch_size = 500
    total = len(records)
    for i in range(0, total, batch_size):
        batch = records[i : i + batch_size]
        payload = json.dumps(batch).encode("utf-8")
        req = urllib.request.Request(
            endpoint,
            data=payload,
            method="POST",
            headers={
                "Content-Type": "application/json",
                "apikey": service_key,
                "Authorization": f"Bearer {service_key}",
                "Prefer": "resolution=merge-duplicates",
            },
        )
        with urllib.request.urlopen(req, timeout=30) as resp:
            if resp.status not in (200, 201, 204):
                raise RuntimeError(f"Supabase upsert failed ({resp.status})")
        print(f"Uploaded {min(i + batch_size, total)} / {total}")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--bbox", default="77.36,12.74,77.86,13.26", help="west,south,east,north (default Greater Bengaluru)")
    parser.add_argument("--min-confidence", type=float, default=0.45)
    parser.add_argument("--tile-deg", type=float, default=0.02, help="Grid tile size in degrees (e.g. 0.02 or 0.03)")
    parser.add_argument("--export-tiles", default="", help="Directory to export compact spatial JSON tiles")
    parser.add_argument("--core-export-dir", default="", help="Optional core-only tile directory for lightweight APK bundling")
    parser.add_argument("--core-bbox", default="77.45,12.82,77.78,13.15", help="Inner core bbox for --core-export-dir")
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args()

    bbox = tuple(float(x.strip()) for x in args.bbox.split(","))
    if len(bbox) != 4:
        raise ValueError("--bbox must have 4 comma-separated numbers: west,south,east,north")

    records = fetch_overture_places(bbox, args.min_confidence)
    if args.export_tiles:
        export_grid_tiles(records, args.export_tiles, tile_deg=args.tile_deg)
    if args.core_export_dir:
        cw, cs, ce, cn = (float(x.strip()) for x in args.core_bbox.split(","))
        core_records = [
            r for r in records
            if cw <= r["longitude"] <= ce and cs <= r["latitude"] <= cn
        ]
        export_grid_tiles(core_records, args.core_export_dir, tile_deg=args.tile_deg)
    if args.export_tiles or args.core_export_dir:
        if not os.environ.get("SUPABASE_SERVICE_ROLE_KEY"):
            return

    if args.dry_run:
        print("Dry run sample:", json.dumps(records[:3], indent=2))
        return

    supabase_url = os.environ.get("SUPABASE_URL") or os.environ.get("VITE_SUPABASE_URL")
    service_key = os.environ.get("SUPABASE_SERVICE_ROLE_KEY")
    if not supabase_url or not service_key:
        print(
            "Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in your environment to upload.",
            file=sys.stderr,
        )
        sys.exit(1)

    upsert_supabase(records, supabase_url, service_key)
    print("Done! Overture Maps places are now live in Supabase PostGIS.")


if __name__ == "__main__":
    main()
