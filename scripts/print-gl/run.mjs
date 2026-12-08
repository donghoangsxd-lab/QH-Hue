/**
 * Chạy toàn bộ kiểm thử thuần print-gl (không mạng, không GL).
 * node scripts/print-gl/run.mjs
 */
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const dir = path.dirname(fileURLToPath(import.meta.url));
const tests = ['test-layout.mjs', 'test-tiling.mjs', 'test-budget.mjs'];
let code = 0;
for (const t of tests) {
  console.log(`\n======== ${t} ========`);
  const r = spawnSync(process.execPath, [path.join(dir, t)], { stdio: 'inherit' });
  if (r.status) code = r.status;
}
process.exit(code);
