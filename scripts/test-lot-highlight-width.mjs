/**
 * Regression: net highlight khi chon lo dat quy hoach (MapLibre) manh gon.
 *  - Casing trang maplibre-lots-outline-line-outer: 7 -> 3.5
 *  - Net vang #FFD400 maplibre-lots-outline-line: 3 -> 1.5 (giu mau)
 *  - plan-*-highlight (feature-state selected): 5 -> 2.5 (khong lo ra ngoai casing)
 *
 *   node scripts/test-lot-highlight-width.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8').replace(/\r\n/g, '\n');

const lots = read('public/js/maplibre/lots/index.js');
const outerBlock = lots.slice(lots.indexOf('id: OUTLINE_LINE_OUTER'), lots.indexOf('id: OUTLINE_LINE,'));
const lineBlock = lots.slice(lots.indexOf('id: OUTLINE_LINE,'), lots.indexOf('id: OUTLINE_HOVER'));
assert.ok(outerBlock.length > 0 && lineBlock.length > 0, 'tim thay lop casing + net vang');

const outerInit = Number((outerBlock.match(/'line-width': ([\d.]+)/) || [])[1]);
const outerSet = Number((lots.match(/OUTLINE_LINE_OUTER, 'line-width', ([\d.]+)\)/) || [])[1]);
const yelInit = Number((lineBlock.match(/'line-width': ([\d.]+)/) || [])[1]);
const yelSet = Number((lots.match(/OUTLINE_LINE, 'line-width', ([\d.]+)\)/) || [])[1]);

assert.equal(outerInit, outerSet, 'casing: khoi tao = setPaintProperty');
assert.equal(yelInit, yelSet, 'net vang: khoi tao = setPaintProperty');
assert.ok(outerInit > 0 && outerInit <= 4, 'casing trang highlight chon lo manh gon (<= 4px), dang ' + outerInit);
assert.ok(yelInit > 0 && yelInit <= 2, 'net vang highlight chon lo manh gon (<= 2px), dang ' + yelInit);
assert.ok(yelInit < outerInit, 'net vang nam trong casing trang');
assert.match(lineBlock, /'line-color': '#FFD400'/, 'giu mau vang #FFD400');
assert.equal((lots.match(/OUTLINE_LINE, 'line-color', '#FFD400'/g) || []).length, 1, 'giu mau vang #FFD400 khi set lai');

const planning = read('public/js/maplibre/planning.js');
const hi = planning.slice(planning.indexOf('id: ids.highlight'));
const sel = Number((hi.match(/'feature-state', 'selected'\], false\],\s*([\d.]+)/) || [])[1]);
assert.ok(sel > 0 && sel <= outerInit, 'plan-*-highlight selected khong day hon casing GeoJSON (' + sel + ' vs ' + outerInit + ')');
assert.ok(sel <= 3, 'plan-*-highlight selected manh gon (<= 3px), dang ' + sel);

console.log('test-lot-highlight-width: OK', { outerInit, yelInit, sel });
