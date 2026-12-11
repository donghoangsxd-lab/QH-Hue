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
| `qhct_500` | 11–20 | CB-136: overview TP thấy màu lô |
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

## Vòng 3: tòa nhà 3D, chuyên ngành, đường (build thật trên Linux, 2026-12-08)

Chạy lại: `OUT=… bash scripts/maplibre-data/build-layers.sh` (hoặc từng bước bên dưới). Chỉ đọc GCS; lần đầu tải **1.385 file, 604,8 MB** (~0,07 USD egress, `fetch-layer-sources.mjs --dry-run` in ước lượng trước khi tải), lần sau dùng `.cache/layer-src/`. File < 450 MB: lớn nhất `buildings3d` 77,5 MB, không cần tách vùng.

| Bước | Lệnh |
|---|---|
| Tải nguồn | `node scripts/maplibre-data/fetch-layer-sources.mjs [--only chuyen-nganh,roads,gba] [--dry-run]` |
| Tòa nhà | `python3 scripts/maplibre-data/build-buildings.py --out <OUT>` |
| Chuyên ngành | `node --max-old-space-size=10000 scripts/maplibre-data/build-chuyen-nganh.mjs --out <OUT> [--dry-run] [--sector a,b] [--split-status]` |
| Đường | `node scripts/maplibre-data/build-roads.mjs --out <OUT>` |
| Kiểm tile | `python3 scripts/maplibre-data/verify-pmtiles.py <OUT>/*.pmtiles --json <OUT>/verify.json` |
| Manifest | `node scripts/maplibre-data/generate-manifest.mjs --dir <merged>,<step3>,<OUT> --out <OUT>/data-manifest.maplibre.json` |

### Bảng kết quả (feature vào / ra ở zoom tối đa, đếm theo `properties.id` duy nhất)

