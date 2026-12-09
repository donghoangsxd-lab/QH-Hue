# MapLibre parity harness & baseline Leaflet

Harness tự động hoá checklist mục 3 trong `docs/maplibre-migration.md`. Không đổi `public/js/**`.

## Chạy nhanh

```bash
# Parity hai engine (Leaflet fail → exit 1; MapLibre NYI chưa chặn CI)
node scripts/parity/run-parity.mjs --base=https://qh-hue.donghoangsxd.workers.dev

# Baseline perf Leaflet (một lần, soak 5 phút, sample heap 30 s)
node scripts/parity/baseline-perf.mjs --base=https://qh-hue.donghoangsxd.workers.dev

# Ảnh TT16 cạnh nhau: z14 + z17 × 3 điểm (Huế / Kim Long / Phú Bài)
node scripts/parity/screenshot-compare.mjs --base=https://qh-hue.donghoangsxd.workers.dev
```

Biến môi trường: `PARITY_BASE_URL`, `PARITY_SOAK_MS` (mặc định 300000), `CHROME_PATH`, `PLAYWRIGHT_CORE_PREFIX`, `PARITY_SHOT_DIR`.

Cần Chrome + `playwright-core@1.49.1` (cùng cách cài tạm như `scripts/test-hatch-contrast.mjs` / job outlines).

## Engine thật (bắt buộc)

Mỗi lần chạy `detectActiveEngine` ghi vào report:

- `requested` (CLI / `?engine=`)
- `active` — `maplibre` chỉ khi có `__maplibreProto` / `#map.maplibre-proto` / `canvas.maplibregl-canvas` **và** không còn `#map.leaflet-container` (basemap plugin không tính)
- `engineActive` = `requested === active`

Nếu **không** active: **mọi** check = `not-yet-implemented` (`engine-not-active: …`), **không** PASS.  
Cờ `--require-engine` (hoặc `PARITY_REQUIRE_ENGINE=1`): cùng tình huống → `fail` thay vì NYI.

## Checklist coverage

File nguồn ID: `tests/parity/checklist.json` (mục 3 + `tt16-pixel-symbology`; `ward-glow` / `ward-geom` tách).

| Nhóm | IDs | Cách tự động hoá hiện tại |
|------|-----|---------------------------|
| Smoke UI | `core-ui`, `title-layout`, `zoom-window`, `measure-sketch`, `proto-print-a3`, `print-a3-a0`, `split-pair`, `fill-extrusion-3d`, `webgl-fallback`, `engine-flag` | DOM / mở panel / nút |
| Map interactive | `map-gesture`, `proto-lot-click`, `lot-click-project`, `lot-stats-copy`, `qhpk-toggle-repaint`, `qhpk-pan-stable`, `land-multi-pick`, `ward-*`, `overlap-supersede`, … | Playwright trên app thật |
| Visual TT16 | `proto-tt16-pattern`, `tt16-pattern`, **`tt16-pixel-symbology`** | Canvas + **pixel vs `resolveLotPaint` / `%` fallback `#94a3b8`** |
| Unit | `cad-vn2000`, `data-manifest` | Fetch module / JSON |
| Perf | `proto-paint-soak`, `tiles-soak-5min` | Runner đánh dấu; đo đầy đủ qua `baseline-perf.mjs` |
| Meta | `ci-dual-engine`, `line-gradient-metrics`, `scan-image-corners`, `infra-radius-iso` | Smoke / NYI khi engine-not-active |

**Tổng ID:** 31.

### Cổng live API (bước 12) — không PASS bằng fetch/regex module

Các case dưới đây trên MapLibre **chỉ PASS** khi gọi API sống trên trang và kiểm chứng được (`getLayer`, `queryRenderedFeatures > 0`, số đo/CRS đúng…). Module chưa gắn `boot` → `nyi('chưa gắn boot: <module>')`. Không nới ngưỡng; không biến fail → pass.

