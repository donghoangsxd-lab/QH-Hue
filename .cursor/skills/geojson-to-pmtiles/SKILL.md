---
name: geojson-to-pmtiles
description: >-
  Quy trình đang dùng trong repo để dựng PMTiles từ GeoJSON (hoặc GeoJSONL).
  Dùng khi được giao chuyển lớp sang PMTiles, dựng lại tile QHPK/QHC/QHCT, thửa 2016,
  dấu chân công trình, hoặc hỏi lớp nào đang nạp tile và lớp nào vẫn GeoJSON.
  Không dùng cho raster QHC, QH756, hay chuyên ngành.
---

# GeoJSON → PMTiles

Chỉ ghi lệnh và tham số có trong repo. Không bịa cờ `tippecanoe` / `tile-join`. Repo **không** gọi `tile-join`. Không có lệnh `pmtiles show` hay `pmtiles verify`.

Không đọc, không in nội dung GeoJSON, JSONL, hay file `.pmtiles` vào hội thoại. Chỉ `ogrinfo -so`, `jq` đếm, `wc -c`.

## Phạm vi áp dụng

Cùng lưới zoom và cùng lớp MVT `lots` thì QHPK và QHC 1/10.000 đi **một** lệnh (`buildOne` trong `scripts/build-qhpk-pmtiles.mjs`). Web nạp cả hai bằng `qhpkTileLayer.js` (`qhpkTiles.js`: `tileRootOf`, `QHPK_TILE_*`). Đồ án không có trong index vẫn vẽ GeoJSON.

| Lớp | Web đang nạp | Script tạo tile | Zoom / layer / thuộc tính |
|---|---|---|---|
| QHPK 1/2.000 | PMTiles `public/data/qhpk-pilot/<slug>.pmtiles` qua `qhpkTileLayer.js`. `?lotTiles=0` thì chỉ ranh, tick mới tải GeoJSON gốc | `node scripts/build-qhpk-pmtiles.mjs` | z10–16, layer `lots`. Xem mục QHPK/QHC |
| QHC 1/10.000 (kể cả đô thị trung tâm `qhc-trung-tam`) | Cùng `qhpkTileLayer.js`, file `public/data/qhc10-tiles/<slug>.pmtiles`. `qhc2045Layer.js` bỏ vẽ lô GeoJSON khi tile bật (`dropLand`); ranh/khung/giao thông vẫn JSON | `node scripts/build-qhpk-pmtiles.mjs --qhc` | **Cùng** zoom, layer, geojson-vt với QHPK. Khác đầu vào và thư mục ra |
| QHCT ghi tỷ lệ 1/2000 | Coi là QHPK (`planLevelOf` trong `generalPlan.js`). Có thể nằm trong `qhpkTileIndex.js` | Cùng lệnh QHPK | Cùng QHPK |
| QHCT 1/500 | PMTiles `public/data/qhct-tiles/<slug>.pmtiles` qua `qhpkTileLayer.js` (`QHCT_TILE_SCHEMES`). Tick đồ án mới hiện lô (khác QHPK/QHC lazy). Ranh/GeoJSON khi `?lotTiles=0` hoặc thiếu tile | `node scripts/build-qhpk-pmtiles.mjs --qhct` | Cùng z10–16, layer `lots`, thuộc tính như QHPK; **chỉ QH** (`dropHt`). **Không** đọc `co-cau-phan-lo` (lớp phân lô riêng). Lọc thêm layer «Cơ cấu phân lô» / «Phân ô» / mốc giới. Audit màu: `scripts/audit-qhct-land-colors.mjs` / `test-qhct-land-colors.mjs` (CI ≤2%). HT SDĐ → `hien-trang`, không vào tile. Nguồn `data/qhct-src/` hoặc GCS / chuyên ngành. Index `qhctTileIndex.js` |
| QH phân lô (cơ cấu phân lô QHCT) | PMTiles riêng `public/data/qhct-phanlo-tiles/<slug>.pmtiles` qua `qhctPhanLoLayer.js` (`#chk_qh_phanlo` trong Lớp nền). Không trộn vào tile QH SĐĐ. Chỉ nạp khi bật; hiện từ z16+ | `node scripts/build-qhct-phanlo-pmtiles.mjs` | z16–18, layer `lots`, thuộc tính `i`/`s`/`c`/`a` (id, slug, mã lô, diện tích). Nguồn `.cache/gishue` (cocau / cocauphanlo / phanlosannen). Index `qhctPhanLoTileIndex.js`. Bản sao `data/qhct-phanlo-src/` không commit |
| QHC 1/25.000 (QĐ 108) | GeoJSON `qhc2045.js` (`dinhhuong.json`, `giaothong25.json`, …) + raster `qhcRasterLayer.js`. `--qhc` bỏ `scale === 25000` và `catalogScheme === 'qhc-hue-2045'` | Không có PMTiles vector | — |
| QHTP / QH756 | GeoJSON `public/data/qh756/sdd.json` + `labels.json` (`qh756SddLayer.js`) | Không có | — |
| Thửa địa chính 2016 | PMTiles lớp `thuadat`, URL từ `getCadastreInfo` (`cadastreLayer.js`). Không đi `qhpkTileLayer.js` | `scripts/cadastre-to-pmtiles.mjs` | z15–16, layer `thuadat`. Mục riêng |
| Dấu chân công trình (GBA) | PMTiles lớp `gba` (`gbaLayer.js`, `getGbaInfo`) | `scripts/build-gba.py` (tippecanoe, GeoJSONL) | z13–16, layer `gba`, chỉ thuộc tính `c`. Mục riêng |
| Chuyên ngành | GeoJSON / zip. `scripts/build-chuyen-nganh.js` ghi «Không dựng pmtiles» | Không có | — |
| HTKT | GeoJSON. `docs/htkt-architecture.md` nhắc `data/htkt/v1/htkt.pmtiles` | Không có script | TODO: mới là ghi chú kiến trúc, chưa dựng |

