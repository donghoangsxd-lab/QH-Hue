# MapLibre tools — đo / phác thảo / vẽ nhà / sửa đỉnh / bắt dính (STEP 9 UI)

Module engine-side trong `public/js/maplibre/tools/`. **Chưa nối `boot.js`** (song song bước 5). Leaflet `mapEngine` / `sketchLayer` vẫn là đường production đến hết bước 12.

Lõi tính đã có ở PR #277: `public/js/workers/geo.js` + `geo.worker.js` (`geodesicLength` / `Area`, `snapNearest`, `sketchItemsToVn2000` VN-2000 **107°**). UI này chỉ gọi client Worker — không viết lại toán.

Tham chiếu: `docs/maplibre-migration.md` §6 (slot «Công cụ vẽ/đo»), §12 bước 9, §13; `docs/maplibre-geo-worker.md`; `docs/ui-spec.md` (Phác thảo / Đo).

## API

```js
import { initTools } from './maplibre/tools/index.js';
import { createGeoClient } from './workers/geo.js';

const geo = createGeoClient(); // hoặc để initTools tự tạo
const tools = initTools(map, {
  geo,
  snapTargets: parcelOrLotFc,   // FeatureCollection đỉnh bắt dính
  snapToleranceM: 2,
  onChange: ({ tool, items, label, measure }) => { /* cập nhật UI */ }
});

tools.activate('measure-distance'); // hoặc measure-area | sketch-point | sketch-line |
                                    // sketch-polygon | sketch-circle | draw-house | edit-vertices
tools.deactivate();
tools.destroy();

const kml = await tools.exportKml();
const { text: dxf, packed } = await tools.exportDxf('HUE_3'); // lon0 = 107

// scanGeoref → image 4 góc (tl,tr,br,bl)
tools.setGeorefImage({ url, corners: { tl, tr, bl } });
tools.clearGeorefImage();
```

`activate` / `deactivate` / `destroy` là hợp đồng bắt buộc. Phím: Enter kết thúc nét / ghi chỉnh; Esc hủy draft hoặc hủy chỉnh; Backspace xóa đỉnh draft; Delete xóa hình đang chọn.

## Nguồn / lớp (slot trên cùng)

| Source | Layer | Vai trò |
|--------|-------|---------|
| `tools-features` | fill / line / point | Hình đã ghi (đo, phác thảo, nhà) |
| `tools-draft` | draft-* | Đang chấm |
| `tools-handles` | handle / handle-mid | Núm đỉnh + giữa cạnh |
| `tools-snap` | snap-mark | Điểm bắt dính |

Cập nhật bằng `setData` (và `updateData` nếu runtime hỗ trợ). Chèn **trước** `slot-tools` (§6).

## Định dạng số đo (khớp Leaflet)

- Chiều dài: `Chiều dài: {n} m` hoặc `{n} km` khi ≥ 1000 m (`fmtNum` vi-VN).
- Diện tích: `Diện tích: {n} m²` hoặc `{n} ha` khi ≥ 10 000 m².

## File

| File | Vai trò |
|------|---------|
| `index.js` | `initTools` |
| `constants.js` | ID nguồn/lớp, alias tool, ngưỡng px |
| `sources.js` | Đăng ký GeoJSON + writeSource |
| `format.js` | Nhãn đo |
| `exportCad.js` | KML + DXF từ `sketchItemsToVn2000` |
| `georef.js` | Image source 4 góc |
| `scripts/maplibre-tools/smoke.mjs` | Playwright `measure-sketch` + `cad-vn2000` |
| `scripts/maplibre-tools/test-*.mjs` | Unit format / CAD 107° / georef |

## Kiểm thử

```bash
node scripts/maplibre-tools/run.mjs --unit-only
node scripts/maplibre-tools/smoke.mjs
# cần Chrome + playwright-core@1.49.1 (cùng cách job outlines / parity)
```

Ảnh: `docs/screenshots/maplibre-step9/` (`measure-distance.png`, `measure-area.png`, `sketch-polygon.png`) — đóng Giới thiệu trước khi chụp.

## Gắn boot sau khi bước 5 merge (3–5 dòng)

Trong `tryBootMapLibre` (sau `map` `load` + lớp quy hoạch):

```js
const { initTools } = await import('./tools/index.js');
const toolsApi = initTools(map, { /* snapTargets từ lots khi có */ });
protoState.toolsApi = toolsApi;
window.__maplibreTools = toolsApi;
```

Nút `#btnMeasureDist` / `#btnMeasureArea` / `#btnSketch` gọi `toolsApi.activate(...)` thay (hoặc song song) Leaflet khi `?engine=maplibre`. Không đụng `SHELL_V` / `whats-new` trong PR tools.

## CB-132 — chữ / chọn / sửa (MapLibre)

- `sketch-text`: click đặt chữ, Enter ghi, double-click sửa; cỡ/màu/đậm/nghiêng/gạch chân qua palette.
- Chọn hình (tool `select` / `edit-vertices`): highlight + tay nắm đỉnh/giữa cạnh; kéo đỉnh, thêm giữa cạnh, kéo cả hình; `setPaintStyle` màu/độ dày/đứt/độ mờ; Delete xóa; Esc bỏ chọn.
- Undo/redo (history trong `initTools`); xuất KML giữ chữ (`ExtendedData`).
- `setSessionActive(false)` khi đóng palette — không nuốt click lô khi không phác thảo.
- Unit: `scripts/maplibre-tools/test-sketch-edit.mjs`; ảnh `docs/screenshots/sketch-maplibre/`.
- Không thêm thư viện draw nặng.

## Việc cố ý chưa làm / Backlog

- Spline densify / mũi tên đầu riêng (palette tạm map `sketch-line`); Telex; Nhân bản ranh; Đầu tư Admin trên GL.
- UI georef đủ GCP như `openGeoref` Leaflet (chỉ API 4 góc + unit).

## Lát cắt địa hình (MapLibre)

`measure-profile` trong `tools/` + `terrainProfile.js` (FABDEM Terrarium). Nút `#btnMeasureProfile` trong menu Đo; chấm đỉnh giữ draft (không ghi item khi Enter/dblclick); panel dưới `#terrainProfileHost`.

## Tác động chi phí

Không đáng kể: chỉ JS tĩnh + Worker trình duyệt + smoke local. Không GCS / Cloud Run / GEE / Playwright production.
