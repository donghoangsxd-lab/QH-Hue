# MapLibre TT16 pattern — ảnh so sánh

Chụp sau khi sửa parity `proto-tt16-pattern` / `tt16-pattern`.

## Cách chụp (bắt buộc)

- **Cùng khung:** cùng `lat,lng`, **z17**, viewport 1280×800 cho Leaflet và MapLibre.
- **Crop:** cùng vùng pixel giữa khung.
- **Đóng** panel Giới thiệu + droplist trục (`layerMagMenu` / `mag-open`).
- **Tắt nhà / 3D** trên cả hai engine (MapLibre: `buildings3d.hide` + ẩn layer building; Leaflet: tắt `chk_gba` nếu có) — tránh khối kem che pattern.
- **Opacity 100%** (`#lotOpacity=100`). Nền trắng: sprite hatch nhúng `#ffffff` + lớp `*-white` `#ffffee` (pure `#ffffff` fill-color không hiện trên sat WebGL). Tô đặc vẫn `LOT_FILL_FULL×slider`.
- Sprite MapLibre: `tt16PatternsGl.js` `addImage` **pixelRatio 2** (cùng `hatchTileCanvas`).
- Leaflet QH: chụp `#mapPlan` (không phải `#map` HT).
- Bảng đối chiếu loại đất: `docs/maplibre-tt16-patterns.md`.
- Script: `node artifacts/shot-maplibre-tt16-pattern.mjs http://127.0.0.1:8792`

## File

| File | Nội dung |
|------|----------|
| `pair-*-z17.png` | Ghép cạnh: **trái Leaflet · phải MapLibre** (cùng khung) |
| `pair-*-z17-crop.png` | Crop phóng to cùng vùng, ghép cạnh |
| `leaflet-*` / `maplibre-*` | Bản tách (đối chiếu) |
| `soak-report.json` | Soak 5 phút |
| `parity-report.json` | Kết quả 2 check |
| `shot-report.json` | Toạ độ từng loại đất |

Loại đất: hỗn hợp (sọc đứng), đất ở, cây xanh, công cộng có pattern.

Kỳ vọng: nền trắng giữa nét; hướng khớp TT16/Leaflet; hỗn hợp = sọc đứng.

## Bằng chứng nền trắng

- `proof-white-ono-gap.png` — crop trong lô O-NO: khoảng giữa nét **đặc** (kem/`#ffffff`), không lộ sat.
- `parity-report.json` — `gapWhite=359` `rgb=255,255,255` (mẫu ≥235 giữa nét, opacity 100%, tắt 3D).
- `shot-report.json` — cùng `lat/lng/z17`, `#map`/`#mapPlan` đều 1280×800.
