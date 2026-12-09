# MapLibre — hoa văn TT16 trục B

Đối chiếu từng loại đất có hoa văn với mẫu Thông tư 16/QHPK và pipeline Leaflet (`hatchTileCanvas` / `TILES` trong `tt16Symbols.js`). Không đoán màu hay hướng ngoài nguồn đó.

## Quy ước hiển thị (MapLibre)

| Mục | Giá trị |
|-----|---------|
| Engine | `?engine=maplibre` (Leaflet vẫn mặc định) |
| Module | `public/js/maplibre/tt16PatternsGl.js` (hook mỏng `tt16Images.js` → `planning.js`) |
| Zoom hoa văn | ≥ `TT16_PATTERN_ZOOM` (16) — dưới đó tô đặc màu ký hiệu |
| Nền lô có pattern | Lớp GL `*-white` (`#ffffee`); `fill-opacity` = `LOT_FILL_FULL × slider` (cùng lô trơn / Leaflet `lotFillAlpha`). |
| Nét | Đúng màu TT16 (`tt16HatchColor` / ACI); opacity nét = 1 (không theo slider nền); không halo |
| Opacity mặc định | Slider MapLibre 0 → chỉ nét hoa văn; kéo lên → nền trắng đặc dần (`LOT_FILL_FULL × slider`) |
| Sprite | `fill-pattern` + `addImage` **pixelRatio 2**; `hatchTileCanvas` nền **alpha=0** (không nướng trắng vào ảnh) |
| Filter lớp `pat-*` | Bắt buộc `loai_dat`/`l` = khóa loại đất; `applyAllFilters` phải giữ filter này (không chỉ `bi_thay_the`) |
| Hướng | Giữ nguyên ô TILES — **không xoay thêm**. Đất hỗn hợp `C_HH` / `O-HH` = nét **dọc** (transpose trong TILES vì bản trích PDF Mục 02 từng bị ngang) |
| Giao thông | Không gắn pattern (`GT` / `C-GTDT` / …) — giống Leaflet |

## Bảng đối chiếu

Nguồn hướng: đo nét trong ô `TILES` (`patternDominantAxis`). Cột «kỳ vọng» chỉ khi có trong `TT16_PATTERN_AXIS` (đã đối chiếu Phụ lục).

