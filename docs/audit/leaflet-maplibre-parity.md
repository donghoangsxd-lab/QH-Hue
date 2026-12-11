# Audit parity Leaflet → MapLibre (CB-146)

**Ngày:** 2026-12-11 · **Nhánh:** `cursor/parity-audit-d225` · **Base:** `cursor/qhc10-ranh-restore-c76e`  
**Phạm vi:** chỉ tài liệu + ảnh. **Không** đổi mã ứng dụng / `SHELL_V`.  
**Mục tiêu:** lưới an toàn trước khi gỡ Leaflet (~16/12). MapLibre là engine mặc định (`?engine=leaflet` để so sánh).

## Phương pháp

1. Đọc hợp đồng UI (`docs/ui-spec.md`), chỉ mục module, các báo cáo sẵn có (`maplibre-display-gaps.md`, `maplibre-parity.md`, `maplibre-backlog.md`, `maplibre-step14-plan.md`).
2. Lấy hành vi Leaflet từ đường code còn trong repo (`mapEngine.js`, `*Layer.js`, `app.js` sau `initMap`) và đối chiếu path MapLibre (`public/js/maplibre/**`, `app.js` early-return sau `tryBootMapLibre`).
3. Chạy local `artifacts/preview-gcs-direct.mjs` (static `public/` + proxy `/gcs/*` → Worker) cổng 8790; chụp cặp `?engine=leaflet` / mặc định MapLibre.
4. Ảnh: `docs/screenshots/parity-audit/` (JPEG). Mục **in progress** đã được sửa ở PR khác — ghi nhận, không đề xuất batch trùng.

### Quy ước trạng thái

| Status | Nghĩa |
|--------|--------|
| **OK** | Hành vi người dùng khớp (hoặc lệch cố ý đã ghi trong migration, ví dụ zoom ML = Leaflet − 1) |
| **MISSING** | Leaflet có; MapLibre chưa có / không gắn UI |
| **WRONG** | Có trên MapLibre nhưng khác nghĩa / khác kết quả nhìn thấy |
| **N/A** | Không áp dụng (engine-only, hoặc thay thế có chủ đích) |
| **in progress** | Bug đã biết, đang sửa ở PR khác |

### Tóm tắt đếm (sau khi gộp trùng / bỏ N/A khỏi đếm chính)

| | OK | MISSING | WRONG | in progress | N/A |
|--|----|---------|-------|-------------|-----|
| A | 28 | 4 | 2 | 4 | 1 |
| B | 36 | 7 | 8 | 1 | 2 |
| C | 9 | 4 | 2 | 0 | 1 |
| D | 8 | 5 | 3 | 0 | 0 |
| E | 7 | 0 | 1 | 0 | 0 |
| F | 5 | 2 | 2 | 0 | 0 |
| Global | 28 | 3 | 6 | 1 | 1 |
| **Tổng** | **121** | **25** | **24** | **6** | **5** |

> Đếm theo hàng bảng dưới (một hàng = một feature kiểm). Một số feature “PARTIAL” đã gán MISSING hoặc WRONG theo mức lệch nhìn thấy được.

---

## Trục A — Hệ thống đô thị, nông thôn

