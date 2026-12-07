// Catalog: scale 500 không được level QHPK; mapid 20638 phải QHCT; báo lệch cấp với sổ tay.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  resolveSchemeLevel,
  retitleSchemeLevel,
  listLevelMismatches,
  indexSoTayByMapid,
  soTayForcesQhct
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

const hit20638 = schemes.find((s) => Number(s.mapid) === 20638);
assert.ok(hit20638, 'thiếu mapid 20638 trong schemes.json');
assert.equal(hit20638.level, 'QHCT');
assert.equal(Number(hit20638.scale), 500);
assert.equal(hit20638.priority, 3);
assert.match(hit20638.name, /^QHCT\b/);
assert.doesNotMatch(hit20638.name, /^QHPK\b/);

const byMap = indexSoTayByMapid(soTayDoc.items || []);
const so20638 = byMap.get(20638);
assert.ok(so20638, 'sổ tay thiếu mapid 20638');
assert.equal(so20638.ma, 'PL.C.024');
assert.equal(resolveSchemeLevel({ gisLevel: 'QHPK', scale: 2000, soTayEntry: so20638 }), 'QHCT');

const mismatches = listLevelMismatches(schemes, soTayDoc.items || []);
// Chỉ báo — không FAIL CI vì nhiều dòng sổ tay cap lệch tên (QHCTXD vs QHPK).
if (mismatches.length) {
  console.log(`! lệch cấp schemes ↔ sổ tay (${mismatches.length}):`);
  for (const row of mismatches) {
    console.log(
      `  mapid ${row.mapid} ${row.slug}: schemes=${row.schemeLevel}/${row.schemeScale || '—'} so-tay=${row.soMa} ${row.soCap}`
    );
  }
}

console.log('test-scheme-level ok');
