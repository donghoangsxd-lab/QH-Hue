# Báo cáo kiểm thử tên lô đất (lot-name-audit)

Nhánh: `cursor/lot-name-alias-fix-1539` · SHELL_V: `20261213c`

## Tóm tắt

| Hạng mục | Trước | Sau |
|---|---|---|
| Alias copy QHPK/QHCT (tileSlug→schemeSlug) | 0 | 25 |
| Lô lỗi tiêu đề/chức năng (PMTiles z14–15, có # đuôi) | **10698** | **0** |
| Tổng tên lô khác nhau quét được | 24247 | — |

## AUDIT PMTiles (tên lô thật)

Nguồn: `https://qh-hue.donghoangsxd.workers.dev/gcs/` · zoom 14, 15 · đọc `ten_lo`/`ma_do_an` · 2026-12-12

| Đồ án | Tên khác nhau | Lỗi trước | Lỗi sau | Ví dụ trước |
|---|---:|---:|---:|---|
| QHC Quảng Phú | 2146 | 2118 | 0 | Đất bằng chưa sử dụng – QHC Quảng Phú #1913… (eyebrow: Lô đất ký hiệu Đất bằng chưa sử dụng…) |
| QHPK Phong An (Định hướng thành lập phường) | 1053 | 669 | 0 | Đất an ninh – QHPK Phong An (Định hướng thành lập phườn… (eyebrow: Lô đất ký hiệu Đất an ninh – QHPK Ph…) |
| QHPK An Tây | 562 | 562 | 0 | 0 – QHPK An Tây #285… (eyebrow: Lô đất ký hiệu 0 – QHPK An Tây #285…) |
| QHPK TT Phong Điền – Phong Thu (định hướng thành | 523 | 509 | 0 | ĐẤT AN NINH 1-aN-1 – QHPK TT Phong Điền – Phong Thu (đị… (eyebrow: Lô đất ký hiệu ĐẤT AN NINH 1-aN-1 – …) |
| QHCT (1/2000) Tây đầm Lập An (2012) | 494 | 494 | 0 | 1 DVdulich – QHCT Phía Tây Đầm Lập An #220… (eyebrow: Lô đất ký hiệu 1 DVdulich – QHCT Phí…) |
| QHPK Thủy Bằng (2024) | 712 | 490 | 0 | Đất cây xanh chuyên dụng – QHPK Thủy Bằng(định hướng th… (eyebrow: Lô đất ký hiệu Đất cây xanh chuyên d…) |
| QHCT (1/2000) Đô thị Chân Mây (2012) | 1511 | 475 | 0 | Đất có mục đích công cộng – QHCT Khu đô Thị Chân Mây #1… (eyebrow: Lô đất ký hiệu Đất có mục đích công …) |
| QHPK Hải Dương - Hương Phong | 456 | 451 | 0 | Đất an ninh 1-AN – QHPK Hải Dương - Hương Phong #507… (eyebrow: Lô đất ký hiệu Đất an ninh 1-AN – QH…) |
| QHPK Điền Hòa - Điền Lộc | 422 | 421 | 0 | Đất an ninh – QHPK Hương Xuân #374… (eyebrow: Lô đất ký hiệu Đất an ninh – QHPK Hư…) |
| QHPK Phong Hòa (2024) | 393 | 390 | 0 | ĐẤT AN NINH 1-AN – QHPK Quy hoạch phân khu Khu vực Pho… (eyebrow: Lô đất ký hiệu ĐẤT AN NINH 1-AN – QH…) |
| QHPK Phú Mậu - Phú Thanh - Phú Dương | 568 | 377 | 0 | Đất cơ quan, trụ sở CQ-DT.1 – QHPK Phú Mậu - Phú Thanh … (eyebrow: Lô đất ký hiệu Đất cơ quan, trụ sở C…) |
| QHPK Thuỷ Châu | 467 | 359 | 0 | DAT_Cayxanhhanche CXHC-B1 – QHPK Thuỷ Châu #187… (eyebrow: Lô đất ký hiệu DAT_Cayxanhhanche CXH…) |
| QHPK Hương Văn | 432 | 353 | 0 | Đất an ninh AN-A01 – QHPK Hương Văn #279… (eyebrow: Lô đất ký hiệu Đất an ninh AN-A01 – …) |
| QHPK Hương Chữ | 398 | 352 | 0 | Đất an ninh AN-A01 – QHPK Hương Chữ #157… (eyebrow: Lô đất ký hiệu Đất an ninh AN-A01 – …) |
| QHPK Điền Hải - Phong Hải (định hướng thành lập  | 355 | 347 | 0 | ĐẤT AN NINH 2-CAN-1 – QHPK Điền Hải - Phong Hải (định h… (eyebrow: Lô đất ký hiệu ĐẤT AN NINH 2-CAN-1 –…) |
| QHCT (1/2000) thị trấn Lăng Cô | 310 | 221 | 0 | Đất cây xanh cách ly – QHCT Lăng Cô và Làng Chài #143… (eyebrow: Lô đất ký hiệu Đất cây xanh cách ly …) |
| QHPK Hương Vân | 485 | 182 | 0 | Đất cây xanh chuyên dụng – QHPK Hương Vân #267… (eyebrow: Lô đất ký hiệu Đất cây xanh chuyên d…) |
| QHPK Hương Xuân | 442 | 182 | 0 | An ninh AN – QHPK Hương Xuân #190… (eyebrow: Lô đất ký hiệu An ninh AN – QHPK Hươ…) |
| QHPK KCN La Sơn (2025) | 172 | 167 | 0 | Đường giao thông – QHPK Xây dựng Khu công nghiệp La Sơn… (eyebrow: Lô đất ký hiệu Đường giao thông – QH…) |
| QHPK Khu đô thị sinh thái Thanh Tiên | 400 | 151 | 0 | Di tích, tôn giáo – QHPK Khu đô thị sinh thái Thanh Tiê… (eyebrow: Lô đất ký hiệu Di tích, tôn giáo – Q…) |
| QHPK Thuận An | 186 | 134 | 0 | Đất an ninh A-AN1 – QHPK Thuận An #62… (eyebrow: Lô đất ký hiệu Đất an ninh A-AN1 – Q…) |
| QHPK Khu đô thị ven biển Thuận An | 160 | 101 | 0 | Dịch vụ du lịch A-DL1 – QHPK Khu đô thị ven biển Thuận … (eyebrow: Lô đất ký hiệu Dịch vụ du lịch A-DL1…) |
| QHPK KĐT sinh thái và nghỉ dưỡng ven biển tại xã | 271 | 97 | 0 | Đất chợ – QHPK KĐT sinh thái và nghỉ dưỡng ven biển tại… (eyebrow: Lô đất ký hiệu Đất chợ – QHPK KĐT si…) |
| QHPK Phía Nam trục trung tâm Lăng Cô (2021) | 96 | 96 | 0 | Bãi cát A-BC01 – QHPK Xây dựng Khu phía Nam trục trung … (eyebrow: Lô đất ký hiệu Bãi cát A-BC01 – QHPK…) |
| QHPK Thủy Xuân | 537 | 77 | 0 | Đất di tích, tôn giáo – QHPK Thủy Xuân #108… (eyebrow: Lô đất ký hiệu Đất di tích, tôn giáo…) |
| QHPK Khu A - ĐTM An Vân Dương | 200 | 74 | 0 | 24-CayXanhCachLy – QHPK A #170… (eyebrow: Lô đất ký hiệu 24-CayXanhCachLy – QH…) |
| QHPK Phong Hiền (định hướng thành lập phường) | 315 | 70 | 0 | Đất bằng chưa sử dụng – QHPK Phong Hiền (định hướng thà… (eyebrow: Lô đất ký hiệu Đất bằng chưa sử dụng…) |
| QHPK Đô thị Vinh Thanh và vùng phụ cận | 223 | 66 | 0 | Đất bãi cát – QHPK Đô thị Vinh Thanh và vùng phụ cận #2… (eyebrow: Lô đất ký hiệu Đất bãi cát – QHPK Đô…) |
| QHPK KCN Hương Lâm (2025) | 57 | 57 | 0 | Đất cây xanh chuyên dụng CXCD-01 – QHPK Xây dựng Khu cô… (eyebrow: Lô đất ký hiệu Đất cây xanh chuyên d…) |
| QHPK KCN Phú Bài I, II, III (2024) | 66 | 55 | 0 | Cây xanh chuyên dụng CX.CL.1 – QHPK Điều chỉnh Quy hoạc… (eyebrow: Lô đất ký hiệu Cây xanh chuyên dụng …) |

### Ví dụ sau sửa

- **QHC Quảng Phú…**: «Lô đất ký hiệu Đất bằng chưa sử dụng – QHC Quảng P…» → ký hiệu `đúng` (xem thẻ lô trên preview).
- **QHPK Phong An (Định hướng thành lập phườ…**: «Lô đất ký hiệu Đất an ninh – QHPK Phong An (Định h…» → ký hiệu `đúng` (xem thẻ lô trên preview).
- **QHPK An Tây…**: «Lô đất ký hiệu 0 – QHPK An Tây #285…» → ký hiệu `đúng` (xem thẻ lô trên preview).
- **QHPK TT Phong Điền – Phong Thu (định hướ…**: «Lô đất ký hiệu ĐẤT AN NINH 1-aN-1 – QHPK TT Phong …» → ký hiệu `đúng` (xem thẻ lô trên preview).
- **QHCT (1/2000) Tây đầm Lập An (2012)…**: «Lô đất ký hiệu 1 DVdulich – QHCT Phía Tây Đầm Lập …» → ký hiệu `đúng` (xem thẻ lô trên preview).

---

## LỖI 1 — Copy thiếu quyết định

Xem `lotSchemeAliasMap.js` (**25** alias), gồm `qhpk-khu-phi-thue-quan-sg-cm-489d181a` → `qhpk-khu-phi-thue-quan-chan-may-86cf54e6` (2221/QĐ-UBND; tên panel: «QHPK Khu phi thuế quan Sài Gòn - Chân Mây» trong `qhpkTileIndex.js`).

### Đồ án tile index chưa có trong schemes.json (**9**)

| tileSlug | tileName (index) |
|---|---|
| `qhct-khu-do-thi-chan-may-cfa632bd` | QHCT (1/2000) Đô thị Chân Mây (2012) |
| `qhct-lang-co-va-lang-chai-87aa3c2b` | QHCT (1/2000) thị trấn Lăng Cô |
| `qhct-phia-tay-dam-lap-an-a7c135bf` | QHCT (1/2000) Tây đầm Lập An (2012) |
| `qhpk-an-tay-6d71f2e1` | QHPK An Tây |
| `qhpk-bao-tang-thien-nhien-phong-dien-d8e2a402` | QHPK Bảo tàng thiên nhiên Phong Điền |
| `qhpk-e-do-thi-moi-an-van-duong-fcef7c2e` | QHPK E - Đô thị mới An Vân Dương |
| `qhpk-hai-duong-huong-phong-484db23b` | QHPK Hải Dương - Hương Phong |
| `qhpk-khu-vuc-thuy-thanh-54461ad5` | QHPK khu vực Thủy Thanh |
| `qhpk-xay-dung-khu-du-lich-sinh-thai-ngu-ho-e2a247d5` | QHPK KDL sinh thái Ngũ Hồ (2024) |

## LỖI 2 — Regex ten_lo

Sửa `lotPopup.js` + không fallback `code = name` trong `card.js`.

