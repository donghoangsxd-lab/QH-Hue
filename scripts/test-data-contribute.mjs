// Pure-Node: phân loại đuôi, validate form/kích thước/path traversal, mã DG-...
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const rules = require('../services/contributionRules.js');

assert.equal(rules.fileCategory('ban-do.geojson'), 'gis_vector');
assert.equal(rules.fileCategory('ho-so.PDF'), 'pdf_doc');
assert.equal(rules.fileCategory('mat-bang.dxf'), 'cad_dxf');
assert.equal(rules.fileCategory('ds.csv'), 'table_data');
assert.equal(rules.fileCategory('anh.JPEG'), 'image');
assert.equal(rules.fileCategory('x.exe'), null);
assert.equal(rules.categoryLabel('pdf_doc'), 'Hồ sơ PDF');

assert.equal(rules.safeFileName('QHPK-Hue.pdf'), 'QHPK-Hue.pdf');
assert.throws(() => rules.safeFileName('../secret.pdf'), /đường dẫn|không hợp lệ/i);
assert.throws(() => rules.safeFileName('a/b/c.pdf'), /đường dẫn|không hợp lệ/i);
assert.throws(() => rules.safeFileName('evil\\..\\x.pdf'), /đường dẫn|không hợp lệ/i);
assert.throws(() => rules.safeFileName('malware.exe'), /không được nhận/i);

const ok = rules.validateContributionInput({
  axis: 'b',
  title: 'QHPK mẫu',
  senderUnit: 'UBND phường An Cựu',
  files: [{ name: 'ranh.geojson', size: 1200 }]
});
assert.equal(ok.axis, 'B');
assert.equal(ok.files[0].fileCategory, 'gis_vector');

assert.throws(
  () => rules.validateContributionInput({ axis: 'Z', title: 'x', senderUnit: 'y', files: [{ name: 'a.pdf', size: 10 }] }),
  /Trục/
);
assert.throws(
  () => rules.validateContributionInput({ axis: 'A', title: '', senderUnit: 'y', files: [{ name: 'a.pdf', size: 10 }] }),
  /Thiếu tên/
);
assert.throws(
  () => rules.validateContributionInput({ axis: 'A', title: 'x', senderUnit: '', note: 'chỉ ghi chú' }),
  /Thiếu đơn vị/
);
assert.throws(
  () => rules.validateContributionInput({ axis: 'A', title: 'x', senderUnit: 'y' }),
  /ít nhất một file/
);
assert.doesNotThrow(() => rules.validateContributionInput({
  axis: 'D', title: 'Ghi chú', senderUnit: 'Phòng QH', note: 'Chỉ mô tả, chưa có file'
}));

assert.throws(
  () => rules.validateContributionInput({
    axis: 'A', title: 'x', senderUnit: 'y',
    files: [{ name: 'big.pdf', size: rules.MAX_FILE_BYTES + 1 }]
  }),
  /vượt/
);
assert.throws(
  () => rules.validateContributionInput({
    axis: 'A', title: 'x', senderUnit: 'y',
    files: [
      { name: 'a.pdf', size: Math.floor(rules.MAX_TOTAL_BYTES / 2) + 1 },
      { name: 'b.pdf', size: Math.floor(rules.MAX_TOTAL_BYTES / 2) + 1 }
    ]
  }),
  /Tổng dung lượng/
);

const code = rules.formatReceiptCode(new Date('2026-12-24T10:00:00+07:00'), 42);
assert.equal(code, 'DG-20261224-0042');
assert.deepEqual(rules.parseReceiptCode(code), { ymd: '20261224', seq: 42 });
assert.equal(rules.parseReceiptCode('bad'), null);

const buf = rules.decodeBase64File(Buffer.from('hello').toString('base64'), 'a.pdf');
assert.equal(buf.toString(), 'hello');

const MB = 1024 * 1024;
assert.equal(rules.PDF_DECISION_MAX_BYTES, 2 * MB);
assert.equal(rules.PDF_EXPLANATION_MAX_BYTES, 10 * MB);
assert.throws(
  () => rules.validateContributionInput({
    axis: 'B', title: 'QĐ', senderUnit: 'UBND', docKind: 'decision',
    files: [{ name: 'qd.pdf', size: 2 * MB + 1 }]
  }),
  /quyết định.*2 MB/i
);
assert.throws(
  () => rules.validateContributionInput({
    axis: 'B', title: 'TM', senderUnit: 'UBND', docKind: 'explanation',
    files: [{ name: 'tm.pdf', size: 10 * MB + 1 }]
  }),
  /thuyết minh.*10 MB/i
);

console.log('test-data-contribute: OK');
