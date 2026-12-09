# Di chuyển Leaflet → MapLibre GL JS (STEP 0 — inventory & thiết kế)

Inventory + lộ trình MapLibre. Leaflet production đến hết bước 12; **bước 13** đổi mặc định sang MapLibre (`?engine=leaflet` để quay lại; không WebGL → Leaflet). Ngày inventory: 2026-12-08.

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
4. **CI parity:** các kiểm thử lõi phải xanh trên cả hai engine khi đã port (bước 12 so sánh đầy đủ). Leaflet là mặc định đến hết bước 12. Tên kiểm thử xem mục 3.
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
| Bản đồ chính | `mapEngine.js` | `L.map('map', …)` | Engine GL chính; `map.remove()` sau in (bước 10; prototype bước 1 cũng gọi sau in A3) |
| So sánh / chia đôi | `planMap.js` | `L.map('mapPlan', …)` | Đồng bộ tâm/zoom; **`planMap.remove()` khi tắt so sánh** |
| Định vị ảnh (geo) | `scanGeoref.js` | `L.map('#sgMap', …)` | Bản đồ WGS84 phụ |
| Định vị ảnh (pixel) | `scanGeoref.js` | `L.map('#sgImg', { crs: L.CRS.Simple, … })` + `L.imageOverlay` | **Có** `latLngToLayerPoint` trên `ScanOverlay._apply` (góc ảnh → điểm layer). `layerPointToLatLng` không dùng trực tiếp; có `project`/`unproject` nội bộ. **Khuyến nghị:** nguồn `image` MapLibre với **4 góc tọa độ địa lý**, hoặc `map.project()` / `unproject()` — bỏ `CRS.Simple` |
| Điều chỉnh cục bộ (preview) | `localAdjust.js` | `L.map(el, { preferCanvas: true, … })` | Map phụ; giới hạn WebGL đồng thời |
| Chấm điểm «nguồn» | `chamDiemNguon.js` | *không* tạo `L.map` | Chỉ bảng nguồn tiêu chí (`ALL.map`). Vẽ bản đồ qua `chamDiemMap.js` trên map chính |
| Script build hướng thoát | `scripts/build-huongthoat.js` | `L.map('m', …)` | Công cụ offline; có thể giữ Leaflet hoặc chuyển sau |

### 2.2 Bảng file dùng `L.` (app)

Cột **Bước** = số bước lộ trình đã duyệt (mục 12). Prototype khu nhỏ = **1**; dữ liệu = **2–3**; precompute = **4**; UI MapLibre = **5–11**; parity/cắt = **12–14**. Rủi ro: T thấp / TB trung bình / C cao.