Raster QHC (`scripts/gishue-raster-tiles.mjs`) là ảnh, không phải PMTiles.

## Công cụ

Lô QHPK/QHC và thửa: `npm ci`. Gói đã khóa trong `package.json`: `geojson-vt`, `vt-pbf`, `pmtiles`, `@mapbox/vector-tile`, `pbf`, `@turf/turf`. Script tự ghi header PMTiles v3 + MVT gzip. Không cần binary `tippecanoe` cho hai pipeline này.

Dấu chân: `python3 -m pip install --user 'duckdb==1.4.2'` (cùng bản AGENTS.md) và `tippecanoe` trên PATH. Repo không ghi lệnh cài `tippecanoe`. TODO: cách cài trên máy chưa có binary.

## Không in GeoJSON

```bash
ogrinfo -so <file.geojson> <layer>
jq '.features | length' <file.geojson>
jq '.parcels | length' <su-dung-dat.json>
wc -c <file.pmtiles>
```

`jq` chỉ để đếm. Không `jq .`, không `head` file hình học, không dán thuộc tính từng lô.

## QHPK 1/2.000 và QHC 1/10.000 (cùng tham số tile)

Script không đổi CRS. Tọa độ phải đã là độ (kinh, vĩ). `lon2x` / `lat2y` là Web Mercator. Đồ án gisHue được `scripts/gishue-import.mjs` chuyển VN-2000 → WGS84 **trước** bước này. Nhét file mét vào đây thì tile sai. Script không gọi `ogr2ogr`.

Giữ polygon / multipolygon. Bỏ hình khác và lô không có `id`. Thuộc tính ghi vào tile (tên ngắn):

| Khóa | Nguồn |
|---|---|
| `i` | `id` |
| `s` | slug đồ án |
| `l` | `layer` |
| `n` | `name` (hạ tầng: `name` hoặc `lotCode`) |
| `k` | `I` nếu `kind === 'INFRA'`, không thì `D` |
| `ph` | `tilePhase`, không có thì `HT` hoặc `QH` |
| `g` | `1` nếu thiếu mã lô / tầng / mật độ / FAR (tem); giao thông và HT/INFRA không gắn |
| `c` | chỉ khi parcel có `tone` |

