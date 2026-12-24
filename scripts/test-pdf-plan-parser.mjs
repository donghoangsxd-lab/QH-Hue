// Pure-Node: trích xuất metadata PDF quy hoạch + khớp mờ đồ án + trần dung lượng Tích hợp dữ liệu.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const parser = require('../services/pdfPlanParser.js');
const rules = require('../services/contributionRules.js');

const MB = 1024 * 1024;

// --- 1) QĐ phê duyệt QHPK đầy đủ ---
const approveText = `
ỦY BAN NHÂN DÂN TỈNH THỪA THIÊN HUẾ
Số: 497/QĐ-UBND
Huế, ngày 15 tháng 3 năm 2023
QUYẾT ĐỊNH
Về việc phê duyệt quy hoạch phân khu Khu B – Đô thị mới An Văn Dương
Điều 1. Phê duyệt quy hoạch phân khu với quy mô diện tích 125,50 ha, quy mô dân số 12.500 người.
`;
const approve = parser.parsePlanPdfMeta({
  text: approveText,
  fileName: 'QD-497-QHPK-Khu-B.pdf'
});
assert.equal(approve.docKind, 'decision');
assert.equal(approve.isLocalAdjustment, false);
assert.equal(approve.isScanPdf, false);
assert.equal(approve.decisionNo, '497/QĐ-UBND');
assert.equal(approve.decisionDate, '15/03/2023');
assert.match(approve.approvingAgency, /UBND tỉnh|Thừa Thiên/i);
assert.ok(approve.areaHa > 120 && approve.areaHa < 130, String(approve.areaHa));
assert.match(approve.areaText, /125/);
assert.equal(approve.population, 12500);
assert.match(approve.populationText, /12\.?500|12500/);
assert.equal(approve.planLevel, 'QHPK');

// --- 2) QĐ điều chỉnh cục bộ ---
const dccbText = `
ỦY BAN NHÂN DÂN THÀNH PHỐ HUẾ
Số: 1288/QĐ-UBND
Huế, ngày 5 tháng 3 năm 2024
QUYẾT ĐỊNH
Về việc phê duyệt điều chỉnh cục bộ quy hoạch phân khu phường An Cựu
`;
const dccb = parser.parsePlanPdfMeta({ text: dccbText, fileName: 'QĐ-1288.pdf' });
assert.equal(dccb.isLocalAdjustment, true);
assert.equal(dccb.docKind, 'decision');
assert.equal(parser.docKindLabel(dccb.docKind, true), 'QĐ Điều chỉnh cục bộ');

const dccbFile = parser.parsePlanPdfMeta({
  text: '',
  fileName: '(2024) QĐ.1288 - ĐCCB QHPK An Cuu.pdf'
});
assert.equal(dccbFile.isScanPdf, true);
assert.equal(dccbFile.isLocalAdjustment, true);
assert.equal(dccbFile.decisionNo, '1288/QĐ-UBND');

// --- 3) Tên file scan thực tế ---
const scan = parser.parsePlanPdfMeta({
  text: '   ',
  fileName: '(2023) QĐ.497 - Điều chỉnh QHPK Khu B - An Vân Dương.pdf'
});
assert.equal(scan.isScanPdf, true);
assert.equal(scan.decisionNo, '497/QĐ-UBND');
assert.equal(scan.decisionDate, '2023');
assert.equal(scan.isLocalAdjustment, false, '«Điều chỉnh QHPK» không phải ĐCCB nếu thiếu «cục bộ»');
assert.match(scan.scanNote, /scan/i);
assert.match(scan.suggestedTitle, /An Vân Dương|Khu B/i);

