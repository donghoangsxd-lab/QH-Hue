# Ma trận zoom lô lớn (QHC10 + QHPK)

Base: `https://cursor-gt25-qhc-tile-clip-2eb4-qh-hue.donghoangsxd.workers.dev`
At: 2026-12-11T03:27:35.665Z

Tiêu chí: **(a)** fill liền / có mảnh; **(b)** không nét thẳng mép tile trên viền chọn cùng id; **(c)** viền chọn bao trọn; **(d)** diện tích ≈ props (`dien_tich_m2`).

Phạm vi z = `sourceMaxZoom` của nguồn PMTiles (QHC10: 8–16; QHPK: 11–18). Lớp MapLibre dùng maxzoom exclusive cao hơn để overzoom.

## QHC 1/10.000 — mặt nước sông Hương (Thuận Hóa/Vỹ Dạ)

- Lô id: `qhc-trung-tam_TT-5686`
- Source: `plan-qhc_10000`
- Area props: **369660.88** m² · loai: C-SS
- Center: `[107.59160360321403,16.470740237368158]`
- Kết quả: **PASS**

| z | a fill | b mép | c viền | d diện tích | pieces | hl | edgeHits | props m² | popup m² |
|---|:---:|:---:|:---:|:---:|------:|---:|---------:|---------:|---------:|
| 8 | ✅ | ✅ | ✅ | ✅ | 0 | 0 | 0 | 369661 | — |
| 9 | ✅ | ✅ | ✅ | ✅ | 0 | 0 | 0 | 369661 | — |
| 10 | ✅ | ✅ | ✅ | ✅ | 2 | 1 | 0 | 369661 | — |
| 11 | ✅ | ✅ | ✅ | ✅ | 2 | 1 | 0 | 369661 | — |
| 12 | ✅ | ✅ | ✅ | ✅ | 2 | 1 | 0 | 369661 | — |
| 13 | ✅ | ✅ | ✅ | ✅ | 2 | 1 | 0 | 369661 | — |
| 14 | ✅ | ✅ | ✅ | ✅ | 2 | 1 | 0 | 369661 | — |
| 15 | ✅ | ✅ | ✅ | ✅ | 3 | 3 | 0 | 369661 | — |
| 16 | ✅ | ✅ | ✅ | ✅ | 5 | 5 | 0 | 369661 | — |

Ảnh mẫu:
- z8: `biglot/qhc10-huong-river-z8.png` md5 `d6e0f6144790005f12e515c8d92aa86c`
- z10: `biglot/qhc10-huong-river-z10.png` md5 `e2379175c40ab6b33e284602c3d69a7d`
- z12: `biglot/qhc10-huong-river-z12.png` md5 `6cd64464c3a7c7d6839cd901b5710f77`
- z14: `biglot/qhc10-huong-river-z14.png` md5 `95ffec4053aa41e6a5722e7fd859861a`
- z16: `biglot/qhc10-huong-river-z16.png` md5 `f8ea714e068b1ab0aefe795c56040edc`

## QHPK 1/2.000 — lô lớn (Kinh thành / trung tâm)

- Lô id: `qhpk-kinh-thanh-hue-ed57054e_QH-694`
- Source: `plan-qhpk_2000`
- Area props: **404407.4** m² · loai: DT-TG
- Center: `[107.5780205659559,16.46990436285363]`
- Kết quả: **PASS**

| z | a fill | b mép | c viền | d diện tích | pieces | hl | edgeHits | props m² | popup m² |
|---|:---:|:---:|:---:|:---:|------:|---:|---------:|---------:|---------:|
| 11 | ✅ | ✅ | ✅ | ✅ | 4 | 4 | 0 | 404407 | — |
| 12 | ✅ | ✅ | ✅ | ✅ | 4 | 4 | 0 | 404407 | — |
| 13 | ✅ | ✅ | ✅ | ✅ | 4 | 4 | 0 | 404407 | — |
| 14 | ✅ | ✅ | ✅ | ✅ | 4 | 4 | 0 | 404407 | — |
| 15 | ✅ | ✅ | ✅ | ✅ | 4 | 4 | 0 | 404407 | — |
| 16 | ✅ | ✅ | ✅ | ✅ | 6 | 6 | 0 | 404407 | — |
| 17 | ✅ | ✅ | ✅ | ✅ | 8 | 8 | 0 | 404407 | — |
| 18 | ✅ | ✅ | ✅ | ✅ | 12 | 12 | 0 | 404407 | — |

Ảnh mẫu:
- z12: `biglot/qhpk-large-z12.png` md5 `e1a2bfe2b47dbd6963a38c4228bb0347`
- z14: `biglot/qhpk-large-z14.png` md5 `072ee45c95ea6aec0d5c28fc879d8bfb`
- z16: `biglot/qhpk-large-z16.png` md5 `5f11d582c39250be00fe7c949f9ccf5c`
- z18: `biglot/qhpk-large-z18.png` md5 `0dcd0119662c3868134a7f14e2ad81a1`

## Tổng: PASS
