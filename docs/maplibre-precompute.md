# MapLibre STEP 4 — Precompute (phân tích nặng)

Tài liệu kèm `docs/maplibre-migration.md` mục **11** và bước **4**.  
PR này **không** nối UI, **không** sửa app hiện có (`public/js/**`).

## Phạm vi file

| Thư mục / file | Vai trò |
|----------------|---------|
| `public/js/workers/router.js` | Dijkstra dùng chung (Node + browser) |
| `public/js/workers/router.worker.js` | Web Worker (chưa gắn UI) |
| `scripts/precompute/*` | Fetch GCS roads/v2 + FABDEM, dựng artifact |
| `scripts/precompute/pack-browser.mjs` | Gói nhẹ trình duyệt (tách service-areas, bỏ graph JSON) |
| `docs/maplibre-precompute.md` | File này |

Output thô: `scripts/precompute/out/` (gitignore).  
Gói upload local: `~/qh-maplibre-upload/precompute/` (không commit, **không ghi GCS** — cổng owner).

## Chạy lệnh

```bash
# Mẫu (fixture Lê Lợi + custom/plan mẫu) — offline sau fixture
node scripts/precompute/run-all.mjs --sample

# Full Huế — GET công khai GCS (không auth, không ghi) + pack-browser
npm install geotiff @turf/turf --no-save   # geotiff cho FABDEM; turf optional
node scripts/precompute/run-all.mjs --full
# Bỏ gói upload: --full --no-pack

# Từng bước full
node scripts/precompute/fetch-roads-v2.mjs
node scripts/precompute/build-road-graph.mjs
node scripts/precompute/build-service-areas.mjs [--edges] [--pad=40]
node scripts/precompute/build-coverage-grid.mjs
node scripts/precompute/build-flood-table.mjs
node scripts/precompute/build-ward-stats.mjs
node scripts/precompute/test-router.mjs
node scripts/precompute/pack-browser.mjs   # → ~/qh-maplibre-upload/precompute/
```

## Gói trình duyệt (egress)

Monolith `service-areas.json` (~87 MB) và `road-graph.json` (~33 MB) **không** đưa lên CDN cho mỗi user.

| Artifact | Chiến lược | Thô → gzip → brotli (đo local) |
|----------|------------|--------------------------------|
| `service-areas` | Tách **theo loại** + **shard** nếu gzip loại > 1,8 MB; làm tròn toạ độ 1e-5; kèm `service-areas-index.json` | Monolith 87 MB → ~11,8 / ~7,4 MB; **một shard ≤ ~1,8 MB gzip** |
| `road-graph` | **Chỉ `.bin`** (bỏ JSON khỏi gói upload) | bin 17,3 → ~7,5 / ~4,2 MB (**≤ 8 MB** nén → chưa bắt buộc tách ô) |
| `coverage-grid` | Giữ JSON | 5,6 → ~0,54 / ~0,28 MB (**≤ 1 MB** gzip → chưa cần PMTiles) |
| `flood-table` | Giữ JSON (cao độ FABDEM + bits 0,1 m) | 1,8 → ~0,17 / ~0,11 MB |
| `ward-stats` | Giữ JSON | ~9 KB |

`pack-browser.mjs` ghi kèm sibling `.gz` / `.br` để đo và host không nén động; CDN ideally `Content-Encoding` trên file thô versioned.

### Ước MB tải / lượt (lần đầu, sau đó cache immutable ≈ 0)

| Tính năng | File tải | gzip (ước) |
|-----------|----------|------------|
| Vùng phục vụ 1 cơ sở (`facilityId`) | index + **1 shard** loại | **≲ 2 MB** (mục tiêu) |
| Đẳng thời điểm click (`lat/lng` + `radiusM`) | `road-graph.bin` | ~7,5 MB gzip / ~4,2 MB brotli |
| Lưới phủ | `coverage-grid.json` | ~0,5 MB |
| Ngập | `flood-table.json` | ~0,17 MB |

