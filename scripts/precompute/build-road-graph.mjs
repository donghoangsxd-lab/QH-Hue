#!/usr/bin/env node
/**
 * Dựng đồ thị từ GCS roads/v2 (cache local) + custom.json.
 *   node scripts/precompute/build-road-graph.mjs [--sample] [--roads=cache/roads-v2]
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createBuilder, encodeBinary } from './lib/graph-build.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(__dirname, 'out');
const CACHE_ROADS = path.join(__dirname, 'cache', 'roads-v2');
const FIX = path.join(__dirname, 'fixtures');

function arg(name, def = null) {
  const p = process.argv.find(a => a.startsWith(`--${name}=`));
  return p ? p.slice(name.length + 3) : def;
}
const sample = process.argv.includes('--sample');

function readJson(p) {
  return JSON.parse(fs.readFileSync(p, 'utf8'));
}

function buildFromRoadsV2(roadsDir) {
  const b = createBuilder();
  let packedSegs = 0, customSegs = 0, files = 0, ways = 0;
  const index = readJson(path.join(roadsDir, 'index.json'));
  const netFiles = fs.readdirSync(roadsDir).filter(f => f.startsWith('net_') && f.endsWith('.json'));
  for (const f of netFiles) {
    const part = readJson(path.join(roadsDir, f));
    files++;
    for (const packed of part.ways || []) {
      ways++;
      packedSegs += b.addPackedWay(packed);
    }
  }
  const customPath = path.join(roadsDir, 'custom.json');
  if (fs.existsSync(customPath)) {
    const custom = readJson(customPath);
    for (const r of custom.roads || []) customSegs += b.addCustomRoad(r);
  }
  return {
    builder: b,
    meta: {
      source: 'gcs:roads/v2',
      indexV: index.v,
      indexSaved: index.saved,
      netFiles: files,
      packedWaysSeen: ways,
      packedSegs,
      customSegs,
      sample: false
    }
  };
}

function buildSampleFixture() {
  const b = createBuilder();
  const osmPath = path.join(__dirname, 'cache', 'osm-roads-sample.json');
  const fixtureOsm = path.join(__dirname, '../fixtures/osm-segment-leloi.json');
  const src = fs.existsSync(osmPath) && fs.statSync(osmPath).size > 1000 ? osmPath : fixtureOsm;
  const osm = readJson(src);
  let osmSegs = 0;
  for (const el of osm.elements || []) osmSegs += b.addOsmWay(el);
  const custom = readJson(path.join(FIX, 'sample-custom-roads.json'));
  let customSegs = 0;
  for (const r of custom.roads || []) customSegs += b.addCustomRoad(r);
  const plan = readJson(path.join(FIX, 'sample-plan-centrelines.json'));
  let planSegs = 0;
  for (const f of plan.features || []) planSegs += b.addPlanFeature(f);
  return {
    builder: b,
    meta: { source: 'fixture+sample', osmSegs, customSegs, planSegs, sample: true }
  };
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const t0 = Date.now();
  const roadsDir = arg('roads') || CACHE_ROADS;

  let pack;
  const roadsExplicit = process.argv.some(a => a.startsWith('--roads='));
  if (sample && !roadsExplicit) {
    pack = buildSampleFixture();
  } else if (fs.existsSync(path.join(roadsDir, 'index.json'))) {
    pack = buildFromRoadsV2(roadsDir);
  } else if (sample) {
    pack = buildSampleFixture();
  } else {
    console.error(`Thiếu ${roadsDir}/index.json — chạy fetch-roads-v2.mjs trước.`);
    process.exit(1);
  }

  const graph = pack.builder.build(pack.meta);
  const report = pack.builder.sizeReport(graph);
  const tag = sample && pack.meta.sample ? 'sample' : 'full';
  const jsonPath = path.join(OUT, tag === 'sample' ? 'road-graph-sample.json' : 'road-graph.json');
  const binPath = path.join(OUT, tag === 'sample' ? 'road-graph-sample.bin' : 'road-graph.bin');
  const reportPath = path.join(OUT, tag === 'sample' ? 'road-graph-sample.report.json' : 'road-graph.report.json');

  // Full JSON có thể rất lớn — ghi stream-ish qua stringify
  fs.writeFileSync(jsonPath, JSON.stringify(graph));
  const bin = encodeBinary(graph);
  fs.writeFileSync(binPath, bin);
  const fullReport = {
    ...report,
    binBytes: bin.length,
    binKB: Math.round(bin.length / 1024),
    jsonMB: +(report.jsonBytes / 1e6).toFixed(2),
    binMB: +(bin.length / 1e6).toFixed(2),
    ms: Date.now() - t0,
    ...pack.meta,
    paths: { json: jsonPath, bin: binPath }
  };
  fs.writeFileSync(reportPath, JSON.stringify(fullReport, null, 2));
  console.log(JSON.stringify(fullReport, null, 2));
  if (fullReport.jsonBytes > 5 * 1024 * 1024) {
    console.warn('CẢNH BÁO: JSON > 5 MB — đã gitignore out/; không commit.');
  }
}

main().catch(err => { console.error(err); process.exit(1); });