Đô thị trung tâm (`public/data/qhc2045/sdd.json`): cùng `buildOne`. `ph` thành `S0`/`S1`/`S2`, có thể có `c`, bỏ đối tượng mã biển `31`. Metadata `vector_layers.fields` không liệt kê `c`.

**Zoom**

- z13–16: hình đầy đủ (bấm lô, tem). `geojson-vt`: `maxZoom`/`indexMaxZoom` = 16, `tolerance: 0`, `extent: 4096`, `buffer: 64`. Không simplify.
- z10–12: gộp lô kề cùng màu TT16 + `ph` + `k` (`union`), `simplify` tolerance = một pixel tại zoom đó (`360 / (256 * 2^z)`), bỏ mảnh nhỏ hơn ~1 px². `geojson-vt`: `tolerance: 1`, `buffer: 128`. Không tem (`i` rỗng, `g` = `0`).

Lý do nằm ở đầu `scripts/build-qhpk-pmtiles.mjs`: zoom thấp chỉ tô màu; zoom 13 trở lên giữ từng lô. Không có cờ `--drop-densest` / `--coalesce` vì không dùng tippecanoe.

Mỗi file phải ≤ 25 MiB (hạn asset Worker). Vượt thì script xóa file và không ghi đè index cũ — đồ án đó vẫn GeoJSON.

### Lệnh QHPK

```bash
node scripts/build-qhpk-pmtiles.mjs
node scripts/build-qhpk-pmtiles.mjs --schemes slug-a,slug-b
node scripts/build-qhpk-pmtiles.mjs --all
node scripts/build-qhpk-pmtiles.mjs --from-tiles
```

- Không đối số: mọi bản sao đã có trong `data/qhpk-pilot/<slug>/su-dung-dat.json` (gitignore, không commit).
- `--all`: mọi đồ án `planLevelOf(tên) === 'QHPK'` trong `public/data/su-dung-dat-index.json` (`projects/<slug>/su-dung-dat.json`). Thiếu bản sao thì tải GCS một lần.
- `--schemes`: danh sách slug, cũng tải GCS nếu thiếu.
- `--from-tiles`: chỉ thêm z10–12 vào `public/data/qhpk-pilot/*.pmtiles` đã có. Không tải GCS, không đọc lại GeoJSON.

Tên lấy từ catalog (`row.name`), không lấy `doc.tenQH`.

Ra: `public/data/qhpk-pilot/<slug>.pmtiles` và gộp `public/js/qhpkTileIndex.js` (`slug`, `name`, `bbox`). Đồ án lỗi lần này không xóa mục index đã có. Tóm tắt: `/tmp/qhpk-build-summary.json` và một dòng JSON trên stdout.

### Lệnh QHC 1/10.000

```bash
node scripts/build-qhpk-pmtiles.mjs --qhc
node scripts/build-qhpk-pmtiles.mjs --qhc --schemes slug-a,slug-b
```

Cùng `buildOne` (zoom, layer, tolerance, buffer). Khác nguồn và nơi ghi.

**HT và QH luôn tách — không bao giờ chung một PMTiles.**

