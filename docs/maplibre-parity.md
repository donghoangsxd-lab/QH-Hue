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

## Checklist coverage

File nguồn ID: `tests/parity/checklist.json` (đủ mọi hàng mục 3; `ward-glow` và `ward-geom` tách hai ID).

| Nhóm | IDs | Cách tự động hoá hiện tại |
|------|-----|---------------------------|
| Smoke UI | `core-ui`, `title-layout`, `zoom-window`, `measure-sketch`, `proto-print-a3`, `print-a3-a0`, `split-pair`, `fill-extrusion-3d`, `webgl-fallback`, `engine-flag` | DOM / mở panel / nút |
| Map interactive | `map-gesture`, `proto-lot-click`, `lot-click-project`, `lot-stats-copy`, `qhpk-toggle-repaint`, `qhpk-pan-stable`, `land-multi-pick`, `ward-*`, `overlap-supersede`, … | Playwright trên app thật |
| Visual TT16 | `proto-tt16-pattern`, `tt16-pattern` | Đếm canvas fill/hatch z14/z17 |
| Unit | `cad-vn2000`, `data-manifest` | Fetch module / JSON |
| Perf | `proto-paint-soak`, `tiles-soak-5min` | Runner đánh dấu; đo đầy đủ qua `baseline-perf.mjs` |
| Meta | `ci-dual-engine`, `line-gradient-metrics`, `scan-image-corners`, `infra-radius-iso` | Smoke hoặc **not-yet-implemented** khi chưa có engine MapLibre |

**Tổng ID checklist:** 30 (mọi ID mục 3, kể cả tách ward).

Khi `?engine=maplibre` chưa kích hoạt engine độc lập, các check sâu MapLibre trả `not-yet-implemented` — **không** làm đỏ CI. Mọi `fail` trên Leaflet → exit 1.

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
