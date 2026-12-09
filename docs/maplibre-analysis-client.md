# Analysis client (MapLibre STEP 7 — core, non-UI)

Client engine-agnostic phục vụ phân tích từ artifact STEP 4 (không GEE / Overpass / OSRM lúc chạy).  
UI STEP 7 (agent khác, `public/js/maplibre/`) gọi API này; Leaflet hiện tại không đổi.

Tài liệu kèm: `docs/maplibre-migration.md` §7 (manifest/CDN), §11 (precompute), §12 bước 7, §13; `docs/maplibre-precompute.md`; `docs/maplibre-geo-worker.md` (cùng kiểu Promise client + Worker).

## File

| File | Vai trò |
|------|---------|
| `public/js/workers/analysis.js` | Client main-thread: Promise API, fallback inline |
| `public/js/workers/analysis.worker.js` | Entry Web Worker (`type: 'module'`) |
| `public/js/workers/lib/analysis/*` | Loader, truy vấn, lineMetrics, decode graph bin |
| `scripts/analysis-client/fixtures/*` | Artifact mẫu offline (từ `--sample` STEP 4 + flood synthetic) |
| `scripts/analysis-client/fixtures/precompute/*` | Index + shard nhỏ (unit test loader) |
| `scripts/analysis-client/test-analysis-client.mjs` | Parity / smoke Node |
| `scripts/analysis-client/test-service-areas-shards.mjs` | Index + 1 shard + fallback monolith |
| `scripts/analysis-client/test-precompute-local-shard.mjs` | Đo byte trên artifact local (không GCS) |
| `docs/maplibre-migration.md` §12 bước 7, §13 | Kế hoạch tổng |

**Được import, không sửa:** `router.js` / `router.worker.js`, `geo.js`.

## Khóa artifact trong `data-manifest.json`

Manifest: `Cache-Control: no-cache, max-age=60` (client luôn kiểm tra).  
Artifact versioned `?v=<hash12>`: `public, max-age=31536000, immutable`.

### Gói slim (pack-browser — ưu tiên)

| Khóa (logic / tìm prefix) | Nội dung | Ghi chú |
|---------------------------|----------|---------|
| `ARTIFACT_KEYS.serviceAreasIndex` = `maplibre/precompute/service-areas-index.json` | Index `byId` → `file` shard | Manifest pack: `…/service-areas-index.<hash12>.json` |
| `maplibre/precompute/service-areas.<code>[.<n>].<hash>.json` | Một shard `items` + `byType` | Chỉ tải **một** shard / `facilityId` (cache bộ nhớ) |
| `maplibre/precompute/road-graph.<hash>.bin` | Đồ thị đi bộ/xe | `isochrone` / router; không `road-graph.json` trên CDN |

### Fallback gói cũ (production chưa upload precompute)

| Khóa | Nội dung | Size full Huế (STEP 4) | Sample fixture |
|------|----------|------------------------|----------------|
| `maplibre/analysis/service-areas.json` | Monolith polygon | ~87 MB | ~33 KB |
| `maplibre/analysis/coverage-grid.json` | Lưới vuông 200 m | ~5.6 MB | ~9 KB |
| `maplibre/analysis/flood-table.json` | Cao độ FABDEM + bits 0,1 m | ~1.8 MB | ~2 KB synthetic |
| `maplibre/analysis/ward-stats.json` | Skeleton thống kê phường | ~9 KB | ~1 KB |
| `maplibre/analysis/road-graph.bin` | Đồ thị (magic `QHGR`) | ~17 MB | ~11 KB |
| `maplibre/analysis/road-graph.json` | Fallback JSON — chỉ khi không có `.bin` | ~33 MB | ~19 KB |

Loader: bộ nhớ + Cache Storage, AbortSignal, ngân sách byte mặc định **48 MB** (LRU).  
`facilityId`: index → `byId[id].file` → **một** shard; thiếu khóa precompute → monolith.  
Thiếu khóa / HTTP lỗi → `{ ok: false, status: 'not-available', reason }` — **không** gọi GEE/Overpass.

## API client

```js
import { createAnalysisClient } from './workers/analysis.js';

const analysis = createAnalysisClient({
  // forceInline: true,          // Node / test
  // manifestUrl: 'data/data-manifest.json',
  // byteBudget: 48 * 1024 * 1024,
  // artifactUrls: { ... },      // ghi đè URL (test / CDN)
});

await analysis.ensureManifest();

// Vùng phục vụ đã tính (facility TRUE)
await analysis.serviceArea({ facilityId: '…' });
// → { ok, source:'artifact', polygon, geometry, areaKm2, circleKm2, snapM, radiusM, facility, … }

// Điểm / bán kính tuỳ ý: Dijkstra walk + edge buffer (cùng thuật toán STEP 4)
await analysis.serviceArea({ lat, lng, radiusM: 1000, withLineMetrics: true });
await analysis.isochrone({ lat, lng, radiusM }); // alias

// Độ phủ lưới 200 m trong polygon
await analysis.coverage({ polygon, codes: ['3-MN'], includeCells: true });

// Ngập — thay getFloodBins&dem=fabdem
await analysis.floodBins({ facilityId: '…', levelM: 5 });
await analysis.floodBins({ polygon, levelM: 3.5 });
await analysis.floodBins({ lat, lng, levelM: 4 });

// Ward stats skeleton
await analysis.wardStats({ ward: 'Thuận Hóa' });

// Định tuyến + LineString line-gradient
await analysis.route({ from: { lat, lng }, to: { lat, lng } });
analysis.sync.lineGradientFeature([[lat, lng], …], { latLngOrder: true });
// properties: { distance, distances[], lineProgress[] } — source MapLibre cần lineMetrics: true

analysis.dispose();
```

