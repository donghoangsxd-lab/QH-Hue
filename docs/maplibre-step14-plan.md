# Kế hoạch bước 14 — Dọn dẹp sau MapLibre mặc định

Chỉ tài liệu. **Không sửa mã ứng dụng trong PR này.**  
Căn cứ: `docs/maplibre-migration.md` §8, §11, §12 bước 14; inventory §2; `docs/maplibre-analysis-client.md`; `docs/maplibre-precompute.md`; `docs/maplibre-data-pipeline.md`; PR #296 (bước 11), #297 (bước 13 — MapLibre mặc định + fallback Leaflet).  
Inventory mã: `origin/main` @ `095c6da7` (+ nhánh #297 khi merge). Đo dòng/byte bằng `git show` (không đọc GeoJSON/PMTiles).

## 1. Mục tiêu & acceptance

| Hạng mục | Nội dung |
|----------|----------|
| Mục tiêu lộ trình | Gỡ Leaflet (hoặc thu hẹp fallback), code vẽ thủ công Canvas/GridLayer, PMTiles rời (171 file/đồ án), lời gọi GEE/Overpass/OSRM **lúc chạy** phân tích; cập nhật `modules.mdc`, `AGENTS.md`, `ui-spec` |
| Acceptance | Bundle client giảm; CI xanh **chủ đạo MapLibre** + smoke fallback; không nới ngưỡng soak/heap/parity |
| Điều kiện vào | GATE bước 12 (parity + máy yếu) đã duyệt; bước 13 (#297) đã merge |

**Lưu ý xung đột với bước 13:** #297 **giữ** Leaflet khi không WebGL và `?engine=leaflet`. Bước 14 **không** được xóa cứng toàn bộ Leaflet trong một PR nếu vẫn cần fallback đầy đủ. Kế hoạch tách: (A) cắt chi phí runtime + lazy-load, (B) gỡ PMTiles rời khi fallback không còn dùng, (C) quyết định fallback tối giản rồi mới gỡ stack lớn.

## 2. Chiến lược fallback (đề xuất)

| Phương án | Giữ gì | Bundle | Rủi ro | Khuyến nghị |
|-----------|--------|--------|--------|-------------|
| **F0 — Full Leaflet** (như #297) | Toàn bộ `mapEngine` + `qhpkTileLayer` + Overpass/GEE analysis | Gần như không giảm JS mặc định (trừ khi lazy) | Thấp chức năng; cao kích thước | Chỉ tạm đến hết 14.1 |
| **F1 — Lazy full** | Như F0 nhưng `leaflet.js` + layer Leaflet **chỉ** `import()` khi fallback / `?engine=leaflet` | MapLibre path bỏ ~150–200 KB CDN Leaflet + tránh parse sớm hàng chục module | Trung bình (đường boot fallback phức tạp) | **Làm trong 14.1** |
| **F2 — Tối giản** (đề xuất chốt ở 14.3) | Leaflet: nền raster + ranh phường + banner «Máy không hỗ trợ WebGL»; không QHPK canvas, không 3D, không Overpass đẳng thời | Gỡ được `qhpkTileLayer` (~56 KB), phần lớn layer L., plugin `maplibre-gl-leaflet`, soak Canvas | Cao UX trên máy không WebGL | **GATE owner** trước khi gỡ cứng |

**Đề xuất mặc định kế hoạch:** 14.1 = F1; 14.3 = chuyển F2 sau GATE; không giữ F0 lâu vì acceptance «bundle giảm» gần như không đạt.

## 3. Bảng inventory — gỡ / giữ / thay

Ước lượng dòng ≈ LOC nguồn; KB ≈ UTF-8 nguồn (chưa gzip). CDN đo download (jsDelivr/unpkg): Leaflet JS ~144 KB + CSS ~14 KB; `maplibre-gl-leaflet` ~9 KB; MapLibre GL JS ~1032 KB + CSS ~68 KB (giữ); `pmtiles` ESM ~20 KB (giữ); deck.gl trên `phan-tich-3d.html` ~1586 KB (gỡ path chính).

### 3.1 Engine & cầu nối

| Module / file | ~LOC / ~KB | Ai dùng (Leaflet) | MapLibre thay | Quyết định bước 14 |
|---------------|------------|-------------------|---------------|-------------------|
| `leaflet.js` + CSS (CDN `index.html`) | — / ~157 KB CDN | Mọi path Leaflet | `loadLibs.js` MapLibre | **F1:** bỏ thẻ sync; lazy khi fallback. **F2:** giữ lazy tối giản |
| `basemap.js` + `L.maplibreGL` plugin | 383 / 16 | Nền Liberty nhúng Leaflet | `basemapGl.js` native | **Gỡ plugin** trên path MapLibre (đã); fallback F2: tile raster thuần, không plugin |
| `mapEngine.js` | 5060 / 241 | Boot Leaflet, HT, heatmap, popup… | `maplibre/boot.js` + lots/infra/tools | **KEEP_FALLBACK** F1; F2 rút còn init tối giản hoặc xóa phần lớn |
| `planMap.js` | 438 / 18 | Chia đôi | `planMapGl.js` | Giống `mapEngine` |
| `maplibre/boot.js`, `webgl.js`, `mapEngineFlag` (#297) | ~300+ | Cờ engine / fallback | — | **GIỮ** (lõi bước 13–14) |

### 3.2 Vẽ thủ công / PMTiles rời (Leaflet)

| Module / file | ~LOC / ~KB | Ai dùng | Thay MapLibre | Quyết định |
|---------------|------------|---------|---------------|------------|
| `qhpkTileLayer.js` | 1514 / 56 | QHPK/QHC10/QHCT Canvas2D + hatch | PMTiles gộp `qhc_10000` / `qhpk_2000` / `qhct_500` | **GỠ** khi F2; F1 vẫn cần |
| `qhpkTileOutline.js`, `qhpkToggleRepaint.js` | ~160 / 5 | Viền/tô lại ô | Style GL + filter | Cùng `qhpkTileLayer` |
| `tt16Symbols.js` (Canvas hatch) | 1530 / 98 | Leaflet + chú giải | `tt16Images.js` / pattern GL | **KEEP** phần bảng mã/màu dùng chung; **gỡ** `hatchTileCanvas` khi F2 |
| `projectLayer.js` (HatchCanvas, panes) | 3939 / 174 | Ranh/lô GeoJSON, info đồ án | lots + overlay GL | KEEP_FALLBACK → gỡ canvas khi F2 |
| `qhc2045Layer.js`, `qhctLayer.js`, `qh756SddLayer.js`, `qhcRasterLayer.js`, `qhctPhanLoLayer.js` | ~2800 / ~130 | Cấp QH Leaflet | Sources GL / raster | KEEP_FALLBACK → gỡ khi F2 |
| **171 PMTiles rời** `qhpk-pilot`(78)+`qhc10-tiles`(19)+`qhct-tiles`(63)+`qhct-phanlo`(11) | — / hàng trăm MB Worker | Chỉ Leaflet `qhpkTileLayer` | 4 file gộp GCS (~65 MiB tổng, pipeline) | **GỠ khỏi deploy Worker** khi F2 (hoặc hết `?engine=leaflet` full). **CẦN CHỦ DỰ ÁN DUYỆT** nếu xóa blob GCS/repo; manifest rebuild |

### 3.3 Phân tích runtime (GEE / Overpass / «OSRM»)

| Lời gọi lúc chạy | File | Path Leaflet | Path MapLibre (sau bước 7) | Bước 14 |
|------------------|------|--------------|----------------------------|---------|
| Overpass (hedged) lấy ways | `serviceArea.js` | Có | **Không** — `createAnalysisClient` + artifact | **Gỡ khỏi path mặc định**; F2 xóa hoặc không import |
| `geeApi(action=getRoads)` | `serviceArea.js` | Có (proxy GCS/Overpass) | Không | Cùng trên |
| OSRM 16-ray server | `api/gee.js` `calculateNetworkIsochrone16` → `https://router.project-osrm.org/route/v1/driving/...`; action `getSingleIsochrone` | Client Leaflet ít gọi trực tiếp; iso chính = Overpass/`getRoads` | Artifact / Dijkstra `road-graph.bin` (cố ý khác OSRM) | **DROP** trên path ML; F2/đủ precompute: ngừng gọi OSRM (có thể để dead code rồi xóa endpoint) |
| Vùng phục vụ / 16 hướng flow UI | `serviceArea.js` + `flowAnimation.js` | Local sau Overpass | Cùng analysis client | Gỡ Overpass trên path mặc định |
| Overpass khối nhà / cây 3D | `phanTich3d.js` | Có | `fill-extrusion` + PMTiles buildings3d | **Gỡ** khi bỏ deck path; F2 không 3D |
| `getHeatmapTile`, `analyzePoint`, `analyzeCSD`, `getPopRasterTile` | `mapEngine.js` → Cloud Run/GEE | Có | Precompute / không port heatmap GEE (`maplibre-infra.md`) | MapLibre: không gọi. Leaflet F1: giữ. F2: tắt phân tích nặng |
| `getFloodBins&dem=fabdem` | `floodSim.js` | Có | `analysis.floodBins` | Giống trên |
| `getSatTile` (ô năm live) | `geeTiles.js` | Có | Raster tĩnh / GL | **Không gỡ hết** — vẫn phục vụ lớp năm chưa cache; chỉ giảm khi đã PNG bucket |
| Overpass **admin/tool** (`osmImport`, `wardRoads`, gợi ý `cadImportUi`) | services + UI nhập | Có | Không thay bằng analysis client | **GIỮ có chủ đích** — không gộp DROP phân tích |
| CRUD/`geeApi` Sheet, PDF, chỉnh sửa… | Nhiều file | Có | Có (cùng API) | **GIỮ** — không phải mục «OSRM/Overpass/GEE phân tích» |

### 3.4 Lớp / panel Leaflet-heavy (tóm tắt)

| Nhóm file | ~LOC cộng | Quyết định |
|-----------|-----------|------------|
| HT/marker: `investLayer`, `apartmentLayer`, `htktMarkers`, `chuyenNganh`, `chuongTrinhMap`, urban/dvhc… | ~8k+ | F1 KEEP_FALLBACK; F2 gỡ hoặc chỉ DOM list không map |
| Công cụ: `sketch*`, `lotEdit`, `bldgDraw`, `scanGeoref`, `cadImportUi`, `printLayout`/`printVector` | ~8k+ | Đã có `maplibre/tools`, `print/`; F2 gỡ bản L. |
| Môi trường/nhà: `gbaLayer`, `cadastreLayer`, `violateLayer`, `drainage`, `basin`, `tree`, `terrain`, `floodSim` | ~5k+ | GL/PMTiles thay; F2 gỡ GridLayer |
| `phanTich3d.js` (deck.gl) | 2834 / 115 | Bước 8: fill-extrusion; **gỡ deck** trên path MapLibre; F2 không nạp |

### 3.5 Scripts / CI gắn Leaflet Canvas

| Script | Vai trò | Đổi ở bước 14 |
|--------|---------|---------------|
| `scripts/test-tiles-soak.mjs` | Soak **bắt buộc AGENTS** khi đụng `qhpkTileLayer` (**không** nằm trong `npm test`) | Sau F2: soak MapLibre (bước 1/12) bắt buộc; Leaflet soak chỉ khi còn F1 |
| `test-qhpk-tiles.mjs`, `test-qhpk-toggle-repaint.mjs`, `test-hatch-contrast.mjs`… | Canvas/TT16 Leaflet | Chuyển assert sang GL / giữ unit bảng màu không `L.` |
| `test-engine-flag.mjs` (#297) | `engine-flag`, `webgl-fallback` | **GIỮ**; F2: assert banner tối giản thay vì full QHPK |
| `test-core-ui.mjs` | Panel A–F | Chạy trên MapLibre mặc định; không nới |
| `scripts/build-huongthoat.js` | Tool offline Leaflet | **Giữ** hoặc tách tooling — ngoài bundle web |

### 3.6 Ước lượng bundle giảm (client)

| Hạng mục | Ước giảm khi F1 (lazy) | Thêm khi F2 (gỡ cứng) |
|----------|------------------------|------------------------|
| CDN Leaflet + CSS | ~158 KB không tải trên path MapLibre | Cộng plugin ~9 KB |
| deck.gl (`phan-tich-3d.html`) | 0 nếu trang 3D không mở | **~1,6 MB** khi gỡ trang/deck path |
| Không parse sớm `qhpkTileLayer`+tt16 canvas+projectLayer… | Parse/compile sớm ↓ (khó đo KB gzip; hàng chục–trăm KB nguồn) | Xóa hẳn ~200–400+ KB nguồn layer L. khỏi deploy |
| 171 PMTiles rời khỏi Worker | 0 (F1 vẫn cần nếu `?engine=leaflet`) | **Hàng trăm MB** artifact Worker / clone — lớn nhất về kích thước gói, không phải JS |
| Overpass/GEE/OSRM analysis | 0 KB bundle; **giảm chi phí chạy** (mục 5) | Cùng |

## 4. Chia PR thực thi bước 14 (4 PR nhỏ)

Thứ tự tuần tự sau khi #296 + GATE 12 + #297 merge. Mỗi PR một tiêu chí CI; **không nới** heap soak ≤20%, parity, `test-data-manifest`.

### PR 14.1 — Lazy Leaflet + cắt runtime phân tích trên path mặc định

| | |
|--|--|
| Phạm vi | `index.html` / boot: không sync-load Leaflet khi engine=maplibre; `import()` fallback. Path MapLibre **không** import `serviceArea.js` Overpass / `phanTich3d` Overpass và **không** gọi `getSingleIsochrone`/OSRM. (Leaflet F1 vẫn gọi được khi fallback.) |
| Không làm | Xóa `qhpkTileLayer`, xóa 171 PMTiles, đổi ui-spec lớn |
| CI | `test-engine-flag` (maplibre mặc định + fallback); `test-core-ui`; soak MapLibre hiện có; **không** bỏ test Leaflet soak nếu còn F1 |
| Rủi ro | TB — race boot fallback |
| Chi phí | Giảm Overpass/GEE analysis trên đa số user (MapLibre). Không server mới |

### PR 14.2 — Tài liệu modules + đo bundle; cắt test chết

| | |
|--|--|
| Phạm vi | Cập nhật `modules.mdc` / `AGENTS.md` (soak bắt buộc → MapLibre; Leaflet soak chỉ khi còn `qhpkTileLayer`). Gỡ hoặc `skip` script CI **đã không import** sau 14.1. Đo và ghi bảng KB trước/sau trong PR |
| CI | `npm test` xanh; manifest không đổi trừ khi đụng file data |
| Rủi ro | Thấp |
| Chi phí | Không đáng kể |

### PR 14.3 — Fallback tối giản (F2) + gỡ Canvas / deck path

| | |
|--|--|
| Phạm vi | **GATE owner:** chốt F2. Banner không-WebGL; gỡ (hoặc không đóng gói) `qhpkTileLayer`, hatch canvas, deck.gl path, plugin maplibre-gl-leaflet. `?engine=leaflet` = F2 hoặc alias «forced fallback» |
| CI | `webgl-fallback` assert F2; **đổi** soak AGENTS: bỏ bắt buộc Leaflet Canvas; giữ MapLibre soak. Unit TT16 màu giữ; test canvas tile → xóa hoặc chuyển GL. **Không nới ngưỡng** |
| Rủi ro | Cao — máy yếu mất QHPK đầy đủ |
| Chi phí | Giảm mạnh CPU client + bỏ Overpass trên fallback |

### PR 14.4 — PMTiles rời + ui-spec

| | |
|--|--|
| Phạm vi | Ngừng stage/materialize 171 PMTiles rời trên Worker khi không còn Leaflet full; cập nhật `stage-chuyen-nganh` / wrangler nếu cần; `ui-spec.md` (engine mặc định, fallback F2, bỏ mô tả pane Leaflet đặc thù nếu đã chết). Rebuild `data-manifest` nếu xóa file trong `public/data` |
| CI | `test-data-manifest`; Worker size / file count; core-ui |
| Rủi ro | TB — quên symlink/materialize |
| Chi phí | Giảm mạnh **băng thông deploy / số file Worker** (trần 20k file free). **CẦN CHỦ DỰ ÁN DUYỆT** trước khi xóa bản trên GCS hoặc đổi quy trình materialize. Không endpoint Cloud Run mới |

Có thể gộp 14.2 vào 14.1 nếu diff nhỏ; **không** gộp 14.3 với 14.4.

## 5. Chi phí vận hành

### Giảm khi bỏ runtime (path MapLibre / sau F2)

| Lời gọi | Ai trả | Hướng giảm |
|---------|--------|------------|
| Overpass công cộng (trình duyệt) | Bên thứ ba / rate-limit | Hết trên MapLibre; hết hoàn toàn sau F2 (trừ admin/tool) |
| `getRoads` qua `/api/gee` | Cloud Run + có thể Overpass phía server (`services`) | Ít request Class B/CPU khi user dùng đẳng thời/vùng phủ |
| `getHeatmapTile` / `analyzePoint` / `getFloodBins` (GEE) | Cloud Run + Earth Engine | MapLibre dùng artifact tĩnh; heatmap GEE **không port** |
| OSRM `router.project-osrm.org` (16 tia trong `api/gee.js`) | Bên thứ ba + CPU Cloud Run khi gọi `getSingleIsochrone` / nhánh analyze | **DROP** path ML; sau F2/precompute đủ: ngừng gọi — **không** dựng OSRM tự host |

### Giữ / tăng có kiểm soát

| Hạng mục | Ghi chú |
|----------|---------|
| Artifact precompute GCS (`road-graph.bin`, service-areas shards…) | Egress Class B + CDN — đã mô tả `maplibre-precompute.md`; **không** tính lại mỗi request |
| PMTiles gộp MapLibre | Đã có; Range request ít hơn 171 file rời |
| `geeApi` nghiệp vụ (Sheet, PDF, duyệt điểm…) | **Giữ** — ngoài phạm vi «phân tích lúc chạy» |

### CẦN CHỦ DỰ ÁN DUYỆT

1. Xóa hoặc ngừng phân phối **171 PMTiles rời** (repo/Worker/GCS).  
2. Mọi Class A GCS (ghi manifest/precompute mới) — đã có cổng từ bước 3–4.  
3. Chốt **F2** (mất QH đầy đủ trên máy không WebGL).  
4. **Không** đề xuất server OSRM/Overpass mới (kể cả thay `project-osrm.org`); không endpoint Cloud Run mới cho bước 14.

## 6. Cập nhật tài liệu (khi PR 14.x merge)

| File | Việc |
|------|------|
| `modules.mdc` | MOD-05: MapLibre là engine; Leaflet = fallback F1/F2; bỏ neo `qhpkTileLayer` khi F2; trỏ soak MapLibre |
| `modules-index.mdc` / `AGENTS.md` | Câu soak bắt buộc: file GL / gộp PMTiles; bỏ bắt buộc Canvas GridLayer khi đã gỡ |
| `ui-spec.md` | Engine mặc định MapLibre; `?engine=leaflet` / no-WebGL = hành vi F1 rồi F2; bỏ mô tả pane Leaflet chỉ còn trên fallback |
| `maplibre-migration.md` §12 bước 14 | Đánh dấu xong + link PR; pointer tới file này |

## 7. Việc không làm trong bước 14

- Viết lại toàn bộ CRUD/`geeApi`.  
- Materialize 144 MB chuyên ngành chỉ để «cho chắc».  
- Gọi production Workers/GEE để đo.  
- Nới ngưỡng CI (heap, parity, manifest).  
- Xóa `scripts/build-huongthoat.js` bắt buộc (tooling offline).

## 8. Checklist trước khi mở PR 14.1 code

- [ ] #296 merged  
- [ ] GATE 12 owner duyệt  
- [ ] #297 merged (cờ mặc định + `test-engine-flag`)  
- [ ] Owner chọn F1→F2 timeline (mục 2)  
- [ ] Xác nhận artifact precompute đã có trên CDN/GCS cho đẳng thời/phủ/ngập (thiếu → vòng chim bay, **không** bật lại Overpass trên MapLibre)

---

*Ngày lập: 2026-12-09. PR kế hoạch chỉ thêm file này.*
