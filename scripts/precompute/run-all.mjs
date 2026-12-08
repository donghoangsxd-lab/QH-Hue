#!/usr/bin/env node
/**
 * Pipeline precompute.
 *   node scripts/precompute/run-all.mjs --sample
 *   node scripts/precompute/run-all.mjs --full    # roads/v2 GCS + FABDEM + facilities GCS
 */
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '../..');
const full = process.argv.includes('--full');
const sample = !full;

function run(script, args = []) {
  const scriptPath = path.join(__dirname, script);
  console.log('\n>', 'node', script, ...args);
  const t0 = Date.now();
  const r = spawnSync(process.execPath, [scriptPath, ...args], {
    cwd: root,
    stdio: 'inherit',
    env: process.env
  });
  if (r.status !== 0) {
    console.error(`FAIL ${script} exit ${r.status}`);
    process.exit(r.status || 1);
  }
  return Date.now() - t0;
}

const times = {};
if (sample) {
  times.fetch = run('fetch-osm.mjs', ['--sample']); // fixture nhẹ cho test router
  times.graph = run('build-road-graph.mjs', ['--sample']);
  times.test = run('test-router.mjs', []);
  times.service = run('build-service-areas.mjs', ['--sample']);
  times.coverage = run('build-coverage-grid.mjs', ['--sample']);
  times.flood = run('build-flood-table.mjs', ['--sample']);
  times.wards = run('build-ward-stats.mjs', ['--sample']);
} else {
  times.fetchRoads = run('fetch-roads-v2.mjs', []);
  times.graph = run('build-road-graph.mjs', []);
  times.test = run('test-router.mjs', []); // vẫn trên fixture logic nội bộ
  times.service = run('build-service-areas.mjs', []);
  times.coverage = run('build-coverage-grid.mjs', []); // coverage full cần facilities GCS — script tự fetch nếu không --sample
  times.flood = run('build-flood-table.mjs', []);
  times.wards = run('build-ward-stats.mjs', []);
  // Gói nhẹ trình duyệt → ~/qh-maplibre-upload/precompute/ (không ghi GCS)
  if (!process.argv.includes('--no-pack')) {
    times.packBrowser = run('pack-browser.mjs', []);
  }
}

const outDir = path.join(__dirname, 'out');
const files = fs.existsSync(outDir)
  ? fs.readdirSync(outDir).map(name => {
    const st = fs.statSync(path.join(outDir, name));
    return { name, bytes: st.size, kb: Math.round(st.size / 1024), mb: +(st.size / 1e6).toFixed(2) };
  })
  : [];

const summary = {
  mode: sample ? 'sample' : 'full',
  timesMs: times,
  totalMs: Object.values(times).reduce((a, b) => a + b, 0),
  outputs: files
};
fs.writeFileSync(
  path.join(outDir, sample ? 'run-summary-sample.json' : 'run-summary.json'),
  JSON.stringify(summary, null, 2)
);
console.log('\n=== SUMMARY ===');
console.log(JSON.stringify(summary, null, 2));
