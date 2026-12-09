# Kiểm kê loại đất chưa ánh xạ TT16 (B8)

Ngày: 2026-12-09

Quét thuộc tính từ (1) `data/chuyen-nganh/*/sdd/**/chuc-nang-su-dung-dat.{geojson,zip}` (DBF khi thiếu GeoJSON), (2) attrs `l`/`n` trên `public/data/{qhc10-tiles,qhpk-pilot,qhct-tiles}/*.pmtiles` cho đồ án chưa có GeoJSON. Lô **chưa có** `landPatternKey` → đang rơi màu «Đất khác» `#94a3b8` (hoặc nhóm `LAND_RULES` nếu khớp regex nhóm). **Không** đổi code ánh xạ trong PR này.

## Tóm tắt

| Chỉ số | Giá trị |
| --- | ---: |
| Đồ án quét | 159 |
| Lô quét | 75314 |
| Lô đã có khóa TT16 | 67123 |
| Lô chưa ánh xạ TT16 | 8191 |
| Số mã/tên gốc chưa ánh xạ | **83** |
| Đề xuất «chắc» | **8** |
| Đề xuất «có thể» | 22 |
| «không rõ» / cần xác nhận | 53 |
| Rơi đúng xám Đất khác #94a3b8 | 83 |

## Bảng (sắp theo số lô giảm dần)