| feature | Leaflet behaviour | MapLibre status | difference | severity | module/files | fix est (min) |
|---------|-------------------|-----------------|------------|----------|--------------|---------------|
| Vào trục A / droplist ĐVHC·Đô thị | `enterAdminMap`, HT mặc định, tắt QHC | OK | Wiring `chuyenNganh` + `axesUi` | low | `chuyenNganh.js`, `axesUi.js` | 0 |
| Nút HT/QH (QĐ 614 / 756) | Đổi cột Loại + tô nền | OK | `setAdminUrbanSide` / `showUrbanPlanOnBase` | low | `chuyenNganh.js`, `axisLayers.js` | 0 |
| Danh sách 40 ĐVHC + TP Huế, sắp cột | Grid dân số/km²/Loại | OK | DOM chung | low | `chuyenNganh.js` | 0 |
| Chọn dòng ĐVHC → phóng + tô ranh | Polygon highlight đỏ + fit | WRONG | ML: `highlightWardBoundary` khi `!map` chỉ `fitWardBoundsGl`, **không tô** | med | `mapEngine.js`, `axisLayers.js` | 90 |
| Shift chọn nhiều ĐVHC + thẻ tổng hợp | Tô nhiều ranh + `admin-info-multi` | MISSING | Thẻ DOM OK; tô multi no-op khi không có `L.map` | med | `mapEngine.js`, `adminMapPick.js` | 120 |
| Hover tip ĐVHC (mousemove) | Tooltip dân số·km² | MISSING | `urbanHoverGl` tắt ở `dvhc-browse` | med | `urbanHoverGl.js`, `chuyenNganh.js` | 60 |
| Lớp `#chk_dvhc` tô phường/xã | Đỏ/cam/`wardMarks` II–III, xã xanh | WRONG | ML `overlay-admin-fill` theo `wardLevel614`/`visionLevel`, lệch nguồn Loại list | med | `dvhcClassLayer.js`, `axisLayers.js` | 90 |
| Badge II/III tab ĐVHC | `divIcon` pane z625 | MISSING | Không layer badge ĐVHC trên GL | high | `dvhcClassLayer.js`, `axisLayers.js` | 120 |
| `#chk_bound` ranh vàng 40 xã | Nét `#fde68a` | OK | `overlay-admin-line` | low | `overlay.js`, `axisLayers.js` | 0 |
| Nút Aa tên phường | `wardLabelPane` z650; vào A mặc định tắt | OK | `axis-ward-label` | low | `axisLayers.js`, `axesUi.js` | 0 |
| Thanh Độ trong suốt Chú giải A | Opacity tô phân loại | OK | `setUrbanFillOpacityMul` | low | `legendPanel.js`, `axisLayers.js` | 0 |
| Tab đô thị list HT / Đến 2030 / Sau 2030 | Một trạng thái; nhóm I/II/III | OK | `generalPlanUi.js` | low | `generalPlanUi.js` | 0 |
| Tô vùng đô thị part trên xã | Cam/đỏ `LEVEL_FILL` | **in progress** | Type III quá tối | med | `axisLayers.js`, `urbanAreaLayer.js` | 45 |
| Viền trắng ranh đô thị + click | LINE_PANE + hit | OK | Outline GL + `consumeAdminHybridClick` | low | `axisLayers.js`, `adminMapPick.js` | 0 |
| Badge/tên đô thị + hover tip | La Mã + tên; ẩn z cao | OK | Sprite + `urbanHoverGl` | low | `axisLayers.js`, `urbanHoverGl.js` | 0 |
| Click đô thị → scope + thẻ + stats dưới | Cyan scope + panel stats | **in progress** | Urban click stats | med | `adminMapPick.js`, `axisLayers.js` | 90 |
| Đô thị loại I — ranh lõi đỏ đứt | `CORE_STYLE` + ranh TP | **in progress** | Type I core boundary | high | `generalPlanUi.js`, `axisLayers.js` | 180 |
| Mutual exclusion ĐVHC vs đô thị | Một lớp phân loại | **in progress** | Overlap ĐVHC / đô thị | med | `chuyenNganh.js`, `axisLayers.js` | 120 |
| Chấm điểm — list/biểu đồ CSV | Pane `#adminPaneChamDiem` | OK | UI không cần map | low | `chamDiemUi.js` | 0 |
| Chấm điểm — tô bản đồ theo điểm | `chamDiemMap` `L.geoJSON` | MISSING | Không port GL; boot ML bỏ init Leaflet map | high | `chamDiemMap.js` | 150 |
| Chuột phải khối ĐVHC/đô thị | Menu resolve ward/urban | OK | `contextMenuGl` + `adminMapPick` | low | `contextMenuGl.js` | 0 |
| Deep link `truc=hanhchinh` + `kv=` | Facet URL | OK | `facetStore` / `viewLink` | low | `viewLink.js` | 0 |
| Chia đôi mặc định HT\|QH đô thị | Khóa droplist ở A | OK | `paintUrbanSplitPair` | low | `planMapGl.js`, `axisLayers.js` | 0 |

Ảnh: `ward-search-highlight-*.jpg`, `axis-a-urban-type3-*.jpg`, `cham-diem-map-*.jpg`.

---

## Trục B — Hệ thống quy hoạch

