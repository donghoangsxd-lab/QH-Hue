#!/usr/bin/env node
/**
 * Unit: tắt tool đo → lọc bỏ phép đo, giữ sketch.
 *   node scripts/maplibre-tools/test-measure-clear.mjs
 */
import assert from 'node:assert/strict';
import {
  isMeasureTool,
  isMeasureItem,
  withoutMeasureItems
} from '../../public/js/maplibre/tools/measureClear.js';

assert.equal(isMeasureTool('measure-distance'), true);
assert.equal(isMeasureTool('measure-area'), true);
assert.equal(isMeasureTool('sketch-polygon'), false);
assert.equal(isMeasureTool(null), false);

assert.equal(isMeasureItem({ kind: 'measure', tool: 'measure-distance' }), true);
assert.equal(isMeasureItem({ kind: 'sketch', tool: 'polyline' }), false);
assert.equal(isMeasureItem({ tool: 'measure-area' }), true);
assert.equal(isMeasureItem(null), false);

const mixed = [
  { id: '1', kind: 'measure', tool: 'measure-distance', pts: [] },
  { id: '2', kind: 'sketch', tool: 'polyline', pts: [] },
  { id: '3', kind: 'measure', tool: 'measure-area', pts: [] },
  { id: '4', kind: 'house', tool: 'house', pts: [] }
];
const kept = withoutMeasureItems(mixed);
assert.deepEqual(kept.map((it) => it.id), ['2', '4']);
assert.deepEqual(withoutMeasureItems([]), []);
assert.deepEqual(withoutMeasureItems(null), []);

console.log('ok test-measure-clear');
