# CB-138 — Parity CAD / DXF (Đề xuất + Thẩm định) Leaflet → MapLibre

Kiểm kê trước khi port. Cột **MapLibre sau sửa** cập nhật khi merge PR này.
Highlight lô: dùng `feature-state` / props đã biết — **không** vẽ highlight từ geometry `queryRenderedFeatures`.

## A. Tab ĐỀ XUẤT (CAD Batch / ĐCCB / sketch)

| Tính năng | Leaflet hiện tại | MapLibre sau sửa | Trạng thái |
|---|---|---|---|
| Preview CAD slot RG/HT/QH/KH | `cadImportUi.drawPreview` — `L.featureGroup` + `L.geoJSON` / `L.circleMarker`; ranh `#e879f9`; lô `typeColor`; ngoài TP xám dash; pending dash; cross-ward đỏ | `maplibre/cadPreviewGl.js` GeoJSON source + fill/line/circle | đạt |
| Zoom-to / fit preview | `fitBounds` + padding panel phải | `fitBoundsGl` cùng bbox/padding | đạt |
| Tooltip lô preview | `bindTooltip(parcelTip)` | popup/tip DOM trên hover/click | đạt |
| Tem KH trên preview | `drawStampMarks` `L.circleMarker` cam/hồng, click chọn tem | circle layer + click gán | đạt |
| Highlight duyệt lô CAD | `markReview` SVG `#ef4444` blink | line layer `cad-review-mark` (CSS blink) | đạt |
| Đọc DXF/KML/GeoJSON | `drawingReaders` / `schemeIngest` / `cadImport` (không L.*) | giữ nguyên | đạt (không đổi) |
| Stamp assign (Q3/multi) | `landStamp` + click lô preview | cùng callback qua `src` prop | đạt |
| Điều chỉnh — preview import | `adjustImport.drawPreview` canvas TT16 + ranh cyan dash + tem | `maplibre/adjustGl.js` preview | đạt |
| Điều chỉnh — lớp đã lưu | `adjustLayer.drawOn` fill hatch + ranh cyan + popup | `adjustGl.drawAdjustItems` | đạt |
| Scan georef overlay | `ScanOverlay` image corners | `maplibre/tools/georef.js` image source | đạt (reuse) |
| Lot adjust popup/click | `L.popup` / turf hit | MapLibre popup + query layer props | đạt |
| ĐCCB tờ A3 mini map | `localAdjust.drawMaps` ×2 `L.map` | `localAdjustGl` MapLibre mini (không tạo Leaflet ẩn) | đạt |
| Sketch draw/edit/export | `sketchLayer` Leaflet | đã có `maplibre/tools/*` — Leaflet skip khi engine ML | đạt |
| Slots RG/HT/QH/KH + cadPair | HTML + `cadImportUi` | giữ UI; vẽ ML | đạt |
| Chồng lớp QH nền | preview trên map chính | source trước `slot-tools` | đạt |

## B. Tab THẨM ĐỊNH (DXF đồ án)

| Tính năng | Leaflet hiện tại | MapLibre sau sửa | Trạng thái |
|---|---|---|---|
| Vẽ DXF HT + QH | `projectReview.drawPhase` `L.featureGroup` + TT16 hatch canvas | `maplibre/projectReviewGl.js` fill/line/circle + pattern khi z≥16 | đạt |
| Pin + buffer bán kính | `L.circleMarker` + `L.circle` dash | circle + fill buffer polygon | đạt |
| Click lô → popup/thẻ | `clickLandLot` / `focusRow` / decision | click layer props → cùng handler | đạt |
| Focus / flash lô | `setStyle` vàng / SVG flash đỏ | feature-state `focus`/`flash` (không clone geom từ query) | đạt |
| Show/hide HT vs QH | `show.HT/QH` + `clearPhase`/`drawPhase` | filter source theo `phase` | đạt |
| So sánh HT/QH (split) | HT→map, QH→planMap | HT map chính; QH `planMap` GL khi so sánh | đạt |
| Heat độ phủ GEE | `geeTileLayer` Leaflet | raster source ML khi có URL; không tạo L.tileLayer | đạt |
| Zoom-to / fit all | `fitTo` / `allBounds` | `fitBoundsGl` | đạt |
| Export PDF bảng | HTML `html2pdf` (không L. print) | giữ nguyên | đạt |
| Overlay basemap QH | panes project lot | trước `slot-tools` | đạt |
| Catalog đồ án (projectLayer) | Leaflet lots/outline | `schemeBridgeGl` + planning tiles (không đụng CB-135) | đạt (cầu sẵn) |
| GIS dossier TT16 | HTML only (`gisDossier*`) | giữ nguyên | đạt (không vẽ map) |

## Call sites L.* (trước port — giữ code Leaflet cho `?engine=leaflet`)

| File | API chính |
|---|---|
| `cadImportUi.js` | `L.featureGroup`, `L.geoJSON`, `L.circleMarker`, `L.svg` |
| `adjustImport.js` | `L.layerGroup`, `L.geoJSON`, `L.circleMarker`, `L.marker`/`divIcon` |
| `adjustLayer.js` | `L.canvas`/`L.svg`, `L.layerGroup`, `L.geoJSON`, `L.popup`, `L.TileLayer` clip |
| `localAdjust.js` | `L.map` mini ×2, `L.geoJSON`, `L.marker`/`divIcon` |
| `projectReview.js` | `L.featureGroup`, `L.geoJSON`, `L.circleMarker`, `L.circle`, `L.svg` flash |
| `projectLayer.js` | nhiều `L.geoJSON` catalog — ML qua schemeBridge; không rewrite full ở PR này |
| `sketchLayer.js` | draw group — skip khi ML (`__maplibreTools`) |

## Fixtures kiểm chứng

- `scripts/fixtures/entry/dat-va-tuyen.dxf` (+ KML cùng thư mục)
- Tổng hợp thêm: `tests/fixtures/cad-dxf-mini.dxf` (nếu cần shot)
- Ảnh: `docs/screenshots/cad-dxf-maplibre/`
- Test chống tái phát: `scripts/test-cad-dxf-maplibre-no-leaflet.mjs`
