# Trục A MapLibre — sửa 4 bug (SHELL_V 20261211s)

Ngày: 2026-12-11 · nhánh `cursor/axis-a-maplibre-bugs-e795`

## Bug và gốc lỗi (diff Leaflet)

| # | Hiện tượng | Gốc MapLibre | Sửa |
|---|------------|--------------|-----|
| 1 | Click đô thị không mở thẻ + thống kê phủ QHC/QHPK/QHCT | `app.js` return sớm sau boot ML → không gọi `initViewFlow` / `initUrbanFocus`; `urbanFocus.js` chỉ vẽ Leaflet | `bootAxesUi` gọi `initViewFlow`; `urbanFocusGl.js` tô mask + phủ trên GL |
| 2 | Ranh loại I (Huế) sai / mép tile | `setUrbanOutlineData` dùng `urbanOutlineLines` (MultiLineString) — geojson-vt vẫn cắt mép | `ranhOutlineFeatures(..., 'full')` / `ringLineFeaturesFromGeom` — cùng nguồn `urban614`/`urbanVision` như Leaflet |
| 3 | Part loại III quá đậm | `syncUrbanFillOpacity` gán `op + 0.35` cho `axis-urban-areas-fill` | Cùng `zoomFill×mul` như tô phường III (SealCanvas Leaflet) |
| 4 | ĐVHC và Hệ thống đô thị chồng lớp | `applyBaseBoundVisibility`: `fillOn = urban \|\| dvhc` bật luôn outline/badge/part | `adminFillOn` vs `urbanDecorOn` (`chk_urban` mới có outline/badge/part) |

## Ảnh `docs/screenshots/axis-a-bugs/` (1440×900, LF \| ML)

- `click-coverage-{maplibre,leaflet}.png` — thẻ info + bar phủ QHC/QHPK/QHCT
- `typeI-core-{ht,qh}-{maplibre,leaflet}.png` — ranh trắng loại I
- `typeIII-fill-{maplibre,leaflet}.png` — cam III cạnh phường III
- `tab-{dvhc,dothi}-{maplibre,leaflet}.png` — mỗi tab một bộ lớp
- `typeI-biglot-z{9,12,16}-maplibre.png` — outline liên tục z9–16

Probe tab ML: ĐVHC → urban layers `none`; đô thị → `visible`. Panel dưới `#bottomPanel` / `#infraChart` còn.

## Tác động chi phí

Không đáng kể — chỉ client (GeoJSON local + GL layers); không GCS Class A/B mới, không Cloud Run, không API mới.
