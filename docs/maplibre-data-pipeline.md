# Pipeline dữ liệu MapLibre (bước 2–3)

Tài liệu đi kèm `scripts/maplibre-data/`. **Không đổi app UI** trong PR này. Tham chiếu thiết kế: `docs/maplibre-migration.md` §5 (schema), §6 (glyph), §7 (manifest), §12 bước 2–3.

## Phạm vi

| Được | Không |
|------|--------|
| `scripts/maplibre-data/**` (mới) | `public/js/**`, `SHELL_V`, `whats-new`, `index.html` |
| `docs/maplibre-data-pipeline.md` (file này) | Sửa `scripts/gishue-import.mjs` (chỉ đề xuất flag riêng) |
| Dry-run local + báo cáo | GCS / production write |
| Bash tippecanoe trên Linux | Cài WSL/Docker trên Windows laptop |

## Schema §5 (output normalize)

Mỗi feature:

| Thuộc tính | Quy tắc |
|------------|---------|
| `id` | `ma_do_an + '_' + id` gốc — **promoteId** MapLibre |
| `ma_do_an` | slug đồ án |
| `cap` | `qhc` / `qhpk` / `qhct` (+ `qhc25` / `qh756` khi mở rộng) |
| `thu_tu_uu_tien` | `scale_rank * 1e10 + yyyymmdd * 1e4 + số_QĐ` (QHCT > QHPK > QHC10 > QHC25 > QH756) |
| `trang_thai` | `hien_trang` / `quy_hoach` |
| `loai_dat` | mã TT16 (`landPatternKey`) hoặc mã CAD (`cad-layer-names.json`); audit `docs/plan-land-label-audit.json` |
| `dien_tich_m2` / `dien_tich_ha` | precompute; soft khi chỉ decode PMTiles attrs |
| `mat_do_xd` / `tang_cao` / `he_so_sd` | khi nguồn có |
| `bi_thay_the` | `true` nếu phần bị điều chỉnh cục bộ / đồ án mới hơn — **giữ geometry gốc**, ẩn bằng filter |

## Nguồn 171+ PMTiles

Inventory local (2026-12-08, worktree `origin/main`):

- **171** file `.pmtiles` trên đĩa (`qhc10-tiles` 19 + `qhpk-pilot` 78 + `qhct-tiles` 63 + `qhct-phanlo-tiles` 11).
- **157** slug đồ án unique (index QHC/QHPK/QHCT + file lẻ); phanlo / trùng thư mục giải thích chênh 171↔157.
- **62** có GeoJSON nguồn trong `data/chuyen-nganh/.../chuc-nang-su-dung-dat.geojson` (~33 MiB).
- **95** chỉ còn PMTiles (GeoJSON nằm gitignore / GCS) → normalize **decode vector tile** (`pmtiles` + `@mapbox/vector-tile`) lấy attrs (`i,s,l,n,k,ph,g[,c]`).

Thứ tự ưu tiên nguồn: GeoJSON/`su-dung-dat.json` nếu có → else PMTiles.

## Script

```
scripts/maplibre-data/
  dry-run.mjs                 # Windows: normalize + convert + glyphs + manifest (không tile)
  normalize.mjs               # Chuẩn hóa + validate
  build-merged.sh             # Linux: tippecanoe + (tuỳ chọn) tách Bắc/Nam sông Hương
  convert-big.mjs             # Bước 3: 5 JSON lớn + ghi chú thửa/phanlo/gba
  build-glyphs.mjs            # Roboto ranges 0–255, 256–511, 7680–7935
  generate-manifest.mjs       # data-manifest MapLibre local (không ghi đè public manifest)
  export-ranh.mjs             # Ranh từ qhc10-ranh + bbox index
  split-region-geojson.mjs    # Tách NDJSON Bắc/Nam
  proposed-gishue-normalize-flag.mjs  # Đề xuất --maplibre-normalize (không sửa gishue-import)
  lib/                        # schema, sources, loai-dat, priority, pmtiles, validate…
```

### Đề xuất gisHue (không apply)

`proposed-gishue-normalize-flag.mjs` mô tả:

