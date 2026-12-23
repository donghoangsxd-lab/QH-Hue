#!/usr/bin/env node
/**
 * Pure-Node: M1–M7 VN-2000 → WGS84 ellipsoid area/perimeter.
 * node scripts/test-wgs84-measure.mjs
 */
import assert from 'node:assert/strict';
import { vn2000ToWgs84, CRS_PRESETS } from '../public/js/workers/lib/vn2000.js';
import { geodesicArea, perimeter } from '../public/js/workers/lib/measure.js';

const M = [
  [1800541.00, 586837.00],
  [1800203.00, 587313.00],
  [1799644.37, 585884.94],
  [1799825.00, 586048.00],
  [1800067.02, 585767.30],
  [1800261.60, 586262.56],
  [1800390.46, 586318.20]
];

const crs = CRS_PRESETS.HUE_3;
const ring = M.map(([N, E]) => {
  const [lat, lng] = vn2000ToWgs84(E, N, crs);
  return [lng, lat];
});

let plane = 0;
for (let i = 0, j = M.length - 1; i < M.length; j = i++) {
  plane += (M[j][1] + M[i][1]) * (M[j][0] - M[i][0]);
}
plane = Math.abs(plane) / 2;
const planeHa = plane / 10000;

const { m2, ha } = geodesicArea(ring);
const peri = perimeter(ring);

assert.ok(Math.abs(planeHa - 59.9084) < 0.001, `plane ${planeHa}`);
assert.ok(Math.abs(ha - planeHa) < 0.02, `geodesic ha=${ha} vs plane ${planeHa}`);
assert.ok(Math.abs(ha - 59.91) < 0.02, `ha=${ha}`);
assert.ok(Math.abs(peri - 3943.9) < 2, `peri=${peri}`);
// Không còn công thức cầu ~60,25 ha
assert.ok(ha < 60.1, `ha=${ha} vẫn quá cao (cầu?)`);

console.log(`OK M1–M7: plane=${planeHa.toFixed(4)} ha, WGS84=${ha.toFixed(4)} ha (${m2.toFixed(1)} m²), peri=${peri.toFixed(2)} m`);