| File | MOD | API Leaflet chính | Thay bằng MapLibre / ghi chú | Bước | Rủi ro |
|------|-----|-------------------|------------------------------|------|--------|
| `mapEngine.js` | 05/06/08/09/10 | `map`, `layerGroup`, `geoJSON`, `DomEvent`/`DomUtil`, `marker`/`divIcon`/`circleMarker`, `canvas`/`svg`, `polygon`/`polyline`/`circle`, panes | `maplibregl.Map` + sources/layers; marker HTML; buffer mét; đo/popup tách theo bước 6–9 | 5–7,9–11 | C |
| `planMap.js` | 07 | `map`, `layerGroup`× nhiều, `geoJSON`, `canvas`, `polyline` | Map GL thứ hai + sync; **`remove()` khi đóng** | 5 | C |
| `basemap.js` | 05 | `tileLayer`, `GridLayer`, **`maplibreGL` (plugin)** | Raster/vệ tinh/địa hình native; Liberty trực tiếp (bỏ plugin) | 1,5 | TB |
| `qhpkTileLayer.js` | 07 | `GridLayer.extend`, Canvas2D fill/hatch/stroke, `geoJSON`/`circleMarker`/`tooltip` | PMTiles + fill/line/pattern TT16; lọc đồ án; prototype 5–10 đồ án ở bước 1 | 1,5 | C |
| `projectLayer.js` | 07 | `geoJSON`, panes, `featureGroup`, HatchCanvas + `latLngToLayerPoint`, `divIcon` | fill/line + filter `bi_thay_the` + `fill-sort-key`; outline; nhãn | 5–6 | C |
| `qhc2045Layer.js` | 07 | `geoJSON`, `featureGroup`, `canvas`, `DomEvent`, `latLngToLayerPoint` | vector + line hit-width; nhãn | 5 | C |
| `qhctLayer.js` | 07 | `geoJSON`, `DomEvent`, `svg`/`canvas` | PMTiles QHCT + filter đồ án | 5 | TB |
| `qhctPhanLoLayer.js` | 07 | `GridLayer`, `popup` | Tile phân lô (build bước 3; lớp bước 5) | 3,5 | TB |
| `qh756SddLayer.js` | 07 | `geoJSON`, `Layer`, `latLngToLayerPoint` | GeoJSON lớn → PMTiles (bước 3); hiển thị bước 5 | 3,5 | TB |
| `qhcRasterLayer.js` | 07 | `TileLayer`/`tileLayer` | `raster` source (viễn thám/raster QHC) | 5,7 | T |
| `generalPlanUi.js` | 07 | `geoJSON`, `featureGroup` | fill/line quy hoạch | 5 | T |
| `projectCover.js` | 07 | `geoJSON`, `featureGroup` | độ phủ / lưới phủ (precompute bước 4) | 4,7 | TB |
| `projectReview.js` | 07 | `geoJSON`, `circle`/`circleMarker`, `svg` | highlight / thống kê thẩm định | 6 | T |
| `adjustLayer.js` | 07/11 | `geoJSON`, `TileLayer`, `DomEvent`, `latLngToLayerPoint` | overlay ĐCCB + scan; nguồn `updateData` nhỏ | 5,9 | C |
| `scanGeoref.js` | 07/12 | 2×`map`, `CRS.Simple`, `imageOverlay`, `latLngToLayerPoint`, markers | **image source 4 góc** hoặc `map.project()` | 9 | C |
| `schemeSddScan.js` | 07 | (qua scanGeoref) | cùng scan | 9 | TB |
| `localAdjust.js` | 11/12 | `map`, `geoJSON`, `marker` | map phụ; trần WebGL (bước 10) | 9–10 | TB |
| `adjustImport.js` | 11/12 | `geoJSON`, `circleMarker`, `svg`/`canvas` | preview import | 9 | TB |
| `cadImportUi.js` | 12 | `geoJSON`, `circleMarker`, `featureGroup` | preview DXF; CRS trong Worker (107°) | 9 | TB |
| `cadastreLayer.js` | 06/22 | `GridLayer`/PMTiles, `geoJSON`, `svg`, `DomEvent` | thửa PMTiles (bước 3); tô thửa / query (bước 7) | 3,5,7 | C |
| `sketchLayer.js` | 09 | `polygon`/`polyline`/`circle`, `featureGroup`, `DomEvent`, `CRS`, `latLngToLayerPoint` | draw + bắt dính; GeoJSON source động | 9 | C |
| `vertexHandles.js` | 09 | `divIcon`, `marker`, `DomUtil`/`DomEvent` | HTML markers / custom | 9 | TB |
| `lotShapeEdit.js` / `lotEdit.js` | 11 | `divIcon`, `DomEvent`, `geoJSON` | sửa lô trên GL | 9 | C |
| `bldgDraw.js` | 09/22 | `polygon`/`polyline`, `DomEvent` | vẽ nhà | 9 | TB |
| `drawAssist.js` | 09 | `point` | helper → `map.project` | 9 | T |
| `printLayout.js` | 09 | `GridLayer`, `Path` | pixelRatio cao đến A3 (bước 1 kiểm chứng; đủ A1/A0 bước 10); `remove()` | 1,10 | C |
| `printVector.js` | 09 | `Path`, `LineUtil`, hình học Leaflet | path từ query / raw geom → PDF | 10 | TB |
| `investLayer.js` | 07/23F | `geoJSON`, `marker`/`divIcon`, `canvas` | fill ranh + pin; panel F bước 11 | 7,11 | TB |
| `apartmentLayer.js` | 16/23F | `layerGroup`, `divIcon`, `geoJSON` | symbol điểm | 7,11 | T |
| `htktMarkers.js` | 23C | `divIcon` | điểm HT + icon | 7 | T |
| `capNuocQhc.js` | 23C | `geoJSON`, `marker` | tuyến/điểm cấp nước | 7 | T |
| `chuyenNganh.js` | 07/23 | `geoJSON`, `marker`, `canvas`, `tooltip` | lazy GeoJSON; lọc đồ án bước 5; panel bước 11 | 5,7,11 | TB |
| `chuongTrinhMap.js` | 07 | `geoJSON` | lớp chương trình / đề án | 11 | T |
| `urbanAreaLayer.js` / `dvhcClassLayer.js` / `urbanFocus.js` | 23A | `Canvas`/`geoJSON`/`polyline`/`divIcon` | hành chính / đô thị trên trục A | 11 | TB |
| `chamDiemMap.js` | 23A | `layerGroup`, `geoJSON`, `DomEvent` | tô điểm chấm điểm | 11 | T |
| `wardBalance.js` / `islandFlags.js` | 05 | `geoJSON`/`polyline`/`divIcon` | ranh / tem hành chính | 5,11 | T |
| `hoverTip.js` | 06/10 | `point`, `latLng`, `stamp` | tooltip/popup lô | 6 | TB |
| `mapContext.js` | 10 | `layerGroup`, `marker`, `DomEvent` | menu chuột phải | 6,11 | T |
| `zoomWindow.js` / `wheelZoom.js` | 05 | `point`/`latLngBounds`, `DomEvent` | box zoom / notch | 5 | TB |
| `viewFlow.js` / `utils.js` / `satLayers.js` / `immIndicators.js` / `lotOver.js` / `view3dPanel.js` / `faqPanel.js` / `streetView.js` / `app.js` | nhiều | rải rác `latLng`/`circle`/`tileLayer`/`layerGroup` | mỏng; gắn adapter theo bước tương ứng | 5–11 | T |
| `serviceArea` / `flowAnimation.js` | 08 | `circleMarker`, `canvas` | vùng phục vụ/đẳng thời tính sẵn + Worker; `line-gradient` + `lineMetrics: true` | 4,7 | TB |
| `geeTiles.js` / `terrainLayer.js` / `floodSim.js` / `drainageLayer.js` / `basinLayer.js` / `treeLayer.js` / `riskLayer.js` / `popEdits.js` | 16/17 | `GridLayer`, `canvas` | địa hình bước 5; ngập/viễn thám/lưới phủ bước 4+7 | 4,5,7 | TB |
| `gbaLayer.js` / `violateLayer.js` / `lotBuildup.js` / `csdProof.js` / `parcelInfra.js` | 22 | `GridLayer`/`geoJSON`/`Layer` | nhà có chiều cao → PMTiles (bước 3); mật độ/tô bước 6–7 | 3,6–7 | TB |
| `roadNetworkLayer.js` / `customRoads.js` / `osmOpen.js` / `entryFlows.js` / `reviewQueue.js` | 18/11 | `polyline`, `circleMarker`, `geoJSON` | mạng/điểm; `updateData` nguồn riêng bước 9 | 7,9 | TB |
| `terrainProfile.js` | 09 | `CRS`, markers | profile công cụ | 9 | T |
| `sketchExport.js` | 09 | `LatLng` | xuất KML/DXF công cụ | 9–10 | T |
| `phanTich3d.js` | 09 | *(deck.gl, không `L.` dày)* | `fill-extrusion`; deck chỉ `MapboxOverlay` khi bóng/.glb | 8 | C |

