#!/usr/bin/env node
/** Chạy tuần tự soak MapLibre còn thiếu; ghi status vào artifacts/lowend/soak-remaining-status.json */
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const outDir = path.join(root, 'artifacts', 'lowend');
const profiles = (process.argv.find((a) => a.startsWith('--profiles=')) || '--profiles=cpu4-fast3g,cpu6-fast3g,cpu4-4g,cpu6-4g')
  .slice(11).split(',').map((s) => s.trim()).filter(Boolean);
const base = (process.argv.find((a) => a.startsWith('--base=')) || '--base=http://127.0.0.1:8790').slice(7);

const statusPath = path.join(outDir, 'soak-remaining-status.json');
const status = { startedAt: new Date().toISOString(), done: [], failed: [], current: null };

function save() {
  fs.writeFileSync(statusPath, JSON.stringify(status, null, 2));
}

save();
let mergeFrom = path.join(outDir, 'canonical-partial.json');
if (!fs.existsSync(mergeFrom)) mergeFrom = path.join(outDir, 'lowend-partial.json');

for (const profile of profiles) {
  status.current = profile;
  save();
  console.log(`\n==== soak maplibre / ${profile} ====`);
  const r = spawnSync(
    process.execPath,
    [
      path.join(root, 'scripts/maplibre-lowend/run.mjs'),
      `--base=${base}`,
      '--engines=maplibre',
      `--profiles=${profile}`,
      '--soak-ms=300000',
      '--fps-ms=8000',
      `--merge-from=${mergeFrom}`,
      `--out=${outDir}`
    ],
    {
      cwd: root,
      env: { ...process.env, LOWEND_SKIP_WEBGL: '1' },
      encoding: 'utf8',
      timeout: 9 * 60 * 1000 // ≤ 9 phút / profile (shell-safe ceiling)
    }
  );
  fs.writeFileSync(path.join(outDir, `soak-ml-${profile}.out`), (r.stdout || '') + (r.stderr || ''));
  if (r.status === 0) {
    status.done.push(profile);
    // cập nhật mergeFrom = latest sau mỗi profile
    const latest = path.join(outDir, 'lowend-latest.json');
    if (fs.existsSync(latest)) {
      // Giữ paint canonical, chỉ lấy soak mới
      const can = JSON.parse(fs.readFileSync(mergeFrom, 'utf8'));
      const lat = JSON.parse(fs.readFileSync(latest, 'utf8'));
      const key = (x) => `${x.engine}::${x.profile}`;
      const map = new Map(can.runs.map((x) => [key(x), x]));
      for (const row of lat.runs) {
        if (!row.soak) continue;
        const k = key(row);
        if (map.has(k)) map.get(k).soak = row.soak;
        else map.set(k, row);
      }
      can.runs = [...map.values()];
      can.generatedAt = new Date().toISOString();
      fs.writeFileSync(mergeFrom, JSON.stringify(can, null, 2));
      fs.writeFileSync(path.join(outDir, 'lowend-partial.json'), JSON.stringify(can, null, 2));
    }
  } else {
    status.failed.push({ profile, status: r.status, signal: r.signal, err: (r.stderr || '').slice(-500) });
  }
  save();
}

status.current = null;
status.finishedAt = new Date().toISOString();
save();
console.log('DONE', JSON.stringify(status));
