#!/usr/bin/env node
/**
 * Regression: QH756 MapLibre — viền lô và nhãn loại đất phải hiện khi mở Trục B.
 *
 * Nguyên nhân gốc (3 vấn đề):
 *  1. QH756_OUTLINE_FEAT_CAP = 8000 < 12.380 feature → 4.380 lô (35%) không có viền ở bất kỳ zoom nào.
 *  2. QH756_OUTLINE_MIN_Z = 11 + line-width 0,15px tại z11 → viền tàng hình ở zoom tỉnh thường dùng;
 *     Leaflet dùng weight:0,4 ở mọi zoom; MapLibre cần min-z thấp hơn và width khởi đầu ≥ 0,4px.
 *  3. Nhãn mã đất: minzoom ≥ 15 (không trải ODT/SKN ở khung TP z12–14);
 *     text-allow-overlap/ignore-placement = false + text-padding ≥ 6 (không chồng chữ).
 *     Không gọi setLayerZoomRange(label, 0, 24) — ghi đè minzoom gây thảm nhãn.
 *
 * node scripts/test-ml-qh756-sdd-layers.mjs
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

const axes = read('public/js/maplibre/axisLayers.js');

// --- 1. QH756_OUTLINE_FEAT_CAP ≥ 15000 ---
const capMatch = axes.match(/QH756_OUTLINE_FEAT_CAP\s*=\s*(\d+)/);
assert.ok(capMatch, 'QH756_OUTLINE_FEAT_CAP phải tồn tại');
const cap = parseInt(capMatch[1], 10);
assert.ok(cap >= 15000, `QH756_OUTLINE_FEAT_CAP=${cap} quá thấp cho 12.380 feature (cần ≥15000)`);

// --- 2. QH756_OUTLINE_MIN_Z ≤ 10 ---
const minZMatch = axes.match(/QH756_OUTLINE_MIN_Z\s*=\s*(\d+)/);
assert.ok(minZMatch, 'QH756_OUTLINE_MIN_Z phải tồn tại');
const minZ = parseInt(minZMatch[1], 10);
assert.ok(minZ <= 10, `QH756_OUTLINE_MIN_Z=${minZ} quá cao; viền không thấy ở zoom tỉnh z10 (cần ≤10)`);

// --- 3. line-width tại zoom min ≥ 0.3px; giá trị cũ 0,15px ở z11 không còn ---
// Lấy ensureQh756Sdd để kiểm tra — tránh line-width của lớp khác
const fnStart = axes.indexOf('export async function ensureQh756Sdd(');
assert.ok(fnStart >= 0, 'ensureQh756Sdd tồn tại');
const fnSlice = axes.slice(fnStart, fnStart + 6000);

// Giá trị 0.15 không được xuất hiện trong line-width block của ensureQh756Sdd
assert.doesNotMatch(
  fnSlice,
  /line-width[\s\S]{0,300}0\.15/,
  "line-width không được có 0.15px (quá mảnh, tàng hình ở zoom tỉnh)"
);
// Phải có giá trị ≥ 0.3px tại zoom min-zoom (ví dụ 8, 0.4)
assert.match(
  fnSlice,
  /line-width[\s\S]{0,300}8,\s*0\.[3-9]/,
  "line-width phải bắt đầu từ z8 với giá trị ≥ 0.3px (parity Leaflet weight:0.4)"
);

// --- 4. Nhãn: ẩn ở zoom rộng; không chồng chữ khi zoom gần ---
const labelBlockIdx = fnSlice.indexOf('id: LYR.qh756Label');
assert.ok(labelBlockIdx >= 0, 'layer qh756Label phải có trong ensureQh756Sdd');
const labelSlice = fnSlice.slice(labelBlockIdx, labelBlockIdx + 700);
assert.match(
  labelSlice,
  /minzoom:\s*QH756_LABEL_MIN_ZOOM/,
  'nhãn QH756 gắn minzoom = QH756_LABEL_MIN_ZOOM'
);
assert.match(
  labelSlice,
  /'text-allow-overlap':\s*false/,
  'nhãn QH756: text-allow-overlap false (không thảm chữ)'
);
assert.match(
  labelSlice,
  /'text-ignore-placement':\s*false/,
  'nhãn QH756: text-ignore-placement false'
);
assert.match(
  labelSlice,
  /'text-padding':\s*[6-9]/,
  'nhãn QH756: text-padding ≥ 6'
);
assert.match(
  fnSlice,
  /setLayerZoomRange\(\s*LYR\.qh756Label\s*,\s*QH756_LABEL_MIN_ZOOM\s*,\s*24\s*\)/,
  'setLayerZoomRange nhãn giữ QH756_LABEL_MIN_ZOOM (không nới về 0)'
);
assert.doesNotMatch(
  fnSlice,
  /setLayerZoomRange\(\s*LYR\.qh756Label\s*,\s*0\s*,/,
  'không được setLayerZoomRange(qh756Label, 0, …)'
);

// --- 5. QH756_LAYERS đủ 3 lớp; setQh756Visible dùng QH756_LAYERS ---
assert.match(
  axes,
  /QH756_LAYERS\s*=\s*\[.*qh756Fill.*qh756Line.*qh756Label/,
  'QH756_LAYERS có cả 3 lớp fill, line, label'
);
assert.match(
  axes,
  /function setQh756Visible\([\s\S]{0,30}\)\s*\{[\s\S]{0,200}for \(const id of QH756_LAYERS\)/,
  'setQh756Visible lặp qua QH756_LAYERS'
);

// --- 6. buildQh756OutlineFc với sdd.json thực bao phủ toàn bộ feature ---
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

function buildQh756OutlineFc(fc, capVal) {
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
    if (out.length >= capVal) break;
  }
  return { type: 'FeatureCollection', features: out.length > capVal ? out.slice(0, capVal) : out };
}

const sddPath = path.join(root, 'public/data/qh756/sdd.json');
const sddDoc = JSON.parse(fs.readFileSync(sddPath, 'utf8'));
const totalFeatures = sddDoc?.features?.length || 0;
assert.ok(totalFeatures > 0, 'sdd.json có feature');

const outlineFc = buildQh756OutlineFc(sddDoc, cap);
assert.ok(outlineFc.features.length > 0, 'outline FC không rỗng');
assert.ok(
  outlineFc.features.length >= totalFeatures,
  `outline phải bao phủ toàn bộ ${totalFeatures} feature (thực tế: ${outlineFc.features.length}); cap=${cap}`
);
for (const f of outlineFc.features.slice(0, 5)) {
  assert.equal(f.geometry.type, 'LineString', 'outline feature là LineString');
}

// --- 7. SHELL_V nhất quán qua 5 vị trí ---
const gbaV = read('public/js/gbaVersion.js');
const swJs = read('public/sw.js');
const indexHtml = read('public/index.html');

const vMatch = gbaV.match(/SHELL_V\s*=\s*'([^']+)'/);
assert.ok(vMatch, 'gbaVersion.js có SHELL_V');
const shellV = vMatch[1];

assert.match(swJs, new RegExp(`SHELL_V\\s*=\\s*'${shellV}'`), 'sw.js SHELL_V khớp');
assert.ok(indexHtml.includes(shellV), `index.html chứa SHELL_V ${shellV}`);
const occurrences = (indexHtml.match(new RegExp(shellV, 'g')) || []).length;
assert.ok(occurrences >= 3, `index.html chứa SHELL_V ≥3 lần (thực tế: ${occurrences})`);

console.log(
  `test-ml-qh756-sdd-layers: ok (SHELL_V=${shellV}, sdd=${totalFeatures}, ` +
  `outline=${outlineFc.features.length} LineStrings, cap=${cap}, minZ=${minZ})`
);
