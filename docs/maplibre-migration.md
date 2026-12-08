# Di chuyển Leaflet → MapLibre GL JS (STEP 0 — inventory & thiết kế)

Tài liệu chỉ mô tả thiết kế. **Không đổi mã ứng dụng ở bước này.** Leaflet giữ production đến hết bước 13. MapLibre GL JS + PMTiles tĩnh dựng sau `?engine=maplibre`. Ngày inventory: 2026-12-08 (worktree từ `origin/main`).

Đo đếm tại thời điểm STEP 0 (không đọc nội dung GeoJSON/PMTiles):

| Chỉ số | Giá trị |
|--------|---------|
| File gọi `L.` (`public/js` + `scripts`) | **79** file |
| Lần gọi `L.<API>` | **~820** |
| `public/data` | **~129 MB**, **171** file `.pmtiles` |
| GeoJSON/JSON lớn (kích thước file) | `qh756/sdd.json` ~16 MB · `qhc2045/dinhhuong.json` ~6,1 MB · `qhc2045/sdd.json` ~5,3 MB · `chuyen-nganh/index.json` ~4,5 MB · `gba/agg.json` ~3,7 MB |
| Nền đường phố hiện tại | MapLibre **nhúng trong Leaflet** (`basemap.js` + `@maplibre/maplibre-gl-leaflet`) — chưa phải engine độc lập |
| Hoa văn TT16 | `TT16_PATTERN_ZOOM = 16` trong `tt16Symbols.js`; `qhpkTileLayer.js` vẽ Canvas2D (fill/hatch/stroke) |
| 3D | `phanTich3d.js` dùng **deck.gl** (`Deck`, `PolygonLayer`, `PathLayer`, …) |
| CAD / VN-2000 | `cadImport.js`: `HUE_3` kinh tuyến 107°00' (`k0` 0,9999); `HUE_107_45` 107°45' + 7 tham số QĐ 05/2007 — **không dùng 108°** |
| Vùng phục vụ | `serviceArea.js` + Overpass (trình duyệt/Cloud Run) + GEE roads; đẳng thời mạng qua `api/gee.js` (OSRM) |

---

## 1. Chuẩn toàn cục (bắt buộc mọi PR MapLibre)

1. **Preview mỗi PR:** mở app local (Wrangler `--local` cổng 8787 hoặc cổng tĩnh đã thống nhất) với `?engine=maplibre` khi bước đó đã có engine; Leaflet PR vẫn preview bình thường. Không gọi production để «cho chắc».
2. **Ảnh so sánh TT16:** chụp từ app thật, **đóng panel Giới thiệu**, cùng khung nhìn / cùng lô (ưu tiên mẫu đã có trong `scripts/shot-qhpk-*.mjs`). Leaflet vs MapLibre cạnh nhau trong mô tả PR khi đụng hoa văn/lô.
3. **Soak pan/zoom 5 phút:** không tăng heap đáng kể (cùng tinh thần `scripts/test-tiles-soak.mjs`: heap phút 2→5 ≤ ~20%, stub `/api`). MapLibre bước sau phải có bản soak tương đương.
4. **CI parity:** các kiểm thử lõi (`test-core-ui.mjs`, gesture/zoom, lot click, TT16 pattern, data-manifest, …) phải xanh trên cả đường Leaflet (mặc định) và đường MapLibre khi feature đã port — tên kiểm thử xem mục 3.
5. **Ghi GCS:** mọi Class A (ghi / liệt kê / metadata / copy) cần **owner duyệt trước**. STEP 0 không ghi bucket.
6. **Song song tối đa 2–3 agent.** Phân thư mục:
   - `public/js/maplibre/` — engine + lớp GL
   - `public/js/workers/` — worker router / precompute client
   - `scripts/` — tippecanoe, tile-join, merge schema, glyph
