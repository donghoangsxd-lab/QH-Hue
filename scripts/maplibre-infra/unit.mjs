/**
 * Unit STEP 7 — không trình duyệt.
 *   node scripts/maplibre-infra/unit.mjs
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const infraDir = path.join(root, 'public/js/maplibre/infra');

const constantsUrl = pathToFileURL(path.join(infraDir, 'constants.js')).href;
const manifestUrl = pathToFileURL(path.join(infraDir, 'manifest.js')).href;
const measureUrl = pathToFileURL(path.join(root, 'public/js/workers/lib/measure.js')).href;
const lineUrl = pathToFileURL(path.join(root, 'public/js/workers/lib/analysis/lineMetrics.js')).href;

const {
  BUFFER_COLORS,
  SECTOR_COLORS,
  PENDING_COLOR,
  ISO_FILL,
  APARTMENT_PIN,
  colorForHtType,
  FLOW_GRADIENT,
  SRC,
  LAYER
} = await import(constantsUrl);

const { resolveLayerEntry, availableCnLayers, analysisArtifactUrls } = await import(manifestUrl);
const { bufferCircle, circleAreaM2 } = await import(measureUrl);
const { lineGradientFeature } = await import(lineUrl);

// Màu TT16 / Leaflet — không đoán
assert.equal(BUFFER_COLORS['1-CV'], '#66cc00');
assert.equal(BUFFER_COLORS['7-YT'], '#ff00bf');
assert.equal(BUFFER_COLORS['13-BUS'], '#00e5ff');
assert.equal(SECTOR_COLORS['cap-nuoc'], '#0369a1');
assert.equal(SECTOR_COLORS['cap-dien'], '#dc2626');
assert.equal(PENDING_COLOR, '#f87171');
assert.equal(ISO_FILL, '#22d3ee');
assert.equal(APARTMENT_PIN.noxh, '#144677');
assert.equal(colorForHtType('3-MN', true), '#ff8f70');
assert.equal(colorForHtType('3-MN', false), '#f87171');

// Âm bản bán kính = Leaflet SEL_NAVY / OUTER / INNER
const {
  RADIUS_FILL,
  RADIUS_OUTER_OPACITY,
  RADIUS_INNER_OPACITY,
  RADIUS_LINE,
  RADIUS_LINE_WIDTH,
  RADIUS_LINE_DASH
} = await import(constantsUrl);
assert.equal(RADIUS_FILL, '#04112b');
assert.equal(RADIUS_OUTER_OPACITY, 0.5);
assert.equal(RADIUS_INNER_OPACITY, 0.84);
assert.equal(RADIUS_LINE, '#7dd3fc');
assert.equal(RADIUS_LINE_WIDTH, 1.2);
assert.deepEqual(RADIUS_LINE_DASH, [4, 5]);

// Vòng bán kính mét (không pixel): chu vi ~ 2πr, diện tích πr²
const ring = bufferCircle([107.5865, 16.4625], 500, { steps: 64 });
assert.ok(ring.length >= 65, 'ring closed');
assert.equal(ring[0][0], ring[ring.length - 1][0]);
const area = circleAreaM2(500);
assert.ok(Math.abs(area - Math.PI * 500 * 500) < 1e-6);

// Haversine thô: điểm đối diện trên vòng ~ 1000 m
function hav(lng1, lat1, lng2, lat2) {
  const R = 6371008.8;
  const rad = Math.PI / 180;
  const dLat = (lat2 - lat1) * rad;
  const dLng = (lng2 - lng1) * rad;
  const a = Math.sin(dLat / 2) ** 2
    + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
}
const mid = ring[Math.floor(ring.length / 2)];
const diam = hav(107.5865, 16.4625, mid[0], mid[1]);
assert.ok(Math.abs(diam - 500) < 2, `radius meters got ${diam}`);

// lineMetrics / line-gradient props
const lg = lineGradientFeature([
  [107.58, 16.46],
  [107.59, 16.46],
  [107.59, 16.47]
], { latLngOrder: false });
assert.equal(lg.geometry.type, 'LineString');
assert.ok(lg.properties.distance > 0);
assert.equal(lg.properties.lineProgress[0], 0);
assert.ok(Math.abs(lg.properties.lineProgress.at(-1) - 1) < 1e-9);
assert.ok(Array.isArray(FLOW_GRADIENT));
assert.equal(FLOW_GRADIENT[0], 'interpolate');

// Manifest soft-fail
const empty = resolveLayerEntry({}, 'cn_cap_nuoc');
assert.equal(empty, null);
const sample = {
  layers: {
    cn_cap_nuoc: {
      key: 'maplibre/cn_cap_nuoc.846896b21839.pmtiles',
      hash: '846896b21839',
      sourceLayers: ['line', 'point', 'poly']
    },
    roads: {
      key: 'maplibre/roads.e5ccd1eefade.pmtiles',
      hash: 'e5ccd1eefade',
      sourceLayers: ['roads']
    }
  },
  files: {
    'maplibre/cn_cap_nuoc.846896b21839.pmtiles': '846896b21839',
    'maplibre/analysis/service-areas.json': 'abc'
  }
};
const entry = resolveLayerEntry(sample, 'cn_cap_nuoc', { dataBase: '/data/' });
assert.ok(entry.url.includes('pmtiles://'));
assert.ok(entry.url.includes('846896b21839'));
assert.deepEqual(availableCnLayers(sample, ['cn_cap_nuoc', 'cn_cap_dien']), ['cn_cap_nuoc']);
assert.equal(resolveLayerEntry(sample, 'cn_missing'), null);
const arts = analysisArtifactUrls(sample, { dataBase: '/data/' });
assert.ok(arts['maplibre/analysis/service-areas.json']);

assert.equal(SRC.flow, 'infra-flow');
assert.equal(LAYER.flowLine, 'infra-flow-line');

// File hiện diện
for (const f of ['index.js', 'constants.js', 'manifest.js', 'layers.js']) {
  assert.ok(fs.existsSync(path.join(infraDir, f)), f);
}

console.log('maplibre-infra unit: ok');
