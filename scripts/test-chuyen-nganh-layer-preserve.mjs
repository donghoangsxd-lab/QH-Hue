// Mọi scheme có trên origin/main: số lớp index không được giảm so với main.
import assert from 'node:assert/strict';
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function byScheme(index) {
  const m = new Map();
  for (const row of index.layers || []) {
    if (!row || !row.scheme) continue;
    m.set(row.scheme, (m.get(row.scheme) || 0) + 1);
  }
  return m;
}

function loadMainIndex() {
  try {
    return JSON.parse(execSync('git show origin/main:public/data/chuyen-nganh/index.json', {
      cwd: repo,
      maxBuffer: 80e6,
      encoding: 'utf8'
    }));
  } catch {
    return JSON.parse(execSync('git show main:public/data/chuyen-nganh/index.json', {
      cwd: repo,
      maxBuffer: 80e6,
      encoding: 'utf8'
    }));
  }
}

const main = loadMainIndex();
const cur = JSON.parse(fs.readFileSync(path.join(repo, 'public/data/chuyen-nganh/index.json'), 'utf8'));
const a = byScheme(main);
const b = byScheme(cur);
const drops = [];
for (const [slug, n0] of a) {
  const n1 = b.get(slug) || 0;
  if (n1 < n0) drops.push({ slug, main: n0, now: n1 });
}
assert.equal(drops.length, 0, `Số lớp giảm so với main:\n${drops.map((d) => `${d.slug}: ${d.main}→${d.now}`).join('\n')}`);
assert.ok((cur.layers || []).length >= (main.layers || []).length,
  `Tổng layers ${(cur.layers || []).length} < main ${(main.layers || []).length}`);
console.log(JSON.stringify({
  ok: true,
  mainLayers: (main.layers || []).length,
  curLayers: (cur.layers || []).length,
  mainSchemes: a.size,
  curSchemes: b.size
}));
