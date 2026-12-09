#!/usr/bin/env node
/**
 * Soak một profile (tách process — tránh shell timeout).
 *
 *   node scripts/maplibre-lowend/soak-one.mjs --base=http://127.0.0.1:8790 --engine=maplibre --profile=baseline
 *
 * Ghi artifacts/lowend/soak-<engine>-<profile>.json rồi merge vào lowend-partial.json.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { spawn } from 'node:child_process';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const runPath = path.join(root, 'scripts', 'maplibre-lowend', 'run.mjs');

function parseArgs(argv) {
  const out = {
    base: 'http://127.0.0.1:8790',
    engine: 'maplibre',
    profile: 'baseline',
    soakMs: 300000,
    fpsMs: 8000,
    outDir: path.join(root, 'artifacts', 'lowend'),
    mergeFrom: path.join(root, 'artifacts', 'lowend', 'lowend-partial.json')
  };
  for (const a of argv) {
    if (a.startsWith('--base=')) out.base = a.slice(7);
    else if (a.startsWith('--engine=')) out.engine = a.slice(9);
    else if (a.startsWith('--profile=')) out.profile = a.slice(10);
    else if (a.startsWith('--soak-ms=')) out.soakMs = Number(a.slice(10)) || out.soakMs;
    else if (a.startsWith('--merge-from=')) out.mergeFrom = path.resolve(a.slice(13));
    else if (a.startsWith('--out=')) out.outDir = path.resolve(a.slice(6));
  }
  return out;
}

const args = parseArgs(process.argv.slice(2));
fs.mkdirSync(args.outDir, { recursive: true });
const logPath = path.join(args.outDir, `soak-${args.engine}-${args.profile}.log`);
const flagPath = path.join(args.outDir, `soak-${args.engine}-${args.profile}.done`);
if (fs.existsSync(flagPath)) fs.unlinkSync(flagPath);

const childArgs = [
  runPath,
  `--base=${args.base}`,
  `--engines=${args.engine}`,
  `--profiles=${args.profile}`,
  `--soak-ms=${args.soakMs}`,
  `--fps-ms=${args.fpsMs}`,
  `--merge-from=${args.mergeFrom}`,
  `--out=${args.outDir}`
];

const log = fs.openSync(logPath, 'w');
const child = spawn(process.execPath, childArgs, {
  cwd: root,
  env: { ...process.env, LOWEND_SKIP_WEBGL: '1' },
  detached: true,
  stdio: ['ignore', log, log]
});
child.unref();

fs.writeFileSync(
  path.join(args.outDir, `soak-${args.engine}-${args.profile}.pid`),
  String(child.pid)
);
console.log(`started pid=${child.pid} log=${logPath}`);
console.log(`poll: wait for soak in lowend-partial / lowend-latest, or ${flagPath}`);
