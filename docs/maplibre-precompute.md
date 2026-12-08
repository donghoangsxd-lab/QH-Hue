# MapLibre STEP 4 — Precompute (phân tích nặng)

Tài liệu kèm `docs/maplibre-migration.md` mục **11** và bước **4**.  
PR này **không** nối UI, **không** sửa app hiện có.

## Phạm vi file

| Thư mục / file | Vai trò |
|----------------|---------|
| `public/js/workers/router.js` | Dijkstra dùng chung (Node + browser) |
| `public/js/workers/router.worker.js` | Web Worker (chưa gắn UI) |
| `scripts/precompute/*` | Fetch GCS roads/v2 + FABDEM, dựng artifact |
| `docs/maplibre-precompute.md` | File này |

Output: `scripts/precompute/out/` (gitignore). Cache: `scripts/precompute/cache/` (gitignore).

## Chạy lệnh

```bash
# Mẫu (fixture Lê Lợi + custom/plan mẫu) — offline sau fixture
node scripts/precompute/run-all.mjs --sample

# Full Huế — GET công khai GCS (không auth, không ghi)
npm install geotiff @turf/turf --no-save   # geotiff cho FABDEM; turf optional
node scripts/precompute/run-all.mjs --full

# Từng bước full
node scripts/precompute/fetch-roads-v2.mjs          # ~29 MB, ~40 net_*.json + custom.json
node scripts/precompute/build-road-graph.mjs
node scripts/precompute/build-service-areas.mjs [--edges] [--pad=40]
node scripts/precompute/build-coverage-grid.mjs
node scripts/precompute/build-flood-table.mjs       # tải FABDEM-Hue.tif ~73 MB lần đầu
node scripts/precompute/build-ward-stats.mjs
node scripts/precompute/test-router.mjs
```

Xóa cache khi hết đĩa: `rm -rf scripts/precompute/cache scripts/precompute/out`.

## Nguồn đường — GCS `roads/v2` (không Overpass)

Khớp app (`wardRoads.js` / `build-main-roads.js` / `serviceArea.js`):

| File | Nội dung |
|------|----------|
| `roads/v2/index.json` | 40 phường/xã, `parts`, km main/kiet |
| `roads/v2/net_<slug>_<i>.json` | `ways`: `[id, bridge, nodeIds, flat(lat,lng…), group]` |
| `roads/v2/custom.json` | Tuyến Admin (kiệt), field `g` = nhóm vẽ, `flat`, `nodes` |

**Nhóm vẽ `group` / `g`:** 1 trục chính, 2 phố có tên, 0 kiệt/nhỏ, 3 xe đạp.  
Bucket **không** lưu `width`/`highway` thô — script suy bề rộng mặc định từ nhóm (`classifyGroup` trong `lib/osm-classify.mjs`), cùng logic nhóm với `roadDrawGroup`.

Nút nối bằng **OSM node id** (và id custom ≥ 8e15) để ghép phường.

## Kết quả full Huế (chạy local 2026-12-08)

| Artifact | Nodes / khác | Size | Runtime |
|----------|--------------|------|---------|
| Fetch roads/v2 | 42 file | **29.2 MB** cache | **~74 s** |
| `road-graph.json` / `.bin` | **322 375** nút / **673 822** cạnh (75 244 ways + 68 seg custom) | **32.7 MB** / **17.3 MB** | **~1,3 s** |
| `service-areas.json` (+ edges) | 7 289 cơ sở TRUE, pad 40 m, `grid_buffer_edge_trace` | **87.2 MB** (+ **15.9 MB** edges) | **~166 s** |
| `coverage-grid.json` | ô 200 m, 56 675 ô phủ | **5.6 MB** | **~0,2 s** |
| `flood-table.json` | 7 289 điểm, FABDEM, bước 0,1 m | **1.8 MB** (DEM cache 72.6 MB) | **~12 s** (gồm tải TIF) |
| `ward-stats.json` | 40 phường skeleton | **9 KB** | <0,1 s |

Mọi artifact > 5 MB **gitignore** — không commit.

## Bán kính QCVN

Từ `config/constants.js` qua `standardRadius` / `defaultRadius` — không invent. Chỉ `TrangThai` TRUE.

## Hình vùng phục vụ (không convex hull)

1. Dijkstra walk trên đồ thị → **tập cạnh** tới được (`--edges` ghi file cạnh).  
2. **Buffer lưới** quanh các đoạn (~`padM` 40 m, khoảng 25–50) → lần biên ô → Polygon (`grid_buffer_edge_trace`).

| Phương pháp | Ưu / nhược |
|-------------|------------|
| Convex hull (cũ) | Nhanh nhưng **phóng đại** khoảng trống giữa nhánh |
| Buffer cạnh + biên lưới (hiện tại) | Bám mạng như `serviceArea.js` (tô đoạn + SIDE_M) |
| OSRM driving 16-ray + làm mịn | Hình “ngôi sao” theo `ISOCHRONE_CONFIG` 0,9/0,1 — **parity khác** (driving ≠ walk, 16 tia ≠ buffer đoạn) |

## Flood — FABDEM GeoTIFF

- URL: `https://storage.googleapis.com/hue-infra-data-us/dem/FABDEM-Hue.tif`  
- Đọc bằng **geotiff.js** (không Terrarium/SRTM).  
- Khớp nguồn production `floodSim` ưu tiên FABDEM.  
- Ngập khi `elev > 0 && elev < mực` (bước 0,1 m đến 15 m).

## GEE còn lại (không làm STEP 4)

Tile FABDEM runtime qua `getDemTile`, heatmap dân số EE, điền `popHT`/`coverageByCode` vào ward_stats theo kỳ cố định, OSRM 16-ray trên Cloud Run (thay dần bằng đồ thị + Worker).

## Trigger tính lại

Chạy script khi đổi `roads/v2`, điểm TRUE, QCVN trong `constants.js`, hoặc FABDEM — **không cron**. Ghi GCS artifact = cổng owner.

## Rủi ro

1. Graph / service-areas full **> 5 MB** — chỉ local hoặc GCS sau duyệt.  
2. `width` suy từ nhóm vẽ, không phải `width`/`lanes` OSM gốc.  
3. Polygon lưới có răng cưa theo `cellM` (~20 m).  
4. Worker chưa gắn UI.  
5. Chi phí: Class B GET roads (~43) + FABDEM 1 lần + infrastructure_hue 1 lần; **0 Class A / 0 ghi**.

## Tác động chi phí (PR)

- Cloud Run / Workers CPU: không (script local).  
- GCS: chỉ **Class B đọc** công khai (đã được owner duyệt); không ghi.  
- So hạn miễn phí: một lần full ~50 GET + ~100 MB egress — chấp nhận được cho precompute thủ công.
