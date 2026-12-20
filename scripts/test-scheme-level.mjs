// Catalog: scale 500 không được level QHPK; mapid 20638 phải QHCT; báo lệch cấp với sổ tay.
// Trục B: tên 1/2000 không bao giờ QHCT; scale 500 trong schemes không kèm tên 1/2000.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  resolveSchemeLevel,
  retitleSchemeLevel,
  listLevelMismatches,
  indexSoTayByMapid,
  soTayForcesQhct,
  axisBrowseLevel,
  isScale2000Text
} from './scheme-level.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const schemesDoc = JSON.parse(fs.readFileSync(path.join(root, 'public/data/chuyen-nganh/schemes.json'), 'utf8'));
const soTayDoc = JSON.parse(fs.readFileSync(path.join(root, 'public/data/qh-so-tay.json'), 'utf8'));
const schemes = schemesDoc.schemes || [];

assert.equal(resolveSchemeLevel({ gisLevel: 'QHPK', scale: 500 }), 'QHCT');
assert.equal(
  resolveSchemeLevel({ gisLevel: 'QHPK', scale: 2000, soTayEntry: { cap: 'QHCT', ten: 'QHCTXD (tỷ lệ 1/500)' } }),
  'QHCT'
);
assert.equal(
  resolveSchemeLevel({ gisLevel: 'QHPK', scale: 2000, soTayEntry: { cap: 'QHPK', ten: 'QHPKXD 1/2000' } }),
  'QHPK'
);
assert.equal(retitleSchemeLevel('QHPK Khai triển khu vực', 'QHCT'), 'QHCT Khai triển khu vực');
assert.equal(soTayForcesQhct({ cap: 'QHCT', ten: 'x' }), true);
assert.equal(soTayForcesQhct({ cap: 'QHPK', ten: 'QHCTXD (tỷ lệ 1/500) A' }), true);

const scale500AsQhpk = schemes.filter((s) => Number(s.scale) === 500 && s.level === 'QHPK');
assert.deepEqual(
  scale500AsQhpk.map((s) => s.mapid),
  [],
  `scale 500 còn level QHPK: ${scale500AsQhpk.map((s) => s.mapid).join(', ')}`
);

const FOUR = [
  { mapid: 20638, wantLevel: 'QHCT', wantScale: 500, axis: 'QHCT' },
  { mapid: 20606, wantLevel: null, wantScale: 2000, axis: 'QHPK' },
  { mapid: 20635, wantLevel: null, wantScale: 2000, axis: 'QHPK' },
  { mapid: 19168, wantLevel: null, wantScale: 2000, axis: 'QHPK' }
];

for (const spec of FOUR) {
  const row = schemes.find((s) => Number(s.mapid) === spec.mapid);
  assert.ok(row, `thiếu mapid ${spec.mapid} trong schemes.json`);
  assert.equal(Number(row.scale), spec.wantScale, `mapid ${spec.mapid} scale phải ${spec.wantScale}`);
  if (spec.wantLevel) assert.equal(row.level, spec.wantLevel, `mapid ${spec.mapid} level`);
  if (spec.axis === 'QHPK') {
    assert.ok(isScale2000Text(row.name), `mapid ${spec.mapid} tên phải có 1/2000`);
  }
  assert.equal(
    axisBrowseLevel({
      tenQH: row.name,
      schemeLevel: row.level,
      schemeScale: row.scale,
      schemeName: row.name
    }),
    spec.axis,
    `trục B mapid ${spec.mapid} phải ${spec.axis}`
  );
}

const hit20638 = schemes.find((s) => Number(s.mapid) === 20638);
assert.equal(hit20638.priority, 3);
assert.match(hit20638.name, /^QHCT\b/);
assert.doesNotMatch(hit20638.name, /^QHPK\b/);

const byMap = indexSoTayByMapid(soTayDoc.items || []);
const so20638 = byMap.get(20638);
assert.ok(so20638, 'sổ tay thiếu mapid 20638');
assert.equal(so20638.ma, 'PL.C.024');
assert.equal(resolveSchemeLevel({ gisLevel: 'QHPK', scale: 2000, soTayEntry: so20638 }), 'QHCT');

assert.equal(
  axisBrowseLevel({
    tenQH: 'QHCT Khai triển khu vực Quảng trường trung tâm',
    schemeLevel: 'QHCT',
    schemeScale: 500,
    schemeName: hit20638.name
  }),
  'QHCT'
);
assert.equal(
  axisBrowseLevel({
    tenQH: 'QHCT (1/2000) Đàn Nam Giao',
    schemeLevel: 'QHCT',
    schemeScale: 500,
    schemeName: 'QHCT (1/2000) Đàn Nam Giao'
  }),
  'QHPK',
  'schemes level QHCT + scale 500 sai không thắng tên 1/2000'
);

// Tên chứa 1/2000 không bao giờ ra QHCT ở trục B.
const named2000 = schemes.filter((s) => isScale2000Text(s.name));
for (const s of named2000) {
  assert.equal(
    axisBrowseLevel({
      tenQH: s.name,
      schemeLevel: s.level,
      schemeScale: s.scale,
      schemeName: s.name
    }),
    'QHPK',
    `tên 1/2000 mapid ${s.mapid} không được QHCT ở trục B`
  );
}

// scale 500 trong schemes phải khớp tên không chứa 1/2000.
const scale500With2000Name = schemes.filter(
  (s) => Number(s.scale) === 500 && isScale2000Text(s.name)
);
assert.deepEqual(
  scale500With2000Name.map((s) => s.mapid),
  [],
  `scale 500 còn tên 1/2000: ${scale500With2000Name.map((s) => s.mapid).join(', ')}`
);

const mismatches = listLevelMismatches(schemes, soTayDoc.items || []);
const watch = new Set([23953, 20635, 20606, 19168, 20701, 22829, 21823, 22912]);
const watched = mismatches.filter((m) => watch.has(Number(m.mapid)));
console.log(`! 8 mã theo dõi (chỉ liệt kê, không sửa cấp ngoài 3 mã 1/2000):`);
for (const id of [...watch].sort((a, b) => a - b)) {
  const s = schemes.find((x) => Number(x.mapid) === id);
  const st = byMap.get(id);
  const m = watched.find((x) => Number(x.mapid) === id);
  console.log(
    `  mapid ${id}: schemes=${s ? `${s.level}/${s.scale ?? '—'}` : '—'} so-tay=${st ? `${st.ma} ${st.cap}` : '—'}${m ? ' [lệch]' : ''}`
  );
}

if (mismatches.length) {
  console.log(`! lệch cấp schemes ↔ sổ tay (${mismatches.length}):`);
  for (const row of mismatches) {
    console.log(
      `  mapid ${row.mapid} ${row.slug}: schemes=${row.schemeLevel}/${row.schemeScale || '—'} so-tay=${row.soMa} ${row.soCap}`
    );
  }
}

const SCALE_2000 = /1\s*\/\s*2\.?000\b/;
const soTay2000 = (soTayDoc.items || []).filter((it) => SCALE_2000.test(String(it.ten || '')));
const soTay2000NotPk = soTay2000.filter((it) => String(it.cap || '').toUpperCase() !== 'QHPK');
assert.deepEqual(
  soTay2000NotPk.map((it) => `${it.ma}:${it.cap}`),
  [],
  `sổ tay tên 1/2000 phải cấp QHPK: ${soTay2000NotPk.map((it) => it.ma).join(', ')}`
);
assert.equal(
  (soTayDoc.items || []).find((it) => it.ma === 'PX.A.004')?.cap,
  'QHPK'
);

console.log('test-scheme-level ok');