7. **File dùng chung** (`SHELL_V` / `gbaVersion.js` / `sw.js`, `whats-new.json`, `index.html`, `AGENTS.md`, `.cursor/rules/modules.mdc`): **một agent sửa một lúc**. STEP 0 **không** bump `SHELL_V` (không đụng file app nạp).
8. **Build dữ liệu (tippecanoe / tile-join):** chạy trên **Linux** (CI hoặc máy Linux). Không dựa tippecanoe native Windows.
9. **Chi phí gần 0** ở bước thiết kế/prototype: không vòng lặp Playwright production, không HEAD/GET GCS hàng loạt, không Earth Engine trừ khi owner duyệt.

---

## 2. Inventory Leaflet → MapLibre

### 2.1 Nhiều instance bản đồ

| Instance | File | Cách tạo | Ghi chú / đường MapLibre |
|----------|------|----------|---------------------------|
| Bản đồ chính | `mapEngine.js` | `L.map('map', …)` | Engine GL chính; `map.remove()` sau in (mục 8–9) |
| So sánh / chia đôi | `planMap.js` | `L.map('mapPlan', …)` | Đồng bộ tâm/zoom; **`planMap.remove()` khi tắt so sánh** |
| Định vị ảnh (geo) | `scanGeoref.js` | `L.map('#sgMap', …)` | Bản đồ WGS84 phụ |
| Định vị ảnh (pixel) | `scanGeoref.js` | `L.map('#sgImg', { crs: L.CRS.Simple, … })` + `L.imageOverlay` | **Có** `latLngToLayerPoint` trên `ScanOverlay._apply` (góc ảnh → điểm layer). `layerPointToLatLng` không dùng trực tiếp; có `project`/`unproject` nội bộ. **Khuyến nghị:** nguồn `image` MapLibre với **4 góc tọa độ địa lý**, hoặc `map.project()` / `unproject()` — bỏ `CRS.Simple` |
| Điều chỉnh cục bộ (preview) | `localAdjust.js` | `L.map(el, { preferCanvas: true, … })` | Map phụ; giới hạn WebGL đồng thời |
| Chấm điểm «nguồn» | `chamDiemNguon.js` | *không* tạo `L.map` | Chỉ bảng nguồn tiêu chí (`ALL.map`). Vẽ bản đồ qua `chamDiemMap.js` trên map chính |
| Script build hướng thoát | `scripts/build-huongthoat.js` | `L.map('m', …)` | Công cụ offline; có thể giữ Leaflet hoặc chuyển sau |

### 2.2 Bảng file dùng `L.` (app)

Cột **Bước** = bước roadmap port UI (5–11). Rủi ro: T thấp / TB trung bình / C cao.

