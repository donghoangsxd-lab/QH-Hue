/**
 * Regression: giữ Shift + click chọn nhiều lô trên MapLibre (parity Leaflet boxZoom:false).
 * MapLibre boxZoom mặc định bắt Shift+mousedown và suppressClick() → map 'click' không bắn.
 *
 *   node scripts/test-shift-multi-select.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

// 1) Leaflet tắt boxZoom → MapLibre cũng phải tắt ở cả bản đồ chính và bản đồ quy hoạch.
assert.match(read('public/js/mapEngine.js'), /boxZoom:\s*false/, 'Leaflet map chính boxZoom:false');
assert.match(read('public/js/planMap.js'), /boxZoom:\s*false/, 'Leaflet planMap boxZoom:false');
for (const f of ['public/js/maplibre/boot.js', 'public/js/maplibre/planMapGl.js']) {
  const src = read(f);
  const m = src.match(/new maplibregl\.Map\(\{[\s\S]*?\n\s*\}\);/);
  assert.ok(m, f + ': có new maplibregl.Map');
  assert.match(m[0], /boxZoom:\s*false/, f + ': boxZoom:false để Shift+click không bị nuốt');
}

// 2) Click handler lô: vẫn bị khóa khi phác thảo/đo, Shift đi qua applyClick.
const lots = read('public/js/maplibre/lots/index.js');
assert.match(lots, /if \(isMapClickLocked\(\)\) return;/, 'khóa click khi phác thảo/đo vẫn còn');
assert.match(lots, /store\.applyClick\(top, e\)/, 'click lô đi qua applyClick (Shift)');
assert.match(lots, /LEVEL_EVENT/, 'đổi cấp bản đồ bỏ tập chọn nhiều lô');

// 3) Store: Shift thêm/bớt lô, click thường reset về 1 lô.
const { createSelectionStore } = await import(pathToFileURL(path.join(root, 'public/js/maplibre/lots/selection.js')).href);
const states = new Map();
const fakeMap = { setFeatureState: (ref, patch) => { states.set(String(ref.id), { ...(states.get(String(ref.id)) || {}), ...patch }); } };
const feat = (id) => ({
  id,
  source: 'plan-test',
  sourceLayer: 'lots',
  properties: { i: id, id, file: 'QHPK test', layer: 'DXF_DAT_O', name: 'L' + id },
  geometry: { type: 'Polygon', coordinates: [[[0, 0], [0, 1], [1, 1], [0, 0]]] }
});
const store = createSelectionStore({ map: fakeMap, plans: [] });
const shift = { originalEvent: { shiftKey: true } };
assert.equal(store.applyClick(feat(1), {}), 'single');
assert.equal(store.count, 1);
assert.equal(store.applyClick(feat(2), shift), 'multi', 'Shift+click lô 2 → multi');
assert.equal(store.count, 2);
await new Promise((r) => setTimeout(r, 170)); // qua cửa sổ debounce 150ms
assert.equal(store.applyClick(feat(3), shift), 'multi');
assert.equal(store.count, 3);
assert.deepEqual([1, 2, 3].map((i) => !!states.get(String(i))?.selected), [true, true, true], 'mọi lô chọn có feature-state selected');
await new Promise((r) => setTimeout(r, 170));
assert.equal(store.applyClick(feat(2), shift), 'multi', 'Shift+click lại lô 2 → bỏ chọn');
assert.equal(store.count, 2);
assert.equal(states.get('2').selected, false);
await new Promise((r) => setTimeout(r, 170));
assert.equal(store.applyClick(feat(4), {}), 'multi', 'đang ≥2 lô cùng cấp: click thường vẫn thêm (như Leaflet)');
assert.equal(store.count, 3);
store.clearAll();
assert.equal(store.count, 0);
console.log('test-shift-multi-select: OK');
