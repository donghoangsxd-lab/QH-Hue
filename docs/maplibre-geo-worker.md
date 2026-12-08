# Geo Worker (MapLibre STEP 9 — core, non-UI)

Worker hình học engine-agnostic: VN-2000 ↔ WGS84, đo geodesic, bắt dính, biến đổi CAD/DXF thuần. Không mạng, không GCS, không đụng Leaflet / `public/js/maplibre/`.

## File

| File | Vai trò |
|------|---------|
| `public/js/workers/geo.worker.js` | Entry Web Worker (`type: 'module'`) |
| `public/js/workers/geo.js` | Client main-thread: Promise API, Transferable, fallback inline |
| `public/js/workers/lib/vn2000.js` | CRS Huế + Helmert 7 tham số |
| `public/js/workers/lib/measure.js` | length / area / perimeter / circle / snap |
| `public/js/workers/lib/cad.js` | densifySpline, layer DXF, export/import tọa độ |
| `public/js/workers/lib/handlers.js` | `handleGeoMessage` dùng chung Worker + inline |
| `scripts/geo-worker/test-geo-worker.mjs` | Parity ≤ 1 mm / 0.01 m² |
| `docs/maplibre-migration.md` §12 bước 9, §13 | Kế hoạch tổng |

## API client

```js
import { createGeoClient } from './workers/geo.js';

const geo = createGeoClient();           // Worker nếu có; không thì inline
// const geo = createGeoClient({ forceInline: true });

await geo.vn2000ToWgs84(E, N, 'HUE_3');  // → { lat, lng, pair }
await geo.wgs84ToVn2000(lat, lng, 'HUE_107_45');
await geo.length([[lng, lat], ...]);     // → { meters }
await geo.area(ring);                    // → { m2, ha }
await geo.perimeter(ring);               // → { meters }
await geo.circle([lng, lat], radiusM);   // → { ring, m2, ha }
await geo.snap(cursor, vertices, { toleranceM: 2 });
await geo.cadExport(sketchItems, 'HUE_3');
await geo.cadImportTransform(entities, { crs: 'HUE_3' });
geo.dispose();
```

Tin nhắn Worker: `{ id, type, ... }` → `{ id, ok: true, ... }` / `{ id, ok: false, error }`.

`type` hỗ trợ: xem `GEO_TYPES` trong `lib/handlers.js` (`vn2000ToWgs84`, `length`, `area`, `cadExport`, …).

Transferable: `Float64Array` xen kẽ `[E,N,…]` hoặc `[lng,lat,…]` qua `vn2000PointsToWgs84` / `length` (polyline dài).

## Hàm cũ được thay (port)

| Worker / lib | Nguồn Leaflet hiện tại |
|--------------|------------------------|
| `vn2000ToWgs84`, `wgs84ToVn2000`, `CRS_PRESETS` | `cadImport.js` (cùng `VN2000_TOWGS84`, `lon0` 107 / 107.75, **không 108°**) |
| `geodesicLength` | `mapEngine.js` `measureText` → `turf.length` |
| `geodesicArea` / `perimeter` | `mapEngine.js` `turf.area`; chu vi = `turf.length` ring đóng |
| `pathLengthLeaflet` | `sketchLayer.js` `pathLen` (`LatLng.distanceTo`, R=6378137) |
| `bufferCircle` | `turf.circle` (CDN 6.5 / sketchExport `circleRing`) |
| `circleAreaM2` | `sketchLayer.js` shapeMeasure circle (`πr²`) |
| `snapNearest` | Tương đương bắt dính đỉnh/cạnh theo **mét** (UI Leaflet đang snap theo pixel — STEP 9 UI sẽ đổi sang API này) |
| `densifySpline` | `sketchExport.js` `densifySpline` |
| `sketchItemsToVn2000` + `DXF_SKETCH_LAYERS` | `sketchExport.js` `dxfEntities` / `exportDxf` (phần tọa độ + tên layer) |
| `vn2000EntitiesToSketch`, `dxfXyToLatLng` | `sketchExport.js` `xyToWgs` / phần hình của `sketchShapesFromDxf` |

Không port phần DOM (`download`), parse DXF text đầy đủ, hay gắn layer Leaflet — UI bước 9 sau mới nối.

## VN-2000 (Huế)

- Mặc định `HUE_3`: kinh tuyến trục **107°00'**, `k0 = 0.9999`.
- Tuỳ chọn `HUE_107_45`: **107°45'** (bản vẽ địa chính cũ).
- `resolveCrs` / `assertHueMeridian` **throw** nếu `lon0 === 108`.
- 7 tham số QĐ 05/2007/QĐ-BTNMT (Position Vector), giống `cadImport.js`.

## STEP 9 UI sẽ gọi thế nào (sau, agent khác)

1. `createGeoClient()` một lần khi bật công cụ đo / phác thảo / CAD.
2. Đo: mỗi lần đổi đỉnh → `geo.length` / `geo.area` / `geo.perimeter` (không tính trên main nếu polyline lớn).
3. Phác thảo circle / buffer bán kính hạ tầng → `geo.circle(center, rM)`.
4. Snap vertex khi kéo → `geo.snap(cursor, verts, { toleranceM })` (đổi từ ngưỡng pixel).
5. Xuất DXF: `geo.cadExport(items, crsId)` rồi ghép header DXF trên main (hoặc bước 10); nhập: parse tag DXF trên main → `geo.cadImportTransform(entities, { crs })`.
6. Hiển thị tọa độ VN-2000 trên thẻ → `geo.wgs84ToVn2000`.
7. `?engine=maplibre` dùng cùng client; Leaflet cũ giữ nguyên đến khi UI STEP 9 nối dây.

## Kiểm thử

```bash
node scripts/geo-worker/test-geo-worker.mjs
```

- Import trực tiếp `cadImport.js` + `sketchExport.densifySpline` + `@turf/turf`.
- Round-trip VN-2000 cả hai kinh tuyến ≤ **1 mm**.
- length / perimeter ≤ **1 mm** vs turf; area ≤ **0.01 m²**.
- Không ghi vào `npm test` tổng (giống `scripts/precompute/test-router.mjs`) — chạy tay / CI MapLibre sau.

## Tác động chi phí

Không đáng kể: chỉ CPU trình duyệt (Worker), không Cloud Run / GCS / API ngoài.
