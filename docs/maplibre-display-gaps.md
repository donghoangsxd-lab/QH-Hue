# MapLibre — lệch hiển thị so Leaflet (đợt 1)

Kiểm kê từ ảnh thật / click thật, đóng panel Giới thiệu. Zoom MapLibre = Leaflet − 1 (tile 512 vs 256). Leaflet vẫn mặc định; không đụng PR #297 / bước 13.

## Bảng lệch

| Trục | Mức zoom | Mô tả lệch | Ưu tiên | Trạng thái |
|------|----------|------------|---------|------------|
| C / D / F (+ E) | TP Huế z13, cận z17 | Điểm chỉ là **chấm tròn** thay icon PNG/SVG / giọt nước Leaflet | **Cao nhất** | **Đã sửa** — `infra/icons.js` + symbol |
| A | Toàn tỉnh / TP / cận | Thiếu **nhãn tên phường/xã**; nút Aa Lớp nền | Cao | **Đã sửa** — `axis-ward-label` |
| A | Toàn tỉnh | Nhãn đô thị thiếu tên «ĐÔ THỊ …» | Cao | **Đã sửa** — `axis-urban-label` |
| F | TP / cận | Ghim đầu tư bật sẵn trong khi Leaflet tắt | Cao | **Đã sửa** — mặc định `none` + `data-invest-pin` |
| Lớp nền | z≥15 | **Công trình (GBA / fill-extrusion)** MapLibre hiện sẵn; Leaflet `#chk_gba` **tắt mặc định** | **Cao** | **Đã sửa** — `wireBoot` chỉ `show` khi `#chk_gba` hoặc pitch 3D |
| D | z thấp (TP) | Leaflet **cluster hình tròn** (số lượng + biểu đồ nhóm / pie); MapLibre hiện từng icon (có collision) — chưa có cluster tương đương | **Trung** | **Còn lại (đợt sau)** — không làm trong PR này |
| UI | popup HT | Nút **«Xem 3D»**: Leaflet mở iframe `phan-tich-3d`; MapLibre phải nghiêng map (`pitch` ~60) + extrusion, bấm lại `pitch` 0 | Trung | **Đã sửa** — `view3dPanel.js` nhánh MapLibre; Leaflet giữ iframe |
| B | z≥16 | Hoa văn TT16 | Trung | **Đã đối chiếu** — `tt16PatternsGl.js` nền trắng + nét TT16, `C_HH` dọc, `pixelRatio` 2; bảng `docs/maplibre-tt16-patterns.md` |
| B | TP / cận | Nhãn đồ án / lô / đường | Trung | **Đã sửa (đợt nhãn B)** — `planLabelsB.js`; đường/`kyHieu` xem `docs/maplibre-labels-b.md` |
| A–F | mọi mức | Ranh hành chính vàng / trắng đứt | Trung | Đã có `overlay-admin-line` |
| A–F | UI | Chú giải / font / viền chọn | Trung–thấp | Đợt sau nếu lệch |
| B8 backlog | — | ~95 mã `loai_dat` → `#94a3b8` | Thấp | Không đoán màu |

## Lớp nền — audit mặc định (Leaflet HTML → MapLibre)

Checkbox Lớp nền (không `checked` = tắt sẵn trên Leaflet):

| Checkbox | Leaflet mặc định | MapLibre trước | MapLibre sau |
|----------|------------------|----------------|--------------|
| `#chk_gba` Công trình xây dựng (GBA) | **Tắt** | Hiện khối 3D khi z≥15 | **Tắt** trừ khi tick hoặc «Xem 3D» |
| `#chk_roads` | Tắt | Tắt (`visibility: none` / CN) | Giữ tắt |
| `#chk_cadastre` | Tắt | Không tự bật | Giữ |
| `#chk_terrain` | Tắt | `terrainGl` tôn trọng checkbox | Giữ |
| `#chk_pop` / `#chk_violate` / `#chk_flood` / … | Tắt | Không tự bật trong wire polish | Giữ |
| `#chk_bound` | **Bật** | Overlay admin theo `#chk_urban`/`#chk_dvhc` | Khớp |
| `#chk_urban` | **Bật** (hidden) | Có | Khớp |

Không thấy lớp nền khác MapLibre bật sẵn trong khi Leaflet tắt (sau sửa GBA).

## Icon điểm

Nguồn Leaflet: `ICON_FILES`, `htktDropSvg`, `sectorDropSvg`/`GROUP_LOOK`, `ARCH_DROP`, apartment droplet. MapLibre: `registerInfraIcons` canvas `pixelRatio: 2` → `addImage`; symbol + collision; giữ bật/tắt checkbox.

**Cluster D:** Leaflet marker cluster (số + pie nhóm) ở zoom thấp; MapLibre chưa port — ghi ưu tiên Trung đợt sau.

## «Xem 3D» (MapLibre)

- Engine MapLibre: `.pp-3d` → `easeTo({ pitch: 60 })` + `buildings3d.show()`; bấm lại `pitch: 0` và trả visibility theo `#chk_gba`.
- Không mở `.view3d-panel` / iframe. Leaflet không đổi.

## Ảnh

`docs/screenshots/maplibre-polish/` — cặp leaflet/after cùng tâm; crop C/D; `maplibre-d-htxh-close-gba-on.png`; `maplibre-pitch-3d.png`.

## Soak / CI

- Soak 5 phút: heap phút 2→5 **−6.78%** — `soak-report.json`.
- Parity local MapLibre: 25 pass / 6 fail sẵn có — `parity/parity-report.json`.
- CI job `outlines` (= `npm test` trước `test:qhc-outlines`): fail vì `test-core-ui` đọc `investLayer.js` thiếu chuỗi glyph `culture|cart|parking|golf|scale(1.5)` sau khi chuyển `sectorDropSvg` sang `investPinLook.js` — **đã khôi phục** `DROP_GLYPH` + `sectorDropSvg` trong `investLayer.js` (giữ bản dùng chung ở `investPinLook` cho MapLibre).
