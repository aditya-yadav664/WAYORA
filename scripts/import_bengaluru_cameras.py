"""
Fetch Greater Bengaluru OpenStreetMap CCTV / surveillance nodes (`man_made=surveillance`)
via Overpass API and merge cleanly into `public/data/blr/cameras.json` so inner & outer
Bengaluru corridors have accurate mapped camera coordinates.

Usage:
    python scripts/import_bengaluru_cameras.py
"""

import argparse
import json
import sys
import urllib.parse
import urllib.request
from pathlib import Path

OVERPASS_ENDPOINTS = [
    "https://overpass-api.de/api/interpreter",
    "https://overpass.private.coffee/api/interpreter",
    "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
]


def query_tile_cameras(s: float, w: float, n: float, e: float) -> list[dict]:
    ql = f'[out:json][timeout:12];(node["man_made"="surveillance"]({s},{w},{n},{e});way["man_made"="surveillance"]({s},{w},{n},{e}););out center tags;'
    payload = urllib.parse.urlencode({"data": ql}).encode("utf-8")
    for url in OVERPASS_ENDPOINTS:
        try:
            req = urllib.request.Request(
                url,
                data=payload,
                method="POST",
                headers={"User-Agent": "WayoraCameraImporter/1.0"},
            )
            with urllib.request.urlopen(req, timeout=14) as resp:
                if resp.status != 200:
                    continue
                data = json.loads(resp.read().decode("utf-8"))
                out = []
                for el in data.get("elements", []):
                    lat = el.get("lat") or (el.get("center") or {}).get("lat")
                    lon = el.get("lon") or (el.get("center") or {}).get("lon")
                    if lat is None or lon is None:
                        continue
                    tags = el.get("tags") or {}
                    out.append({
                        "id": el["id"],
                        "lat": round(float(lat), 7),
                        "lon": round(float(lon), 7),
                        "zone": tags.get("surveillance:zone", "") or "",
                        "type": tags.get("surveillance:type", tags.get("camera:type", "camera")) or "camera",
                        "op": tags.get("operator", "") or "",
                        "access": tags.get("access", "") or "",
                    })
                return out
        except Exception:
            continue
    return []


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--bbox", default="77.36,12.74,77.86,13.26", help="west,south,east,north")
    parser.add_argument("--out", default="public/data/blr/cameras.json")
    args = parser.parse_args()

    w, s, e, n = (float(x.strip()) for x in args.bbox.split(","))
    out_path = Path(args.out)
    existing = {}
    if out_path.exists():
        for item in json.loads(out_path.read_text(encoding="utf-8")):
            if "id" in item:
                existing[item["id"]] = item

    # Split bbox into 4x4 sub-tiles to stay well within Overpass query limits
    steps = 4
    dlng = (e - w) / steps
    dlat = (n - s) / steps
    quads = [
        (s + r * dlat, w + c * dlng, s + (r + 1) * dlat, w + (c + 1) * dlng)
        for r in range(steps)
        for c in range(steps)
    ]

    added = 0
    for idx, q in enumerate(quads, 1):
        nodes = query_tile_cameras(*q)
        print(f"Cell {idx}/{len(quads)} returned {len(nodes)} surveillance nodes")
        for node in nodes:
            if node["id"] not in existing:
                added += 1
            existing[node["id"]] = node

    merged = sorted(existing.values(), key=lambda x: (x["lat"], x["lon"], x["id"]))
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(merged, separators=(",", ":"), ensure_ascii=False), encoding="utf-8")
    print(f"Saved {len(merged)} total surveillance nodes ({added} newly added) to {out_path}")


if __name__ == "__main__":
    main()
