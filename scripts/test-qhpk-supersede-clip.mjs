// Cắt lô đồ án thua: giao một phần → còn phần ngoài; nằm trọn → bỏ; không chồng mask.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  MIN_KEEP_M2,
  clipParcelGeom,
  clipParcelsAgainstMask,
  masksByLoser,
  areaM2
} from '../public/js/qhpkSupersedeClip.js';

function rect(minX, minY, maxX, maxY) {
  return {
    type: 'Polygon',
    coordinates: [[
      [minX, minY], [maxX, minY], [maxX, maxY], [minX, maxY], [minX, minY]
    ]]
  };
}

// Lô cũ lớn (0–10) × (0–4); mask đồ án mới phủ nửa phải (5–10)×(0–4).
const oldLot = rect(0, 0, 10, 4);
const newMask = rect(5, 0, 10, 4);

const partial = clipParcelGeom(oldLot, newMask);
assert.equal(partial.status, 'clip');
assert.ok(partial.geometry);
assert.ok(partial.areaAfter > MIN_KEEP_M2);
assert.ok(partial.areaAfter < partial.areaBefore);
// Phần còn lại phải nằm trái mask (x < 5).
{
  const ring = partial.geometry.type === 'Polygon'
    ? partial.geometry.coordinates[0]
    : partial.geometry.coordinates[0][0];
  const xs = ring.map((c) => c[0]);
  assert.ok(Math.max(...xs) <= 5.0001, `remnant maxX=${Math.max(...xs)}`);
}

const inside = clipParcelGeom(rect(6, 1, 9, 3), newMask);
assert.equal(inside.status, 'drop');

const outside = clipParcelGeom(rect(0, 0, 2, 2), newMask);
assert.equal(outside.status, 'keep');

const bag = clipParcelsAgainstMask(
  [
    { id: 'a', layer: 'O', geometry: oldLot, area: 999 },
    { id: 'b', layer: 'O', geometry: rect(6, 1, 9, 3) },
    { id: 'c', layer: 'O', geometry: rect(0, 0, 1, 1) }
  ],
  newMask
);
assert.equal(bag.stats.clipped, 1);
assert.equal(bag.stats.droppedWhole, 1);
assert.equal(bag.stats.kept, 1);
assert.equal(bag.parcels.length, 2);
assert.equal(bag.parcels.find((p) => p.id === 'a').clipStatus, 'partial');
assert.match(bag.parcels.find((p) => p.id === 'a').clipNote, /còn hiệu lực/);
// Thuộc tính gốc giữ nguyên (diện tích sheet có thể khác hình hiển thị).
assert.equal(bag.parcels.find((p) => p.id === 'a').area, 999);

const overlapDoc = JSON.parse(fs.readFileSync('public/data/qhpk-overlaps.json', 'utf8'));
const byLoser = masksByLoser(overlapDoc.pairs);
assert.ok(byLoser.size >= 10);
const kim = byLoser.get('qhpk-kim-long-b479902d');
assert.ok(kim && kim.length >= 1);
assert.ok(areaM2(kim[0].geom) > 200);

const viaMasks = clipParcelsAgainstMask(
  [{ id: 'a', layer: 'O', geometry: oldLot, area: 999 }],
  null,
  { masks: [{ geom: newMask, bbox: [5, 0, 10, 4] }] }
);
assert.equal(viaMasks.stats.clipped, 1);

const src = fs.readFileSync('scripts/build-qhpk-pmtiles.mjs', 'utf8');
assert.match(src, /applySupersedeClip/);
assert.match(src, /qhpkSupersedeClip/);
assert.match(fs.readFileSync('scripts/clip-qhpk-superseded-lots.mjs', 'utf8'), /MIN_KEEP_M2/);

console.log('qhpk supersede clip ok', {
  minKeepM2: MIN_KEEP_M2,
  losers: byLoser.size,
  partialHa: +(partial.areaAfter / 1e4).toFixed(4)
});