| # | Tên loại đất (đồ án) | Số lô | Số đồ án | Đồ án (top) | Đề xuất TT16 | Chắc chắn | Lý do |
| ---: | --- | ---: | ---: | --- | --- | --- | --- |
| 1 | Chưa xác định | 4482 | 5 | qhc-xa-quang-an-70f4db91 (1597), qhc-xa-huong-son-442d7813 (1277), qhc-xa-huong-phu-5508dd54 (1063), qhc-xa-thuong-lo-2f562f5b (541)… +1 | — cần anh xác nhận | không rõ | Cố ý trống / lớp CAD–ranh / mã số gisHue / nhiễu layer — cần anh xác nhận, không đoán |
| 2 | Đất khác | 1533 | 14 | qhc-xa-huong-huu-cb7f4149 (1252), qhct-khu-dan-cu-dich-vu-khu-cong-nghiep-phong-dien-70c66d19 (190), qhc-do-an-quy-hoach-chung-xay-dung-xa-huong-xuan-ce7747f1 (46), qhc-do-thi-phong-dien-den-nam-2030-tam-nhin-den-nam-2045-5727c5b3 (10)… +10 | — cần anh xác nhận | không rõ | Cố ý trống / lớp CAD–ranh / mã số gisHue / nhiễu layer — cần anh xác nhận, không đoán |
| 3 | QH-QHC Quảng Phú | 646 | 1 | qhc-quang-phu-9156e437 (646) | — cần anh xác nhận | không rõ | Cố ý trống / lớp CAD–ranh / mã số gisHue / nhiễu layer — cần anh xác nhận, không đoán |
| 4 | (trống) | 326 | 9 | qhc-xa-thuong-long-3f2c4da4 (272), qhct-nha-may-nuoc-phong-thu-phuong-phong-thu-9525e490 (18), qhc-khu-cong-nghiep-phong-dien-f997bd2c (12), qhpk-an-tay-6d71f2e1 (10)… +5 | — cần anh xác nhận | không rõ | Cố ý trống / lớp CAD–ranh / mã số gisHue / nhiễu layer — cần anh xác nhận, không đoán |
| 5 | QH-QHPK Phú Mậu - Phú Thanh - Phú Dương | 291 | 1 | qhpk-phu-mau-phu-thanh-phu-duong-79657619 (291) | — cần anh xác nhận | không rõ | Cố ý trống / lớp CAD–ranh / mã số gisHue / nhiễu layer — cần anh xác nhận, không đoán |
| 6 | QH-QHPK Phong An (Định hướng thành lập phường) | 155 | 1 | qhpk-phong-an-dinh-huong-thanh-lap-phuong-cc7a72ac (155) | — cần anh xác nhận | không rõ | Cố ý trống / lớp CAD–ranh / mã số gisHue / nhiễu layer — cần anh xác nhận, không đoán |
| 7 | QH-QHPK Hương Chữ | 67 | 1 | qhpk-huong-chu-f46c7752 (67) | — cần anh xác nhận | không rõ | Cố ý trống / lớp CAD–ranh / mã số gisHue / nhiễu layer — cần anh xác nhận, không đoán |
| 8 | QH-QHPK Hương Văn | 56 | 1 | qhpk-huong-van-3bf10273 (56) | — cần anh xác nhận | không rõ | Cố ý trống / lớp CAD–ranh / mã số gisHue / nhiễu layer — cần anh xác nhận, không đoán |
| 9 | QH-QHPK Hương Vân | 49 | 1 | qhpk-huong-van-89c88354 (49) | — cần anh xác nhận | không rõ | Cố ý trống / lớp CAD–ranh / mã số gisHue / nhiễu layer — cần anh xác nhận, không đoán |
| 10 | QH-QHPK Hương Toàn | 44 | 1 | qhpk-huong-toan-55617930 (44) | — cần anh xác nhận | không rõ | Cố ý trống / lớp CAD–ranh / mã số gisHue / nhiễu layer — cần anh xác nhận, không đoán |
| 11 | Đất năng lượng | 41 | 1 | qhc-do-thi-phong-dien-den-nam-2030-tam-nhin-den-nam-2045-5727c5b3 (41) | `HTK` (Hạ tầng kỹ thuật khác) | có thể | Gợi ý đất năng lượng / điện lực → HTK |
| 12 | Khác | 41 | 3 | qhpk-huong-vinh-b96cb01b (29), qhpk-dieu-chinh-quy-hoach-phan-khu-khu-vuc-phuong-huong-so-v-e6020b93 (11), qhct-xay-dung-khu-vuc-huong-long-af939c14 (1) | — cần anh xác nhận | không rõ | Cố ý trống / lớp CAD–ranh / mã số gisHue / nhiễu layer — cần anh xác nhận, không đoán |
| 13 | [loaidat=49] | 36 | 1 | qhct-khu-nha-o-xa-hoi-xa-phong-hien-52254bb4 (36) | — cần anh xác nhận | không rõ | Cố ý trống / lớp CAD–ranh / mã số gisHue / nhiễu layer — cần anh xác nhận, không đoán |
| 14 | Đường dạo nội bộ | 36 | 1 | qhct-diem-du-lich-sinh-thai-thuong-nguon-o-lau-ham-heo-xa-ph-896cde07 (36) | `GT` (Đường giao thông) | có thể | Gợi ý đường dạo / nội bộ → GT |
| 15 | QH-QHPK D, Đô thị mới An Vân Dương | 36 | 1 | qhpk-d-do-thi-moi-an-van-duong-44e6f969 (36) | — cần anh xác nhận | không rõ | Cố ý trống / lớp CAD–ranh / mã số gisHue / nhiễu layer — cần anh xác nhận, không đoán |
| 16 | Đất khai khoáng | 33 | 1 | qhc-do-thi-phong-dien-den-nam-2030-tam-nhin-den-nam-2045-5727c5b3 (33) | `SX-VL` (Khai thác khoáng sản, VLXD) | chắc | Khai khoáng → SX-VL |
| 17 | Đất xây dựng công trình chính | 26 | 1 | qhct-nha-may-nuoc-phong-thu-phuong-phong-thu-9525e490 (26) | — cần anh xác nhận | không rõ | Không khớp cụm từ rõ — cần anh xác nhận |
| 18 | nen | 22 | 1 | qhpk-an-tay-6d71f2e1 (22) | — cần anh xác nhận | không rõ | Cố ý trống / lớp CAD–ranh / mã số gisHue / nhiễu layer — cần anh xác nhận, không đoán |
| 19 | Đất xây dựng các chức năng khác | 17 | 2 | qhc-xa-quang-an-70f4db91 (15), qhc-xa-thuong-lo-2f562f5b (2) | — cần anh xác nhận | không rõ | Cố ý trống / lớp CAD–ranh / mã số gisHue / nhiễu layer — cần anh xác nhận, không đoán |
| 20 | [loaidat=26] | 16 | 5 | qhct-1-500-diem-dan-cu-nong-thon-khu-vuc-dong-quang-loi-540cbdc1 (8), qhct-khu-nha-o-xa-hoi-xa-phong-hien-52254bb4 (4), qhct-khu-do-thi-thi-tran-phong-dien-bd3c0d5a (2), qhct-khu-vuc-cong-chao-phia-bac-tinh-thua-thien-hue-8a7a1597 (1)… +1 | — cần anh xác nhận | không rõ | Cố ý trống / lớp CAD–ranh / mã số gisHue / nhiễu layer — cần anh xác nhận, không đoán |
| 21 | Đất đơn vị ở | 14 | 1 | qhpk-kim-long-b479902d (14) | `C-DVO` (Đơn vị ở) | chắc | Đất đơn vị ở → C-DVO (TT16 Mục 02) |
| 22 | QH-QHPK Điều chỉnh Quy hoạch phân khu xây dựng Khu công nghi | 14 | 1 | qhpk-dieu-chinh-quy-hoach-phan-khu-xay-dung-khu-cong-nghiep-6ab36a63 (14) | — cần anh xác nhận | không rõ | Cố ý trống / lớp CAD–ranh / mã số gisHue / nhiễu layer — cần anh xác nhận, không đoán |
| 23 | Đất XD nhà máy, xí nghiệp | 12 | 1 | qhpk-xay-dung-khu-cong-nghiep-so-02-03-tai-khu-kinh-te-chan-819fb047 (12) | `SX-CN` (Sản xuất công nghiệp, kho bãi) | chắc | Nhà máy / xí nghiệp → SX-CN |
| 24 | nha-dt | 12 | 1 | qhpk-an-tay-6d71f2e1 (12) | — cần anh xác nhận | không rõ | Không khớp cụm từ rõ — cần anh xác nhận |
| 25 | vien-sdd | 12 | 1 | qhpk-an-tay-6d71f2e1 (12) | — cần anh xác nhận | không rõ | Không khớp cụm từ rõ — cần anh xác nhận |
| 26 | QH-QHPK Thủy Xuân | 11 | 1 | qhpk-thuy-xuan-38831d2c (11) | — cần anh xác nhận | không rõ | Cố ý trống / lớp CAD–ranh / mã số gisHue / nhiễu layer — cần anh xác nhận, không đoán |
| 27 | QH-QHPK Hương Xuân | 10 | 1 | qhpk-huong-xuan-c682ec7d (10) | — cần anh xác nhận | không rõ | Cố ý trống / lớp CAD–ranh / mã số gisHue / nhiễu layer — cần anh xác nhận, không đoán |
| 28 | [loaidat=37] | 9 | 1 | qhct-1-500-diem-dan-cu-nong-thon-khu-vuc-dong-quang-loi-540cbdc1 (9) | — cần anh xác nhận | không rõ | Cố ý trống / lớp CAD–ranh / mã số gisHue / nhiễu layer — cần anh xác nhận, không đoán |
| 29 | Đất điều hành | 8 | 2 | qhct-khu-du-lich-sinh-thai-bai-chuoi-8eac5e9e (4), qhct-xay-dung-khu-du-lich-sinh-thai-bai-chuoi-9595d752 (4) | `CQ` (Cơ quan, trụ sở) | có thể | Gợi ý cơ quan / điều hành → CQ |
| 30 | Đất xây dựng công trình | 7 | 1 | qhct-khu-bao-ton-lang-van-hoa-truyen-thong-dan-toc-co-tu-xa-30db64f8 (7) | — cần anh xác nhận | không rõ | Không khớp cụm từ rõ — cần anh xác nhận |
| 31 | Level 30 | 7 | 1 | qhpk-an-tay-6d71f2e1 (7) | — cần anh xác nhận | không rõ | Cố ý trống / lớp CAD–ranh / mã số gisHue / nhiễu layer — cần anh xác nhận, không đoán |
| 32 | QH-QHPK Điều chỉnh Quy hoạch Phân khu Xây dựng Cảng Chân Mây | 7 | 1 | qhpk-dieu-chinh-quy-hoach-phan-khu-xay-dung-cang-chan-may-xa-f0b20f4f (7) | — cần anh xác nhận | không rõ | Cố ý trống / lớp CAD–ranh / mã số gisHue / nhiễu layer — cần anh xác nhận, không đoán |
| 33 | Bungalow 01 tầng | 6 | 1 | qhct-diem-dich-vu-thon-tan-thanh-xa-quang-cong-3fa26a86 (6) | `DL` (Khu dịch vụ du lịch) | có thể | Gợi ý du lịch / bungalow → DL |
| 34 | QH-QHPK Khu đô thị ven biển Thuận An | 6 | 1 | qhpk-khu-do-thi-ven-bien-thuan-an-a3b72c3e (6) | — cần anh xác nhận | không rõ | Cố ý trống / lớp CAD–ranh / mã số gisHue / nhiễu layer — cần anh xác nhận, không đoán |
| 35 | Đất lâm viên cảnh quan | 5 | 1 | qhp-1-557fea01 (5) | `CX-CD` (Cây xanh chuyên dụng) | có thể | Gợi ý lâm viên / vườn thực vật / vườn ươm → CX-CD |
| 36 | Đất nhà kho, nhà xưởng | 5 | 1 | qhct-khu-vuc-ben-so-1-cang-chan-may-e7095bcf (5) | `SX-CN` (Sản xuất công nghiệp, kho bãi) | chắc | Nhà kho / nhà xưởng → SX-CN (cùng họ kho bãi) |
| 37 | HG - khu bao ton thien nhien | 5 | 1 | qhpk-an-tay-6d71f2e1 (5) | `RPH` (Rừng phòng hộ) | có thể | Gợi ý rừng / bảo tồn — có thể RPH hoặc RDD |
| 38 | CUA | 4 | 1 | qhpk-an-tay-6d71f2e1 (4) | — cần anh xác nhận | không rõ | Cố ý trống / lớp CAD–ranh / mã số gisHue / nhiễu layer — cần anh xác nhận, không đoán |
| 39 | Đất bãi container và bãi chứa hàng | 4 | 1 | qhct-khu-vuc-ben-so-1-cang-chan-may-e7095bcf (4) | `SX-CN` (Sản xuất công nghiệp, kho bãi) | chắc | Bãi container / chứa hàng → SX-CN |
| 40 | Đất nhà xưởng | 4 | 1 | qhct-cum-cong-nghiep-huong-phu-xa-huong-phu-b628c276 (4) | `SX-CN` (Sản xuất công nghiệp, kho bãi) | chắc | Nhà kho / nhà xưởng → SX-CN (cùng họ kho bãi) |
| 41 | QH-QHPK Thủy Biều | 4 | 1 | qhpk-thuy-bieu-3c2fbc98 (4) | — cần anh xác nhận | không rõ | Cố ý trống / lớp CAD–ranh / mã số gisHue / nhiễu layer — cần anh xác nhận, không đoán |
| 42 | Đất công trình | 3 | 1 | qhct-khu-nuoi-tom-sieu-tham-canh-ung-dung-cong-nghe-cao-tai-7db58940 (3) | — cần anh xác nhận | không rõ | Không khớp cụm từ rõ — cần anh xác nhận |
| 43 | Đất công trình đê | 3 | 1 | qhpk-dieu-chinh-quy-hoach-phan-khu-xay-dung-cang-chan-may-xa-f0b20f4f (3) | `HTK` (Hạ tầng kỹ thuật khác) | có thể | Gợi ý đê / kè → HTK |
| 44 | ĐẤT KHÁC | 3 | 2 | qhpk-tt-phong-dien-phong-thu-dinh-huong-thanh-lap-phuong-f058bfe9 (2), qhpk-quy-hoach-phan-khu-khu-vuc-phong-hoa-dinh-huong-thanh-l-2c3fe249 (1) | — cần anh xác nhận | không rõ | Cố ý trống / lớp CAD–ranh / mã số gisHue / nhiễu layer — cần anh xác nhận, không đoán |
| 45 | Đất khách sạn cao tầng | 3 | 1 | qhp-1-557fea01 (3) | `DL` (Khu dịch vụ du lịch) | có thể | Gợi ý khách sạn → DL |
| 46 | Đất khu công nghệ cao | 3 | 1 | qhc-trung-tam (3) | `SX-CN` (Sản xuất công nghiệp, kho bãi) | có thể | Gợi ý khu công nghệ cao → SX-CN (hoặc DT-NC nếu thiên nghiên cứu) |
| 47 | Đất Ki-ốt | 3 | 1 | qhct-du-an-khu-cho-thuong-mai-va-ben-xe-trung-tam-thi-tran-k-c109624f (3) | `9-TM` (Khu dịch vụ (chợ, TTTM)) | có thể | Gợi ý thương mại / ki-ốt / kinh doanh → 9-TM |
| 48 | Đất nhà xưởng hiện trạng | 3 | 1 | qhct-cum-cong-nghiep-huong-phu-xa-huong-phu-b628c276 (3) | `SX-CN` (Sản xuất công nghiệp, kho bãi) | chắc | Nhà kho / nhà xưởng → SX-CN (cùng họ kho bãi) |
| 49 | Đất nuôi thả động vật hoang dã | 3 | 1 | qhpk-bao-tang-thien-nhien-phong-dien-d8e2a402 (3) | `TS` (Nuôi trồng thủy sản) | có thể | Gợi ý nuôi thả động vật — gần TS / có thể RDD nếu bảo tồn |
| 50 | Đất rừng dẻ bảo tồn | 3 | 1 | qhp-1-557fea01 (3) | `RPH` (Rừng phòng hộ) | có thể | Gợi ý rừng / bảo tồn — có thể RPH hoặc RDD |
| 51 | Đất vườn thực vật | 3 | 1 | qhpk-bao-tang-thien-nhien-phong-dien-d8e2a402 (3) | `CX-CD` (Cây xanh chuyên dụng) | có thể | Gợi ý lâm viên / vườn thực vật / vườn ươm → CX-CD |
| 52 | Đất xây dựng chức năng khác | 3 | 1 | qhc-xa-huong-phu-5508dd54 (3) | — cần anh xác nhận | không rõ | Cố ý trống / lớp CAD–ranh / mã số gisHue / nhiễu layer — cần anh xác nhận, không đoán |
| 53 | vien | 3 | 1 | qhpk-an-tay-6d71f2e1 (3) | — cần anh xác nhận | không rõ | Cố ý trống / lớp CAD–ranh / mã số gisHue / nhiễu layer — cần anh xác nhận, không đoán |
| 54 | [loaidat=29] | 2 | 1 | qhct-diem-thuong-mai-dich-vu-khu-vuc-nuoc-nong-thanh-tan-0c456afa (2) | — cần anh xác nhận | không rõ | Cố ý trống / lớp CAD–ranh / mã số gisHue / nhiễu layer — cần anh xác nhận, không đoán |
| 55 | Đất chưa xác định | 2 | 1 | qhpk-do-thi-vinh-thanh-va-vung-phu-can-5e9961cc (2) | — cần anh xác nhận | không rõ | Cố ý trống / lớp CAD–ranh / mã số gisHue / nhiễu layer — cần anh xác nhận, không đoán |
| 56 | Đất rừng tự nhiên | 2 | 1 | qhct-diem-du-lich-sinh-thai-thuong-nguon-o-lau-ham-heo-xa-ph-896cde07 (2) | `RPH` (Rừng phòng hộ) | có thể | Gợi ý rừng / bảo tồn — có thể RPH hoặc RDD |
| 57 | Đất trung tâm lưu trữ mẫu vật quốc gia và hệ thống thiết bị | 2 | 1 | qhpk-bao-tang-thien-nhien-phong-dien-d8e2a402 (2) | — cần anh xác nhận | không rõ | Không khớp cụm từ rõ — cần anh xác nhận |
| 58 | hat | 2 | 1 | qhpk-an-tay-6d71f2e1 (2) | — cần anh xác nhận | không rõ | Cố ý trống / lớp CAD–ranh / mã số gisHue / nhiễu layer — cần anh xác nhận, không đoán |
| 59 | RANH QH | 2 | 1 | qhpk-an-tay-6d71f2e1 (2) | — cần anh xác nhận | không rõ | Cố ý trống / lớp CAD–ranh / mã số gisHue / nhiễu layer — cần anh xác nhận, không đoán |
| 60 | [loaidat=13] | 1 | 1 | qhct-dieu-chinh-cuc-bo-khu-van-hoa-the-thao-huyen-phong-dien-e3bedef1 (1) | — cần anh xác nhận | không rõ | Cố ý trống / lớp CAD–ranh / mã số gisHue / nhiễu layer — cần anh xác nhận, không đoán |
| 61 | Bãi số 01 | 1 | 1 | qhct-ti-le-1-500-du-an-dau-tu-xay-dung-ben-so-2-cang-chan-ma-c6864d9b (1) | — cần anh xác nhận | không rõ | Không khớp cụm từ rõ — cần anh xác nhận |
| 62 | Bãi số 2 | 1 | 1 | qhct-ti-le-1-500-du-an-dau-tu-xay-dung-ben-so-2-cang-chan-ma-c6864d9b (1) | — cần anh xác nhận | không rõ | Không khớp cụm từ rõ — cần anh xác nhận |
| 63 | Bến cập tàu | 1 | 1 | qhct-ti-le-1-500-du-an-dau-tu-xay-dung-ben-so-2-cang-chan-ma-c6864d9b (1) | `HTK` (Hạ tầng kỹ thuật khác) | có thể | Gợi ý hạ tầng / cầu cảng / bến tàu → HTK |
| 64 | c | 1 | 1 | qhct-khu-do-thi-moi-dong-nam-thuy-an-b942153f (1) | — cần anh xác nhận | không rõ | Cố ý trống / lớp CAD–ranh / mã số gisHue / nhiễu layer — cần anh xác nhận, không đoán |
| 65 | Đất cầu cảng | 1 | 1 | qhct-khu-vuc-ben-so-1-cang-chan-may-e7095bcf (1) | `HTK` (Hạ tầng kỹ thuật khác) | có thể | Gợi ý hạ tầng / cầu cảng / bến tàu → HTK |
| 66 | Đất câu lạc bộ | 1 | 1 | qhct-diem-du-lich-sinh-thai-thuong-nguon-o-lau-ham-heo-xa-ph-896cde07 (1) | `8-VH` (Văn hóa) | có thể | Gợi ý câu lạc bộ → 8-VH (có thể TDTT tùy công năng) |
| 67 | Đất công trình khác | 1 | 1 | qhpk-vy-da-1b5f0ef9 (1) | — cần anh xác nhận | không rõ | Không khớp cụm từ rõ — cần anh xác nhận |
| 68 | Đất dữ kiến xây dựng bến cập tàu mới | 1 | 1 | qhpk-kdt-sinh-thai-va-nghi-duong-ven-bien-tai-xa-vinh-hai-va-b22e2941 (1) | `HTK` (Hạ tầng kỹ thuật khác) | có thể | Gợi ý hạ tầng / cầu cảng / bến tàu → HTK |
| 69 | Đất đơn vị ở - Đất nhóm ở hiện hữu, cải tạo | 1 | 1 | qhpk-huong-vinh-b96cb01b (1) | `C-DVO` (Đơn vị ở) | chắc | Đất đơn vị ở → C-DVO (TT16 Mục 02) |
| 70 | Đất kè đá | 1 | 1 | qhpk-kdt-sinh-thai-va-nghi-duong-ven-bien-tai-xa-vinh-hai-va-b22e2941 (1) | `HTK` (Hạ tầng kỹ thuật khác) | có thể | Gợi ý đê / kè → HTK |
| 71 | Đất khu kinh doanh ngoài trời | 1 | 1 | qhct-du-an-khu-cho-thuong-mai-va-ben-xe-trung-tam-thi-tran-k-c109624f (1) | `9-TM` (Khu dịch vụ (chợ, TTTM)) | có thể | Gợi ý thương mại / ki-ốt / kinh doanh → 9-TM |
| 72 | Đất khu vực thiết lập ô đinh vị | 1 | 1 | qhpk-bao-tang-thien-nhien-phong-dien-d8e2a402 (1) | — cần anh xác nhận | không rõ | Không khớp cụm từ rõ — cần anh xác nhận |
| 73 | Đất xây dựng công trình nhà điều hành | 1 | 1 | qhct-du-an-nha-may-san-xuat-cao-su-chiu-luc-chat-luong-cao-k-ec9b64a9 (1) | `CQ` (Cơ quan, trụ sở) | có thể | Gợi ý cơ quan / điều hành → CQ |
| 74 | huegroup | 1 | 1 | qhpk-an-tay-6d71f2e1 (1) | — cần anh xác nhận | không rõ | Cố ý trống / lớp CAD–ranh / mã số gisHue / nhiễu layer — cần anh xác nhận, không đoán |
| 75 | kt | 1 | 1 | qhpk-an-tay-6d71f2e1 (1) | — cần anh xác nhận | không rõ | Cố ý trống / lớp CAD–ranh / mã số gisHue / nhiễu layer — cần anh xác nhận, không đoán |
| 76 | nen hien trang an tay | 1 | 1 | qhpk-an-tay-6d71f2e1 (1) | — cần anh xác nhận | không rõ | Không khớp cụm từ rõ — cần anh xác nhận |
| 77 | nenantaymoi | 1 | 1 | qhpk-an-tay-6d71f2e1 (1) | — cần anh xác nhận | không rõ | Không khớp cụm từ rõ — cần anh xác nhận |
| 78 | NETMANH | 1 | 1 | qhpk-an-tay-6d71f2e1 (1) | — cần anh xác nhận | không rõ | Cố ý trống / lớp CAD–ranh / mã số gisHue / nhiễu layer — cần anh xác nhận, không đoán |
| 79 | nha-tam | 1 | 1 | qhpk-an-tay-6d71f2e1 (1) | — cần anh xác nhận | không rõ | Không khớp cụm từ rõ — cần anh xác nhận |
| 80 | QH-QHPK Xây dựng Khu trung tâm tiếp vận hàng hóa và thương m | 1 | 1 | qhpk-xay-dung-khu-trung-tam-tiep-van-hang-hoa-va-thuong-mai-ad90e300 (1) | — cần anh xác nhận | không rõ | Cố ý trống / lớp CAD–ranh / mã số gisHue / nhiễu layer — cần anh xác nhận, không đoán |
| 81 | RANH GIOI | 1 | 1 | qhpk-an-tay-6d71f2e1 (1) | — cần anh xác nhận | không rõ | Cố ý trống / lớp CAD–ranh / mã số gisHue / nhiễu layer — cần anh xác nhận, không đoán |
| 82 | T-Vong tron | 1 | 1 | qhpk-an-tay-6d71f2e1 (1) | — cần anh xác nhận | không rõ | Không khớp cụm từ rõ — cần anh xác nhận |
| 83 | vuonuom | 1 | 1 | qhpk-an-tay-6d71f2e1 (1) | `CX-CD` (Cây xanh chuyên dụng) | có thể | Gợi ý lâm viên / vườn thực vật / vườn ươm → CX-CD |

