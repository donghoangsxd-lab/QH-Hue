// Bảng danh mục quy hoạch: mặc định QHC → QHPK → QHCT, điều chỉnh cục bộ đi theo đồ án gốc.
import fs from 'fs';
import assert from 'assert';
import { planRowsFromSoTay, arrangePlanRowsDefault, isCucBoPlanRow, groupPlanRowsByLevel } from '../public/js/catalogTableCore.js';

const rank = { QHC: 0, QHPK: 1, QHCT: 2 };
const rk = (lv) => (lv in rank ? rank[lv] : 9);

// 1. Dữ liệu thật: thứ tự cấp không giảm, trong mỗi cấp giữ thứ tự hiện có, không mất dòng.
const sheet = JSON.parse(fs.readFileSync(new URL('../public/data/qh-so-tay.json', import.meta.url), 'utf8'));
const rows = planRowsFromSoTay(sheet.items, []);
const mixed = [...rows].reverse();
const arr = arrangePlanRowsDefault(mixed);
for (let i = 1; i < arr.length; i++) assert.ok(rk(arr[i - 1].level) <= rk(arr[i].level), 'cấp phải tăng dần');
for (const lv of ['QHC', 'QHPK', 'QHCT']) {
  const before = mixed.filter((r) => r.level === lv && !isCucBoPlanRow(r)).map((r) => r.id);
  const after = arr.filter((r) => r.level === lv && !r.orphanDccbGroup).map((r) => r.id);
  assert.deepStrictEqual(after, before, 'giữ thứ tự trong cấp ' + lv);
}
const loose = rows.filter(isCucBoPlanRow);
const groups = groupPlanRowsByLevel(arr).filter((x) => x.type === 'group').map((x) => x.id);
assert.deepStrictEqual(groups, ['QHC', 'QHPK', 'QHCT']);
const realKids = rows.reduce((n, r) => n + (r.children || []).length, 0);

// 2. Dòng cục bộ đứng riêng: theo đồ án gốc qua mã cha / mã dạng <cha>.nn; không rõ cha thì gom cuối cấp.
const base = [
  { id: 'A1', maDoAn: 'A1', level: 'QHC', name: 'QHC 1', children: [] },
  { id: 'C1', maDoAn: 'C1', level: 'QHCT', name: 'QHCT 1', children: [{ id: 'C1.01', loaiDong: 'dccb', ten: 'ĐCCB cũ' }] },
  { id: 'B1', maDoAn: 'B1', level: 'QHPK', name: 'QHPK 1', children: [] },
  { id: 'C1.02', maDoAn: 'C1.02', level: 'QHCT', name: 'Điều chỉnh cục bộ khu X', children: [] },
  { id: 'Z9', maDoAn: 'Z9', level: 'QHPK', name: 'ĐCCB không rõ cha', children: [] },
  { id: 'A2', maDoAn: 'A2', level: 'QHC', name: 'QHC 2', parentMa: 'A1', loaiDong: 'dccb', children: [] },
  { id: 'B2', maDoAn: 'B2', level: 'QHPK', name: 'Điều chỉnh QHPK Y', children: [] }
];
const out = arrangePlanRowsDefault(base);
assert.deepStrictEqual(out.map((r) => r.id), ['A1', 'B1', 'B2', 'dccb-orphan:QHPK', 'C1']);
assert.deepStrictEqual(out[0].children.map((c) => c.id), ['A2']);
assert.deepStrictEqual(out.find((r) => r.id === 'C1').children.map((c) => c.id), ['C1.01', 'C1.02']);
assert.deepStrictEqual(out.find((r) => r.orphanDccbGroup).children.map((c) => c.id), ['Z9']);
assert.ok(!isCucBoPlanRow({ name: 'Điều chỉnh QHPK Y' }), 'điều chỉnh toàn bộ không phải cục bộ');
assert.strictEqual(base[3].children.length, 0, 'không sửa mảng gốc');

// 3. Giao diện: dòng con ẩn mặc định, có nút mũi tên aria-expanded, mở lại bảng thì thu gọn.
const js = fs.readFileSync(new URL('../public/js/catalogTable.js', import.meta.url), 'utf8');
assert.match(js, /expandedDccb\.has\(String\(parent\.id\)\) \? '' : ' hidden'/);
assert.match(js, /data-catalog-dccb-toggle=/);
assert.match(js, /aria-expanded="\$\{kidsOpen/);
assert.match(js, /expandedDccb\.clear\(\)/);
assert.match(js, /visibleRows = arrangePlanRowsDefault\(visibleRows\)/);

console.log('OK test-plan-stats-sort: rows', rows.length, '| dòng cục bộ đứng riêng', loose.length,
  '| dòng con ĐCCB/đính chính', realKids, '| nhóm mồ côi', arr.filter((r) => r.orphanDccbGroup).map((r) => r.level + ':' + r.children.length).join(',') || 'không');