### 2.3 Scripts có `L.` (không phải runtime app)

| File | Vai trò | Hướng xử lý |
|------|---------|-------------|
| `scripts/build-huongthoat.js` | Map Leaflet tạm khi build | Giữ Leaflet hoặc chuyển tooling riêng |
| `scripts/test-tiles-soak.mjs` | Soak Canvas GridLayer | Bản MapLibre từ bước 1 (khu nhỏ) và lại ở bước 12 |
| `scripts/test-qhc-outlines.mjs` / `probe-qhpk-overlap-hover.mjs` / `shot-thua65-giaoduc.mjs` / `test-flow-dots.js` | Kiểm thử / chụp | Đổi sang query GL hoặc giữ Leaflet đến bước 12 |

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

| ID | Tiêu chí | Bước chính | Gợi ý kiểm thử |
|----|----------|------------|----------------|
| `proto-tt16-pattern` | Pattern TT16 từ z16; dưới đó màu đặc; thiếu ảnh mẫu → màu thay | 1 | `test-tt16-pattern.mjs`, shot QHPK (đóng Giới thiệu) |
| `proto-print-a3` | In 1 khung pixelRatio cao đến A3 rồi `map.remove()` | 1 | smoke `printLayout` |
| `proto-lot-click` | Click lô/popup, feature-state, ưu tiên cao nhất | 1 | checklist lot-click |
| `proto-paint-soak` | Đủ màu &lt;1 s; soak 5 phút không tăng bộ nhớ | 1 | soak khu 5–10 đồ án |
| `webgl-fallback` | Không WebGL → Leaflet | 1,13 | smoke khởi động |
| `core-ui` | Panel A–F, droplist, Chú giải/Lớp nền/Lớp môi trường | 11 | `scripts/test-core-ui.mjs` |
| `title-layout` | Tiêu đề / quick search / safe-area | 11 | `test-title-layout.mjs` |
| `map-gesture` | Kéo ≠ click chọn | 5 | `test-map-gesture.mjs` |
| `zoom-window` | `#btnZoomWindow` | 5 | `test-zoom-window.mjs` |
| `ward-glow` / `ward-geom` | Ranh phường, quầng | 5,11 | `test-ward-glow.mjs`, `test-ward-geom.mjs` |
| `lot-click-project` | Click lô khi đang chọn đồ án | 6 | skill lot-click + Playwright hẹp |
| `land-multi-pick` | Shift chọn nhiều lô | 6 | `test-land-multi-pick.mjs` |
| `tt16-pattern` | Hoa văn đủ lớp (sau prototype) | 5 | `test-tt16-pattern.mjs` |
| `qhpk-toggle-repaint` | Lọc/tick đồ án không vẽ đúp / không leak | 5 | `test-qhpk-toggle-repaint.mjs` |
| `tiles-soak-5min` | Pan/zoom 5 phút, heap ổn (toàn thành phố) | 12 | `test-tiles-soak.mjs` (+ maplibre) |
| `qhpk-pan-stable` | Pan cùng zoom giữ ô | 5,12 | `test-qhpk-pan-stable.mjs` |
| `overlap-supersede` | `bi_thay_the` / ĐCCB ẩn đúng; so sánh filter | 2,5–6 | `test-qhpk-supersede-clip.mjs` |
| `split-pair` | Đồng tâm / lệch tâm; `planMap.remove()` | 5 | thủ công + smoke |
| `lot-stats-copy` | Thống kê %, nút chép, mật độ, định vị, tìm | 6 | smoke thẻ lô |
| `infra-radius-iso` | Điểm HT, vòng bán kính mét, vùng phục vụ/đẳng thời sẵn | 4,7 | mock + Worker |
| `line-gradient-metrics` | `line-gradient` với `lineMetrics: true` | 7 | unit/smoke |
| `measure-sketch` | Đo, phác thảo, sửa lô, vẽ nhà, bắt dính | 9 | smoke MOD-09 |
| `cad-vn2000` | HUE_3 / HUE_107_45 trong Worker; **không 108°** | 9 | unit `cadImport` |
| `scan-image-corners` | scanGeoref → image 4 góc / `map.project()` | 9 | smoke định vị ảnh |
| `print-a3-a0` | A3 một frame; ghép chỉ A1/A0; PDF; `remove()`; trần WebGL | 10 | `printLayout` smoke |
| `fill-extrusion-3d` | 3D fill-extrusion; deck chỉ overlay bóng/.glb | 8 | smoke 3D |
| `data-manifest` | Hash LF + `?v=`; CDN; WARN &gt;450 MB | 3 | `test-data-manifest.mjs` |
| `engine-flag` | Đến hết bước 12: `?engine=maplibre`; từ bước 13: mặc định MapLibre + `?engine=leaflet` | 12–13 | `scripts/test-engine-flag.mjs` + parity |
| `ci-dual-engine` | CI so tính năng hai engine; thử máy cấu hình thấp | 12 | GATE owner |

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
- Sau in: giải phóng map/WebGL (mục 8; bước 1 prototype A3 và bước 10 đủ khổ).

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