| File | source-layer | MB | zoom | feature vào | feature ra @z-max | thuộc tính |
|---|---|---|---|---|---|---|
| buildings3d | bldg | 77.5 | 13–16 | 880400 | 880532 | c, dt, fc, h, id, mo, ov, tang, zn |
| buildings3d | parts | 77.5 | 13–16 | 31 | 31 | h0, h0, h, id, ov, role, tang, ten |
| buildings3d | thieu | 77.5 | 13–16 | 96 | 96 | dt, id, phuong, src |
| roads | roads | 5.97 | 8–16 | 31219 | 31219 | cau, g, id, nguon, nhom, ord, w, wr |
| cn_cap_dien | line | 14.5 | 8–16 | 51306 | 50745 | 37 thuộc tính (gồm id, scheme, cn_lop, cn_tt, cn_cap, cn_tyle) |
| cn_cap_dien | point | 14.5 | 8–16 | 75172 | 75172 | 36 thuộc tính (gồm id, scheme, cn_lop, cn_tt, cn_cap, cn_tyle) |
| cn_cap_dien | poly | 14.5 | 8–16 | 806 | 806 | 17 thuộc tính (gồm id, scheme, cn_lop, cn_tt, cn_cap, cn_tyle) |
| cn_cap_nuoc | line | 6.2 | 8–16 | 12932 | 12930 | 31 thuộc tính (gồm id, scheme, cn_lop, cn_tt, cn_cap, cn_tyle) |
| cn_cap_nuoc | point | 6.2 | 8–16 | 8339 | 8339 | 29 thuộc tính (gồm id, scheme, cn_lop, cn_tt, cn_cap, cn_tyle) |
| cn_cap_nuoc | poly | 6.2 | 8–16 | 16 | 16 | 15 thuộc tính (gồm id, scheme, cn_lop, cn_tt, cn_cap, cn_tyle) |
| cn_chat_thai_ran_nghia_trang | point | 0.6 | 8–16 | 2064 | 2064 | 29 thuộc tính (gồm id, scheme, cn_lop, cn_tt, cn_cap, cn_tyle) |
| cn_chat_thai_ran_nghia_trang | poly | 0.6 | 8–16 | 7 | 7 | 20 thuộc tính (gồm id, scheme, cn_lop, cn_tt, cn_cap, cn_tyle) |
| cn_giao_thong | line | 28.4 | 8–16 | 77033 | 76898 | 53 thuộc tính (gồm id, scheme, cn_lop, cn_tt, cn_cap, cn_tyle) |
| cn_giao_thong | point | 28.4 | 8–16 | 5776 | 5776 | 34 thuộc tính (gồm id, scheme, cn_lop, cn_tt, cn_cap, cn_tyle) |
| cn_giao_thong | poly | 28.4 | 8–16 | 12717 | 12250 | 21 thuộc tính (gồm id, scheme, cn_lop, cn_tt, cn_cap, cn_tyle) |
| cn_san_nen_thoat_mua | line | 19.5 | 8–16 | 78152 | 74971 | 46 thuộc tính (gồm id, scheme, cn_lop, cn_tt, cn_cap, cn_tyle) |
| cn_san_nen_thoat_mua | point | 19.5 | 8–16 | 61897 | 61897 | 48 thuộc tính (gồm id, scheme, cn_lop, cn_tt, cn_cap, cn_tyle) |
| cn_san_nen_thoat_mua | poly | 19.5 | 8–16 | 7465 | 7190 | 42 thuộc tính (gồm id, scheme, cn_lop, cn_tt, cn_cap, cn_tyle) |
| cn_sdd | line | 53.6 | 8–16 | 51038 | 50573 | 53 thuộc tính (gồm id, scheme, cn_lop, cn_tt, cn_cap, cn_tyle) |
| cn_sdd | point | 53.6 | 8–16 | 16084 | 16084 | 45 thuộc tính (gồm id, scheme, cn_lop, cn_tt, cn_cap, cn_tyle) |
| cn_sdd | poly | 53.6 | 8–16 | 150576 | 149159 | 120 thuộc tính (gồm id, scheme, cn_lop, cn_tt, cn_cap, cn_tyle) |
| cn_thoat_nuoc_thai | line | 5.2 | 8–16 | 14249 | 14240 | 31 thuộc tính (gồm id, scheme, cn_lop, cn_tt, cn_cap, cn_tyle) |
| cn_thoat_nuoc_thai | point | 5.2 | 8–16 | 13663 | 13663 | 25 thuộc tính (gồm id, scheme, cn_lop, cn_tt, cn_cap, cn_tyle) |
| cn_thoat_nuoc_thai | poly | 5.2 | 8–16 | 470 | 470 | 16 thuộc tính (gồm id, scheme, cn_lop, cn_tt, cn_cap, cn_tyle) |
| cn_thong_tin_lien_lac | line | 4.1 | 8–16 | 6284 | 6119 | 26 thuộc tính (gồm id, scheme, cn_lop, cn_tt, cn_cap, cn_tyle) |
| cn_thong_tin_lien_lac | point | 4.1 | 8–16 | 5226 | 5226 | 31 thuộc tính (gồm id, scheme, cn_lop, cn_tt, cn_cap, cn_tyle) |
| cn_thong_tin_lien_lac | poly | 4.1 | 8–16 | 16 | 16 | 13 thuộc tính (gồm id, scheme, cn_lop, cn_tt, cn_cap, cn_tyle) |

"Ra" ít hơn "vào" ở chuyên ngành là các đoạn thẳng dài < 0,15 m (artefact CAD, 1 ô lưới tile z16) và đa giác diện tích ~0; không nhìn thấy được. Tòa nhà: "vào" là `tilestats.count` của `gba/buildings.pmtiles` (880.400), "ra" 880.532 (+132: vài nhà lớn vắt qua rìa tile không ghép lại được — vẫn đủ nhà).

### Tòa nhà (`buildings3d.<hash>.pmtiles`, z13–16)

