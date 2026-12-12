# Kế hoạch: Thửa đất + lô quy hoạch cùng panel trái (MapLibre mặc định)

**Mục tiêu:** Đưa popup/thẻ thửa đất địa chính 2016 vào panel trái trục Quy hoạch, xếp chồng cùng brief đồ án và thẻ lô. Người dùng giữ được **cả lô QH và thửa**; phím **Esc** bỏ chọn toàn bộ lô+thửa; nút **×** trên từng thẻ chỉ bỏ đúng loại; viền/tô chọn lô và thửa **khác màu**.

**Phạm vi:** MapLibre (engine mặc định). Giữ parity `?engine=leaflet` ở mức hành vi tương đương panel trái, không đổi `docs/ui-spec.md` droplist A–F / ba tab Chú giải–Lớp nền.

---

## 1. Hiện trạng (file / hàm chính)

| Vai trò | File | Hàm / thành phần |
|--------|------|------------------|
| Thửa Leaflet + thẻ `#cadParcelCard` | `public/js/cadastreLayer.js` | `openParcel` / `openParcelAt`, `ensureCard`, `cardHtml`, `drawHighlight` / `drawHighlightGl` (`cadastre-hl-gl-line`), `closeParcel`; `cadastreClick()` luôn `false` (chuột trái không chọn thửa) |
| Thửa MapLibre (PMTiles) | `public/js/maplibre/cadastreGl.js` | `initCadastreGl`, `parcelPopupHtml`, **popup nổi** `maplibregl.Popup` trên **`contextmenu`** (chuột phải), lớp `base-cadastre-fill` |
| Click lô prototype (boot cũ) | `public/js/maplibre/lotClick.js` | `bindLotClick` → `#maplibreLotPopup` absolute trên `#map` |
| Click lô STEP 6 (đang wire) | `public/js/maplibre/lots/index.js` | `initLotInteraction`, `onClick` / `queryAt`, `renderPopup`, `onPanelClose` |
| Panel thẻ lô ML | `public/js/maplibre/lots/panel.js` | `ensureLotPanelHost` → `#maplibreLotsPanel`, neo `#planInfoSlot` qua `resolvePanelParent` / `showLotPanel` |
| Thẻ lô Leaflet | `public/js/mapEngine.js` | `openDockPopup`, `clickLandLot` |
| Neo panel trái | `public/js/app.js` | `syncPlanBriefDock` (`#planBriefSlot`), `syncPlanInfoDock` (`#planInfoSlot` — **một** thẻ: `#cadParcelCard` *hoặc* popup lô Leaflet *hoặc* `#maplibreLotsPanel`) |
| Esc toàn cục | `public/js/viewFlow.js` | `onEscape` (đồ án, QHC popup, phường…) — **chưa** gom bỏ chọn lô+thửa độc lập |
| Esc chỉ thửa | `cadastreLayer.js` | `keydown` → `closeParcel()` khi `cardState` |
| Menu thửa | `public/js/mapContext.js` | `openParcelAt(..., { revealPlan: true })` |
| Ghi chú UI lớp | `public/index.html` (`#chk_cadastre`) | «Chuột trái chọn lô; chuột phải mới xem thửa» |

**Viền chọn hiện tại:** lô ML (`lots/index.js` `OUTLINE_LINE_OUTER`) và thửa (Leaflet `HIGHLIGHT` / GL `#f8fafc`) đều **trắng** → dễ lẫn khi chồng lớp.

---

## 2. Quy tắc click khi bật cả lô QH và thửa 2016

1. **Trạng thái độc lập:** `lotSelection` và `parcelSelection` tách store; mở/đổi một bên **không** gọi `closeParcel` / `store.clearAll` của bên kia (bỏ listener `qh-dock-card` đóng thửa khi mở lô).
2. **Một click — cập nhật một loại:**
   - `queryRenderedFeatures(point)` trên tập lớp lô (`planningQueryLayers` + `QH756_PICK_LAYERS`, như `lots/index.js`) và `base-cadastre-fill` (nếu `chk_cadastre` + zoom ≥ 15).
   - Chỉ trúng **lô** → cập nhật lô (giữ thửa).
   - Chỉ trúng **thửa** → cập nhật thửa (giữ lô).
   - **Trúng cả hai:** mặc định **ưu tiên lô** (parity nhãn lớp hiện tại); **Shift+click** cùng điểm → cập nhật **thửa** (bổ sung nhãn `#chk_cadastre` sau triển khai).
3. **Orchestrator** một `map.on('click')` (ưu tiên trong `wireBoot.js` hoặc module `maplibre/planPick.js`): gọi API lô/thửa; `stopImmediatePropagation` để không chạy `lotClick.js` legacy khi còn gắn.
4. **Chuột phải:** giữ tra cứu nhanh thửa (hoặc mở cùng thẻ panel nếu chưa chọn) — không bắt buộc popup nổi.

---

## 3. Bố cục panel trái (xếp trên → dưới)

```
#axisQuyHoach
  #planBriefSlot     → #projectBrief (đồ án — đã có)
  #planInfoSlot      → flex column, overflow-y: auto
      [1] thẻ lô   (#maplibreLotsPanel hoặc Leaflet dock-card)
      [2] thẻ thửa (#cadParcelCard / shell MapLibre mới, class dock-card)
```

