import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  barePlace, placesOf, rowsForPlace, setChuyenTiepRows, setNhaORows, wardProgramHtml, wardNhaOHtml, statusLabel,
  scoreLotMatch, applyCtptnoEdits, ctptnoKey, lotCodesOf
} from '../public/js/chuongTrinhCore.js';

const raw = JSON.parse(fs.readFileSync(new URL('../public/data/chuong-trinh/qd1372-chuyen-tiep.json', import.meta.url), 'utf8'));
const rows = raw.rows;
assert.equal(rows.length, 32);
setChuyenTiepRows(rows);

const facet = fs.readFileSync(new URL('../public/js/facetStore.js', import.meta.url), 'utf8');
const block = facet.slice(facet.indexOf('export const WARD_NAMES'), facet.indexOf('];', facet.indexOf('export const WARD_NAMES')));
const wards = [...block.matchAll(/'([^']+)'/g)].map(hit => hit[1]);
const known = new Set(wards.map(barePlace));

const vinhTu = rows.find(row => row.do_thi_cu.startsWith('Đô thị Vĩnh Tu'));
assert.equal(vinhTu.xa_phuong_moi, '(không xác định)');
assert.equal(vinhTu.trang_thai, 'không rõ');
assert.equal(vinhTu.trang, 'tr.10');

for (const row of rows) {
  assert.ok(['a', 'b', 'c', 'không rõ'].includes(row.trang_thai), row.do_thi_cu);
  assert.equal(typeof row.trang, 'string');
  if (row === vinhTu) continue;
  for (const place of placesOf(row.xa_phuong_moi)) {
    assert.ok(known.has(barePlace(place)), `xã/phường lạ: ${place}`);
  }
}

assert.equal(placesOf('Phú Xuân; Thuận Hóa; Kim Long').length, 3);
assert.equal(placesOf('(không xác định)').length, 0);
const thuy = rowsForPlace('Phường Hương Thủy');
assert.equal(thuy.length, 1);
assert.equal(thuy[0].trang_thai, 'c');
assert.match(thuy[0].muc_tieu, /Tân Lương/);
assert.equal(rowsForPlace('Hương Thủy').length, thuy.length);
const vy = rowsForPlace('Phường Vỹ Dạ');
assert.equal(vy.length, 1);
assert.equal(vy[0].trang_thai, 'a');
assert.match(vy[0].do_thi_cu, /trung tâm/);
const xuan = rowsForPlace('Phú Xuân');
assert.ok(xuan.some(row => row.trang_thai === 'a'));
assert.ok(xuan.some(row => row.trang_thai === 'c' && row.do_thi_cu.startsWith('Quận Phú Xuân')));
assert.equal(rowsForPlace('Chân Mây - Lăng Cô')[0].trang_thai, 'b');
assert.equal(rowsForPlace('(không xác định)').length, 0);
assert.equal(rowsForPlace('Quảng Điền').some(row => row.trang_thai === 'không rõ'), false);
assert.equal(rowsForPlace('').length, 0);

const html = wardProgramHtml('xã phú lộc');
assert.match(html, /CT phát triển đô thị \(chuyển tiếp\)/);
assert.match(html, /hết ý nghĩa/);
assert.match(html, /tr\.8/);
assert.doesNotMatch(html, /tr\. tr\./);
assert.match(wardProgramHtml('Phường Vỹ Dạ'), /còn hiệu lực/);
assert.equal(statusLabel('a'), 'a · còn hiệu lực');
assert.equal(statusLabel('không rõ'), 'không rõ');
assert.equal(statusLabel(''), '—');

const ui = fs.readFileSync(new URL('../public/js/chuongTrinh.js', import.meta.url), 'utf8');
assert.match(ui, /Thiếu Phụ lục 1, 2/);
assert.match(ui, /Chỉ tiêu m² sàn là toàn thành phố/);
assert.match(ui, /QĐ 2759\/2024/);
assert.match(ui, /QĐ 2579\/QĐ-UBND/);
assert.match(ui, /3474-QD-UBND-thuyet-minh\.pdf/);
assert.match(ui, /3474-QD-UBND-ban-do-minh-hoa\.pdf/);
assert.match(ui, /bytes: 1486295/);
assert.match(ui, /bytes: 14360817/);

