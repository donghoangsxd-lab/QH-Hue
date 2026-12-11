# Ma trận zoom lô lớn (QHC10 + QHPK + GT25)

Base: `https://cursor-gt25-qhc-tile-clip-2eb4-qh-hue.donghoangsxd.workers.dev`
At: 2026-12-11T04:16:07.830Z

Tiêu chí: **(a)** fill liền / có mảnh; **(b)** không nét thẳng mép tile; **(c)** viền chọn bao trọn; **(d)** diện tích đọc từ thẻ ≈ props (±15%).

QHC10: z < renderMinZ=10 và pieces=hl=0 → **không áp dụng** (feature lớn chưa có trong tile z thấp / minzoom nguồn). Không tự ✅.
GT25: đường GeoJSON đầy đủ — (b)/(d) ghi không áp dụng; (a)/(c) = nét đường hiện trong viewport.

## QHC 1/10.000 — mặt nước sông Hương (Thuận Hóa/Vỹ Dạ)

- Lô id: `qhc-trung-tam_TT-5686`
- Source: `plan-qhc_10000`
- Area/len props: **369660.88** m² · loai: C-SS
- Center: `[107.59160360321403,16.470740237368158]`
- Kết quả: **PASS**

| z | a fill | b mép | c viền | d diện tích | pieces | hl | edgeHits | props m² | popup m² |
|---|:---:|:---:|:---:|:---:|------:|---:|---------:|---------:|---------:|
| 8 | N/A | N/A | N/A | N/A | 0 | 0 | — | 369661 | — |
| 9 | N/A | N/A | N/A | N/A | 0 | 0 | — | 369661 | — |
| 10 | ✅ | ✅ | ✅ | ✅ | 2 | 1 | 0 | 369661 | 369700 |
| 11 | ✅ | ✅ | ✅ | ✅ | 2 | 1 | 0 | 369661 | 369700 |
| 12 | ✅ | ✅ | ✅ | ✅ | 2 | 1 | 0 | 369661 | 369700 |
| 13 | ✅ | ✅ | ✅ | ✅ | 2 | 1 | 0 | 369661 | 369700 |
| 14 | ✅ | ✅ | ✅ | ✅ | 2 | 1 | 0 | 369661 | 369700 |
| 15 | ✅ | ✅ | ✅ | ✅ | 3 | 3 | 0 | 369661 | 369700 |
| 16 | ✅ | ✅ | ✅ | ✅ | 5 | 5 | 0 | 369661 | 369700 |

Ảnh mẫu:
- z8: `biglot/qhc10-huong-river-z8.png` md5 `d6e0f6144790005f12e515c8d92aa86c`
- z10: `biglot/qhc10-huong-river-z10.png` md5 `c1a6a58236d8b3cf94888b46fa593ed1`
- z12: `biglot/qhc10-huong-river-z12.png` md5 `6cd64464c3a7c7d6839cd901b5710f77`
- z14: `biglot/qhc10-huong-river-z14.png` md5 `95ffec4053aa41e6a5722e7fd859861a`
- z16: `biglot/qhc10-huong-river-z16.png` md5 `fc8e3419e80ddd9c97e92f86884d593f`

## QHPK 1/2.000 — lô lớn (Kinh thành / trung tâm)

- Lô id: `qhpk-kinh-thanh-hue-ed57054e_QH-694`
- Source: `plan-qhpk_2000`
- Area/len props: **404407.4** m² · loai: DT-TG
- Center: `[107.5780205659559,16.46990436285363]`
- Kết quả: **PASS**

| z | a fill | b mép | c viền | d diện tích | pieces | hl | edgeHits | props m² | popup m² |
|---|:---:|:---:|:---:|:---:|------:|---:|---------:|---------:|---------:|
| 11 | ✅ | ✅ | ✅ | ✅ | 4 | 4 | 0 | 404407 | 404407 |
| 12 | ✅ | ✅ | ✅ | ✅ | 4 | 4 | 0 | 404407 | 404407 |
| 13 | ✅ | ✅ | ✅ | ✅ | 4 | 4 | 0 | 404407 | 404407 |
| 14 | ✅ | ✅ | ✅ | ✅ | 4 | 4 | 0 | 404407 | 404407 |
| 15 | ✅ | ✅ | ✅ | ✅ | 4 | 4 | 0 | 404407 | 404407 |
| 16 | ✅ | ✅ | ✅ | ✅ | 6 | 6 | 0 | 404407 | 404407 |
| 17 | ✅ | ✅ | ✅ | ✅ | 8 | 8 | 0 | 404407 | 404407 |
| 18 | ✅ | ✅ | ✅ | ✅ | 12 | 12 | 0 | 404407 | 404407 |

Ảnh mẫu:
- z12: `biglot/qhpk-large-z12.png` md5 `671da5c3453daa9df96d37717c0e6ad0`
- z14: `biglot/qhpk-large-z14.png` md5 `072ee45c95ea6aec0d5c28fc879d8bfb`
- z16: `biglot/qhpk-large-z16.png` md5 `5f11d582c39250be00fe7c949f9ccf5c`
- z18: `biglot/qhpk-large-z18.png` md5 `0dcd0119662c3868134a7f14e2ad81a1`

## GT25 — đường dài qua nhiều tile (Kinh thành)

- Lô id: `b:dothi`
- Source: `qhc-roads-25`
- Area/len props: **2536** m (chiều dài viewport) · loai: dothi
- Center: `[107.57945860023884,16.469401740175094]`
- Kết quả: **PASS**

| z | a fill | b mép | c viền | d diện tích | pieces | hl | edgeHits | props m² | popup m² |
|---|:---:|:---:|:---:|:---:|------:|---:|---------:|---------:|---------:|
| 12 | ✅ | N/A | ✅ | N/A | 112 | 112 | 0 | 0 | — |
| 13 | ✅ | N/A | ✅ | N/A | 114 | 76 | 0 | 0 | — |
| 14 | ✅ | N/A | ✅ | N/A | 51 | 34 | 0 | 0 | — |
| 15 | ✅ | N/A | ✅ | N/A | 33 | 22 | 0 | 0 | — |
| 16 | ✅ | N/A | ✅ | N/A | 15 | 10 | 0 | 0 | — |

Ảnh mẫu:
- z13: `biglot/gt25-long-road-z13.png` md5 `ec619689215693f98be316f37dcd567a`
- z15: `biglot/gt25-long-road-z15.png` md5 `f9f08a81913c28151ce64df20e82e8aa`

## Tổng: PASS
