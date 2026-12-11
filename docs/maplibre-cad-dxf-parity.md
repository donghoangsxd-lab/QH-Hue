# CB-138 — Parity CAD / DXF (Đề xuất + Thẩm định) Leaflet → MapLibre

Bằng chứng UI thật (không ô vuông fixture). Highlight lô: `feature-state` / props — **không** clone geom từ `queryRenderedFeatures`.

**Fixture:** `scripts/fixtures/entry/dat-va-tuyen.dxf` (1 LWPOLYLINE `HT_DAT_ODT` + INSERT tem ODT/TRAM). Thẩm định/ĐCCB cần HATCH → bản tạm cùng tọa độ `docs/screenshots/cad-dxf-maplibre/_tmp/` (không ghi đè fixture).

**Ảnh:** `docs/screenshots/cad-dxf-maplibre/` · script `scripts/maplibre-cad-dxf/shot-cad-dxf.mjs` · `evidence-report.json` (console).

**Camera ML/LF:** cùng tâm/zoom `107.585939, 16.463901, z≈15.2` (trừ khi ghi chú). Đóng panel Giới thiệu trước mỗi shot.

Cột **ảnh bằng chứng**: đường dẫn ML / LF. Mục không chụp được → **chưa kiểm** (không ghi đạt).

## A. Tab ĐỀ XUẤT (CAD Batch / ĐCCB / sketch)

| Tính năng | Leaflet hiện tại | MapLibre sau sửa | Trạng thái | ảnh bằng chứng |
|---|---|---|---|---|
| Preview CAD slot RG/HT/QH/KH | `cadImportUi.drawPreview` | `maplibre/cadPreviewGl.js` | đạt | `01-propose-preview-ml.png` / `01-propose-preview-lf.png` |
| Zoom-to / fit preview | `fitBounds` + padding | `fitBoundsGl` | đạt | cùng 01–02 (tâm lô) |
| Tooltip / report lô preview | `bindTooltip` + `cadReport` | tip DOM + report | đạt | `02-propose-stamp-*.png` (tem + log TT16) |
| Tem KH trên preview | `drawStampMarks` | circle + click gán | đạt | `02-propose-stamp-ml.png` / `02-propose-stamp-lf.png` |
| Stamp assign (tem → lô) | `landStamp` + click | callback `src` | đạt | `02-propose-stamp-*.png` |
| Đọc DXF/KML/GeoJSON | `drawingReaders` / `cadImport` | giữ nguyên | đạt (không đổi) | — |
| Điều chỉnh — preview import | `adjustImport.drawPreview` | `adjustGl.js` | đạt | `03-adjust-preview-ml.png` / `03-adjust-preview-lf.png` |
| Điều chỉnh — lớp đã lưu | `adjustLayer.drawOn` | `adjustGl.drawAdjustItems` | chưa kiểm | cần hồ sơ ĐCCB trên bucket |
| Scan georef overlay | `ScanOverlay` | `georef.js` | chưa kiểm | chưa chụp ảnh scan |
| Lot adjust popup/click | `L.popup` | MapLibre popup | chưa kiểm | phụ thuộc lớp đã lưu |
| ĐCCB tờ A3 mini | `localAdjust.drawMaps` ×2 | `localAdjustGl` | chưa kiểm | `10-dccb-pane-*.png` (pane UI); A3 không dựng được offline (`10-dccb-a3-*` null) |
| Sketch draw/edit | `sketchLayer` | `maplibre/tools/*` | đạt | `test-cad-dxf-maplibre-no-leaflet.mjs` |
| Slots RG/HT/QH/KH + cadPair | HTML + `cadImportUi` | UI giữ; vẽ ML | đạt | `01-propose-preview-*.png` |
| Boot ML gắn Batch TT16 | (Leaflet path) | `app.js` gọi `initCadImport` + adjust* | đạt | regression test + 01–03 ML |

## B. Tab THẨM ĐỊNH (DXF đồ án)

| Tính năng | Leaflet hiện tại | MapLibre sau sửa | Trạng thái | ảnh bằng chứng |
|---|---|---|---|---|
| Vẽ DXF HT + QH | `projectReview.drawPhase` | `projectReviewGl.js` | đạt | `04-review-ht-qh-ml.png` / `04-review-ht-qh-lf.png` |
| Show/hide HT vs QH | `show.HT/QH` | filter `phase` | đạt | `05-review-qh-only-*.png`, `06-review-ht-only-*.png` |
| Click lô → popup/thẻ | `clickLandLot` / `focusRow` | click layer props | đạt | `07-review-click-ml.png` / `07-review-click-lf.png` |
| Focus / flash dòng bảng | SVG flash | feature-state | đạt | `08-review-focus-row-*.png` |
| So sánh HT/QH (split) | HT map / QH planMap | HT map; QH planMap GL | đạt | `09-review-split-ml.png` / `09-review-split-lf.png` |
| Pin + buffer bán kính | `L.circle` | circle + buffer fill | đạt | cùng 04–07 |
| Heat độ phủ GEE | `geeTileLayer` | raster khi có URL | chưa kiểm | cần GEE |
| Zoom-to / fit | `fitTo` | `fitBoundsGl` | đạt | cùng 04 (zoom lô) |
| Export PDF bảng | `html2pdf` | giữ nguyên | đạt (không đổi) | — |
| GIS dossier TT16 | HTML only | giữ nguyên | đạt (không vẽ map) | — |

## Console (toàn luồng shot)

Nguồn: `docs/screenshots/cad-dxf-maplibre/evidence-report.json`.

- **Lỗi JS ứng dụng:** không (sau sửa `lotClick.js` bỏ `sourceLayer` trên GeoJSON).
- **Còn lại:** `[GSI_LOGGER]: The given origin is not allowed for the given client ID.` — Google Sign-In trên origin `127.0.0.1` (không chặn CAD/DXF).

## Boot MapLibre (bắt buộc)

`app.js` nhánh `preferred === 'maplibre'` phải gọi: `initCadImport`, `initProjectReview`, `initLocalAdjust`, `initAdjustLayer`, `initAdjustImport` trước `return` sớm. Thiếu → slot DXF không nhận file. Kiểm: `scripts/test-cad-dxf-maplibre-no-leaflet.mjs`.

## Fixtures / test

- `scripts/fixtures/entry/dat-va-tuyen.dxf`
- `scripts/maplibre-cad-dxf/_make-hatch-from-fixture.mjs` + `shot-cad-dxf.mjs`
- `scripts/test-cad-dxf-maplibre-no-leaflet.mjs`
- `docs/screenshots/cad-dxf-maplibre/evidence-report.json`
