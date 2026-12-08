# MapLibre STEP 4 — Precompute (phân tích nặng)

Tài liệu kèm `docs/maplibre-migration.md` mục **11** và bước **4**.  
PR này **không** nối UI, **không** sửa `index.html` / `whats-new` / `AGENTS.md` / `modules.mdc` / app hiện có.

## Phạm vi file

| Thư mục / file | Vai trò |
|----------------|---------|
| `public/js/workers/router.js` | Dijkstra dùng chung (Node + browser), không API Node-only |
| `public/js/workers/router.worker.js` | Web Worker cho điểm giả định (chưa gắn UI) |
| `scripts/precompute/*` | Fetch OSM, dựng đồ thị, vùng QCVN, lưới phủ, flood, ward_stats |
| `docs/maplibre-precompute.md` | File này |

Output ghi vào `scripts/precompute/out/` (gitignore). Cache OSM: `scripts/precompute/cache/` (gitignore).

## Chạy lệnh

```bash
# Mẫu trung tâm (fixture OSM Lê Lợi + custom kiệt + tim đường QH mẫu) — rẻ, offline sau lần copy fixture
node scripts/precompute/run-all.mjs --sample

# Từng bước
node scripts/precompute/fetch-osm.mjs --sample
node scripts/precompute/build-road-graph.mjs --sample
node scripts/precompute/test-router.mjs
node scripts/precompute/build-service-areas.mjs --sample
node scripts/precompute/build-coverage-grid.mjs --sample
node scripts/precompute/build-flood-table.mjs --sample   # cần devDependency pngjs (Terrarium PNG)
node scripts/precompute/build-ward-stats.mjs --sample

# Toàn bbox Huế (HUE_BOUNDS): 1 request Overpass — có thể timeout; xem mục Geofabrik
node scripts/precompute/fetch-osm.mjs          # hoặc --force
node scripts/precompute/run-all.mjs --full
```

Cài `pngjs` nếu chưa có (đã khai báo trong `package.json` devDependencies):

```bash
npm ci
# hoặc tối giản: npm install pngjs@7.0.0 --no-save
```

## Outputs (mẫu) — chạy local 2026-12-08

| File | Bytes (mẫu) | Nội dung |
|------|-------------|----------|
| `road-graph-sample.json` | ~19 KB | 197 nút / 436 cạnh (OSM fixture + 4 seg kiệt + 5 seg tim QH) |
| `road-graph-sample.bin` | ~11 KB | Cùng đồ thị, layout QHGR |
| `service-areas-sample.json` | ~6 KB | 5 cơ sở TRUE, polygon/reach + bảng QCVN từ `constants.js` |
| `service-areas-sample-edges.json` | ~2 KB | Edge-set theo loại |
| `coverage-grid-sample.json` | ~9 KB | Lưới 200 m, 102 ô phủ |
| `flood-table-sample.json` | ~2 KB | 8 điểm, Terrarium z12, bước 0,1 m |
| `ward-stats-sample.json` | ~1 KB | Skeleton 4 phường mẫu |
| `run-summary-sample.json` | — | Runtime từng bước |

**Runtime mẫu (máy local):** fetch ~0,1 s (fixture), graph ~0,1 s, test router ~0,1 s, service ~0,1 s, coverage ~0,1 s, flood ~2 s (Terrarium), wards ~0,1 s → **tổng ~2,5 s**.

**Full Huế:** Overpass công cộng trả 0 ways / HTTP 429 trong lần thử bbox đô thị (2026-12-08) — **không rẻ / không ổn định**. Dùng Geofabrik `vietnam-latest.osm.pbf` một lần, cắt bbox `HUE_BOUNDS`, xóa PBF; ước lượng đồ thị full có thể **>5–50 MB** JSON → gitignore, chỉ đẩy GCS sau cổng owner.

**Không commit** artifact > 5 MB.

## Bán kính QCVN

Lấy từ `config/constants.js` qua `standardRadius` / `defaultRadius` / `PARK_TIERS` / `networkConfig` — script `lib/qcvn-radii.mjs` **không invent** số. Ví dụ đối chiếu: MN/TH/THCS đơn vị ở 1000 m; THPT 2000 m; BUS 500 m; PCCC phường 3000 m / xã 5000 m; vườn hoa 400 m.

Chỉ điểm `TrangThai` TRUE (approved) vào service-areas / coverage / flood cơ sở.

## Đồ thị đường

Nguồn:

1. **OSM** — một lần Overpass (hoặc copy fixture mẫu); cache local.
2. **Kiệt / tuyến Admin** — `fixtures/sample-custom-roads.json` (dạng gần `roads/v2/custom.json`); khi có file thật truyền `--custom=`.
3. **Tim đường quy hoạch** — GeoJSON LineString mẫu hoặc `--plan=` nếu có trong repo (script đọc path, không in nội dung GeoJSON vào log).

