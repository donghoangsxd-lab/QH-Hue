# Báo cáo máy cấu hình thấp — MapLibre bước 12

Đo bằng `scripts/maplibre-lowend/run.mjs` (Playwright + Chrome, UA thường). **Không đổi engine mặc định.**

| | |
|--|--|
| Thời điểm (UTC) | 2026-12-09T05:39:44.808Z |
| Base | `http://127.0.0.1:8790` |
| Viewport | 1366×768, deviceScaleFactor=1 |
| Soak | 300000 ms · FPS cửa sổ 30000 ms |
| Ngưỡng §12 | màu đầu tiên **< 1000 ms** (máy thường); heap phút 2→5 **≤ ~20%** |

## Bảng paint / FPS / bytes

| Engine | Profile | CPU | Mạng | Cold màu (ms) | Warm (ms) | FPS ~30s | Byte khởi động |
|--------|---------|-----|------|---------------|-----------|----------|----------------|
| leaflet | baseline | 1× | none | **774** ✓ | **760** | 45.7 | 11.2 MB |
| leaflet | cpu4-fast3g | 4× | fast-3g | **2539** ✗ | **3163** | 10.7 | 10.2 MB |
| leaflet | cpu6-fast3g | 6× | fast-3g | **3709** ✗ | **3780** | 7.2 | 11.8 MB |
| leaflet | cpu4-4g | 4× | 4g | **2580** ✗ | **2173** | 10.1 | 12.4 MB |
| leaflet | cpu6-4g | 6× | 4g | **5480** ✗ | **3395** | 6.9 | 12.3 MB |
| maplibre | baseline | 1× | none | **925** ✓ | **1047** | 80.3 | 1.7 MB |
| maplibre | cpu4-fast3g | 4× | fast-3g | **3860** ✗ | **1173** | 39.7 | 3.2 MB |
| maplibre | cpu6-fast3g | 6× | fast-3g | **3933** ✗ | **2317** | 17 | 3.2 MB |
| maplibre | cpu4-4g | 4× | 4g | **1435** ✗ | **947** | 31.1 | 3.2 MB |
| maplibre | cpu6-4g | 6× | 4g | **1292** ✗ | **1920** | 13.4 | 3.2 MB |

✓ / ✗ ở cột cold so với ngưỡng máy thường (< 1000 ms). Máy yếu (CPU 4–6× + 3G/4G) **không** bắt buộc < 1 s — ghi số để GATE.

## Soak heap phút 2→5

| Engine | Profile | Heap ~2′ (MB) | Heap ~5′ (MB) | Δ 2→5 | Thời lượng |
|--------|---------|---------------|---------------|-------|------------|
| leaflet | baseline | 63 | 77.4 | **22.8%** ✗ | 301 s |
| leaflet | cpu4-fast3g | 68.2 | 80.4 | **17.9%** ✓ | 304 s |
| leaflet | cpu6-fast3g | 64.3 | 87 | **35.3%** ✗ | 303 s |
| leaflet | cpu4-4g | 69.1 | 79 | **14.4%** ✓ | 306 s |
| leaflet | cpu6-4g | 85.7 | 85.7 | **0.0%** ✓ | 314 s |
| maplibre | baseline | 62.8 | 62.9 | **0.1%** ✓ | 300 s |
| maplibre | cpu4-fast3g | 67.9 | 62.5 | **-7.9%** ✓ | 301 s |
| maplibre | cpu6-fast3g | 51.1 | 51.2 | **0.3%** ✓ | 301 s |
| maplibre | cpu4-4g | 62.2 | 62.4 | **0.3%** ✓ | 303 s |
| maplibre | cpu6-4g | 61.6 | 61.7 | **0.2%** ✓ | 303 s |

## WebGL tắt / SwiftShader

| Mode | requested | active | WebGL | Fallback Leaflet | Usable | Notice |
|------|-----------|--------|-------|------------------|--------|--------|
| disable-gpu-swiftshader | maplibre | **maplibre** | có (ANGLE (Microsoft, Microsoft Basic Render Driver (0x0000008C) Direct3D11 vs_5_0 ps_5_0, D3D11)) | không | dùng được | — |
| webgl-blocked-init | maplibre | **leaflet** | — | có | dùng được | Máy không hỗ trợ WebGL — dùng Leaflet (bỏ qua ?engine=maplibre). |

## Kết luận theo ngưỡng §12

| Tiêu chí | Kết quả |
|----------|---------|
| Màu đầu tiên < 1 s — **máy thường** (baseline) | Leaflet **774 ms**; MapLibre **925 ms** → **đạt** |
| Màu đầu tiên — **máy yếu** (cpu6 + Fast 3G) | Leaflet **3709 ms**; MapLibre **3933 ms** (tham chiếu, không nới ngưỡng máy thường) |
| Heap phút 2→5 ≤ ~20% (mọi profile đã soak) | **chưa đạt** — leaflet/baseline:22.8%, leaflet/cpu6-fast3g:35.3% |
| WebGL bị chặn → fallback Leaflet | **đạt** |
| --disable-gpu / SwiftShader vẫn xem được | **đạt** (SwiftShader hoặc Leaflet) |

## Rủi ro còn lại

- Harness `webgl-fallback` chỉ smoke `#map`; GATE thật dựa vào bảng WebGL ở trên + checklist owner.
- Byte khởi động chỉ cộng `Content-Length` (thiếu header → thiếu sót); so sánh tương đối hai engine cùng profile.
- Trục A–F đầy đủ trên production phụ thuộc PR bước 11; báo cáo này đo trên main (sau #295), không đụng `axesUi.js` / `shell.js` / `app.js`.
- Job CI dual-engine vẫn **non-blocking** / chưa gắn mặc định (tránh tăng request production mỗi PR) — xem `docs/maplibre-parity.md`.
- Không đổi `?engine` mặc định trong PR này (bước 13).

- Soak Leaflet local vượt ngưỡng baseline (+22.8%) và cpu6-fast3g (+35.3%) — không nới; MapLibre mọi profile ≤ ~20%.

## Chạy lại

```bash
# Preview local (UA thường; proxy /gcs → Worker)
node artifacts/preview-gcs-direct.mjs 8790

# Đo đầy đủ (CPU 1/4/6 × Fast3G/4G × 2 engine + soak 5 phút)
node scripts/maplibre-lowend/run.mjs --base=http://127.0.0.1:8790

# Chỉ paint/FPS/bytes
node scripts/maplibre-lowend/run.mjs --base=http://127.0.0.1:8790 --skip-soak

# Render lại markdown từ JSON
node scripts/maplibre-lowend/render-report.mjs
```

## Tác động chi phí

- CPU Cloud Run / Worker: **không đáng kể** (chỉ client Playwright local + đọc CDN/`/gcs` Class B hiện có).
- Không Class A GCS, không endpoint mới, không gọi production bắt buộc (mặc định preview local).
