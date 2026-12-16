
// Hieu luc danh muc do an truc B: ghi chu "Het hieu luc ..." trong o dien tich -> het hieu luc; cot Dien tich chi con so.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { planRowsFromSoTay, planItemActive, areaTextOf, areaNoteExpired } from '../public/js/catalogTableCore.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const items = [
  { ma: 'TH.A.002', ten: 'A', cap: 'QHCT', dienTichText: 'Hết hiệu lực theo QHPK trung tâm phía Nam' },
  { ma: 'PL.A.034', ten: 'B', cap: 'QHPK', dienTichText: 'Hết hiệu lực theo QĐ 308 ngày 21/01/2026' },
  { ma: 'PD.A.013', ten: 'C', cap: 'QHPK', dienTichText: 'Hết HL theo QĐ 41/QĐ-KKTCN ngày 31/3/2025' },
  { ma: 'TH.C.131', ten: 'D', cap: 'QHCT', dienTichText: 'Hết hiệu lực 1 phần do dự án bị thu hồi chủ trương đầu tư' },
  { ma: 'XX.A.001', ten: 'E', cap: 'QHCT', dienTichText: 'Hết hiệu lực theo QĐ 1', hieuLuc: true },
  { ma: 'XX.A.002', ten: 'F', cap: 'QHCT', dienTichHa: 12.5, hieuLuc: false },
  { ma: 'XX.A.003', ten: 'G', cap: 'QHCT', dienTichHa: 3 }
];
const rows = planRowsFromSoTay(items, [], {});
const by = Object.fromEntries(rows.map((r) => [r.maDoAn, r]));
assert.equal(by['TH.A.002'].hieuLuc, false);
assert.equal(by['PL.A.034'].hieuLuc, false, 'chu co dau to hop');
assert.equal(by['PD.A.013'].hieuLuc, false, 'Hết HL');
assert.equal(by['TH.C.131'].hieuLuc, true, 'het hieu luc 1 phan van con hieu luc');
assert.equal(by['TH.C.131'].areaNote.startsWith('Hết hiệu lực 1 phần'), true);
assert.equal(by['XX.A.001'].hieuLuc, true, 'admin khoi phuc thi theo admin');
assert.equal(by['XX.A.002'].hieuLuc, false);
assert.equal(by['XX.A.003'].hieuLuc, true);
for (const r of rows) assert.ok(!/[a-zA-Z]/.test(String(r.areaText || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')), 'dien tich khong chua chu: ' + r.maDoAn);
assert.equal(areaTextOf({ dienTichText: 'Hết hiệu lực theo QĐ 1' }), '');
assert.equal(areaNoteExpired('Hết hiệu lực một phần'), false);
assert.equal(planItemActive({ dienTichText: '12,5' }), true);
const active = rows.filter((r) => r.hieuLuc !== false).length;
const expired = rows.filter((r) => r.hieuLuc === false).length;
assert.equal(active + expired, rows.length);
assert.equal(expired, 4);

// Du lieu that (neu co ban chup) khong bat buoc.
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
assert.ok(pkg.scripts.test.includes('scripts/test-b-catalog-validity.mjs'), 'test chua co trong npm test');
console.log('test-b-catalog-validity: ok');

