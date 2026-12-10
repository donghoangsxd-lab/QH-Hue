# Tra loại đất từ gisHue (lô chưa xác định)

Sinh: `2026-12-10T03:55:54.045Z`. Đầu vào: `landtype-pending.json` (PR #312). Cache thô ngoài repo (không commit).

Transport: Edge `--dump-dom` (metadata); `python scripts/gishue-http.py` (geodatas fields).
Khớp: id → ký hiệu → không gian (pip / near ≤ 80 m). Id trống loại đất thì rơi xuống bước sau.

## Tóm tắt

- Tổng pending: **6534**
- Cần tra (có mapid): **5635** lô / 40 đồ án
- Tra được: **2976** (= id 0 + ký hiệu 0 + pip 7 + near 2969)
- Vẫn thiếu: **3558** (cần tra = tra được + thiếu)
- Không mapid: 6 đồ án (899 lô)
- Lỗi gisHue: 9

## Theo đồ án

| Đồ án | mapid | Cần tra | Tra được | Thiếu | id/ký hiệu/pip/near | Lỗi | Loại đất gisHue (mẫu) |
|---|---:|---:|---:|---:|---|---|---|
| `qhc-xa-quang-an-70f4db91` | 20788 | 1612 | 1514 | 98 | 0+0/0/0/1514 |  | Đất ở hiện trạng (489); Đất trồng lúa (409); Đất mặt nước (267); Đất nuôi thủy sản (191); Đất ở mới (182) |
| `qhc-xa-huong-son-442d7813` | 20802 | 1277 | 597 | 680 | 0+0/0/0/597 |  | Đất trồng trọt khác (235); Đất trồng lúa (95); Đất nuôi trồng thủy sản (77); Đất ở (76); Đất chưa sử dụng (59) |
| `qhc-xa-huong-phu-5508dd54` | 20801 | 1066 | 540 | 526 | 0+0/0/0/540 |  | Đất trồng trọt khác (273); Đất ở (183); Đất rừng sản xuất (122); Đất sông ngòi, kênh rạch, mặt nước chuyên dùng (33); Đất công trình công cộng (22) |
| `qhc-quang-phu-9156e437` | — | 646 | 0 | 646 | 0+0/0/0/0 | không có mapid trong catalog | — |
| `qhc-xa-thuong-lo-2f562f5b` | 20804 | 543 | 0 | 543 | 0+0/0/0/0 | không có lô pending local/gisHue | — |
| `qhpk-phu-mau-phu-thanh-phu-duong-79657619` | 22856 | 291 | 15 | 276 | 0+0/0/0/15 |  | Đất giao thông (106); Đất cây xanh chuyên dụng (79); Đất nhóm nhà ở (69); Đất mặt nước (53); Đất sản xuất nông nghiệp (38) |
| `qhc-xa-thuong-long-3f2c4da4` | 20797 | 272 | 160 | 112 | 0+0/0/0/160 |  | Đất trồng trọt (200); Đất ở nông thôn (171); Đất trồng lúa (145); Đất giao thông (81); Nuôi trồng thủy sản (34) |
| `qhpk-phong-an-dinh-huong-thanh-lap-phuong-cc7a72ac` | — | 155 | 0 | 155 | 0+0/0/0/0 | không có mapid trong catalog | — |
| `qhpk-khu-do-thi-sinh-thai-thanh-tien-8298ff70` | 22876 | 88 | 4 | 84 | 0+0/0/0/4 |  | Nhóm nhà ở hiện trạng (113); Cây xanh sử dụng công cộng (50); Sông, suối, kênh, rạch (48); Đường giao thông (37); Khu dịch vụ (36) |
| `qhpk-an-tay-6d71f2e1` | — | 87 | 0 | 87 | 0+0/0/0/0 | không có mapid trong catalog | — |
| `qhpk-huong-chu-f46c7752` | 22850 | 67 | 2 | 65 | 0+0/0/0/2 |  | Mặt nước hồ ao, sông suối, thủy lợi (71); Đất nhóm nhà ở hiện trạng (63); Đất sản xuất nông nghiệp (62); Đất giao thông (28); Đất cây xanh chuyên dụng (23) |
| `qhpk-huong-van-3bf10273` | 22865 | 56 | 5 | 51 | 0+0/0/0/5 |  | Đất nhóm nhà ở hiện trạng (82); Mặt nước hồ ao, sông suối, thủy lợi (78); Đất dịch vụ thương mại (59); Đất cây xanh sử dụng công cộng (53); Đất sản xuất, công nghiệp kho bãi (31) |
| `qhpk-huong-van-89c88354` | 22828 | 49 | 21 | 28 | 0+0/0/0/21 |  | Đất nhóm nhà ở hiện trạng (133); Đất giao thông (76); Đất sông, suối, kênh, rạch (50); Đất cây xanh sử dụng công cộng (46); Đất sản xuất nông nghiệp (37) |
| `qhct-nha-may-nuoc-phong-thu-phuong-phong-thu-9525e490` | 22912 | 44 | 18 | 26 | 0+0/0/0/18 |  | Đất xây dựng công trình chính (26); Đất giao thông (5); Đất cây xanh (3); Đất cây xanh hạn chế sử dụng (2); Đất bãi đổ xe (1) |
| `qhpk-huong-toan-55617930` | 22920 | 44 | 4 | 40 | 0+0/0/0/4 |  | Đất nhóm nhà ở (78); Đất mặt nước hồ ao sông suối thủy lợi (47); Đất sản xuất nông nghiệp (41); Đất cây xanh sử dụng hạn chế (31); Đất cây xanh sử dụng công cộng (29) |
| `qhct-khu-nha-o-xa-hoi-xa-phong-hien-52254bb4` | 20727 | 40 | 40 | 0 | 0+0/0/4/36 |  | Đất nhà ở xã hội (98); Bãi xe (34); Đất nhà ở thương mại (22); Đất văn hóa (2) |
| `qhpk-d-do-thi-moi-an-van-duong-44e6f969` | 22903 | 36 | 2 | 34 | 0+0/0/0/2 |  | Đất cây xanh sử dụng công cộng (33); Đất sông, suối kênh rạch (30); Đất nhóm nhà ở (22); Đất làng xóm, dân cư nông thôn (16); Đất giao thông (15) |
| `qhpk-huong-vinh-b96cb01b` | 22875 | 29 | 7 | 22 | 0+0/0/0/7 |  | Đất HTXH-Đất công viên đô thị (74); Đất đơn vị ở - Đất nhóm ở hiện hữu, cải tạo (56); Đất đơn vị ở mới-Đất nhóm ở xây dựng mới (37); Đất thương mại, dịch vụ (31); Mặt nước (23) |
| `qhct-1-500-diem-dan-cu-nong-thon-khu-vuc-dong-quang-loi-540cbdc1` | 20751 | 17 | 8 | 9 | 0+0/0/0/8 |  | Khu dân cư (3) |
| `qhpk-dieu-chinh-quy-hoach-phan-khu-xay-dung-khu-cong-nghiep-6ab36a63` | 22853 | 14 | 2 | 12 | 0+0/0/0/2 |  | Đất sản xuất công nghiệp kho bãi (28); Cây xanh chuyên dụng (15); Đất hạ tầng kỹ thuật khác (7); Khu dịch vụ (6); Đất giao thông (6) |
| `qhc-khu-cong-nghiep-phong-dien-f997bd2c` | 22880 | 12 | 8 | 4 | 0+0/0/0/8 |  | Đất cây xanh chuyên dùng (48); Đất sản xuất công nghiệp, kho bãi (46); Đất cây xanh sử dụng công cộng (25); Đất sông, suối, kênh, rạch (22); Đất hạ tầng kỹ thuật khác (8) |
| `qhpk-dieu-chinh-quy-hoach-phan-khu-khu-vuc-phuong-huong-so-v-e6020b93` | 23927 | 11 | 7 | 4 | 0+0/0/0/7 |  | Đất nhóm nhà ở (56); Đất cây xanh sử dụng công cộng (31); Đất khu dịch vụ (25); Đất bãi đổ xe (25); Đất văn hóa (20) |
| `qhpk-thuy-xuan-38831d2c` | 23923 | 11 | 0 | 11 | 0+0/0/0/0 | không có lô pending local/gisHue | — |
| `qhpk-huong-xuan-c682ec7d` | 22866 | 10 | 10 | 0 | 0+0/0/0/10 |  | Đường giao thông (187); Làng xóm, dân cư nông thôn (68); Sản xuất nông nghiệp (50); Hồ, ao, đầm (24); Cây xanh sử dụng hạn chế (24) |
| `qhct-khu-bao-ton-lang-van-hoa-truyen-thong-dan-toc-co-tu-xa-30db64f8` | 23930 | 7 | 0 | 7 | 0+0/0/0/0 | không có lô pending local/gisHue | — |
| `qhpk-dieu-chinh-quy-hoach-phan-khu-xay-dung-cang-chan-may-xa-f0b20f4f` | — | 7 | 0 | 7 | 0+0/0/0/0 | không có mapid trong catalog | — |
| `qhpk-khu-do-thi-ven-bien-thuan-an-a3b72c3e` | 22863 | 6 | 0 | 6 | 0+0/0/0/0 | không có lô pending local/gisHue | — |
| `qhc-xa-thuong-quang-6d7401ee` | 20798 | 4 | 0 | 4 | 0+0/0/0/0 |  | Đất trồng trọt khác (225); Đất ở nông thôn (159); Đất trồng lúa (118); Mặt nước (65); Đất nuôi trồng thủy sản (62) |
| `qhpk-thuy-bieu-3c2fbc98` | 20719 | 4 | 0 | 4 | 0+0/0/0/0 | không có lô pending local/gisHue | — |
| `qhc-xa-huong-loc-1487608f` | 20799 | 3 | 2 | 1 | 0+0/0/0/2 |  | Đất ở nông thôn hiện trạng (151); Đất trồng trọt khác (121); Đất rừng (69); Mặt nước (31); Cây xanh công viên, TDTT (21) |
| `qhct-khu-nuoi-tom-sieu-tham-canh-ung-dung-cong-nghe-cao-tai-7db58940` | 23924 | 3 | 0 | 3 | 0+0/0/0/0 | không có lô pending local/gisHue | — |
| `qhpk-bao-tang-thien-nhien-phong-dien-d8e2a402` | — | 3 | 0 | 3 | 0+0/0/0/0 | không có mapid trong catalog | — |
| `qhc-chan-may-lang-co-a44cfad0` | 23935 | 2 | 0 | 2 | 0+0/0/0/0 |  | Cây xanh chuyên dụng (280); Sông suối kênh rạch (123); Phát triển dịch vụ du lịch (98); Phát triển sản xuất công nghiệp kho tàng (67); Rừng sản xuất (64) |
| `qhct-diem-dich-vu-thon-tan-thanh-xa-quang-cong-3fa26a86` | 23934 | 2 | 2 | 0 | 0+0/0/0/2 |  | Bungalow 01 tầng (6); Biệt thự villa 02 tầng (3); Đất cây xanh (3); Đất hạ tầng kỹ thuật (2); Bãi đổ xe (1) |
| `qhct-diem-thuong-mai-dich-vu-khu-vuc-nuoc-nong-thanh-tan-0c456afa` | 20724 | 2 | 2 | 0 | 0+0/0/2/0 |  | Đất giao thông (16); Đất ở (3); Đất thương mại dịch vụ (1) |
| `qhct-khu-do-thi-thi-tran-phong-dien-bd3c0d5a` | 20723 | 2 | 2 | 0 | 0+0/0/0/2 |  | Cây xanh, công viên (19); Đất ở (12); Bãi xe (10); Đất công cộng (7); Đất ở kết hợp dịch vụ (4) |
| `qhct-ti-le-1-500-du-an-dau-tu-xay-dung-ben-so-2-cang-chan-ma-c6864d9b` | 20808 | 2 | 0 | 2 | 0+0/0/0/0 | không có lô pending local/gisHue | — |
| `qhpk-do-thi-vinh-thanh-va-vung-phu-can-5e9961cc` | 22882 | 2 | 0 | 2 | 0+0/0/0/0 | không có lô pending local/gisHue | — |
| `qhct-dieu-chinh-cuc-bo-khu-van-hoa-the-thao-huyen-phong-dien-e3bedef1` | 22891 | 1 | 1 | 0 | 0+0/0/0/1 |  | Cây xanh cảnh quan, chuyên đề (15); Đường giao thông (11); Đất cây xanh công viên_thể dục thể thao (5); Bãi xe (2); Mặt nước (2) |
| `qhct-du-an-quy-hoach-sap-xep-bo-tri-on-dinh-dan-cu-xa-huong-beeff76d` | 22867 | 1 | 1 | 0 | 0+0/0/0/1 |  | Đất cây xanh, TDTT (18); Đất HTKT khác (7); Đất giao thông (6); Đất ở (5) |
| `qhct-khu-do-thi-moi-dong-nam-thuy-an-b942153f` | 20600 | 1 | 0 | 1 | 0+0/0/0/0 | không có lô pending local/gisHue | — |
| `qhct-khu-vuc-cong-chao-phia-bac-tinh-thua-thien-hue-8a7a1597` | 22894 | 1 | 1 | 0 | 0+0/0/1/0 |  | Đường giao thông (49); Đất cây xanh công viên (11); Công trình dịch vụ thương mại (11); Đất rừng sản xuất (5); Đất nhà ở nông thôn (4) |
| `qhct-xay-dung-khu-vuc-huong-long-af939c14` | 19168 | 1 | 0 | 1 | 0+0/0/0/0 |  | — |
| `qhpk-khai-trien-khu-vuc-quang-truong-trung-tam-quang-truong-424d2f3f` | 20638 | 1 | 1 | 0 | 0+0/0/0/1 |  | Đất giao thông (95); Đất cây xanh cảnh quan (8); Đất cây xanh công viên_thể dục thể thao (6); Đất thương mại (5); Đất công trình sự nghiệp (2) |
| `qhpk-vy-da-1b5f0ef9` | 20605 | 1 | 0 | 1 | 0+0/0/0/0 |  | — |
| `qhpk-xay-dung-khu-trung-tam-tiep-van-hang-hoa-va-thuong-mai-ad90e300` | — | 1 | 0 | 1 | 0+0/0/0/0 | không có mapid trong catalog | — |

## Không có mapid

- `qhc-quang-phu-9156e437` — 646 lô
- `qhpk-phong-an-dinh-huong-thanh-lap-phuong-cc7a72ac` — 155 lô
- `qhpk-an-tay-6d71f2e1` — 87 lô
- `qhpk-dieu-chinh-quy-hoach-phan-khu-xay-dung-cang-chan-may-xa-f0b20f4f` — 7 lô
- `qhpk-bao-tang-thien-nhien-phong-dien-d8e2a402` — 3 lô
- `qhpk-xay-dung-khu-trung-tam-tiep-van-hang-hoa-va-thuong-mai-ad90e300` — 1 lô

## Ghi chú

- Độ tin cậy: \id\ (malienket/objectid) > \kyhieu\ (mã/ký hiệu lô) > \spatial-pip\ (điểm trong polygon) > \spatial-near\ (tâm ≤ 80 m).
- Id khớp nhưng loại đất trống thì rơi xuống ký hiệu / không gian (không khóa hàng trống).
- Không có GeoJSON/PMTiles local: lấy hàng gisHue trống loại đất trong cùng mapid làm pending.
- Một số đồ án gisHue đã gắn loại đất hết (0 hàng trống) mà không có bản local → không khớp được từng lô pending.
- Không áp dụng vào PMTiles / không ghi GCS trong bước này.