const nha = JSON.parse(fs.readFileSync(new URL('../public/data/chuong-trinh/qd3474-khu-vuc.json', import.meta.url), 'utf8')).rows;
const chi = JSON.parse(fs.readFileSync(new URL('../public/data/chuong-trinh/qd3474-chi-tieu.json', import.meta.url), 'utf8')).rows;
assert.equal(nha.length, 215);
assert.equal(chi.length, 39);
assert.equal(nha.filter(row => row.nguon === 'Phụ lục II').length, 202);
assert.equal(nha.filter(row => String(row.nguon).startsWith('Phụ lục I mục')).length, 13);
assert.equal(nha.filter(row => row.loai_nha_o.startsWith('Nhà ở thương mại')).length, 155);
assert.equal(nha.filter(row => row.loai_nha_o === 'Nhà ở xã hội').length, 40);
assert.equal(nha.filter(row => row.loai_nha_o.startsWith('Nhà ở phục vụ tái định cư')).length, 7);
const total = chi.find(row => row.loai_nha_o === 'Tổng toàn thành phố' && row.don_vi === 'm² sàn');
assert.equal(Number(total.gia_tri), 18507613);
const m2 = chi.find(row => row.nhom_chi_tieu === 'Diện tích nhà ở bình quân' && row.loai_nha_o === 'Toàn thành phố');
assert.equal(Number(m2.gia_tri), 33);
const matched = nha.filter(row => row.confidence === 'high' || row.confidence === 'medium');
assert.ok(matched.length > 0);
assert.ok(matched.every(row => row.match_id && row.match_source));
assert.ok(nha.every(row => ['', 'high', 'medium'].includes(row.confidence)));
const la = nha.find(row => row.ten_khu_vuc.includes('Lã Lã'));
assert.equal(la.confidence, 'high');
assert.equal(la.match_source, 'invest-sheet');
setNhaORows(nha);
const nhaCard = wardNhaOHtml('Phường Mỹ Thượng');
assert.match(nhaCard, /CT phát triển nhà ở/);
assert.match(nhaCard, /khu vực/);
assert.equal(wardNhaOHtml('Xã A Lưới 5'), '');
assert.deepEqual(lotCodesOf('Khu đất OTM3 và XH-1'), ['OTM3', 'XH1']);
const lotRow = { ten_khu_vuc: 'Khu OTM3', khu_vuc_theo_quy_hoach: '', xa_phuong_moi: 'An Cựu', qd_quy_hoach: '432/QĐ-UBND' };
assert.equal(scoreLotMatch(lotRow, { code: 'OTM3', ward: '', qd: '' }), null);
assert.equal(scoreLotMatch(lotRow, { code: 'OTM3', ward: 'Phường An Cựu', qd: '432/QĐ-UBND', id: 'lot-1' }).confidence, 'high');
assert.equal(scoreLotMatch(lotRow, { code: 'OTM3', ward: 'Phường Vỹ Dạ', qd: '432/QĐ-UBND' }), null);
const edited = applyCtptnoEdits([la], [{ key: ctptnoKey(la), geometry: { type: 'Polygon', coordinates: [[[0, 0], [1, 0], [1, 1], [0, 0]]] } }]);
assert.equal(edited[0].match_source, 'admin-draw');
assert.equal(edited[0].confidence, 'high');
assert.match(ui, /2814\/QĐ-UBND/);
assert.match(ui, /Chuyển tiếp · NĐ 35\/2026/);
assert.match(ui, /Chương trình phát triển nhà ở/);
assert.match(ui, /Chương trình phát triển đô thị/);
assert.match(ui, /Đề án phát triển công nghiệp/);
assert.match(ui, /2369-QD-UBND\.pdf/);
assert.match(ui, /2369-QD-UBND-de-an\.pdf/);
assert.match(ui, /bytes: 672889/);
assert.match(ui, /bytes: 1429483/);
assert.match(ui, /industry: true/);
assert.match(ui, /function industryHtml/);
assert.match(ui, /ctkh-metrics/);
assert.match(ui, /project-expand/);
assert.match(ui, /has-decision/);
assert.match(ui, /open = new Set\(\)/);
assert.match(ui, /Chương trình phát triển đô thị/);
assert.match(ui, /Chương trình phát triển nhà ở/);
assert.match(ui, /Đề án phát triển công nghiệp/);
const cn = fs.readFileSync(new URL('../public/js/chuyenNganh.js', import.meta.url), 'utf8');
assert.match(cn, /closest\('#chuongTrinhPane'\)/);
assert.match(cn, /qh:program-tab[\s\S]*?setCommittedSearch/);
assert.equal(fs.existsSync(new URL('../public/docs/1372-QD-UBND.pdf', import.meta.url)), false);
assert.equal(fs.existsSync(new URL('../public/docs/3474-QD-UBND.pdf', import.meta.url)), false);
assert.equal(fs.existsSync(new URL('../public/docs/3474-QD-UBND-thuyet-minh.pdf', import.meta.url)), false);
assert.equal(fs.existsSync(new URL('../public/docs/3474-QD-UBND-ban-do-minh-hoa.pdf', import.meta.url)), false);
assert.equal(fs.existsSync(new URL('../public/docs/2369-QD-UBND.pdf', import.meta.url)), false);
assert.equal(fs.existsSync(new URL('../public/docs/2369-QD-UBND-de-an.pdf', import.meta.url)), false);

console.log('test-chuong-trinh: ok', rows.length);
