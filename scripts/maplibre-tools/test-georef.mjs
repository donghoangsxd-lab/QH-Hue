#!/usr/bin/env node
/**
 * scan-image-corners (toán thuần, không WebGL).
 *   node scripts/maplibre-tools/test-georef.mjs
 */
import assert from 'node:assert/strict';
import { cornersToMapLibre, imagePixelToLngLat } from '../../public/js/maplibre/tools/georef.js';

const tl = [107.58, 16.47];
const tr = [107.59, 16.47];
const bl = [107.58, 16.46];
const br = [107.59, 16.46];

const c4 = cornersToMapLibre({ tl, tr, bl });
assert.equal(c4.length, 4);
assert.ok(Math.abs(c4[2][0] - br[0]) < 1e-9);
assert.ok(Math.abs(c4[2][1] - br[1]) < 1e-9);

const c4b = cornersToMapLibre([tl, tr, br, bl]);
assert.deepEqual(c4b[0], tl);

const mid = imagePixelToLngLat(null, c4, [50, 50], [100, 100]);
assert.ok(Math.abs(mid[0] - 107.585) < 1e-6);
assert.ok(Math.abs(mid[1] - 16.465) < 1e-6);

assert.throws(() => cornersToMapLibre([{ lng: 1, lat: 2 }]), /4 góc|3 góc/);

console.log('ok test-georef (scan-image-corners)');
