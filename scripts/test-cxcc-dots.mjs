import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as turf from '@turf/turf';
import {
  classify, compilePrinciples, scanCxccViolations, turfOps, CXCC_MIN_OVERLAP_M2
} from '../public/js/planComplianceCore.js';

const root = new URL('..', import.meta.url);
const read = (rel) => fs.readFileSync(new URL(rel, root), 'utf8');
const principles = compilePrinciples(JSON.parse(read('public/data/tuan-thu-lo/principles.json')));
const ops = turfOps(turf);

const X = 107.58;
const Y = 16.46;
const S = 0.01;
const rect = (x0, y0, x1, y1) => ({ type: 'Polygon', coordinates: [[[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]]] });

function anchor(code, geometry, index) {
  return {
    index,
    geometry,
    code,
    ...classify(principles, { code, patternKey: code === 5 ? 'C-CXDT' : '', texts: [code === 5 ? 'Đất cây xanh sử dụng công cộng đô thị' : 'Đất đơn vị ở'] })
  };
}

function child(patternKey, display, geometry) {
  return {
    geometry,
    layer: patternKey,
    display,
    ...classify(principles, { patternKey, texts: [display] })
  };
}

const green = rect(X, Y, X + S, Y + S);
const house = rect(X, Y, X + S * 0.4, Y + S);
const park = rect(X, Y, X + S, Y + S);
const far = rect(X + 1, Y + 1, X + 1.01, Y + 1.01);

let hits = scanCxccViolations({
  principles,
  anchors: [anchor(5, green, 1)],
  children: [child('O-NO', 'Đất ở', house)],
  ops,
  turf
});
assert.equal(hits.length, 1);
assert.equal(hits[0].index, 1);
assert.match(hits[0].conflicts.map(row => row.label).join(' '), /Đất ở|đất ở/i);
assert.ok(hits[0].lng > X && hits[0].lng < X + S);
assert.ok(hits[0].lat > Y && hits[0].lat < Y + S);

hits = scanCxccViolations({
  principles,
  anchors: [anchor(5, green, 1)],
  children: [child('1-CV', 'Cây xanh', park), child('2-BDX', 'Bãi đỗ xe', house)],
  ops,
  turf
});
assert.equal(hits.length, 0);

hits = scanCxccViolations({
  principles,
  anchors: [anchor(40, green, 2)],
  children: [child('O-NO', 'Đất ở', house)],
  ops,
  turf
});
assert.equal(hits.length, 0);

hits = scanCxccViolations({
  principles,
  anchors: [anchor(5, green, 1)],
  children: [child('O-NO', 'Đất ở', far)],
  ops,
  turf
});
assert.equal(hits.length, 0);

hits = scanCxccViolations({
  principles,
  anchors: [anchor(5, green, 1)],
  children: [{ geometry: house, display: 'Lô chưa rõ', unknown: true, identified: false, ambiguous: false, categories: [] }],
  ops,
  turf
});
assert.equal(hits.length, 0);

assert.equal(CXCC_MIN_OVERLAP_M2, 10);

assert.match(read('rules/tuan-thu-lo/README.md'), /chưa phù hợp/);
assert.doesNotMatch(read('public/js/app.js'), /planComplianceDots/);

console.log('test-cxcc-dots: ok');
