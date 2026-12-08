#!/usr/bin/env node
/**
 * Parity STEP 9 geo Worker vs code Leaflet hiện có.
 *
 *   node scripts/geo-worker/test-geo-worker.mjs
 *
 * Ngưỡng: 1 mm (0.001 m) cho tọa độ phẳng / chiều dài; 0.01 m² cho diện tích.
 * VN-2000: import trực tiếp vn2000ToWgs84 / wgs84ToVn2000 từ public/js/cadImport.js.
 * Đo: so với @turf/turf (cùng công thức app CDN turf@6.5 dùng).
 */
import assert from 'node:assert/strict';
import * as turf from '@turf/turf';
import {
  vn2000ToWgs84 as oldVn2000ToWgs84,
  wgs84ToVn2000 as oldWgs84ToVn2000,
  CRS_PRESETS as OLD_CRS
} from '../../public/js/cadImport.js';
import { densifySpline as oldDensifySpline } from '../../public/js/sketchExport.js';
import {
  createGeoClient,
  handleGeoMessage,
  CRS_PRESETS
} from '../../public/js/workers/geo.js';
import {
  vn2000ToWgs84,
  wgs84ToVn2000,
  resolveCrs
} from '../../public/js/workers/lib/vn2000.js';
import {
  geodesicLength,
  geodesicArea,
  perimeter,
  bufferCircle,
  snapNearest,
  pathLengthLeaflet,
  EARTH_RADIUS_LEAFLET
} from '../../public/js/workers/lib/measure.js';
import {
  densifySpline,
  sketchItemsToVn2000,
  vn2000EntitiesToSketch,
  DXF_SKETCH_LAYERS
} from '../../public/js/workers/lib/cad.js';

const MM = 0.001;
const AREA_EPS = 0.01;

function approx(a, b, tol, label) {
  const d = Math.abs(a - b);
  assert.ok(d <= tol, `${label}: |${a} - ${b}| = ${d} > ${tol}`);
}

function approxPair(a, b, tol, label) {
  approx(a[0], b[0], tol, `${label}[0]`);
  approx(a[1], b[1], tol, `${label}[1]`);
}

// ---------- Fixtures nhỏ (Huế) ----------
const SAMPLE_EN = [
  [555000, 1820000],
  [560123.456, 1823456.789],
  [500000, 1800000],
  [545678.9, 1812345.6]
];

const RING_LNGLAT = [
  [107.5900, 16.4630],
  [107.5910, 16.4630],
  [107.5910, 16.4640],
  [107.5900, 16.4640],
  [107.5900, 16.4630]
];

const LINE_LNGLAT = RING_LNGLAT.slice(0, -1);

const SKETCH_ITEMS = [
  {
    tool: 'polyline',
    color: '#f43f5e',
    pts: [
      { lat: 16.4630, lng: 107.5900 },
      { lat: 16.4635, lng: 107.5905 },
      { lat: 16.4640, lng: 107.5910 }
    ]
  },
  {
    tool: 'polygon',
    color: '#22d3ee',
    pts: [
      { lat: 16.4630, lng: 107.5900 },
      { lat: 16.4630, lng: 107.5910 },
      { lat: 16.4640, lng: 107.5910 },
      { lat: 16.4640, lng: 107.5900 }
    ]
  },
  {
    tool: 'circle',
    color: '#a3e635',
    pts: [
      { lat: 16.4635, lng: 107.5905 },
      { lat: 16.4635, lng: 107.5910 }
    ]
  },
  {
    tool: 'spline',
    color: '#facc15',
    pts: [
      { lat: 16.4620, lng: 107.5890 },
      { lat: 16.4625, lng: 107.5895 },
      { lat: 16.4630, lng: 107.5900 },
      { lat: 16.4635, lng: 107.5905 }
    ]
  },
  {
    tool: 'text',
    color: '#ffffff',
    text: 'Huế',
    heightM: 16,
    pts: [{ lat: 16.4632, lng: 107.5902 }]
  }
];

console.log('— CRS presets (không 108°) —');
assert.equal(CRS_PRESETS.HUE_3.lon0, 107);
assert.equal(CRS_PRESETS.HUE_107_45.lon0, 107.75);
assert.equal(OLD_CRS.HUE_3.lon0, 107);
assert.equal(OLD_CRS.HUE_107_45.lon0, 107.75);
assert.throws(() => resolveCrs({ lon0: 108, k0: 0.9999 }), /108/);
console.log('OK presets + chặn 108°');