| File | MOD | API Leaflet chính | Thay bằng MapLibre / ghi chú | Bước | Rủi ro |
|------|-----|-------------------|------------------------------|------|--------|
| `mapEngine.js` | 05/06/08/09/10 | `map`, `layerGroup`, `geoJSON`, `DomEvent`/`DomUtil`, `marker`/`divIcon`/`circleMarker`, `canvas`/`svg`, `polygon`/`polyline`/`circle`, panes | `maplibregl.Map` + sources/layers; marker HTML qua Marker hoặc DOM; buffer = fill/line; đo/popup tách module | 5→9 | C |
| `planMap.js` | 07 | `map`, `layerGroup`× nhiều, `geoJSON`, `canvas`, `polyline` | Map GL thứ hai + sync move; gỡ khi đóng split | 5,7 | C |
| `basemap.js` | 05 | `tileLayer`, `GridLayer`, **`maplibreGL` (plugin)** | Nguồn raster/satellite native; Liberty style trực tiếp (bỏ plugin Leaflet) | 5 | TB |
| `qhpkTileLayer.js` | 07 | `GridLayer.extend`, Canvas2D fill/hatch/stroke, `geoJSON`/`circleMarker`/`tooltip` | PMTiles protocol + fill/line/symbol; hatch TT16 = image/sdf pattern hoặc custom layer; click queryRenderedFeatures | 6 | C |
| `projectLayer.js` | 07 | `geoJSON`, panes, `featureGroup`, HatchCanvas `Layer` + `latLngToLayerPoint`, `divIcon` | fill/line + filter `bi_thay_the`; outline/glow = line layers; nhãn symbol | 6 | C |
| `qhc2045Layer.js` | 07 | `geoJSON`, `featureGroup`, `canvas`, `DomEvent`, `latLngToLayerPoint` (hit đường) | vector source + line hit-width; nhãn | 6 | C |
| `qhctLayer.js` | 07 | `geoJSON`, `DomEvent`, `svg`/`canvas` | PMTiles QHCT + filter | 6 | TB |
| `qhctPhanLoLayer.js` | 07 | `GridLayer`, `popup` | vector/raster tile riêng z≥16 | 6 | TB |
| `qh756SddLayer.js` | 07 | `geoJSON`, `Layer`, `latLngToLayerPoint` (nhãn) | GeoJSON/PMTiles + symbol; promoteId | 6 | TB |
| `qhcRasterLayer.js` | 07 | `TileLayer`/`tileLayer` | `raster` source | 6 | T |
| `generalPlanUi.js` | 07 | `geoJSON`, `featureGroup` | fill/line | 6 | T |
| `projectCover.js` | 07 | `geoJSON`, `featureGroup` | fill xanh/đỏ độ phủ | 6 | TB |
| `projectReview.js` | 07 | `geoJSON`, `circle`/`circleMarker`, `svg` | highlight review | 6 | T |
| `adjustLayer.js` | 07/11 | `geoJSON`, `TileLayer`, `DomEvent`, `latLngToLayerPoint` | overlay điều chỉnh + scan | 11 | C |
| `scanGeoref.js` | 07/12 | 2×`map`, `CRS.Simple`, `imageOverlay`, `latLngToLayerPoint`, markers | image source 4 góc **hoặc** `project` | 11 | C |
| `schemeSddScan.js` | 07 | (qua scanGeoref) | cùng scan | 11 | TB |
| `localAdjust.js` | 11/12 | `map`, `geoJSON`, `marker` | map phụ GL có trần | 11 | TB |
| `adjustImport.js` | 11/12 | `geoJSON`, `circleMarker`, `svg`/`canvas` | preview import | 11 | TB |
| `cadImportUi.js` | 12 | `geoJSON`, `circleMarker`, `featureGroup` | preview DXF đã chuyển WGS84 | 11 | TB |
| `cadastreLayer.js` | 06/22 | `GridLayer`/PMTiles, `geoJSON`, `svg`, `DomEvent` | vector tile thửa + query | 6 | C |
| `sketchLayer.js` | 09 | `polygon`/`polyline`/`circle`, `featureGroup`, `DomEvent`, `CRS`, `latLngToLayerPoint` | draw = GeoJSON source động hoặc MapboxDraw-tương đương; snap | 9 | C |
| `vertexHandles.js` | 09 | `divIcon`, `marker`, `DomUtil`/`DomEvent` | HTML markers / custom | 9 | TB |
| `lotShapeEdit.js` / `lotEdit.js` | 11 | `divIcon`, `DomEvent`, `geoJSON` | edit vertices trên GL | 9–11 | C |
| `bldgDraw.js` | 09/22 | `polygon`/`polyline`, `DomEvent` | draw building | 9 | TB |
| `drawAssist.js` | 09 | `point` | helper → `map.project` | 9 | T |
| `printLayout.js` | 09 | `GridLayer`, `Path` (nhận diện canvas maplibre đã có) | chụp GL `preserveDrawingBuffer` / pixelRatio (mục 9) | 9 | C |
| `printVector.js` | 09 | `Path`, `LineUtil`, hình học Leaflet | path từ query hoặc raw geom | 9 | TB |
| `investLayer.js` | 07/23F | `geoJSON`, `marker`/`divIcon`, `canvas` | fill ranh + symbol pin | 8 | TB |
| `apartmentLayer.js` | 16/23F | `layerGroup`, `divIcon`, `geoJSON` | symbol | 8 | T |
| `htktMarkers.js` | 23C | `divIcon` | symbol/HTML | 8 | T |
| `capNuocQhc.js` | 23C | `geoJSON`, `marker` | line/fill/symbol | 8 | T |
| `chuyenNganh.js` | 07/23 | `geoJSON`, `marker`, `canvas`, `tooltip` | lazy GeoJSON → GL | 8 | TB |
| `chuongTrinhMap.js` | 07 | `geoJSON` | fill | 8 | T |
| `urbanAreaLayer.js` / `dvhcClassLayer.js` / `urbanFocus.js` | 23A | `Canvas`/`geoJSON`/`polyline`/`divIcon` | fill + line dash + badge HTML | 7 | TB |
| `chamDiemMap.js` | 23A | `layerGroup`, `geoJSON`, `DomEvent` | fill theo điểm trên map chính | 7 | T |
| `wardBalance.js` / `islandFlags.js` | 05 | `geoJSON`/`polyline`/`divIcon` | admin helpers | 7 | T |
| `hoverTip.js` | 06/10 | `point`, `latLng`, `stamp` | popup/tooltip DOM + `project` | 5 | TB |
| `mapContext.js` | 10 | `layerGroup`, `marker`, `DomEvent` | menu chuột phải độc lập engine | 5 | T |
| `zoomWindow.js` / `wheelZoom.js` | 05 | `point`/`latLngBounds`, `DomEvent` | box zoom / notch trên GL | 5 | TB |
| `viewFlow.js` / `utils.js` / `satLayers.js` / `immIndicators.js` / `lotOver.js` / `view3dPanel.js` / `faqPanel.js` / `streetView.js` / `app.js` | nhiều | rải rác `latLng`/`circle`/`tileLayer`/`layerGroup` | mỏng; gắn adapter | 5–10 | T |
| `serviceArea` phụ thuộc: `flowAnimation.js` | 08 | `circleMarker`, `canvas` | line-gradient cần `lineMetrics: true` | 8 | TB |
| `geeTiles.js` / `terrainLayer.js` / `floodSim.js` / `drainageLayer.js` / `basinLayer.js` / `treeLayer.js` / `riskLayer.js` / `popEdits.js` | 16/17 | `GridLayer`, `canvas`, vẽ tay | raster GEE + fill; flood bảng 0,1 m (precompute) | 8–10 | TB |
| `gbaLayer.js` / `violateLayer.js` / `lotBuildup.js` / `csdProof.js` / `parcelInfra.js` | 22 | `GridLayer`/`geoJSON`/`Layer` | PMTiles dấu chân / vi phạm | 6–8 | TB |
| `roadNetworkLayer.js` / `customRoads.js` / `osmOpen.js` / `entryFlows.js` / `reviewQueue.js` | 18/11 | `polyline`, `circleMarker`, `geoJSON` | line + edit | 8–11 | TB |
| `terrainProfile.js` | 09 | `CRS`, markers | profile không cần map CRS Simple | 9 | T |
| `sketchExport.js` | 09 | `LatLng` | chỉ kiểu tọa độ | 9 | T |
| `phanTich3d.js` | 09 | *(deck.gl, không `L.` dày)* | `fill-extrusion`; deck chỉ còn `MapboxOverlay` khi cần bóng/.glb | 10 | C |

