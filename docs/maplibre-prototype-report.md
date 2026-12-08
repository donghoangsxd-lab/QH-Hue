# Báo cáo prototype MapLibre STEP 1

Nhánh `cursor/maplibre-step1-prototype-b6e8`. Preview:

`https://cursor-maplibre-step1-prototype-b6e8-qh-hue.donghoangsxd.workers.dev/?engine=maplibre`

Backlog mắt thường (không chặn khung): [`docs/maplibre-backlog.md`](./maplibre-backlog.md).

## Khung mẫu

8 đồ án QHPK/QHCT quanh Kinh Thành. Camera chung qua `ll=lat,lng,z`:

| Cặp | `ll` |
|-----|------|
| z14 | `16.4625,107.5865,14` |
| z17 | `16.4625,107.5865,17` |
| z18 crop | `16.4688,107.5848,18` |

## Symbology (framework)

- Resolve = Leaflet `styleOf`: `landPatternKey*` / `landParcelStyle` / `hatchTileCanvas`.
- **z&lt;16:** `fill-color` + feature-state (`sourceLayer: 'lots'`).
- **z≥16:** nền trắng + **lớp vector** `fill-pattern` **hằng** theo khóa, opacity theo `feature-state.sk` — **không** GeoJSON từ `querySourceFeatures` (tránh cắt mép tile).
- GT: `isTransportLand` → không pattern, không viền.
- Opacity nền: `LOT_FILL_FULL ×` slider mặc định (0,4). Viền: `ink` theo loại đất.

## Ảnh

`docs/screenshots/maplibre-step1/` — cặp MapLibre/Leaflet cùng `ll`; `metrics.json` có `diffs` + `fallback` + `keyAxis`.

## Gaps khung

Xem `PROTO_GAPS` / backlog B5–B7 (schema STEP 2, supersede, panel A–F, glyph GCS).

## Tác động chi phí

Không đáng kể: không Cloud Run mới; không Class A; Class B = PMTiles tĩnh; CDN khi `?engine=maplibre`.
