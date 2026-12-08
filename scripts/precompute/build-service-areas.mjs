#!/usr/bin/env node
/**
 * Vùng phục vụ QCVN trên mạng đường cho từng cơ sở TRUE.
 * Bán kính từ constants.standardRadius — không invent.
 *
 *   node scripts/precompute/build-service-areas.mjs [--sample] [--graph=] [--facilities=]
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadGraph, serviceReach, reachPolygon } from '../../public/js/workers/router.js';
import { radiusForItem, isApproved, qcvnRadiusTable, wardProfile } from './lib/qcvn-radii.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(__dirname, 'out');
const FIX = path.join(__dirname, 'fixtures');

function arg(name, def = null) {
  const p = process.argv.find(a => a.startsWith(`--${name}=`));
  return p ? p.slice(name.length + 3) : def;
}
const sample = process.argv.includes('--sample');

function loadFacilities(p) {
  const raw = JSON.parse(fs.readFileSync(p, 'utf8'));
  const list = raw.features
    ? raw.features.map(f => ({
        id: f.properties?.id || f.properties?.ID_DoiTuong,
        name: f.properties?.name || f.properties?.Ten_CongTrinh,
        type: f.properties?.type || f.properties?.Nhom_HaTang,
        ward: f.properties?.ward || f.properties?.Ten_XaPhuong,
        status: f.properties?.status ?? f.properties?.TrangThai ?? true,
        size: f.properties?.size ?? f.properties?.QuyMo_HT,
        lat: f.geometry?.coordinates?.[1],
        lng: f.geometry?.coordinates?.[0],
        nhomHaTang: f.properties?.nhomHaTang
      }))
    : (raw.items || raw);
  return list.filter(it => isApproved(it.status) && Number.isFinite(it.lat) && Number.isFinite(it.lng));
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const graphPath = arg('graph') || path.join(OUT, sample ? 'road-graph-sample.json' : 'road-graph.json');
  const facPath = arg('facilities') || path.join(FIX, 'sample-facilities.json');
  if (!fs.existsSync(graphPath)) {
    console.error(`Thiếu graph: ${graphPath}`);
    process.exit(1);
  }
  const t0 = Date.now();
  const graph = loadGraph(JSON.parse(fs.readFileSync(graphPath, 'utf8')));
  const facilities = loadFacilities(facPath);
  const table = qcvnRadiusTable();

  const byType = {};
  const areas = [];

  for (const it of facilities) {
    const profile = wardProfile(it.ward);
    const radiusM = radiusForItem(it, profile);
    if (!(radiusM > 0)) continue;
    const reach = serviceReach(graph, it.lat, it.lng, radiusM, { mode: 'walk' });
    const poly = reachPolygon(graph, reach, 40);
    const code = it.type || 'unknown';
    if (!byType[code]) byType[code] = { code, count: 0, edgeSets: [], polygons: [] };
    byType[code].count++;
    byType[code].edgeSets.push({ id: it.id, edges: reach.edges, nodeCount: reach.nodes.length });
    if (poly) byType[code].polygons.push({ id: it.id, geometry: poly });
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
      hasPolygon: !!poly
    });
  }

  // Artifact gọn: summary + polygons theo loại (không nhét toàn bộ edge index nếu quá lớn)
  const payload = {
    v: 1,
    builtAt: new Date().toISOString(),
    qcvn: table,
    graphMeta: graph.meta,
    facilities: areas.length,
    items: areas,
    byType: Object.fromEntries(
      Object.entries(byType).map(([k, v]) => [k, {
        code: v.code,
        count: v.count,
        polygons: v.polygons,
        // edge sets chỉ giữ id + số cạnh để nhẹ; full edges trong file cạnh riêng nếu cần
        edgeCounts: v.edgeSets.map(e => ({ id: e.id, edges: e.edges.length, nodes: e.nodeCount }))
      }])
    )
  };

  const edgesPayload = {
    v: 1,
    byType: Object.fromEntries(
      Object.entries(byType).map(([k, v]) => [k, v.edgeSets])
    )
  };

  const base = sample ? 'service-areas-sample' : 'service-areas';
  const mainPath = path.join(OUT, `${base}.json`);
  const edgesPath = path.join(OUT, `${base}-edges.json`);
  fs.writeFileSync(mainPath, JSON.stringify(payload));
  fs.writeFileSync(edgesPath, JSON.stringify(edgesPayload));
  const report = {
    ms: Date.now() - t0,
    facilities: areas.length,
    types: Object.keys(byType).length,
    mainBytes: fs.statSync(mainPath).size,
    edgesBytes: fs.statSync(edgesPath).size,
    paths: { main: mainPath, edges: edgesPath }
  };
  fs.writeFileSync(path.join(OUT, `${base}.report.json`), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
}

main().catch(err => { console.error(err); process.exit(1); });
