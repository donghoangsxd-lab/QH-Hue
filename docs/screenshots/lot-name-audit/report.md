# Báo cáo kiểm thử tên lô đất (lot-name-audit)

Ngày: 2026-12-13  
Nhánh: `cursor/lot-name-alias-fix-1539`  
SHELL_V: `20261213c`

---

## Tóm tắt

| Hạng mục | Trước | Sau |
|---|---|---|
| Tổng đồ án QHPK/QHCT trong tile index | 142 | 142 |
| Đồ án khớp trực tiếp slug/name trong schemes.json | 108 | 108 |
| Đồ án **được ghép alias** (tileSlug → schemeSlug) | **0** | **24** |
| Đồ án thật sự không có trong schemes.json | 34 | 10 |
| Lô lỗi tiêu đề "Lô đất ký hiệu {cả chuỗi}" | có | đã sửa |
| Chức năng SĐĐ hiện cả chuỗi tên lô | có | đã sửa |

---

## LỖI 1 — Câu copy lô thiếu cơ quan/quyết định

### Nguyên nhân

`schemeForCite` trong `lotCiteCore.js` chỉ so slug/name tường minh.  
Tile index (ví dụ `qhpkTileIndex.js`) dùng slug rút gọn:

```
qhpk-phong-an-dinh-huong-thanh-lap-phuong-cc7a72ac
```

Trong khi `schemes.json` lưu slug đầy đủ có "Khu vực":

```
qhpk-khu-vuc-phong-an-dinh-huong-thanh-lap-phuong-51480bc3
```

### Sửa

Sinh file `public/js/lotSchemeAliasMap.js` (script: `scripts/build-lot-alias-map.py`) với 24 alias được xác nhận.  
Cả `lotCiteCore.js` và `mapEngine.js` đều tra alias trước khi lookup scheme.

### Bảng alias (24 mục)

| tileSlug (rút gọn) | schemeSlug trong schemes.json | QĐ |
|---|---|---|
| `qhpk-phong-an-...-cc7a72ac` | `qhpk-khu-vuc-phong-an-...-51480bc3` | 139/QĐ-UBND |
| `qhpk-phong-hien-...-f572a061` | `qhpk-khu-vuc-phong-hien-...-598cfb3b` | 525/QĐ-UBND |
| `qhpk-tt-phong-dien-phong-thu-...-f058bfe9` | `qhpk-khu-vuc-trung-tam-phong-dien-phong-thu-...-7f55a7d8` | 522/QĐ-UBND |
| `qhpk-dien-hai-phong-hai-...-b21cbb69` | `qhpk-khu-vuc-dien-hai-phong-hai-...-e698365f` | 524/QĐ-UBND |
| `qhpk-dien-hoa-dien-loc-a53fc958` | `qhpk-khu-vuc-dien-hoa-dien-loc-...-2179b27c` | 254/QĐ-UBND |
| `qhpk-phu-thuan-0f613e35` | `qhpk-khu-vuc-phu-thuan-4b9d5a5f` | 837/QĐ-UBND |
| `qhpk-quy-hoach-phan-khu-khu-vuc-phong-hoa-...-2c3fe249` | `...-8e72fc18` | 523/QĐ-UBND |
| `qhpk-xay-dung-khu-cong-nghiep-la-son-d27596e1` | `qhpk-khu-cong-nghiep-la-son-ac1fa391` | 2806/QĐ-UBND |
| `qhpk-xay-dung-khu-du-lich-ven-bien-vinh-my-8fa50db0` | `qhpk-khu-du-lich-ven-bien-vinh-my-dcd6cfa4` | 743/QĐ-UBND |
| `qhpk-xay-dung-khu-phi-thue-quan-chan-may-25bb6d8d` | `qhpk-khu-phi-thue-quan-chan-may-86cf54e6` | 2221/QĐ-UBND |
| `qhpk-xay-dung-khu-phia-nam-truc-...-41f07169` | `qhpk-khu-phia-nam-truc-...-bdd788e3` | 2886/QĐ-UBND |
| `qhpk-xay-dung-khu-trung-tam-tiep-van-...-ad90e300` | `qhpk-khu-trung-tam-tiep-van-...-1813547b` | 405/QĐ-UBND |
| `qhpk-xay-dung-khu-cong-nghiep-so-02-03-...-819fb047` | `qhpk-khu-cong-nghiep-so-02-03-...-ad384d67` | 1972/QĐ-UBND |
| `qhpk-xay-dung-khu-du-lich-nghi-duong-va-san-gon-la-van-6cc0463a` | `qhpk-khu-du-lich-...-la-van-055fac54` | 468/QĐ-UBND |
| `qhpk-xay-dung-khu-du-lich-nghi-duong-thuong-mai-...-df29592a` | `...-08dff2d3` | 3077/QĐ-UBND |
| `qhpk-xay-dung-khu-cong-nghiep-huong-lam-...-cdbfaf10` | `qhpk-khu-cong-nghiep-huong-lam-...-197be5c8` | 2246/QĐ-UBND |
| `qhpk-xay-dung-khu-dich-vu-du-lich-phu-dien-4d7f0d27` | `qhpk-khu-dich-vu-du-lich-phu-dien-c0f059c7` | 1777/QĐ-UBND |
| `qhpk-xay-dung-khu-do-thi-du-lich-sinh-thai-bien-canh-duong-...` | `...-19ffb613` | 1258/QĐ-UBND |
| `qhpk-xay-dung-khu-du-lich-san-gon-phuong-kim-long-...-99fa8e90` | `...-31db0c10` | 3843/QĐ-UBND |
| `qhpk-xay-dung-cac-diem-du-lich-phan-tan-...-cdf3cf9c` | `qhpk-cac-diem-du-lich-phan-tan-...-02646094` | 2143/QĐ-UBND |
| `qhct-xay-dung-khu-du-lich-sinh-thai-bai-chuoi-9595d752` | `qhct-khu-du-lich-sinh-thai-bai-chuoi-8eac5e9e` | 2330/QĐ-UBND |
| `qhpk-xay-dung-khu-du-lich-nghi-duong-ket-hop-san-gon-...-2832f3fc` | `qhpk-khu-du-lich-nghi-duong-ket-hop-...-2f595373` | 1425/QĐ-UBND |
| `qhp-1-557fea01` | `qhpk-khu-vuc-phia-bac-truc-trung-tam-lang-co-...-0eb3a44c` | 456/QĐ-UBND |
| `qhpk-dieu-chinh-...-cang-chan-may-...-f0b20f4f` | `qhpk-cang-chan-may-...-c8ee30a0` | 308/QĐ-UBND |

