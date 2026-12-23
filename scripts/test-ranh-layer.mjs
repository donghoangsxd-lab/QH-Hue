// Lớp «Ranh quy hoạch» MapLibre: nét ranh chỉ từ LineString GeoJSON (không stroke polygon tile),
// hiện/ẩn theo ô chú giải + tick đồ án / tick «Ranh giới quy hoạch», mặc định TẮT khi mở tab.
// Chạy: node scripts/test-ranh-layer.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const mlDir = path.join(root, 'public/js/maplibre');

// ---------- 1. Tĩnh: không còn nét ranh trên polygon vector/PMTiles ----------
const planning = read('public/js/maplibre/planning.js');
assert.doesNotMatch(planning, /syncRanhOutlines/, 'planning không dựng nét ranh từ mảnh tile');
assert.doesNotMatch(planning, /id:\s*ids\.ranh\b/, 'planning không còn lớp line ranh trên PMTiles ranh_do_an');
assert.doesNotMatch(planning, /ranhOutlineFeatures/, 'planning không dùng ranhOutlineFeatures cho mảnh tile');
assert.match(planning, /ringLinesDropClipEdges\(f\.geometry, lineProps, clipZ\)/, 'fallback lô bỏ cạnh clip');
assert.doesNotMatch(planning, /ringLineFeaturesFromGeom\(f\.geometry/, 'không stroke ring thô của mảnh tile');
assert.match(planning, /dropClipEdgeLines\(outlineFeaturesFromPolygon/, 'viền lô bỏ nốt cạnh trùng lưới ô');
assert.match(planning, /Number\.isFinite\(plan\.sourceMaxZoom\) \? plan\.sourceMaxZoom/, 'zoom ô kẹp theo sourceMaxZoom');

for (const f of ['axisLayers.js', 'qhpkRanhGl.js']) {
  const s = fs.readFileSync(path.join(mlDir, f), 'utf8');
  assert.doesNotMatch(s, /ranhDoAn(Qhc|Qhpk)?GeomBySlug|fromRanh/, f + ': không fallback ranh từ mảnh tile ranh_do_an');
  assert.doesNotMatch(s, /querySourceFeatures\('plan-ranh_do_an'/, f + ': không đọc mảnh tile ranh_do_an');
  if (f === 'qhpkRanhGl.js') assert.doesNotMatch(s, /pickBestLotPieces|unionLotGeometry/, f + ': không ghép mảnh tile cho ranh');
}
const axes = read('public/js/maplibre/axisLayers.js');
assert.doesNotMatch(axes, /setPlanVisible\?\.\(\s*'ranh_do_an',\s*true/, 'không bật PMTiles ranh_do_an tạm');
assert.doesNotMatch(read('public/js/maplibre/qhpkRanhGl.js'), /setPlanVisible\?\.\('ranh_do_an', true\)/);
assert.doesNotMatch(read('public/js/maplibre/axesUi.js'), /setPlanVisible\?\.\('ranh_do_an', \(want/, 'axesUi không bật ranh PMTiles');

// Mọi lớp line có id chứa «ranh» phải lấy nguồn GeoJSON LineString (…Outline / outline), không phải nguồn vector.
const lineDefs = [];
for (const f of fs.readdirSync(mlDir).filter((n) => n.endsWith('.js'))) {
  const s = fs.readFileSync(path.join(mlDir, f), 'utf8');
  const re = /id:\s*([^,\n]+),\s*\n\s*type:\s*'line',\s*\n\s*source:\s*([^,\n]+),/g;
  let m;
  while ((m = re.exec(s))) lineDefs.push({ file: f, id: m[1].trim(), source: m[2].trim(), tail: s.slice(m.index, m.index + 400) });
}
const ranhLines = lineDefs.filter((d) => /ranh/i.test(d.id) && ['axisLayers.js', 'qhpkRanhGl.js', 'planning.js'].includes(d.file));
assert.ok(ranhLines.length >= 2, 'tìm thấy lớp line ranh: ' + ranhLines.map((d) => d.id).join(','));
for (const d of ranhLines) {
  assert.match(d.source, /outline|Outline|oid/, d.file + ' ' + d.id + ': nguồn line ranh phải là GeoJSON outline, có: ' + d.source);
  assert.doesNotMatch(d.tail, /'source-layer'/, d.id + ': line ranh không được đọc source-layer vector');
}
for (const sid of ['qhc10RanhOutline', 'qhctRanhOutline']) {
  assert.match(axes, new RegExp('addSource\\(SRC\\.' + sid + ",\\s*\\{ type: 'geojson'"), sid + ' là nguồn geojson');
}
assert.match(read('public/js/maplibre/qhpkRanhGl.js'), /addSource\(SRC\.outline, \{ type: 'geojson'/);
// Lớp line của mọi nhóm tạo ra ẩn sẵn (ranhLayer quyết định hiện) → không nháy khi thêm lại lớp.
assert.match(axes, /visibility: 'none' \},\s*\n\s*paint: \{\s*\n\s*'line-color': \['coalesce'/);
assert.match(read('public/js/maplibre/qhpkRanhGl.js'), /visibility: 'none' \}/);

// ---------- 2. Hình học: bỏ cạnh clip, giữ cạnh thật ----------
const edge = await import(pathToFileURL(path.join(mlDir, 'tileEdgeLine.js')).href);
const z = 14;
const ox = 4096 * 3000;
const oy = 4096 * 1700;
const ring = [[ox, oy + 100], [ox + 2000, oy + 100], [ox + 2000, oy + 1500], [ox, oy + 1500], [ox, oy + 100]]
  .map(([x, y]) => edge.tilePxToLngLat(x, y, z));
const cutPiece = { type: 'Polygon', coordinates: [ring] };
const kept = edge.ringLinesDropClipEdges(cutPiece, { id: 'a' }, z);
assert.equal(kept.length, 1, 'cạnh trên mép ô bị bỏ, còn 1 đường hở');
assert.equal(kept[0].geometry.coordinates.length, 4, '3 cạnh thật còn lại');
const interior = [[ox + 500, oy + 500], [ox + 2000, oy + 500], [ox + 2000, oy + 1700], [ox + 500, oy + 1700], [ox + 500, oy + 500]]
  .map(([x, y]) => edge.tilePxToLngLat(x, y, z));
const keptIn = edge.ringLinesDropClipEdges({ type: 'Polygon', coordinates: [interior] }, {}, z);
assert.equal(keptIn.length, 1);
assert.equal(keptIn[0].geometry.coordinates.length, 5, 'ring nằm trong ô giữ đủ 4 cạnh khép kín');
const dropped = edge.dropClipEdgeLines(edge.ringLineFeaturesFromGeom(cutPiece, { id: 'b' }), z);
assert.equal(dropped.length, 1);
// Ring lệch zoom ô (ô cha z-1 còn giữ khi đang zoom) vẫn bị bỏ cạnh mép.
const px = edge.tilePxToLngLat(ox / 2, oy / 2 + 100, z - 1);
const px2 = edge.tilePxToLngLat(ox / 2, oy / 2 + 900, z - 1);
const edgeLine = [{ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: [px, px2] } }];
assert.equal(edge.dropClipEdgeLines(edge.dropClipEdgeLines(edgeLine, z), z).length, 0, 'cạnh mép ô cha bị bỏ ở zoom con');

// ---------- 3. Điều khiển: mặc định ẨN, ô tổng, nhóm, tick đồ án ----------
const ranh = await import(pathToFileURL(path.join(mlDir, 'ranhLayer.js')).href);
const { RANH_CAP_LAYERS, RANH_CAPS } = ranh;
const catalog = (await import(pathToFileURL(path.join(mlDir, 'planCatalog.js')).href)).allSchemeCatalog();
const qhpkSlug = catalog.find((r) => r.level === 'qhpk').slug;
const qhcSlug = catalog.find((r) => r.level === 'qhc').slug;

const layers = new Map();
for (const cap of RANH_CAPS) {
  for (const id of Object.values(RANH_CAP_LAYERS[cap])) layers.set(id, { visibility: 'none', filter: undefined });
}
const fakeMap = {
  getLayer: (id) => (layers.has(id) ? { id } : undefined),
  setLayoutProperty: (id, k, v) => { layers.get(id)[k] = v; },
  setFilter: (id, f) => { layers.get(id).filter = f; }
};
const hidden = new Set();
const info = { isSchemeVisible: (s) => !hidden.has(s) };
const built = [];
ranh.registerRanhRuntime({ getMap: () => fakeMap, getInfo: () => info });
ranh.registerRanhProviders({
  qhc: async () => { built.push('qhc'); },
  qhpk: async () => { built.push('qhpk'); },
  qhct: async () => { built.push('qhct'); }
});
const vis = (cap) => layers.get(RANH_CAP_LAYERS[cap].line).visibility;

await ranh.onRanhAxisLevel('qhpk');
assert.deepEqual(ranh.getRanhState().visible, [], 'mở tab trục B: ranh mặc định tắt');
assert.equal(vis('qhpk'), 'none');
assert.equal(vis('qhc'), 'none');
assert.equal(vis('qhct'), 'none');
assert.equal(built.length, 0, 'chưa dựng dữ liệu khi nhóm tắt');
assert.equal(ranh.getRanhState().activeCap, 'qhpk');

// Bật từ chú giải → hiện + dựng dữ liệu; nhóm tab khác không bật được.
await ranh.setRanhGroup('qhpk', true);
assert.deepEqual(ranh.getRanhState().visible, ['qhpk']);
assert.equal(vis('qhpk'), 'visible');
assert.ok(built.includes('qhpk'), 'dựng dữ liệu khi bật nhóm');
await ranh.setRanhGroup('qhc', true);
await ranh.setRanhGroup('qhct', true);
assert.deepEqual(ranh.getRanhState().visible, ['qhpk'], 'tab QHPK chỉ có ranh QHPK');
assert.equal(vis('qhc'), 'none');
assert.equal(vis('qhct'), 'none');

// Bỏ tick một đồ án ở panel trái → ranh đồ án đó ẩn (lọc theo slug), đồ án khác giữ.
hidden.add(qhpkSlug);
ranh.applyRanhVisibility();
const f = layers.get(RANH_CAP_LAYERS.qhpk.line).filter;
assert.ok(Array.isArray(f) && f[0] === '!' && JSON.stringify(f).includes(qhpkSlug), 'filter ẩn slug ' + qhpkSlug);
assert.ok(!JSON.stringify(f).includes(qhcSlug));
hidden.delete(qhpkSlug);
ranh.applyRanhVisibility();
assert.equal(layers.get(RANH_CAP_LAYERS.qhpk.line).filter, null, 'tick lại → hết lọc');
assert.equal(ranh.ranhHiddenFilter([]), null);

// Pure: bỏ tick «Ranh giới quy hoạch» → slug ẩn
assert.equal(ranh.ranhSlugIsHidden(true, false), true);
assert.equal(ranh.ranhSlugIsHidden(true, true), false);
assert.equal(ranh.projectLayerWanted(new Set(['X|ranh-gioi']), 'X', 'ranh-gioi'), false);

// Tắt nhóm; đồng bộ lại cùng tab không reset; đổi tab → mặc định tắt lại.
await ranh.setRanhGroup('qhpk', false);
assert.equal(vis('qhpk'), 'none', 'bỏ tick hàng chú giải → ẩn');
await ranh.onRanhAxisLevel('qhpk');
assert.deepEqual(ranh.getRanhState().visible, [], 'đồng bộ lại cùng tab không reset (đã tắt tay)');
await ranh.setRanhGroup('qhpk', true);
assert.deepEqual(ranh.getRanhState().visible, ['qhpk']);
await ranh.onRanhAxisLevel('qhct');
assert.deepEqual(ranh.getRanhState().visible, [], 'đổi tab trục B → mặc định tắt nhóm mới');
assert.equal(vis('qhct'), 'none');
assert.equal(vis('qhpk'), 'none');
await ranh.setRanhGroup('qhct', true);
assert.deepEqual(ranh.getRanhState().visible, ['qhct']);
assert.ok(layers.get(RANH_CAP_LAYERS.qhct.fill).visibility === 'visible', 'fill bắt click theo nhóm');
await ranh.setRanhGroup('qhct', false);
assert.equal(vis('qhct'), 'none', 'bỏ tick hàng chú giải → ẩn');
await ranh.onRanhAxisLevel('qhc25');
for (const cap of RANH_CAPS) assert.equal(vis(cap), 'none', 'ngoài trục B không vẽ ranh');
await ranh.onRanhAxisLevel('qhc10');
assert.deepEqual(ranh.getRanhState().visible, [], 'vào lại trục B → vẫn mặc định tắt');
assert.equal(ranh.getRanhState().activeCap, 'qhc');
await ranh.setRanhGroup('qhc', true);
assert.ok(layers.get(RANH_CAP_LAYERS.qhc.label).visibility === 'visible', 'nhãn QHC theo nhóm khi bật');
assert.equal(vis('qhpk'), 'none');
assert.equal(vis('qhct'), 'none');

// ---------- 4. Nối dây ----------
const html = read('public/index.html');
for (const id of ['legendRanh', 'legendRanhRow_qhc', 'legendRanhRow_qhpk', 'legendRanhRow_qhct', 'chk_ranh_qhc', 'chk_ranh_qhpk', 'chk_ranh_qhct']) {
  assert.ok(html.includes('id="' + id + '"'), 'index.html thiếu #' + id);
}
assert.ok(!html.includes('chk_ranhAll'), 'không còn hàng «Toàn bộ ranh quy hoạch»');
for (const cap of ['qhc', 'qhpk', 'qhct']) {
  assert.match(html, new RegExp('id="legendRanhRow_' + cap + '" hidden'), 'hàng ' + cap + ' ẩn sẵn trong HTML');
}
const ranhSrc = read('public/js/maplibre/ranhLayer.js');
assert.match(ranhSrc, /row\.hidden = !\(axisActive && cap === activeCap\)/, 'chú giải theo tab');
assert.doesNotMatch(ranhSrc, /setRanhAll/);
assert.match(ranhSrc, /projectLayerWanted|ranhSlugIsHidden/, 'lọc theo tick ranh-gioi cây đồ án');
assert.match(ranhSrc, /groups\[cap\] = false/, 'cold open tắt nhóm ranh');
assert.match(read('public/js/projectLayer.js'), /function applyDefaultRanhOff/, 'checkbox ranh mặc định tắt');
assert.match(read('public/css/style.css'), /\.legend-ranh \.tt16-row\[hidden\]/);
assert.doesNotMatch(html, /<div class="legend-sub">Ranh quy hoạch<\/div>/, 'bỏ đầu mục «Ranh quy hoạch» (chỉ có 1 mục con)');
assert.match(html, /tt16-frame-ranh-qhct/);
assert.match(read('public/css/style.css'), /\.tt16-frame-ranh-qhc/);
const axesUi = read('public/js/maplibre/axesUi.js');
assert.match(axesUi, /onRanhAxisLevel\(level\)/);
assert.match(axesUi, /wireRanhLegend\(\)/);
assert.match(planning, /queueRanhApply\(\)/);
const bridge = read('public/js/maplibre/schemeBridgeGl.js');
assert.doesNotMatch(bridge, /'plan-ranh_do_an-ranh'\s*\n/);
// projectLayer chỉ dynamic-import ranhLayer (MapLibre); không static import.
assert.doesNotMatch(read('public/js/projectLayer.js'), /from ['"].*ranhLayer/);
assert.match(read('public/js/projectLayer.js'), /maplibre\/ranhLayer\.js/);

console.log('test-ranh-layer: ok');
