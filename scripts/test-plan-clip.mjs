import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as turf from '@turf/turf';
import { geodesicAreaM2 } from '../public/js/workers/lib/measure.js';

const turfApi = {
  polygon: turf.polygon,
  multiPolygon: turf.multiPolygon,
  intersect: turf.intersect,
  difference: turf.difference,
  simplify: turf.simplify,
  unkinkPolygon: turf.unkinkPolygon,
  buffer: turf.buffer,
  featureCollection: turf.featureCollection
};
globalThis.turf = turfApi;
const area = geodesicAreaM2;
const { clipPriority, sanitizeGeom, subtractMasks } = await import('../public/js/planClip.js');

function square(x, y, s) {
  return { type: 'Polygon', coordinates: [[[x, y], [x + s, y], [x + s, y + s], [x, y + s], [x, y]]] };
}

const dirty = {
  type: 'Polygon',
  coordinates: [[[0, 0], [1, 0], [1, 0], [2, 0], [2, 1], [0, 1], [0, 0]]]
};
const cleaned = sanitizeGeom(dirty);
assert.equal(cleaned.type, 'Polygon');
assert.deepEqual(cleaned.coordinates[0], [[0, 0], [2, 0], [2, 1], [0, 1], [0, 0]]);

const subject = square(107.5, 16.45, 0.4);
const bowtie = {
  type: 'Polygon',
  coordinates: [[[107.52, 16.47], [107.56, 16.51], [107.52, 16.51], [107.56, 16.47], [107.52, 16.47]]]
};
const good = square(107.6, 16.55, 0.03);
const collapsed = {
  type: 'Polygon',
  coordinates: [[[107.7, 16.6], [107.7, 16.6], [107.7000001, 16.6], [107.7, 16.6]]]
};

const mixed = await clipPriority(subject, [bowtie, collapsed, good], { minArea: 0.5 });
assert.ok(mixed.skipped >= 1, 'lô tụt đỉnh phải bị bỏ');
const goodPart = mixed.parts.find((p) => p.index === 2);
assert.ok(goodPart, 'lô lành sau lô hỏng vẫn được cắt');
const goodArea = area(good);
assert.ok(Math.abs(goodPart.area - goodArea) / goodArea < 0.02);
const bow = mixed.parts.find((p) => p.index === 0);
assert.ok(bow && bow.area > 1000, 'đa giác tự cắt vẫn cho ra diện tích');
assert.ok(mixed.parts.reduce((s, p) => s + p.area, 0) < area(subject) * 1.05);

const realIntersect = turfApi.intersect;
turfApi.intersect = function intercept(...args) {
  if (JSON.stringify(args).includes('107.777')) throw new RangeError('Maximum call stack size exceeded');
  return realIntersect.apply(this, args);
};
const bad = square(107.777, 16.6, 0.01);
let blew = false;
let stacked;
try {
  stacked = await clipPriority(subject, [bad, good], { minArea: 0.5 });
} catch (err) {
  blew = true;
}
turfApi.intersect = realIntersect;
assert.equal(blew, false, 'tràn ngăn xếp một lô không được thoát ra ngoài');
assert.ok(stacked.skipped >= 1);
assert.ok(stacked.parts.some((p) => p.index === 1));

const splitter = {
  type: 'Polygon',
  coordinates: [[[0.45, -0.1], [0.55, -0.1], [0.55, 1.1], [0.45, 1.1], [0.45, -0.1]]]
};
const tiles = [];
for (let i = 0; i < 16; i++) tiles.push(square(0.02 + (i % 4) * 0.22, 0.02 + Math.floor(i / 4) * 0.22, 0.08));
const many = await clipPriority(square(0, 0, 1), [splitter, ...tiles], { minArea: 1 });
assert.equal(many.skipped, 0);
assert.ok(many.parts.length >= 10);

const stats = fs.readFileSync(new URL('../public/js/planLandStats.js', import.meta.url), 'utf8');
assert.match(stats, /clipPriority\(geometry, shapes/);
assert.match(stats, /clipPriority\(geometry, ordered\.map/);
assert.match(stats, /function skippedHtml/);
assert.match(stats, /pls-skip/);
assert.equal((stats.match(/skippedHtml\(res\.skipped\)/g) || []).length, 2);
assert.match(stats, /const clip = p\.geom/);
assert.doesNotMatch(stats, /sourceGeom \|\| p\.geom/);
assert.match(stats, /qhpk-overlaps\.json/);
assert.match(stats, /Đã loại \$\{fmtArea\(n\)\} vì đồ án cũ bị thay thế/);
assert.match(stats, /import \{ landStatLabel, PENDING_LAND_STAT_LABEL \} from '\.\/lotPopup\.js'/);
assert.match(stats, /landStatLabel\(/);
assert.doesNotMatch(stats, /landLabel\(lot\.layer\)/);
const qh756 = fs.readFileSync(new URL('../public/js/qh756SddLayer.js', import.meta.url), 'utf8');
assert.doesNotMatch(qh756, /featArea\(b\) - featArea\(a\)/);
assert.match(qh756, /feature sau nằm trên/);

function rect(x, y, w, h) {
  return { type: 'Polygon', coordinates: [[[x, y], [x + w, y], [x + w, y + h], [x, y + h], [x, y]]] };
}
const sketch = rect(107.5, 16.45, 0.01, 0.01);
const bottom = rect(107.498, 16.448, 0.014, 0.014);
const road = rect(107.5, 16.454, 0.01, 0.002);
const corner = rect(107.5, 16.45, 0.002, 0.002);
// Thứ tự file: nền, rồi đường, rồi góc (góc nằm trên). clipPriority nhận lớp trên trước.
const pile = await clipPriority(sketch, [corner, road, bottom], { minArea: 0.5 });
const covered = pile.parts.reduce((s, p) => s + p.area, 0);
const geomSum = pile.parts.reduce((s, p) => s + area(p.geom), 0);
const sketchArea = area(sketch);
assert.ok(Math.abs(geomSum - covered) / covered < 0.02, 'diện tích hình highlight = phần có lô');
const restArea = pile.rest ? area(pile.rest) : 0;
assert.ok(Math.abs(covered + restArea - sketchArea) / sketchArea < 0.03, 'các nhóm cộng phần trống = vùng đo');
const top = pile.parts.find((p) => p.index === 0);
const pair = (a, b) => turf.featureCollection([turf.feature(a), turf.feature(b)]);
const topAlone = area(turf.intersect(pair(sketch, corner)));
assert.ok(Math.abs(top.area - topAlone) / topAlone < 0.05, 'lớp trên giữ nguyên phần giao');
const under = pile.parts.find((p) => p.index === 2);
assert.ok(under.area < area(turf.intersect(pair(sketch, bottom))) * 0.95);

const mask = rect(107.5, 16.45, 0.005, 0.01);
const cut = await subtractMasks(sketch, [mask]);
assert.ok(cut.removed.length === 1);
const left = cut.geom ? area(cut.geom) : 0;
assert.ok(left > 0 && left < sketchArea * 0.7);
const removedInside = await clipPriority(sketch, cut.removed, { minArea: 0 });
const removedArea = removedInside.parts.reduce((s, p) => s + p.area, 0);
assert.ok(Math.abs(left + removedArea - sketchArea) / sketchArea < 0.03);

console.log('test-plan-clip: ok');

