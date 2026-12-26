// Pure-Node: trích xuất metadata PDF quy hoạch + khớp mờ đồ án + trần dung lượng Tích hợp dữ liệu.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const parser = require('../services/pdfPlanParser.js');
const rules = require('../services/contributionRules.js');

const MB = 1024 * 1024;
const nl = '\n';

// --- 0) Chuẩn hóa khoảng trắng PDF.js ---
assert.equal(
  parser.normalizePdfTextSpacing('S ố : 2882 /Q Đ -UBND'),
  'Số: 2882/QĐ-UBND'
);
assert.match(
  parser.normalizePdfTextSpacing('Q u y ế t đ ị n h'),
  /Quyết định/i
);
assert.match(
  parser.normalizePdfTextSpacing('Dân s ố h i ệ n t r ạ n g: khoảng 33.300 người'),
  /Dân số hiện trạng/i
);
assert.match(
  parser.normalizePdfTextSpacing('Dân s ố q u y h o ạ c h đến năm 2045: khoảng 37.000 người'),
  /Dân số quy hoạch/i
);

const spacedMeta = parser.parsePlanPdfMeta({
  text: [
    'ỦY BAN NHÂN DÂN THÀNH PHỐ HUẾ',
    'S ố : 2882 /Q Đ -UBND',
    'Thừa Thiên Huế, ngày 08 tháng 11 n ă m 2024',
    'QUYẾT ĐỊNH:',
    'Dân s ố h i ệ n t r ạ n g: khoảng 33.300 người.',
    'Dân s ố q u y h o ạ c h đến năm 2045: khoảng 37.000 người.'
  ].join(nl),
  fileName: 'QD-2882.pdf'
});
assert.equal(spacedMeta.decisionNo, '2882/QĐ-UBND');
assert.equal(spacedMeta.decisionDate, '08/11/2024');
assert.equal(spacedMeta.populationCurrent, 33300);
assert.equal(spacedMeta.populationPlanned, 37000);
assert.equal(spacedMeta.population, 37000);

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

// --- 2b) ĐCCB 4904 cắt cụt đuôi QĐ- xuống dòng ---
const dccb4904 = parser.parsePlanPdfMeta({
  text: [
    'ỦY BAN NHÂN DÂN THÀNH PHỐ HUẾ',
    'Số: 4904/QĐ-',
    'UBND',
    'Huế, ngày 12 tháng 6 năm 2024',
    'QUYẾT ĐỊNH',
    'Về việc phê duyệt điều chỉnh cục bộ quy hoạch phân khu phía Nam',
    'Điều 1. Phê duyệt ĐCCB phía Nam.'
  ].join(nl),
  fileName: 'QD-4904.pdf'
});
assert.equal(dccb4904.decisionNo, '4904/QĐ-UBND');
assert.equal(dccb4904.isLocalAdjustment, true);

// --- 2c) QĐ 108/QĐ-TTg không phải ĐCCB dù Căn cứ nhắc ĐCCB cũ ---
const qd108 = parser.parsePlanPdfMeta({
  text: [
    'THỦ TƯỚNG CHÍNH PHỦ',
    'Số: 108/QĐ-TTg',
    'Hà Nội, ngày 10 tháng 01 năm 2024',
    'QUYẾT ĐỊNH',
    'Về việc phê duyệt Quy hoạch chung thành phố Huế',
    'Căn cứ Quyết định điều chỉnh cục bộ số 99/QĐ-TTg;',
    'Căn cứ Luật Xây dựng số 50/2014/QH13 ngày 19/06/2015;'
  ].join(nl),
  fileName: '108-QD-TTg.pdf'
});
assert.equal(qd108.decisionNo, '108/QĐ-TTg');
assert.equal(qd108.isLocalAdjustment, false);
assert.equal(qd108.decisionDate, '10/01/2024');
assert.match(qd108.approvingAgency, /Thủ tướng/i);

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

// Fallback ngày từ tên file dạng 06.7.2024
const scanDate = parser.parsePlanPdfMeta({
  text: '',
  fileName: 'QD-756 06.7.2024 phe duyet.pdf'
});
assert.equal(scanDate.decisionDate, '06/07/2024');
assert.equal(scanDate.decisionNo, '756/QĐ-UBND');

