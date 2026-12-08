#!/usr/bin/env node
/**
 * Dựng đồ thị walking/vehicle từ OSM cache + custom kiệt + plan centrelines (nếu có).
 *
 *   node scripts/precompute/build-road-graph.mjs [--sample] [--osm=path] [--custom=path] [--plan=path]
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createBuilder, encodeBinary } from './lib/graph-build.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(__dirname, 'out');
const CACHE = path.join(__dirname, 'cache');
const FIX = path.join(__dirname, 'fixtures');

function arg(name, def = null) {
  const p = process.argv.find(a => a.startsWith(`--${name}=`));
  return p ? p.slice(name.length + 3) : def;
}
const sample = process.argv.includes('--sample');

function readJson(p) {
  return JSON.parse(fs.readFileSync(p, 'utf8'));
}

function loadPlanFeatures(planPath) {
  if (!planPath || !fs.existsSync(planPath)) return [];
  const raw = readJson(planPath);
  if (Array.isArray(raw.features)) return raw.features;
  if (raw.type === 'Feature') return [raw];
  if (Array.isArray(raw)) return raw;
  return [];
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const osmPath = arg('osm') || path.join(CACHE, sample ? 'osm-roads-sample.json' : 'osm-roads-hue.json');
  const customPath = arg('custom') || path.join(FIX, 'sample-custom-roads.json');
  const planPath = arg('plan') || path.join(FIX, 'sample-plan-centrelines.json');

  if (!fs.existsSync(osmPath)) {
    console.error(`Thiếu OSM cache: ${osmPath}. Chạy fetch-osm.mjs trước.`);
    process.exit(1);
  }

  const t0 = Date.now();
  const osm = readJson(osmPath);
  const b = createBuilder();
  let osmSegs = 0, customSegs = 0, planSegs = 0;
  for (const el of osm.elements || []) osmSegs += b.addOsmWay(el);

  if (fs.existsSync(customPath)) {
    const custom = readJson(customPath);
    const roads = custom.roads || custom.items || (Array.isArray(custom) ? custom : []);
    for (const r of roads) customSegs += b.addCustomRoad(r);
  }

  for (const f of loadPlanFeatures(planPath)) planSegs += b.addPlanFeature(f);

  const graph = b.build({
    osmPath: path.basename(osmPath),
    osmWays: (osm.elements || []).length,
    osmSegs,
    customSegs,
    planSegs,
    sample: !!sample
  });
  const report = b.sizeReport(graph);
  const jsonPath = path.join(OUT, sample ? 'road-graph-sample.json' : 'road-graph.json');
  const binPath = path.join(OUT, sample ? 'road-graph-sample.bin' : 'road-graph.bin');
  const reportPath = path.join(OUT, sample ? 'road-graph-sample.report.json' : 'road-graph.report.json');

  fs.writeFileSync(jsonPath, JSON.stringify(graph));
  const bin = encodeBinary(graph);
  fs.writeFileSync(binPath, bin);
  const fullReport = {
    ...report,
    binBytes: bin.length,
    binKB: Math.round(bin.length / 1024),
    ms: Date.now() - t0,
    osmSegs,
    customSegs,
    planSegs,
    paths: { json: jsonPath, bin: binPath }
  };
  fs.writeFileSync(reportPath, JSON.stringify(fullReport, null, 2));
  console.log(JSON.stringify(fullReport, null, 2));
  if (fullReport.jsonBytes > 5 * 1024 * 1024) {
    console.warn('CẢNH BÁO: JSON > 5 MB — đã gitignore out/; không commit.');
  }
}

main().catch(err => { console.error(err); process.exit(1); });
