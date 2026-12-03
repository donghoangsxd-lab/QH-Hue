// Kiểm tra logic bộ công cụ duyệt đồ án (projectChecklistCore.js): khung bước, tiêu chí hạ tầng xã hội, tổng hợp.
import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const core = await import(pathToFileURL(path.join(root, 'public/js/projectChecklistCore.js')).href);
const { CHECK_STEPS, CHECK_GROUPS, evaluateStep, stepCoverRows, summarizeChecks, planLotsOf, checkStepOfRow, worstState } = core;

assert.equal(CHECK_STEPS.length, 14);
assert.deepEqual(CHECK_GROUPS.map(g => g.key), ['xahoi', 'kythuat', 'chitieu']);
assert.deepEqual(
  CHECK_STEPS.filter(s => !s.frame).map(s => s.id),
  ['giao-duc', 'y-te', 'van-hoa', 'cho-tmdv', 'cay-xanh', 'bai-do-xe']
);
assert.equal(new Set(CHECK_STEPS.map(s => s.id)).size, CHECK_STEPS.length);
CHECK_STEPS.filter(s => s.frame).forEach(step => {
  const r = evaluateStep(step, { kind: 'QHPK', lots: [], people: 20000, covers: {} });
  assert.equal(r.state, 'frame');
  assert.equal(r.criteria.length, 0);
});

const L = (layer, name, area, extra = {}) => ({ layer, name, area, phase: 'QH', ...extra });
const MN = 'DAT_HTXH_TRUONGHOC_MN';
const lots = [
  L(MN, 'MN-01', 9000),
  L(MN, 'MN-02', 500),
  L('Đất văn hóa → VH', 'CC-01', 6000),
  L('Đất công viên → CV_DV', 'CV-01', 6000),
  L('Đất công viên → CV_DV', 'CV-02', 300)
];
const cover = (pct, count = 2) => ({ housingCoverPct: pct, facilityCount: count, peopleUnserved: 1000 });

const edu = evaluateStep(CHECK_STEPS[0], { kind: 'QHPK', lots, people: 20000, covers: { '3-MN': cover(95) } });
const mnScale = edu.criteria.find(c => c.id === '3-MN:Quy mô đất');
assert.equal(mnScale.status, 'fail', 'MN 9.500 m2 < 0,6 x 20.000 = 12.000');
const mnMin = edu.criteria.find(c => c.id === '3-MN:Quy mô tối thiểu mỗi công trình');
assert.equal(mnMin.status, 'warn', 'MN-02 nhỏ hơn 800 m2');
assert.equal(edu.criteria.find(c => c.id === '3-MN:Độ phủ đất ở').status, 'pass');
assert.equal(edu.state, 'fail');
assert.ok(edu.criteria.every(c => c.rowKey !== 'THPT'), 'đúng 20.000 dân chưa có THPT');
const eduBig = evaluateStep(CHECK_STEPS[0], { kind: 'QHPK', lots, people: 20001, covers: {} });
assert.ok(eduBig.criteria.some(c => c.rowKey === 'THPT'));

const noPop = evaluateStep(CHECK_STEPS[0], { kind: 'QHPK', lots, people: 0, covers: { '3-MN': cover(50) } });
assert.equal(noPop.criteria.find(c => c.id === '3-MN:Quy mô đất').status, 'na');
assert.equal(noPop.criteria.find(c => c.id === '3-MN:Độ phủ đất ở').status, 'fail');

const health = evaluateStep(CHECK_STEPS[1], { kind: 'QHPK', lots, people: 20000, covers: { YT_DV: cover(80) } });
assert.equal(health.criteria.find(c => c.id === 'YT_DV:Độ phủ đất ở').status, 'warn', 'chưa có lô y tế');
assert.equal(health.criteria.find(c => c.id === 'YT_DV:Quy mô tối thiểu mỗi công trình').status, 'na');
assert.equal(health.state, 'warn');

const culture = evaluateStep(CHECK_STEPS[2], { kind: 'QHPK', lots, people: 20000, covers: { VH_DV: cover(75) } });
assert.equal(culture.criteria.find(c => c.id === 'VH_DV:Độ phủ đất ở').status, 'fail', 'dưới 90% là chưa đạt');
assert.equal(culture.criteria.find(c => c.id === 'VH_DV:Quy mô tối thiểu mỗi công trình').status, 'pass');

