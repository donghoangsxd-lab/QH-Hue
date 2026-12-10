# MapLibre STEP 6 — Tương tác lô

Module độc lập: `public/js/maplibre/lots/`. **Không** sửa `boot.js` / `style.js` / `planning.js` / `SHELL_V` / `index.html` / `whats-new` trong PR này (song song bước 5).

Tham chiếu: `docs/maplibre-migration.md` §5 (schema), §12 bước 6, §13; checklist `lot-click-project`, `land-multi-pick`, `lot-stats-copy`.

## API

```js
import { initLotInteraction } from './lots/index.js';

const lots = initLotInteraction(map, {
  layerIds,          // fill solid/white/pattern để queryRenderedFeatures
  sourceIds,         // tùy chọn (ghi nhận)
  plans,             // meta đồ án (slug/name/level)
  sourceLayer: 'lots',
  includeSuperseded: false,  // bỏ feature bi_thay_the đang ẩn
  getPriority,       // mặc định planning.featurePriority; ưu tiên thu_tu_uu_tien nếu có
  onBuildup,         // hook mật độ thực tế (STEP 7)
  onLocate,
  exposeGlobal: true // window.__maplibreLots
});

// lots.destroy() · lots.clear() · lots.search(q) · lots.getSelection() · lots.selectFeature(feat)
```

## Hành vi

| Hạng mục | Cách làm |
|----------|----------|
| Hover / chọn | `map.setFeatureState` qua promoteId (`i` / `id`) + lớp outline GeoJSON riêng (không cần sửa paint planning) |
| Click | Trong các feature trúng điểm: bỏ `bi_thay_the` ẩn, chọn **thu_tu_uu_tien** cao nhất (fallback `featurePriority`) |
| Multi-pick | Shift+click; khi ≥2 lô cùng cấp thì click tiếp không cần Shift (parity Leaflet) |
| Thẻ lô | Host `#maplibreLotsPanel` (tránh trùng `#maplibreLotPopup` prototype): cấu trúc `.leaflet-popup.dock-card.land-lot-popup` + wrapper/content; neo `#planInfoSlot` hoặc trái `#mapArea`. Nền đục `#0f172a` inject từ `panel.js` |
| Diện tích | `dien_tich_m2` / `area_m2` / `area` từ tile; thiếu thì `fullLot.js` ghép mảnh `querySourceFeatures` (promoteId) rồi `geometryAreaM2` |
| Viền chọn | GeoJSON outline dùng geometry đã ghép/union đủ mảnh tile (không chỉ mảnh `queryRenderedFeatures`) |
| Chép | Nút `pp-cite-btn` → `buildLotCiteText` (QHPK/QHCT) |
| Mật độ | Nút `pp-buildup-btn` (hook `onBuildup`; mặc định toast chờ STEP 7) |
| Định vị | Chia sẻ / chỉ đường; `search(q)` flyTo lô khớp ký hiệu/lớp |

## Wire vào boot (sau khi bước 5 merge)

Thêm khoảng 3–5 dòng trong `public/js/maplibre/boot.js` (sau `addPlanningLayers` / thay `bindLotClick`):

```js
import { initLotInteraction } from './lots/index.js';
// …
// const clickApi = bindLotClick(map, PROTO_PLANS);  // có thể gỡ dần
const lotsApi = initLotInteraction(map, {
  layerIds: paintInfo.layerIds,
  plans: PROTO_PLANS
});
// protoState.lotsApi = lotsApi;  // destroy khi teardown
```

Smoke hiện gắn bằng **import động** trên `?engine=maplibre` (không đụng boot).

## Kiểm thử

```bash
node scripts/maplibre-lots/unit.mjs
node scripts/maplibre-lots/smoke.mjs
```

Ảnh: `docs/screenshots/maplibre-step6/lot-card.png`, `multi-pick.png` (đóng Giới thiệu trước khi chụp).

## File

```
public/js/maplibre/lots/
  index.js       # initLotInteraction
  panel.js       # host dock-card + inject CSS nền đục
  pick.js        # ưu tiên + bi_thay_the
  selection.js   # feature-state + multi
  area.js        # precompute area/metrics + geometryAreaM2
  fullLot.js     # ghép mảnh tile (promoteId) → diện tích + viền đủ lô
  card.js        # HTML thẻ đơn / multi %
  tools.js       # chép, mật độ, định vị, search
scripts/maplibre-lots/
  unit.mjs
  smoke.mjs
docs/maplibre-lots.md
```
