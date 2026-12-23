# Upload lớp gộp MapLibre (pending-sliver filter) — chưa chạy GCS

PR cập nhật `KNOWN_GCS_MERGED` + `dataManifest` trỏ hash mới. File PMTiles gộp **chỉ nằm trên ổ local** (vượt 25 MiB Worker) — **không** commit, **không** upload tự động.

## File cần upload

| Lớp | Hash mới | Đường dẫn local | Dung lượng | Drop |
|---|---|---|---|---|
| `qhc_10000` | `cc2804143e4d` | `artifacts/maplibre-merged-out/qhc_10000.cc2804143e4d.pmtiles` | ~34.5 MB | (TT16 Mục 02 C-* đồng bộ 19 đồ án) |
| `qhpk_2000` | `988651d23494` | `artifacts/maplibre-merged-out/qhpk_2000.988651d23494.pmtiles` | ~90.3 MB | 34 |
| `qhct_500` | `7aa5fc4935c6` | `artifacts/maplibre-merged-out/qhct_500.7aa5fc4935c6.pmtiles` | ~55.4 MB | 14 (z11–20; 9305 lô) |

## Lệnh upload đề xuất

```bash
gsutil -h "Cache-Control:public,max-age=31536000,immutable" cp \
  "artifacts/maplibre-merged-out/qhc_10000.cc2804143e4d.pmtiles" \
  "gs://hue-infra-data-us/maplibre/qhc_10000.cc2804143e4d.pmtiles"

gsutil -h "Cache-Control:public,max-age=31536000,immutable" cp \
  "artifacts/maplibre-merged-out/qhpk_2000.988651d23494.pmtiles" \
  "gs://hue-infra-data-us/maplibre/qhpk_2000.988651d23494.pmtiles"

gsutil -h "Cache-Control:public,max-age=31536000,immutable" cp \
  "artifacts/maplibre-merged-out/qhct_500.7aa5fc4935c6.pmtiles" \
  "gs://hue-infra-data-us/maplibre/qhct_500.7aa5fc4935c6.pmtiles"
```

Sau upload, production MapLibre đọc hash mới qua Worker `/gcs/maplibre/…`.

## Pipeline

- Lọc: `scripts/lib/pending-sliver-filter.mjs` (pending + diện tích &lt; 10 m² / không diện tích).
- Rebuild Windows (không tippecanoe): `node scripts/filter-maplibre-merged-pmtiles.mjs`
- Linux tippecanoe: `normalize.mjs` + `build-merged.sh` đã gắn cùng bộ lọc.
- Kiểm tra local: Playwright `scripts/shot-ml-drop-slivers.mjs` với `MERGED_OVERRIDE=…` (route `/gcs`).

## 4788 vs ~4068

- Ước lượng sớm (~4068) = dry-run trên GeoJSON/scheme đã đủ coverage.
- Tổng commit per-scheme **4788** = lần 1 (~4087) + lần 2 `--from-tiles` (~701) trên đồ án GeoJSON thiếu/không đủ 90% coverage (ví dụ Hương Hữu) — chỉ đếm thêm lô pending vụn, **mappedOrOther không bị drop** (`mappedDroppedBug: 0` trên lớp gộp QHC).
