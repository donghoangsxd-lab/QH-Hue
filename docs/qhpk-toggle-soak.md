# Soak QHPK — tick/ẩn đồ án + pan/zoom

- Thời điểm: 2026-12-08T10:56:34.892Z
- Thời lượng: 300000 ms (~5 phút)
- Lộ trình: Hương Hồ ↔ Hương Thọ ↔ Kim Long ↔ Huế (QHPK PMTiles)
- Stub `/api` + file tĩnh local — **0** GCS / Cloud Run / production

## Kết quả

| Chỉ số | Giá trị |
| --- | --- |
| ok | true |
| steps | 177 |
| toggles (click ô) | 192 |
| chu kỳ tick/ẩn | 52 |
| peakInk | 31 |
| minInkAfterPeak | 19 |
| afterInk | 27 |
| faded | false |
| heap đầu (MiB) | 103.68 |
| heap cuối (MiB) | 105.84 |
| heap tăng tổng | 2.1% |
| heap phút 2→5 | 2.2% |
| pmtiles HTTP | 1735 |

## Mốc thời gian

| atMs | ink | painted | schemes | cache | heapMiB |
| --- | --- | --- | --- | --- | --- |
| 60000 | 21 | 27 | 45 | 211 | 107.01 |
| 120000 | 25 | 26 | 45 | 199 | 103.91 |
| 180000 | 25 | 26 | 45 | 202 | 106.2 |

## Kết luận

PASS: màu giữ ổn định khi pan/zoom xen kẽ tick/ẩn; heap không phình bất thường; tô lại dùng cache ô đã giải mã.
