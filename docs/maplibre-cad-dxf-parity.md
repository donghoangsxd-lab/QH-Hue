# CB-138 — Parity CAD / DXF (Đề xuất + Thẩm định) Leaflet → MapLibre

Bằng chứng UI thật (không ô vuông 1 lô). Highlight lô: `feature-state` / props — **không** clone geom từ `queryRenderedFeatures`.

**Fixture:** `scripts/fixtures/entry/qhpk-nhieu-lo.dxf` (~32 HATCH TT16 từ QHC Phú Lộc `hien-trang-su-dung-dat.geojson`; 8 loại: ONT/LUC/LNK/MNC/BCS/NTD/TSN/DGT). Bản HT-/QH-/DCCB- cùng thư mục; script `build-multi-lot-dxf.mjs` + `_make-hatch-from-fixture.mjs` copy vào `_tmp/`.

**Ảnh:** `docs/screenshots/cad-dxf-maplibre/` · `shot-cad-dxf.mjs` · `evidence-report.json` (console + md5).

**Camera ML/LF:** cùng tâm/zoom cụm lô `107.854912, 16.293832, z=16.3` (≥ `TT16_PATTERN_ZOOM` để thấy hoa văn). Đóng Giới thiệu; thu panel trục khi Thẩm định.

Cột **ảnh bằng chứng**: đường dẫn ML / LF. Mục không chụp được → **chưa kiểm** (không ghi đạt).

## A. Tab ĐỀ XUẤT (CAD Batch / ĐCCB / sketch)

| Tính năng | Leaflet hiện tại | MapLibre sau sửa | Trạng thái | ảnh bằng chứng |
|---|---|---|---|---|
| Preview CAD slot RG/HT/QH/KH | `cadImportUi.drawPreview` | `maplibre/cadPreviewGl.js` | đạt | `01-propose-preview-ml.png` / `01-propose-preview-lf.png` |
| Zoom-to / fit preview | `fitBounds` + padding | `fitBoundsGl` + chốt camera cụm lô | đạt | cùng 01 (z=16.3 Phú Lộc) |
| Tooltip / report lô preview | `bindTooltip` + `cadReport` | tip DOM + report | đạt | `02-propose-stamp-*.png` |
| Tem KH trên preview | `drawStampMarks` | circle + click gán | đạt | `02-propose-stamp-ml.png` / `02-propose-stamp-lf.png` |
| Stamp assign (tem → lô) | `landStamp` + click | callback `src` | đạt | `02-propose-stamp-*.png` |
| Đọc DXF/KML/GeoJSON | `drawingReaders` / `cadImport` | giữ nguyên | đạt (không đổi) | — |
| Điều chỉnh — preview import | `adjustImport.drawPreview` | `adjustGl.js` | đạt | `03-adjust-preview-ml.png` / `03-adjust-preview-lf.png` |
| Điều chỉnh — lớp đã lưu | `adjustLayer.drawOn` | `adjustGl.drawAdjustItems` | chưa kiểm | cần hồ sơ ĐCCB trên bucket |
| Scan georef overlay | `ScanOverlay` | `georef.js` | chưa kiểm | chưa chụp ảnh scan |
| Lot adjust popup/click | `L.popup` | MapLibre popup | chưa kiểm | phụ thuộc lớp đã lưu |
| ĐCCB tờ A3 mini | `localAdjust.drawMaps` ×2 | `localAdjustGl` | chưa kiểm | `10-dccb-pane-*.png` (pane UI); A3 không dựng được offline |
| Sketch draw/edit | `sketchLayer` | `maplibre/tools/*` | đạt | `test-cad-dxf-maplibre-no-leaflet.mjs` |
| Slots RG/HT/QH/KH + cadPair | HTML + `cadImportUi` | UI giữ; vẽ ML | đạt | `01-propose-preview-*.png` |
| Boot ML gắn Batch TT16 | (Leaflet path) | `app.js` gọi `initCadImport` + adjust* | đạt | regression test + 01–03 ML |

## B. Tab THẨM ĐỊNH (DXF đồ án)

| Tính năng | Leaflet hiện tại | MapLibre sau sửa | Trạng thái | ảnh bằng chứng |
|---|---|---|---|---|
| Vẽ DXF HT + QH | `projectReview.drawPhase` | `projectReviewGl.js` | đạt | `04-review-ht-qh-ml.png` / `04-review-ht-qh-lf.png` |
| Show/hide HT vs QH | `show.HT/QH` | filter `phase` | đạt | `05-review-qh-only-*.png`, `06-review-ht-only-*.png` |
| Click lô → popup/thẻ | `clickLandLot` / `focusRow` | click layer props | đạt | `07-review-click-ml.png` / `07-review-click-lf.png` (md5 ≠ 04) |
| Focus / flash dòng bảng | SVG flash | feature-state | đạt | `08-review-focus-row-*.png` |
| So sánh HT/QH (split) | HT map / QH planMap | HT map; QH `setSplitGl` | đạt | `09-review-split-ml.png` / `09-review-split-lf.png` |
| Pin + buffer bán kính | `L.circle` | circle + buffer fill | đạt | cùng 04–07 |
| Heat độ phủ GEE | `geeTileLayer` | raster khi có URL | chưa kiểm | cần GEE |
| Zoom-to / fit | `fitTo` | `fitBoundsGl` | đạt | cùng 04 (cụm lô z=16.3) |
| Export PDF bảng | `html2pdf` | giữ nguyên | đạt (không đổi) | — |
| GIS dossier TT16 | HTML only | giữ nguyên | đạt (không vẽ map) | — |
| Panel trục khi Thẩm định | thu / dock trên nửa map | `openHost` + CSS `.axis-dock` | đạt | 04–09 (dock không đè header bảng) |

## Console (toàn luồng shot)

Nguồn: `docs/screenshots/cad-dxf-maplibre/evidence-report.json`.

- **Lỗi JS ứng dụng:** không (sau sửa `lotClick.js` bỏ `sourceLayer` trên GeoJSON).
- **Còn lại:** `[GSI_LOGGER]: The given origin is not allowed for the given client ID.` — Google Sign-In trên origin `127.0.0.1` (không chặn CAD/DXF).
- **md5:** không còn ảnh trùng trong bộ shot.

## Boot MapLibre (bắt buộc)

`app.js` nhánh `preferred === 'maplibre'` phải gọi: `initCadImport`, `initProjectReview`, `initLocalAdjust`, `initAdjustLayer`, `initAdjustImport` trước `return` sớm. Thiếu → slot DXF không nhận file. Kiểm: `scripts/test-cad-dxf-maplibre-no-leaflet.mjs`.

## Sửa UI Thẩm định (ML)

1. `planMap.setSplit` → `setSplitGl` (tránh `#mapPlan` đen khi `autoCompare`).
2. `openHost`: thu panel trục (`right-collapsed`) như LF mặc định.
3. CSS: `body.project-review.right-collapsed .axis-dock` neo trong nửa map, không đè bảng Thẩm định.

## Fixtures / test

- `scripts/fixtures/entry/qhpk-nhieu-lo.dxf` (+ HT-/QH-/DCCB-/meta)
- `scripts/maplibre-cad-dxf/build-multi-lot-dxf.mjs` + `_make-hatch-from-fixture.mjs` + `shot-cad-dxf.mjs`
- `scripts/test-cad-dxf-maplibre-no-leaflet.mjs`
- `docs/screenshots/cad-dxf-maplibre/evidence-report.json`