## Top 15 theo số lô

| Tên | Lô | Đề xuất | Chắc chắn |
| --- | ---: | --- | --- |
| Chưa xác định | 4482 | — | không rõ |
| Đất khác | 1533 | — | không rõ |
| QH-QHC Quảng Phú | 646 | — | không rõ |
| (trống) | 326 | — | không rõ |
| QH-QHPK Phú Mậu - Phú Thanh - Phú Dương | 291 | — | không rõ |
| QH-QHPK Phong An (Định hướng thành lập phường) | 155 | — | không rõ |
| QH-QHPK Hương Chữ | 67 | — | không rõ |
| QH-QHPK Hương Văn | 56 | — | không rõ |
| QH-QHPK Hương Vân | 49 | — | không rõ |
| QH-QHPK Hương Toàn | 44 | — | không rõ |
| Đất năng lượng | 41 | HTK | có thể |
| Khác | 41 | — | không rõ |
| [loaidat=49] | 36 | — | không rõ |
| Đường dạo nội bộ | 36 | GT | có thể |
| QH-QHPK D, Đô thị mới An Vân Dương | 36 | — | không rõ |

## Nguồn chức năng thật

Điều tra follow-up (script `scripts/probe-landtype-source-fields.mjs`, máy `docs/landtype-source-probe.json`): **không đổi ánh xạ màu / dữ liệu**. Chỉ trả lời: còn trường nào khác mang chức năng không, hay nguồn trống / cần lấy lại.

