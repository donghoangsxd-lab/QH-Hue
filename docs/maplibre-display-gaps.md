# MapLibre — lệch hiển thị so Leaflet (đợt 1)

Kiểm kê từ ảnh thật / click thật, đóng panel Giới thiệu. Zoom MapLibre = Leaflet − 1 (tile 512 vs 256). Leaflet vẫn mặc định; không đụng PR #297 / bước 13.

## Bảng lệch

| Trục | Mức zoom | Mô tả lệch | Ưu tiên | Trạng thái |
|------|----------|------------|---------|------------|
| C / D / F (+ E) | TP Huế z13, cận z17 | Điểm chỉ là **chấm tròn** thay icon PNG/SVG / giọt nước Leaflet (`./icons/*`, `htktDropSvg`, `sectorDropSvg`, `ARCH_DROP`, apartment droplet) | **Cao nhất** | **Đã sửa** — `infra/icons.js` + symbol layer (`icon-allow-overlap` theo zoom, `text-optional`, minzoom) |
| A | Toàn tỉnh / TP / cận | Thiếu **nhãn tên phường/xã** (Leaflet `.ward-label-text`); nút Aa Lớp nền | Cao | **Đã sửa** — `axis-ward-label` + `syncWardLabelVisibility` (khớp `ward-names-off`) |
| A | Toàn tỉnh | Nhãn đô thị chỉ số I/II/III, thiếu tên «ĐÔ THỊ …» dưới badge | Cao | **Đã sửa** — `axis-urban-label` format cls + tên |
| F | TP / cận | Ghim đầu tư bật sẵn (chấm hồng) trong khi Leaflet **tắt ghim** đến khi tick Chú giải | Cao | **Đã sửa** — `axis-invest-circle` mặc định `none` + filter `data-invest-pin` |
| B | z≥16 | Hoa văn TT16 (nền trắng + nét đúng hướng, đất hỗn hợp dọc) | Trung | Giữ wiring/TT16 hiện có; đối chiếu lại khi chụp polish |
| B | TP / cận | Nhãn đồ án / lô / đường so Leaflet | Trung | Còn lại (đợt sau) |
| A–F | mọi mức | Ranh hành chính vàng (`#fde68a` QHC25 / trắng đứt đô thị) | Trung | Đã có `overlay-admin-line`; đối chiếu màu/nét trên ảnh polish |
| A–F | UI | Chú giải / thanh cuộn panel / font / viền chọn / popup thẻ | Trung–thấp | Còn lại nếu lệch sau khi chụp |
| B8 backlog | — | ~95 mã `loai_dat` chưa map → `#94a3b8` | Thấp | Không đoán màu (backlog) |

## Icon điểm (chi tiết sửa)

Nguồn Leaflet (không bịa):

- HTXH D: `mapEngine.js` `ICON_FILES` → `public/icons/{Park,Parking,Mamnon,…}.png` + `Bus/Pccc/Nghiatrang/Noxh.svg` (approved / `*2` pending).
- HTKT C: `htktMarkers.js` `htktDropSvg` / `htktSectorLook` (giọt nước + glyph ngành); điểm CN PMTiles dùng cùng sprite theo `CN_TO_SECTOR`.
- Đầu tư F: `investPinLook.js` `sectorDropSvg` + `GROUP_LOOK` (glyph nhóm tab).
- Chung cư: SVG cùng `apartmentLayer.js` DROP/HOUSE/PIN.
- Kiến trúc E: SVG `ARCH_DROP` trong `chuyenNganh.js`.

MapLibre: `registerInfraIcons` → canvas `pixelRatio: 2` + drop-shadow gần CSS Leaflet → `map.addImage`; lớp `symbol` giữ id cũ (`infra-ht-circle`, …) để smoke/parity không gãy. Checkbox mặc định tắt vẫn tắt; mở D mới tick nhóm nếu đang 0 (cùng hành vi `syncAxisLayers`).

## Ảnh

Trước/sau và cặp Leaflet cùng khung: `docs/screenshots/maplibre-polish/`.

| Nhóm | Trước (chấm) | Sau (icon) | Leaflet cùng khung |
|------|--------------|------------|-------------------|
| C HTKT | `before-maplibre-c-htkt.png` | `after-maplibre-c-htkt.png` | `leaflet-c-htkt.png` |
| D HTXH | `before-maplibre-d-htxh.png` | `after-maplibre-d-htxh.png` | `leaflet-d-htxh.png` |
| D cận | `before-maplibre-d-htxh-close.png` | `after-maplibre-d-htxh-close.png` | `leaflet-d-htxh-close.png` |
| F đầu tư | `before-maplibre-f-dau-tu.png` | `after-maplibre-f-dau-tu.png` | `leaflet-f-dau-tu.png` |
| E kiến trúc | `before-maplibre-e-kien-truc.png` | `after-maplibre-e-kien-truc.png` | `leaflet-e-kien-truc.png` |

`shot-icons-report.json`: sprite 62/0; icon render C≈308, D≈185/151 (cận), F≈64, E≈7. Chi tiết thư mục: `docs/screenshots/maplibre-polish/README.md`.

## Soak / parity / outlines

- Soak 5 phút (`scripts/maplibre-polish/soak.mjs`, base `:8792`, HTXH bật): heap phút 2→5 **−6.78%** (≤ ~20%) — `soak-report.json`.
- Parity harness MapLibre local `--require-engine`: **25 pass / 6 fail / 0 NYI** (fail sẵn có TT16 pattern / lô khi tile khung trống / core-ui nguồn HT chưa sẵn — không do đổi icon). Báo cáo: `parity/parity-report.json`.
- Outlines hành chính: giữ `overlay-admin-line` / `ward-glow`+`ward-geom` PASS trên harness; không đụng ranh QHC trong đợt icon.