### 2.3 Scripts có `L.` (không phải runtime app)

| File | Vai trò | Hướng xử lý |
|------|---------|-------------|
| `scripts/build-huongthoat.js` | Map Leaflet tạm khi build | Giữ Leaflet hoặc chuyển tooling riêng |
| `scripts/test-tiles-soak.mjs` | Soak Canvas GridLayer | Bản MapLibre song song sau bước 6 |
| `scripts/test-qhc-outlines.mjs` / `probe-qhpk-overlap-hover.mjs` / `shot-thua65-giaoduc.mjs` / `test-flow-dots.js` | Kiểm thử / chụp | Đổi sang query GL hoặc giữ Leaflet đến parity |

### 2.4 Rủi ro inventory (tóm tắt)

1. **`qhpkTileLayer` Canvas2D + hatch TT16 z≥16** — lõi hiệu năng và đúng ký hiệu; port sai = lệch chú giải / soak heap.
2. **Nhiều map WebGL** (chính + planMap + scan + localAdjust) — dễ hết context; bắt buộc trần + `remove()`.
3. **`scanGeoref` CRS.Simple + `latLngToLayerPoint`** — không có tương đương 1-1; cần image 4 góc hoặc `project`.
4. **Click lô / overlap / `bi_thay_the`** — `fill-sort-key` chỉ sắp vẽ; filter ẩn phần bị ĐCCB; click lấy ưu tiên cao nhất (dễ lệch so Leaflet pane).
5. **In khổ lớn + deck.gl 3D** — texture limit và dual WebGL; in/A0 và 3D là hai nguồn OOM riêng.
6. **CDN Cloudflare 512 MB/file** — file PMTiles gộp có thể vượt; bắt buộc WARN >450 MB và tách Bắc/Nam sông Hương.

