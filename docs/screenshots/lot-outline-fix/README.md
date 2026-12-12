# Ảnh minh hoạ sửa viền lô

Thư mục này chứa ảnh chụp màn hình xác nhận kết quả sửa lỗi viền lô (BUG 1 + BUG 2).

## Nội dung cần chụp (Playwright / thủ công)

| Tên file | Mô tả |
|---|---|
| `qhpk-thuan-hoa-z15.png` | Lô QHPK Thuận Hóa (TH.A-01, VH.A-03) tại z15 — viền rõ trên hatch TT16 |
| `qhpk-thuan-hoa-z18.png` | Lô QHPK Thuận Hóa tại z18 — viền vẫn hiện, không bị fill QHCT che |
| `qhc25-zone3134-z10.png` | Vùng QHC25 zone features[3134] chọn tại z10 — viền đóng kín toàn vùng |
| `qhc25-zone3134-z12.png` | Vùng QHC25 zone features[3134] chọn tại z12 — diện tích thẻ ~14.771 ha |

## Nguyên nhân lỗi đã sửa

**BUG 1:** `planning.js` thêm `raisePlanLines()` sau vòng mount ban đầu — nâng layer viền
(GeoJSON `ids.line`) lên trên mọi fill/hatch của tất cả plans; bỏ `maxzoom` điều kiện trên
layer viền GeoJSON (outline luôn hiện ở mọi zoom).

**BUG 2:** `qh756Pick.js` thêm `indexQhc25Features` / `qhc25FullFeature`; `axisLayers.js`
index sau mỗi lần `enrichVisionFeatures`; `lots/index.js` dùng full geometry cho
`axis-qhc25-vision` trong `enrich()` và `geomForOutline()`, chấp nhận MultiPolygon.