### Thật sự không có trong schemes.json (10 đồ án)

| tileSlug | tileName | Lý do |
|---|---|---|
| `qhct-khu-do-thi-chan-may-cfa632bd` | QHCT (1/2000) Đô thị Chân Mây (2012) | QHCT cũ chưa có trong catalog |
| `qhct-lang-co-va-lang-chai-87aa3c2b` | QHCT (1/2000) thị trấn Lăng Cô | Chưa có trong catalog |
| `qhct-phia-tay-dam-lap-an-a7c135bf` | QHCT (1/2000) Tây đầm Lập An (2012) | Chưa có trong catalog |
| `qhpk-an-tay-6d71f2e1` | QHPK An Tây | Chưa có trong catalog |
| `qhpk-bao-tang-thien-nhien-phong-dien-d8e2a402` | QHPK Bảo tàng thiên nhiên Phong Điền | Chưa có trong catalog |
| `qhpk-e-do-thi-moi-an-van-duong-fcef7c2e` | QHPK E - Đô thị mới An Vân Dương | Chưa có trong catalog |
| `qhpk-hai-duong-huong-phong-484db23b` | QHPK Hải Dương - Hương Phong | Chưa có trong catalog |
| `qhpk-khu-phi-thue-quan-sg-cm-489d181a` | QHPK Khu phi thue quan SG-CM | Rút gọn không khớp |
| `qhpk-khu-vuc-thuy-thanh-54461ad5` | QHPK khu vực Thủy Thanh | Chưa có trong catalog |
| `qhpk-xay-dung-khu-du-lich-sinh-thai-ngu-ho-e2a247d5` | QHPK KDL sinh thái Ngũ Hồ (2024) | Chưa có trong catalog |

---

## LỖI 2 — Thẻ lô đọc sai tên / tiêu đề

### Nguyên nhân

Trong `lotPopup.js`:

1. Regex cắt đuôi `\s+–\s+[^–]*#\d+$` dùng `[^–]*` → không thể cắt qua `–` trong tên đồ án  
   (vd "– QHPK TT Phong Điền **–** Phong Thu #386" chỉ cắt từ dấu `–` thứ 2)

2. `LOT_CODE_TAIL` chỉ bắt mã bắt đầu bằng chữ `[A-Za-z]{1,8}`, không nhận `1-CQ-10` / `6-CN-3`

### Kết quả trước sửa

| Tên lô thật (props.n) | Tiêu đề hiển thị | Chức năng SĐĐ |
|---|---|---|
| `Đất cơ quan, trụ sở 1-CQ-10 – QHPK TT Phong Điền – Phong Thu #386` | Lô đất ký hiệu **Đất cơ quan, trụ sở 1-CQ-10 – QHPK TT Phong Điền – Phong Thu #386** | (cả chuỗi) |
| `Đất sản xuất công nghiệp, kho bãi 6-CN-3 – QHPK Quy hoạch phân khu Khu vực Phong Hòa #157` | Lô đất ký hiệu **Đất sản xuất công nghiệp, kho bãi 6-CN-3 – …** | (cả chuỗi) |

### Kết quả sau sửa

| Tên lô thật | Tiêu đề | Chức năng SĐĐ |
|---|---|---|
| `Đất cơ quan, trụ sở 1-CQ-10 – QHPK TT Phong Điền – Phong Thu #386` | Lô đất ký hiệu **1-CQ-10** | Đất cơ quan, trụ sở |
| `Đất sản xuất công nghiệp, kho bãi 6-CN-3 – QHPK Quy hoạch phân khu Khu vực Phong Hòa #157` | Lô đất ký hiệu **6-CN-3** | Đất sản xuất công nghiệp, kho bãi |
| `Đất công cộng CXD.A-21 – QHPK Phong An (Định hướng thành lập phường) #42` | Lô đất ký hiệu **CXD.A-21** | Đất công cộng |

### Sửa

```diff
- const LOT_CODE_TAIL = /(?:^|[\s_])([A-Za-z]{1,8}(?:\.\d+|\.[A-Za-z]-\d+|-\d+|\d[\w.-]*))$/;
+ const LOT_CODE_TAIL = /(?:^|[\s_])(\d+-[A-Za-z]+-\d+|[A-Za-z]{1,8}(?:\.\d+|\.[A-Za-z]-\d+|-\d+|\d[\w.-]*))$/;

- const t = String(text || '').replace(/\s+–\s+[^–]*#\d+$/, '').trim();
+ const t = String(text || '').replace(/\s+–\s+.*#\d+$/, '').trim();
```

---

## Tác động chi phí

- Không thêm network request
- `LOT_SCHEME_ALIAS` là object tĩnh ~3 KB, load cùng bundle
- Không tác động GCS / CDN / Cloud Run