// --- 4) So khớp mờ top 1 ---
const catalog = [
  {
    tenQH: 'QHPK Khu A – ĐTM An Văn Dương',
    tenTomTat: 'QHPK Khu A',
    quyetDinh: '100/QĐ-UBND',
    wards: ['Phường An Đông'],
    level: 'QHPK',
    slug: 'qhpk-khu-a'
  },
  {
    tenQH: 'QHPK Khu B – Đô thị mới An Văn Dương',
    tenTomTat: 'QHPK Khu B An Văn Dương',
    quyetDinh: '497/QĐ-UBND',
    wards: ['Phường An Đông', 'Phường Thuận An'],
    level: 'QHPK',
    slug: 'qhpk-khu-b'
  },
  {
    tenQH: 'QHCT khu dân cư Phong Hiền',
    tenTomTat: 'QHCT Phong Hiền',
    quyetDinh: '50/QĐ-UBND',
    wards: ['Xã Phong Hiền'],
    level: 'QHCT',
    slug: 'qhct-phong-hien'
  }
];
const top = parser.matchProjects(approve, catalog, 3);
assert.ok(top.length >= 1);
assert.equal(top[0].tenQH, 'QHPK Khu B – Đô thị mới An Văn Dương');
assert.ok(top[0].confidence >= top[1]?.confidence || top.length === 1);

// --- 5) Trần dung lượng Tích hợp dữ liệu: QĐ 2 MB, Thuyết minh 10 MB ---
assert.equal(rules.PDF_DECISION_MAX_BYTES, 2 * MB);
assert.equal(rules.PDF_EXPLANATION_MAX_BYTES, 10 * MB);
assert.equal(rules.pdfMaxBytesForDocKind('decision'), 2 * MB);
assert.equal(rules.pdfMaxBytesForDocKind('explanation'), 10 * MB);
assert.equal(rules.pdfMaxBytesForDocKind('regulation'), null);

assert.match(
  rules.pdfDocKindSizeError(2 * MB + 1, 'decision', 'qd.pdf'),
  /quyết định.*2 MB/i
);
assert.equal(rules.pdfDocKindSizeError(2 * MB, 'decision', 'qd.pdf'), '');
assert.match(
  rules.pdfDocKindSizeError(10 * MB + 1, 'explanation', 'tm.pdf'),
  /thuyết minh.*10 MB/i
);
assert.equal(rules.pdfDocKindSizeError(10 * MB, 'explanation', 'tm.pdf'), '');

assert.throws(
  () => rules.validateContributionInput({
    axis: 'B',
    title: 'QHPK mẫu',
    senderUnit: 'UBND',
    docKind: 'decision',
    files: [{ name: 'qd.pdf', size: 2 * MB + 1 }]
  }),
  /quyết định.*2 MB/i
);
assert.doesNotThrow(() => rules.validateContributionInput({
  axis: 'B',
  title: 'QHPK mẫu',
  senderUnit: 'UBND',
  docKind: 'decision',
  files: [{ name: 'qd.pdf', size: 2 * MB }]
}));
assert.throws(
  () => rules.validateContributionInput({
    axis: 'B',
    title: 'Thuyết minh mẫu',
    senderUnit: 'UBND',
    docKind: 'explanation',
    files: [{ name: 'tm.pdf', size: 10 * MB + 1 }]
  }),
  /thuyết minh.*10 MB/i
);
assert.doesNotThrow(() => rules.validateContributionInput({
  axis: 'B',
  title: 'Thuyết minh mẫu',
  senderUnit: 'UBND',
  docKind: 'explanation',
  files: [{ name: 'tm.pdf', size: 9 * MB }]
}));

// Trần chung 20 MB vẫn áp cho loại khác
assert.throws(
  () => rules.validateContributionInput({
    axis: 'B',
    title: 'Khác',
    senderUnit: 'UBND',
    docKind: 'other',
    files: [{ name: 'x.pdf', size: rules.MAX_FILE_BYTES + 1 }]
  }),
  /vượt/
);

assert.equal(parser.docKindToAttachRole('decision'), 'phe-duyet');
assert.equal(parser.docKindToAttachRole('regulation'), 'quy-dinh');
assert.equal(parser.docKindToAttachRole('explanation'), 'thuyet-minh');

console.log('test-pdf-plan-parser: OK');
