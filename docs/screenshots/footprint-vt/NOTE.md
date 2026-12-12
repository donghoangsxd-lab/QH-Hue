## Footprint VT — đo nhanh (local :8787, `shot-footprint-vt.mjs`)

| | Trước (setData/querySourceFeatures, PR 2969ba2d) | Sau (native PMTiles VT) |
|--|--|--|
| `queryRenderedFeatures` z15 / z16 (cùng tâm Kinh thành) | 6686 / 3464 | 6408 / 4258 |
| First paint (bật #chk_gba → có fill) z15 / z16 | (không đo lại) | ~1075 ms / ~1121 ms |
| `__gbaSetDataCount` sau soak | N/A (GeoJSON sync) | **0** |

Soak 3 phút: heap 303 MB → 125 MB, 380 bước pan/zoom, **0** lỗi JS.

Ảnh: `maplibre-hue-z15.png`, `maplibre-hue-z16.png`, `parity-z15..z17.png` (Leaflet | MapLibre Ngã sáu), `biglot-tileedge-z14..z17.png` (Vinpearl/Indochine 107.59419°E 16.46312°N; `#dataLoadNotice` ẩn).

MapLibre: `base-gba-parts-*` từ `bldg-overrides` (parity `addParts`); lọc VT `within` khối part.