Egress GCS free ~100 GB/tháng: với ~2 MB/lượt vùng phục vụ → cỡ **50 000** lượt; với graph ~4–7 MB/lượt đẳng thời điểm click → cỡ **14 000–25 000** lượt (sau cache CDN/browser còn cao hơn).

### Đề xuất đổi client (`analysis.js`) — không sửa trong PR này

Khóa hiện tại: `maplibre/analysis/service-areas.json`, `road-graph.bin` (+ json fallback).

Đề xuất:

1. `serviceAreasIndex` → `maplibre/precompute/service-areas-index.<hash>.json`
2. Shard → `maplibre/precompute/service-areas.<code>[.<n>].<hash>.json` (cùng shape `items` + `byType` để `findFacility` giữ nguyên)
3. `facilityId`: nạp index → `byId[id].file` → **một** shard (không nạp 87 MB)
4. `isochrone(lat,lng)`: chỉ `road-graph.bin`; **bỏ** `road-graph.json` trên CDN
5. Muốn đẳng thời điểm click **&lt; 2 MB**: tách graph theo ô (tile bbox) — Worker chỉ GET ô quanh điểm; brotli hiện **4,2 MB &lt; 8 MB** nên chưa bắt buộc theo ngưỡng bước 4

**PMTiles:** chưa dựng (không tippecanoe trên máy đóng gói). Tách loại+shard giữ JSON khớp loader hiện có. Chuyển PMTiles khi cần truy vấn không gian nhiều feature/lượt (đổi loader → `pmtiles` + thuộc tính tối thiểu `id` / `type` / `radiusM`).

## Kết quả full Huế (build thô, 2026-12-08)

| Artifact | Nodes / khác | Size thô | Runtime |
|----------|--------------|----------|---------|
| Fetch roads/v2 | 42 file | **29.2 MB** cache | **~68–74 s** |
| `road-graph.json` / `.bin` | **322 375** nút / **673 822** cạnh | **32.7 MB** / **17.3 MB** | **~1,3–2 s** |
| `service-areas.json` | 7 289 cơ sở TRUE, pad 40 m | **87.2 MB** | **~80–166 s** |
| `coverage-grid.json` | ô 200 m, 56 675 ô phủ | **5.6 MB** | **~0,3 s** |
| `flood-table.json` | 7 289 điểm, FABDEM 0,1 m | **1.8 MB** | **~1–12 s** |
| `ward-stats.json` | 40 phường skeleton | **9 KB** | &lt;0,1 s |

Monolith &gt; 5 MB **gitignore** — không commit. Gói upload xem `data-manifest.precompute.json` sau `pack-browser.mjs`.

## Bán kính QCVN

Từ `config/constants.js` qua `standardRadius` / `defaultRadius` — không invent. Chỉ `TrangThai` TRUE.

## Hình vùng phục vụ (không convex hull)

1. Dijkstra walk trên đồ thị → **tập cạnh** tới được (`--edges` ghi file cạnh).  
2. **Buffer lưới** quanh các đoạn (~`padM` 40 m) → lần biên ô → Polygon (`grid_buffer_edge_trace`).

## Flood — FABDEM GeoTIFF

- URL: `https://storage.googleapis.com/hue-infra-data-us/dem/FABDEM-Hue.tif`  
- Đọc bằng **geotiff.js**. Ngập khi `elev > 0 && elev < mực` (bước 0,1 m đến 15 m).

## Trigger tính lại

Chạy script khi đổi `roads/v2`, điểm TRUE, QCVN, hoặc FABDEM — **không cron**. Ghi GCS artifact = cổng owner.

## Tác động chi phí (PR)

- Cloud Run / Workers CPU: không (script local).  
- GCS: chỉ **Class B đọc** khi build; **0 Class A / 0 ghi** artifact.  
- Sau khi owner upload gói slim: egress user giảm mạnh so với monolith 87 MB + graph JSON 33 MB.