// --- 3b) Hương Toàn: không bắt Tờ trình 4852/TTr-SXD; ngày không lấy Luật ---
const huongToan = parser.parsePlanPdfMeta({
  text: [
    'ỦY BAN NHÂN DÂN THÀNH PHỐ HUẾ',
    'Số: 3419/QĐ-UBND',
    'Huế, ngày 21 tháng 01 năm 2026',
    'QUYẾT ĐỊNH:',
    'Về việc phê duyệt quy hoạch phân khu Hương Toàn',
    'Căn cứ Tờ trình số 4852/TTr-SXD ngày 15/01/2026 của Sở Xây dựng;',
    'Căn cứ Luật Xây dựng ngày 19/06/2015;',
    'Căn cứ Thông tư ngày 29/12/2023;'
  ].join(nl),
  fileName: 'QD-3419-Huong-Toan.pdf'
});
assert.equal(huongToan.decisionNo, '3419/QĐ-UBND');
assert.notEqual(huongToan.decisionNo, '4852/TTr-SXD');
assert.equal(huongToan.decisionDate, '21/01/2026');
assert.notEqual(huongToan.decisionDate, '19/06/2015');
assert.notEqual(huongToan.decisionDate, '29/12/2023');

// Thuận An: tờ trình TĐ-SXD
const thuanAn = parser.parsePlanPdfMeta({
  text: [
    'ỦY BAN NHÂN DÂN THÀNH PHỐ HUẾ',
    'Số: 2428/QĐ-UBND',
    'Huế, ngày 02 tháng 02 năm 2025',
    'QUYẾT ĐỊNH:',
    'Căn cứ Văn bản thẩm định 900/TĐ-SXD;'
  ].join(nl),
  fileName: 'QD-2428.pdf'
});
assert.equal(thuanAn.decisionNo, '2428/QĐ-UBND');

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
  },
  {
    tenQH: 'Điều chỉnh QHPK Cảng Chân Mây',
    tenTomTat: 'QHPK Cảng Chân Mây',
    quyetDinh: '308/QĐ-UBND',
    wards: ['Thị trấn Chân Mây'],
    level: 'QHPK',
    slug: 'qhpk-chan-may'
  },
  {
    tenQH: 'ĐCCB phía Nam',
    tenTomTat: 'ĐCCB phía Nam',
    quyetDinh: '4904/QĐ-UBND',
    wards: ['Phường An Đông'],
    level: 'QHPK',
    slug: 'dccb-phia-nam'
  },
  {
    tenQH: 'QHPK Hương Vân',
    tenTomTat: 'Hương Vân',
    quyetDinh: '2001/QĐ-UBND',
    wards: ['Xã Hương Vân'],
    level: 'QHPK',
    slug: 'qhpk-huong-van'
  },
  {
    tenQH: 'QHPK Hương Văn',
    tenTomTat: 'Hương Văn',
    quyetDinh: '2002/QĐ-UBND',
    wards: ['Xã Hương Văn'],
    level: 'QHPK',
    slug: 'qhpk-huong-van-sac'
  },
  {
    tenQH: 'QHPK khu vực Thủy Thanh',
    tenTomTat: 'Thủy Thanh',
    quyetDinh: '999/QĐ-UBND',
    wards: ['Phường Thủy Thanh'],
    level: 'QHPK',
    slug: 'qhpk-thuy-thanh'
  }
];
const top = parser.matchProjects(approve, catalog, 3);
assert.ok(top.length >= 1);
assert.equal(top[0].tenQH, 'QHPK Khu B – Đô thị mới An Văn Dương');
assert.ok(top[0].confidence >= top[1]?.confidence || top.length === 1);

