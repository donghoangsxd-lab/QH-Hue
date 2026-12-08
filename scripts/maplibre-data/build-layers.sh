#!/usr/bin/env bash
# Vòng 3: tòa nhà 3D + chuyên ngành + đường → PMTiles versioned + manifest (Linux, cần tippecanoe, python3 + shapely/scipy/pmtiles/mapbox-vector-tile).
#   OUT=/workspace/qh-build-out/layers bash scripts/maplibre-data/build-layers.sh
# Chỉ đọc GCS (HTTP GET ~605 MB lần đầu, có cache .cache/layer-src); không ghi GCS, không push.
set -euo pipefail
cd "$(dirname "$0")/../.."
OUT="${OUT:-.cache/maplibre-data/layers}"
MERGED="${MERGED:-.cache/maplibre-data/merged}"
STEP3="${STEP3:-.cache/maplibre-data/step3}"
node scripts/maplibre-data/fetch-layer-sources.mjs
python3 scripts/maplibre-data/build-buildings.py --out "$OUT"
node --max-old-space-size=10000 scripts/maplibre-data/build-chuyen-nganh.mjs --out "$OUT"
node scripts/maplibre-data/build-roads.mjs --out "$OUT"
python3 scripts/maplibre-data/verify-pmtiles.py "$OUT"/*.pmtiles --json "$OUT/verify.json" > /dev/null
dirs="$OUT"; [ -d "$MERGED" ] && dirs="$MERGED,$dirs"; [ -d "$STEP3" ] && dirs="$STEP3,$dirs"
node scripts/maplibre-data/generate-manifest.mjs --dir "$dirs" --out "$OUT/data-manifest.maplibre.json"
