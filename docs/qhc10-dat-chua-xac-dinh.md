# QHC 1/10.000 cấp xã — loại đất chưa xác định (tô xám)

Ngày thống kê: 2026-12-07 (nhánh PR #252, sau alias). Nguồn: GeoJSON `data/chuyen-nganh/*/sdd/**` (bỏ hiện trạng) + đối chiếu thuộc tính `l`/`n` trên `public/data/qhc10-tiles/*.pmtiles`. Không in hình học.

- Tổng lô QH quét: **19.342**
- Lô xám (không khớp TT16/alias hiện tại): **6.092** (31.5%)
- Trong đó xếp «Chưa xác định» / trống / Đất khác / tên không map: **6.092** (khớp quy mô ~6084 trên tập QHC10 rộng hơn khi gộp thêm đồ án không-xa).

## Trường thuộc tính thực có (có giá trị) liên quan loại đất

| Trường | Số feature có giá trị |
| --- | ---: |
| `loaidat` | 15.130 |
| `chucnangsudungdat` | 15.128 |
| `autocad_la` | 321 |
| `autocad_li` | 320 |
| `malopdoituong` | 313 |
| `kyhieulodat` | 154 |
| `ghichu` | 51 |

Các trường khác thường gặp nhưng không dùng làm loại đất: `malienket`, `madoituong`, `trangthai`, `dientich`, `tangcao`, `danso`, `xdaidien`, `ydaidien`, `trangthaiquyhoach`, `objectid`, `hesosudungdat`, `matdoxaydung`.

## 1) Gom theo giá trị gốc gây xám

| Tên loại đất gốc | Số lô | Diện tích (ha) | Các xã xuất hiện | Gợi ý nhóm TT16 |
| --- | ---: | ---: | --- | --- |
| (trống) | 4211 | 4.558,76 | huong-loc, huong-phu, huong-son, quang-an, thuong-long | — |
| Đất khác | 1858 | 10.524,45 | do-an-quy-hoach-chung-xay-dung-xa-huong-xuan, huong-huu, huong-loc, khe-tre, thuong-lo, thuong-long, thuong-quang, tt-phu-loc | — |
| Đất xây dựng các chức năng khác | 17 | 8,84 | quang-an, thuong-lo | (không rõ — tránh đoán) |
| Đất xây dựng chức năng khác | 3 | 1,81 | huong-phu | (không rõ — tránh đoán) |
| [loaidat=4] | 2 | 20,78 | thuong-quang | — |
| [loaidat=56] | 1 | 0,93 | quang-an | — |

## 2) Nhóm trống hoàn toàn và «Đất khác»

### 2a. Trống (không có chức năng chữ / loaidat chữ / layer DXF dùng được)

| Xã (slug) | Số lô | Diện tích (ha) |
| --- | ---: | ---: |
| quang-an | 1597 | 19,66 |
| huong-son | 1277 | 2.072,55 |
| huong-phu | 1063 | 2.462,99 |
| thuong-long | 272 | 4,41 |
| huong-loc | 3 | 0,09 |
| thuong-quang | 2 | 20,78 |
| **Tổng** | **4214** | **4.580,47** |

Trường land-ish còn giá trị trên lô trống (top):

- `loaidat=4` × 2
- `loaidat=56` × 1

Tiền tố ký hiệu lô (`kyhieulodat`…) trên lô trống:
(không có)

### 2b. «Đất khác» (chucnangsudungdat / nhãn gốc)

| Xã (slug) | Số lô | Diện tích (ha) |
| --- | ---: | ---: |
| huong-huu | 1252 | 8.731,17 |
| thuong-lo | 541 | 1.385,61 |
| do-an-quy-hoach-chung-xay-dung-xa-huong-xuan | 46 | 281,93 |
| tt-phu-loc | 9 | 58,08 |
| huong-loc | 3 | 3,34 |
| thuong-long | 3 | 5,21 |
| khe-tre | 2 | 0,25 |
| thuong-quang | 2 | 58,85 |
| **Tổng** | **1858** | **10.524,45** |

Trường land-ish còn giá trị trên «Đất khác» (top):
- `chucnangsudungdat=Đất khác` × 1858
- `loaidat=30` × 1858

Tiền tố ký hiệu lô trên «Đất khác»:
(không có)

## 3) Theo xã

| Xã | Tổng lô | Lô xám | % xám | Top 5 tên gây xám |
| --- | ---: | ---: | ---: | --- |
| huong-son | 1920 | 1277 | 66.5% | (trống) (1277) |
| huong-phu | 1787 | 1066 | 59.7% | (trống) (1063); Đất xây dựng chức năng khác (3) |
| quang-an | 3514 | 1612 | 45.9% | (trống) (1596); Đất xây dựng các chức năng khác (15); [loaidat=56] (1) |
| thuong-lo | 1673 | 543 | 32.5% | Đất khác (541); Đất xây dựng các chức năng khác (2) |
| thuong-long | 1027 | 275 | 26.8% | (trống) (272); Đất khác (3) |
| huong-huu | 4743 | 1252 | 26.4% | Đất khác (1252) |
| do-an-quy-hoach-chung-xay-dung-xa-huong-xuan | 1179 | 46 | 3.9% | Đất khác (46) |
| khe-tre | 158 | 2 | 1.3% | Đất khác (2) |
| huong-loc | 478 | 6 | 1.3% | Đất khác (3); (trống) (3) |
| tt-phu-loc | 1467 | 9 | 0.6% | Đất khác (9) |
| thuong-quang | 756 | 4 | 0.5% | [loaidat=4] (2); Đất khác (2) |
| do-thi-moi-vinh-hung | 321 | 0 | 0.0% | — |
| vinh-xuan | 319 | 0 | 0.0% | — |

## Đối chiếu PMTiles (mẫu ô z14)

| Slug | Lô xám trong mẫu | Top `l` trên tile |
| --- | ---: | --- |
| qhc-do-an-quy-hoach-chung-xay-dung-xa-huong-xuan-ce7747f1 | 51 | Đất khác×51 |
| qhc-khe-tre-4a4803cd | 2 | Đất khác×2 |
| qhc-tt-phu-loc-19e96a86 | 15 | Đất khác×15 |
| qhc-xa-huong-huu-cb7f4149 | 1354 | Chưa xác định×1354 |
| qhc-xa-huong-loc-1487608f | 3 | Chưa xác định×3 |
| qhc-xa-huong-phu-5508dd54 | 677 | Chưa xác định×674; Đất xây dựng chức năng khác×3 |
| qhc-xa-huong-son-442d7813 | 1324 | Chưa xác định×1324 |
| qhc-xa-quang-an-70f4db91 | 1679 | Chưa xác định×1664; Đất xây dựng các chức năng khác×15 |
| qhc-xa-thuong-lo-2f562f5b | 353 | Chưa xác định×352; Đất xây dựng các chức năng khác×1 |
| qhc-xa-thuong-long-3f2c4da4 | 280 | Chưa xác định×280 |
| qhc-xa-thuong-quang-6d7401ee | 8 | Chưa xác định×8 |

## Ghi chú

- Diện tích: ưu tiên `dientich` (m² → ha); thiếu thì `turf.area` (không ghi toạ độ).
- Gợi ý TT16 chỉ mang tính tham khảo cho chủ sở hữu dữ liệu; **không** tự gắn vào code trong báo cáo này.
- Lớp hiện trạng gisHue không nằm trong PMTiles QH (giữ quy tắc HT tách file).
