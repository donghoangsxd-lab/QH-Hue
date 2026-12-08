# Báo cáo prototype MapLibre STEP 1

Ngày đo: 2026-12-08 (retake symbology). Nhánh `cursor/maplibre-step1-prototype-b6e8`. Đo local (Playwright + static `public/`). Preview Workers:

`https://cursor-maplibre-step1-prototype-b6e8-qh-hue.donghoangsxd.workers.dev/?engine=maplibre`

## Khu mẫu (8 đồ án chồng)

Tâm cặp so sánh: `107.5865, 16.4625` (z14 / z17). Crop hoa văn 2×: `107.5848, 16.4688` @ z18.2.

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

## Symbology (sửa lần review)

Không đoán từ khóa. Gọi đúng `landPatternKey` / `landPatternKeyForScheme` / `landParcelStyle` / `tt16SymbolStyle` / `hatchTileCanvas` như Leaflet `qhpkTileLayer.styleOf`.

- **z&lt;16:** `fill-color` data-driven qua **feature-state** (`sourceLayer: 'lots'` + `promoteId: 'i'`).
- **z≥16:** nền trắng (FS) + **fill-pattern** từ GeoJSON tạm `plan-tt16-patterns` với thuộc tính `sk` đã resolve — MapLibre **không** cho `feature-state` trên `fill-pattern`.
- Sprite: 102 khóa TT16 qua `hatchTileCanvas` → `map.addImage`.

### Fallback % (viewport mẫu)

| Khung | total | fallback | % | unmapped |
|-------|------:|---------:|--:|----------|
| z14 cùng tâm | 2767 | 13 | **0,5%** | «Đất đơn vị ở»×11, «Đất công trình khác»×1, «Đất khác»×1 |
| z17 cùng tâm | 51 | 0 | **0%** | — |
| crop z18.2 | 16 | 0 | **0%** | — |

Ba mã còn lại cũng không khớp `landPatternKey` trên Leaflet (không có hex `c`) — không đoán thêm.

## Số đo paint

| Chỉ số | Giá trị |
|--------|---------|
| Đủ màu sau jump z14 | ~620–670 ms |
| Đủ màu sau jump z17 | ~1080–1140 ms |
| Soak 5 phút (lần trước) | heap 48 MB, +0% phút 2→5 |
| A3 (lần trước) | pixelRatio 3.125; MAX_TEXTURE_SIZE 16384; `map.remove()` |
| Pattern sprite | 102 khóa; missing 0 |

## Ảnh

`docs/screenshots/maplibre-step1/` (cùng tâm/zoom hai engine):

- `maplibre-z14-solid.png` / `leaflet-z14-solid.png`
- `maplibre-z17-pattern.png` / `leaflet-z17-pattern.png`
- `maplibre-z18-pattern-crop.png` / `leaflet-z18-pattern-crop.png`
- `maplibre-popup.png`, `maplibre-a3.png`, `metrics.json`

## Gaps còn lại

1. Tile chưa có `thu_tu_uu_tien` / `bi_thay_the` — sort tạm theo cấp + `k`
2. Chưa port supersede / `hiddenAt` overlap Leaflet
3. Prototype không nối panel A–F
4. Glyph Roboto self-host; GCS sau (owner duyệt Class A)
5. GeoJSON pattern overlay từ `querySourceFeatures` (geometry cắt theo tile) — đủ STEP 1; STEP 2 có thể gắn `sk` vào MVT

## Tác động chi phí

Không đáng kể: không endpoint Cloud Run mới; không Class A GCS; Class B = đọc PMTiles tĩnh như Leaflet; CDN jsDelivr khi mở `?engine=maplibre`.
