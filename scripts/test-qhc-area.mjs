import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as turf from '@turf/turf';
import {
  zoneAreaHa, zoneAreaHtml, framePointKind, framePointSvg,
  visionParcelFeatures, classifyVisionParcel, visionColor, GREEN_COLOR, WATER_KINDS
} from '../public/js/qhc2045.js';

assert.equal(framePointKind('Bến thuyền'), 'boat');
assert.equal(framePointKind('Bãi đỗ xe'), 'parking');
assert.equal(framePointKind('Trạm cấp nước'), '');
assert.match(framePointSvg('boat'), /<circle /);
assert.match(framePointSvg('boat'), /M12 5\.2v10\.2/);
assert.match(framePointSvg('parking'), />P</);
assert.match(framePointSvg('parking', true), /stroke-dasharray/);
assert.equal(framePointSvg('other'), '');

assert.equal(zoneAreaHa({ a: 12.5 }, 1), 12.5);
assert.equal(zoneAreaHa({ a: 0 }, 25000), 2.5);
assert.equal(zoneAreaHa({}, 10000), 1);
assert.equal(zoneAreaHa({}, 0), null);
assert.equal(zoneAreaHa(null, NaN), null);

const html = zoneAreaHtml({}, 12345670);
assert.match(html, /^<div class="qhc-pop-area">Diện tích: <b>1\.234,57 ha<\/b><\/div>$/);
assert.match(zoneAreaHtml({ a: 8.2 }, 0), /8,20 ha/);
assert.equal(zoneAreaHtml({}, 0), '');