- Nguồn: `gba/buildings.pmtiles` (z13–16, layer `gba`, thuộc tính duy nhất `c`) + `public/data/gba/bldg-hf.bin` (GBH2, mét = h2/2) + `bldg-overrides.geojson` + `bldg-missing.geojson` + `cemetery-mask.geojson`.
- Giải mã mọi tile z16 (981.902 mảnh), ghép mảnh trùng ở rìa tile (buffer 80 đơn vị): hai mảnh là cùng 1 nhà khi phần của mỗi mảnh nằm trong khung tile kia trùng ≥ 70 % → 880.532 nhà, id chuỗi `b<tx>_<ty>_<k>`.
- Chiều cao = điểm GBH2 gần nhất trong 160 đơn vị z16 (~23 m) từ **trung bình đỉnh vòng ngoài** — cùng quy tắc `bldgHeight.js` / `gbaLayer.loadTile` (khác biệt duy nhất: bản app quét ô của chính nó trước, bản này lấy gần nhất toàn cục). 880.484 / 880.532 nhà có `h`; 48 nhà thiếu (style dùng 4 m như `phanTich3d`).
- `tang` = số tầng công bố của vùng overrides (`labelFloors`, `minArea`) thắng `round(h/4)`; `fc` = nhóm tầng 0–3 (`floorClassIndex`); `zn=1` khi tầng lấy từ vùng overrides (17 nhà); `ov` = id vùng overrides có `parts` (để style ẩn khối nhà gốc và vẽ `parts`); `mo=1` = mộ cần ẩn theo `cemetery-mask` (7.694 nhà, **không xóa** — style lọc `['!=',['get','mo'],1]`, tắt khi `enabled=false`).
- `parts` (31 khối đế/tháp, `h` / `h0` mét thật) và `thieu` (96 dấu chân bổ sung) cùng file.
- Style gợi ý: `fill-extrusion-height: ['coalesce',['get','h'],4]`, màu theo `fc` với `GBA_FLOOR_COLORS`; `promoteId: 'id'`.
- **Không có trong tile**: số tầng người dùng sửa (Apps Script `floorPack`) — áp lúc chạy theo tâm nhà.

### Chuyên ngành (`cn_<ngành>.<hash>.pmtiles`, z8–16)

- 8 file theo ngành (đúng nhóm `sector` của `chuyenNganh.js`): giao-thong, cap-nuoc, cap-dien, san-nen-thoat-mua, thoat-nuoc-thai, chat-thai-ran-nghia-trang, thong-tin-lien-lac, sdd. 3.276 lớp được dùng, 1 file trùng bỏ qua.
- source-layer theo kiểu hình học: `poly` / `line` / `point`. Zoom thấp nhất theo tỷ lệ đồ án (25000→8, 10000→10, 5000→11, 2000→12, 1000→13, 500→14; không có tỷ lệ → theo cấp QHC 10 / QHPK 12 / QHCT 14). Zoom tối đa 16 (QHCT quá 16 overzoom phía client).
- Thuộc tính: toàn bộ thuộc tính gốc **trừ** trường GIS nội bộ (`xdaidien`, `ydaidien`, `s_xdaidien`, `s_ydaidien`, `malienket`, `nhanbando`, `manhandang`, `ngaythunhan`, `ngaycapnhat`, `mahoso`, `objectid`, `autocad_la/li`) và hồ sơ đồ án lặp trên từng feature (`mathongtinqh`, `mahosoqh`, `soquyetdinh…`, `donvilapquyhoach`, `coquanquyetdinh`, `cancuphaply`, `nhucau…`, `loaiquyhoach`, `tendoan`…) — danh sách `CN_DROP_PROPS` trong `lib/schema.mjs`, đã grep `public/js` không có file nào đọc. Giữ `loai`, `capDuong`, `loGioi`, `matCat`, `nhom`, `tam_thoi`, `nguon_*`, `tencongtrinh`, `tendoituong`, `tenduong`, `ten`, `name`, … Giá trị rỗng/null bị bỏ.
- Thêm: `id` (chuỗi `<crc32 đường dẫn>_<stt>`, promoteId), `scheme` (slug đồ án), `cn_lop` (tên file lớp), `cn_tt` (`ht` hiện trạng | `qh` quy hoạch), `cn_cap` (QHC|QHPK|QHCT), `cn_tyle`. Thuộc tính gốc trùng tên `id` / `scheme` đổi thành `*_goc`. Tra tên lớp, `kind`, bbox bằng `index.json` theo `scheme` + `cn_lop`.
- Nguồn: URL GCS → `.cache/layer-src/chuyen-nganh/…` hoặc bản trong repo; đường local `data/chuyen-nganh/…` → repo.
- **Không gộp**: (1) 16 lớp `ref` trỏ `data/qhc2045/*` và `projects/*` — đã nằm trong `qhc2045_*`/`qhc|qhpk|qhct` merged (`chuyen-nganh-bo-qua-ref.csv`); (2) **995 lớp / 33 đồ án** (171.551 feature theo `featureCount`) có đường `data/chuyen-nganh/<slug>/…` trong `index.json` nhưng **không có trong repo cũng không có trên GCS** — cần copy thư mục từ máy Admin (`chuyen-nganh-thieu-nguon.csv`), chạy lại `build-chuyen-nganh.mjs` là tự vào file; (3) 3 file `.zip` shapefile trong GCS (bản sao của GeoJSON).

