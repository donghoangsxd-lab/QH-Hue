# MapLibre — nhãn trục B (đồ án / lô / đường)

PR: nhãn quy hoạch chi tiết & phân khu trên `?engine=maplibre`. Leaflet vẫn mặc định.

## Căn Leaflet

| Loại | Leaflet | MapLibre |
|------|---------|----------|
| Tên đồ án | `projectLayer.layoutLabels` → `.project-label` (600 **11px**, `#f1f5f9`, pill nền `rgba(15,23,42,0.72)`, chấm màu cấp; chống chồng AABB `LABEL_GAP=4`; ẩn khi bbox ranh quá nhỏ; ưu tiên cấp đang xem) | Symbol `plan-b-scheme-label` trên `plan-ranh_do_an` / layer `ranh`. Cỡ 11, màu `#f1f5f9`, halo rộng `rgba(15,23,42,0.85)` (thay pill DOM). `text-allow-overlap: false` + `text-padding: 4`. Short name = `splitProjectName(name).tenRutGon` qua `feature-state.short`. Lọc `cap` theo `#qhLevelSelect`; bỏ `RANH_BBOX`. |
| Mã lô | Tile SĐĐ QHPK/QHCT **không** vẽ chữ trên canvas. Chỉ **QH phân lô** (`qhctPhanLoLayer`, `#chk_qh_phanlo`): z≥**17**, field `c`, font 10px `#0f172a`, halo trắng, bỏ lô hẹp &lt;22px | Symbol `plan-b-lot-label-qhpk` / `-qhct` trên `qhpk_2000` / `qhct_500`, **minzoom 16** (= Leaflet 17 với tile 512). Chỉ field `ten_lo` (không coalesce `n`/`name`); lọc độ dài 1–18, **bỏ** chuỗi có khoảng trắng / dấu phẩy / «Đất…» / «Đường…» (tên loại đất chung như «Đất giao thông», «Đất mặt nước», «Hồ, ao, đầm» — màu xám/hoa văn đã đủ). Lô không có `ten_lo` mã → không ghi. Style phân lô (10px, halo trắng). |
| Chỉ tiêu (MĐXD / tầng / HSSĐ) | Không nhãn cố định trên map (chỉ thẻ/popup) | Không vẽ. Trường `mat_do_xd` / `tang_cao` / `he_so_sd` có trong schema gộp nhưng Leaflet không đưa lên map. |
| Tên đường | QHPK/QHCT: tooltip/popup (`tenduong`); không nhãn dọc tuyến. QHC: tem CT/QL/ĐT (`qhcRoads.pickRouteShields`) | **Chưa** — `ten_duong` / `tenduong` **không** nằm trong PMTiles gộp lô/ranh. Nguồn đúng: `cn_giao_thong` (pipeline vòng 3). |

## Trường PMTiles gộp

Có trên `ranh_do_an`: `id`, `ma_do_an`, `cap`, `name`, `loai_dat`, `thu_tu_uu_tien`, …

Có trên `qhpk_2000` / `qhct_500`: `ten_lo`, `loai_dat`, `ma_do_an`, chỉ tiêu khi nguồn có, …

### Thiếu (không rebuild GCS trong PR này)

| Thiếu | Hệ quả | Đề xuất build sau |
|-------|--------|-------------------|
| `kyHieu` / `ma_lo` / `c` trên lots gộp | `ten_lo` lẫn tên loại đất và mã; client chỉ hiện chuỗi giống mã (không khoảng trắng / không «Đất…») | Thêm attr mã lô khi normalize + tippecanoe; hoặc wire lớp phân lô MapLibre riêng |
| `ten_rut_gon` trên ranh | Client tự rút bằng `splitProjectName` | Có thể ghi sẵn `ten_rut_gon` lúc `export-ranh.mjs` |
| `ten_duong` trên lots/ranh | Không nhãn đường từ ba file gộp | Symbol trên `cn_giao_thong` (`tenduong`) khi bật ngành GT |
| Glyph riêng cho pill+chấm màu | Halo thay pill; không chấm màu từng đồ án | Sprite/dot theo palette `PALETTES` nếu cần sát DOM hơn |

## Module

- `public/js/maplibre/planLabelsB.js` — `initPlanLabelsB`, `syncPlanLabelsB`
- Hook: `boot.js` (1 khối try), `axesUi.js` `applyLevelToGl` → `syncPlanLabelsB(map, { cap })`
- Glyph: `/gcs/maplibre/glyphs/{fontstack}/{range}.pbf` — `Roboto Regular` (tiếng Việt có dấu)

## Ảnh / soak

- Ảnh: `docs/screenshots/maplibre-labels-b/`
  - `b-scheme-qhpk-maplibre.png` (+ crop): ~32 nhãn đồ án rút gọn, tiếng Việt có dấu
  - `b-lot-close-maplibre.png` (+ crop): mã lô `ten_lo` (vd. `5-OCT1`, `1-DT5`) ở z16
  - Cặp Leaflet cùng khung (z Leaflet = MapLibre + 1)
- Soak: `scripts/maplibre-labels-b/soak.mjs` — heap phút 2→5 **+4.49%** (PASS ≤20%) — `soak-report.json`
- Shot: `scripts/maplibre-labels-b/shot-labels.mjs` — đóng Giới thiệu; `serviceWorkers: 'block'`
- Outlines cục bộ: `npm run test:qhc-outlines` — **ok**
- Parity MapLibre local preview: 22 pass / 9 fail (lệch sẵn có pattern/click/fetch trên preview tĩnh; không nới ngưỡng) — giống ghi chú polish #303

## Tác động chi phí

- CPU Worker/Cloud Run: không đáng kể (chỉ symbol client trên tile đã có).
- GCS Class B: không thêm file; cùng Range PMTiles `ranh_do_an` / lots khi cấp B bật.
- Băng thông: không đổi URL tile; glyph đã có trên GCS.
