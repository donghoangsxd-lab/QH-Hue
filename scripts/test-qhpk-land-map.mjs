// CI: lớp GIS cụ thể (DT-NC, GT, mặt nước…) không bị mã lô lệch tô; popup = bản đồ.
// Quét fixture local (data|public)/qhpk-pilot nếu có; luôn kiểm unit probes.
//   node scripts/test-qhpk-land-map.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { landPatternKey, TT16_STYLES, isTransportLand, landParcelStyle, landLabel, landColor, landAliasName } from '../public/js/tt16Symbols.js';
import { lotTypeLabel } from '../public/js/lotPopup.js';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BAD_ON_ROAD = new Set(['7-YT', 'CC-DV', '9-TM', 'T-TM', 'T-DV', '1-CV', 'CX-HC', 'CX-CD', '8-VH', 'O-NO', 'O-HH', 'CQ', 'DL']);
const BAD_ON_WATER = new Set(['9-TM', 'T-TM', 'T-DV', 'CC-DV', '1-CV', 'CX-HC', 'CX-CD', 'RSX', 'RPH']);
const WATER_LAYER_RE = /^(DAT)?(MAT[\s_]?NUOC|SONG([\s_]?SUOI)?|SUOI|KENH([\s_]?RACH)?|HO([\s_]?NUOC)?)$|MAT[\s_]?NUOC$|^MATNUOC|^SONGSUOI/;
const SCHOOL_KEYS = new Set(['3-MN', '4-TH', '5-THCS', '6-THPT']);
const DTNC_KEYS = new Set(['DT-NC', 'T-DT', 'C-DT']);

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

function family(key) {
  if (!key) return '';
  if (SCHOOL_KEYS.has(key)) return 'SCHOOL';
  if (DTNC_KEYS.has(key)) return 'DT-NC';
  if (key === '2-BDX' || /^(GT|T-GT|C-GT)/.test(key)) return 'GT';
  if (/^(HO|SS|MNB|C-HO|C-SS|C-MNB|T-HO|T-SS|T-MNB)$/.test(key)) return 'WATER';
  if (/^(1-CV|CX-CD|CX-HC)/.test(key) || /^T-CX/.test(key)) return 'GREEN';
  return key;
}

/** Cùng logic nhãn popup (lotTypeLabel): khóa TT16 theo lớp / mã lô. */
function popupKey(layer, name, nhom = '') {
  const key = landPatternKey(layer, name) || '';
  if (key && TT16_STYLES[key]) return key;
  const raw = lotTypeLabel({ layer, name, nhom });
  return landPatternKey(raw, '') || landPatternKey(layer, '') || '';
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
  ['Cây xanh sử dụng công cộng', 'CXCD.01', 'CX-CD'],
  // DT-NC: lớp GIS / tên rõ thắng mã GD hoặc TH trên lô
  ['DAT_DaotaoNC', 'GD.A-01', 'DT-NC'],
  ['DAT_DaotaoNC', 'GD1', 'DT-NC'],
  ['HT_DAT_DaotaoNC', 'GD.14', 'DT-NC'],
  ['Đất đào tạo, nghiên cứu', 'GD.1', 'DT-NC'],
  ['Đất Đào tạo, nghiên cứu', 'TH17', 'DT-NC'],
  ['Đất đào tạo, dạy nghề', 'GD-5', 'DT-NC'],
  // Lớp trường chung + mã cấp; lớp đã → MN giữ mầm non
  ['Đất HTXH-Đất giáo dục', 'GD-THCS.03', '5-THCS'],
  ['Đất trường THCS_ tiểu học_mầm non → MN', 'GD.A-02', '3-MN'],
  ['Đất trường THPT', 'GD-01', '6-THPT'],
  // QHCT «Đất giáo dục» / GD-* = trường học, không nhãn/hatch DT-NC
  ['Đất giáo dục', 'GD-3', '4-TH']
];

