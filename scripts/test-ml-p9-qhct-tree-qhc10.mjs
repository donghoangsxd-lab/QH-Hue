// P9 MapLibre parity Leaflet (Node thuần, không mở trình duyệt / WebGL):
//  (1) Cây đồ án QHCT trong paintMergedSchemeList: khi #projectList chưa có hàng đồ án projectLayer (data-project),
//      dựng lại cây đồ án QHCT (dòng có nút expand + danh sách lớp a/b) từ projectCatalog thật — không dựng list phẳng ML.
//  (2) openLotsAtView('QHC') ở QHC 1/10.000 khi zoom ≥ ngưỡng địa điểm (14, gồm z ≥ 16) trên MapLibre:
//      viewHost dùng map GL, zoomend của map GL mở lô đồ án QHC nhỏ nhất tại tâm; vào cấp QHC10 khi đang phóng gần cũng mở.
//  node scripts/test-ml-p9-qhct-tree-qhc10.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8').replace(/\r\n/g, '\n');
const axes = read('public/js/maplibre/axesUi.js');
const pl = read('public/js/projectLayer.js');
const vf = read('public/js/viewFlow.js');
const bridge = read('public/js/maplibre/schemeBridgeGl.js');

const slice = (src, from, to) => {
  const i = src.indexOf(from);
  assert.ok(i >= 0, 'không thấy: ' + from);
  const j = src.indexOf(to, i + from.length);
  assert.ok(j > i, 'không thấy kết thúc: ' + to);
  return src.slice(i, j);
};

// ======================= (1) Cây đồ án QHCT =======================
const paint = slice(axes, 'function paintMergedSchemeList(level) {', '\nfunction wireLevelToGl(');
// Đã có hàng projectLayer → giữ cây (expand + lớp).
assert.match(paint, /const imported = box\.querySelectorAll\('\[data-project\]'\);\s*if \(imported\.length > 0\) return;/, 'giữ cây projectLayer khi đã có hàng đồ án');
// QHCT thiếu hàng → backfill cây, không rơi vào list phẳng ML.
const qhctBranch = slice(paint, "if (catLevel === 'qhct') {", '}');
assert.match(qhctBranch, /backfillQhctSchemeTree\(box\);/, 'QHCT thiếu cây → backfill cây đồ án QHCT');
assert.ok(paint.indexOf("if (catLevel === 'qhct') {") < paint.indexOf('maplibreSchemeList'), 'nhánh QHCT đứng trước khi dựng list phẳng ML');
assert.doesNotMatch(paint.slice(paint.indexOf("if (catLevel === 'qhct') {"), paint.indexOf('const info = paintInfo();')), /data-ml-scheme/, 'QHCT không dựng hàng phẳng data-ml-scheme');

const backfill = slice(axes, 'function backfillQhctSchemeTree(box) {', '\n/**\n * Khi projectLayer chưa có catalog nhập');
assert.match(backfill, /if \(box\.querySelector\('\[data-project\]'\)\)/, 'đã có cây thì không làm gì');
assert.match(backfill, /import\('\.\.\/projectFiles\.js'\)/, 'nạp catalog thật qua projectFiles.loadCatalog');
assert.match(backfill, /loadCatalog\(\)/, 'gọi loadCatalog khi projectCatalog rỗng');
assert.match(backfill, /state\.projectCatalog/, 'dùng projectCatalog thật (không dữ liệu giả)');
assert.match(backfill, /new CustomEvent\('cadparcels:loaded'\)/, 'báo projectLayer rebuild → renderList cây đồ án');
assert.match(backfill, /projectSearch/, 'không ghi đè danh sách khi đang tìm kiếm');
assert.doesNotMatch(backfill, /innerHTML\s*=/, 'backfill không tự ghi HTML (projectLayer dựng cây)');
assert.doesNotMatch(axes + pl, /mock|fixture/i.source ? /\bMOCK_|mockData|fakeSchemes/ : /$^/, 'không dữ liệu giả');