## 12. Lộ trình 15 bước (0–14), pha A–D (đã duyệt)

### Pha A — Chuẩn bị

| Bước | Mục tiêu | Output | Acceptance | Cổng duyệt |
|------|----------|--------|------------|------------|
| **0** (này) | Inventory + thiết kế | `docs/maplibre-migration.md` + pointer AGENTS/modules | PR chỉ docs; không đổi app | — |
| **1** | Bản mẫu MapLibre khu nhỏ **5–10 đồ án** sau `?engine=maplibre`: glyph Roboto tiếng Việt, lớp neo, kiểm tra WebGL → fallback Leaflet | `public/js/maplibre/*` prototype + subset PMTiles | Kiểm chứng đủ 4 nghiệp vụ: **(a)** pattern TT16 từ z16, dưới đó màu đặc, thiếu ảnh mẫu dùng màu thay thế; **(b)** in 1 khung pixelRatio cao đến A3 + `map.remove()`; **(c)** click lô/popup, feature-state, ưu tiên cao nhất; **(d)** đủ màu &lt;1 s, soak 5 phút không tăng bộ nhớ | **GATE: owner duyệt bản mẫu** |

### Pha B — Dữ liệu

| Bước | Mục tiêu | Output | Acceptance | Cổng duyệt |
|------|----------|--------|------------|------------|
| **2** | Gộp dữ liệu quy hoạch: chuẩn hóa thuộc tính, tên lớp CAD vào data, `bi_thay_the`, gộp 171+ file → `qhc_10000` / `qhpk_2000` / `qhct_500` / ranh; kiểm tra mã không trùng; sửa quy trình nhập gisHue; **giữ file cũ cho Leaflet** | Script merge Linux + schema | Hash/manifest local; Leaflet vẫn đọc nguồn cũ | (cùng GATE dữ liệu dưới) |
| **3** | Chuyển lớp lớn khác + CDN: 5 GeoJSON lớn → PMTiles; thửa, phân lô, nhà có chiều cao; glyph lên GCS; `data-manifest.json` + Cloudflare; **WARN &gt;450 MB** | PMTiles versioned + glyph GCS (sau duyệt) | Manifest `max-age` ngắn; immutable theo `?v=` | **GATE: duyệt dữ liệu trên preview trước khi ghi GCS** |
| **4** | Tính sẵn (mục 11) — **song song với pha C** | Đồ thị walking/vehicle, lưới phủ, flood 0,1 m, ward_stats, cao độ cơ sở | Artifact versioned; router Node + Worker | Cùng GATE dữ liệu trước GCS |