Worker message: `{ id, type, … }` → `{ id, ok: true, … }` / `{ id, ok: false, status, reason }`.  
`type`: `ping` · `meta` · `ensureManifest` · `serviceArea` · `isochrone` · `coverage` · `floodBins` · `wardStats` · `route` · `lineMetrics` · `configure`.

## Shape khớp UI Leaflet hôm nay

| Truy vấn | Nguồn Leaflet / GEE | Output client |
|----------|---------------------|---------------|
| Vùng phục vụ | `computeServiceArea` → `polygon`, `areaKm2`, `circleKm2`, `reachKm`, `snapM` | Cùng số + `polygon` Feature; artifact không có `reachRoads` đầy đủ |
| Đẳng thời bán kính | `highlightSingleIsochrone` (mạng hoặc vòng tròn) | `isochrone` = serviceArea walk + edge buffer |
| Độ phủ | `getNetworkCoverage` / heatmap GEE | `byType`, `coveredCells`, optional `cells` FC lưới 200 m |
| Ngập | `getFloodBins&dem=fabdem` → `wards[].bins` | `bins` [[level, count]], `points[]` elev/depth; pop ward pixel chưa có trong flood-table |
| Ward | `getWardCoverage` + bảng | `wards[]` từ ward-stats (pop/coverage có thể null) |

## Khác biệt có chủ đích

1. **Vùng phục vụ:** buffer cạnh + biên lưới (`grid_buffer_edge_trace`, pad ~40 m) — **không** OSRM driving 16-ray / làm mịn `ISOCHRONE_CONFIG`.  
2. **Coverage:** lưới vuông chim bay theo QCVN — **không** heatmap vòng tròn GEE.  
3. **Flood:** bảng điểm FABDEM; không mô phỏng lại tile DEM runtime; dân số theo ward chờ điền `ward-stats` / kỳ GEE cố định.  
4. **Fallback:** chỉ `not-available` — UI STEP 7 quyết định ẩn tính năng hoặc giữ đường Leaflet cũ; client này không gọi runtime nặng.

## STEP 7 UI sẽ gọi thế nào (sau)

1. Một lần `createAnalysisClient()` khi mở trục hạ tầng / môi trường.  
2. `ensureManifest()` khi khởi động panel phân tích.  
3. Click công trình → `serviceArea({ facilityId })` → `fill` + optional `lineMetrics` flow.  
4. Vẽ polygon / chọn phường → `coverage({ polygon })` tô lưới / KPI.  
5. Thanh mực nước → `floodBins({ levelM, … })` cập nhật danh sách điểm ngập.  
6. `?engine=maplibre` dùng cùng client; Leaflet giữ nguyên đến khi UI nối dây.  
7. Source GeoJSON route: `{ type: 'geojson', lineMetrics: true, data: feature }` rồi `line-gradient` với `['line-progress']`.

## Kiểm thử

```bash
node scripts/analysis-client/test-analysis-client.mjs
node scripts/analysis-client/test-service-areas-shards.mjs
# Artifact local pack-browser (không GCS):
node scripts/analysis-client/test-precompute-local-shard.mjs --dir=%USERPROFILE%/qh-maplibre-upload/precompute
```

- Offline: mock `fetch` + `scripts/analysis-client/fixtures/` (+ `fixtures/precompute/` vài KB).  
- Local shard: server tĩnh `127.0.0.1` trỏ thư mục upload; báo `indexBytes` + `shardBytes`.  
- Không ghi vào `npm test` tổng (giống `scripts/precompute/test-router.mjs` / `scripts/geo-worker/…`).  
- Ngưỡng: area artifact ≤ 1e-6 km²; lineMetrics ≤ 1 mm; flood `firstFloodM` khớp.

## Tác động chi phí

- Cloud Run / Workers CPU: không (client trình duyệt + artifact tĩnh).  
- GCS: chỉ Class B khi user tải artifact versioned lần đầu (CDN cache immutable); manifest no-cache nhẹ.  
- So với hiện trạng: **giảm** gọi GEE `getFloodBins` / `getNetworkCoverage` / Overpass roads / OSRM 16-ray trên đường MapLibre.  
- Ngân sách RAM client: trần 48 MB artifact đồng thời (LRU).