Cạnh mang cờ walk / vehicle, `width` (mét, từ `width`/`lanes` hoặc mặc định theo lớp), `cls` (motorway…custom_kiet…plan_centreline).

## Router dùng chung

`public/js/workers/router.js`: `nearestNode`, `dijkstra` (cutoff), `route`, `serviceReach`, `reachPolygon`.  
Worker: `load` / `route` / `reach`. Test: `scripts/precompute/test-router.mjs` so vài tuyến trên fixture.

## Lưới độ phủ

Vuông `cellM` (mặc định 200 m), phủ đường chim bay theo bán kính QCVN — **thay heatmap vòng tròn GEE runtime**. Vùng theo mạng nằm ở service-areas. H3 chưa thêm (tránh dependency mới trừ khi owner duyệt).

## Flood 0,1 m

`floodSim.js` lấy cao độ Terrarium: ưu tiên **FABDEM qua GEE** (`getDemTile`), fallback **AWS Terrarium SRTM**.  
Bước 4 **không gọi GEE** → dùng AWS Terrarium z12 (cùng zoom điểm công trình trong floodSim).  
Bitset: bậc `i` ứng mực `(i+1)*0.1` m; ngập khi `elev > 0 && elev < mực` (giống logic tô ngập: bỏ mặt nước ≤ 0 m).

## GEE còn lại (không làm ở STEP 4)

| Việc | Vì sao cần GEE / kỳ cố định |
|------|-----------------------------|
| Tile FABDEM / hillshade chính xác như production | `getDemTile` + pipeline hillshade |
| Heatmap dân số / trọng số phủ theo raster dân cư | Raster dân số trên EE |
| Điền `popHT` / `popQH` / `coverageByCode` vào `ward_stats.json` | Thống kê kỳ cố định, không realtime |
| Isochrone OSRM 16-ray hiện tại trên Cloud Run | Thay dần bằng đồ thị + Worker; parity từng bước |

## Trigger tính lại (đề xuất — không cron)

Chạy script thủ công / CI optional khi:

- Đổi mạng đường OSM hoặc `custom.json` / tim đường QH
- Đổi điểm hạ tầng TRUE hoặc bảng QCVN trong `constants.js`
- Đổi DEM (FABDEM kỳ mới)

Ghi `meta.builtAt` + hash nguồn trong report; manifest phiên bản đồ thị gắn `data-manifest` ở bước giao vận sau. **Không** thêm Cloud Scheduler.

## Parity vs Overpass / OSRM 16-ray hiện tại

| Hiện tại | Precompute STEP 4 | Rủi ro lệch |
|----------|-------------------|-------------|
| Overpass runtime / roads GCS theo click | Đồ thị tĩnh local | OSM mới hơn/cũ hơn cache; thiếu đoạn nếu Overpass cắt |
| OSRM `driving` 16 tia + làm mịn (`ISOCHRONE_CONFIG` 0,9/0,1) | Dijkstra trên đồ thị + convex hull cạnh tới được | Hình vùng khác (không còn 16-ray); đi bộ ≠ driving |
| `serviceArea.js` flood-fill lưới + SIDE_M/CLOSE_M | `reachPolygon` bao lồi + pad | Viền thô hơn, có thể phủ ô trống giữa nhánh |
| Heatmap GEE vòng tròn | Lưới vuông chim bay | Không còn gradient EE; ô cứng theo `cellM` |
| FABDEM GEE | SRTM AWS | Cao độ nhà/cây còn trên SRTM → flood lệch |

## Rủi ro / nhược điểm

1. **Overpass full Huế** dễ 429/timeout / `elements: []` — đã gặp 429 trên mirror công cộng; cần Geofabrik PBF một lần rồi xóa; PBF không commit.  
2. **Bộ nhớ** đồ thị full + Dijkstra nhiều điểm có thể nặng trên máy yếu — chạy batch, không trên main thread UI.  
3. **Custom roads production** nằm GCS: bước này chỉ đọc path local / fixture; chưa pipeline kéo `custom.json` (tránh nhân Class B nếu không cần).  
4. **Plan centrelines** đồ án thật là GeoJSON lớn — truyền `--plan` có chủ đích, không quét cả `data/chuyen-nganh`.  
5. **Chi phí**: Overpass 1 request; Terrarium AWS theo số ô z12 của điểm (mẫu vài ô); **0 GEE**, **0 ghi GCS**.  
6. Worker chưa gắn app — gọi nhầm từ UI trước bước 7 sẽ không có graph.

## Tác động chi phí (PR)

- CPU Cloud Run / Workers: **không** (chỉ script local).  
- GCS Class A/B: **0** ghi; không đọc bucket trong mặc định sample.  
- API ngoài: Overpass ≤1 (full); Terrarium GET số ô DEM của điểm mẫu/full.  
- So hạn miễn phí: không đáng kể nếu chỉ sample; full Overpass + Terrarium vẫn ngoài Cloud Run.
