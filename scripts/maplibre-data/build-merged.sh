#!/usr/bin/env bash
# Gộp PMTiles quy hoạch (Linux + tippecanoe + tile-join).
# Windows: không chạy file này — dùng: node scripts/maplibre-data/dry-run.mjs
#
# Usage:
#   bash scripts/maplibre-data/build-merged.sh
#   bash scripts/maplibre-data/build-merged.sh --normalize-first
#   bash scripts/maplibre-data/build-merged.sh --split-region
#   OUT_DIR=/tmp/maplibre-out bash scripts/maplibre-data/build-merged.sh
#
# Đầu vào: .cache/maplibre-data/normalized/{qhc,qhpk,qhct}/**/lots.geojson
#   (sinh bởi: node scripts/maplibre-data/normalize.mjs --out .cache/maplibre-data/normalized --write-geojson --geom)
# Đầu ra:  $OUT_DIR/{qhc_10000,qhpk_2000,qhct_500,ranh_do_an}.<sha1_12>.pmtiles
#
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
CACHE="${ROOT}/.cache/maplibre-data"
NORM="${CACHE}/normalized"
OUT_DIR="${OUT_DIR:-${CACHE}/out}"
TMP="${CACHE}/tippecanoe-tmp"
WARN_BYTES=$((450 * 1024 * 1024))
SPLIT_REGION=0
NORMALIZE_FIRST=0

for arg in "$@"; do
  case "$arg" in
    --split-region) SPLIT_REGION=1 ;;
    --normalize-first) NORMALIZE_FIRST=1 ;;
    -h|--help)
      sed -n '1,20p' "$0"
      exit 0
      ;;
  esac
done

need() { command -v "$1" >/dev/null 2>&1 || { echo "Thiếu $1 trên PATH" >&2; exit 1; }; }
need tippecanoe
need tile-join
need node
need sha1sum

mkdir -p "$OUT_DIR" "$TMP"

if [[ "$NORMALIZE_FIRST" -eq 1 ]]; then
  echo "== normalize (có geometry) =="
  node "$ROOT/scripts/maplibre-data/normalize.mjs" --out "$NORM" --write-geojson --geom
fi

hash12() {
  sha1sum "$1" | awk '{print substr($1,1,12)}'
}

warn_size() {
  local f="$1"
  local sz
  sz=$(wc -c <"$f" | tr -d ' ')
  if [[ "$sz" -gt "$WARN_BYTES" ]]; then
    echo "WARN: $f = $sz bytes > 450MB — tách Bắc/Nam sông Hương (--split-region)" >&2
    return 1
  fi
  return 0
}