// Chữ cái đơn Khu A/B không bị lọc: QĐ 498 không trùng số 497 vẫn chọn Khu B, không nhảy sang Khu A.
const khuLetter = parser.parsePlanPdfMeta({
  text: [
    'ỦY BAN NHÂN DÂN TỈNH THỪA THIÊN HUẾ',
    'Số: 498/QĐ-UBND',
    'QUYẾT ĐỊNH',
    'Về việc ban hành Quy định quản lý xây dựng theo đồ án quy hoạch phân khu Khu B – Đô thị mới An Văn Dương'
  ].join(nl),
  fileName: '498_QD-UBND_2023.pdf'
});
assert.ok(parser.tokensOf('Khu B').includes('b'));
assert.ok(parser.tokensOf('QHPK Khu A').includes('a'));
assert.ok(parser.tokensOf('QHPK Khu E').includes('e'));
assert.ok(!parser.tokensOf('Điề u chỉnh').includes('u'));
assert.ok(!parser.tokensOf('An Vân Dƣơng').includes('d'));
const topLetter = parser.matchProjects(khuLetter, catalog, 3);
assert.equal(topLetter[0].key, 'qhpk-khu-b');
assert.notEqual(topLetter[0].key, 'qhpk-khu-a');

// Chân Mây QĐ 308
const chanMay = parser.parsePlanPdfMeta({
  text: [
    'ỦY BAN NHÂN DÂN THÀNH PHỐ HUẾ',
    'Số: 308/QĐ-UBND',
    'QUYẾT ĐỊNH',
    'Về việc phê duyệt Điều chỉnh QHPK Cảng Chân Mây'
  ].join(nl),
  fileName: 'QD-308-Chan-May.pdf'
});
const topChan = parser.matchProjects(chanMay, catalog, 3);
assert.equal(topChan[0].slug || topChan[0].key, 'qhpk-chan-may');

// ĐCCB 4904 phía Nam
const top4904 = parser.matchProjects(dccb4904, catalog, 3);
assert.equal(top4904[0].key, 'dccb-phia-nam');

// Hương Vân vs Hương Văn
const hv = parser.parsePlanPdfMeta({
  text: [
    'ỦY BAN NHÂN DÂN THÀNH PHỐ HUẾ',
    'Số: 2001/QĐ-UBND',
    'QUYẾT ĐỊNH',
    'Về việc phê duyệt quy hoạch phân khu Hương Vân'
  ].join(nl),
  fileName: 'QD-2001-Huong-Van.pdf'
});
const topHv = parser.matchProjects(hv, catalog, 3);
assert.equal(topHv[0].key, 'qhpk-huong-van');
assert.notEqual(topHv[0].key, 'qhpk-huong-van-sac');

// Không ưu tiên Thủy Thanh khi file không liên quan (chỉ từ chung QHPK/khu vực)
const unrelated = parser.parsePlanPdfMeta({
  text: [
    'ỦY BAN NHÂN DÂN THÀNH PHỐ HUẾ',
    'Số: 308/QĐ-UBND',
    'QUYẾT ĐỊNH',
    'Về việc phê duyệt Điều chỉnh QHPK Cảng Chân Mây thành phố Huế'
  ].join(nl),
  fileName: 'QD-308.pdf'
});
const topUn = parser.matchProjects(unrelated, catalog, 3);
assert.ok(!topUn.some((x) => x.key === 'qhpk-thuy-thanh' && x === topUn[0]));
assert.equal(topUn[0].key, 'qhpk-chan-may');

// --- 5) sanitize giữ populationCurrent / Planned ---
const san = parser.sanitizeExtractedMeta({
  docKind: 'decision',
  populationCurrent: 33300,
  populationPlanned: 37000,
  populationCurrentText: '33.300 người',
  populationPlannedText: '37.000 người'
});
assert.equal(san.populationCurrent, 33300);
assert.equal(san.populationPlanned, 37000);
assert.equal(san.population, 37000);

// --- 5b) Audit 16 PDF: số VN, ĐCCB ngoặc, diện tích/dân số ---
const haMixed = parser.parsePlanPdfMeta({
  text: [
    'ỦY BAN NHÂN DÂN THÀNH PHỐ HUẾ',
    'Số: 101/QĐ-UBND',
    'Huế, ngày 01 tháng 01 năm 2024',
    'QUYẾT ĐỊNH',
    'Về việc phê duyệt quy hoạch phân khu mẫu số hỗn hợp',
    'Điều 1. Phê duyệt với quy mô đất đai 1.223,59 ha.'
  ].join(nl),
  fileName: 'ha-mixed.pdf'
});
assert.equal(haMixed.areaHa, 1223.59);