### Pha C — Giao diện MapLibre

| Bước | Mục tiêu | Output | Acceptance |
|------|----------|--------|------------|
| **5** | Lõi bản đồ: nền, vệ tinh, địa hình, lớp quy hoạch + lọc đồ án + `fill-sort-key`, độ trong suốt, chú giải, `planMap` đồng bộ + `remove` khi đóng, lớp GeoJSON nhỏ cho dữ liệu vừa sửa | Style + sources/layers đầy đủ | `map-gesture`, `split-pair`, `qhpk-toggle-repaint`, chú giải đúng ui-spec |
| **6** | Tương tác lô: chọn, popup, thống kê %, nút chép, mật độ, định vị, tìm kiếm | Feature-state + thẻ lô | `lot-click-project`, `land-multi-pick`, `lot-stats-copy` |
| **7** | Hạ tầng & phân tích: điểm HT, vòng bán kính mét, tô thửa, vùng phục vụ/đẳng thời tính sẵn + Worker, `line-gradient` + `lineMetrics`, lưới phủ, ngập, viễn thám | Layers + Worker client | `infra-radius-iso`, `line-gradient-metrics` |
| **8** | 3D `fill-extrusion`; gỡ deck.gl trừ interleaved khi cần bóng / `.glb` | Module 3D MapLibre | `fill-extrusion-3d`; tôn trọng trần WebGL |
| **9** | Công cụ: đo, phác thảo, sửa lô, vẽ nhà, nguồn riêng `updateData`, bắt dính; turf/CAD VN-2000 107° trong Worker; `scanGeoref` → image source 4 góc / `map.project()` | `public/js/maplibre/` + `workers/` | `measure-sketch`, `cad-vn2000`, `scan-image-corners` |
| **10** | In & xuất: pixelRatio cao đến A3, nới `maxCanvasSize`, ghép chỉ A1/A0, PDF, `remove()`, trần số map WebGL | Print pipeline GL | `print-a3-a0` |
| **11** | Sáu trục A–F và các panel | Wiring facet/panel → lớp GL | `core-ui` (+ hành chính/đầu tư trên đúng trục) |