const layer = fs.readFileSync(new URL('../public/js/qhc2045Layer.js', import.meta.url), 'utf8');
// Thẻ vùng 1/25.000 và lô 1/10.000: ha qua formatPlanArea (2 số vi-VN).
assert.match(layer, /zoneAreaHa\(f\.properties, areaM2\)/);
assert.match(layer, /formatPlanArea\(p\.a, true, 'ha'\)/);
const lot = layer.slice(layer.indexOf('function qhcLotCardHtml'), layer.indexOf('const qhcFeatIds'));
const lotMetrics = lot.slice(lot.indexOf('metricCellsHtml(['), lot.indexOf('])}') + 3);
assert.match(lotMetrics, /label:\s*'Diện tích'/);
assert.match(lotMetrics, /label:\s*'Tiểu vùng'/);
assert.equal([...lotMetrics.matchAll(/label:\s*'/g)].length, 2);
assert.doesNotMatch(lotMetrics, /label:\s*'Khu'|label:\s*'Giai đoạn'/);
assert.doesNotMatch(lot, /qhc-pop-src/);
assert.match(lot, /landUseBannerHtml\(land\.label/);
const vision = layer.slice(layer.indexOf('function qhcVisionCardHtml'), layer.indexOf('function qhcLayerDossier'));
const visionMetrics = vision.slice(vision.indexOf('metricCellsHtml(['), vision.indexOf('])}') + 3);
assert.match(visionMetrics, /label:\s*'Diện tích'/);
assert.match(visionMetrics, /label:\s*'Phường, xã'/);
assert.equal([...visionMetrics.matchAll(/label:\s*'/g)].length, 2);
assert.doesNotMatch(visionMetrics, /Vùng chức năng|Loại không gian|Tên vùng/);
assert.doesNotMatch(vision, /qhc-pop-src/);
assert.match(vision, /landUseBannerHtml\(zone/);
assert.match(vision, /classifyVisionParcel\(f, data\.vision\?\.cats\)/);
assert.match(layer, /visionParcelFeatures\(v\.features\)/);
assert.match(layer, /visionParcelFeatures\(pack\.features \|\| \[\]\)/);
assert.doesNotMatch(layer, /L === 'v'/);
const qh756 = fs.readFileSync(new URL('../public/js/qh756SddLayer.js', import.meta.url), 'utf8');
assert.doesNotMatch(qh756, /visionParcelFeatures|classifyVisionParcel/);
assert.match(layer, /analyzeParcelPlan\(geometry, \{ level: 'QHC'/);

// Thửa chồng cây xanh + mặt nước + rừng (L v) + biển + ranh. Cây xanh nằm trên, biển không tính.
const poly = (ring) => ({ type: 'Polygon', coordinates: [[...ring, ring[0]]] });
const parcel = poly([[0, 0], [0, 1], [1, 1], [1, 0]]);
const cats = { zones: ['Khu vực rừng sản xuất', 'Giao thông'], funcs: ['sản xuất'] };
const forest = { type: 'Feature', properties: { L: 'v', k: 0, f: 0 }, geometry: poly([[0, 0], [0, 1], [0.6, 1], [0.6, 0]]) };
const traffic = { type: 'Feature', properties: { L: 'v', k: 1, f: -1, n: 'Đường vành' }, geometry: poly([[0.85, 0], [0.85, 1], [1, 1], [1, 0]]) };
const water = { type: 'Feature', properties: { L: 'n', k: 0, n: 'Hồ A' }, geometry: poly([[0, 0], [0, 0.2], [1, 0.2], [1, 0]]) };
const sea = { type: 'Feature', properties: { L: 'n', k: 2 }, geometry: poly([[0, 0], [0, 1], [1, 1], [1, 0]]) };
const green = { type: 'Feature', properties: { L: 'x', k: 2, a: 12 }, geometry: poly([[0.2, 0.2], [0.2, 0.9], [0.75, 0.9], [0.75, 0.2]]) };
const line = { type: 'Feature', properties: { L: 'r', k: 0 }, geometry: { type: 'LineString', coordinates: [[0, 0], [1, 1]] } };
const point = { type: 'Feature', properties: { L: 'd', n: 'Điểm' }, geometry: { type: 'Point', coordinates: [0.5, 0.5] } };
const zones = visionParcelFeatures([sea, line, green, point, water, traffic, forest]);
assert.deepEqual(zones.map(f => `${f.properties.L}${f.properties.k}`), ['v1', 'v0', 'n0', 'x2']);
const greenInfo = classifyVisionParcel(green, cats);
assert.equal(greenInfo.label, 'Không gian cây xanh');
assert.equal(greenInfo.color, GREEN_COLOR);
const waterInfo = classifyVisionParcel(water, cats);
assert.equal(waterInfo.label, WATER_KINDS[0].label);
assert.equal(waterInfo.color, WATER_KINDS[0].color);
assert.equal(waterInfo.name, 'Hồ A');
const forestInfo = classifyVisionParcel(forest, cats);
assert.equal(forestInfo.label, 'Khu vực rừng sản xuất');
assert.equal(forestInfo.color, visionColor('Khu vực rừng sản xuất'));
assert.equal(classifyVisionParcel(sea, cats).label, 'Mặt nước biển');

const shape = turf.feature(parcel);
const total = turf.area(shape);
let rest = shape;
const rows = new Map();
for (let i = zones.length - 1; i >= 0 && rest; i--) {
  const inter = turf.intersect(turf.featureCollection([rest, zones[i]]));
  const a = inter ? turf.area(inter) : 0;
  if (a < 0.5) continue;
  const info = classifyVisionParcel(zones[i], cats);
  const row = rows.get(info.label) || { label: info.label, color: info.color, area: 0 };
  row.area += a;
  rows.set(info.label, row);
  rest = turf.difference(turf.featureCollection([rest, zones[i]]));
}
const none = rest ? turf.area(rest) : 0;
const byLabel = Object.fromEntries([...rows].map(([k, v]) => [k, v.area / total]));
assert.ok(byLabel['Không gian cây xanh'] > 0.3, 'cây xanh phải chiếm phần chồng, không rơi vào phần còn lại');
assert.ok(byLabel[WATER_KINDS[0].label] > 0.05, 'mặt nước nội địa phải có dòng riêng');
assert.ok(byLabel['Khu vực rừng sản xuất'] > 0.05, 'rừng (L v) vẫn được tính');
assert.equal(byLabel['Mặt nước biển'], undefined);
assert.ok(none / total < 0.12, 'phần ngoài vùng chỉ còn khoảng trống thật');
assert.equal(rows.get('Không gian cây xanh').color, GREEN_COLOR);
assert.equal(rows.get(WATER_KINDS[0].label).color, WATER_KINDS[0].color);
console.log('ok');
