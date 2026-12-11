# Trục A MapLibre — báo cáo khác biệt LF/ML (đợt 3)

Ngày: 2026-12-11 · nhánh `cursor/axis-a-urban-b3-9a05` · SHELL_V `20261211g`

## Đã sửa trong PR này

| Mục | Leaflet | MapLibre trước | MapLibre sau |
|-----|---------|----------------|--------------|
| Cam III trên đô thị part (Sịa) | SealCanvas town pane đè opaque; vẫn dễ lẫn xanh xã | `fill-color` đúng `#fb923c` nhưng xanh xã lộ qua opacity → nhìn xanh | `punchRuralUnderParts` đục xanh dưới part + opacity part `zoomFill+0.35` |
| Tooltip hover đô thị | Tip sticky tên + loại trên ranh / badge | Không tip (chỉ click → thẻ) | `urbanHoverGl`: 1 `maplibregl.Popup` tái sử dụng; HTML từ `urbanHoverTipHtml` |
| Ward hover ≤ z12 | Tip phường khi z ≤ 12; tắt khi trên ranh đô thị | Không | `WARD_HOVER_MAX_ZOOM_ML = 11` (LF−1); ưu tiên hit đô thị trước ward |
| Hiệu năng hover | Leaflet DOM tooltip | — | Throttle rAF + bỏ qua nếu dịch < 2 px; query bbox 8 px (không mỗi pixel) |
| Cursor | `help` / pointer trên badge | Mặc định | `pointer` khi tip đang mở |
| Badge nhỏ z ≤ 10 | class `ua-zoom-low` thu II/III (22px), ẩn tên | `icon-size` cố định 1 | `BADGE_SMALL_ZOOM_ML = 9`; icon-size II 22/34 · III 22/28; ẩn tên ≠ I; class `ua-zoom-low` trên container |

## Ảnh chứng minh

Thư mục `docs/screenshots/axisA-fix3/`:

- `hover-hue-{maplibre,leaflet}.png` — ML tip Huế loại I OK; LF cùng khung (tip đô thị LF khó kích Playwright)
- `hover-III-{maplibre,leaflet}.png` — (cũ) tip Sịa; fill trước khi đục xanh
- `sia-nohover-{maplibre,leaflet}.png` / `sia-hover-maplibre.png` — Sịa cam III sau `punchRuralUnderParts` (± tip)
- `hover-ward-z12-{maplibre,leaflet}.png` — tip Phường An Cựu cả hai engine (ML z11 = LF z12)
- `badge-z9-{maplibre,leaflet}.png` — `ua-zoom-low` / badgeSmall cả hai

Probe không hover tại neo Sịa: chỉ `axis-urban-areas-fill` `#fb923c` (không còn `overlay-admin-fill` xanh). Pixel ML ~`rgb(197,135,71)` cam.

Console ML (lọc lỗi tip/badge): sạch trên bốn cảnh chụp lại.

## Khác biệt còn lại

| Mục | Ghi chú |
|-----|---------|
| Zoom số LF vs ML | Ảnh LF = `mlZoom + 1` để cùng khung |
| Tip sticky theo mép ranh | LF sticky trên polyline; ML Popup neo theo con trỏ (cùng nội dung) |
| Click → thẻ info | Không đổi — hover không gắn handler click |
| Biểu thức zoom trong layout | ML không cho `['zoom']` trong `case` → `badgeIconSizeAt(z)` set số/match khi sync |

## Tác động chi phí

Không đáng kể — chỉ client (`queryRenderedFeatures` throttle + Popup); không GCS / Cloud Run / API mới.