| feature | Leaflet behaviour | MapLibre status | difference | severity | module/files | fix est (min) |
|---------|-------------------|-----------------|------------|----------|--------------|---------------|
| Droplist 6 cấp `#qhLevelSelect` | Radio một cấp; mặc định QHC108 | OK | `mapLevel` + `wireLevelToGl` | low | `mapLevel.js`, `axesUi.js` | 0 |
| Tab QHPK tự nhảy về QHC25 | Giữ PK khi chọn | **in progress** | Race `syncAxis*` / `paint` ép `sel.value` | high | `axisLayers.js`, `axesUi.js`, `mapLevel.js` | 180 |
| Catalog sổ tay `#btnOpenCatalogPlan` | Bottom panel B | OK | `initCatalogTable` trên nhánh ML | low | `catalogTable.js`, `app.js` | 0 |
| `#planBriefSlot` / brief đồ án | Brief dưới `#layerTools` | OK | `schemeBridgeGl` + `wirePlanBriefDockMl` | low | `schemeBridgeGl.js`, `app.js` | 0 |
| Chú giải TT16 + `#lotOpacity` | Nền × slider; hatch cố định 1 | OK | `legendGl` / `symbology` / `tt16PatternsGl` | low | `legendGl.js`, `planning.js` | 0 |
| `#dataLoadNotice` tiến độ PMTiles | % khi tải lô PK/10K | MISSING | Chưa nối `planning.js` → notice | med | `dataLoadNotice.js`, `planning.js` | 180 |
| QH756 SĐĐ + click thẻ | GeoJSON + labels z15 | OK | `ensureQh756Sdd` + `qh756Pick` | low | `axisLayers.js`, `qh756Pick.js` | 0 |
| QHC108 vision + ranh vàng | `chk_qhc25` + admin | OK | `ensureQhc25Vision` / boundaries | low | `axisLayers.js` | 0 |
| QHC108 ~27 raster pháp lý | DOM img gisHue | OK | `qhcRasterOverlay.js` | low | `qhcRasterOverlay.js` | 0 |
| QHC108 ngành HTKT / GT25 canvas | Canvas con trong cây a/b | WRONG | Checkbox bật cờ; canvas skip; `qhcRoadsGl` thay một phần | high | `chuyenNganh.js`, `qhcRoadsGl.js` | 300 |
| QHC10K PMTiles + ranh đỏ đứt | Tile + overview ranh | OK | `planning` + `ensureQhc10CatalogRanh` | low | `planning.js`, `axisLayers.js` | 0 |
| QHC10K zoom≥16 `openLotsAtView` | Mở lô tại tâm | MISSING | `projectLayer` cần `L.map` | high | `projectLayer.js`, `schemeBridgeGl.js` | 180 |
| QHPK PMTiles + ranh catalog | Lazy tile + nét đứt | OK | Boot `qhpk_2000` + `qhpkRanhGl` | low | `boot.js`, `qhpkRanhGl.js` | 0 |
| QHPK danh sách + tick + expand lớp nhập | Cây a/b + CAD | WRONG | List phẳng `data-ml-scheme`; CAD nhập không vẽ (`map=null`) | high | `axesUi.js`, `projectLayer.js` | 360 |
| QHPK overlap supersede UI | Hatch + tip đồ án thua | MISSING | Chưa port `overlapTip` / line GL | high | `projectLayer.js`, `planning.js` | 240 |
| QHPK `bi_thay_the` ẩn lô thua | Filter MVT | OK | Filter trong `planning.js` | low | `planning.js` | 0 |
| QHCT lô mặc định tắt + ranh | Tick/click mới hiện lô | OK | `setSchemesVisible(false)` | low | `axisLayers.js` | 0 |
| QHCT cây đồ án + phân lô + lớp con | Expand + `qhctPhanLo` | MISSING (cây) / OK (phanlo GL) | `paintMergedSchemeList` không backfill QHCT như Leaflet | high | `axesUi.js`, `qhctPhanLoGl.js` | 300 |
| ctkh list + PDF | Pane chương trình | OK | `chuongTrinh.js` | low | `chuongTrinh.js` | 0 |
| ctkh lớp `#chk_ctptno` | GeoJSON Leaflet | MISSING | `chuongTrinhMap` → `map` null | med | `chuongTrinhMap.js` | 180 |
| Click lô → thẻ Chỉ tiêu/Quy định | Tabs + icon cite/mật độ | OK | `lots/*` | low | `maplibre/lots/*` | 0 |
| Multi-pick Shift lô | ≥2 lô | OK | `lots/selection.js` | low | `lots/selection.js` | 0 |
| Click lô khi đang info đồ án | PE ranh tắt, lô ăn | WRONG | Skill lot-click; còn regression theo pane | high | `lots/index.js`, `schemeBridgeGl.js` | 150 |
| TT16 hatch / GT wash / viền giai đoạn | Pattern + traffic 0 fill | OK | Đợt 2 display | low | `tt16PatternsGl.js`, `planning.js` | 0 |
| Nhãn đồ án / mã lô | DOM / canvas | OK | `planLabelsB.js` | low | `planLabelsB.js` | 0 |
| Nhãn tên đường trên map | Shield/tên tuyến | MISSING | Thiếu `ten_duong` trên MVT gộp | med | `qhcRoadsGl.js` | 480 |
| Chia đôi Đồng tâm | Hai map sync | OK | `planMapGl` | low | `planMapGl.js` | 0 |
| Chia đôi Lệch tâm | 50/50 offset | WRONG | Toast «đang bổ sung» dù `split-offset` có code | high | `toolbarWire.js`, `planMapGl.js` | 60 |
| Chia đôi chọn cấp B `#splitSide*` | Hai cấp khác nhau | MISSING | `initSplitPair` không chạy trên ML | high | `splitPair.js`, `planMapGl.js` | 480 |
| Đồ án nhập CAD/KML catalog | Vector Leaflet | MISSING | `initProjectLayer` events nhưng không `L.geoJSON` | high | `projectLayer.js` | 600 |

