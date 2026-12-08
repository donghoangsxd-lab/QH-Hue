import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { ensureDir } from './paths.mjs';

export function sha1_12(file) {
  const h = crypto.createHash('sha1');
  const fd = fs.openSync(file, 'r');
  const buf = Buffer.allocUnsafe(1 << 20);
  for (let n; (n = fs.readSync(fd, buf, 0, buf.length, null)) > 0;) h.update(buf.subarray(0, n));
  fs.closeSync(fd);
  return h.digest('hex').slice(0, 12);
}

/** Chạy tippecanoe → <outDir>/<name>.<sha1_12>.pmtiles (xóa bản cùng tên cũ). Trả { file, bytes, hash, log }. */
export function runTippecanoe({ name, inputs, outDir, tmpDir, args, layerArgs = [] }) {
  ensureDir(outDir);
  ensureDir(tmpDir);
  const raw = path.join(outDir, `${name}.raw.pmtiles`);
  const full = ['-o', raw, '--force', '--read-parallel', `--temporary-directory=${tmpDir}`, ...args, ...layerArgs, ...inputs];
  const r = spawnSync('tippecanoe', full, { encoding: 'utf8', maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'pipe'] });
  const log = `${r.stdout || ''}${r.stderr || ''}`;
  if (r.status !== 0) throw new Error(`tippecanoe ${name} exit ${r.status}\n${log.slice(-2000)}`);
  const hash = sha1_12(raw);
  for (const f of fs.readdirSync(outDir)) if (f.startsWith(`${name}.`) && f.endsWith('.pmtiles') && f !== path.basename(raw)) fs.unlinkSync(path.join(outDir, f));
  const dest = path.join(outDir, `${name}.${hash}.pmtiles`);
  fs.renameSync(raw, dest);
  return { file: dest, bytes: fs.statSync(dest).size, hash, log };
}
