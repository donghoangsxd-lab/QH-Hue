#!/usr/bin/env node
/**
 * Vùng phục vụ QCVN: edge-set + polygon buffer cạnh (không convex hull).
 *   node scripts/precompute/build-service-areas.mjs [--sample] [--graph=] [--facilities=] [--pad=40]
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadGraph, serviceReach } from '../../public/js/workers/router.js';
import { radiusForItem, wardProfile, qcvnRadiusTable } from './lib/qcvn-radii.mjs';
import { loadFacilitiesFromFile, fetchFacilitiesFromGcs } from './lib/facilities.mjs';
import { bufferedEdgesPolygon } from './lib/buffer-polygon.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(__dirname, 'out');
const FIX = path.join(__dirname, 'fixtures');
const CACHE = path.join(__dirname, 'cache');

function arg(name, def = null) {
  const p = process.argv.find(a => a.startsWith(`--${name}=`));
  return p ? p.slice(name.length + 3) : def;
}
const sample = process.argv.includes('--sample');
const padM = Number(arg('pad', '40')) || 40;

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const graphPath = arg('graph') || path.join(OUT, sample ? 'road-graph-sample.json' : 'road-graph.json');
  if (!fs.existsSync(graphPath)) {
    console.error(`Thiếu graph: ${graphPath}`);
    process.exit(1);
  }

  const t0 = Date.now();
  console.log('Load graph…');
  const graph = loadGraph(JSON.parse(fs.readFileSync(graphPath, 'utf8')));
  console.log(`Graph ${graph.n} nodes, ${graph.edges.m} edges`);

  let facilities;
  const facArg = arg('facilities');
  if (facArg) facilities = loadFacilitiesFromFile(facArg);
  else if (sample) facilities = loadFacilitiesFromFile(path.join(FIX, 'sample-facilities.json'));
  else {
    facilities = await fetchFacilitiesFromGcs(path.join(CACHE, 'infrastructure_hue.json'));
  }
  console.log(`Facilities TRUE: ${facilities.length}`);

  const table = qcvnRadiusTable();
  const byType = {};
  const areas = [];
  const writeEdges = process.argv.includes('--edges');
  const edgesPayload = writeEdges ? { v: 1, padM, byType: {} } : null;
  let polyMethod = null;
  let done = 0;

  for (const it of facilities) {
    const profile = wardProfile(it.ward);
    const radiusM = radiusForItem(it, profile);
    if (!(radiusM > 0)) continue;
    const reach = serviceReach(graph, it.lat, it.lng, radiusM, { mode: 'walk' });
    const buf = await bufferedEdgesPolygon(graph, reach.edges, padM);
    if (buf.method) polyMethod = buf.method;
    const code = it.type || 'unknown';
    if (!byType[code]) byType[code] = { code, count: 0, polygons: [], edgeCounts: [] };
    byType[code].count++;
    byType[code].edgeCounts.push({ id: it.id, edges: reach.edges.length, nodes: reach.nodes.length });
    if (buf.geometry) {
      byType[code].polygons.push({ id: it.id, geometry: buf.geometry });
    }
    if (edgesPayload) {
      if (!edgesPayload.byType[code]) edgesPayload.byType[code] = [];
      edgesPayload.byType[code].push({ id: it.id, edges: reach.edges });
    }
    areas.push({
      id: it.id,
      name: it.name,
      type: code,
      ward: it.ward,
      profile,
      radiusM,
      lat: it.lat,
      lng: it.lng,
      snapM: reach.snap?.distM ?? null,
      reachedNodes: reach.nodes.length,
      reachedEdges: reach.edges.length,
      hasPolygon: !!buf.geometry
    });
    done++;
    if (done % 200 === 0) process.stdout.write(`\rservice-areas ${done}/${facilities.length}`);
  }
  process.stdout.write('\n');
  if (edgesPayload) edgesPayload.polygonMethod = polyMethod;

  const payload = {
    v: 1,
    builtAt: new Date().toISOString(),
    padM,
    polygonMethod: polyMethod,
    polygonNote: 'Buffered reachable edges (turf MultiLineString buffer), not convex hull. Parity: closer to serviceArea segment fill than OSRM 16-ray.',
    qcvn: table,
    graphMeta: graph.meta,
    facilities: areas.length,
    items: areas,
    byType: Object.fromEntries(
      Object.entries(byType).map(([k, v]) => [k, {
        code: v.code,
        count: v.count,
        polygons: v.polygons,
        edgeCounts: v.edgeCounts
      }])
    )
  };

  const base = sample ? 'service-areas-sample' : 'service-areas';
  const mainPath = path.join(OUT, `${base}.json`);
  fs.writeFileSync(mainPath, JSON.stringify(payload));
  let edgesBytes = 0;
  if (writeEdges) {
    const edgesPath = path.join(OUT, `${base}-edges.json`);
    fs.writeFileSync(edgesPath, JSON.stringify(edgesPayload));
    edgesBytes = fs.statSync(edgesPath).size;
  }
  const report = {
    ms: Date.now() - t0,
    facilities: areas.length,
    types: Object.keys(byType).length,
    padM,
    polygonMethod: polyMethod,
    mainBytes: fs.statSync(mainPath).size,
    mainMB: +(fs.statSync(mainPath).size / 1e6).toFixed(2),
    edgesBytes,
    path: mainPath
  };
  fs.writeFileSync(path.join(OUT, `${base}.report.json`), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
}

main().catch(err => { console.error(err); process.exit(1); });