### 1) Lớp `QH-QHC …` / `QH-QHPK …` (tên đồ án làm loại đất)

| Nhóm | Số lô (audit) | Nguồn đã mở | Trường có trên tile / file | Kết luận |
| --- | ---: | --- | --- | --- |
| QH-QHC Quảng Phú | 646 | chỉ PMTiles (`l,n,k,ph,s,g,i`) | `l`/`n` = tên đồ án + `#id`; không GeoJSON/DBF gốc trên máy | **Không sửa được** bằng đọc trường khác — cần tải lại nguồn gisHue/CAD (chức năng thật) hoặc anh xác nhận bỏ tô |
| QH-QHPK Phú Mậu – Phú Thanh – Phú Dương | 291 | chỉ PMTiles | như trên; vài lô `n` khớp nhầm regex TT16 (không phải chức năng) | **Không sửa được** từ attrs hiện có — cần nguồn gốc |
| QH-QHPK Phong An | 155 | chỉ PMTiles | như trên | **Không sửa được** |
| QH-QHPK Hương Chữ / Văn / Vân / Toàn / Xuân / Thủy Xuân / Thủy Biều / An Vân Dương / Phú Bài… | ~400 cộng dồn | chỉ PMTiles | như trên | **Không sửa được** |
| Lớp `QH-DAT_*` (ví dụ `QH-DAT_NN_Nongnghiep`, `QH-DAT_HTKT_DuongGT`) | vài chục | PMTiles + `cad-layer-names.json` | Đây là mã CAD chuẩn, `landPatternKey` đã nhận | Không thuộc nhóm «tên đồ án»; đã/ có thể tô đúng — không phải lỗ hổng B8 |

