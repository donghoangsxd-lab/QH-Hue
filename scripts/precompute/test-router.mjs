#!/usr/bin/env node
/**
 * So vài tuyến Dijkstra trên đồ thị mẫu (Node import cùng module Worker dùng).
 *   node scripts/precompute/test-router.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { loadGraph, route, dijkstra, nearestNode, haversineM } from '../../public/js/workers/router.js';
import { createBuilder } from './lib/graph-build.mjs';
import { radiusForItem, qcvnRadiusTable } from './lib/qcvn-radii.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FIX = path.join(__dirname, 'fixtures');
const CACHE = path.join(__dirname, 'cache');
const OUT = path.join(__dirname, 'out');

function buildSampleGraph() {
  const osmPath = path.join(CACHE, 'osm-roads-sample.json');
  const fixtureOsm = path.join(__dirname, '../fixtures/osm-segment-leloi.json');
  const src = fs.existsSync(osmPath) ? osmPath : fixtureOsm;
  const osm = JSON.parse(fs.readFileSync(src, 'utf8'));
  const b = createBuilder();
  for (const el of osm.elements || []) b.addOsmWay(el);
  const custom = JSON.parse(fs.readFileSync(path.join(FIX, 'sample-custom-roads.json'), 'utf8'));
  for (const r of custom.roads || []) b.addCustomRoad(r);
  const plan = JSON.parse(fs.readFileSync(path.join(FIX, 'sample-plan-centrelines.json'), 'utf8'));
  for (const f of plan.features || []) b.addPlanFeature(f);
  return loadGraph(b.build({ test: true }));
}

function approxEqual(a, b, tol) {
  assert.ok(Math.abs(a - b) <= tol, `expected ${a} ≈ ${b} (±${tol})`);
}

const graph = buildSampleGraph();
assert.ok(graph.n > 10, 'graph cần >10 nút');
assert.ok(graph.edges.m > 10, 'graph cần >10 cạnh');

// QCVN radii từ constants — không invent
const table = qcvnRadiusTable();
assert.equal(table.unit['3-MN'].radius, 1000);
assert.equal(table.urban.THPT.radius, 2000);
assert.equal(radiusForItem({ type: '3-MN', ward: 'Phường Thuận Hóa', size: 1000 }, 'DT'), 1000);
assert.equal(radiusForItem({ type: '13-BUS', ward: 'Phường Thuận Hóa' }, 'DT'), 500);
console.log('OK QCVN radii từ config/constants.js');

// Tuyến 1: hai điểm trên Nguyễn Tri Phương / Hà Nội (fixture)
const A = { lat: 16.46373, lng: 107.59086 };
const B = { lat: 16.46517, lng: 107.59300 };
const r1 = route(graph, A, B, { mode: 'walk', cutoffM: 5000 });
assert.equal(r1.ok, true, `route1 fail: ${r1.reason}`);
assert.ok(r1.networkM > 50 && r1.networkM < 800, `route1 networkM=${r1.networkM}`);
assert.ok(r1.path.length >= 2);
console.log(`OK route1 walk ${r1.networkM.toFixed(1)} m, ${r1.path.length} pts`);

// Tuyến 2: vehicle — cùng cặp; motorway bị loại nên vẫn đi được
const r2 = route(graph, A, B, { mode: 'vehicle', cutoffM: 5000 });
assert.equal(r2.ok, true, `route2 fail: ${r2.reason}`);
console.log(`OK route2 vehicle ${r2.networkM.toFixed(1)} m`);

// Tuyến 3: điểm gần kiệt custom — phải snap được
const C = { lat: 16.4643, lng: 107.58945 };
const snapC = nearestNode(graph, C.lat, C.lng, { maxM: 80 });
assert.ok(snapC, 'snap kiệt');
const r3 = route(graph, C, A, { mode: 'walk', cutoffM: 5000 });
assert.equal(r3.ok, true, `route3 fail: ${r3.reason}`);
console.log(`OK route3 via kiệt ${r3.networkM.toFixed(1)} m (snap ${snapC.distM.toFixed(1)} m)`);

// Cut-off: bán kính nhỏ → unreachable xa
const far = route(graph, A, { lat: 16.47, lng: 107.60 }, { mode: 'walk', cutoffM: 80 });
assert.equal(far.ok, false);
console.log(`OK cutoff từ chối tuyến xa (reason=${far.reason})`);

// Đối xứng gần đúng A→B vs B→A (đồ thị đi bộ 2 chiều)
const r1b = route(graph, B, A, { mode: 'walk', cutoffM: 5000 });
assert.equal(r1b.ok, true);
approxEqual(r1.networkM, r1b.networkM, 1.0);
console.log('OK đối xứng A↔B');

// Dijkstra reached tăng theo cutoff
const origin = nearestNode(graph, A.lat, A.lng, { maxM: 50 });
const d1 = dijkstra(graph, origin.node, { cutoffM: 100, mode: 'walk' });
const d2 = dijkstra(graph, origin.node, { cutoffM: 800, mode: 'walk' });
assert.ok(d2.reached >= d1.reached, 'cutoff lớn hơn → reached ≥');
console.log(`OK Dijkstra reached ${d1.reached} @100m → ${d2.reached} @800m`);

// Chim bay ≤ đường mạng
const bird = haversineM(A.lat, A.lng, B.lat, B.lng);
assert.ok(r1.networkM + 30 >= bird * 0.9, 'mạng không ngắn hơn chim bay một cách vô lý');
console.log(`OK bird=${bird.toFixed(1)} m ≤ network≈${r1.networkM.toFixed(1)} m`);

// Ghi graph mẫu nhỏ vào out nếu chưa có (phục vụ bước sau)
fs.mkdirSync(OUT, { recursive: true });
if (!fs.existsSync(path.join(OUT, 'road-graph-sample.json'))) {
  // serialize từ builder lại
  const osm = JSON.parse(fs.readFileSync(fs.existsSync(path.join(CACHE, 'osm-roads-sample.json'))
    ? path.join(CACHE, 'osm-roads-sample.json')
    : path.join(__dirname, '../fixtures/osm-segment-leloi.json'), 'utf8'));
  const b = createBuilder();
  for (const el of osm.elements || []) b.addOsmWay(el);
  const g = b.build({ fromTest: true });
  fs.writeFileSync(path.join(OUT, 'road-graph-sample.json'), JSON.stringify(g));
}

console.log('\nTất cả test router đạt.');
