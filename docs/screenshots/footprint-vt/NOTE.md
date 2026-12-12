## Footprint VT — đo nhanh (local :8787, `shot-footprint-vt.mjs`)

| | Trước (setData/querySourceFeatures, PR 2969ba2d) | Sau (native PMTiles VT) |
|--|--|--|
| `queryRenderedFeatures` z15 / z16 (cùng tâm Kinh thành) | 6686 / 3464 | 6408 / 4258 |
| First paint (bật #chk_gba → có fill) z15 / z16 | (không đo lại) | ~1075 ms / ~1121 ms |
| `__gbaSetDataCount` sau soak | N/A (GeoJSON sync) | **0** |

Soak 3 phút: heap 303 MB → 125 MB, 380 bước pan/zoom, **0** lỗi JS.

Ảnh: `maplibre-hue-z15.png`, `maplibre-hue-z16.png`, `biglot-tileedge-z14..z17.png` (crop 560px, tâm khối sân vận động / nhà lớn kề sân Vỹ Dạ — 107.60282°E 16.46558°N; map idle + `#dataLoadNotice` ẩn, fill liền mép tile).