for (const [layer, name, expect] of probes) {
  assert.equal(landPatternKey(layer, name), expect, `${layer} / ${name}`);
  assert.equal(popupKey(layer, name), expect, `popup ${layer} / ${name}`);
}
assert.equal(landLabel('Đất giáo dục'), 'Đất giáo dục');
assert.notEqual(landLabel('Đất giáo dục'), 'Đất đào tạo, nghiên cứu');
assert.equal(landLabel('Đất đào tạo, nghiên cứu'), 'Đất đào tạo, nghiên cứu');
assert.equal(TT16_STYLES['4-TH'].color, '#e25b48');
assert.equal(landColor('Đất giáo dục'), TT16_STYLES['4-TH'].color);

// Thống kê / popup: giữ tên lớp cây xanh, màu 1-CV — không gom «Đất công cộng - dịch vụ»
assert.equal(lotTypeLabel({ layer: 'Đất cây xanh sử dụng công cộng' }), 'Đất cây xanh sử dụng công cộng');
assert.equal(landPatternKey('Đất cây xanh sử dụng công cộng'), '1-CV');
assert.equal(TT16_STYLES[landPatternKey('Đất cây xanh sử dụng công cộng')].color, '#66cc00');
assert.equal(lotTypeLabel({ layer: 'DAT_HTXH_CayxanhCC' }), 'Đất cây xanh công cộng');
assert.notEqual(lotTypeLabel({ layer: 'Đất cây xanh sử dụng công cộng' }), landLabel('Đất cây xanh sử dụng công cộng'));

const roadStyle = landParcelStyle('Đất giao thông', { name: 'YT-3', phase: 'QH' });
assert.equal(roadStyle.fillColor, TT16_STYLES.GT.color, 'đường không tô màu y tế');
assert.equal(roadStyle.stroke, false);

const waterKey = landPatternKey('Đất mặt nước', 'CX1-9');
assert.equal(waterKey, 'HO');
assert.equal(TT16_STYLES[waterKey].color, '#004c99');

const dtncStyle = landParcelStyle('DAT_DaotaoNC', { name: 'GD.A-01', phase: 'QH', detailed: true });
assert.equal(dtncStyle.fillColor || dtncStyle.color || TT16_STYLES['DT-NC'].color, TT16_STYLES['DT-NC'].color
  || dtncStyle.fillColor);
assert.notEqual(landPatternKey('DAT_DaotaoNC', 'GD.A-01'), '4-TH');
assert.equal(TT16_STYLES[landPatternKey('DAT_DaotaoNC', 'GD.A-01')].color, '#007399');

const pilotRoots = [
  path.join(repo, 'data/qhpk-pilot'),
  path.join(repo, 'public/data/qhpk-pilot'),
  'C:/Users/User/Desktop/DA HTKT Hue T9/CloneGit-Cursor/QH-Hue-gt-clip/data/qhpk-pilot'
];

let scanned = 0;
let bad = 0;
let mapPopupMism = 0;
const samples = [];
const mismSamples = [];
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
      const pop = popupKey(layer, name, p.nhom || '');
      if (key !== pop && family(key) !== family(pop)) {
        mapPopupMism += 1;
        if (mismSamples.length < 12) mismSamples.push({ slug, layer, name, key, pop });
      }
      // Lớp DT-NC / đào tạo không được tô trường học
      const alone = landPatternKey(layer, '') || '';
      if (DTNC_KEYS.has(alone) && SCHOOL_KEYS.has(key)) {
        bad += 1;
        if (samples.length < 12) samples.push({ slug, kind: 'dtnc', layer, name, key });
      }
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
assert.equal(mapPopupMism, 0, `bản đồ ≠ popup: ${JSON.stringify(mismSamples)}`);

// Sau clip GT theo ranh: số lô SDD mất không được vượt số lô GT bị bỏ/cắt mất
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

console.log(`test-qhpk-land-map: ok probes=${probes.length} pilots=${scanned} mapPopupMism=0`);