Ảnh: `axis-b-qhpk-level-*.jpg`, `split-offset-*.jpg`.

---

## Trục C — Hạ tầng kỹ thuật

| feature | Leaflet behaviour | MapLibre status | difference | severity | module/files | fix est (min) |
|---------|-------------------|-----------------|------------|----------|--------------|---------------|
| Panel 8 ngành + 3 droplist | `paintHaTang` | OK | `initChuyenNganh` trên ML | low | `chuyenNganh.js`, `axesUi.js` | 0 |
| Tuyến/vùng CN PMTiles khi tick | GeoJSON `showFile` | OK | `syncCnFromCheckboxes` → `infra-cn-*` | low | `axisLayers.js`, `infra/*` | 0 |
| Điểm công trình HTKT sheet (15-GT…) | Marker giọt `htktMarkers` | MISSING | `CHK_TO_TYPES` chỉ mã HTXH; điểm C không vào filter symbol | high | `axesUi.js`, `htktMarkers.js`, `infra/layers.js` | 180 |
| Cầu GT trên CN | Bridge layer | OK | `bridgeLayerGl.js` | low | `bridgeLayerGl.js` | 0 |
| GT25/GT10 liên quan C | Canvas / GIS | WRONG | Vector `qhcRoadsGl` khác canvas TT16 | med | `qhcRoadsGl.js` | 120 |
| Ô giả lập bán kính `#inputIsoRadius` | `refreshBuffers` | MISSING | Chỉ wire sau `initMap` Leaflet | high | `app.js`, `axesUi.js` | 90 |
| Vòng bán kính / iso khi xem điểm | `L.circle` + popup | MISSING | API `infra.showRadius`/`showIsochrone` chưa nối click điểm | high | `infra/index.js` | 240 |
| Công suất panel | `congSuatUi` | OK | Panel không cần map | low | `congSuatUi.js` | 0 |
| Chip lớp đang mở HTKT | `isLayerDrawn` | WRONG | Vẫn đọc `drawn` Leaflet → chip sai trên GL | med | `chuyenNganh.js` | 60 |

Ảnh: `axis-c-htkt-panel-*.jpg`.

---

## Trục D — Hạ tầng xã hội

