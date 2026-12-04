import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as turf from '@turf/turf';

const turfApi = {
  area: turf.area,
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
const { clipPriority, sanitizeGeom } = await import('../public/js/planClip.js');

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
const goodArea = turf.area(good);
assert.ok(Math.abs(goodPart.area - goodArea) / goodArea < 0.02);
const bow = mixed.parts.find((p) => p.index === 0);
assert.ok(bow && bow.area > 1000, 'đa giác tự cắt vẫn cho ra diện tích');
assert.ok(mixed.parts.reduce((s, p) => s + p.area, 0) < turf.area(subject) * 1.05);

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

console.log('test-plan-clip: ok');
