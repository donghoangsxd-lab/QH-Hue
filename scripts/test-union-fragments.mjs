import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { unionFragmentsSafe, multiPolygonOfAll } from './lib/union-fragments.mjs';

const require = createRequire(import.meta.url);
const areaMod = require('@turf/area');
const area = areaMod.default || areaMod;
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const fx = JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts/fixtures/qhpk-union-fragments.json'), 'utf8'));

// Dien tich thuoc tinh (dien_tich_m2) cua 3 lo bi cat khi #321 doc lai lop gop qhpk_2000.
const EXPECT = {
  'qhpk-kinh-thanh-hue-ed57054e_QH-735': 26331.2,
  'qhpk-huong-tho-d3f4a73d_QH-255': 3447.3,
  'qhpk-huong-tho-d3f4a73d_QH-253': 18144.9
};
let fail = 0;
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) fail += 1; };

for (const [id, exp] of Object.entries(EXPECT)) {
  const frags = (fx.lots[id] || []).map((f) => f.geometry);
  ok(frags.length > 1, id + ': co ' + frags.length + ' manh tile trong fixture');
  const r = unionFragmentsSafe(frags, id);
  const a = area({ type: 'Feature', properties: {}, geometry: r.geometry });
  const ratio = a / exp;
  ok(Math.abs(ratio - 1) <= 0.02, id + ': dien tich sau gop ' + Math.round(a) + ' m2 / ' + exp + ' = ' + ratio.toFixed(4) + ' (method ' + r.method + ')');
  ok(r.method !== 'multipolygon-all', id + ': gop duoc thanh hinh lien (khong phai fallback)');
}

// Fallback: neu union van that bai thi giu TAT CA manh, khong chi manh dau.
{
  const frags = fx.lots['qhpk-kinh-thanh-hue-ed57054e_QH-735'].map((f) => f.geometry);
  const all = multiPolygonOfAll(frags);
  const aAll = area({ type: 'Feature', properties: {}, geometry: all });
  const aFirst = area({ type: 'Feature', properties: {}, geometry: frags[0] });
  ok(aAll > aFirst * 5, 'fallback MultiPolygon giu tat ca manh (' + Math.round(aAll) + ' m2 tong manh > 5x manh dau ' + Math.round(aFirst) + ')');
}

// Hai reader phai dung unionFragmentsSafe, khong con nhanh "giu manh dau".
for (const f of ['scripts/lib/read-merged-lots.mjs', 'scripts/maplibre-data/lib/read-pmtiles.mjs']) {
  const s = fs.readFileSync(path.join(ROOT, f), 'utf8');
  ok(s.includes('unionFragmentsSafe(frags') && !s.includes('giữ mảnh đầu'), f + ': dung unionFragmentsSafe');
}

if (fail) { console.error(fail + ' check failed'); process.exit(1); }
console.log('OK test-union-fragments');