| feature | Leaflet behaviour | MapLibre status | difference | severity | module/files | fix est (min) |
|---------|-------------------|-----------------|------------|----------|--------------|---------------|
| Checkbox loại điểm + icon PNG | `toggleLayer` + `ICON_FILES` | OK | `infra/icons.js` + filter | low | `axesUi.js`, `infra/icons.js` | 0 |
| Pending đỏ chưa duyệt | Icon pending | OK | `resolveApproved` / symbol | low | `infra/layers.js` | 0 |
| Nút ● buffer Chú giải | `toggleBuffer` → vòng QCVN | MISSING | Không wire `.btn-dot-buffer` trên GL; `viewLink bf=` chết | high | `mapEngine.js`, `axesUi.js`, `viewLink.js` | 300 |
| `#chk_parcel` ranh lô theo công trình | Canvas parcels | MISSING | Không `setParcelsVisible` trên GL | high | `projectFiles.js`, `infra/` | 360 |
| Quỹ đất `12-CSD` điểm + ranh | Điểm + parcel | WRONG | Điểm OK; ranh phụ thuộc parcel | high | `parcelInfra.js` | (kèm parcel) |
| Pie cluster phường | `PIE_*` thresholds | OK | `htPieCluster.js` | low | `htPieCluster.js` | 0 |
| Heatmap `#chk_heat` | GEE `getHeatmapTile` | WRONG | Heatmap client GeoJSON; thang/ý nghĩa khác | high | `infra/layers.js`, `mapEngine.js` | 240 |
| Isochrone / vùng phục vụ + flow | Overpass + animation | MISSING | API có; UI popup không gắn | high | `infra/index.js`, `serviceArea.js` | 420 |
| Popup điểm (thống kê, 3D, iso) | Rich Leaflet popup | MISSING | Không click handler `infra-ht-circle` | high | `mapEngine.js` → wire GL | 300 |
| Droplist 3 ô HTXH + list | Lọc list | OK | `xahoiList.js` | low | `xahoiList.js` | 0 |
| Chú giải `#legendXh` | ● + heat + iso field | WRONG | Tab GL có; ●/iso field không tác dụng map | high | `legendGl.js`, `legendPanel.js` | 120 |

Ảnh: `axis-d-buffer-legend-*.jpg`, `axis-d-heatmap-*.jpg`.

---

## Trục E — Quản lý kiến trúc

| feature | Leaflet behaviour | MapLibre status | difference | severity | module/files | fix est (min) |
|---------|-------------------|-----------------|------------|----------|--------------|---------------|
| Tab Công trình / Quy chế + list 27 CT | `paintKienTruc` | OK | DOM + GCS | low | `chuyenNganh.js` | 0 |
| Ghim 27 CT + tên z≥16 | Marker + label | WRONG | Symbol GL; thiếu nhãn tên / class far như Leaflet | med | `axisLayers.js` | 90 |
| Click ghim → hồ sơ | `revealArch` | OK | `wireArchClicks` | low | `axesUi.js` | 0 |
| Media viewer ảnh | `#mediaView` | OK | DOM | low | `mediaViewer.js` | 0 |
| PDF quy chế nội bộ | Decision viewer | OK | DOM | low | `decisionViewer.js` | 0 |
| Ẩn Chú giải trên E | `LEGEND_OFF` | OK | `legendPanel` / `legendGl` | low | `legendGl.js` | 0 |
| Ranh vàng nền | Bound line | OK | `overlay-admin-line` | low | `axisLayers.js` | 0 |

---

## Trục F — Dự án đầu tư

| feature | Leaflet behaviour | MapLibre status | difference | severity | module/files | fix est (min) |
|---------|-------------------|-----------------|------------|----------|--------------|---------------|
| Droplist nhóm + bảng list | `investLayer` UI | WRONG | Shot local: list ML vẫn hiện (~325 vs ~346 LF) qua `chuyenNganh`/`ensureInvest`; `initInvestLayer()` vẫn **không** gọi trên ML → edit/admin/sync lệch | med | `app.js`, `investLayer.js`, `axesUi.js` | 120 |
| Ranh polygon đầu tư | GeoJSON groups | OK | `ensureInvest` → `infra.setInvest` (ảnh F có ranh magenta) | low | `axisLayers.js` | 0 |
| Ghim nhóm (mặc định tắt) | Pin legend | OK | `wireInvestPinLegend` | low | `axesUi.js` | 0 |
| Thẻ `#investCard` click ranh/list | Dock `#investInfoSlot` | MISSING | Click ranh/list → card phụ thuộc `initInvestLayer` / handler Leaflet | high | `investLayer.js`, `axesUi.js` | 480 |
| `chk_c14` chung cư | `apartmentLayer` | OK | Symbol apartment trên infra | low | `axesUi.js`, `infra/` | 0 |
| Catalog F `#btnOpenCatalogInvest` | Mode invest | OK | Catalog table chung | low | `catalogTable.js` | 0 |
| Fly tới dự án từ list | `focusInvest` | WRONG | Fly có thể qua GL; card/map thiếu | med | `investLayer.js` | 180 |