---

## 3. Checklist parity (tên kiểm thử / tiêu chí CI)

Mỗi mục phải có tên ổn định để CI hoặc checklist PR đánh dấu. Ưu tiên tái sử dụng script hiện có; thêm hậu tố `-maplibre` khi cần chạy hai engine.

| ID | Tiêu chí | Gợi ý kiểm thử |
|----|----------|----------------|
| `core-ui` | Panel A–F, droplist, Chú giải/Lớp nền/Lớp môi trường, chuông, Giới thiệu | `scripts/test-core-ui.mjs` |
| `title-layout` | Tiêu đề / quick search / safe-area | `test-title-layout.mjs` |
| `map-gesture` | Kéo ≠ click chọn | `test-map-gesture.mjs` |
| `zoom-window` | `#btnZoomWindow` | `test-zoom-window.mjs` |
| `ward-glow` / `ward-geom` | Ranh phường, quầng | `test-ward-glow.mjs`, `test-ward-geom.mjs` |
| `lot-click-project` | Click lô khi đang chọn đồ án (skill lot-click) | checklist + Playwright hẹp |
| `land-multi-pick` | Shift chọn nhiều lô | `test-land-multi-pick.mjs` |
| `tt16-pattern` | Hoa văn đúng từ z16; so ảnh | `test-tt16-pattern.mjs`, shot QHPK |
| `qhpk-toggle-repaint` | Tick đồ án không vẽ đúp / không leak | `test-qhpk-toggle-repaint.mjs` |
| `tiles-soak-5min` | Pan/zoom 5 phút, heap ổn | `test-tiles-soak.mjs` (+ bản maplibre) |
| `qhpk-pan-stable` | Pan cùng zoom giữ ô | `test-qhpk-pan-stable.mjs` |
| `overlap-supersede` | Vùng chồng / ĐCCB ẩn đúng, so sánh bật filter | `test-qhpk-supersede-clip.mjs`, overlap tip |
| `split-pair` | Đồng tâm / lệch tâm; gỡ planMap | thủ công + smoke |
| `measure-sketch` | Đo dài/diện tích, phác thảo, clone ranh | smoke MOD-09 |
| `print-a3` | Xuất A3 đúng khung; A1/A0 stitch | `printLayout` smoke |
| `heatmap-service-area` | Buffer QCVN + mạng (sau precompute) | `serviceArea` mock |
| `cad-vn2000` | HUE_3 / HUE_107_45; **không 108°** | unit `cadImport` |
| `webgl-fallback` | Không WebGL → Leaflet | smoke khởi động |
| `data-manifest` | Hash LF + `?v=` | `test-data-manifest.mjs` |
| `engine-flag` | `?engine=maplibre` bật GL; mặc định Leaflet đến bước 13 | smoke |

---

## 4. Kế hoạch đo baseline (mô tả; đo khi rẻ và local)

**Mục tiêu:** số tham chiếu Leaflet trước khi tối ưu MapLibre — không bắt buộc đo trong STEP 0 nếu máy/CI đắt.

| Chỉ số | Cách đo (local) | Ghi chú |
|--------|-----------------|--------|
| Thời gian pan/zoom | Performance Observer hoặc `moveend` timestamp trung bình 20 lần pan cùng lộ trình soak (Huế→Phú Lộc→Chân Mây) | Stub `/api`; không GCS production |
| First paint lớp lô | Từ mở QHPK/QHC10 đến frame có fill (rAF + cờ layer `idle`) | So `?engine=` khi có |
| Bộ nhớ | `performance.memory` (Chromium) hoặc Playwright `--expose-gc` như soak: heap phút 0 / 2 / 5 | Cùng tiêu chí ≤ ~20% tăng 2→5 |