| Case | API sống cần có | Trạng thái trên main (Leaflet) | Trạng thái trên main (MapLibre) |
|------|-----------------|--------------------------------|--------------------------------|
| `infra-radius-iso` | `window.__maplibreInfra.showRadius` / `showIsochrone` → layer `infra-radius-*` / `infra-iso-*`, ring ≥4 | pass (smoke `serviceArea.js`) | **nyi** `chưa gắn boot: infra` |
| `line-gradient-metrics` | `__maplibreInfra.showLineGradient` → `infra-flow` `lineMetrics: true` + layer | pass (N/A Leaflet) | **nyi** `chưa gắn boot: infra` |
| `lot-click-project` | `__maplibreLots` (`selectFeature`) + `queryRenderedFeatures > 0` | pass (smoke `#planInfoSlot`) | **nyi** `chưa gắn boot: lots` |
| `land-multi-pick` | `__maplibreLots.selectFeature(..., {multi:true})` → `getSelection().length ≥ 2` | pass (smoke `mapEngine`) | **nyi** `chưa gắn boot: lots` |
| `lot-stats-copy` | `__maplibreLots` thẻ cite/% + `search` | pass (smoke tìm nhanh) | **nyi** `chưa gắn boot: lots` |
| `proto-lot-click` | `__maplibreProto` click/popup + `queryRenderedFeatures > 0` | pass (smoke slot) | **pass** (`q>0` + popup) |
| `measure-sketch` | `__maplibreTools.activate` + layer/source `tools-*` | pass (palette) | **nyi** `chưa gắn boot: tools` |
| `cad-vn2000` | `__maplibreTools.exportDxf('HUE_3'\|'HUE_107_45')` — cấm 108° | pass (`cadImport`) | **nyi** `chưa gắn boot: tools` |
| `scan-image-corners` | `__maplibreTools.setGeorefImage` → 4 góc + `map.project` | pass (smoke `scanGeoref`) | **nyi** `chưa gắn boot: tools` |
| `proto-print-a3` | boot `printA3` / `printA3Prototype` — `pixelRatio≈3.125`, blob, `remove` | pass (khung in) | **pass** (`pr=3.125`, blob, remove) |
| `print-a3-a0` | `__maplibrePrintApi.preparePrintJob` — A3 single, A0 stitch | pass (khung in) | **nyi** `chưa gắn boot: print` |
| `fill-extrusion-3d` | `__maplibreBuildings3d` (`show` → layer `fill-extrusion`, không canvas GL mới) | pass (`view3dPanel`) | **nyi** `chưa gắn boot: 3d` |

Chạy trên production `https://qh-hue.donghoangsxd.workers.dev` (main, 2026-12-08): MapLibre **đã active** (`__maplibreProto`); infra/lots/tools/print-pipeline/3D chưa gắn boot → NYI `chưa gắn boot: …` (không còn PASS regex). Leaflet `fail` → exit 1.

**Tổng harness (cùng lần chạy, main trước wiring):** Leaflet **31 pass / 0 fail / 0 nyi**; MapLibre **15 pass / 6 fail / 10 nyi**. Sáu fail MapLibre ngoài cổng live API (vẫn dùng `bindLeafletMap` / click DOM shell): `proto-tt16-pattern`, `tt16-pattern`, `map-gesture`, `zoom-window`, `qhpk-toggle-repaint`, `qhpk-pan-stable` — Backlog bước 5/`page.mjs`.

### Wiring boot — bảng trước / sau

Base local `http://127.0.0.1:8790` (`artifacts/preview-gcs-direct.mjs`, UA Chrome thường). API gắn qua `public/js/maplibre/wireBoot.js` sau `measurePaint`.

