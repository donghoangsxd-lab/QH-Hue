// CI: mọi đồ án QHCT 1/500 ≤2% lô mất màu và ≤5% diện tích không màu / gần trắng-xám.
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const r = spawnSync(process.execPath, ['scripts/audit-qhct-land-colors.mjs', '--ci'], {
  cwd: root,
  encoding: 'utf8',
  stdio: ['ignore', 'pipe', 'pipe']
});
if (r.stdout) process.stdout.write(r.stdout);
if (r.stderr) process.stderr.write(r.stderr);
if (r.status !== 0) {
  process.exit(r.status || 1);
}
console.log('test-qhct-land-colors: ok');