| Pha | File tile / nguồn | Hiển thị web |
|---|---|---|
| QH (quy hoạch SDĐ) | `qhc10-tiles/<slug>.pmtiles` (`ph=QH` hoặc `S0–S2` trung tâm) | Lớp tile `qhpkTileLayer` khi cấp QHC 1/10.000 |
| HT (hiện trạng SDĐ) | **Không** vào PMTiles. GeoJSON / `hien-trang.json` / pack `hien-trang.project.json` / `linkedLots` / `QHC_STATIC_PACK` / chuyên ngành `sdd/hien-trang/*.geojson` | Bật lớp `hien-trang` → `ensureQhcHtLots` → `composeNow` → `landParcels` (DXF) / chip «Hiện trạng». `drawLandsOn` giữ `phase === 'HT'` khi tile QH bật. **Quan trọng:** khi `plan-on` (#mapPlan phủ kín), phải vẽ GeoJSON HT lên `planMap` (không chỉ `#map` bị che — nếu không chỉ còn viền ranh). |

Cách ít rủi ro đang dùng: **(a)** HT = GeoJSON lazy khi bật lớp (pack ~1–2 MB/đồ án). Không dựng `qhc10-tiles-ht/` trừ khi sau này overview HT quá nặng. `composeNow` bỏ GeoJSON QH khi tile đã vẽ QH (`tilePaintsQh`). Không bao giờ vẽ HT chung với QH trong cùng PMTiles.

Nguồn build tile QHC (theo thứ tự trong script), **chỉ** file QH:

1. GCS / bản sao `projects/<slug>/su-dung-dat.json` (`data/qhc10-src/<slug>/`). **Không** đọc `hien-trang.json` vào tile.
2. Nếu GCS lỗi: pack local `LOCAL_PACK` → chỉ `su-dung-dat.project.json`. File `hien-trang.project.json` giữ cho web HT.
3. Không có hàng index: `chuyen-nganh/<slug>/sdd/` qua `parcelsFromCollection(..., 'QH')`, bỏ thư mục/file khớp `hien-trang`.
4. Luôn thêm `qhc-trung-tam` từ `public/data/qhc2045/sdd.json` (giai đoạn `tilePhase` S0/S1/S2 — không phải lớp hiện trạng đồ án).

Mọi nguồn còn lọc `keepQhParcel` (bỏ `phase === 'HT'` trừ khi có `tilePhase`). Build fail nếu feature tile còn `ph === 'HT'`.

Bỏ QHC tỷ lệ 1/25.000. Ra: `public/data/qhc10-tiles/<slug>.pmtiles` và `public/js/qhcTileIndex.js` (thêm `root: "qhc10-tiles"`; trung tâm có `center: true`). Tóm tắt: `/tmp/qhc-build-summary.json` (có `droppedHt` / `features` từng slug).

#### Lỗi đã gặp (2026-12-05, PR #230 → sửa #240)

Build `--qhc` lần đầu gộp cả `hien-trang` + `su-dung-dat` vào cùng PMTiles → bản đồ trộn nền thửa HT với lô QH. Sửa tile chỉ QH. **Không xóa HT:** web nạp lại HT bằng GeoJSON khi bật lớp hiện trạng (`projectFiles.ensureQhcHtLots` / `QHC_STATIC_PACK`). Nguồn gisHue đúng; lỗi ở bước chuyển tile + thiếu đường HT sau lazy.

### Đăng ký để web nạp

Index JS là danh sách đồ án. `qhpkTiles.js` xuất `QHPK_TILE_SCHEMES` / `QHC_TILE_SCHEMES`. `qhpkTileLayer.js` mở `data/<root>/<slug>.pmtiles?v=<hash>` (`root` mặc định `qhpk-pilot`; hash từ `dataManifest.js`). Cùng lưới z10–16, layer `lots`. **Sau mọi rebuild tile/JSON:** `node scripts/build-data-manifest.mjs` rồi commit `public/data/data-manifest.json` + `public/js/dataManifest.js` (CI `test-data-manifest.mjs`). Không dùng `SHELL_V`/`GBA_V` cho lô QH.

Không đẩy từng file QHPK/QHC lên GCS trong script này. File nằm trong `public/` để Worker phát tĩnh. `data/qhpk-pilot/` và `data/qhc10-src/` là bản sao nguồn, không commit.

### Kiểm tra QHPK/QHC

Script tự đọc lại archive bằng thư viện `pmtiles`: mọi `id` phải có ở z16 (`uniqueAt`), thiếu thì fail. Không in từng feature.

**Bắt buộc sau mỗi lần build QHC** (không dán GeoJSON vào hội thoại — chỉ đếm):

1. So số feature tile (`features` / dòng `QH=` trên stdout) với số lô file QH web cũ từng dùng:
   - pack local: `jq '.parcels | length' public/data/qhc-*/su-dung-dat.project.json`
   - GCS/backup: `jq '.parcels | length' data/qhc10-src/<slug>/su-dung-dat.json`
   - chuyên ngành: `jq '.features | length' …/sdd/quy-hoach/*su-dung-dat.geojson`
2. `droppedHt` (hoặc số feature `hien-trang*.json` / `hien-trang/` bị bỏ) phải &gt; 0 nếu nguồn có HT; tile không được còn `ph=HT`.
3. QHPK: xác nhận input vẫn chỉ `su-dung-dat.json` (không thêm `hien-trang`).

```bash
wc -c public/data/qhpk-pilot/<slug>.pmtiles
wc -c public/data/qhc10-tiles/<slug>.pmtiles
node scripts/test-qhpk-tiles.mjs
node scripts/test-tiles-soak.mjs
SOAK_LEVEL=qhct SOAK_MS=180000 node scripts/test-tiles-soak.mjs
```

Test đối số header byte 0–7 = `PMTiles`, zoom 10 và 16, số file khớp index, mỗi file &lt; 25 MiB. Soak (`test-tiles-soak.mjs`): Playwright headless + `--expose-gc`, lộ trình Huế → Phú Lộc → Chân Mây (zoom 11–15, click lô), mặc định 5 phút (`SOAK_MS`), stub `/api` local. `SOAK_LEVEL=qhc10` (mặc định) phải FAIL trên code cũ (`EXPECT_FAIL=1`, `thrashRedraw`) và PASS sau sửa; `SOAK_LEVEL=qhpk` để so sánh cùng `qhpkTileLayer`; `SOAK_LEVEL=qhct` lộ trình An Cựu / Phong Điền (tick lô QHCT). Assert heap phút 2→5 ≤ ~20% sau GC; chụp trước/sau. Mọi PR đụng `qhpkTileLayer.js` / PMTiles phải chạy soak và báo bảng số liệu. Xem trên web: trục B, cấp QHPK / QHC 1/10.000 / QHCT 1/500. `?lotTiles=0` tắt tile (lô GeoJSON). Không curl production để «cho chắc».

## Thửa 2016 (tham số khác)

Đầu vào là GeoJSON từng xã do `scripts/cadastre-to-shp.js` ghi (`<in>/<huyện>/<mã>-<tên>/*.geojson` + `danh-muc-xa.json`). `gserver-to-shp.js` nhận WGS84 hoặc để nguyên mét VN-2000 (ghi `.prj`). `cadastre-to-pmtiles.mjs` **không** đổi CRS; `lon2x` coi tọa độ là độ. TODO: repo không ghi xã 2016 đã là WGS84 trước khi tile. Nếu `ogrinfo -so` ra mét thì dừng, đừng chạy tile.

Bỏ mọi thuộc tính gốc. Giữ: `m` mã xã, `t` tờ, `s` thửa, `a` diện tích, `l` loại đất, `d` địa chỉ. `tenchu` đã bị `cadastre-to-shp.js` loại (`PRIVATE_FIELDS`).

```bash
node --max-old-space-size=5120 scripts/cadastre-to-pmtiles.mjs --in "<thư mục ThuaDat-2016>" --out "<thư mục _web>"
```

`geojson-vt`: `maxZoom` 16, `indexMaxZoom` 5, `tolerance` 3, `extent` 4096, `buffer` 64. Layer `thuadat`, zoom **15–16** (không có z10–12, không dissolve). Gzip MVT. Kèm `index/xa.json` và `index/<maxa>.json`.

Ra: `<out>/thuadat-2016.pmtiles`. Script in một dòng JSON: đường dẫn, MB, số xã, số feature, số tile, `verify` (mẫu một thửa giữa danh sách mỗi xã). `notFound` khác rỗng là lỗi.

Đưa lên bucket: object `cadastre/thuadat-2016.pmtiles` và `index/`. `config/gcsCachePolicy.mjs` gắn `immutable` cho đúng khóa đó. `scripts/apply-gcs-cache.mjs` liệt kê file này. Lệnh `gcloud storage cp` **không** nằm trong `cadastre-to-pmtiles.mjs` (có trong comment `build-gba.py` cho dấu chân). TODO: không có script upload thửa riêng. Web lấy URL qua `action=getCadastreInfo`, không hard-code trong layer. Range: `api/pmtilesRange.js` khóa `cadastre`, hoặc `/gcs/cadastre/thuadat-2016.pmtiles`.

## Dấu chân GBA (tippecanoe, không phải FeatureCollection)

Nguồn là parquet, không phải file GeoJSON đồ án. `scripts/build-gba.py` gán `EPSG:4326`, xuất GeoJSONL `/tmp/gba/buildings.jsonl` (mỗi dòng một Feature, chỉ `properties.c` = nhóm chiều cao). Rồi:

```bash
python3 scripts/build-gba.py
```

Lệnh tippecanoe trong script (đừng thêm cờ):

```text
tippecanoe -o public/data/gba/buildings.pmtiles --force --layer=gba
  --minimum-zoom=13 --maximum-zoom=16
  --drop-smallest-as-needed --extend-zooms-if-still-dropping
  --maximum-tile-bytes=2500000 --no-feature-limit
  --simplify-only-low-zooms --no-tiny-polygon-reduction-at-maximum-zoom
  --include=c --attribute-type=c:int --read-parallel
```

`--drop-smallest-as-needed` vì tile z thấp không chứa hết dấu chân. `--simplify-only-low-zooms` và `--no-tiny-polygon-reduction-at-maximum-zoom` giữ hình ở z16. `--include=c` bỏ mọi thuộc tính khác. `GBA_SKIP_TILES=1` giữ file pmtiles cũ nếu đã có.

`scripts/drop-ntd-footprints.py` và `scripts/restore-ntd-footprints.py` gọi lại tippecanoe cùng zoom/layer/cờ drop. Restore không truyền `--attribution` / `--description`.

Ra: `public/data/gba/buildings.pmtiles` (gitignore, ~vượt 25 MiB, `.assetsignore` không đưa vào Worker). Đẩy:

```bash
gcloud storage cp public/data/gba/buildings.pmtiles gs://hue-infra-data-us/gba/buildings.pmtiles
```

Rồi `scripts/apply-gcs-cache.mjs` (`immutable`). Web: `getGbaInfo` + `gbaLayer.js` Range. Worker cũng proxy `data/gba/buildings.pmtiles` (`worker/index.js` tập `LARGE`). Log script chỉ in số MB. Không có `uniqueAt`.

## Chi phí

Tile là file tĩnh. Trình duyệt kéo HTTP Range, không dựng tile trên Cloud Run hay Worker mỗi request.

- QHPK/QHC: asset trong repo / CDN Worker, mỗi file ≤ 25 MiB, `?v=<sha1-12>` từ `build-data-manifest.mjs`. Đổi nội dung thì chạy lại manifest, không ghi đè im lặng. Không nhân Class B GCS cho từng ô.
- Thửa và dấu chân: GCS `public, max-age=31536000, immutable`. Mỗi ô là Class B (GET Range). `api/pmtilesRange` có trần tần suất (`pmtiles-range`). Đừng tính lại parquet/GeoJSON trên máy chủ.
- `--all` / `--qhc` thiếu bản sao thì một GET GCS cả file nguồn (Class B), không phải theo ô.
- Không thêm cron. Không curl vòng lặp vào production.

## CI

`.github/workflows` không gọi các script tile. Kiểm tra local: `node scripts/test-qhpk-tiles.mjs` (không tải mạng). `scripts/test-worker.mjs` chỉ kiểm route Range, không đọc tile thật.