**Tóm lại nhóm 1 (~1 480 lô tên đồ án):** không có trường `chucnang` / `ma_dat` / label khác trên PMTiles; file nguồn chữ không nằm trong repo/cache máy này → **cần số hóa lại / import lại**, không map mù từ tên `QH-QHPK…`.

### 2) «Chưa xác định» / «(trống)» / «Đất khác»

| Nhóm | Số lô | Nguồn | Trường liên quan | Kết luận |
| --- | ---: | --- | --- | --- |
| Chưa xác định (5 QHC xã: Quảng An, Hương Sơn, Hương Phú, Thượng Lộ, + tile) | 4482 | chủ yếu PMTiles; thiếu GeoJSON gốc trên máy cho Quảng An / Hương Sơn / Hương Phú / Thượng Lộ | Tile: `l`=`n`=`Chưa xác định` | **Nguồn trên tile đã trống chức năng**; không còn trường khác. Cần GeoJSON gốc hoặc anh xác nhận |
| (trống) — Thượng Long | ~272 trên file | GeoJSON `chuc-nang-su-dung-dat.geojson` | Không `chucnangsudungdat` / `loaidat` chữ; chỉ id, toạ độ, diện tích… | **Nguồn thật sự trống** — không sửa bằng trường khác |
| Đất khác — Hương Hữu | 1252 | GeoJSON đủ | `chucnangsudungdat`=`Đất khác` (1252); `loaidat`=`30` (1252); không `kyhieulodat` / `autocad_la` / `ghichu` chữ chức năng | **Nguồn ghi đúng «Đất khác»** — không có trường chữ khác để suy chức năng; `loaidat=30` **không** dùng được như `LAND_CODES` QHC 1/25.000 (xem mục 3) |
| Đất khác — Thượng Long | 3 | GeoJSON | giống Hương Hữu (`Đất khác` + `loaidat=30`) | như trên |