console.log('— VN-2000 ↔ WGS84 parity (HUE_3 & HUE_107_45) —');
for (const key of ['HUE_3', 'HUE_107_45']) {
  const crs = CRS_PRESETS[key];
  const oldCrs = OLD_CRS[key];
  for (const [E, N] of SAMPLE_EN) {
    const neu = vn2000ToWgs84(E, N, crs);
    const cu = oldVn2000ToWgs84(E, N, oldCrs);
    approxPair(neu, cu, 1e-12, `${key} vn→wgs deg`);

    const back = wgs84ToVn2000(neu[0], neu[1], crs);
    const backOld = oldWgs84ToVn2000(cu[0], cu[1], oldCrs);
    approxPair(back, backOld, MM, `${key} wgs→vn vs old`);
    approx(back[0], E, MM, `${key} roundtrip E`);
    approx(back[1], N, MM, `${key} roundtrip N`);
  }
  console.log(`OK ${key} ${SAMPLE_EN.length} điểm + round-trip ≤1 mm`);
}

console.log('— Đo (turf length/area) —');
const turfLen = turf.length(turf.lineString(LINE_LNGLAT), { units: 'meters' });
const turfPeri = turf.length(turf.lineString(RING_LNGLAT), { units: 'meters' });
const turfArea = turf.area(turf.polygon([RING_LNGLAT]));
const ourLen = geodesicLength(LINE_LNGLAT);
const ourPeri = perimeter(RING_LNGLAT);
const ourArea = geodesicArea(RING_LNGLAT);
approx(ourLen, turfLen, MM, 'geodesicLength');
approx(ourPeri, turfPeri, MM, 'perimeter');
approx(ourArea.m2, turfArea, AREA_EPS, 'area m2');
approx(ourArea.ha, turfArea / 10000, AREA_EPS / 10000, 'area ha');

// mapEngine measure dùng turf — fixture ghi rõ
assert.ok(ourArea.m2 > 10000 && ourArea.m2 < 15000, 'diện tích fixture ~1 ha');
console.log(`OK length=${ourLen.toFixed(3)} m peri=${ourPeri.toFixed(3)} m area=${ourArea.m2.toFixed(3)} m²`);

console.log('— pathLengthLeaflet (R=6378137) —');
let leaf = 0;
for (let i = 1; i < LINE_LNGLAT.length; i++) {
  const [lng0, lat0] = LINE_LNGLAT[i - 1];
  const [lng1, lat1] = LINE_LNGLAT[i];
  const R = EARTH_RADIUS_LEAFLET;
  const dLat = (lat1 - lat0) * Math.PI / 180;
  const dLng = (lng1 - lng0) * Math.PI / 180;
  const a = Math.sin(dLat / 2) ** 2
    + Math.cos(lat0 * Math.PI / 180) * Math.cos(lat1 * Math.PI / 180) * Math.sin(dLng / 2) ** 2;
  leaf += 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
}
approx(pathLengthLeaflet(LINE_LNGLAT.map(([lng, lat]) => ({ lat, lng }))), leaf, MM, 'leaflet path');
console.log('OK pathLengthLeaflet');

console.log('— bufferCircle vs turf.circle —');
const center = [107.5905, 16.4635];
const radiusM = 50;
const ourRing = bufferCircle(center, radiusM, { steps: 64 });
const turfRing = turf.circle(center, radiusM / 1000, { steps: 64, units: 'kilometers' }).geometry.coordinates[0];
assert.equal(ourRing.length, turfRing.length);
for (let i = 0; i < ourRing.length; i++) {
  // ~1 mm tại vĩ độ Huế ≈ 9e-9 deg; nới 1e-9 deg ~0.1 mm
  approx(ourRing[i][0], turfRing[i][0], 1e-9, `circle lng[${i}]`);
  approx(ourRing[i][1], turfRing[i][1], 1e-9, `circle lat[${i}]`);
}
console.log('OK bufferCircle 64 steps');

console.log('— snapNearest —');
const verts = [
  { lat: 16.4630, lng: 107.5900 },
  { lat: 16.4630, lng: 107.5910 },
  { lat: 16.4640, lng: 107.5910 }
];
const hitV = snapNearest({ lat: 16.4630001, lng: 107.5900001 }, verts, { toleranceM: 2 });
assert.equal(hitV.kind, 'vertex');
assert.equal(hitV.index, 0);
const hitE = snapNearest({ lat: 16.4630, lng: 107.5905 }, verts, { toleranceM: 5 });
assert.equal(hitE.kind, 'edge');
assert.equal(hitE.edgeIndex, 0);
const miss = snapNearest({ lat: 16.5, lng: 107.7 }, verts, { toleranceM: 2 });
assert.equal(miss, null);
console.log('OK snap vertex/edge/miss');

