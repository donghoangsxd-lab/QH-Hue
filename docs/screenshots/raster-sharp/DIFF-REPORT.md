# Raster MapLibre mờ — nguyên nhân & sửa

## Hiện tượng

Tab **B. Hệ thống quy hoạch** → **2. QHC đô thị TT-Huế** → **b. Các bản đồ quy hoạch** → bật **Bản đồ 06 ĐH không gian (raster)** quanh Phú Xuân / Kinh thành (~z15–16 MapLibre): raster bị vỡ pixel, đường hatch khó đọc.

## Nguyên nhân

Không phải `tileSize` 512, không phải `raster-resampling` WebGL (lớp này là DOM `<img>`), không phải CSS scale canvas.

Quy ước khung: **MapLibre zoom ≈ Leaflet zoom − 1** (cùng mét/px). Tile XYZ gisHue / Google sat là **256px**.

- Vệ tinh DOM đã dùng `googleSatTileZoom` = `floor(ML)+1` → khớp Leaflet.
- Raster gisHue trong `qhcRasterOverlay.js` lại dùng `floor(ML)` (**không +1**) → xin ô thấp hơn Leaflet đúng một cấp → phóng to 2× → mờ/blocky.

Bằng chứng `shot-before.json` (Phú Xuân, Bản đồ 06):

| Khung | ML zoom | Tile ML (trước) | Leaflet zoom | Tile LF |
|------|---------|-----------------|--------------|---------|
| z13  | 13      | **13**          | 14           | 14      |
| z15  | 15      | **15**          | 16           | 16      |
| z16  | 16      | **16**          | 17           | 17      |
| z17  | 17      | 17 (đã max)     | 18           | 17 (`zMax`) |

`maxNativeZoom` / `zMax` catalog (17 với Bản đồ 06; 17–18 với lớp 1/10.000) vẫn đúng; vấn đề là **cấp tile xin**, không phải thiếu native.

## Sửa

`clampTileZ` gọi cùng `googleSatTileZoom` (tile z = `floor(ML)+1`, clamp `zMin`/`zMax` catalog). Cả 27 lớp catalog dùng chung đường DOM → cùng sửa.

Băng thông: tại cùng khung nhìn với Leaflet, MapLibre xin **cùng cấp tile** (không nhiều hơn Leaflet). Không proxy, không cache GCS, không route mới.

## Sau sửa (`shot-after.json`)

| Khung | Tile ML (sau) | Tile LF |
|------|---------------|---------|
| z13  | 14            | 14      |
| z15  | 16            | 16      |
| z16  | 17            | 17      |
| z17  | 17            | 17      |
| 09 @z15 | 16         | 16      |

## Ảnh

- `before-maplibre|leaflet-06-z{13,15,16,17}.png` + `-crop.png` (crop 320×320 giữa khung, 100%)
- `before-maplibre|leaflet-09-z15.png` + crop (lớp raster khác)
- Cùng bộ `after-*`
- `shot-before.json` / `shot-after.json` (md5 từng file; không trùng trong từng phase)

`SHELL_V=20261211o`.