Chỉ chạy đo khi: đã `npm ci` local, không materialize 144 MB nếu không cần, không đụng bucket ghi.

---

## 5. Schema dữ liệu lô / đồ án (target)

- **`promoteId` toàn cục (string):** `ma_do_an + '_' + id` — dùng `promoteId` MapLibre để feature-state (hover/chọn) ổn định giữa các tile.
- **`thu_tu_uu_tien`:** từ tỷ lệ (QHCT > QHPK > QHC10 > QHC25 > QH756) + ngày phê duyệt (+ số QĐ khi hòa) → ghi vào thuộc tính; map gắn **`fill-sort-key`** / `line-sort-key`.
- **`trang_thai`:** hiện trạng / quy hoạch / hiệu lực (khớp catalog + overlay sổ tay).
- **`loai_dat` chuẩn:** mã TT16 hoặc mã tỉnh (QH756) đã chuẩn hóa; không lẫn alias hiển thị.
- **Diện tích & chỉ tiêu:** precompute (`area_m2` / ha, mật độ, tầng cao, hệ số…) — không tính turf trên main thread mỗi click nếu đã có trong tile.
- **`bi_thay_the`:** phần hình bị điều chỉnh cục bộ / đồ án mới hơn.
  - **Giữ nguyên geometry gốc** trong tile.
  - **Ẩn bằng `filter`** (ví dụ `['!=', ['get', 'bi_thay_the'], true]`), không xóa.
  - `fill-sort-key` **chỉ** thứ tự vẽ; fill bán trong vẫn có thể lộ qua nhau nếu không filter.
  - Bật/tắt filter để **so sánh trước/sau**.
  - **Click:** trong các feature trúng điểm, chọn **ưu tiên cao nhất** (`thu_tu_uu_tien`), không chỉ cái vẽ trên cùng.

**Zoom theo tỷ lệ (hướng):**

| Lớp gộp | Tỷ lệ | Zoom gợi ý (min–max hiển thị chi tiết) |
|---------|-------|----------------------------------------|
| `qhc_10000` | 1/10.000 | ~10–16 (hatch/chi tiết cao theo TT16 ≥16 nếu còn) |
| `qhpk_2000` | 1/2.000 | ~11–18 |
| `qhct_500` | 1/500 | ~14–20 |
| Ranh đồ án | mọi cấp | từ ~9–10; nét hit-width riêng |

File gộp mục tiêu: **`qhc_10000`**, **`qhpk_2000`**, **`qhct_500`**, cộng lớp **ranh đồ án**. Build Linux; nếu một file > **450 MB** → WARN và tách vùng (ví dụ Bắc / Nam sông Hương).

---

## 6. Thứ tự lớp neo (slot trống) + glyph tiếng Việt

Thứ tự cố định (dưới → trên). Slot có thể để layer rỗng / nguồn placeholder để agent song song chèn đúng vị trí:

1. **Basemap / vệ tinh** (raster hoặc style đường phố)
2. **Quy hoạch** (fill lô → hatch/pattern → viền → ranh đồ án)
3. **Ranh hành chính** (phường/xã, đô thị)
4. **Nhãn** (đường, phường, tem đồ án)
5. **Công cụ vẽ / đo** (sketch, measure, handles)

**Glyph PBF tự host (Roboto),** upload GCS (sau duyệt owner), ranges tối thiểu:

- `0–255`
- `256–511`
- `7680–7935` (chữ Latin mở rộng / dấu tiếng Việt trong vùng này tùy subset — kiểm tra đủ á, ê, ô, ơ, ư, đ)

`glyphs` URL trong style trỏ CDN Worker/GCS versioned; không phụ thuộc glyph OpenFreeMap cho lớp nhãn quy hoạch nội bộ.

---

## 7. Giao vận: `data-manifest.json` + PMTiles bất biến