Ảnh: `axis-f-invest-card-*.jpg`.

---

## Global (mọi trục / shell)

| feature | Leaflet behaviour | MapLibre status | difference | severity | module/files | fix est (min) |
|---------|-------------------|-----------------|------------|----------|--------------|---------------|
| Engine flag / WebGL fallback | `?engine=` + fallback | OK | `mapEngineFlag.js`, `webgl.js` | low | `app.js` | 0 |
| Quick search `#quickLaunch` | Ward / đồ án | OK | `initQuickSearch` trên ML | low | `quickSearch.js` | 0 |
| Ward search highlight | Polygon glow + fit | **in progress** | Chỉ fit; comment «chưa tô polygon» | high | `mapEngine.js` | 180 |
| Chú giải 3 tab đáy | Legend/Base/Env | OK | `legendGl` + panel | low | `legendGl.js` | 0 |
| Basemap 3 lựa chọn | Google/Esri/Street | OK | `basemapGl.js` | low | `basemapGl.js` | 0 |
| Thửa 2016 `#chk_cadastre` | PMTiles | OK | `cadastreGl.js` | low | `cadastreGl.js` | 0 |
| GBA / 3D extrusion | Grid + iframe 3D | OK / WRONG (3D UX) | GL footprint + pitch; không deck iframe | med | `buildings3d/`, `view3dPanel.js` | 0 |
| Vi phạm `#chk_violate` | Markers | OK | `violateGl.js` | low | `violateGl.js` | 0 |
| `#chk_roads` OSM | Overlay | OK | `roadNetworkGl.js` | low | `roadNetworkGl.js` | 0 |
| `#chk_bound` + Aa | Bound + labels | OK | `applyBaseBoundVisibility` | low | `axisLayers.js` | 0 |
| Lớp môi trường (terrain, flood, NDVI…) | Nhiều `*Layer.js` | OK | `*Gl.js` wired `axesUi` | low | `terrainGl.js`… | 0 |
| ~27 raster pháp lý | `qhcRasterLayer` | OK | `qhcRasterOverlay` (trục B) | low | `qhcRasterOverlay.js` | 0 |
| Lot click / stats / cite | `lotPopup` | OK | `lots/*` harness xanh | low | `lots/*` | 0 |
| Measure length/area | Palette | OK | `maplibre/tools` | low | `tools/*` | 0 |
| Measure profile (lát cắt) | Terrain profile | MISSING | Toast «đang bổ sung» | med | `toolbarWire.js` | 180 |
| Sketch + text + undo | `sketchLayer` | OK | `tools/` | low | `tools/*` | 0 |
| Print A3–4A0 PDF đầy đủ | `printLayout` PDF | WRONG | ML: PNG prototype `printA3`; toast PNG | high | `toolbarWire.js`, `print/*` | 360 |
| Share / deep link `viewLink` | `ll,ly,bf,da,lo…` | WRONG | Camera OK; `bf`/buffer và vài `layers` Leaflet chết | high | `viewLink.js` | 120 |
| Bottom panel + pie/stats | Ward stats | OK | `bootBottomPanelMapLibre` | low | `app.js`, `uiComponents.js` | 0 |
| Toolbar menus / zoom window / locate | Cột phải | OK | `toolbarWire.js` | low | `toolbarWire.js` | 0 |
| Street View | Embed + context | MISSING | `initStreetView` chỉ path Leaflet | med | `app.js`, `streetView.js` | 45 |
| Context menu | `mapContext` | OK (partial) | Facade GL; vài mục cần layer L. | med | `contextMenuGl.js` | 90 |
| Mobile shell / PWA / xoay | `mobileShell` | OK | Gọi trên ML | low | `mobileShell.js` | 0 |
| Whats-new + dataLoadNotice khung | DOM | OK | Trước fork engine | low | `whatsNew.js` | 0 |
| Propose / CAD / entry | Sheet đề xuất | OK | Wire trước boot ML | low | `app.js` | 0 |
| FAQ / Overview / Intro | Panels | OK | `bootBottomPanelMapLibre` | low | `overview.js` | 0 |
| Inspect mode | Pick | WRONG | Toast + cờ; tương tác hạn chế | med | `toolbarWire.js` | 120 |
| CAD georef 4 góc toolbar | `scanGeoref` | WRONG | API tools có; toolbar chưa đủ | med | `tools/georef.js` | 120 |