- `--maplibre-normalize` — sau export, gọi normalize schema §5; Leaflet vẫn đọc file cũ.
- `--maplibre-keep-superseded-geom` — không clip; gắn `bi_thay_the` (Leaflet giữ `clip-qhpk-superseded-lots.mjs`).

## Cache-Control (§7)

| Asset | Cache-Control |
|-------|----------------|
| `data-manifest*.json` | `no-cache, max-age=60` |
| PMTiles / glyph versioned (`*.<sha1_12>.pmtiles`, glyph PBF) | `public, max-age=31536000, immutable` |

`generate-manifest.mjs` mở rộng format `public/data/data-manifest.json` (algo sha1, hexLen 12) nhưng **chỉ ghi** `.cache/maplibre-data/data-manifest.maplibre.json` — không đụng `public/js/dataManifest.js` (agent app sóng này).

## Zoom tippecanoe (gộp)

| File | Zoom | Ghi chú |
|------|------|---------|
| `qhc_10000` | 10–16 | `--simplify-only-low-zooms` |
| `qhpk_2000` | 11–18 | |
| `qhct_500` | 14–20 | |
| `ranh_do_an` | 9–16 | layer `ranh` |

WARN nếu file > **450 MB** → `build-merged.sh --split-region` (Bắc/Nam sông Hương, divider từ `gba/river-corridor.json`).

## Dry-run Windows (đã chạy)

Lệnh:

```bat
node scripts/maplibre-data/dry-run.mjs
```

Máy: Windows, Node 20; **không** tippecanoe. Thời gian ~6 s (attrs-only). Báo cáo máy: `.cache/maplibre-data/dry-run-report.json` (gitignore).

### Kết quả chính

| Chỉ số | Giá trị |
|--------|---------|
| PMTiles thô | 171 |
| Đồ án unique xử lý | 157 |
| Nguồn GeoJSON / PMTiles-only | 62 / 95 |
| Feature (unique id sau normalize) | **74 587** |
| Theo cấp | QHC 40 855 · QHPK 26 731 · QHCT 7 001 |
| `id` rỗng | 0 |
| `id` trùng | **0** |
| Thiếu attr bắt buộc | **0** |
| Soft: thiếu `dien_tich_m2` (PMTiles attrs) | 60 346 |
| Mã `loai_dat` unknown | **40** mã (top: «Chưa xác định» 4482, tên lớp QH-*…) |
| `bi_thay_the=true` | 0 (PMTiles đã clip; cần GeoJSON gốc) |

### Ước lượng size gộp (proxy ≈ 0,95 × byte nguồn)

| File | Ước lượng | >450 MB? |
|------|-----------|----------|
| `qhc_10000` | ~30,1 MiB | không |
| `qhpk_2000` | ~16,7 MiB | không |
| `qhct_500` | ~17,3 MiB | không |
| `ranh_do_an` | ~1,4 MiB | không |

### 5 GeoJSON lớn (bước 3)

| Key | Size local |
|-----|------------|
| `qh756/sdd.json` | ~16,0 MiB |
| `qhc2045/dinhhuong.json` | ~6,1 MiB |
| `qhc2045/sdd.json` | ~5,3 MiB |
| `chuyen-nganh/index.json` | ~4,5 MiB (meta only — không tippecanoe trực tiếp) |
| `gba/agg.json` | ~3,7 MiB (aggregate — footprints qua `build-gba.py`) |

Glyph: 3 ranges; mẫu chữ Việt nằm trong ranges (0 missing). Sinh PBF thật cần `fontnik` trên Linux.

## Lệnh Linux đầy đủ (sau khi có tippecanoe + tile-join)

