#!/usr/bin/env node
/**
 * Chạy pipeline precompute local.
 *   node scripts/precompute/run-all.mjs --sample
 *   node scripts/precompute/run-all.mjs --full   # Overpass 1 request bbox Huế (có thể chậm/timeout)
 */
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '../..');
const sample = process.argv.includes('--sample') || !process.argv.includes('--full');
const flag = sample ? '--sample' : '';

function run(script, args = []) {
  const cmd = ['node', path.join(__dirname, script), ...args.filter(Boolean)];
  console.log('\n>', cmd.join(' '));
  const t0 = Date.now();
  const r = spawnSync(process.execPath, cmd.slice(1), { cwd: root, stdio: 'inherit', env: process.env });
  if (r.status !== 0) {
    console.error(`FAIL ${script} exit ${r.status}`);
    process.exit(r.status || 1);
  }
  return Date.now() - t0;
}

const times = {};
times.fetch = run('fetch-osm.mjs', [flag]);
times.graph = run('build-road-graph.mjs', [flag]);
times.test = run('test-router.mjs', []);
times.service = run('build-service-areas.mjs', [flag]);
times.coverage = run('build-coverage-grid.mjs', [flag]);
times.flood = run('build-flood-table.mjs', [flag]);
times.wards = run('build-ward-stats.mjs', [flag]);

const outDir = path.join(__dirname, 'out');
const files = fs.readdirSync(outDir).map(name => {
  const p = path.join(outDir, name);
  const st = fs.statSync(p);
  return { name, bytes: st.size, kb: Math.round(st.size / 1024) };
});

const summary = {
  mode: sample ? 'sample' : 'full',
  timesMs: times,
  totalMs: Object.values(times).reduce((a, b) => a + b, 0),
  outputs: files,
  freeDiskHint: 'Xóa scripts/precompute/cache/*.json tạm nếu không cần; không commit out/ >5MB'
};
fs.writeFileSync(path.join(outDir, sample ? 'run-summary-sample.json' : 'run-summary.json'), JSON.stringify(summary, null, 2));
console.log('\n=== SUMMARY ===');
console.log(JSON.stringify(summary, null, 2));