- Mở rộng module manifest/ETag hiện có (`scripts/build-data-manifest.mjs`, `public/js/dataManifest.js`, MOD-14 / MOD-01).
- **`data-manifest.json`:** `Cache-Control` kiểu **no-cache hoặc `max-age=60`** (client luôn kiểm tra phiên bản mới).
- Mục trong manifest trỏ **URL PMTiles có phiên bản** (`?v=<sha>` hoặc path versioned) phục vụ qua **Cloudflare trước GCS** — `public, max-age=31536000, immutable` khi nội dung gắn hash.
- **Giới hạn cache file Cloudflare ~512 MB:** script build **WARN nếu file > 450 MB** và **tách theo vùng** (Bắc/Nam sông Hương hoặc tương đương). Không im lặng upload file >512 MB kỳ vọng edge cache đủ.

---

## 8. Chính sách WebGL

1. **Kiểm tra WebGL lúc khởi động** → thất bại thì **fallback Leaflet** (bỏ qua `?engine=maplibre` hoặc ép leaflet).
2. **Trần số map WebGL đồng thời** (đề xuất: 1 chính + tối đa 1 phụ; scan/localAdjust tuần tự).
3. **`planMap.remove()`** khi đóng so sánh / chia đôi.
4. **`map.remove()`** (hoặc map in tạm) sau khi xong việc in.
5. Source dùng **`line-gradient`** phải tạo với **`lineMetrics: true`**.

---

## 9. In ấn

- **Một frame** trên map kích thước ≈ vùng in, `pixelRatio` cao (~**300/96** ≈ 3,125), không ghép nhiều screenshot DPI thấp cho A3/A2.
- Tăng / kiểm tra **`maxCanvasSize`** MapLibre và **`MAX_TEXTURE_SIZE`** GPU trước khi render.
- **Chỉ stitch ô** khi khổ **A1 / A0** (và lớn hơn) vượt trần texture/canvas.
- Sau in: giải phóng map/WebGL (mục 8).

---

## 10. 3D

- Ưu tiên **`fill-extrusion`** MapLibre cho khối nhà / chỉ tiêu cao độ đã có.
- **Gỡ deck.gl** khỏi đường chính; chỉ giữ **`MapboxOverlay` (interleaved)** khi cần **bóng** hoặc model **`.glb`**.
- Không mở 3D + 2 map GL so sánh cùng lúc nếu vượt trần WebGL.

---

## 11. Precompute (bước 4) — kế hoạch

| Hạng mục | Nội dung |
|----------|----------|
| Đồ thị đường | Walking + vehicle kèm **bề rộng**; nguồn OSM/custom roads đã làm sạch |
| Router JS dùng chung | Cùng mã cho **Node (build)** và **Web Worker (runtime)** trong `public/js/workers/` |
| Bán kính QCVN | Lấy từ bảng app hiện có (`constants` / `ban-kinh-quy-hoach` / `defaultRadius`) — không invent |
| Lưới độ phủ | Thay heatmap GEE runtime bằng lưới precompute (tile hoặc JSON lưới) |
| GEE còn lại | Tile theo **kỳ cố định** + `ward_stats.json` |
| Ngập | Bảng mọi **0,1 m** mực nước |
| Cao độ nền | Theo từng cơ sở / điểm hạ tầng |
| Trigger tính lại | Khi đổi mạng đường, điểm TRUE, QCVN, hoặc DEM — ghi rõ trong manifest phiên bản đồ thị |

Mọi ghi GCS của artifact precompute = cổng duyệt owner.

---

## 12. Lộ trình 15 bước (0–14), pha A–D

### Pha A — Nền tảng & dữ liệu (sóng 1 song song)

| Bước | Mục tiêu | Output | Acceptance | Cổng duyệt |
|------|----------|--------|------------|------------|
| **0** (này) | Inventory + thiết kế | `docs/maplibre-migration.md` + pointer AGENTS/modules | PR chỉ docs; không đổi app | — |
| **1** | Prototype `?engine=maplibre` (map trống + basemap) | `public/js/maplibre/*` tối thiểu | WebGL ok; fallback Leaflet; preview | **Duyệt prototype sau bước 1** |
| **2–3** | Pipeline schema + merge PMTiles (`qhc_10000`, `qhpk_2000`, `qhct_500`, ranh) | Script Linux; WARN >450 MB | Manifest hash; không ghi GCS chưa duyệt | **Duyệt dữ liệu trước ghi GCS** |
| **4** | Precompute (mục 11) | Đồ thị, lưới phủ, flood 0,1 m, ward_stats | Artifact versioned; test unit router | Cùng cổng dữ liệu |

