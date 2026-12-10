# MapLibre — khung chữ nhật quanh QHC 1/10.000

## Nguyên nhân (đã `queryRenderedFeatures`)

- Layer: `plan-ranh_do_an-ranh` / `plan-ranh_do_an-ranh-fill`
- Source: `plan-ranh_do_an` · source-layer `ranh`
- Thuộc tính: `loai_dat=RANH_BBOX`, `approximate=true`, `cap=qhc`
- Nguồn dữ liệu: `scripts/maplibre-data/export-ranh.mjs` thêm polygon bbox từ tile index khi thiếu ranh thật.

Leaflet (`?engine=leaflet`) cũng có khung nét đứt đỏ quanh một số đồ án thiếu ranh (outline catalog) — ngoài phạm vi PR này (chỉ sửa MapLibre).

## Ảnh

- `before-maplibre-*`: site chính trước sửa (cam `#f59e0b` bao bbox).
- `after-maplibre-*`: cùng khung + filter bỏ `RANH_BBOX` (`bboxN=0`, giữ `RANH` thật).
- `*-crop-edge.png`: phóng to cạnh đông khung bbox.
- `before-leaflet-*`: đối chiếu Leaflet cùng bbox fitBounds.