### Pha D — Chuyển đổi

| Bước | Mục tiêu | Output | Acceptance | Cổng duyệt |
|------|----------|--------|------------|------------|
| **12** | Chạy song song hai engine; CI so tính năng; thử máy cấu hình thấp | Báo cáo parity | Checklist mục 3 xanh trên cả hai đường | **GATE: owner xác nhận đủ tính năng** |
| **13** | MapLibre mặc định; giữ `?engine=leaflet`; tự về Leaflet khi không có WebGL (hoặc mất context lúc boot); ẩn thanh wiring trừ `?debug=1` | `mapEngineFlag.js` + `app.js` / `maplibre/boot.js` + ui-spec | `engine-flag`, `webgl-fallback` (`scripts/test-engine-flag.mjs`) | Owner duyệt GATE 12 (9/12 17:40) |
| **14** | Dọn dẹp: gỡ Leaflet, code vẽ thủ công, PMTiles rời, lời gọi GEE/Overpass/OSRM lúc chạy; cập nhật `modules.mdc`, `AGENTS.md`, `ui-spec` | Diff gỡ phụ thuộc | Bundle giảm; CI xanh chỉ MapLibre (+ fallback) | — |

### Song song & cổng

- **Sóng 1:** bước **1** ‖ **2–3** ‖ **4** (tối đa 2–3 agent; không đụng file chung).
- **Sóng 2:** bước **5 trước**, rồi **6–10 song song tối đa 3 agent** (bước **4 có thể tiếp tục** song song với sóng 2).
- **11–14 tuần tự.**
- Leaflet **production đến hết bước 12**; bước **13** mới đổi mặc định.

```
Sóng 1:  [1]  [2–3]  [4]
              ↓ GATE bản mẫu (1) + GATE dữ liệu preview→GCS (2–4)
Sóng 2:  [5] → rồi ≤3 agent trong [6][7][8][9][10]  (4 có thể còn chạy)
              ↓
Tuần tự: [11] → [12] GATE parity → [13] mặc định MapLibre → [14] dọn
```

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
