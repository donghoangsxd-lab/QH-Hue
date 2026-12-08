# MapLibre STEP 8 — Nhà 3D (`fill-extrusion`)

Module độc lập: `public/js/maplibre/buildings3d/`. **Không** sửa `boot.js` / `style.js` / `planning.js` / `SHELL_V` / `index.html` / `whats-new` / `AGENTS.md` / `modules.mdc` trong PR này (song song bước 5).

Tham chiếu: `docs/maplibre-migration.md` §1, §5, §10, §12 bước 8, §13; checklist `fill-extrusion-3d`. Dữ liệu tile: PR «MapLibre: PMTiles nhà 3D…» (`buildings3d.<hash>.pmtiles`).

## API

```js
import { initBuildings3D } from './buildings3d/index.js';

const b3d = initBuildings3D(map, {
  manifest,          // data-manifest (files{} / layers.buildings3d)
  beforeId,          // chèn dưới slot công cụ / nhãn nếu có
  // url: '…'        // chỉ test local — bỏ qua manifest
  opacity: 0.92,
  exposeGlobal: true // window.__maplibreBuildings3d
});

b3d.show();
b3d.hide();
b3d.setOpacity(0.7);
b3d.destroy();
```

Thiếu key `maplibre/buildings3d.<hash12>.pmtiles` trong manifest → API `enabled: false`, mọi method no-op, **không** ghi lỗi console.

## Hành vi

| Hạng mục | Cách làm |
|----------|----------|
| Engine | `fill-extrusion` trên **map chính** — không tạo MapLibre.Map / WebGL mới; không import deck.gl |
| Nguồn | vector PMTiles `pmtiles://…`, source-layer `bldg` / `parts` / `thieu`, `promoteId: id` |
| Height | `h`; thiếu → `tang × 3.3`; thiếu cả hai → 4 m |
| Base | `h0` trên `parts` (khối đế/tháp) |
| Màu | thuộc tính `c` (0–3) → `GBA_FLOOR_COLORS` / `VOLUME_FILL` (`#ffedd5`…`#9a3412`); `parts` suy từ `tang`; `thieu` = `#94a3b8` |
| Ẩn | `mo=1` (mộ); có `ov` (nhà gốc bị parts đè) — parity `gbaLayer` + pipeline |
| Zoom | lớp `minzoom: 15` (tile z13–16) |
| Pitch / bearing | dùng map chính (`easeTo` / kéo chuột) — không map phụ |
| Trần WebGL | không tăng số map; `show()` từ chối nếu canvas GL > `MAX_WEBGL_MAPS` (2) |
| Hover / click | thẻ `#maplibreBldgPopup` (id, tầng, cao, diện tích, …) |

Deck.gl **giữ** trên đường Leaflet (`phanTich3d.js`) đến bước 14. Đường MapLibre chỉ fill-extrusion (+ MapboxOverlay sau này nếu cần bóng / `.glb`).

## Wire vào boot (sau khi bước 5 merge)

Thêm khoảng 3–5 dòng trong `public/js/maplibre/boot.js` (sau `map` `load` + lớp quy hoạch):

```js
import { initBuildings3D } from './buildings3d/index.js';
// …
const b3d = initBuildings3D(map, {
  manifest: window.__dataManifest || null, // hoặc fetch data-manifest.json
  beforeId: 'slot-tools' // nếu style có slot; không thì bỏ
});
b3d.show();
// protoState.buildings3d = b3d;  // destroy khi teardown
```

Smoke hiện gắn bằng **import động** trên `?engine=maplibre` (không đụng boot).

## Kiểm thử

```bash
node scripts/maplibre-3d/unit.mjs
node scripts/maplibre-3d/smoke.mjs
# Soak 5 phút (heap): SOAK_MS=300000 node scripts/maplibre-3d/smoke.mjs
```

Ảnh: `docs/screenshots/maplibre-step8/` (2 góc nghiêng trung tâm Huế; đóng Giới thiệu trước khi chụp).

Tile local (không commit): phục vụ `~/qh-maplibre-upload/layers/buildings3d.b6d15ee6bd39.pmtiles` qua server smoke → `/data/maplibre/…`.

## File

```
public/js/maplibre/buildings3d/
  index.js        # initBuildings3D
  constants.js    # id lớp, màu, minzoom, trần GL
  manifest.js     # resolve key maplibre/buildings3d.<hash>.pmtiles
  style.js        # height/base/color/filter expressions
  popup.js        # hover/click thẻ thông tin
  webglGuard.js   # không tạo map mới; trần canvas
scripts/maplibre-3d/
  unit.mjs
  smoke.mjs
docs/maplibre-3d.md
docs/screenshots/maplibre-step8/
```