### Đường (`roads.<hash>.pmtiles`, z8–16)

- Nguồn `roads/v2/net_*.json` (định dạng gói `[id, cầu, [nút], [lat,lon,…], nhómVẽ]` của `wardRoads.packNetworkParts`) + `custom.json` (14 tuyến Admin vẽ). Một way nằm ở nhiều phường (khung bao chồng) chỉ giữ 1 lần: 31.205 way OSM + 14 custom = 31.219 đường (44.039 bản trùng bỏ).
- Thuộc tính: `id` (`r<osmId>` | `c_<id>`), `g` (nhóm vẽ `roadDrawGroup`: 1 trục chính, 2 đường có tên, 3 xe đạp, 0 kiệt; 9 = chưa phân nhóm), `nhom` (`main|named|bike|kiet|unknown`, đúng `GROUP_KEYS` của `serviceArea.js`), `cau`, `w` / `wr` (độ rộng nền / tới được của `ROAD_STYLES` trong `mapEngine.js`), `ord` (thứ tự vẽ nhỏ→lớn), `ten`, `nguon:'custom'`.
- Zoom thấp nhất theo nhóm: main 8, named 11, bike/unknown 13, kiet 14.
- Bỏ `main-overview.json` (bản rút gọn của nhóm 1 chỉ máy chủ dùng, trùng `net_*`).

### Thửa đất 2016 (chỉ xác minh, không build lại)

`cadastre/thuadat-2016.pmtiles` (GCS, 60.947.894 byte, cập nhật 2026-10-10): PMTiles v3, MVT gzip, z15–16, 12.984 tile, layer `thuadat` (`m` mã xã, `t` tờ, `s` thửa, `a` diện tích, `l` loại đất, `d` địa chỉ), bbox 107.016–107.844 / 16.015–16.743; kèm `cadastre/index/` 103 file chỉ mục. Đã ghi trong manifest ở khối `external`.

### JSON/GeoJSON lớn khác app tải — đã chuyển / bỏ qua

