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
| D | z thấp (TP) | Leaflet **pie theo phường** (số + lát màu nhóm `BUFFER_COLORS`); MapLibre trước chỉ icon | **Trung** | **Đã sửa** — `htPieCluster.js` (ngưỡng mapEngine: `PIE_MAX_ZOOM=12`, `CITY_PIE_MAX_ZOOM=10`, `PIE_CLICK_ZOOM=15`, `PIE_ICON_LIMIT=200`; click zoom; checkbox Chú giải; icon sprite #303 khi bung) |
| UI | popup HT | Nút **«Xem 3D»**: Leaflet mở iframe `phan-tich-3d`; MapLibre phải nghiêng map (`pitch` ~60) + extrusion, bấm lại `pitch` 0 | Trung | **Đã sửa** — `view3dPanel.js` nhánh MapLibre; Leaflet giữ iframe |
| B | z≥16 | Hoa văn TT16 | Trung | **Đã đối chiếu** — `tt16PatternsGl.js` nền trắng + nét TT16, `C_HH` dọc, `pixelRatio` 2; bảng `docs/maplibre-tt16-patterns.md` |
| B | TP / cận | Nhãn đồ án / lô / đường | Trung | **Đã sửa (đợt nhãn B)** — `planLabelsB.js`; đường/`kyHieu` xem `docs/maplibre-labels-b.md` |
| A–F | mọi mức | Ranh hành chính vàng / trắng đứt | Trung | Đã có `overlay-admin-line` |
| A–F | UI | Chú giải / font / viền chọn | Trung–thấp | **Đã sửa (đợt 2)** — outline trắng `LOT_EDGE` (5px, không tô/quầng); danh sách B dùng `.project-row` / `.axis-group-title`; opacity nền `LOT_FILL_FULL × slider`; ảnh `docs/screenshots/maplibre-display2/` |
| B | z≥16 | Lô GT tô xám nhạt (B2) | Trung | **Đã sửa (đợt 2)** — `fill-opacity` 0 khi `tr` / khóa GT |
| B | slider 50% | Opacity nền/hoa văn lệch (B9) | Trung | **Đã sửa (đợt 2)** — `lotWhitePatternOpacity` = `LOT_FILL_FULL × slider` |
| B | zoom lẻ | Viền lô hơi dày (B10) | Trung–thấp | **Đã sửa (đợt 2)** — `line-width` interpolate mảnh hơn |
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
| `#chk_bound` | **Bật** | Trước: gắn nhầm `#chk_urban`/`#chk_dvhc` | **Đã sửa** — `applyBaseBoundVisibility` + `roadNetworkGl` / Aa / nền đường phố sáng |
| `#chk_urban` | **Bật** (hidden) | Có | Khớp |

Không thấy lớp nền khác MapLibre bật sẵn trong khi Leaflet tắt (sau sửa GBA).

## Icon điểm

Nguồn Leaflet: `ICON_FILES`, `htktDropSvg`, `sectorDropSvg`/`GROUP_LOOK`, `ARCH_DROP`, apartment droplet. MapLibre: `registerInfraIcons` canvas `pixelRatio: 2` → `addImage`; symbol + collision; giữ bật/tắt checkbox.

**Cluster D:** Leaflet không dùng `MarkerClusterGroup` khoảng cách — `mapEngine.createRenderer` vẽ **pie theo phường** (≤`CITY_PIE_MAX_ZOOM` = 1 pie TP; ≤`PIE_MAX_ZOOM` hoặc &lt;`PIE_CLICK_ZOOM` + &gt;`PIE_ICON_LIMIT` điểm trong khung = pie từng phường; cỡ `PIE_MIN_PX`…`PIE_MAX_PX`; màu `BUFFER_COLORS`; click → `PIE_CLICK_ZOOM`). MapLibre: `public/js/maplibre/htPieCluster.js` + canvas `addImage` + lớp `infra-ht-pie`; ẩn `infra-ht-circle`/`pending` khi pie; bung icon `infra/icons.js`. Nhóm tắt ở Chú giải không vào pie (`applyHtPointFilter` → `refresh`). Ghim đỏ = chưa duyệt: Leaflet `createPointMarker` → `isApproved(p.status)` + `ICON_FILES.*.pending` (`Park2.png`…); MapLibre `pointFeature`/`resolveApproved` cùng `isApproved` trên `status` (không đoán type).

**Trục E / F:** Leaflet **không** pie-cluster điểm kiến trúc (E) hay ghim đầu tư/chung cư (F) — chỉ HTXH (D) qua `createRenderer`. Không áp cluster E/F.

## «Xem 3D» (MapLibre)

- Engine MapLibre: `.pp-3d` → `easeTo({ pitch: 60 })` + `buildings3d.show()`; bấm lại `pitch: 0` và trả visibility theo `#chk_gba`.
- Không mở `.view3d-panel` / iframe. Leaflet không đổi.

## Ảnh

`docs/screenshots/maplibre-polish/` — cặp leaflet/after cùng tâm; crop C/D; `maplibre-d-htxh-close-gba-on.png`; `maplibre-pitch-3d.png`.

**Cluster D:** `docs/screenshots/maplibre-cluster/` — cặp Leaflet ↔ MapLibre (city-pie / ward-pie / icons), MapLibre zoom = Leaflet − 1; crop 420×420; `shot-report.json` + `soak-report.json`. Script: `scripts/maplibre-cluster/shot-cluster.mjs`, `soak.mjs`.

**Đợt 2 (chú giải / viền chọn / GT / opacity):** `docs/screenshots/maplibre-display2/` — `*-legend-a..f.png`, `*-lot-select-z17(-crop).png`, `*-lot-gt-z17(-crop).png`, `*-slider-50(-crop).png`; script `scripts/maplibre-display2/shot-display2.mjs`.

## Soak / CI

- Soak 5 phút (polish): heap phút 2→5 **−6.78%** — `docs/screenshots/maplibre-polish/soak-report.json`.
- Soak 5 phút (cluster D, pan/zoom pie↔icon): heap phút 2→5 **0%** (≤20%) — `docs/screenshots/maplibre-cluster/soak-report.json`.
- Parity local MapLibre (preview tĩnh): 25 pass / 6 fail sẵn có (TT16 tile / lot-click môi trường) — không nới ngưỡng; `countAxisFeatures('xahoi')` đếm cả `infra-ht-pie`.
- `npm run test:qhc-outlines`: **ok** (cục bộ).