- Brief vẫn **trên** slot lô/thửa (`ui-spec` / CSS `plan-brief-open`).
- Khi chỉ một thẻ mở, slot không chiếm full list pane như hiện tại nếu cần — CSS: `gap`, `flex-shrink: 0` từng thẻ, scroll chung `#planInfoSlot`.
- Sửa `syncPlanInfoDock`: `plan-info-open` khi **có lô hoặc thửa**; append **cả hai** vào slot, thứ tự DOM = lô trên, thửa dưới.

**Esc / ×:** module `clearPlanPick({ lot, parcel, all })` — Esc → `all` (lô+thửa, xóa viền, ẩn thẻ, không đụng brief nếu đồ án vẫn `focusedProject`); × lô → `onPanelClose` chỉ store lô; × thửa → `closeParcel` chỉ highlight thửa. Gắn vào `viewFlow.onEscape` **sau** kiểm tra ô tìm, **trước** thoát phường — và tắt handler Esc riêng trong `cadastreLayer` khi đã centralize.

---

## 4. Mobile (không panel phải riêng — bottom sheet trong panel trái)

- Trục B **không** dùng `phone-info-dock` (`app.js` đã bỏ qua khi `planningPaneOn()`).
- Trên `is-phone`: `plan-brief-open` / `plan-info-open` vẫn trong `#rightPanel`; `#planInfoSlot` `max-height` ~40–50% viewport, cuộn nội bộ; brief `max-height` giữ như CSS hiện tại.
- Thu panel phải (`right-collapsed`) → fallback neo `#mapArea` như `panel.js` (parity desktop).

---

## 5. Màu highlight đề xuất

| Đối tượng | Tô (nếu có) | Viền ngoài | Ghi chú |
|-----------|-------------|------------|---------|
| Lô QH đang chọn | không tô (giữ) | **#ffffff** halo 5px + **#0ea5e9** (sky-500) nét trong 2px | Khớp `maplibre/lots` outline GeoJSON |
| Thửa 2016 đang chọn | `fill` tạm **#f97316** @ 0,15 | **#9a3412** (copper) 2,4px | Gần viền tile `rgba(124,45,18)` nhưng tách khỏi trắng lô |
| Hover lô | — | trắng 3px (giữ) | Không đổi |

Cập nhật `drawHighlightGl`, `HIGHLIGHT` Leaflet, và paint `cadastreGl` nếu thêm layer `cadastre-sel-fill`.

---

## 6. File dự kiến chỉnh

- **Orchestration:** `public/js/maplibre/wireBoot.js`, module mới `public/js/maplibre/planPick.js` (hoặc mở rộng `lots/index.js` + export API thửa).
- **Thửa ML:** `cadastreGl.js` (bỏ popup nổi; chọn trái; highlight; gọi shell thẻ).
- **Thửa chung:** `cadastreLayer.js` (panel-only khi QH; màu viền; dock slot; bỏ đóng chéo).
- **Lô:** `maplibre/lots/index.js`, `panel.js` (không xóa thửa khi đóng lô).
- **Dock:** `app.js` (`syncPlanInfoDock` multi-child).
- **CSS:** `public/css/style.css` (`#planInfoSlot` stack, màu thẻ thửa).
- **Copy UI:** `public/index.html` (gợi ý Shift+click).
- **Esc:** `viewFlow.js`.
- **Kiểm thử:** `scripts/test-core-ui.mjs` (selector slot + không popup `cad-parcel-popup-wrap` trên map khi ML).
- **Tài liệu:** cập nhật nhẹ `docs/maplibre-lots.md` nếu có; **không** đổi droplist trong `docs/ui-spec.md` trừ khi owner duyệt một dòng gợi ý lớp.

---

## 7. Rủi ro / nhược điểm

- **Chồng event:** `bindLotClick` + `initLotInteraction` + cadastre — cần một listener hoặc gỡ hẳn prototype sau wire.
- **`plan-info-open` ẩn catalog đồ án** — hai thẻ cao hơn → ít chỗ danh sách; mobile phải scroll tốt.
- **Tải geometry thửa** (`parcelShape`) async — thẻ panel trước, viền sau; race với click nhanh (giữ `clickSeq`).
- **Leaflet parity** — `#cadParcelCard` đang ở `#mapArea`; đồng bộ slot với ML tránh regression `?engine=leaflet`.
- **Chi phí:** chỉ client; không thêm GCS/GEE.

---

## 8. Bước kiểm thử

1. `npm test` (đặc biệt `test-core-ui.mjs`).
2. Local Wrangler `:8787`, trục B, QHC10 hoặc QHPK, bật thửa 2016, zoom ≥ 15.
3. Chọn đồ án → brief trên; click lô → thẻ lô; Shift+click vùng chồng → thẻ thửa; cả hai viền khác màu.
4. × thửa → mất viền cam, lô còn; × lô → ngược lại; Esc → cả hai.
5. Đồ án đang focus + mask: click lô vẫn mở thẻ (checklist `lot-click` SKILL).
6. Điện thoại / `is-phone`: panel trái cuộn, không vỡ droplist cấp.
7. `?engine=leaflet`: thẻ thửa + lô vẫn trong panel trái tương đương.

---

## 9. Ước lượng effort

| Hạng mục | Giờ |
|----------|-----|
| Orchestrator click + tách state lô/thửa | 6–8 |
| Panel stack + `syncPlanInfoDock` + CSS | 4–5 |
| Cadastre GL panel + highlight + bỏ popup | 4–5 |
| Esc / × + Leaflet parity `cadastreLayer` | 3–4 |
| Test + chỉnh copy UI + soak thủ công | 3–4 |
| **Tổng** | **~20–26 giờ** |

---

*Tài liệu kế hoạch — chưa triển khai code.*