**Tóm lại nhóm 2 (~6 300 lô):** không cứu được bằng đổi trường đọc — hoặc thiếu file gốc, hoặc GIS đã ghi «Đất khác»/trống.

### 3) Mã số `[loaidat=N]` (49 / 26 / 37 / …)

Tra trong repo:

| Nơi | Có bảng `loaidat` số → tên? |
| --- | --- |
| `scripts/gishue-import.mjs` | Không — chỉ lọc lớp sử dụng đất theo tên layer |
| `public/js/qh756LandNames.js` | Mã chữ (LUA, ODT…) — **không** phải số 26/49 |
| `public/js/qhc2045.js` → `LAND_CODES` | Có số 2…41 nhưng là **chú giải gServer QHC 1/25.000 (map 21817)**, không phải từ điển chung mọi đồ án QHCT/QHC xã |

Đối chiếu thực tế trên GeoJSON QHCT (cùng mã số, khác nghĩa theo đồ án):

| `loaidat` | Phong Hiền (QHCT) | Nước Nóng / Hương Hữu / khác | `LAND_CODES` (QHC 1/25k) |
| ---: | --- | --- | --- |
| 26 | «Bãi xe» (34) hoặc trống (4) | «Đất giao thông» (nhiều đồ án) | C-RSX «rừng sản xuất» — **lệch** |
| 30 | «Đất văn hóa» (2) | «Đất khác» (Hương Hữu 1252) | C-SS sông/suối — **lệch** |
| 49 | trống chức năng (38); 2 lô có `kyhieulodat=VH-1` | — | **không có** trong bảng |
| 37 | — | Đông Quảng Lợi: trống chức năng; `kyhieu` A1/A2… (mã lô, không phải loại đất) | **không có** |
| 13 | — | VHTT Phong Điền: trống; 1 lô `TN2` | C-YT — **không chắc** áp cho QHCT |

