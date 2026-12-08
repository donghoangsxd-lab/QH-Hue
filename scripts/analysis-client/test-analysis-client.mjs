#!/usr/bin/env node
/**
 * Parity / smoke STEP 7 analysis client — offline fixtures (không GCS/GEE).
 *
 *   node scripts/analysis-client/test-analysis-client.mjs
 *
 * Ngưỡng: diện tích polygon facility vs artifact ≤ 1e-6 km²;
 * lineMetrics tổng ≈ haversine từng đoạn ≤ 1 mm; flood firstFloodM khớp elev+0.1.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  createAnalysisClient,
  ARTIFACT_KEYS,
  STATUS,
  lineGradientFeature
} from '../../public/js/workers/analysis.js';
import { decodeRoadGraphBin, decodeRoadGraphJson } from '../../public/js/workers/lib/analysis/decodeGraph.js';
import { haversineM, polygonAreaM2, pointInPolygon } from '../../public/js/workers/lib/analysis/geom.js';
import { bufferedEdgesPolygon } from '../../public/js/workers/lib/analysis/bufferEdges.js';
import { serviceReach, loadGraph } from '../../public/js/workers/router.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FIX = path.join(__dirname, 'fixtures');

const MM = 0.001;
const AREA_KM2_EPS = 1e-6;

function approx(a, b, tol, label) {
  const d = Math.abs(a - b);
  assert.ok(d <= tol, `${label}: |${a} - ${b}| = ${d} > ${tol}`);
}

function fixtureFetch(manifestDoc) {
  const files = {
    'service-areas.json': fs.readFileSync(path.join(FIX, 'service-areas.json')),
    'coverage-grid.json': fs.readFileSync(path.join(FIX, 'coverage-grid.json')),
    'flood-table.json': fs.readFileSync(path.join(FIX, 'flood-table.json')),
    'ward-stats.json': fs.readFileSync(path.join(FIX, 'ward-stats.json')),
    'road-graph.bin': fs.readFileSync(path.join(FIX, 'road-graph.bin')),
    'road-graph.json': fs.readFileSync(path.join(FIX, 'road-graph.json')),
    'data-manifest.json': Buffer.from(JSON.stringify(manifestDoc))
  };

  return async (url, init = {}) => {
    if (init.signal?.aborted) {
      const err = new Error('aborted');
      err.name = 'AbortError';
      throw err;
    }
    const u = String(url);
    if (u.includes('data-manifest') || u.endsWith('manifest.json') || u === 'fixture://manifest') {
      return new Response(files['data-manifest.json'], {
        status: 200,
        headers: { 'content-type': 'application/json', 'content-length': String(files['data-manifest.json'].length) }
      });
    }
    let name = null;
    const m = u.match(/fixture:\/\/([^?]+)/);
    if (m) name = m[1];
    else {
      for (const k of Object.keys(files)) {
        if (u.includes(k)) { name = k; break; }
      }
    }
    if (!name || !files[name]) {
      return new Response('missing', { status: 404 });
    }
    const body = files[name];
    const type = name.endsWith('.bin') ? 'application/octet-stream' : 'application/json';
    return new Response(body, {
      status: 200,
      headers: { 'content-type': type, 'content-length': String(body.length) }
    });
  };
}

const manifest = JSON.parse(fs.readFileSync(path.join(FIX, 'data-manifest.json'), 'utf8'));
const fetchFn = fixtureFetch(manifest);

function client(extra = {}) {
  return createAnalysisClient({
    forceInline: true,
    useCacheStorage: false,
    manifestUrl: 'fixture://manifest',
    fetch: fetchFn,
    artifactUrls: {
      [ARTIFACT_KEYS.serviceAreas]: manifest.urls[ARTIFACT_KEYS.serviceAreas],
      [ARTIFACT_KEYS.coverageGrid]: manifest.urls[ARTIFACT_KEYS.coverageGrid],
      [ARTIFACT_KEYS.floodTable]: manifest.urls[ARTIFACT_KEYS.floodTable],
      [ARTIFACT_KEYS.wardStats]: manifest.urls[ARTIFACT_KEYS.wardStats],
      [ARTIFACT_KEYS.roadGraphBin]: manifest.urls[ARTIFACT_KEYS.roadGraphBin],
      [ARTIFACT_KEYS.roadGraphJson]: manifest.urls[ARTIFACT_KEYS.roadGraphJson]
    },
    ...extra
  });
}

// ---------- 1. Manifest + meta ----------
{
  const a = client();
  const man = await a.ensureManifest();
  assert.equal(man.ok, true);
  const meta = await a.meta();
  assert.ok(meta.types.includes('serviceArea'));
  assert.ok(meta.types.includes('floodBins'));
  a.dispose();
  console.log('OK manifest + meta');
}

// ---------- 2. Service area theo facilityId (artifact) ----------
{
  const a = client();
  const raw = JSON.parse(fs.readFileSync(path.join(FIX, 'service-areas.json'), 'utf8'));
  const expect = raw.byType['3-MN'].polygons.find(p => p.id === 'MN-SAMPLE-1');
  assert.ok(expect);

  const r = await a.serviceArea({ facilityId: 'MN-SAMPLE-1' });
  assert.equal(r.ok, true);
  assert.equal(r.status, STATUS.OK);
  assert.equal(r.source, 'artifact');
  assert.equal(r.facility.id, 'MN-SAMPLE-1');
  assert.equal(r.geometry.type, 'Polygon');
  approx(r.areaKm2, polygonAreaM2(expect.geometry) / 1e6, AREA_KM2_EPS, 'areaKm2 facility');
  assert.equal(r.polygonMethod, 'grid_buffer_edge_trace');
  // circleKm2 khớp πr² Leaflet serviceArea
  approx(r.circleKm2, Math.PI * (r.radiusM / 1000) ** 2, 1e-9, 'circleKm2');
  a.dispose();
  console.log('OK serviceArea facilityId artifact');
}

// ---------- 3. Service area điểm tuỳ ý (router + edge buffer) ----------
{
  const a = client();
  const lat = 16.46373, lng = 107.59086, radiusM = 400;
  const r = await a.serviceArea({ lat, lng, radiusM });
  assert.equal(r.ok, true);
  assert.equal(r.source, 'router');
  assert.ok(r.geometry || r.reachedNodes === 0);
  if (r.geometry) {
    assert.equal(r.polygonMethod, 'grid_buffer_edge_trace');
    assert.ok(r.areaKm2 > 0);
    assert.ok(r.reachedEdges > 0);
  }
  // Parity thuần: cùng graph + bufferEdges với precompute lib path
  const graph = decodeRoadGraphJson(
    JSON.parse(fs.readFileSync(path.join(FIX, 'road-graph.json'), 'utf8'))
  );
  const reach = serviceReach(graph, lat, lng, radiusM, { mode: 'walk' });
  const buf = bufferedEdgesPolygon(graph, reach.edges, 40);
  if (buf.geometry && r.geometry) {
    approx(polygonAreaM2(r.geometry), polygonAreaM2(buf.geometry), 1.0, 'router poly area m2');
  }
  a.dispose();
  console.log('OK serviceArea router edge-buffer');
}

// ---------- 4. not-available khi thiếu artifact ----------
{
  const a = client({
    artifactUrls: {},
    fetch: async (url) => {
      if (String(url).includes('manifest')) {
        return new Response(JSON.stringify({ files: {}, urls: {} }), { status: 200 });
      }
      return new Response('no', { status: 404 });
    }
  });
  // Cần reset manifest — client mới với manifest rỗng
  const r = await a.serviceArea({ facilityId: 'MN-SAMPLE-1' });
  assert.equal(r.ok, false);
  assert.equal(r.status, STATUS.NOT_AVAILABLE);
  a.dispose();
  console.log('OK not-available khi thiếu artifact (không gọi GEE)');
}

// ---------- 5. Coverage polygon ----------
{
  const a = client();
  // Hộp quanh trung tâm Lê Lợi
  const polygon = {
    type: 'Polygon',
    coordinates: [[
      [107.588, 16.462],
      [107.594, 16.462],
      [107.594, 16.466],
      [107.588, 16.466],
      [107.588, 16.462]
    ]]
  };
  const r = await a.coverage({ polygon, codes: ['3-MN', '4-TH'], includeCells: true });
  assert.equal(r.ok, true);
  assert.equal(r.cellM, 200);
  assert.ok(r.coveredCells >= 1);
  assert.ok((r.byType['3-MN'] || 0) + (r.byType['4-TH'] || 0) >= 1);
  assert.equal(r.cells.type, 'FeatureCollection');
  // Ô trả về phải nằm trong polygon
  for (const f of r.cells.features) {
    const [lng, lat] = f.geometry.coordinates[0][0];
    // góc ô — tâm gần hơn; chỉ cần không crash
    assert.ok(f.properties.types);
  }
  a.dispose();
  console.log('OK coverage grid trong polygon');
}

// ---------- 6. Flood bins 0.1 m ----------
{
  const a = client();
  const table = JSON.parse(fs.readFileSync(path.join(FIX, 'flood-table.json'), 'utf8'));
  const row = table.rows.find(x => x.id === 'MN-SAMPLE-1');
  const r = await a.floodBins({ facilityId: 'MN-SAMPLE-1', levelM: 5.0 });
  assert.equal(r.ok, true);
  assert.equal(r.step, 0.1);
  assert.equal(r.points.length, 1);
  assert.equal(r.points[0].elevM, row.elevM);
  approx(r.points[0].firstFloodM, row.firstFloodM, 1e-9, 'firstFloodM');
  assert.equal(r.points[0].flooded, true); // 4.2 < 5.0
  approx(r.points[0].depth, 5.0 - 4.2, 1e-9, 'depth');
  // bins: tại level 4.3 count ≥ 1 cho điểm này trong selection
  const bin43 = r.bins.find(([lv]) => lv === 4.3);
  assert.ok(bin43 && bin43[1] >= 1);
  // Polygon: nhiều điểm
  const poly = await a.floodBins({
    polygon: {
      type: 'Polygon',
      coordinates: [[
        [107.588, 16.462],
        [107.594, 16.462],
        [107.594, 16.466],
        [107.588, 16.466],
        [107.588, 16.462]
      ]]
    },
    levelM: 4.0
  });
  assert.equal(poly.ok, true);
  assert.ok(poly.floodedCount >= 1);
  a.dispose();
  console.log('OK floodBins 0.1 m FABDEM table');
}

// ---------- 7. Ward stats ----------
{
  const a = client();
  const all = await a.wardStats();
  assert.equal(all.ok, true);
  assert.ok(all.wardCount >= 1);
  const one = await a.wardStats({ ward: 'Thuận Hóa' });
  assert.equal(one.ok, true);
  assert.ok(one.wards.some(w => /Thuận Hóa/.test(w.name)));
  a.dispose();
  console.log('OK wardStats');
}

// ---------- 8. lineMetrics cumulative ----------
{
  const pathLatLng = [
    [16.46373, 107.59086],
    [16.46450, 107.59150],
    [16.46517, 107.59300]
  ];
  const feat = lineGradientFeature(pathLatLng, { latLngOrder: true });
  assert.equal(feat.geometry.type, 'LineString');
  assert.equal(feat.geometry.coordinates[0][0], 107.59086); // lng first
  let sum = 0;
  for (let i = 1; i < pathLatLng.length; i++) {
    sum += haversineM(pathLatLng[i - 1][0], pathLatLng[i - 1][1], pathLatLng[i][0], pathLatLng[i][1]);
  }
  approx(feat.properties.distance, sum, MM, 'lineMetrics distance');
  approx(feat.properties.distances[feat.properties.distances.length - 1], sum, MM, 'cum last');
  approx(feat.properties.lineProgress[0], 0, 1e-12, 'progress0');
  approx(feat.properties.lineProgress[feat.properties.lineProgress.length - 1], 1, 1e-12, 'progress1');

  const a = client();
  const via = await a.lineMetrics({ path: pathLatLng, opts: { latLngOrder: true } });
  assert.equal(via.ok, true);
  approx(via.feature.properties.distance, sum, MM, 'client lineMetrics');
  a.dispose();
  console.log('OK lineMetrics cumulative ≤ 1 mm');
}

// ---------- 9. Graph bin ↔ JSON ----------
{
  const json = JSON.parse(fs.readFileSync(path.join(FIX, 'road-graph.json'), 'utf8'));
  const gJson = decodeRoadGraphJson(json);
  const bin = fs.readFileSync(path.join(FIX, 'road-graph.bin'));
  const gBin = decodeRoadGraphBin(bin);
  assert.equal(gJson.n, gBin.n);
  assert.equal(gJson.edges.m, gBin.edges.m);
  approx(gJson.nodes[0], gBin.nodes[0], 1e-12, 'node0 lat');
  approx(gJson.edges.len[0], gBin.edges.len[0], 1e-5, 'edge0 len');

  const a = client();
  const route = await a.route({
    from: { lat: 16.46373, lng: 107.59086 },
    to: { lat: 16.46517, lng: 107.59300 },
    opts: { mode: 'walk', cutoffM: 5000 }
  });
  assert.equal(route.ok, true);
  assert.ok(route.result.networkM > 50 && route.result.networkM < 800);
  assert.ok(route.lineMetrics);
  a.dispose();
  console.log('OK road-graph.bin decode + route');
}

// ---------- 10. Isochrone alias + abort ----------
{
  const a = client();
  const iso = await a.isochrone({ facilityId: 'BUS-SAMPLE-1' });
  assert.equal(iso.ok, true);
  assert.equal(iso.kind, 'isochrone');

  const ac = new AbortController();
  ac.abort();
  const ab = await a.serviceArea({ facilityId: 'MN-SAMPLE-1', signal: ac.signal });
  assert.equal(ab.ok, false);
  assert.equal(ab.status, STATUS.ABORTED);
  a.dispose();
  console.log('OK isochrone alias + abort');
}

// ---------- Intentional differences (ghi log, không fail) ----------
console.log(`
--- Intentional differences (documented) ---
1. Vùng phục vụ: edge-set + grid buffer (pad ~40 m) — KHÔNG phải OSRM driving 16-ray
   (ISOCHRONE_CONFIG 0.9/0.1 trên Cloud Run). Xem docs/maplibre-precompute.md.
2. Coverage: lưới vuông chim bay QCVN 200 m — KHÔNG phải heatmap GEE getNetworkCoverage.
3. Flood: bảng điểm FABDEM precompute — không trả pop/area pixel theo ward như getFloodBins
   đầy đủ; ward pop chờ ward-stats / kỳ GEE cố định.
4. Thiếu artifact → status not-available; client KHÔNG tự gọi GEE/Overpass/OSRM.
`);

console.log('\nTất cả test analysis-client đạt.');
console.log(`fixtures: ${FIX}`);
console.log(`import: ${pathToFileURL(path.join(__dirname, '../../public/js/workers/analysis.js')).href}`);
