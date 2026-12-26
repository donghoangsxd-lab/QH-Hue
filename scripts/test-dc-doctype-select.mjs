// Pure-Node: docKind parser → giá trị <select id="dcDocKind"> (Loại hồ sơ) trong Tích hợp dữ liệu.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const parser = require('../services/pdfPlanParser.js');

const root = path.dirname(fileURLToPath(import.meta.url));
const dcSrc = fs.readFileSync(path.join(root, '../public/js/dataContribute.js'), 'utf8');

// Khớp DOC_KIND_OPTS trong dataContribute.js
const SELECT_OPTS = [
  { id: 'decision', label: 'Quyết định' },
  { id: 'regulation', label: 'Quy định quản lý' },
  { id: 'explanation', label: 'Thuyết minh' },
  { id: 'drawing', label: 'Bản vẽ' },
  { id: 'other', label: 'Khác' }
];

function selectLabelFor(docKind) {
  const hit = SELECT_OPTS.find((o) => o.id === docKind);
  assert.ok(hit, `docKind «${docKind}» không có trong Loại hồ sơ`);
  return hit.label;
}

assert.match(dcSrc, /id: 'decision', label: 'Quyết định'/);
assert.match(dcSrc, /id: 'regulation', label: 'Quy định quản lý'/);
assert.match(dcSrc, /id: 'explanation', label: 'Thuyết minh'/);
assert.match(dcSrc, /m\.docKind === o\.id \? ' selected'/);
assert.match(dcSrc, /kindSel\.value = extractUi\.meta\.docKind/);
assert.match(dcSrc, /AbortController/);
assert.match(dcSrc, /SUBMIT_TIMEOUT_MS\s*=\s*45000/);
assert.match(dcSrc, /id="dcProgress" hidden/);
assert.match(dcSrc, /id="dcSendMsg" hidden/);
assert.match(dcSrc, /Nhập tên dữ liệu và đơn vị gửi/);
const dcCss = fs.readFileSync(path.join(root, '../public/css/style.css'), 'utf8');
assert.match(dcCss, /\.dc-progress\[hidden\][\s\S]{0,80}display:\s*none\s*!important/);
assert.match(dcCss, /\.dc-send-msg\[hidden\]/);

const nl = '\n';

// QĐ phê duyệt QH — thân văn bản nhắc «Quy định quản lý» (Điều 2 ban hành kèm theo)
const qd1846 = parser.parsePlanPdfMeta({
  text: [
    'ỦY BAN NHÂN DÂN THÀNH PHỐ HUẾ',
    'Số: 1846/QĐ-UBND',
    'Huế, ngày 20 tháng 8 năm 2024',
    'QUYẾT ĐỊNH',
    'Về việc phê duyệt quy hoạch phân khu TT phía Đông',
    'Điều 1. Phê duyệt quy hoạch phân khu.',
    'Điều 2. Ban hành kèm theo Quyết định này Quy định quản lý theo đồ án quy hoạch phân khu.'
  ].join(nl),
  fileName: '1846-QD-UBND-QHPK-TT-phia-Dong.pdf'
});
assert.equal(qd1846.docKind, 'decision');
assert.equal(qd1846.isLocalAdjustment, false);
assert.equal(selectLabelFor(qd1846.docKind), 'Quyết định');
assert.equal(parser.docKindLabel(qd1846.docKind, false), 'QĐ Phê duyệt QH');

// ĐCCB
const dccb = parser.parsePlanPdfMeta({
  text: [
    'ỦY BAN NHÂN DÂN THÀNH PHỐ HUẾ',
    'Số: 1288/QĐ-UBND',
    'QUYẾT ĐỊNH',
    'Về việc phê duyệt điều chỉnh cục bộ quy hoạch phân khu phường An Cựu'
  ].join(nl),
  fileName: 'QD-1288-DCCB.pdf'
});
assert.equal(dccb.docKind, 'decision');
assert.equal(dccb.isLocalAdjustment, true);
assert.equal(selectLabelFor(dccb.docKind), 'Quyết định');
assert.equal(parser.docKindLabel(dccb.docKind, true), 'QĐ Điều chỉnh cục bộ');

// Quy định quản lý thuần
const qdql = parser.parsePlanPdfMeta({
  text: [
    'ỦY BAN NHÂN DÂN THÀNH PHỐ HUẾ',
    'QUY ĐỊNH QUẢN LÝ',
    'Theo đồ án quy hoạch phân khu TT phía Đông'
  ].join(nl),
  fileName: 'QDQL-TT-phia-Dong.pdf'
});
assert.equal(qdql.docKind, 'regulation');
assert.equal(selectLabelFor(qdql.docKind), 'Quy định quản lý');
assert.equal(parser.docKindLabel(qdql.docKind, false), 'Quy định quản lý');

// Quy định quản lý ban hành bằng quyết định — kể cả PDF.js tách «Quy đị nh»
const qd498 = parser.parsePlanPdfMeta({
  text: [
    'ỦY BAN NHÂN DÂN TỈNH THỪA THIÊN HUẾ',
    'Số: 498/QĐ-UBND',
    'Huế, ngày 09 tháng 3 năm 2023',
    'QUYẾT ĐỊNH',
    'Về việc ban hành Quy đị nh quản lý xây dựng theo đồ án',
    'Điều chỉnh quy hoạch phân khu Khu B - Đô thị mới An Vân Dương',
    'ỦY BAN NHÂN DÂN TỈNH',
    'Căn cứ Luật Quy hoạch đô thị ngày 17 tháng 6 năm 2009;'
  ].join(nl),
  fileName: '498_QD-UBND_2023_nen_v2.pdf'
});
assert.equal(qd498.docKind, 'regulation');
assert.equal(qd498.decisionNo, '498/QĐ-UBND');
assert.equal(selectLabelFor(qd498.docKind), 'Quy định quản lý');
assert.equal(parser.docKindLabel(qd498.docKind, false), 'Quy định quản lý');
assert.equal(parser.docKindToAttachRole(qd498.docKind), 'quy-dinh');

// Quy định quản lý dạng thuyết minh đính kèm
const qlTm = parser.parsePlanPdfMeta({
  text: [
    'THUYẾT MINH ĐÍNH KÈM',
    'QUY ĐỊNH QUẢN LÝ',
    'Theo đồ án quy hoạch phân khu Khu B – Đô thị mới An Vân Dương'
  ].join(nl),
  fileName: 'TM-QDQL-Khu-B.pdf'
});
assert.equal(qlTm.docKind, 'regulation');
assert.equal(selectLabelFor(qlTm.docKind), 'Quy định quản lý');

// Thuyết minh (đủ chữ để không bị coi scan; + tên file TM-)
const tm = parser.parsePlanPdfMeta({
  text: [
    'THÀNH PHỐ HUẾ',
    'THUYẾT MINH TỔNG HỢP ĐỒ ÁN QUY HOẠCH PHÂN KHU',
    'TT phía Đông thành phố Huế — nội dung thuyết minh quy hoạch'
  ].join(nl),
  fileName: 'TM-QHPK-TT-phia-Dong.pdf'
});
assert.equal(tm.docKind, 'explanation');
assert.equal(selectLabelFor(tm.docKind), 'Thuyết minh');
assert.equal(parser.docKindLabel(tm.docKind, false), 'Thuyết minh');

const tmFile = parser.parsePlanPdfMeta({
  text: '',
  fileName: 'TM-QHPK-TT-phia-Dong.pdf'
});
assert.equal(tmFile.docKind, 'explanation');

console.log('test-dc-doctype-select: OK');
