// Mọi scheme trong baseline: số lớp index hiện tại không được giảm (chỉ cho phép tăng).
// Baseline = scripts/fixtures/chuyen-nganh-layer-baseline.json (đếm từ main, không raw).
// Không gọi git — CI shallow checkout không có ref main.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const baselinePath = path.join(repo, 'scripts/fixtures/chuyen-nganh-layer-baseline.json');

function byScheme(index) {
  const m = new Map();
  for (const row of index.layers || []) {
    if (!row || !row.scheme) continue;
    m.set(row.scheme, (m.get(row.scheme) || 0) + 1);
  }
  return m;
}

const baseline = JSON.parse(fs.readFileSync(baselinePath, 'utf8'));
const counts = baseline.counts || {};
assert.ok(Object.keys(counts).length > 0, 'baseline.counts trống');

const cur = JSON.parse(fs.readFileSync(path.join(repo, 'public/data/chuyen-nganh/index.json'), 'utf8'));
const now = byScheme(cur);
const drops = [];
for (const [slug, n0] of Object.entries(counts)) {
  const n1 = now.get(slug) || 0;
  if (n1 < Number(n0)) drops.push({ slug, baseline: n0, now: n1 });
}
assert.equal(
  drops.length,
  0,
  `Số lớp giảm so với baseline:\n${drops.map((d) => `${d.slug}: ${d.baseline}→${d.now}`).join('\n')}`
);
const baselineTotal = Number(baseline.mainLayers) || Object.values(counts).reduce((a, n) => a + Number(n), 0);
assert.ok(
  (cur.layers || []).length >= baselineTotal,
  `Tổng layers ${(cur.layers || []).length} < baseline ${baselineTotal}`
);
console.log(JSON.stringify({
  ok: true,
  baselineLayers: baselineTotal,
  curLayers: (cur.layers || []).length,
  baselineSchemes: Object.keys(counts).length,
  curSchemes: now.size
}));