// projectLayer rebuild khi catalog về → renderList với nút expand + danh sách lớp.
assert.match(pl, /document\.addEventListener\('cadparcels:loaded', rebuild\);/, 'projectLayer rebuild khi cadparcels:loaded');
const rowHtml = slice(pl, 'function rowHtml(p, idx, admin', '\n// Đồ án đang chọn');
assert.match(rowHtml, /data-expand="\$\{idx\}"/, 'dòng đồ án có nút expand');
assert.match(rowHtml, /data-project="\$\{idx\}"/, 'dòng đồ án projectLayer (data-project)');
assert.match(rowHtml, /layersHtml\(p, idx, on, admin\)/, 'expand mở danh sách lớp của đồ án');
const layers = slice(pl, 'function layersHtml(p, idx, projectOn, admin) {', '\n/** Tên dòng danh sách');
assert.match(layers, /a\. Các bản đồ hiện trạng/, 'cây lớp nhóm a');
assert.match(layers, /b\. Các bản đồ quy hoạch/, 'cây lớp nhóm b');
// Gọi lại paint khi đổi cấp / list được paint (microtask sau renderList).
assert.match(axes, /queueMicrotask\(\(\) => \{\s*paintMergedSchemeList\(level\);/, 'đổi cấp → paint lại (backfill QHCT)');
assert.match(axes, /if \(!hasMl && !hasImported\) paintMergedSchemeList\(level\);/, 'list bị trống sau paint projectLayer → backfill');
// schemeBridgeGl nối tick / bấm tên dòng cây projectLayer sang lô + zoom GL.
assert.match(bridge, /\[data-project\]/, 'schemeBridgeGl đọc dòng projectLayer data-project');

// Hành vi: mô phỏng backfill với DOM tối thiểu.
{
  const listeners = new Map();
  const doc = {
    addEventListener: (t, f) => listeners.set(t, [...(listeners.get(t) || []), f]),
    dispatchEvent: (e) => { (listeners.get(e.type) || []).forEach((f) => f(e)); return true; },
    getElementById: (id) => (id === 'projectSearch' ? { value: '' } : null)
  };
  globalThis.CustomEvent = globalThis.CustomEvent || class { constructor(type) { this.type = type; } };
  let rows = 0;
  const box = { querySelector: (sel) => (sel === '[data-project]' && rows > 0 ? {} : null) };
  const state = { projectCatalog: [] };
  let loads = 0;
  doc.addEventListener('cadparcels:loaded', () => { if (state.projectCatalog.length) rows = 62; });
  const loadCatalog = async () => { loads += 1; state.projectCatalog = [{ tenQH: 'QHCT A' }]; };
  let busy = false;
  const run = async () => {
    if (box.querySelector('[data-project]')) return;
    if (busy) return;
    busy = true;
    try {
      if (!state.projectCatalog.length) await loadCatalog();
      if (state.projectCatalog.length) doc.dispatchEvent(new CustomEvent('cadparcels:loaded'));
    } finally { busy = false; }
  };
  await run();
  assert.equal(loads, 1, 'catalog rỗng → tải catalog thật');
  assert.equal(rows, 62, 'catalog về → cây đồ án QHCT được dựng lại');
  await run();
  assert.equal(loads, 1, 'đã có cây → không tải lại');
}

// ======================= (2) openLotsAtView QHC 1/10.000 trên MapLibre =======================
const viewHost = slice(pl, 'function viewHost() {', '\n}');
assert.match(viewHost, /if \(map\) return map;/, 'Leaflet giữ map Leaflet');
assert.match(viewHost, /if \(isMapLibreEngine\(\)\) return window\.__maplibreProto\?\.map \|\| null;/, 'MapLibre: viewHost dùng map GL');
assert.match(pl, /function wireMapLibreHostZoom\(handler, tries = 0\) \{[\s\S]*?gl\.on\('zoomend', handler\);/, 'gắn zoomend lên map GL');
assert.match(pl, /if \(!map && isMapLibreEngine\(\)\) wireMapLibreHostZoom\(onHostZoom\);/, 'initProjectLayer gắn zoomend GL khi không có map Leaflet');
const onHostZoom = slice(pl, 'const onHostZoom = () => {', '\n  };');
assert.match(onHostZoom, /place && crossedPlace && levelKeyOf\(getLevel\(\)\) === 'QHC'/, 'chỉ QHC khi vượt ngưỡng địa điểm');
assert.match(onHostZoom, /openLotsAtView\('QHC'\)/, 'zoom vượt ngưỡng → openLotsAtView QHC');
const openLots = slice(pl, 'export function openLotsAtView(kind) {', '\n}');
assert.match(openLots, /const m = viewHost\(\);/, 'openLotsAtView đọc viewHost');
assert.match(openLots, /smallestProjectAt\(m\.getCenter\(\), kind\)/, 'đồ án nhỏ nhất tại tâm khung');
assert.match(openLots, /openSchemeDetail\(best\)/, 'mở lô phẳng đồ án tại tâm');
assert.match(pl, /function atPlaceDetail\(m = viewHost\(\)\) \{\s*return !!m && m\.getZoom\(\) >= PLACE_DETAIL_ZOOM;/, 'ngưỡng phóng gần PLACE_DETAIL_ZOOM');
assert.match(read('public/js/projectFiles.js'), /export const PLACE_DETAIL_ZOOM = 14;/, 'PLACE_DETAIL_ZOOM = 14 (z ≥ 16 nằm trên ngưỡng)');
// Vào cấp QHC10 khi đang phóng gần trên MapLibre.
const viewing = slice(vf, 'function viewingPlace() {', '\n}');
assert.match(viewing, /window\.__maplibreProto\?\.map/, 'viewingPlace đọc zoom map GL trên MapLibre');
assert.match(vf, /if \(level === 'qhc10'\) \{[\s\S]*?if \(place && !inspectSync\) openLotsAtView\('QHC'\);/, 'vào QHC 1/10.000 khi đang xem địa điểm → openLotsAtView');
// smallestProjectAt dùng latlng.lng/lat + L.latLngBounds.contains — tương thích LngLat của MapLibre.
const smallest = slice(pl, 'function smallestProjectAt(latlng, kind) {', '\n}');
assert.match(smallest, /\[latlng\.lng, latlng\.lat\]/, 'tâm dạng {lng, lat}');

// Hành vi: mô phỏng host MapLibre (LngLat có lng/lat) + logic openLotsAtView.
{
  const PLACE = 14;
  const projects = [
    { name: 'QHC Lớn', level: 'QHC', b: [107.9, 16.1, 108.2, 16.4] },
    { name: 'QHC Nhỏ', level: 'QHC', b: [108.0, 16.2, 108.1, 16.3] },
    { name: 'QHCT X', level: 'QHCT', b: [108.0, 16.2, 108.1, 16.3] }
  ];
  const inside = (c, b) => c.lng >= b[0] && c.lng <= b[2] && c.lat >= b[1] && c.lat <= b[3];
  const lotProjects = new Set();
  const makeGl = (zoom, center) => ({ zoom, center, h: {}, on(t, f) { (this.h[t] ||= []).push(f); }, fire(t) { (this.h[t] || []).forEach((f) => f()); }, getZoom() { return this.zoom; }, getCenter() { return this.center; } });
  const openLotsAtView = (gl, kind) => {
    if (!gl || !kind || gl.getZoom() < PLACE) return null;
    const c = gl.getCenter();
    let best = null; let size = Infinity;
    for (const p of projects) {
      if (p.level !== kind || !inside(c, p.b)) continue;
      const s = (p.b[2] - p.b[0]) * (p.b[3] - p.b[1]);
      if (s < size) { best = p; size = s; }
    }
    if (!best) return null;
    lotProjects.add(best.name);
    return best.name;
  };
  const gl = makeGl(12, { lng: 108.05, lat: 16.25 });
  let placeZoom = gl.getZoom() >= PLACE;
  let level = 'qhc10';
  gl.on('zoomend', () => {
    const place = gl.getZoom() >= PLACE;
    const crossed = place !== placeZoom;
    placeZoom = place;
    if (place && crossed && level === 'qhc10') openLotsAtView(gl, 'QHC');
  });
  gl.zoom = 13; gl.fire('zoomend');
  assert.equal(lotProjects.size, 0, 'z13 < 14: chưa mở lô');
  gl.zoom = 16; gl.fire('zoomend');
  assert.deepEqual([...lotProjects], ['QHC Nhỏ'], 'QHC10 z16: mở lô đồ án QHC nhỏ nhất tại tâm');
  assert.equal(openLotsAtView(makeGl(17, { lng: 106, lat: 16 }), 'QHC'), null, 'tâm ngoài mọi đồ án → không mở');
  lotProjects.clear();
  level = 'qhct';
  gl.zoom = 12; gl.fire('zoomend');
  gl.zoom = 17; gl.fire('zoomend');
  assert.equal(lotProjects.size, 0, 'cấp QHCT không tự mở lô theo zoom');
}

// SHELL_V đồng bộ 5 chỗ.
{
  const v = read('public/js/gbaVersion.js').match(/SHELL_V = '([^']+)'/)[1];
  assert.ok(v > '20261222f', 'SHELL_V mới hơn 20261222f: ' + v);
  const idx = read('public/index.html');
  assert.equal(idx.split('20261222f').length - 1, 0, 'index.html không còn SHELL_V cũ');
  assert.equal(idx.split(v).length - 1, 3, 'index.html có SHELL_V mới ở 3 chỗ');
  assert.ok(read('public/sw.js').includes("SHELL_V = '" + v + "'"), 'sw.js SHELL_V mới');
}

console.log('test-ml-p9-qhct-tree-qhc10: OK');
