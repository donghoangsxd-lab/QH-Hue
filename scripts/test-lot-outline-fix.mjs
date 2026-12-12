#!/usr/bin/env node
/**
 * Kiểm tra quy tắc big-lot (lô/vùng nhiều tile):
 *  - BUG 1: planning.js nâng line layer lên trên fill, bỏ maxzoom trên GeoJSON outline.
 *  - BUG 2: qhc25FullFeature trả geometry đầy đủ; lots/index.js dùng full geom cho QHC25.
 * node scripts/test-lot-outline-fix.mjs
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { indexQhc25Features, qhc25FullFeature, indexQh756Features, qh756FullFeature }
  from '../public/js/maplibre/qh756Pick.js';
import { ringLineFeaturesFromGeom } from '../public/js/maplibre/tileEdgeLine.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

// --- 1. indexQhc25Features / qhc25FullFeature ---

const makePoly = (dx) => ({
  type: 'Polygon',
  coordinates: [[[107.58 + dx, 16.46], [107.59 + dx, 16.46],
    [107.59 + dx, 16.47], [107.58 + dx, 16.47], [107.58 + dx, 16.46]]]
});

const makeMp = () => ({
  type: 'MultiPolygon',
  coordinates: [
    [[[107.60, 16.46], [107.61, 16.46], [107.61, 16.47], [107.60, 16.47], [107.60, 16.46]]],
    [[[107.62, 16.47], [107.63, 16.47], [107.63, 16.48], [107.62, 16.48], [107.62, 16.47]]]
  ]
});

const visionFc = {
  type: 'FeatureCollection',
  features: [
    { type: 'Feature', id: 1, properties: { id: 1, name: 'Vùng A' }, geometry: makePoly(0) },
    { type: 'Feature', id: 2, properties: { id: 2, name: 'Vùng B' }, geometry: makePoly(0.02) },
    { type: 'Feature', id: 3, properties: { id: 3, name: 'Vùng C (MP)' }, geometry: makeMp() }
  ]
};

indexQhc25Features(visionFc);

// 0-based index: feature[0] ↔ id '0', feature[1] ↔ id '1', feature[2] ↔ id '2'
const f0 = qhc25FullFeature(0);
assert.ok(f0, 'feature 0 phải tìm được');
assert.equal(f0.properties.name, 'Vùng A');

const f1 = qhc25FullFeature(1);
assert.equal(f1.properties.name, 'Vùng B');

const f2 = qhc25FullFeature(2);
assert.ok(f2, 'feature 2 (MultiPolygon) phải tìm được');
assert.equal(f2.geometry.type, 'MultiPolygon');

assert.equal(qhc25FullFeature(99), null, 'id không tồn tại trả null');
assert.equal(qhc25FullFeature(null), null, 'null id trả null');

// re-index sau refreshQhc25VisionColors (giữ ổn định)
indexQhc25Features(visionFc);
assert.equal(qhc25FullFeature(1).properties.name, 'Vùng B', 're-index ổn định');

// --- 2. ringLineFeaturesFromGeom chấp nhận MultiPolygon ---

const mpRings = ringLineFeaturesFromGeom(makeMp(), { role: 'sel' });
assert.ok(mpRings.length >= 2, 'MultiPolygon → ít nhất 2 ring LineString');
for (const r of mpRings) {
  assert.equal(r.geometry.type, 'LineString', 'ring là LineString');
  const coords = r.geometry.coordinates;
  assert.ok(coords.length >= 4, 'ring có ít nhất 4 điểm');
  const first = coords[0];
  const last = coords[coords.length - 1];
  assert.ok(
    Math.abs(first[0] - last[0]) < 1e-9 && Math.abs(first[1] - last[1]) < 1e-9,
    'ring đóng: điểm đầu = điểm cuối'
  );
}

// Polygon đơn → 1 ring đóng
const polyRings = ringLineFeaturesFromGeom(makePoly(0), { role: 'sel' });
assert.equal(polyRings.length, 1);
{
  const c = polyRings[0].geometry.coordinates;
  const first = c[0]; const last = c[c.length - 1];
  assert.ok(Math.abs(first[0] - last[0]) < 1e-9, 'polygon ring đóng');
}

// --- 3. Kiểm tra cấu trúc code ---

const planning = read('public/js/maplibre/planning.js');

// BUG 1a: lớp GeoJSON outline (ids.line) dùng 'line-cap': 'butt' (khác ranh 'round').
// Sau 'line-cap': 'butt' và 'line-join': 'round' không được có maxzoom: maxz.
const lineCapBlock = planning.match(/"line-cap":\s*'butt'[\s\S]{0,600}?\}\s*\/\/ Không đặt maxzoom/);
assert.ok(
  lineCapBlock || !planning.includes('maxzoom: maxz\n    }, before);\n\n    // Viền chọn'),
  'BUG1a: block ids.line tồn tại'
);
// Đảm bảo chuỗi kết thúc block cũ (maxzoom điều kiện) không còn trong ids.line:
assert.doesNotMatch(
  planning,
  /'line-cap': 'butt'[\s\S]{0,500}\.\.\.\(maxz > minz \? \{ maxzoom: maxz \} : \{\}\)/,
  'BUG1a: GeoJSON outline line (line-cap butt) không được đặt maxzoom điều kiện'
);

// BUG 1b: có raisePlanLines để nâng viền lên trên fill.
assert.match(planning, /raisePlanLines/, 'BUG1b: raisePlanLines tồn tại trong planning.js');
assert.match(planning, /moveLayer.*ANCHOR\.admin/, 'BUG1b: moveLayer(..., ANCHOR.admin) dùng để nâng viền');

// BUG 1c: raisePlanLines gọi sau vòng lặp mount ban đầu.
assert.match(
  planning,
  /ensurePlanMounted\(plan\);[\s\S]{0,200}raisePlanLines\(\)/,
  'BUG1c: raisePlanLines() gọi sau ensurePlanMounted trong vòng boot'
);

// BUG 1d: setPlanVisible cũng gọi raisePlanLines khi lazy-mount.
assert.match(
  planning,
  /setPlanVisible[\s\S]{0,300}raisePlanLines/,
  'BUG1d: setPlanVisible gọi raisePlanLines khi plan mới mount'
);

const qhPick = read('public/js/maplibre/qh756Pick.js');
assert.match(qhPick, /indexQhc25Features/, 'BUG2: indexQhc25Features xuất hiện trong qh756Pick.js');
assert.match(qhPick, /qhc25FullFeature/, 'BUG2: qhc25FullFeature xuất hiện trong qh756Pick.js');
assert.match(qhPick, /export function indexQhc25Features/, 'BUG2: indexQhc25Features được export');
assert.match(qhPick, /export function qhc25FullFeature/, 'BUG2: qhc25FullFeature được export');

const axes = read('public/js/maplibre/axisLayers.js');
assert.match(axes, /indexQhc25Features/, 'BUG2: axisLayers.js import/gọi indexQhc25Features');
// Gọi sau enrichVisionFeatures trong loadVisionFc và refreshQhc25VisionColors
assert.match(
  axes,
  /enrichVisionFeatures\(raw\);[\s\S]{0,30}indexQhc25Features/,
  'BUG2: indexQhc25Features gọi sau enrichVisionFeatures trong loadVisionFc'
);
assert.match(
  axes,
  /enrichVisionFeatures\(rawVisionFc\);[\s\S]{0,30}indexQhc25Features/,
  'BUG2: indexQhc25Features gọi sau enrichVisionFeatures trong refreshQhc25VisionColors'
);

const lotsIdx = read('public/js/maplibre/lots/index.js');
assert.match(lotsIdx, /qhc25FullFeature/, 'BUG2: lots/index.js import qhc25FullFeature');
// geomForOutline xử lý axis-qhc25-vision
assert.match(
  lotsIdx,
  /axis-qhc25-vision[\s\S]{0,120}qhc25FullFeature/,
  'BUG2: geomForOutline dùng qhc25FullFeature cho axis-qhc25-vision'
);
// outlineLineFeats và setOutlineData chấp nhận MultiPolygon
assert.match(
  lotsIdx,
  /MultiPolygon/,
  'BUG2: lots/index.js chấp nhận MultiPolygon trong outline'
);
// enrich() swap geometry
assert.match(
  lotsIdx,
  /geometry: full\.geometry/,
  'BUG2: enrich() hoán đổi geometry QHC25 bằng full geometry'
);

// --- 4. SHELL_V nhất quán ---

const gbaV = read('public/js/gbaVersion.js');
const swJs = read('public/sw.js');
const indexHtml = read('public/index.html');

const vMatch = gbaV.match(/SHELL_V\s*=\s*'([^']+)'/);
assert.ok(vMatch, 'gbaVersion.js có SHELL_V');
const shellV = vMatch[1];

assert.match(swJs, new RegExp(`SHELL_V\\s*=\\s*'${shellV}'`), 'sw.js SHELL_V khớp gbaVersion.js');
assert.ok(indexHtml.includes(shellV), `index.html chứa SHELL_V ${shellV}`);
// Phải xuất hiện ít nhất 3 lần trong index.html (style.css?v=, purge, app.js?v=)
const occurrences = (indexHtml.match(new RegExp(shellV, 'g')) || []).length;
assert.ok(occurrences >= 3, `index.html chứa SHELL_V ít nhất 3 lần (thực tế: ${occurrences})`);

console.log(`test-lot-outline-fix: ok (SHELL_V=${shellV})`);