| File | Kích thước | Quyết định |
|---|---|---|
| `qh756/sdd.json`, `qhc2045/{sdd,dinhhuong}.json` | 16,8 / 5,5 / 6,4 MB | Đã chuyển ở bước 3 (`qh756_sdd`, `qhc2045_sdd`, `qhc2045_dinhhuong`) |
| `gba/buildings.pmtiles` (+ `bldg-hf.bin`, overrides, missing, cemetery) | 43 MB + 7 MB | Chuyển → `buildings3d` |
| `chuyen-nganh/index.json` | 4,8 MB | Không phải FeatureCollection — giữ JSON (registry, UI đọc) |
| `gba/agg.json` | 3,9 MB | Không phải FeatureCollection (số liệu lưới/phường) — giữ JSON |
| `infrastructure_hue.json` (GCS) | 5,2 MB, 8.415 điểm | **Bỏ qua**: Admin sửa qua Apps Script (version = generation GCS, `gcsRevision.js`); PMTiles tĩnh sẽ cũ. Cần bước publish riêng nếu muốn |
| `cad_parcels.json` (GCS) | 7,8 MB, 6.798 đa giác | **Bỏ qua**: dữ liệu legacy đang được thay bằng `projects/*` (đã trong `qhc/qhpk/qhct`) |
| `hien-trang-tam/*.geojson`, `qhc-{chan-may,phu-loc,vinh-hung,huong-huu}/*`, `ward-boundary.json`, `generalPlan/urban614/urbanVision/dothi-chan-may.geojson`, `invest-boundary.geojson`, `drainage/*.topojson`, `bank-forest.json` | 0,04 – 2 MB mỗi file | **Bỏ qua**: nhỏ (< 2,1 MB, tải 1 lần); MapLibre đọc thẳng GeoJSON source, thêm PMTiles chỉ thêm độ phức tạp |
| `gba/pop-weights.csv(.gz)`, `bldg-hf.bin`, `dem/FABDEM-Hue.tif`, `terrain/hillshade`, `docs/*.pdf` | — | Không phải vector — ngoài phạm vi |

### Manifest

`generate-manifest.mjs` nhận `--dir a,b,c`, khóa `files{}` = `maplibre/<tên>.<sha1_12>.pmtiles` (17 file), thêm `layers{}` (tên logic → `key`, `hash`, `bytes`, `minzoom`, `maxzoom`, `bbox`, `sourceLayers`, `promoteId`) đọc từ header PMTiles, và `external{}` (thửa 2016, GBA bản Leaflet). PMTiles: `public, max-age=31536000, immutable`; manifest `no-cache, max-age=60`; mọi file < 450 MB (`warnings: []`).

## Bảo vệ chi phí

Object phiên bản dưới `gs://hue-infra-data-us/maplibre/`; app đọc qua Worker
`/gcs/maplibre/...` (Range PMTiles).

### Cache-Control (object + mép Worker)

- `maplibre/<tên>.<hash>.pmtiles` và `maplibre/glyphs/**.pbf` → `IMMUTABLE`
  (`public, max-age=31536000, immutable`) qua `cacheControlFor()`.
- `maplibre/data-manifest*.json` → `INFRA_JSON` (`max-age=60, must-revalidate`).

### Giới hạn tần suất `/gcs` và `/api`

- Cloudflare Workers Rate Limiting binding (`wrangler.jsonc` → `ratelimits`), khóa
  `cf-connecting-ip`. Gói Free dùng được.
- Binding vắng (local/CI) → fallback `Map` trong bộ nhớ isolate.
- `/gcs/maplibre/*`: **1200 req/phút/IP** — một người pan/zoom nhanh phát vài trăm
  Range/phút; 1200 chừa dư mà vẫn cắt kéo tile hàng loạt. Không nới ngưỡng `/api`
  (600 / 2000 tile / 300 osmClip) hay `/gcs` khác (2000).

### Chặn bot rẻ trên `/gcs/maplibre/*`

Worker trả **403** khi không có `Origin`/`Referer` cùng host với request (worker
đang phục vụ, kể cả preview `*.workers.dev`) **và** `User-Agent` khớp scraper phổ biến
(`curl`, `wget`, `python-requests`, `Go-http-client`, `scrapy`, `HeadlessChrome`, …).
Request cùng-origin của app đi bình thường; Range vẫn chuyển tiếp (app PMTiles gửi
Range kèm Origin). Không mở cửa bot tìm kiếm trên `/gcs`.

### Rủi ro còn lại (chờ quyết định)

URL trực tiếp `https://storage.googleapis.com/hue-infra-data-us/maplibre/...` vẫn
công khai nếu bucket/object cho anonymous read — bot có thể bỏ qua Worker.

Phương án (chưa làm, **không đổi quyền bucket** trong PR này):

1. Chỉ đọc `maplibre/` qua Worker (signed / authorized bucket read), hoặc
2. Bỏ public trên prefix `maplibre/` và chỉ proxy từ Worker.

Owner chọn trước khi đụng IAM bucket.
