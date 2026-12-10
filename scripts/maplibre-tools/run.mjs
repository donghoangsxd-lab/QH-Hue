/**
 * Chạy unit + smoke tools MapLibre STEP 9.
 *   node scripts/maplibre-tools/run.mjs
 *   node scripts/maplibre-tools/run.mjs --unit-only
 */
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const dir = path.dirname(fileURLToPath(import.meta.url));
const unitOnly = process.argv.includes('--unit-only');
const tests = unitOnly
  ? ['test-format.mjs', 'test-cad-vn2000.mjs', 'test-georef.mjs', 'test-sketch-edit.mjs']
  : ['smoke.mjs'];

let code = 0;
for (const t of tests) {
  console.log(`\n======== ${t} ========`);
  const r = spawnSync(process.execPath, [path.join(dir, t)], {
    stdio: 'inherit',
    cwd: path.resolve(dir, '../..')
  });
  if (r.status) code = r.status;
}
process.exit(code);
