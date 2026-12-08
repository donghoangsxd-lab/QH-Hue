#!/usr/bin/env node
// Chạy script Python trên Windows/Linux: thử python3 → py -3 → python.
import { spawnSync } from 'node:child_process';
import process from 'node:process';

const args = process.argv.slice(2);
if (!args.length) {
  console.error('usage: node scripts/run-python.mjs <script.py> [args...]');
  process.exit(2);
}

const attempts = process.platform === 'win32'
  ? [
    ['py', ['-3', ...args]],
    ['python', args],
    ['python3', args]
  ]
  : [
    ['python3', args],
    ['python', args],
    ['py', ['-3', ...args]]
  ];

let last = null;
for (const [cmd, cmdArgs] of attempts) {
  last = spawnSync(cmd, cmdArgs, { stdio: 'inherit', shell: false });
  if (last.error && (last.error.code === 'ENOENT' || last.error.code === 'EINVAL')) continue;
  if (typeof last.status === 'number') process.exit(last.status);
}
console.error('Không tìm thấy python3 / py / python để chạy:', args.join(' '));
process.exit(last?.status ?? 1);