| Loại đất | Hoa văn (TILES) | Hướng | Màu nét | Nền | Đạt? |
|----------|-----------------|-------|---------|-----|------|
| `1-CV` Cây xanh sử dụng công cộng | `CayxanhCC` | chấm/ô | `#66cc00` | `#ffffff` | đạt |
| `2-BDX` Đất bãi đỗ xe | `Baidoxe` | ngang | `#4d4d99` | `#ffffff` | đạt |
| `3-MN` Trường mầm non | `Truonghoc` | ngang | `#ff8f70` | `#ffffff` | đạt |
| `4-TH` Trường tiểu học | `Truonghoc` | ngang | `#e25b48` | `#ffffff` | đạt |
| `5-THCS` Trường THCS | `Truonghoc` | ngang | `#994c4c` | `#ffffff` | đạt |
| `6-THPT` Trường THPT | `THPT` | ngang | `#992600` | `#ffffff` | đạt |
| `7-YT` Y tế | `Yte` | dọc | `#ff00bf` | `#ffffff` | đạt |
| `8-VH` Văn hóa | `Vanhoa` | chéo | `#cc667f` | `#ffffff` | đạt |
| `TDTT` Thể dục thể thao | `TDTT` | chéo | `#009900` | `#ffffff` | đạt |
| `9-TM` Khu dịch vụ (chợ, TTTM) | `Dichvu` | dọc | `#cc0000` | `#ffffff` | đạt |
| `12-CSD` Cơ sở nhà đất chưa sử dụng | `Chuasudung` | ngang | `#f08c00` | `#ffffff` | đạt |
| `O-NO` Nhóm nhà ở | `Nhomnhao` | dọc (kỳ vọng dọc) | `#cc9900` | `#ffffff` | đạt |
| `O-HH` Hỗn hợp nhóm nhà ở và dịch vụ | `C_HH` | dọc (kỳ vọng dọc) | `#cc3200` | `#ffffff` | đạt |
| `O-LX` Làng xóm, dân cư nông thôn | `Langxom` | chéo (kỳ vọng chéo) | `#7f7f40` | `#ffffff` | đạt |
| `CX-HC` Cây xanh sử dụng hạn chế | `C_CXHC` | chéo | `#009900` | `#ffffff` | đạt |
| `CX-CD` Cây xanh chuyên dụng | `Cayxanhchuyendung` | chấm/ô | `#007f5f` | `#ffffff` | đạt |
| `SX-CN` Sản xuất công nghiệp, kho bãi | `Congnghiep` | chéo | `#6600cc` | `#ffffff` | đạt |
| `SX-VL` Khai thác khoáng sản, VLXD | `Vatlieu` | chéo | `#4d4d99` | `#ffffff` | đạt |
| `CC-DV` Công cộng - dịch vụ | `DVCC` | dọc (kỳ vọng mixed) | `#ff0000` | `#ffffff` | đạt |
| `DT-NC` Đào tạo, nghiên cứu | `DaotaoNC` | chéo | `#007399` | `#ffffff` | đạt |
| `CQ` Cơ quan, trụ sở | `Coquan` | ngang | `#994c00` | `#ffffff` | đạt |
| `DL` Khu dịch vụ du lịch | `Dulich` | chéo | `#ff00ff` | `#ffffff` | đạt |
| `DT-TG` Di tích, tôn giáo | `C_DTTG` | dọc | `#7f0000` | `#ffffff` | đạt |
| `AN` An ninh | `C_AN` | chéo | `#739900` | `#ffffff` | đạt |
| `QP` Quốc phòng | `Quocphong` | chéo | `#394c26` | `#ffffff` | đạt |
| `NTR` Nghĩa trang | `Nghiatrang` | dọc | `#5b5b5b` | `#ffffff` | đạt |
| `HTK` Hạ tầng kỹ thuật khác | `Hatangkhac` | chéo | `#39264c` | `#ffffff` | đạt |
| `NN` Sản xuất nông nghiệp | `Nongnghiep` | chấm/ô | `#00ff00` | `#ffffff` | đạt |
| `RDD` Rừng đặc dụng | `Rungdacdung` | chéo | `#00394c` | `#ffffff` | đạt |
| `RPH` Rừng phòng hộ | `Rungphongho` | chéo | `#264c43` | `#ffffff` | đạt |
| `RSX` Rừng sản xuất | `Rungsanxuat` | chéo | `#3f7f4f` | `#ffffff` | đạt |
| `TS` Nuôi trồng thủy sản | `Thuysan` | ngang | `#007fff` | `#ffffff` | đạt |
| `HO` Hồ, ao, đầm | `Honuoc` | chấm/ô | `#004c99` | `#ffffff` | đạt |
| `SS` Sông, suối, kênh, rạch | `Songsuoi` | ngang | `#0066cc` | `#ffffff` | đạt |
| `MNB` Mặt nước ven biển | `Matnuocbien` | ngang | `#0066cc` | `#ffffff` | đạt |
| `DCS` Đất chưa sử dụng | `Chuasudung` | ngang | `#c0c0c0` | `#ffffff` | đạt |
| `C-DVO` Đơn vị ở | `C_DVO` | dọc (kỳ vọng dọc) | `#ff7f00` | `#ffffff` | đạt |
| `C-HH` Hỗn hợp (đơn vị ở và dịch vụ công cộng đô thị) | `C_HH` | dọc (kỳ vọng dọc) | `#cc3200` | `#ffffff` | đạt |
| `C-DVCC` Dịch vụ - công cộng đô thị | `C_DVCC` | dọc (kỳ vọng mixed) | `#ff0000` | `#ffffff` | đạt |
| `C-CQDT` Cơ quan, trụ sở đô thị | `C_CQDT` | ngang | `#994c00` | `#ffffff` | đạt |
| `C-CXDT` Cây xanh sử dụng công cộng đô thị | `C_CXDT` | dọc | `#66cc00` | `#ffffff` | đạt |
| `C-HTDT` Hạ tầng kỹ thuật khác cấp đô thị | `C_HTDT` | ngang | `#734c99` | `#ffffff` | đạt |
| `C-CN` Sản xuất công nghiệp, kho tàng | `C_CN` | chéo | `#6600cc` | `#ffffff` | đạt |
| `C-DT` Trung tâm đào tạo, nghiên cứu | `C_DT` | chéo | `#007399` | `#ffffff` | đạt |
| `C-CQ` Cơ quan, trụ sở ngoài đô thị | `C_CQ` | chéo | `#7f5f00` | `#ffffff` | đạt |
| `C-DL` Dịch vụ, du lịch | `C_DL` | chéo | `#ff00ff` | `#ffffff` | đạt |
| `C-YT` Trung tâm y tế | `C_YT` | dọc | `#ff00bf` | `#ffffff` | đạt |
| `C-VHTT` Trung tâm văn hóa, thể dục thể thao | `TDTT` | chéo | `#009900` | `#ffffff` | đạt |
| `C-CXHC` Cây xanh sử dụng hạn chế | `C_CXHC` | chéo | `#009900` | `#ffffff` | đạt |
| `C-CXCD` Cây xanh chuyên dụng | `C_CXCD` | chéo | `#007f5f` | `#ffffff` | đạt |
| `C-DTTG` Di tích, tôn giáo | `C_DTTG` | dọc | `#7f0000` | `#ffffff` | đạt |
| `C-DCNT` Điểm dân cư nông thôn | `C_DCNT` | chéo (kỳ vọng chéo) | `#7f7f40` | `#ffffff` | đạt |
| `C-AN` An ninh | `C_AN` | chéo | `#739900` | `#ffffff` | đạt |
| `C-QP` Quốc phòng | `C_QP` | chéo | `#394c26` | `#ffffff` | đạt |
| `C-HTNG` Hạ tầng kỹ thuật khác ngoài đô thị | `C_HTNG` | chéo | `#39264c` | `#ffffff` | đạt |
| `C-NN` Sản xuất nông nghiệp | `C_NN` | chéo | `#00ff00` | `#ffffff` | đạt |
| `C-RDD` Rừng đặc dụng | `C_RDD` | chéo | `#00394c` | `#ffffff` | đạt |
| `C-RPH` Rừng phòng hộ | `C_RPH` | chéo | `#264c43` | `#ffffff` | đạt |
| `C-RSX` Rừng sản xuất | `C_RSX` | chéo | `#3f7f4f` | `#ffffff` | đạt |
| `C-TS` Nuôi trồng thủy sản | `C_TS` | ngang | `#007fff` | `#ffffff` | đạt |
| `C-CSD` Chưa sử dụng | `C_CSD` | ngang | `#c0c0c0` | `#ffffff` | đạt |
| `C-HO` Hồ, ao, đầm | `C_HO` | ngang | `#004c99` | `#ffffff` | đạt |
| `C-SS` Sông, suối, kênh, rạch | `C_SS` | ngang | `#0066cc` | `#ffffff` | đạt |
| `C-MNB` Mặt nước ven biển | `C_MNB` | ngang | `#0066cc` | `#ffffff` | đạt |
| `T-LK` Nhà ở liền kề | `Nhomnhao` | dọc (kỳ vọng dọc) | `#cc6600` | `#ffffff` | đạt |
| `T-BT` Nhà ở biệt thự | `Nhaobietthu` | dọc | `#7f7f00` | `#ffffff` | đạt |
| `T-CC` Nhà ở chung cư | `Honhop` | dọc (kỳ vọng dọc) | `#ffbf00` | `#ffffff` | đạt |
| `T-CCHH` Nhà chung cư hỗn hợp | `Honhop` | dọc (kỳ vọng dọc) | `#997300` | `#ffffff` | đạt |
| `T-NT` Nhà ở nông thôn | `Langxom` | chéo (kỳ vọng chéo) | `#7f7f40` | `#ffffff` | đạt |
| `T-VH` Văn hóa | `Vanhoa` | chéo | `#cc667f` | `#ffffff` | đạt |
| `T-YT` Y tế | `Yte` | dọc | `#ff00bf` | `#ffffff` | đạt |
| `T-TH` Trường THCS, tiểu học, mầm non | `Truonghoc` | ngang | `#994c4c` | `#ffffff` | đạt |
| `T-THPT` Trường THPT | `THPT` | ngang | `#992600` | `#ffffff` | đạt |
| `T-TDTT` Thể dục thể thao | `TDTT` | chéo | `#009900` | `#ffffff` | đạt |
| `T-CXCC` Cây xanh công cộng | `CayxanhCC` | chấm/ô | `#66cc00` | `#ffffff` | đạt |
| `T-TM` Thương mại dịch vụ | `Anninh` | chéo | `#cc0000` | `#ffffff` | đạt |
| `T-CN` Công nghiệp, TTCN, kho tàng | `Congnghiep` | chéo | `#6600cc` | `#ffffff` | đạt |
| `T-DT` Đào tạo, nghiên cứu | `DaotaoNC` | chéo | `#007399` | `#ffffff` | đạt |
| `T-CQ` Cơ quan, trụ sở | `Coquan` | ngang | `#994c00` | `#ffffff` | đạt |
| `T-DV` Dịch vụ | `Dichvu` | dọc | `#cc0000` | `#ffffff` | đạt |
| `T-DL` Du lịch | `Dulich` | chéo | `#ff00ff` | `#ffffff` | đạt |
| `T-DTTG` Di tích, tôn giáo | `C_DTTG` | dọc | `#7f0000` | `#ffffff` | đạt |
| `T-CXHC` Cây xanh sử dụng hạn chế | `C_CXHC` | chéo | `#009900` | `#ffffff` | đạt |
| `T-CXCD` Cây xanh chuyên dụng | `Cayxanhchuyendung` | chấm/ô | `#007f5f` | `#ffffff` | đạt |
| `T-AN` An ninh | `C_AN` | chéo | `#739900` | `#ffffff` | đạt |
| `T-QP` Quốc phòng | `Quocphong` | chéo | `#394c26` | `#ffffff` | đạt |
| `T-BDX` Bãi đỗ xe | `Baidoxe` | ngang | `#848484` | `#ffffff` | đạt |
| `T-NTR` Nghĩa trang | `Nghiatrang` | dọc | `#5b5b5b` | `#ffffff` | đạt |
| `T-HTK` Hạ tầng kỹ thuật khác | `Hatangkhac` | chéo | `#39264c` | `#ffffff` | đạt |
| `T-NN` Nông nghiệp | `Nongnghiep` | chấm/ô | `#00ff00` | `#ffffff` | đạt |
| `T-RDD` Rừng đặc dụng | `Rungdacdung` | chéo | `#00394c` | `#ffffff` | đạt |
| `T-RPH` Rừng phòng hộ | `Rungphongho` | chéo | `#264c43` | `#ffffff` | đạt |
| `T-RSX` Rừng sản xuất | `Rungsanxuat` | chéo | `#3f7f4f` | `#ffffff` | đạt |
| `T-TS` Nuôi trồng thủy sản | `Thuysan` | ngang | `#007fff` | `#ffffff` | đạt |
| `T-CSD` Chưa sử dụng | `Chuasudung` | ngang | `#c0c0c0` | `#ffffff` | đạt |
| `T-HO` Hồ, ao, đầm | `Honuoc` | chấm/ô | `#004c99` | `#ffffff` | đạt |
| `T-SS` Sông, suối, kênh, rạch | `Songsuoi` | ngang | `#0066cc` | `#ffffff` | đạt |
| `T-MNB` Mặt nước ven biển | `Matnuocbien` | ngang | `#0066cc` | `#ffffff` | đạt |

**Tổng:** 98 loại · đạt 98 · lệch 0.

## Ảnh kiểm chứng

Cùng khung Leaflet ↔ MapLibre, đóng Giới thiệu, opacity 100%, tắt GBA/3D:

- `docs/screenshots/maplibre-tt16/` — `pair-*-z17.png` / crop; `proof-white-ono-gap.png`
- Script: `node artifacts/shot-maplibre-tt16-pattern.mjs http://127.0.0.1:8792`
- Soak: `node artifacts/soak-maplibre-tt16.mjs` — heap phút 2→5 ≤ ~20%
- Unit: `node scripts/test-maplibre-tt16-patterns.mjs`

## Kiểm thử

- Parity: `node scripts/parity/run-parity.mjs --base=http://127.0.0.1:8792 --engines=maplibre --require-engine`
- Outlines: `npm run test:qhc-outlines`
