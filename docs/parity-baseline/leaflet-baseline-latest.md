# Baseline perf Leaflet

- Thời điểm: `2026-12-08T14:51:49.846Z`
- Base: `https://qh-hue.donghoangsxd.workers.dev`
- Engine: `leaflet`
- Ghi chú: Do lai sau khi sua bind planMap; soak/panZoom giu tu lan chay 5 phut.

## Đủ màu sau load

- **699 ms** (firstFill=699 ms, fills=28, timedOut=false)

## Pan/zoom latency (20 mẫu)

| avg | p50 | p95 |
|-----|-----|-----|
| 74.2 ms | 74.6 ms | 225.9 ms |

## Soak 301 s — heap mỗi 30 s

| mốc | used JS heap (MB) |
|-----|-------------------|
| t0 | 98.7 |
| t2s | 101.3 |
| t31s | 79.0 |
| t61s | 81.7 |
| t91s | 89.8 |
| t121s | 101.6 |
| t150s | 101.2 |
| t180s | 78.7 |
| t211s | 81.3 |
| t240s | 89.4 |
| t272s | 101.3 |
| t300s | 101.3 |
| tend | 101.3 |

- Tăng tổng: **2.6%**
- Tăng phút 2→5: **-0.3%** (ngưỡng tham chiếu soak ≤ ~20%)

## Long tasks

- Số long task (≥50 ms): **232**
- Tổng thời lượng long task: **48529 ms**
