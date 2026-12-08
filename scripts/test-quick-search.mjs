import assert from 'node:assert/strict';
import fs from 'node:fs';
import { buildQuickIndex, searchQuick, foldText } from '../public/js/quickSearchCore.js';

assert.equal(foldText('Phường Hóa Châu'), 'phuong hoa chau');

const wards = ['Phường Hóa Châu', 'Xã Quảng Vinh', 'Phường Thuận Hóa'];
const schemes = JSON.parse(fs.readFileSync(new URL('../public/data/chuyen-nganh/schemes.json', import.meta.url), 'utf8'));
const soTay = JSON.parse(fs.readFileSync(new URL('../public/data/qh-so-tay.json', import.meta.url), 'utf8'));
const schemeRows = Array.isArray(schemes) ? schemes : schemes.schemes || [];
const soTayRows = Array.isArray(soTay) ? soTay : soTay.items || [];
const index = buildQuickIndex({
  wards,
  schemes: schemeRows,
  soTay: soTayRows
});
assert.ok(index.length > 50);
// Index gọn hơn khi bỏ sổ tay trùng mapid/schemeKeys và dòng hết hiệu lực.
assert.ok(index.length < 600, `index ${index.length} vẫn quá dài (kỳ vọng ~566)`);

const one = searchQuick(index, 'hoa chau', { limit: 12 });
assert.ok(one.length >= 1);
assert.ok(one.some((r) => /hoa chau/i.test(foldText(r.label))));

const many = searchQuick(index, 'quy hoach', { limit: 12 });
assert.ok(many.length >= 2);

const empty = searchQuick(index, 'zzzz-not-found-xyz', { limit: 12 });
assert.equal(empty.length, 0);

// Kinh Thành: scheme mapid 22898 còn; PX.B.010 (trùng mapid) và PX.A.001 (hết HL) ẩn.
// PX.C.023 khác mapid nên vẫn được giữ (không gộp theo tên mờ).
const kinh = searchQuick(index, 'Kinh Thành', { limit: 20 });
assert.ok(kinh.length >= 1, 'Kinh Thành phải có kết quả');
assert.ok(
  kinh.some((r) => String(r.id || '').startsWith('scheme:') && String(r.ma) === '22898'),
  'phải còn dòng schemes «QHPK Kinh thành Huế» (mapid 22898)'
);
assert.ok(!kinh.some((r) => r.id === 'sotay:PX.B.010'), 'PX.B.010 trùng mapid 22898 bị drop');
assert.ok(!kinh.some((r) => r.id === 'sotay:PX.A.001'), 'PX.A.001 hết hiệu lực bị ẩn');
assert.ok(
  !index.some((r) => r.id === 'sotay:PX.A.001' || r.id === 'sotay:PX.B.010'),
  'hai dòng sổ tay Kinh Thành trùng/hết HL không vào index'
);
assert.ok(
  index.some((r) => r.id === 'sotay:PX.C.023'),
  'PX.C.023 khác mapid vẫn trong index (không fuzzy-merge)'
);

// Fixture cục bộ: hết hiệu lực ẩn; trùng mapid scheme bị drop; mapid lạ vẫn giữ.
const fixtureIndex = buildQuickIndex({
  wards: [],
  schemes: [
    { name: 'QHPK Kinh thành Huế', slug: 'qhpk-kinh-thanh-hue', level: 'QHPK', scale: 2000, mapid: 22898 }
  ],
  soTay: [
    {
      ma: 'PX.B.010',
      ten: 'QHPK Khu vực Kinh Thành Huế',
      cap: 'QHPK',
      linkGis: 'https://example/?mapid=22898',
      dienTichText: '120 ha'
    },
    {
      ma: 'PX.A.001',
      ten: 'QHCTXD (tỷ lệ 1/2000) khu vực Kinh thành Huế',
      cap: 'QHCT',
      dienTichText: 'Hết hiệu lực theo QHPK Kinh thành',
      linkGis: ''
    },
    {
      ma: 'PX.Z.999',
      ten: 'QHPK khu vực Kinh thành phụ',
      cap: 'QHPK',
      linkGis: 'https://example/?mapid=999001',
      dienTichText: '10 ha'
    }
  ]
});
const fixtureHits = searchQuick(fixtureIndex, 'Kinh Thành', { limit: 20 });
assert.equal(fixtureHits.length, 2, `fixture Kinh Thành kỳ vọng 2 dòng, nhận ${fixtureHits.length}`);
assert.ok(fixtureHits.some((r) => r.id.startsWith('scheme:') && r.ma === '22898'));
assert.ok(fixtureHits.some((r) => r.id === 'sotay:PX.Z.999'), 'sổ tay mapid không trùng scheme vẫn giữ');
assert.ok(!fixtureHits.some((r) => r.id === 'sotay:PX.B.010'), 'sổ tay trùng mapid 22898 bị drop');
assert.ok(!fixtureHits.some((r) => r.id === 'sotay:PX.A.001'), 'sổ tay hết hiệu lực bị ẩn');

console.log('test-quick-search: ok', {
  index: index.length,
  one: one.length,
  many: many.length,
  kinh: kinh.length,
  fixture: fixtureHits.length
});
