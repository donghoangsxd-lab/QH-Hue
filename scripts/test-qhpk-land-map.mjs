// CI: lớp GIS giao thông / mặt nước không bị ký hiệu lô lệch tô YT, DVCC, TMDV, cây xanh.
// Quét fixture local (data|public)/qhpk-pilot nếu có; luôn kiểm unit probes.
//   node scripts/test-qhpk-land-map.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { landPatternKey, TT16_STYLES, isTransportLand, landParcelStyle } from '../public/js/tt16Symbols.js';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BAD_ON_ROAD = new Set(['7-YT', 'CC-DV', '9-TM', 'T-TM', 'T-DV', '1-CV', 'CX-HC', 'CX-CD', '8-VH', 'O-NO', 'O-HH', 'CQ', 'DL']);
const BAD_ON_WATER = new Set(['9-TM', 'T-TM', 'T-DV', 'CC-DV', '1-CV', 'CX-HC', 'CX-CD', 'RSX', 'RPH']);
const WATER_LAYER_RE = /^(DAT)?(MAT[\s_]?NUOC|SONG([\s_]?SUOI)?|SUOI|KENH([\s_]?RACH)?|HO([\s_]?NUOC)?)$|MAT[\s_]?NUOC$|^MATNUOC|^SONGSUOI/;

function fold(s) {
  return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'D').toUpperCase();
}

function compact(s) {
  return fold(s).replace(/[^A-Z0-9]+/g, '');
}

function isWaterLayer(layer) {
  const c = compact(layer);
  if (/CAYXANH|CONGVIEN|VENSONG|CANHQUAN/.test(c)) return false;
  return WATER_LAYER_RE.test(c) || /^(DAT)?MATNUOC/.test(c) || c === 'MATNUOC' || c === 'SONGSUOI' || c === 'DATSONGSUOI' || c === 'DATMATNUOC';
}

const probes = [
  ['Đất giao thông', 'YT-3', 'GT'],
  ['Đất giao thông', 'O-TM13', 'GT'],
  ['Đất giao thông cấp đô thị', 'CXDT-29', 'GT'],
  ['Đất giao thông cấp đô thị', 'TM-04', 'GT'],
  ['Đất giao thông', 'BDX5', '2-BDX'],
  ['Đất mặt nước', 'CX1-27', 'HO'],
  ['Đất mặt nước', 'OH-TM3.11', 'HO'],
  ['Sông suối', 'TM-01', 'SS'],
  ['Mặt nước', 'MN-17', 'HO'],
  ['Cây xanh sử dụng công cộng', 'CXCD.01', 'CX-CD']
];

for (const [layer, name, expect] of probes) {
  assert.equal(landPatternKey(layer, name), expect, `${layer} / ${name}`);
}

const roadStyle = landParcelStyle('Đất giao thông', { name: 'YT-3', phase: 'QH' });
assert.equal(roadStyle.fillColor, TT16_STYLES.GT.color, 'đường không tô màu y tế');
assert.equal(roadStyle.stroke, false);

const waterKey = landPatternKey('Đất mặt nước', 'CX1-9');
assert.equal(waterKey, 'HO');
assert.equal(TT16_STYLES[waterKey].color, '#004c99');

const pilotRoots = [
  path.join(repo, 'data/qhpk-pilot'),
  path.join(repo, 'public/data/qhpk-pilot'),
  'C:/Users/User/Desktop/DA HTKT Hue T9/CloneGit-Cursor/QH-Hue-gt-clip/data/qhpk-pilot'
];

let scanned = 0;
let bad = 0;
const samples = [];
const seenSlug = new Set();
for (const root of pilotRoots) {
  if (!fs.existsSync(root)) continue;
  for (const slug of fs.readdirSync(root)) {
    if (seenSlug.has(slug)) continue;
    const file = path.join(root, slug, 'su-dung-dat.json');
    if (!fs.existsSync(file)) continue;
    seenSlug.add(slug);
    scanned += 1;
    const doc = JSON.parse(fs.readFileSync(file, 'utf8'));
    for (const p of doc.parcels || []) {
      const layer = p.layer || '';
      const name = p.name || '';
      const key = landPatternKey(layer, name) || '';
      if (isTransportLand('', layer, '') && BAD_ON_ROAD.has(key)) {
        bad += 1;
        if (samples.length < 12) samples.push({ slug, kind: 'gt', layer, name, key });
      }
      if (isWaterLayer(layer) && BAD_ON_WATER.has(key)) {
        bad += 1;
        if (samples.length < 12) samples.push({ slug, kind: 'water', layer, name, key });
      }
    }
  }
}

assert.equal(bad, 0, `map lệch TT16: ${JSON.stringify(samples)}`);

// Sau clip GT theo ranh: số lô SDD mất không được vượt số lô GT bị bỏ/cắt mất
// (không được nuốt lô đất khác ngoài phần giao thông ngoài ranh).
const clipReport = path.join(repo, 'docs/qhpk-giao-thong-clip.json');
if (fs.existsSync(clipReport)) {
  const rep = JSON.parse(fs.readFileSync(clipReport, 'utf8'));
  const rows = Array.isArray(rep.rows) ? rep.rows : [];
  for (const row of rows) {
    const sdd = row.sdd;
    if (!sdd || sdd.parcelsBefore == null || sdd.parcelsAfter == null) continue;
    const lost = sdd.parcelsBefore - sdd.parcelsAfter;
    const gtLost = Math.max(0, (sdd.gtBefore || 0) - (sdd.gtAfter || 0));
    assert.ok(lost <= gtLost + 1, `${row.slug}: mất ${lost} lô SDD nhưng chỉ ${gtLost} lô GT (ngoài phần cắt GT theo ranh)`);
  }
}

console.log(`test-qhpk-land-map: ok probes=${probes.length} pilots=${scanned}`);
