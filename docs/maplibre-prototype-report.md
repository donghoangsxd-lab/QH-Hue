# Báo cáo prototype MapLibre STEP 1

Ngày đo: 2026-12-08. Nhánh `cursor/maplibre-step1-prototype-b6e8`. Đo local (Playwright headless + static server `public/`, stub `/api`). Preview Workers:

`https://cursor-maplibre-step1-prototype-b6e8-qh-hue.donghoangsxd.workers.dev/?engine=maplibre`

## Khu mẫu (8 đồ án chồng)

Tâm ≈ `107.5865, 16.4625` (Kinh Thành – TT – Vỹ Dạ – Nam Giao):

| slug | cấp |
|------|-----|
| qhpk-kinh-thanh-hue-ed57054e | QHPK |
| qhpk-kim-long-b479902d | QHPK |
| qhpk-tt-phia-nam-0f29aa49 | QHPK |
| qhpk-tt-phia-tay-8e910b7b | QHPK |
| qhpk-tt-phia-dong-26123071 | QHPK |
| qhpk-vy-da-1b5f0ef9 | QHPK |
| qhpk-phu-hau-phu-hiep-phu-cat-a90b5eea | QHPK |
| qhct-dan-nam-giao-va-vung-phu-can-a07164ce | QHCT |

PMTiles sẵn có (`qhpk-pilot` / `qhct-tiles`), không ghi GCS.

## Số đo

| Chỉ số | Giá trị |
|--------|---------|
| Đủ màu sau load (idle) | **708–1159 ms** (lạnh ~1,1 s; ấm ~0,7–0,85 s) |
| Đủ màu sau zoom 14→17 | **731–807 ms** |
| Soak 5 phút, heap mỗi ~30 s | **48 MB ổn định** |
| Heap phút 2 → 5 | **+0%** (48 → 48 MB) |
| A3 `pixelRatio` | **3.125** (= 300/96) |
| A3 `MAX_TEXTURE_SIZE` | **16384** |
| A3 canvas | 4096×2898 CSS 1587×1123; PNG ~15,9 MB; `map.remove()` sau xuất |
| Pattern sprite đăng ký | **102** khóa TT16; missing canvas: 0 |

Mục tiêu &lt; 1 s: đạt sau zoom; sau load lần đầu có thể ~1,1 s (CDN MapLibre + PMTiles lạnh).

## Ảnh

Thư mục `docs/screenshots/maplibre-step1/` (Giới thiệu đóng):

- `maplibre-z14-solid.png` — màu đặc
- `maplibre-z17-pattern.png` — cận z17 (pattern khi khóa/`→ CODE` khớp)
- `leaflet-z14-solid.png` / `leaflet-z17-pattern.png` — cùng chỗ Leaflet
- `maplibre-popup.png` — click lô + thẻ
- `maplibre-a3.png` — khung in A3
- `metrics.json` — số thô

## Kỹ thuật

- MapLibre GL **5.24.0** + pmtiles **4.5.0** (jsDelivr), lazy chỉ khi `?engine=maplibre`
- Glyph Roboto PBF `public/fonts/Roboto Regular/{0-255,256-511,7680-7935}.pbf` — self-host tạm; **GCS sau (owner duyệt Class A)**
- Lớp neo: basemap → planning → admin → labels → tools
- WebGL fail → notice + Leaflet
- z&lt;16: fill đặc; z≥16: nền trắng + `fill-pattern` từ `hatchTileCanvas` (cùng TT16); thiếu ảnh → màu
- `fill-sort-key` / `line-sort-key` (layout): `scaleBase` cấp QH + rank `k` (gap schema STEP 2)
- Click: `queryRenderedFeatures` → ưu tiên cao nhất → popup (`lotPopup` helpers) + feature-state

## Gaps

1. Tile chưa có `thu_tu_uu_tien` / `bi_thay_the` / promoteId toàn cục — sort tạm theo cấp + `k`
2. Chưa port supersede / `hiddenAt` overlap Leaflet
3. Nhiều `l` trên tile là tên tự do / `→ VH` — khớp một phần bằng hậu tố + từ khóa; chưa ngang `landPatternKey` đầy đủ → vài lô vẫn xám / pattern chưa đủ
4. Prototype không nối panel A–F / lớp Leaflet khác
5. Glyph chưa lên GCS
6. Canvas A3 bị trần ~4096 px cạnh (GPU/`maxCanvasSize`); vẫn một frame + `remove()`

## Tác động chi phí

Không đáng kể: không endpoint Cloud Run mới; không Class A GCS; Class B = đọc PMTiles tĩnh như Leaflet; CDN jsDelivr + ảnh Google khi mở `?engine=maplibre`.