**Kết luận nhóm 3:** không có từ điển gisHue `loaidat` số ổn định trong repo. **Không** được gán theo `LAND_CODES` QHC 1/25k. Khi thiếu `chucnangsudungdat`: gần như không sửa được (trừ vài lô có `kyhieulodat` đọc được, ví dụ `VH-1` → có thể `8-VH`, quy mô vài lô). Cần chú giải từng mapid gisHue hoặc số hóa lại chữ chức năng.

### Tổng hợp: nhóm nào «sửa được»?

| Cách | Số lô ước lượng | Việc tiếp theo |
| --- | ---: | --- |
| Đọc trường khác trên dữ liệu sẵn có | **≈ 0** (ngoài vài `kyhieulodat` lẻ) | Không mở PR mapping từ trường phụ |
| Tải lại GeoJSON/CAD gốc (nhóm QH-* + QHC xã thiếu file) | ~1 480 (QH-*) + ~4 480 (Chưa xác định thiếu nguồn) | Import / pipeline nguồn |
| Anh xác nhận hoặc chấp nhận xám | «Đất khác» / trống / `loaidat` không chú giải (~1 800+) | Giữ `#94a3b8` hoặc tô tay |

## Quyết định owner (2026-12-09) — danh sách chờ xác nhận

PR mapping (`cursor/landtype-tt16-mapping`) đã nhận **29 alias** owner duyệt (không gồm **HG bảo tồn**). Các mục còn lại **không map mù**; giữ hiển thị như hiện nay, thống kê gom «Chưa xác định loại đất (cần xử lý)», theo dõi ở `public/data/landtype-pending.json` (kèm mapid/linkGis catalog).

