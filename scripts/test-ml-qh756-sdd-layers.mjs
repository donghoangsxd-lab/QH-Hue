#!/usr/bin/env node
/**
 * Regression: QH756 MapLibre — viền lô và nhãn loại đất phải hiện khi mở Trục B.
 * Kiểm tra:
 *  1. add() trong ensureQh756Sdd có try-catch (không để lỗi addLayer một lớp làm tắt tất cả).
 *  2. QH756_LAYERS đủ 3 lớp [fill, line, label].
 *  3. setQh756Visible dùng QH756_LAYERS để bật/tắt từng lớp.
 *  4. buildQh756OutlineFc(fc) với sdd.json thực trả FC không rỗng (viền > 0 feature).
 *  5. SHELL_V nhất quán qua cả 5 vị trí (gbaVersion.js, sw.js, index.html ×3).
 * node scripts/test-ml-qh756-sdd-layers.mjs
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

// --- 1. add() trong ensureQh756Sdd có try-catch ---
const axes = read('public/js/maplibre/axisLayers.js');

const fnStart = axes.indexOf('export async function ensureQh756Sdd(');
assert.ok(fnStart >= 0, 'ensureQh756Sdd tồn tại trong axisLayers.js');
const fnSlice = axes.slice(fnStart, fnStart + 6000);

assert.match(
  fnSlice,
  /const add = \(spec\) => \{[\s\S]{0,50}if \(map\.getLayer\(spec\.id\)\) return true/,
  'add() trả true khi layer đã tồn tại'
);
assert.match(
  fnSlice,
  /try \{[\s\S]{0,120}map\.addLayer/,
  'add() bọc map.addLayer trong try{}'
);
assert.match(
  fnSlice,
  /} catch \(e\) \{[\s\S]{0,80}console\.warn/,
  'add() catch lỗi và console.warn'
);
assert.match(fnSlice, /return false;/, 'add() trả false khi addLayer thất bại');

// setQh756Visible(true) phải xuất hiện SAU khi add() label được định nghĩa/gọi
const setVisIdx = fnSlice.indexOf('setQh756Visible(true)');
assert.ok(setVisIdx >= 0, 'setQh756Visible(true) có trong ensureQh756Sdd');
const addLblIdx = fnSlice.indexOf('LYR.qh756Label');
assert.ok(addLblIdx >= 0 && addLblIdx < setVisIdx, 'add(qh756Label) trước setQh756Visible(true)');

// --- 2. QH756_LAYERS đủ 3 lớp ---
assert.match(
  axes,
  /QH756_LAYERS\s*=\s*\[.*qh756Fill.*qh756Line.*qh756Label/,
  'QH756_LAYERS có cả 3 lớp fill, line, label'
);

// --- 3. setQh756Visible dùng QH756_LAYERS ---
assert.match(
  axes,
  /function setQh756Visible\([\s\S]{0,30}\)\s*\{[\s\S]{0,200}for \(const id of QH756_LAYERS\)/,
  'setQh756Visible lặp qua QH756_LAYERS'
);

// --- 4. buildQh756OutlineFc với sdd.json thực ---
// Inline lại logic từ axisLayers.js (không import để tránh kéo theo Leaflet/browser deps).
const QH756_OUTLINE_FEAT_CAP = 8000;

function ringToLine(ring) {
  if (!Array.isArray(ring) || ring.length < 2) return null;
  const coords = ring.map((p) => [Number(p[0]), Number(p[1])]).filter(
    (p) => Number.isFinite(p[0]) && Number.isFinite(p[1])
  );
  if (coords.length < 2) return null;
  const a = coords[0];
  const b = coords[coords.length - 1];
  if (a[0] !== b[0] || a[1] !== b[1]) coords.push([a[0], a[1]]);
  return { type: 'LineString', coordinates: coords };
}

function buildQh756OutlineFc(fc) {
  const out = [];
  for (const f of fc?.features || []) {
    const g = f?.geometry;
    if (!g) continue;
    const props = { ma: f.properties?.ma };
    const pushRing = (ring) => {
      const line = ringToLine(ring);
      if (!line) return;
      out.push({ type: 'Feature', properties: props, geometry: line });
    };
    if (g.type === 'Polygon') {
      for (const ring of g.coordinates || []) pushRing(ring);
    } else if (g.type === 'MultiPolygon') {
      for (const poly of g.coordinates || []) {
        for (const ring of poly || []) pushRing(ring);
      }
    }
    if (out.length >= QH756_OUTLINE_FEAT_CAP) break;
  }
  return {
    type: 'FeatureCollection',
    features: out.length > QH756_OUTLINE_FEAT_CAP ? out.slice(0, QH756_OUTLINE_FEAT_CAP) : out
  };
}

const sddPath = path.join(root, 'public/data/qh756/sdd.json');
const sddDoc = JSON.parse(fs.readFileSync(sddPath, 'utf8'));
assert.ok(sddDoc?.features?.length > 0, 'sdd.json có feature');

const outlineFc = buildQh756OutlineFc(sddDoc);
assert.equal(outlineFc.type, 'FeatureCollection', 'outline trả FeatureCollection');
assert.ok(
  outlineFc.features.length > 0,
  `outline FC không rỗng (${outlineFc.features.length} features)`
);
for (const f of outlineFc.features.slice(0, 5)) {
  assert.equal(f.geometry.type, 'LineString', 'mỗi outline feature là LineString');
}

// --- 5. SHELL_V nhất quán qua 5 vị trí ---
const gbaV = read('public/js/gbaVersion.js');
const swJs = read('public/sw.js');
const indexHtml = read('public/index.html');

const vMatch = gbaV.match(/SHELL_V\s*=\s*'([^']+)'/);
assert.ok(vMatch, 'gbaVersion.js có SHELL_V');
const shellV = vMatch[1];

assert.match(swJs, new RegExp(`SHELL_V\\s*=\\s*'${shellV}'`), 'sw.js SHELL_V khớp gbaVersion.js');
assert.ok(indexHtml.includes(shellV), `index.html chứa SHELL_V ${shellV}`);
const occurrences = (indexHtml.match(new RegExp(shellV, 'g')) || []).length;
assert.ok(occurrences >= 3, `index.html chứa SHELL_V ít nhất 3 lần (thực tế: ${occurrences})`);

console.log(
  `test-ml-qh756-sdd-layers: ok` +
  ` (SHELL_V=${shellV}, sdd=${sddDoc.features.length} features, outline=${outlineFc.features.length} LineStrings)`
);
