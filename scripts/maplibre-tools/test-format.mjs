#!/usr/bin/env node
/**
 * Unit: định dạng đo khớp Leaflet measureText.
 *   node scripts/maplibre-tools/test-format.mjs
 */
import assert from 'node:assert/strict';
import {
  formatLengthLabel,
  formatAreaLabel,
  formatMeasureLabel
} from '../../public/js/maplibre/tools/format.js';

assert.equal(formatLengthLabel(125), 'Chiều dài: 125 m');
assert.equal(formatLengthLabel(999), 'Chiều dài: 999 m');
assert.match(formatLengthLabel(1000), /^Chiều dài: 1(\.0)? km$/);
assert.match(formatLengthLabel(1500), /^Chiều dài: 1,5 km$/);

assert.equal(formatAreaLabel(850), 'Diện tích: 850 m²');
assert.equal(formatAreaLabel(9999), 'Diện tích: 9.999 m²');
assert.match(formatAreaLabel(10000), /^Diện tích: 1(\.0)? ha$/);
assert.match(formatAreaLabel(15000), /^Diện tích: 1,5 ha$/);

assert.equal(formatMeasureLabel('distance', 100), 'Chiều dài: 100 m');
assert.equal(formatMeasureLabel('area', 500), 'Diện tích: 500 m²');
assert.match(formatMeasureLabel('profile', 2000), /^Lát cắt: 2(\.0)? km$/);

console.log('ok test-format (measure-sketch labels)');
