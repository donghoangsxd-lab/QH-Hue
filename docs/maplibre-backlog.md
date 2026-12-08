# MapLibre STEP 1 — backlog (không chặn framework)

Các mục dưới **không** sửa trong vòng này (owner: ưu tiên khung + tính năng chính). Ảnh tham chiếu dưới `docs/screenshots/maplibre-step1/` sau retake `ll=` chung.

| # | Mục | Ảnh | Nguyên nhân nghi |
|---|-----|-----|----------------|
| B1 | Hướng hoa văn từng khóa vs cảm nhận mắt (VD O-NO/`Nhomnhao` = **nét dọc** theo `TT16_PATTERN_AXIS` / `hatchTileCanvas`; nếu Leaflet trông «chéo» có thể là khóa khác như `Langxom` hoặc mật độ ô) | `maplibre-z18-pattern-crop.png` / `leaflet-z18-pattern-crop.png` | Cùng `hatchTileCanvas`; lệch cảm nhận hoặc khác khóa resolve — audit `key→axis` trong `metrics.json` / `__maplibreViewportSymbology.keyAxis` |
| B2 | Đường GT: Leaflet «gần như không thấy tô»; MapLibre vẫn tô xám nhạt (`roadLotStyle` + `lotFillAlpha`) dù **đã tắt hatch** | `*-z18-pattern-crop.png` | Cùng `roadLotStyle` (có fill); khác CSS/composite canvas Leaflet vs GL — cân nhắc hạ alpha GT riêng hoặc `fill: false` nếu product muốn |
| B3 | Viền lô: độ dày/anti-alias GL vs canvas Leaflet (đã dùng màu ink TT16 + ~2px từ z16) | cặp z17/z18 | `line-width` interpolate khác `lotFrameWeight` trên canvas retina |
| B4 | Diff % pixel cặp ảnh ~90% — chrome UI khác + **Leaflet headless đôi khi không kịp vẽ QHPK** (ảnh chỉ nền vệ tinh) dù cùng `ll=` | `leaflet-z17-pattern.png` vs MapLibre | Chờ catalog/tile pane; so sánh ROI; hoặc fixture ảnh Leaflet đã chụp tay |
| B5 | Chỉ 8 đồ án prototype — vùng ngoài bbox kế hoạch trống trong khi Leaflet QHPK toàn TP vẫn tô | mép khung z14/z17 | Cố ý STEP 1; không phải cắt tile |
| B6 | GeoJSON pattern đã bỏ; nếu còn khe 1px hiếm ở biên tile MVT | (nếu tái hiện) | Buffer tippecanoe / overzoom z16→18 — cùng file PMTiles Leaflet |
| B7 | Schema `thu_tu_uu_tien` / supersede / panel A–F / glyph GCS | — | Gaps STEP 2–3 đã nêu trong PR |

## Đã xử lý trong vòng này (không đưa backlog)

- **Cắt mép tile / lô thiếu (GeoJSON `sk`)** → lớp vector + `fill-pattern` hằng + `feature-state` opacity/`sk` (không `querySourceFeatures` → GeoJSON).
- **Hatch đường GT** → `isTransportLand` ⇒ `hasPattern=false`, `st=0`.
- **Opacity nền** → `LOT_FILL_FULL × LOT_SLIDER_DEFAULT` (= 0,4).
- **Viền màu theo loại đất** → `feature-state` `ink` + `st`.
- **Cùng khung nhìn** → query `ll=lat,lng,z` (Leaflet `viewLink` + MapLibre `boot`).
