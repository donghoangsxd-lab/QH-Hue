# MapLibre STEP 5 — ảnh so sánh

Cùng `ll=` (đóng Giới thiệu trước khi chụp). Preview local `?engine=maplibre`.
Nguồn quy hoạch: PMTiles gộp `/gcs/maplibre/*` (mode `merged`); fallback proto 8 đồ án nếu thiếu.

| File | Nội dung |
|------|----------|
| `maplibre-z14-solid.png` / `leaflet-z14-solid.png` | z14 tô đặc |
| `maplibre-z17-pattern.png` / `leaflet-z17-pattern.png` | z17 hoa văn |
| `maplibre-legend.png` / `leaflet-legend.png` | Chú giải (ll z12, tab Chú giải mở) |
| `maplibre-panel-b-filter.png` | Zoom Panel B: danh sách đồ án lấp chiều cao |
| `maplibre-split.png` | Chia đôi — hai bên có lớp quy hoạch |
| `soak-report.json` | Soak pan/zoom 5 phút (ép GC, dữ liệu gộp) |
| `paint-report.json` | Màu sau load trước/sau tối ưu |
| `parity-report.json` | Kết quả `scripts/parity/run-parity.mjs --engine maplibre` |

`ll` z14/z17: `16.4625,107.5865,14` / `…,17`. Chụp: `node artifacts/soak-and-shots-step5.mjs [base]` (preview cần proxy `/gcs`).
