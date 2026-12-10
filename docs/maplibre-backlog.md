# MapLibre backlog (không chặn khung)

Các mục dưới **không** sửa trong vòng STEP 5 (owner: ưu tiên khung tổng thể chạy đúng). Ảnh tham chiếu: `docs/screenshots/maplibre-step1/` (STEP 1) và `docs/screenshots/maplibre-step5/` (STEP 5).

## Từ STEP 1 (giữ)

| # | Mục | Ảnh | Nguyên nhân nghi |
|---|-----|-----|----------------|
| B1 | Hướng hoa văn từng khóa vs cảm nhận mắt (VD O-NO/`Nhomnhao` = **nét dọc** theo `TT16_PATTERN_AXIS` / `hatchTileCanvas`; nếu Leaflet trông «chéo» có thể là khóa khác như `Langxom` hoặc mật độ ô) | `maplibre-z18-pattern-crop.png` / `leaflet-z18-pattern-crop.png` | Cùng `hatchTileCanvas`; lệch cảm nhận hoặc khác khóa resolve — audit `key→axis` trong `metrics.json` / `__maplibreViewportSymbology.keyAxis` |
| B2 | ~~Đường GT tô xám nhạt~~ | `docs/screenshots/maplibre-display2/` | **Đã sửa đợt 2** — `fill-opacity` 0 (`feature-state.tr` + match khóa GT) |
| B3 | Viền lô: độ dày/anti-alias GL vs canvas Leaflet (đã dùng màu ink TT16 + ~2px từ z16) | cặp z17/z18 | Một phần qua B10 đợt 2; còn lệch AA GL thì để mắt |
| B4 | Diff % pixel cặp ảnh ~90% — chrome UI khác + **Leaflet headless đôi khi không kịp vẽ QHPK** (ảnh chỉ nền vệ tinh) dù cùng `ll=` | `leaflet-z17-pattern.png` vs MapLibre | Chờ catalog/tile pane; so sánh ROI; hoặc fixture ảnh Leaflet đã chụp tay |
| B5 | Chỉ 8 đồ án prototype — vùng ngoài bbox kế hoạch trống trong khi Leaflet QHPK toàn TP vẫn tô | mép khung z14/z17 | Cố ý khi fallback proto; hết khi manifest có `maplibre/qhpk_2000.*` |
| B6 | GeoJSON pattern đã bỏ; nếu còn khe 1px hiếm ở biên tile MVT | (nếu tái hiện) | Buffer tippecanoe / overzoom z16→18 — cùng file PMTiles Leaflet |
| B7 | Schema `thu_tu_uu_tien` / supersede / panel A–F / glyph GCS | — | Gaps STEP 2–3 / STEP 11 |

## Thêm STEP 5 (lặt vặt — không sửa trong PR này)

| # | Mục | Ghi chú |
|---|-----|---------|
| B8 | ~95 mã `loai_dat` chưa ánh xạ TT16 → màu thay «Đất khác» (`#94a3b8` / LAND_RULES) giống Leaflet | Kiểm kê: `docs/landtype-unmapped-audit.md` (+ `.json`, script `scripts/audit-unmapped-landtypes.mjs`); không đoán màu — đợi owner duyệt đề xuất «chắc» rồi mới mapping |
| B9 | ~~Opacity nền / hoa văn lệch nhẹ ở slider 50%~~ | **Đã sửa đợt 2** — `lotWhitePatternOpacity` = `LOT_FILL_FULL × slider` (mặc định slider MapLibre vẫn 0 = chỉ nét) |
| B10 | ~~Viền lô zoom lẻ hơi dày~~ | **Đã sửa đợt 2** — `line-width` interpolate mảnh hơn (`0.35`→`2`) |
| B11 | Hướng / mật độ hatch một số khóa (tiếp B1) trên preview full-city khi có tile gộp | Retake sau GATE dữ liệu |
| B14 | Nền đường phố Liberty: một số lớp nhãn/POI OpenFreeMap có thể lệch thứ tự so plugin Leaflet | Fallback Esri Light Gray khi Liberty lỗi |
| B15 | **Tippecanoe — load màu z14 còn nặng nếu bật cả QHC+QHPK+QHCT** | STEP 5 đã: (1) mặc định một cấp QHPK, (2) `fill-color` theo `loai_dat` expr (không chờ `setFeatureState`). Nếu cold vẫn >1s: rebuild `qhpk_2000` với `--drop-densest-as-needed --extend-zooms-to=14` (hoặc `--maximum-tile-bytes=200000` ở z≤14), tách `qhct_500` `minzoom=15`, QHC `maxzoom=14`; giữ `promoteId=id`, `ma_do_an`, `loai_dat`, `bi_thay_the`, `thu_tu_uu_tien`. Đo Range count + tile size z14 trước/sau trong `docs/screenshots/maplibre-step5/paint-report.json`. |

## Đã xử lý (không đưa backlog)

- **B12 planMap lệch tâm:** `planMapGl.js` — `splitKind` same/offset, `body.split-offset`, sync pan/zoom hai chiều, gỡ listener + `remove()` khi đóng; menu Đồng tâm/Lệch tâm. Ảnh: `docs/screenshots/maplibre-b12-b13/`.
- **B13 địa hình LUT FABDEM:** `terrainGl.js` — `raster-dem` Terrarium AWS + `color-relief` theo STOPS Leaflet (`terrainLayer.js`); không proxy/GCS/trả phí. Soak: `docs/screenshots/maplibre-b12-b13/soak.json`.
- **Cắt mép tile / lô thiếu (GeoJSON `sk`)** → lớp vector + `fill-pattern` hằng + `feature-state`.
- **Hatch đường GT** → `isTransportLand` ⇒ `hasPattern=false`.
- **Opacity nền** → `LOT_FILL_FULL × LOT_SLIDER_DEFAULT`.
- **Viền màu theo loại đất** → `feature-state` `ink` + `st`.
- **Cùng khung nhìn** → query `ll=lat,lng,z`.
- **STEP 5:** manifest → merged PMTiles (fallback proto); filter `bi_thay_the`; `fill-sort-key`/`thu_tu_uu_tien`; basemap + terrain; chú giải + opacity; planMap sync + `remove()`; overlay GeoJSON; gesture / zoom-window / lọc đồ án.
- **Đợt 2 hiển thị:** B2 tô GT `fill-opacity` 0; B9 `lotWhitePatternOpacity` = `LOT_FILL_FULL × slider`; B10 `line-width` mảnh hơn; viền chọn trắng `LOT_EDGE` (outline lên trên plan-*); `SHELL_V=20261210y`.
