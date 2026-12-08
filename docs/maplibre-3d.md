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
  deferUntilIdle: true, // mặc định: chờ map idle rồi mới add source (ưu tiên tile quy hoạch)
  atmosphere: true,     // fog nhẹ khi show (chân trời khi pitch cao)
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
| Màu | **`fc`** (0–3) → `GBA_FLOOR_COLORS` / `VOLUME_FILL`; thiếu `fc` → bin từ `tang`; `parts` từ `tang`; `thieu` = `#94a3b8`. **Không** tô theo `c` |
| Ẩn | `mo=1` (mộ); có `ov` (nhà gốc bị parts đè) — parity `gbaLayer` + pipeline |
| Zoom | lớp + source `minzoom: 15` (tránh tranh hàng đợi tile ở z13–14) |
| Pitch / bearing | dùng map chính; fog nhẹ khi `show()`; `boot.js` hiện `maxPitch: 60` |
| Trần WebGL | không tăng số map; `show()` từ chối nếu canvas GL > `MAX_WEBGL_MAPS` (2) |
| Hover / click | thẻ `#maplibreBldgPopup` (id, tầng, cao, diện tích, …) |

Deck.gl **giữ** trên đường Leaflet (`phanTich3d.js`) đến bước 14. Đường MapLibre chỉ fill-extrusion (+ MapboxOverlay sau này nếu cần bóng / `.glb`).

## Đối chiếu màu (`c` / `fc` / Leaflet deck.gl)

Nguồn: `gbaLayer.js` (dòng đầu: *«Mã c trong tile là phân vị cũ»*), `gbaStats.js` (`GBA_FLOOR_COLORS`, `floorClassIndex`), `phanTich3d.js` (`VOLUME_FILL`, `floorBin`), `docs/maplibre-data-pipeline.md` (style gợi ý tô theo **`fc`**), mẫu tile trung tâm Huế z15.

| Thuộc tính / nguồn | Ý nghĩa | Leaflet 2D (`gbaLayer`) | Leaflet 3D (`phanTich3d` deck.gl) | MapLibre `buildings3d` |
|--------------------|---------|-------------------------|-----------------------------------|-------------------------|
| `c` | Phân vị / lớp GBA **cũ** trong `gba/buildings.pmtiles` | Không dùng tô tầng | Không dùng | **Không** dùng tô màu |
| `fc` | `floorClassIndex(tang)` 0–3 | Tô `GBA_FLOOR_COLORS[fc]` (tính runtime) | `floorBin(floors)` → `VOLUME_FILL` | Tô `FLOOR_COLORS[fc]` |
| `tang` | Số tầng công bố / `round(h/4)` | Đầu vào `floorClassIndex` | Đầu vào `floorBin` | Fallback bin khi thiếu `fc` |
| Nhóm 0 | 1–2 tầng | `#ffedd5` | `[255,237,213,235]` | `#ffedd5` |
| Nhóm 1 | 3–5 tầng | `#fdba74` | `[253,186,116,240]` | `#fdba74` |
| Nhóm 2 | 6–10 tầng | `#ea580c` | `[234,88,12,242]` | `#ea580c` |
| Nhóm 3 | 11–50 tầng | `#9a3412` | `[154,52,18,248]` | `#9a3412` |
| `thieu` | Dấu chân bổ sung | `MISSING_FILL` `#94a3b8` | — | `#94a3b8` |

Mẫu ô z15 trung tâm Huế (5135 nhà): `c` lệch `fc` ~96% (`c` thiên 2–3; `fc` hầu hết 0). Tô theo `c` → nhà thấp thành nâu đậm — **sai** parity Leaflet. PR kiểm chứng đổi sang `fc`.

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
# Soak 5 phút (heap phút 2→5 ≤ 20%): SOAK_MS=300000 node scripts/maplibre-3d/smoke.mjs
```

Ảnh: `docs/screenshots/maplibre-step8/` (2 góc nghiêng ≤ pitch 58 vì `maxPitch: 60` trong boot; đóng Giới thiệu; chờ CSS + `idle` + kiểm white-band nền).

Tile local (không commit): phục vụ `~/qh-maplibre-upload/layers/buildings3d.b6d15ee6bd39.pmtiles` qua server smoke → `/data/maplibre/…`.

### Đo đủ màu (smoke)

- Badge «màu sau load … ms» = `measurePaint` lúc **boot** (lớp quy hoạch), **trước** khi gắn 3D — không phải thời gian extrude nhà.
- Smoke ghi `paintMetrics.before` (cùng khung nhìn, 3D tắt) và `paintMetrics.after3d` (sau `show()`), cùng `bootAfterLoad`.

## File

```
public/js/maplibre/buildings3d/
  index.js        # initBuildings3D (defer idle, fog, minzoom 15)
  constants.js    # id lớp, màu, minzoom, trần GL
  manifest.js     # resolve key maplibre/buildings3d.<hash>.pmtiles
  style.js        # height/base/color(fc)/filter expressions
  popup.js        # hover/click thẻ thông tin
  webglGuard.js   # không tạo map mới; trần canvas
scripts/maplibre-3d/
  unit.mjs
  smoke.mjs
docs/maplibre-3d.md
docs/screenshots/maplibre-step8/
```