| | MapLibre trước (main #289) | MapLibre sau (wiring) | Sau fix TT16 pattern |
|--|----------------------------|------------------------|----------------------|
| pass / fail / NYI | **15 / 6 / 10** | **29 / 2 / 0** | **31 / 0 / 0** (2 ID pattern) |
| NYI `chưa gắn boot` | infra, lots, tools, print, 3d (+ liên quan) | **0** | **0** |
| Fail còn lại | pattern canvas Leaflet + vài smoke shell | chỉ `proto-tt16-pattern`, `tt16-pattern` (canvas Leaflet) | **0** — check MapLibre: solid z14, white+`fill-pattern` z17 |
| Màu sau load cold / warm | STEP 5: **1431 / 1056 ms** | **635 / 447 ms** (tốt hơn; không tệ hơn 10%) | (giữ wiring) |
| Soak heap phút 2→5 | STEP 5 ≈ **−7%** | **+3.9%** (≤ ~20%) | **+10.0%** (`docs/screenshots/maplibre-tt16/soak-report.json`) |

Ảnh wiring: `docs/screenshots/maplibre-wiring/`. Ảnh TT16 pattern (MapLibre ↔ Leaflet z17 + crop): `docs/screenshots/maplibre-tt16/`.

**Fix pattern:** nền trắng từ z16 — sprite TT16 **nhúng `#ffffff`** dưới nét (pure `fill-color #ffffff` không hiện trên sat WebGL; lớp `*-white` dùng `#ffffee`); filter từng lớp `pat-*` theo `loai_dat`; C_HH/O-HH nét dọc. Check: solid z14 + white/pattern z17 + **pixel giữa nét ≥235**. Ảnh: `docs/screenshots/maplibre-tt16/` (`pair-*`, `proof-white-ono-gap.png`).

Sửa wiring follow-up: thẻ lô MapLibre neo `#mapArea` (không bật `plan-info-open` lúc boot — tránh ẩn `#projectList`); shell đổi trục cập nhật mag A–F; đo nổi trên 3D + điểm nút; analysis `manifestUrl` mặc định `/gcs/maplibre/data-manifest.json` (fallback `data/data-manifest.json`).

### Bước 11 — sáu trục A–F (bảng trước / sau)

Root cause trên production sau #293: `app.js` `return` sớm sau boot MapLibre → không chạy `initChuyenNganh` / `initMapLevel`; `shell.js` stub chiếm `#qhLevelSelect` và map `qhc25`→`qhpk` nên droplist/tab không đổi panel.

| | MapLibre trước (main #293 wiring) | MapLibre sau (bước 11 axes) |
|--|-----------------------------------|----------------------------|
| pass / fail / NYI | **29 / 2 / 0** | **29 / 2 / 0** (tt16 canvas Leaflet-only; `core-ui` click thật xanh) |
| `core-ui` | DOM ids A–F | + **click thật** từng trục + droplist cấp → panel/GL đổi; assert không `plan-on` phủ `#map` + basemap visible |
| Panel A/C/D/E | trống / «0/13» | thân panel từ `chuyenNganh` + infra `infra:ready` |
| Droplist B | kẹt QHPK 78 đồ án | `togglePlanTab` + `LEVEL_EVENT` → `setPlanVisible` |
| Bản đồ đen B–F | `#mapPlan` trống (`body.plan-on` từ `setViewMode('QH')`) | MapLibre: `plan-on` chỉ khi chia đôi (`planMap.js`) |
| Soak heap 2→5 | +3.9% | **−38.7%** (≤ ~20%) |
| Màu sau load | Workers cùng máy | main **793 ms** · PR **672 ms** (PR không chậm hơn; `bootAxesUi` lazy) |

Ảnh: `docs/screenshots/maplibre-axes/` — chụp trên **Workers preview** PR (UA Chrome), sau `idle`; A–F + `b-qhc25`/`b-qhpk` + toggle C. Script: `scripts/maplibre-axes/shot-axes.mjs`.

### Bước 12 — parity song song (main sau #295)

Base local `http://127.0.0.1:8790` (`artifacts/preview-gcs-direct.mjs`, commit `095c6da7` = main sau merge TT16 pattern). UA Chrome thường. `--require-engine`. JSON: `artifacts/parity/step12/parity-report.json`.

| Engine | pass | fail | nyi | `active` |
|--------|------|------|-----|----------|
| Leaflet | **31** | **0** | **0** | leaflet |
| MapLibre | **31** | **0** | **0** | maplibre (`__maplibreProto`) |

Checklist mục 3 (`tests/parity/checklist.json`, 31 ID): **xanh trên cả hai đường** trong harness lần này. Không nới ngưỡng.

| Ghi chú harness | Chi tiết |
|-----------------|----------|
| Live API MapLibre | Sau wiring #293 + TT16 #295: infra / lots / tools / print / 3d đều **pass** (không còn NYI `chưa gắn boot`) |
| `proto-paint-soak` / `tiles-soak-5min` | Harness chỉ placeholder — đo thật ở `scripts/maplibre-lowend/run.mjs` + `docs/maplibre-lowend-report.md` |
| `webgl-fallback` | Harness smoke `#map`; ép WebGL tắt / SwiftShader đo trong báo cáo máy yếu |
| `ci-dual-engine` | Pass meta; GATE owner xác nhận tay qua `docs/maplibre-owner-checklist.md` |
| Mục đỏ còn lại | **Không** (0 fail / 0 nyi cả hai engine trên base local main) |

Máy yếu + checklist owner: `docs/maplibre-lowend-report.md`, `docs/maplibre-owner-checklist.md`. **Không đổi engine mặc định** (bước 13).

## Baseline Leaflet (production)

Chạy một lần chống `https://qh-hue.donghoangsxd.workers.dev` (Leaflet mặc định). Chi tiết: `docs/parity-baseline/leaflet-baseline-latest.json`.

<!-- BASELINE_NUMBERS:start -->
| Chỉ số | Giá trị |
|--------|---------|
| Thời điểm (UTC) | 2026-12-08T14:51:49Z |
| Đủ màu QHPK z14 | **699 ms** (28 fill canvas) |
| Pan/zoom avg / p50 / p95 (20 mẫu) | **74.2 / 74.6 / 225.9 ms** |
| Soak | 301 s, heap sample mỗi 30 s |
| Heap t0 → end | 98.7 → 101.3 MB (**+2.6%**) |
| Heap phút 2→5 | **−0.3%** (dưới ngưỡng ~20%) |
| Long tasks (≥50 ms) | **232** (tổng ~48.5 s) |
<!-- BASELINE_NUMBERS:end -->

## Bước 13 — mặc định MapLibre

Từ bước 13: không `?engine=` → MapLibre; `?engine=leaflet` → Leaflet; không WebGL → Leaflet. CI: `scripts/test-engine-flag.mjs` (`engine-flag`, `webgl-fallback`). Parity `engineUrl` luôn ghi rõ `engine=` (không còn «xóa param = Leaflet»).

## STEP 1 preview (`?engine=maplibre`)

Base: `https://cursor-maplibre-step1-prototype-b6e8-qh-hue.donghoangsxd.workers.dev`

| | Giá trị |
|--|---------|
| `active` | **maplibre** (`__maplibreProto`, `#map.maplibre-proto`, canvas GL) |
| Checklist | 20 pass / 11 fail / 0 NYI (fail = shell Leaflet chưa port — không chặn CI) |
| **tt16-pixel-symbology** | sampled **9/9** · matchExpected **100%** · fallbackPaint **0%** · fsFallback **0%** · unexpectedFallback **0%** · fallback `#94a3b8` |

Production `?engine=maplibre` (chưa có engine): **31× NYI `engine-not-active`**, 0 PASS.

## Ảnh so sánh

`scripts/parity/screenshot-compare.mjs` ghi PNG + `index.html` vào `artifacts/parity-shots/` (hoặc `PARITY_SHOT_DIR`). Không commit PNG nặng; chỉ dùng khi review TT16 trên PR đụng hoa văn.

## Thêm job CI (non-blocking) — chưa gắn

Job outlines hiện tại (`.github/workflows/qhc-outlines.yml`) đã cài Chrome + `playwright-core@1.49.1`. Thêm job **riêng**, `continue-on-error: true`, chỉ khi owner muốn:

```yaml
  maplibre-parity:
    runs-on: ubuntu-latest
    continue-on-error: true
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 22
          cache: npm
      - run: npm ci
      - name: Install Chrome
        run: |
          if ! command -v google-chrome-stable >/dev/null 2>&1; then
            wget -q -O /tmp/chrome.deb https://dl.google.com/linux/direct/google-chrome-stable_current_amd64.deb
            sudo apt-get update && sudo apt-get install -y /tmp/chrome.deb
          fi
      - run: npm install --no-save --no-package-lock playwright-core@1.49.1
      - name: Parity Leaflet (blocking logic trong script)
        run: node scripts/parity/run-parity.mjs --engines=leaflet,maplibre --base=https://qh-hue.donghoangsxd.workers.dev
        env:
          PARITY_BASE_URL: https://qh-hue.donghoangsxd.workers.dev
```

**Chưa thêm vào repo** để tránh tăng request production trên mọi PR (ngân sách AGENTS.md). Khi MapLibre sẵn: bật job và bỏ `continue-on-error` sau GATE bước 12; khi đó fail MapLibre mới được tính.

Không nới ngưỡng soak hiện có (`test-tiles-soak.mjs` ≤ ~20% heap phút 2→5).

## Tác động chi phí

- CPU CI: không thêm job mặc định → **không đáng kể**.
- Production: mỗi lần chạy tay parity ~2 page load; baseline soak 5 phút **một lần** (Class B đọc tile/CDN hiện có, không ghi GCS).
- Không secret, không Class A.
