/**
 * CB-137: chống tái phát MapLibre trục A — màu loại III cam; click handler;
 * tô phần đô thị (u.part); ranh loại I Huế giữ mọi vành polygon.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';

const root = new URL('..', import.meta.url);
const read = (rel) => fs.readFileSync(new URL(rel, root), 'utf8');

const axis = read('public/js/maplibre/axisLayers.js');
const axesUi = read('public/js/maplibre/axesUi.js');
const gp = read('public/js/generalPlanUi.js');
const pick = read('public/js/adminMapPick.js');
const lots = read('public/js/maplibre/lots/index.js');
const urbanLayer = read('public/js/urbanAreaLayer.js');
const urbanStatus = read('public/js/urbanStatus.js');

// --- Màu phân loại: khớp Leaflet urbanAreaLayer ---
assert.match(urbanLayer, /LEVEL_FILL\s*=\s*\{\s*II:\s*'#ef4444',\s*III:\s*'#fb923c'\s*\}/);
assert.match(urbanLayer, /RURAL_FILL\s*=\s*'#4ade80'/);
assert.match(axis, /LEVEL_FILL\s*=\s*\{\s*II:\s*'#ef4444',\s*III:\s*'#fb923c'\s*\}/);
assert.match(axis, /RURAL_FILL\s*=\s*'#4ade80'/);
assert.match(axis, /function buildUrbanAreaFills/);
assert.match(axis, /axis-urban-areas-fill|LYR\.urbanFill/);
assert.match(axis, /u\.part/);
assert.match(axis, /export \{ LEVEL_FILL/);

const LEVEL_FILL = { II: '#ef4444', III: '#fb923c' };

// URBANS_614: các đô thị part loại III phải có trong nguồn + buildUrbanAreaFills logic
assert.match(urbanStatus, /id:\s*'sia'[\s\S]*?cls:\s*'III'[\s\S]*?part:\s*true/);
assert.match(urbanStatus, /id:\s*'a-luoi'[\s\S]*?cls:\s*'III'[\s\S]*?part:\s*true/);
assert.match(urbanStatus, /id:\s*'khe-tre'[\s\S]*?cls:\s*'III'[\s\S]*?part:\s*true/);
assert.match(urbanStatus, /id:\s*'phu-loc'[\s\S]*?cls:\s*'III'[\s\S]*?part:\s*true/);

const fc = JSON.parse(fs.readFileSync(new URL('public/data/urban614.geojson', root), 'utf8'));
const partIds = ['sia', 'a-luoi', 'khe-tre', 'phu-loc', 'loc-son', 'lang-co', 'phu-da'];
for (const id of partIds) {
  const f = fc.features.find((x) => x.properties?.id === id);
  assert.ok(f, `urban614 có ${id}`);
  assert.notEqual(f.geometry?.type, 'Point', `${id} có polygon tô`);
}
assert.equal(LEVEL_FILL.III, '#fb923c');

// buildUrbanAreaFills phải dùng LEVEL_FILL[u.cls] khi u.part
assert.match(axis, /const fill = u\.part \? LEVEL_FILL\[u\.cls\]/);
assert.match(axis, /fillColor:\s*fill/);

// Ranh loại I Huế: tolerance 0; MultiLineString mọi vành (outer+hole+mảnh)
assert.match(axis, /tolerance:\s*0/);
assert.match(axis, /urbanOutlineLines\(/);
assert.match(axis, /for \(const ring of g\.coordinates/);
assert.match(axis, /MultiPolygon/);
assert.match(axis, /URBAN_CLS_RANK|CLS_RANK/);
assert.match(axis, /export function paintUrbanScope/);
assert.match(axis, /export function clearUrbanScope/);

const hue = fc.features.find((f) => f.properties?.id === 'hue');
assert.ok(hue, 'urban614 có feature hue');
assert.ok(hue.geometry?.type === 'Polygon' || hue.geometry?.type === 'MultiPolygon');
const ring0 = hue.geometry.type === 'Polygon'
  ? hue.geometry.coordinates[0]
  : hue.geometry.coordinates[0][0];
assert.ok(ring0.length > 100, `ranh Huế đủ đỉnh (${ring0.length})`);

// --- Click handler MapLibre ---
assert.match(axesUi, /function wireAdminUrbanClick/);
assert.match(axesUi, /consumeAdminHybridClick/);
assert.match(axesUi, /qh:urban-pick/);
assert.match(axesUi, /wireAdminUrbanClick\(\)/);
assert.match(axesUi, /adminUrbanClickBound|mlAdminUrbanClickBound/);
assert.match(axesUi, /paintUrbanScope/);
assert.match(lots, /dothi-browse/);
assert.match(lots, /dvhc-browse/);

// --- paintGeom / chọn list trên ML ---
assert.match(gp, /function isMapLibreEngine/);
assert.match(gp, /paintUrbanScope/);
assert.match(gp, /function openUrbanInfoCard/);
assert.match(pick, /openAdminInfoCard\(\{\s*kind:\s*'urban'/);

console.log('test-maplibre-axis-a-urban: ok', {
  hueVerts: ring0.length,
  partSample: partIds
});