build_layer() {
  local name="$1"   # qhc_10000 | qhpk_2000 | qhct_500
  local cap="$2"    # qhc | qhpk | qhct
  local zmin="$3"
  local zmax="$4"
  local list="${TMP}/${name}.files.txt"
  local merged_geojsonl="${TMP}/${name}.ndjson"
  local raw_pmt="${TMP}/${name}.raw.pmtiles"

  : >"$list"
  if [[ -d "${NORM}/${cap}" ]]; then
    find "${NORM}/${cap}" -type f -name 'lots.geojson' >"$list" || true
  fi
  local n
  n=$(wc -l <"$list" | tr -d ' ')
  echo "== ${name}: ${n} geojson =="
  if [[ "$n" -eq 0 ]]; then
    echo "Bỏ qua ${name}: chưa có ${NORM}/${cap}/**/lots.geojson" >&2
    return 0
  fi

  # Đưa về NDJSON Feature + lọc pending vụn (cùng rule scripts/lib/pending-sliver-filter.mjs)
  node --input-type=module -e "
    import fs from 'fs';
    import { filterPendingSlivers } from '${ROOT}/scripts/lib/pending-sliver-filter.mjs';
    const files = fs.readFileSync('${list}','utf8').trim().split(/\n/).filter(Boolean);
    const out = fs.openSync('${merged_geojsonl}','w');
    let dropped = 0;
    for (const f of files) {
      const doc = JSON.parse(fs.readFileSync(f,'utf8'));
      const parcels = (doc.features||[]).filter((feat) => feat && feat.geometry).map((feat) => ({
        layer: feat.properties?.layer_goc || feat.properties?.loai_dat || '',
        name: feat.properties?.ten_lo || '',
        area: feat.properties?.dien_tich_m2,
        loai_dat_known: feat.properties?.loai_dat_known,
        geometry: feat.geometry,
        _feat: feat
      }));
      const { parcels: kept, stats } = filterPendingSlivers(parcels);
      dropped += stats.dropped || 0;
      for (const p of kept) fs.writeSync(out, JSON.stringify(p._feat)+'\n');
    }
    fs.closeSync(out);
    console.log('  pending-sliver drop=' + dropped + ' → ${merged_geojsonl}');
  "

  mkdir -p "$TMP/tip-${name}"
  tippecanoe \
    -o "$raw_pmt" \
    --force \
    --layer=lots \
    --minimum-zoom="$zmin" \
    --maximum-zoom="$zmax" \
    --simplify-only-low-zooms \
    --no-tiny-polygon-reduction-at-maximum-zoom \
    --drop-densest-as-needed \
    --extend-zooms-if-still-dropping \
    --read-parallel \
    --temporary-directory="$TMP/tip-${name}" \
    "$merged_geojsonl"

  local h
  h=$(hash12 "$raw_pmt")
  local dest="${OUT_DIR}/${name}.${h}.pmtiles"
  mv -f "$raw_pmt" "$dest"
  echo "OK ${dest}"
  warn_size "$dest" || true

  if [[ "$SPLIT_REGION" -eq 1 ]]; then
    echo "Tách vùng cho ${name} (centroid lat sông Hương)…"
    node "$ROOT/scripts/maplibre-data/split-region-geojson.mjs" \
      --in "$merged_geojsonl" \
      --out-dir "${TMP}/split-${name}"
    for region in bac_song_huong nam_song_huong; do
      local rf="${TMP}/split-${name}/${region}.ndjson"
      [[ -f "$rf" ]] || continue
      local rpmt="${TMP}/${name}.${region}.raw.pmtiles"
      tippecanoe \
        -o "$rpmt" --force --layer=lots \
        --minimum-zoom="$zmin" --maximum-zoom="$zmax" \
        --simplify-only-low-zooms \
        --no-tiny-polygon-reduction-at-maximum-zoom \
        --drop-densest-as-needed \
        --extend-zooms-if-still-dropping \
        --read-parallel \
        "$rf"
      local rh
      rh=$(hash12 "$rpmt")
      mv -f "$rpmt" "${OUT_DIR}/${name}.${region}.${rh}.pmtiles"
      echo "OK ${OUT_DIR}/${name}.${region}.${rh}.pmtiles"
      warn_size "${OUT_DIR}/${name}.${region}.${rh}.pmtiles" || true
    done
  fi
}

build_ranh() {
  local name="ranh_do_an"
  local ndjson="${TMP}/${name}.ndjson"
  echo "== ${name} từ schemes boundaries (nếu có) =="
  node "$ROOT/scripts/maplibre-data/export-ranh.mjs" --out "$ndjson" || {
    echo "WARN: export-ranh thất bại / thiếu boundary — bỏ ranh" >&2
    return 0
  }
  [[ -s "$ndjson" ]] || return 0
  local raw="${TMP}/${name}.raw.pmtiles"
  tippecanoe \
    -o "$raw" --force --layer=ranh \
    --minimum-zoom=9 --maximum-zoom=16 \
    --simplify-only-low-zooms \
    --read-parallel \
    "$ndjson"
  local h
  h=$(hash12 "$raw")
  mv -f "$raw" "${OUT_DIR}/${name}.${h}.pmtiles"
  echo "OK ${OUT_DIR}/${name}.${h}.pmtiles"
  warn_size "${OUT_DIR}/${name}.${h}.pmtiles" || true
}

# Gộp nhiều file tippecanoe cùng layer (nếu build từng đồ án trước):
# tile-join -o out.pmtiles --force a.pmtiles b.pmtiles …
# Pipeline mặc định gom GeoJSON trước rồi một tippecanoe — tile-join dự phòng.

build_layer qhc_10000 qhc 10 16
build_layer qhpk_2000 qhpk 11 18
build_layer qhct_500 qhct 14 20
build_ranh

echo "== manifest local =="
node "$ROOT/scripts/maplibre-data/generate-manifest.mjs" --dir "$OUT_DIR" --out "${OUT_DIR}/data-manifest.maplibre.json"

echo "Xong. OUT_DIR=${OUT_DIR}"