```bash
# 0) Dependencies
# tippecanoe, tile-join trên PATH; Node 22; (glyphs) fontnik + Roboto TTF

cd /path/to/QH-Hue

# 1) Chuẩn hóa có geometry (cần GeoJSON nguồn / GCS cache khi có)
node scripts/maplibre-data/normalize.mjs \
  --out .cache/maplibre-data/normalized \
  --write-geojson --geom

# 2) Gộp tippecanoe → qhc_10000 / qhpk_2000 / qhct_500 / ranh (+ WARN 450MB)
bash scripts/maplibre-data/build-merged.sh
# Nếu WARN: bash scripts/maplibre-data/build-merged.sh --split-region

# 3) Lớp lớn khác
node scripts/maplibre-data/convert-big.mjs --out .cache/maplibre-data/step3
# (tuỳ chọn thật) node scripts/maplibre-data/convert-big.mjs --exec --out .cache/maplibre-data/step3

# Thửa / phân lô / footprints: giữ script hiện có
#   node scripts/cadastre-to-pmtiles.mjs …
#   node scripts/build-qhct-phanlo-pmtiles.mjs
#   python3 scripts/build-gba.py   # height/floors khi nguồn có

# 4) Glyph Roboto tiếng Việt
npm i fontnik --no-save
node scripts/maplibre-data/build-glyphs.mjs \
  --font /usr/share/fonts/truetype/roboto/Roboto-Regular.ttf \
  --out .cache/maplibre-data/glyphs

# 5) Manifest local (không GCS)
node scripts/maplibre-data/generate-manifest.mjs \
  --dir .cache/maplibre-data/out \
  --out .cache/maplibre-data/out/data-manifest.maplibre.json
```

`tile-join` dùng khi gộp nhiều PMTiles lẻ cùng layer; pipeline mặc định gom GeoJSON rồi một lần `tippecanoe` (xem comment trong `build-merged.sh`).

## Vấn đề dữ liệu còn mở

1. **95/157 đồ án chỉ có PMTiles** — thiếu GeoJSON gốc trên laptop; decode attrs OK cho validate id/`loai_dat`, nhưng không khôi phục geometry trước clip hay diện tích chính xác.
2. **`bi_thay_the`** — overlaps có 38 slug «loser»; tile hiện tại đã bị `clip-qhpk-superseded-lots` → cờ = 0. Cần nguồn trước clip + flag `--maplibre-keep-superseded-geom`.
3. **`loai_dat` unknown (40 mã)** — nhiều layer mang tên đồ án / «Chưa xác định» / «Đất khác»; cần bổ sung map TT16 hoặc làm sạch lớp CAD (đã có `plan-land-label-audit.json`).
4. **`dien_tich_m2` soft-missing ~60k** — PMTiles hiện không mang diện tích; precompute khi normalize `--geom` từ GeoJSON.
5. **`chuyen-nganh/index.json` và `gba/agg.json`** — không phải FeatureCollection thuần; converter chỉ ghi meta, không tippecanoe trực tiếp.
6. **Chưa chạy tippecanoe trên Windows** — kích thước gộp là ước lượng; xác nhận trên Linux trước GATE GCS.

## Tác động chi phí

- Script chỉ chạy local / CI Linux build artifact.
- **Không** thêm request Cloud Run, GCS Class A/B, hay CDN lúc runtime.
- Artifact PMTiles/glyph versioned sau GATE owner mới upload (immutable); manifest `max-age=60`.
- So với hiện trạng Leaflet (171 PMTiles rời): gộp 4 file + lớp lớn → ít Range request hơn khi xem toàn TP; ước lượng gộp ≪ 450 MB nên không tách vùng ở lần đo này.


## Cập nhật sau lần build thật trên Linux (2026-12-08)

Đã chạy toàn bộ pipeline trên máy Linux (tippecanoe v2.82.0, fontnik 0.7.7, Node 24), nguồn gốc lấy **chỉ đọc** từ bucket công khai `hue-infra-data-us`. Không ghi GCS.

### Nguồn dữ liệu

