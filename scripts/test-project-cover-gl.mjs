// Thẩm định chỉ tiêu đồ án trên MapLibre: độ phủ hạ tầng (đất ở xanh/đỏ + vùng phủ) và viền lô cơ sở đang xét.
// Gốc lỗi: projectCover.showProjectCover chỉ vẽ bằng Leaflet (L.featureGroup trên map/planMap Leaflet) → MapLibre không có gì.
// Chạy: node scripts/test-project-cover-gl.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

// ---------- 1. Tĩnh ----------
const cover = read('public/js/projectCover.js');
assert.match(cover, /from '\.\/maplibre\/projectCoverGl\.js'/, 'projectCover nối với lớp MapLibre');
assert.match(cover, /if \(isMapLibreEngine\(\)\) \{\s*showCoverGl\(result\);/, 'showProjectCover rẽ nhánh MapLibre');
assert.ok(cover.indexOf('showCoverGl(result)') < cover.indexOf('L.featureGroup()'), 'nhánh MapLibre chạy trước nhánh Leaflet');
assert.match(cover, /clearCoverGl\(\);\s*\n\s*coverLayers\.forEach/, 'clearProjectCover gỡ cả lớp MapLibre');
assert.match(cover, /facilityGeoms: facilities\.map/, 'computeProjectCover trả hình học lô cơ sở để tô viền');
assert.match(read('public/index.html'), /id="coverLegendFac"/, 'chú giải có dòng lô cơ sở');
assert.match(read('public/css/style.css'), /\.cover-swatch\.is-fac/);

// ---------- 2. Chạy thật với map giả ----------
const sources = [];
function fakeMap() {
  const m = { sources: new Map(), layers: [], handlers: {} };
  m.getSource = (id) => m.sources.get(id);
  m.addSource = (id, spec) => {
    const s = { spec, data: spec.data, setData(d) { s.data = d; } };
    m.sources.set(id, s);
  };
  m.getLayer = (id) => (id === 'slot-tools' ? { id } : m.layers.find((l) => l.id === id));
  m.addLayer = (spec, before) => { m.layers.push({ ...spec, before }); };
  m.on = (ev, fn) => { (m.handlers[ev] ||= []).push(fn); };
  return m;
}
const gl = fakeMap();
globalThis.window = { __qhMapEngine: 'maplibre', __maplibreProto: { map: gl, planMap: null } };
globalThis.document = { body: { classList: { contains: () => false } }, documentElement: { dataset: {} } };
const mod = await import(pathToFileURL(path.join(root, 'public/js/maplibre/projectCoverGl.js')).href);
const sq = (x, y, d = 0.001) => ({ type: 'Polygon', coordinates: [[[x, y], [x + d, y], [x + d, y + d], [x, y + d], [x, y]]] });
const result = {
  coveredGeom: sq(107.5, 16.4, 0.01),
  gapGeom: sq(107.52, 16.4, 0.01),
  housingCoveredGeom: sq(107.501, 16.401),
  housingGapGeom: sq(107.521, 16.401),
  facilityGeoms: [sq(107.505, 16.405), sq(107.506, 16.406)],
  label: 'Trường Mầm non'
};
const fc = mod.buildCoverFeatures(result);
const kinds = fc.features.map((f) => f.properties.kind);
for (const k of ['zoneIn', 'zoneOut', 'in', 'out', 'edge']) assert.ok(kinds.includes(k), 'có ' + k);
assert.equal(kinds.filter((k) => k === 'facility').length, 2, 'mỗi lô cơ sở một feature viền');
assert.equal(mod.buildCoverFeatures(null).features.length, 0);
// Không có đất ở → vẽ phần phủ/khoảng trống của cả ranh
const noHousing = mod.buildCoverFeatures({ coveredGeom: result.coveredGeom, gapGeom: result.gapGeom });
assert.deepEqual(noHousing.features.map((f) => f.properties.kind).sort(), ['edge', 'in', 'out', 'zoneIn', 'zoneOut']);

assert.equal(mod.showCoverGl(result), true, 'vẽ được trên map MapLibre');
assert.equal(gl.sources.get(mod.COVER_SRC).spec.type, 'geojson', 'nguồn GeoJSON trong bộ nhớ, không đọc tile');
assert.equal(gl.sources.get(mod.COVER_SRC).data.features.length, fc.features.length);
const ids = gl.layers.map((l) => l.id);
for (const id of Object.values(mod.COVER_LAYERS)) assert.ok(ids.includes(id), 'có lớp ' + id);
assert.ok(gl.layers.every((l) => l.source === mod.COVER_SRC && l.before === 'slot-tools'), 'mọi lớp trên nguồn riêng, dưới nhóm công cụ');
const housing = gl.layers.find((l) => l.id === mod.COVER_LAYERS.housing);
assert.deepEqual(housing.paint['fill-color'].slice(0, 1), ['case']);
assert.ok(JSON.stringify(housing.paint['fill-color']).includes('#00c853') && JSON.stringify(housing.paint['fill-color']).includes('#e53935'), 'xanh/đỏ');
// Gọi lại không nhân đôi lớp; xoá thì trả nguồn rỗng, không gỡ lớp khác.
const n = gl.layers.length;
mod.showCoverGl(result);
assert.equal(gl.layers.length, n, 'không thêm lớp trùng');
mod.clearCoverGl();
assert.equal(gl.sources.get(mod.COVER_SRC).data.features.length, 0, 'clear → nguồn rỗng');
// Đổi style làm mất nguồn → dựng lại từ dữ liệu đang giữ.
mod.showCoverGl(result);
gl.sources.delete(mod.COVER_SRC);
gl.layers.length = 0;
gl.handlers.styledata.forEach((fn) => fn());
assert.equal(gl.sources.get(mod.COVER_SRC)?.data.features.length, fc.features.length, 'dựng lại sau khi đổi style');
console.log('test-project-cover-gl: OK');