console.log('— densifySpline vs sketchExport —');
const splinePts = SKETCH_ITEMS.find(i => i.tool === 'spline').pts;
const dNew = densifySpline(splinePts);
const dOld = oldDensifySpline(splinePts);
assert.equal(dNew.length, dOld.length);
for (let i = 0; i < dNew.length; i++) {
  approx(dNew[i].lat, dOld[i].lat, 1e-12, `spline lat[${i}]`);
  approx(dNew[i].lng, dOld[i].lng, 1e-12, `spline lng[${i}]`);
}
console.log(`OK densifySpline ${dNew.length} điểm`);

console.log('— CAD export/import transform + layer names —');
const packed = sketchItemsToVn2000(SKETCH_ITEMS, 'HUE_3');
assert.deepEqual(packed.layers.slice().sort(), [...new Set(Object.values(DXF_SKETCH_LAYERS))].sort());
assert.ok(packed.entities.every(e => packed.layers.includes(e.layer)));
assert.equal(packed.entities.find(e => e.tool === 'polygon').layer, 'PHAC_THAO_VUNG');
assert.equal(packed.entities.find(e => e.tool === 'polyline').layer, 'PHAC_THAO_DUONG');
assert.equal(packed.entities.find(e => e.tool === 'text').layer, 'PHAC_THAO_CHU');

// Round-trip entity → sketch → VN-2000: E/N lệch ≤ 1 mm sau làm tròn 0.001 của export
const shapes = vn2000EntitiesToSketch(packed.entities, { crs: 'HUE_3' });
assert.equal(shapes.length, SKETCH_ITEMS.length);
const again = sketchItemsToVn2000(
  shapes.map((s, i) => ({ ...s, color: SKETCH_ITEMS[i].color, heightM: SKETCH_ITEMS[i].heightM })),
  'HUE_3'
);
for (let i = 0; i < packed.entities.length; i++) {
  const a = packed.entities[i];
  const b = again.entities[i];
  assert.equal(a.layer, b.layer, `layer[${i}]`);
  if (a.pts && b.pts) {
    assert.equal(a.pts.length, b.pts.length);
    for (let j = 0; j < a.pts.length; j++) {
      approx(a.pts[j][0], b.pts[j][0], MM, `ent[${i}] E`);
      approx(a.pts[j][1], b.pts[j][1], MM, `ent[${i}] N`);
    }
  }
  if (a.type === 'CIRCLE') {
    approx(a.x, b.x, MM, 'circle x');
    approx(a.y, b.y, MM, 'circle y');
    approx(a.r, b.r, MM, 'circle r');
  }
}
console.log('OK CAD layer + round-trip ≤1 mm');

console.log('— handleGeoMessage + createGeoClient(inline) —');
const ping = handleGeoMessage({ type: 'ping' });
assert.equal(ping.pong, true);
const client = createGeoClient({ forceInline: true });
assert.equal(client.mode, 'inline');
const r1 = await client.vn2000ToWgs84(555000, 1820000, 'HUE_3');
approxPair([r1.lat, r1.lng], oldVn2000ToWgs84(555000, 1820000, OLD_CRS.HUE_3), 1e-12, 'client vn');
const r2 = await client.area(RING_LNGLAT);
approx(r2.m2, turfArea, AREA_EPS, 'client area');
const r3 = await client.length(LINE_LNGLAT);
approx(r3.meters, turfLen, MM, 'client length');
const r4 = await client.cadExport(SKETCH_ITEMS, 'HUE_107_45');
assert.equal(r4.crs.lon0, 107.75);
const r5 = await client.wgs84ToVn2000(r1.lat, r1.lng, 'HUE_3');
approx(r5.E, 555000, MM, 'client roundtrip E');
approx(r5.N, 1820000, MM, 'client roundtrip N');

// Transferable path (Float64Array) trên inline vẫn chạy qua cùng handler
const buf = new Float64Array(SAMPLE_EN.flat());
const r6 = await client.vn2000PointsToWgs84(buf, 'HUE_107_45');
assert.equal(r6.points.length, SAMPLE_EN.length);
for (let i = 0; i < SAMPLE_EN.length; i++) {
  const cu = oldVn2000ToWgs84(SAMPLE_EN[i][0], SAMPLE_EN[i][1], OLD_CRS.HUE_107_45);
  approxPair(r6.points[i], cu, 1e-12, `transfer HUE_107_45[${i}]`);
}
client.dispose();
console.log('OK client inline + transferable coords');

console.log('\nTất cả test geo-worker đạt.');
