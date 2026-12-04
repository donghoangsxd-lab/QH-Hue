---
name: lot-click
description: >-
  Sửa click lô đất quy hoạch không mở thẻ khi đang chọn đồ án (QHPK, QHCT, QHC).
  Dùng khi bấm lô không ăn, click lô chết, lô không tương tác, vừa sửa hôm trước hôm sau lại hỏng,
  pointer-events, canvas che lô, projectLotPane, mask/viền sáng nuốt chuột.
---

# Click lô quy hoạch chết

Đọc skill này rồi sửa đúng checklist. Không dò lại Leaflet, không đảo trạng thái pointer-events của ranh đồ án.

Triệu chứng: trục B → chọn cấp (QHPK / QHCT / QHC) → chọn một đồ án → bấm lô tô màu không mở thẻ. Lô vẫn thấy. Thoát đồ án thì đôi khi bấm lại được. Lỗi đã quay lại sau khi thêm canvas mới nằm trên lô.

## Vì sao

Lô vẽ trên `projectLotPane` z **440** (`mapEngine.js` `PROJECT_LOT_Z`). Chọn đồ án thì thêm canvas phía trên (mask z 620, viền sáng z 445, phủ, hover). Pane `pointer-events: none` **không đủ**: canvas con vẫn `auto` và che cả khung. Click không tới lô. `consumeProjectInfoMapClick` thấy đang có đồ án nên nuốt click bản đồ — trông như không bấm được gì.

Canvas Leaflet bắn click vào **polygon con**, không vào group. Listener chỉ gắn trên `L.geoJSON` thì lô review không mở thẻ.

## Checklist sửa

Giữ nguyên các mẩu sau. Thiếu mẩu nào thì thêm lại, đừng viết cơ chế khác.

1. CSS `public/css/style.css`, cùng khối với `.leaflet-projectOutline-pane.outline-lots-open`: mọi pane **trên** z 440 mà không phải lô phải có `pointer-events: none !important` trên cả pane lẫn `canvas`. Danh sách hiện có: `projectFocus`, `projectGlow`, `projectCover`, `lotHover`, `lotFind`, `adjustFill`, `adjustSat`, `qhctOutline`, và outline khi `outline-lots-open`. **Pane mới z > 440** (trừ `projectLot`) phải thêm vào khối này trong cùng lần sửa. `qhctOutline` (z 448) vẽ bằng SVG, không canvas: pane và `svg` là `none`, `path.leaflet-interactive` là `stroke`. Canvas ở pane này phủ kín khung và nuốt click lô QHPK.
2. `syncProjectLotPointer`: khi có lô thì `'auto'`, khi rỗng thì `'none'`. Không gán `''`. Canvas tạo lúc pane đang `none` sẽ kế thừa `none` mãi nếu chỉ xóa inline style.
3. `drawFocus` và `updateGlow`: sau `addTo`, `renderer._container.style.pointerEvents = 'none'`.
4. `projectReview.js` `drawPhase`: `onEachFeature: (_feature, layer) => layer.on('click', openLot)` trên cùng renderer `projectLotRenderer` / pane `PROJECT_LOT_PANE`. Giữ `bindLotHover(shape)`.
5. Ranh đồ án (`syncOutlinePointer`): đã mở lô thì PE ranh **tắt** (`outline-lots-open`). Không bật lại PE ranh để «bấm lại được đồ án» — lần đó đã phá click lô.

Không đọc GeoJSON. Chỉ rg trong `mapEngine.js`, `projectLayer.js`, `projectReview.js`, `viewFlow.js`, `style.css`, `scripts/test-core-ui.mjs`.

## Kiểm tra

`node scripts/test-core-ui.mjs` phải còn các assert: CSS focus canvas `none !important`, `pe = active ? 'auto'`, `onEachFeature` click `openLot`.

Trên bản đồ, một lần: trục B → cấp đang lỗi → mở **một** đồ án (brief hiện) → bấm một lô tô → thẻ đổi (diện tích / chức năng). Bấm lô thứ hai, thẻ đổi theo. Đừng vòng lặp vào `https://qh-hue.donghoangsxd.workers.dev`.

## Không phải lỗi này

- Toast «Đang tải lô đất…» kẹt: `fetchRole` đã có `AbortSignal.timeout` (`ROLE_FETCH_MS`) rồi mới hỏi API. Đừng tắt timeout.
- Bấm trúng đồ án **nhỏ hơn** đang đè lên thì `trySwitchProjectAt` chuyển đồ án, không mở thẻ. Đó là chủ đích.
- `detail-locked` chỉ khóa click khi đang xem Hệ thống đô thị và zoom < 13, không áp QHPK.