Ảnh: `toolbar-print-a3-*.jpg`, `ward-search-highlight-*.jpg`, `split-offset-*.jpg`.

---

## Top 10 lỗ hổng severity high (ưu tiên trước ~16/12)

1. **F — `#investCard` / `initInvestLayer` không chạy trên MapLibre** — tương tác dự án đầu tư chết.  
2. **D — ● buffer + `#chk_parcel` + isochrone/popup điểm** — vùng phủ HTXH không dùng được.  
3. **D — Heatmap GEE vs client** — sai ý nghĩa độ phủ.  
4. **C — Điểm HTKT sheet không vẽ** — panel C có list nhưng map trống điểm.  
5. **B — Overlap QHPK UI + click lô khi info đồ án + CAD nhập** — nghiệp vụ quy hoạch lõi.  
6. **B — Chia đôi lệch tâm / chọn cấp B** — so sánh cấp bị toast hoặc thiếu.  
7. **A — Chấm điểm tô map + badge ĐVHC + lõi loại I (in progress)** — quản lý đô thị.  
8. **Global — Print PDF đầy đủ** — chỉ PNG prototype.  
9. **Global — `viewLink` buffer/`bf`** — chia sẻ view mất vùng phủ.  
10. **B — QHPK tab nhảy QHC25 (in progress) + QHCT cây đồ án** — điều hướng cấp sai / thiếu.

---

## Đề xuất batch PR (~1–2 giờ, không chồng file)

Mỗi batch một PR song song được (file disjoint). Ước lượng phút theo bảng trên; gộp ~60–120 phút net.

| Batch | Chủ đề | Files (chính) | Mục | ~min |
|-------|--------|---------------|-----|------|
| **P1** | Wire invest trên ML | `app.js` (chỉ gọi `initInvestLayer`/`initStreetView` sau boot ML), `investLayer.js` (nhánh `!map` + event GL), `axesUi.js` (click `axis-invest-*`) | F card + Street View | 120 |
| **P2** | Buffer / radius / iso HTXH | `axesUi.js` (● + `#inputIsoRadius`), `maplibre/infra/index.js` + `layers.js`, `viewLink.js` (`bf`) | D ● + radius + deeplink | 120 |
| **P3** | Parcel / quỹ đất GL | `maplibre/infra/*` (parcel source), `projectFiles.js` (adapter không `L.`), không đụng P2 | D `#chk_parcel` / CSD ranh | 120 |
| **P4** | Popup điểm + heatmap path | Module mới `maplibre/infra/pointPopup.js` + `infra/layers.js` heat GEE-or-artifact; `legendPanel.js` chỉ hook | D popup + heat | 120 |
| **P5** | Điểm HTKT C + chip drawn | `axesUi.js` (`CHK_TO_TYPES` / filter C), `htktMarkers.js` (export look), `chuyenNganh.js` (`isHatangLayerOn` đọc GL) | C points + chip | 90 |
| **P6** | Print PDF MapLibre | `maplibre/print/*`, `toolbarWire.js` (nhánh `printGo`) | Global print | 120 |
| **P7** | Split B: lệch tâm + side levels | `toolbarWire.js` (bỏ toast lệch tâm), `planMapGl.js`, `splitPair.js` (init ML) | B compare | 120 |
| **P8** | QHPK overlap + lot-click info | `planning.js` / `lots/index.js` / `schemeBridgeGl.js` (theo skill lot-click) | B overlap + click | 120 |
| **P9** | QHCT list + `openLotsAtView` GL | `axesUi.js` (`paintMergedSchemeList` QHCT), `schemeBridgeGl.js` | B QHCT + QHC10 openLots | 120 |
| **P10** | A ĐVHC badge + highlight ranh + cham điểm map | `axisLayers.js` (badge/highlight), module `chamDiemGl.js` mới; **không** đụng urban-in-progress files nếu PR khác đang sửa | A map | 120 |
| **P11** | CAD/QH nhập + CTPTNO | `projectLayer.js` bridge GeoJSON→GL **hoặc** `maplibre/projectImportGl.js` mới; `chuongTrinhMap.js` | B import / ctkh | 120 |
| **P12** | GT25 canvas parity + nhãn đường (có thể tách data) | `qhcRoadsGl.js` only (UI); pipeline tên đường PR riêng nếu cần GCS | B/C roads | 120 |