### Đã duyệt alias TT16 (29) — không cần xác nhận thêm

Đất khai khoáng → SX-VL · Đất đơn vị ở / nhóm ở hiện hữu cải tạo → C-DVO · Đất XD nhà máy/xí nghiệp · nhà kho/xưởng · xưởng hiện trạng · bãi container → SX-CN · Đất năng lượng · công trình đê · cầu cảng · bến cập tàu · kè đá · dữ kiến bến cập tàu → HTK · Đường dạo nội bộ → GT · Đất điều hành · nhà điều hành → CQ · Bungalow · khách sạn cao tầng → DL · Lâm viên · vườn thực vật · vuonuom → CX-CD · Ki-ốt · khu kinh doanh ngoài trời → 9-TM · Nuôi thả ĐV hoang dã → TS · Rừng dẻ bảo tồn · rừng tự nhiên → RPH · Câu lạc bộ → 8-VH · Khu công nghệ cao → SX-CN.

### Chờ xác nhận / tra lại gisHue (không đoán)

| Nhóm | Ví dụ | Hướng xử lý |
| --- | --- | --- |
| Trống chức năng | Chưa xác định (~4482), (trống) | Tra `linkGis`/mapid từng đồ án (vd Quảng An **20788**); **không** tải lại trong PR mapping |
| Tên đồ án làm lớp | QH-QHC… / QH-QHPK… (~1 480+) | Import lại chức năng từ gisHue (`chucnangsudungdat`) |
| Mã số | `[loaidat=49|26|37|…]` | Chú giải theo **từng mapid** — không dùng `LAND_CODES` QHC 1/25k |
| HG bảo tồn | `HG - khu bao ton thien nhien` | Owner chưa duyệt alias — giữ pending |
| Tên mơ hồ | Đất xây dựng các chức năng khác · Đất xây dựng công trình( chính) · Khác · nen / nha-dt / Level 30… | Xác nhận tay hoặc tra gisHue |
| «Đất khác» nguồn thật | ~1536 lô | **Không** vào pending; thống kê giữ nhóm «Đất khác» |

Nguồn quan trọng nhất theo chủ dự án: **LINK GIS / mapid** trong catalog (`chuyen-nganh/schemes.json`, sổ tay). `scripts/gishue-import.mjs` lấy thuộc tính qua `propsOf` (giữ cột hàng): ưu tiên `chucnangsudungdat`, rồi `loaidat` chữ, `kyhieulodat`. **Chưa gọi gisHue** trong lần chạy audit/mapping này.

## Ghi chú

- Ưu tiên GeoJSON/DBF; PMTiles chỉ bổ sung đồ án thiếu nguồn chữ. Backlog B8 ước ~95 mã trên pipeline normalize đầy đủ.
- `docs/plan-land-label-audit.json` là audit lớp CAD pilot (tên lớp DXF), bổ sung chứ không thay bảng này.
- File máy: `docs/landtype-unmapped-audit.json`; probe nguồn: `docs/landtype-source-probe.json`.
- Theo dõi sau mapping: `public/data/landtype-pending.json` (PR mapping).

