# Tra loại đất từ gisHue (lô chưa xác định)

Sinh: `2026-12-10T06:01:15.942Z`. Đầu vào: `landtype-pending.json` (PR #312). Cache thô ngoài repo (không commit).

Transport: Edge `--dump-dom` (metadata); `python scripts/gishue-http.py` (geodatas fields).
Khớp: **chỉ spatial-pip** (tâm thửa gisHue trong polygon lô local ≥ 10 m²). Không near; không gisHue-empty.

## Tóm tắt

- Tổng pending: **6534**
- Cần tra (có mapid): **5635** lô / 40 đồ án
- Tra được (pip): **7**
- Vẫn thiếu: **6527** (cần tra = tra được + thiếu)
- Không mapid: 6 đồ án (899 lô)
- Lỗi / thiếu local: 27

## Theo đồ án

| Đồ án | mapid | Cần tra | Tra được (pip) | Thiếu | Lỗi | Loại đất điền (mẫu) |
|---|---:|---:|---:|---:|---|---|
| `qhc-xa-quang-an-70f4db91` | 20788 | 1612 | 0 | 1612 | không có lô pending local (cần polygon) | — |
| `qhc-xa-huong-son-442d7813` | 20802 | 1277 | 0 | 1277 | không có lô pending local (cần polygon) | — |
| `qhc-xa-huong-phu-5508dd54` | 20801 | 1066 | 0 | 1066 | không có lô pending local (cần polygon) | — |
| `qhc-quang-phu-9156e437` | — | 646 | 0 | 646 | không có mapid trong catalog | — |
| `qhc-xa-thuong-lo-2f562f5b` | 20804 | 543 | 0 | 543 | không có lô pending local (cần polygon) | — |
| `qhpk-phu-mau-phu-thanh-phu-duong-79657619` | 22856 | 291 | 0 | 291 | không có lô pending local (cần polygon) | — |
| `qhc-xa-thuong-long-3f2c4da4` | 20797 | 272 | 0 | 272 |  | — |
| `qhpk-phong-an-dinh-huong-thanh-lap-phuong-cc7a72ac` | — | 155 | 0 | 155 | không có mapid trong catalog | — |
| `qhpk-khu-do-thi-sinh-thai-thanh-tien-8298ff70` | 22876 | 88 | 0 | 88 | không có lô pending local (cần polygon) | — |
| `qhpk-an-tay-6d71f2e1` | — | 87 | 0 | 87 | không có mapid trong catalog | — |
| `qhpk-huong-chu-f46c7752` | 22850 | 67 | 0 | 67 | không có lô pending local (cần polygon) | — |
| `qhpk-huong-van-3bf10273` | 22865 | 56 | 0 | 56 | không có lô pending local (cần polygon) | — |
| `qhpk-huong-van-89c88354` | 22828 | 49 | 0 | 49 | không có lô pending local (cần polygon) | — |
| `qhct-nha-may-nuoc-phong-thu-phuong-phong-thu-9525e490` | 22912 | 44 | 0 | 44 |  | — |
| `qhpk-huong-toan-55617930` | 22920 | 44 | 0 | 44 | không có lô pending local (cần polygon) | — |
| `qhct-khu-nha-o-xa-hoi-xa-phong-hien-52254bb4` | 20727 | 40 | 4 | 36 |  | Bãi xe (4) |
| `qhpk-d-do-thi-moi-an-van-duong-44e6f969` | 22903 | 36 | 0 | 36 | không có lô pending local (cần polygon) | — |
| `qhpk-huong-vinh-b96cb01b` | 22875 | 29 | 0 | 29 | không có lô pending local (cần polygon) | — |
| `qhct-1-500-diem-dan-cu-nong-thon-khu-vuc-dong-quang-loi-540cbdc1` | 20751 | 17 | 0 | 17 |  | — |
| `qhpk-dieu-chinh-quy-hoach-phan-khu-xay-dung-khu-cong-nghiep-6ab36a63` | 22853 | 14 | 0 | 14 | không có lô pending local (cần polygon) | — |
| `qhc-khu-cong-nghiep-phong-dien-f997bd2c` | 22880 | 12 | 0 | 12 |  | — |
| `qhpk-dieu-chinh-quy-hoach-phan-khu-khu-vuc-phuong-huong-so-v-e6020b93` | 23927 | 11 | 0 | 11 | không có lô pending local (cần polygon) | — |
| `qhpk-thuy-xuan-38831d2c` | 23923 | 11 | 0 | 11 | không có lô pending local (cần polygon) | — |
| `qhpk-huong-xuan-c682ec7d` | 22866 | 10 | 0 | 10 | không có lô pending local (cần polygon) | — |
| `qhct-khu-bao-ton-lang-van-hoa-truyen-thong-dan-toc-co-tu-xa-30db64f8` | 23930 | 7 | 0 | 7 | không có lô pending local (cần polygon) | — |
| `qhpk-dieu-chinh-quy-hoach-phan-khu-xay-dung-cang-chan-may-xa-f0b20f4f` | — | 7 | 0 | 7 | không có mapid trong catalog | — |
| `qhpk-khu-do-thi-ven-bien-thuan-an-a3b72c3e` | 22863 | 6 | 0 | 6 | không có lô pending local (cần polygon) | — |
| `qhc-xa-thuong-quang-6d7401ee` | 20798 | 4 | 0 | 4 | không có lô pending local (cần polygon) | — |
| `qhpk-thuy-bieu-3c2fbc98` | 20719 | 4 | 0 | 4 | không có lô pending local (cần polygon) | — |
| `qhc-xa-huong-loc-1487608f` | 20799 | 3 | 0 | 3 |  | — |
| `qhct-khu-nuoi-tom-sieu-tham-canh-ung-dung-cong-nghe-cao-tai-7db58940` | 23924 | 3 | 0 | 3 | không có lô pending local (cần polygon) | — |
| `qhpk-bao-tang-thien-nhien-phong-dien-d8e2a402` | — | 3 | 0 | 3 | không có mapid trong catalog | — |
| `qhc-chan-may-lang-co-a44cfad0` | 23935 | 2 | 0 | 2 |  | — |
| `qhct-diem-dich-vu-thon-tan-thanh-xa-quang-cong-3fa26a86` | 23934 | 2 | 0 | 2 |  | — |
| `qhct-diem-thuong-mai-dich-vu-khu-vuc-nuoc-nong-thanh-tan-0c456afa` | 20724 | 2 | 2 | 0 |  | Đất giao thông (2) |
| `qhct-khu-do-thi-thi-tran-phong-dien-bd3c0d5a` | 20723 | 2 | 0 | 2 |  | — |
| `qhct-ti-le-1-500-du-an-dau-tu-xay-dung-ben-so-2-cang-chan-ma-c6864d9b` | 20808 | 2 | 0 | 2 | không có lô pending local (cần polygon) | — |
| `qhpk-do-thi-vinh-thanh-va-vung-phu-can-5e9961cc` | 22882 | 2 | 0 | 2 | không có lô pending local (cần polygon) | — |
| `qhct-dieu-chinh-cuc-bo-khu-van-hoa-the-thao-huyen-phong-dien-e3bedef1` | 22891 | 1 | 0 | 1 |  | — |
| `qhct-du-an-quy-hoach-sap-xep-bo-tri-on-dinh-dan-cu-xa-huong-beeff76d` | 22867 | 1 | 0 | 1 |  | — |
| `qhct-khu-do-thi-moi-dong-nam-thuy-an-b942153f` | 20600 | 1 | 0 | 1 | không có lô pending local (cần polygon) | — |
| `qhct-khu-vuc-cong-chao-phia-bac-tinh-thua-thien-hue-8a7a1597` | 22894 | 1 | 1 | 0 |  | Đường giao thông (1) |
| `qhct-xay-dung-khu-vuc-huong-long-af939c14` | 19168 | 1 | 0 | 1 | không có lô pending local (cần polygon) | — |
| `qhpk-khai-trien-khu-vuc-quang-truong-trung-tam-quang-truong-424d2f3f` | 20638 | 1 | 0 | 1 | không có lô pending local (cần polygon) | — |
| `qhpk-vy-da-1b5f0ef9` | 20605 | 1 | 0 | 1 | không có lô pending local (cần polygon) | — |
| `qhpk-xay-dung-khu-trung-tam-tiep-van-hang-hoa-va-thuong-mai-ad90e300` | — | 1 | 0 | 1 | không có mapid trong catalog | — |

## Không có mapid

- `qhc-quang-phu-9156e437` — 646 lô
- `qhpk-phong-an-dinh-huong-thanh-lap-phuong-cc7a72ac` — 155 lô
- `qhpk-an-tay-6d71f2e1` — 87 lô
- `qhpk-dieu-chinh-quy-hoach-phan-khu-xay-dung-cang-chan-may-xa-f0b20f4f` — 7 lô
- `qhpk-bao-tang-thien-nhien-phong-dien-d8e2a402` — 3 lô
- `qhpk-xay-dung-khu-trung-tam-tiep-van-hang-hoa-va-thuong-mai-ad90e300` — 1 lô

## Ghi chú

- Chỉ giữ khớp `spatial-pip`; bỏ `spatial-near` và nguồn `gisHue-empty` (geometry null).
- Lô < 10 m² không đưa vào fill.
- Không áp dụng PMTiles / không ghi GCS trong bước này.