const market = evaluateStep(CHECK_STEPS[3], { kind: 'QHPK', lots, people: 20000, covers: { TM_DV: cover(0, 0) } });
const dvcc = market.criteria.find(c => c.id === 'DVCC_ALL:Quy mô đất');
assert.equal(dvcc.status, 'fail');
assert.match(dvcc.note, /đạt \d/);

const green = evaluateStep(CHECK_STEPS[4], { kind: 'QHPK', lots, people: 20000, covers: { CV_DV: cover(92) } });
assert.equal(green.criteria.find(c => c.id === 'CV_DV:Quy mô đất').status, 'fail', '6.300 m2 < 2 x 20.000');
assert.equal(green.criteria.find(c => c.id === 'CV_DV:Quy mô tối thiểu mỗi công trình').status, 'warn');
assert.equal(green.criteria.find(c => c.id === 'CV_DV:Công viên, vườn hoa mỗi đơn vị ở').status, 'pass');
const greenMany = evaluateStep(CHECK_STEPS[4], { kind: 'QHPK', lots, people: 61000, covers: {} });
assert.equal(greenMany.criteria.find(c => c.id === 'CV_DV:Công viên, vườn hoa mỗi đơn vị ở').status, 'fail', '4 đơn vị ở, mới có 1 khu ≥ 5.000 m2');

const qhc = evaluateStep(CHECK_STEPS[4], { kind: 'QHC', lots: [L('Đất công viên → CV_DT', 'CV-01', 80000)], people: 10000, covers: { CV_DT: cover(100, 1) } });
assert.equal(qhc.criteria.find(c => c.id === 'CV_DT:Quy mô đất').status, 'pass', '80.000 m2 ≥ 5 x 10.000');
assert.equal(qhc.criteria.find(c => c.id === 'CV_DT:Độ phủ đất ở').status, 'pass');
assert.ok(qhc.criteria.every(c => !c.id.startsWith('CV_DV')));

const parking = evaluateStep(CHECK_STEPS[5], { kind: 'QHPK', lots: [], people: 10000, covers: { BDX_DV: cover(0, 0) } });
assert.equal(parking.criteria.find(c => c.id === 'BDX_DV:Quy mô đất').status, 'fail');

assert.deepEqual(stepCoverRows(CHECK_STEPS[0], 'QHPK', 10000).map(d => d.key), ['3-MN', '4-TH', '5-THCS']);
assert.deepEqual(stepCoverRows(CHECK_STEPS[0], 'QHPK', 30000).map(d => d.key), ['3-MN', '4-TH', '5-THCS', 'THPT']);
assert.deepEqual(stepCoverRows(CHECK_STEPS[4], 'QHC', 0).map(d => d.key), ['CV_DT']);
assert.deepEqual(stepCoverRows(CHECK_STEPS[3], 'QHPK', 0).map(d => d.key), ['TM_DV']);
assert.equal(stepCoverRows(CHECK_STEPS[6], 'QHPK', 0).length, 0);

assert.equal(checkStepOfRow('YT_DV', 'QHPK').id, 'y-te');
assert.equal(checkStepOfRow('YT_DV', 'QHC'), null);
assert.equal(checkStepOfRow('BDX_DT', 'QHC').id, 'bai-do-xe');

assert.equal(worstState(['pass', 'na']), 'na', 'thiếu dữ liệu không tính là Đạt');
assert.equal(worstState(['pass', 'warn', 'na']), 'warn');
assert.equal(worstState(['pass', 'fail', 'warn']), 'fail');
assert.equal(worstState(['pass', 'pass']), 'pass');

assert.equal(planLotsOf([{ phase: 'HT' }, { phase: 'QH' }]).length, 1);
assert.equal(planLotsOf([{ phase: 'HT' }]).length, 1);

const none = summarizeChecks({});
assert.equal(none.pending, 6);
assert.equal(none.frame, 8);
const some = summarizeChecks({ 'giao-duc': edu, 'y-te': health, 'van-hoa': { state: 'pass' } });
assert.equal(some.fail, 1);
assert.equal(some.warn, 1);
assert.equal(some.pass, 1);
assert.equal(some.pending, 3);

console.log('project-checklist: ok');