const haThou = parser.parsePlanPdfMeta({
  text: [
    'ỦY BAN NHÂN DÂN THÀNH PHỐ HUẾ',
    'Số: 102/QĐ-UBND',
    'Huế, ngày 01 tháng 01 năm 2024',
    'QUYẾT ĐỊNH',
    'Về việc phê duyệt quy hoạch phân khu mẫu nghìn',
    'Điều 1. Diện tích khu vực lập quy hoạch 108.650 ha.'
  ].join(nl),
  fileName: 'ha-thou.pdf'
});
assert.equal(haThou.areaHa, 108650);

const dccbParen = parser.parsePlanPdfMeta({
  text: [
    'ỦY BAN NHÂN DÂN THÀNH PHỐ HUẾ',
    'Số: 4904/QĐ-UBND',
    'Huế, ngày 12 tháng 6 năm 2024',
    'QUYẾT ĐỊNH',
    'Về việc phê duyệt điều chỉnh (cục bộ) quy hoạch phân khu phía Nam',
    'Điều 1. Phê duyệt điều chỉnh (cục bộ) quy hoạch.'
  ].join(nl),
  fileName: 'QD-4904-paren.pdf'
});
assert.equal(dccbParen.isLocalAdjustment, true);
assert.equal(qd108.isLocalAdjustment, false, 'QĐ 108 vẫn không phải ĐCCB');

const chanMayArea = parser.parsePlanPdfMeta({
  text: [
    'ỦY BAN NHÂN DÂN THÀNH PHỐ HUẾ',
    'Số: 308/QĐ-UBND',
    'Huế, ngày 01 tháng 01 năm 2024',
    'QUYẾT ĐỊNH',
    'Về việc phê duyệt Điều chỉnh QHPK Cảng Chân Mây',
    'Điều 1. Quy mô lập điều chỉnh quy hoạch: Khoảng 1.160 ha.'
  ].join(nl),
  fileName: 'QD-308-area.pdf'
});
assert.equal(chanMayArea.areaHa, 1160);

assert.match(
  parser.normalizePdfTextSpacing('Khoả ng 967,91 ha và đ ai'),
  /Khoảng 967,91 ha.*đai/i
);
const anTayArea = parser.parsePlanPdfMeta({
  text: [
    'ỦY BAN NHÂN DÂN THÀNH PHỐ HUẾ',
    'Số: 100/QĐ-UBND',
    'Huế, ngày 01 tháng 01 năm 2024',
    'QUYẾT ĐỊNH',
    'Về việc phê duyệt quy hoạch phân khu An Tây',
    'Điều 1. Phê duyệt quy hoạch phân khu An Tây. Khoả ng 967,91 ha.'
  ].join(nl),
  fileName: 'QD-An-Tay.pdf'
});
assert.equal(anTayArea.areaHa, 967.91);

const huongVanPop = parser.parsePlanPdfMeta({
  text: [
    'ỦY BAN NHÂN DÂN THÀNH PHỐ HUẾ',
    'Số: 2002/QĐ-UBND',
    'Huế, ngày 01 tháng 01 năm 2024',
    'QUYẾT ĐỊNH',
    'Về việc phê duyệt quy hoạch phân khu Hương Văn',
    'Điều 1. Phê duyệt quy hoạch phân khu Hương Văn.',
    'Dự báo đến năm 2045 khoảng: 20.000 người.'
  ].join(nl),
  fileName: 'QD-Huong-Van-pop.pdf'
});
assert.equal(huongVanPop.populationPlanned, 20000);
assert.match(huongVanPop.populationPlannedText, /20\.?000/);

// --- 6) Trần dung lượng Tích hợp dữ liệu: QĐ 2 MB, Thuyết minh 10 MB ---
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