**Sóng 1 chạy song song:** bước **1** ‖ **2–3** ‖ **4** (≤3 agent; không đụng file chung).

### Pha B — Port UI (sóng 2)

| Bước | Mục tiêu | Output | Acceptance |
|------|----------|--------|------------|
| **5** | Shell map: init, basemap, gesture, pane/slot order, context menu | Adapter map chính | `map-gesture`, `zoom-window`, `webgl-fallback` |
| **6** | Lô quy hoạch + TT16 + overlap/`bi_thay_the` + thửa | Layers GL + query click | `tt16-pattern`, soak, `lot-click-project`, overlap |
| **7** | Hành chính / đô thị / chấm điểm tô | Fill/line/badge | Đúng ui-spec trục A |
| **8** | HTKT / HTXH / đầu tư / heatmap precompute | Symbol + buffer + lưới phủ | Parity marker/buffer |
| **9** | Đo, sketch, in | Draw + print pixelRatio | `measure-sketch`, `print-a3` |
| **10** | 3D fill-extrusion + môi trường raster | Gỡ deck trừ overlay | Không regress WebGL cap |

**Sóng 2:** làm **bước 5 trước**; rồi **6–10 song song tối đa 3 agent**.

### Pha C — Nhập liệu đặc thù & parity

| Bước | Mục tiêu | Output | Acceptance | Cổng |
|------|----------|--------|------------|------|
| **11** | CAD VN-2000, scanGeoref image 4 góc, localAdjust, entry flows | Module maplibre import/scan | `cad-vn2000`; scan không CRS.Simple | — |
| **12** | Parity đầy đủ checklist mục 3 | Báo cáo CI hai engine | Mọi ID checklist xanh trên maplibre | **Xác nhận parity sau bước 12** |

### Pha D — Cắt Leaflet

| Bước | Mục tiêu | Output | Acceptance |
|------|----------|--------|------------|
| **13** | MapLibre mặc định; Leaflet chỉ fallback | Cờ mặc định đổi; docs ui-spec ghi chú engine | Production vẫn an toàn nếu !WebGL |
| **14** | Gỡ Leaflet khỏi đường chính (giữ fallback tối thiểu nếu cần) | Xóa phụ thuộc nặng; cập nhật modules | Bundle giảm; soak/CI xanh |

**11–14 tuần tự** (không song song với nhau).

```
Sóng 1:  [1]  [2–3]  [4]
              ↓ duyệt prototype + dữ liệu
Sóng 2:  [5] → rồi song song ≤3 trong [6][7][8][9][10]
              ↓
Tuần tự: [11] → [12] (parity) → [13] → [14]
```

Leaflet **production đến hết bước 13**; bước 14 mới hạ tầng gỡ.

---

## 13. Phân vùng agent & file chung

| Vùng | Agent sở hữu khi song song |
|------|----------------------------|
| `public/js/maplibre/` | Agent engine / lớp |
| `public/js/workers/` | Agent precompute client |
| `scripts/` (tile/glyph) | Agent dữ liệu (Linux) |
| `SHELL_V`, `whats-new`, `index.html`, `AGENTS.md`, `modules.mdc` | **Một** agent/PR một lúc |
| GCS write | Chỉ sau duyệt owner |

---

## 14. Ngoài phạm vi STEP 0

- Không đổi `public/js/**` runtime, không bump `SHELL_V`.
- Không ghi GCS / production.
- Không chạy tippecanoe / materialize chuyên ngành trong PR này.
- Không chờ CI sau khi mở PR (theo nhiệm vụ STEP 0).

---

*Inventory `L.` bằng quét AST-lite (`L.<ident>`) trên `public/js` + `scripts`; kích thước dữ liệu bằng metadata filesystem — không đọc GeoJSON/PMTiles vào context.*
