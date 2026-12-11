# Axis A MapLibre vs Leaflet — follow-up #353

SHELL_V: `20261211s` · branch `cursor/axis-a-maplibre-bugs-e795`

## Root causes (đợt 2)

| Bug | Nguyên nhân | Sửa |
| --- | --- | --- |
| typeIII-fill đậm | MapLibre zoom số ≈ Leaflet − 1 cùng khung → `zoomFill(z)` lấy bậc đục cao hơn SealCanvas | `zoomFillLf(z) = zoomFill(z+1)` trong `syncUrbanFillOpacity` |
| click-coverage thiếu tím | `addLayer(spec, before)` dùng `before = map.getLayer(...)` (object) → MapLibre báo `[object Object]`, không tạo lớp focus | `before` = id string (`'axis-urban-circle'`); `setUrbanFocusDimmed` ẩn tô phân loại như CSS `.urban-focused` |
| typeI-core khó thấy | Shot `HUE_EDGE` lệch tây (Hương Trà); không zoom lõi | Bounds `HUE_CORE` quanh Kinh thành; clear pick trước khi chụp |

## Probe (sau sửa)

- typeIII ML: `z≈11.27`, fill-opacity bậc `0.14` (rural `0.07`), badge `visible`
- click-coverage ML: `axis-urban-focus-areas-fill` `visible`, `n=3` kind `QHCT`, `adminFillOp=0`, `focused=true`

## Ảnh

LF|ML 1440×900 trong thư mục này: `typeIII-fill-*`, `click-coverage-*`, `typeI-core-ht-*`, `typeI-core-qh-*`, tab/biglot.

## Tác động chi phí

Không đáng kể: chỉ đổi paint opacity / thêm lớp GeoJSON client-side khi chọn đô thị; không thêm GCS/Class B/Cloud Run.