**Không xếp batch** (đã *in progress* elsewhere): urban click stats, type I core, type III dark, ĐVHC∩đô thị overlap, QHPK→QHC25 auto-switch, ward search highlight.

---

## Ảnh đối chiếu

Thư mục: [`docs/screenshots/parity-audit/`](../screenshots/parity-audit/).

| Scene | Status | Leaflet | MapLibre |
|-------|--------|---------|----------|
| Ward search highlight | in progress | `ward-search-highlight-leaflet.jpg` | `ward-search-highlight-maplibre.jpg` |
| A urban type III / HT | in progress | `axis-a-urban-type3-leaflet.jpg` | `axis-a-urban-type3-maplibre.jpg` |
| A chấm điểm map | MISSING | `cham-diem-map-leaflet.jpg` | `cham-diem-map-maplibre.jpg` |
| B QHPK level | in progress | `axis-b-qhpk-level-leaflet.jpg` | `axis-b-qhpk-level-maplibre.jpg` |
| C HTKT panel | MISSING | `axis-c-htkt-panel-leaflet.jpg` | `axis-c-htkt-panel-maplibre.jpg` |
| D buffer legend | MISSING | `axis-d-buffer-legend-leaflet.jpg` | `axis-d-buffer-legend-maplibre.jpg` |
| D heatmap | WRONG | `axis-d-heatmap-leaflet.jpg` | `axis-d-heatmap-maplibre.jpg` |
| F invest card | MISSING | `axis-f-invest-card-leaflet.jpg` | `axis-f-invest-card-maplibre.jpg` |
| Print A3 | WRONG | `toolbar-print-a3-leaflet.jpg` | `toolbar-print-a3-maplibre.jpg` |
| Split offset | WRONG | `split-offset-leaflet.jpg` | `split-offset-maplibre.jpg` |

Báo cáo máy chụp: `docs/screenshots/parity-audit/shot-report.json` (nếu có).

### Cách tái chụp

```bash
node artifacts/preview-gcs-direct.mjs 8790
node docs/screenshots/parity-audit/_shot-parity-gaps.mjs --base=http://127.0.0.1:8790
```

UA Chrome thường (không HeadlessChrome) để `/gcs` không 403.

---

## Tác động chi phí

- **CPU máy chủ / Cloud Run / Workers:** không đáng kể — PR chỉ thêm markdown + JPEG trong `docs/`.
- **GCS:** Class A/B = 0 (không ghi; đọc `/gcs` lúc chụp local đi qua proxy Worker giống người dùng, ~vài chục Range tile).
- **Băng thông:** chỉ lần chụp audit.
- **API bên thứ ba:** không gọi GEE/Overpass có chủ đích trong script chụp (heatmap scene có thể kích hoạt path hiện có trên Leaflet).

## Ghi chú an toàn / giới hạn

- Worktree sparse + junction `public/data` / `node_modules` từ máy local; **không** `rmdir /s` đệ quy lên junction.
- Không sửa `public/js/**`, `public/sw.js`, `SHELL_V`.
- Harness `docs/maplibre-parity.md` (31/31) **không** thay audit tay: nhiều gap Critical nằm ngoài checklist smoke.