| Bước | Lệnh | Ghi chú |
|------|------|---------|
| Tải nguồn gốc (trước clip) | `node scripts/maplibre-data/fetch-gcs-sources.mjs --chuyen-nganh` | `projects/<slug>/su-dung-dat.json` + `ranh-gioi.json` → `.cache/gishue/<slug>/`; `--chuyen-nganh` thêm `chuyen-nganh/v1/<slug>/sdd/quy-hoach/chuc-nang-su-dung-dat.geojson` cho slug có PMTiles mà không có su-dung-dat |
| Chuẩn hóa | `node scripts/maplibre-data/normalize.mjs --out .cache/maplibre-data/normalized --write-geojson --geom --write-merged-ndjson` | `discoverPlans()` nay quét cả `.cache/gishue/*` nên lấy luôn đồ án chỉ có nguồn GCS (chưa có PMTiles/index) |
| Gộp | `bash scripts/maplibre-data/build-merged.sh` | `OUT_DIR=…` đổi thư mục ra |
| Đối chiếu mã chưa map | `node scripts/maplibre-data/audit-unmapped.mjs --in … --out unmapped-after-app-resolver.csv` | chạy từng lô qua `landPatternKeyForScheme` của Leaflet |

Thứ tự ưu tiên nguồn mỗi đồ án: `su-dung-dat.json` (GCS) → `chuc-nang-su-dung-dat.geojson` (chuyen-nganh) → decode PMTiles (chỉ còn khi không có nguồn nào khác; hình học là mảnh tile đã hợp nhất, lượng tử hóa).

### `bi_thay_the` (hình học, giữ nguyên bản gốc)

Mỗi lô của đồ án thua (`public/data/qhpk-overlaps.json`) chạy qua `clipParcelAgainstMasks` (cùng logic `scripts/clip-qhpk-superseded-lots.mjs`, MIN_KEEP 50 m²):

- `keep` → giữ nguyên, `bi_thay_the=false`;
- `drop` (nằm trọn trong vùng của đồ án thắng) → giữ cả lô, `bi_thay_the=true`;
- `clip` (giao một phần) → **2 feature**: phần còn hiệu lực giữ id gốc (`false`) và phần bị thay thế id `<id>~bt` (`true`). Hợp hai phần = hình gốc (sai lệch diện tích 0,00 %).

Filter MapLibre: `['!=', ['get','bi_thay_the'], true]`.

### Thay đổi schema nhỏ

- Feature **không** còn `id` cấp trên (tippecanoe cảnh báo "Can't represent non-numeric feature ID" mỗi lô); `promoteId` đọc `properties.id`.
- `mau_goc` (hex, tùy chọn): màu hex ghi sẵn trong tile gốc (`c`), Leaflet dùng khi không có khóa TT16 (`qhpkTileLayer.styleOf`). Chỉ có với đồ án đọc từ PMTiles.
- `dien_tich_m2` trừ lỗ (ring trong); lô diện tích 0 (hình suy biến) bị tippecanoe loại ở zoom tối đa — chủ yếu QHC.

### Mã `loai_dat` chưa map

`lib/loai-dat.mjs` đã gọi đúng `landPatternKey(layer, name)` như Leaflet nên không có mã nào app nhận được mà pipeline không nhận. `audit-unmapped.mjs` đối chiếu lại bằng `landPatternKeyForScheme` (lời gọi của `qhpkTileLayer`) và ghi CSV chỉ gồm mã app CŨNG không nhận ra, kèm thứ Leaflet đang hiển thị (màu hex tile `c`, nhóm `landRule`, hoặc «Đất khác» xám `#94a3b8`). Không đoán mã TT16.

### Sửa lỗi script

- `normalize.mjs`: `bi_thay_the` theo lô (trước đây gắn cho cả đồ án thua).
- `lib/read-pmtiles.mjs`: `toGeoJSON().geometry` (trước là cả Feature); hợp nhất mảnh của cùng lô ở nhiều tile.
- `lib/validate.mjs`: bỏ giới hạn top-40 khi gộp (số mã chưa map luôn báo 40); thêm đếm theo đồ án.
- `lib/normalize-feature.mjs`: diện tích trừ lỗ; bỏ `id` cấp Feature; `mau_goc`.
- `build-merged.sh`: tạo thư mục tạm của tippecanoe.
- `build-glyphs.mjs`: `fontnik` qua `mod.default`.
- `export-ranh.mjs`: ranh thật `ranh-gioi.json` (ưu tiên) → `qhc10-ranh.json` → bbox.
- `generate-manifest.mjs`: không liệt kê manifest của lần chạy trước.
