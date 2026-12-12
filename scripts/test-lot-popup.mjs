import assert from 'node:assert/strict';
import {
  expandPlanWords, projectFullName, placeField, lotHeading, lotSymbol, lotEyebrowLabel, landUseWithSymbol, shortLandUse, limitItems, limitsHtml,
  metricGridHtml, landUseBannerHtml, landCardTabsHtml, regulationsPaneHtml,
  dossierButtons, projectValueHtml, pointToken, landToken, parseLotToken,
  summarizeLotAreas, multiLandCardHtml, lotTypeLabel, isHumanLandName,
  landStatLabel, PENDING_LAND_STAT_LABEL, isTrueDatKhacLabel
} from '../public/js/lotPopup.js';
import { cadLayerName } from '../public/js/cadLayerNames.js';
import fs from 'node:fs';

assert.equal(lotSymbol('Trung tâm dịch vụ, thương mại CC.B-02', 'CC.B-02'), 'CC.B-02');
assert.equal(lotSymbol('Đất cây xanh CX14 – QHPK Khu A #3', ''), 'CX14');
assert.equal(lotSymbol('Trung tâm dịch vụ, thương mại CC.B-02', ''), 'CC.B-02');
assert.equal(lotSymbol('HT_DAT_DaotaoNC NC.A-05 – QHPK TT phía Nam #401', ''), 'NC.A-05');
assert.equal(lotSymbol('Đất cây xanh CXCD.01', ''), 'CXCD.01');
assert.equal(lotSymbol('Đất bãi xe DCX-12', ''), 'DCX-12');
assert.equal(lotSymbol('HT_DAT_O_Nhomnhao – QHPK TT phía Nam #39', ''), '');
assert.equal(lotSymbol('HT_DAT_O_Nhomnhao – QHPK TT phía Nam #39', 'HT_DAT_O_Nhomnhao – QHPK TT phía Nam #39'), '');
const tenLoPhongAn = 'Đất an ninh – QHPK Phong An (Định hướng thành lập phường) #494';
assert.equal(lotSymbol(tenLoPhongAn, tenLoPhongAn), '494');
assert.equal(landUseWithSymbol('Đất an ninh', '494'), 'Đất an ninh');
assert.equal(lotEyebrowLabel('NC.A-05', 'Quy hoạch phân khu'), 'Lô đất ký hiệu NC.A-05');
assert.equal(lotEyebrowLabel('', 'Quy hoạch phân khu'), 'Quy hoạch phân khu');
assert.equal(landUseWithSymbol('Đất công cộng - dịch vụ', 'CC.B-02'), 'Đất công cộng - dịch vụ · CC.B-02');
assert.equal(landUseWithSymbol('Đất ở', ''), 'Đất ở');
assert.match(landUseBannerHtml(landUseWithSymbol('Đất công cộng - dịch vụ', 'CC.B-02')), /CC\.B-02/);

const kind = 'Công viên khu vực cấp đô thị';
assert.equal(
  lotHeading('Đất cây xanh công viên_thể dục thể thao CX14', 'CX14', kind),
  'Đất cây xanh CX14'
);
assert.equal(lotHeading('Đất cây xanh công viên_thể dục thể thao CX14 – QHPK Khu A #3', '', kind), 'Đất cây xanh CX14');
assert.equal(lotHeading('Trường tiểu học Nguyễn Du TH.1', 'TH.1', 'Trường tiểu học cấp đơn vị ở'), 'Trường tiểu học Nguyễn Du TH.1');
assert.equal(
  lotHeading('QHDD_DAT_HTXH_CayxanhCC CX14 – QHPK Khu A #3', 'CX14', 'Cây xanh sử dụng công cộng'),
  'Cây xanh sử dụng công cộng CX14'
);
assert.equal(shortLandUse('Hỗn hợp (đơn vị ở và dịch vụ công cộng đô thị)'), 'Hỗn hợp');
assert.match(landUseBannerHtml('Hỗn hợp (đơn vị ở và dịch vụ công cộng đô thị)'), />Hỗn hợp</);

assert.equal(expandPlanWords('Mật độ XD'), 'Mật độ xây dựng');
assert.equal(expandPlanWords('Diện tích QH'), 'Diện tích quy hoạch');
assert.equal(expandPlanWords('Trường THCS'), 'Trường trung học cơ sở');
assert.equal(expandPlanWords('Trường TH số 2'), 'Trường tiểu học số 2');
assert.equal(expandPlanWords('Trường MN Hoa Hồng'), 'Trường mầm non Hoa Hồng');
assert.equal(expandPlanWords('TH.1'), 'TH.1');
assert.equal(expandPlanWords('CX14'), 'CX14');
assert.equal(expandPlanWords('DAT_HTXH_CayxanhCC'), 'DAT_HTXH_CayxanhCC');

const full = projectFullName('QHPK Khu A - ĐTM An Vân Dương');
assert.match(full, /^Quy hoạch phân khu Khu A/);
assert.match(full, /Đô thị mới An Vân Dương/);
assert.doesNotMatch(full, /QHPK|ĐTM|\bQH\b|\bXD\b/);
assert.equal(
  projectFullName('QH-QHPK Đô thị Vinh Thanh và vùng phụ cận'),
  'Quy hoạch phân khu Đô thị Vinh Thanh và vùng phụ cận'
);

assert.deepEqual(placeField('Phường Vỹ Dạ'), { label: 'Phường', name: 'Vỹ Dạ' });
assert.deepEqual(placeField('Xã Thủy Bằng'), { label: 'Xã', name: 'Thủy Bằng' });
assert.equal(placeField('Thị trấn Phú Lộc').label, 'Thị trấn');

const limits = limitItems({ floors: 1, coverage: 5, far: 0.4 });
assert.deepEqual(limits.map(s => s.label), ['Tầng cao', 'Mật độ xây dựng', 'Hệ số sử dụng đất']);
assert.equal(limits[0].text, '≤ 1 tầng');
assert.equal(limits[1].text, '≤ 5%');
const html = limitsHtml({ floors: 1, coverage: 5 });
assert.equal((html.match(/class="lp-limit"/g) || []).length, 2);
assert.doesNotMatch(html, /Mật độ XD|SDĐ/);

const grid = metricGridHtml('120 m²', { floors: 4, coverage: 60, far: 2.4 });
assert.equal((grid.match(/class="lp-metric /g) || []).length, 4);
assert.match(grid, /Diện tích/);
assert.match(grid, /Mật độ XD/);
assert.match(grid, /Chiều cao tối đa/);
assert.match(grid, /Hệ số sử dụng/);
assert.match(grid, /120 m²/);
assert.match(grid, /≤ 60%/);
assert.match(grid, /≤ 4 tầng/);
assert.match(grid, /≤ 2,4 lần/);
assert.doesNotMatch(grid, /lp-metric-far[\s\S]*?—/);
const emptyGrid = metricGridHtml('', null);
assert.equal((emptyGrid.match(/—/g) || []).length, 4);
const areaOnly = metricGridHtml('1,2 ha', null, { areaOnly: true });
assert.equal((areaOnly.match(/class="lp-metric /g) || []).length, 1);
assert.match(areaOnly, /Diện tích/);
assert.match(areaOnly, /1,2 ha/);
assert.doesNotMatch(areaOnly, /Mật độ XD|Chiều cao tối đa|Hệ số sử dụng/);
assert.match(landUseBannerHtml('Đất ở đô thị'), /Chức năng SDĐ/);
assert.match(landUseBannerHtml('Đất ở đô thị'), /Đất ở đô thị/);
assert.match(landUseBannerHtml('Đất di tích lịch sử', '', { label: 'Loại đất' }), /Loại đất/);
assert.doesNotMatch(landUseBannerHtml('Đất di tích lịch sử', '', { label: 'Loại đất' }), /Chức năng SDĐ/);
assert.equal(landUseBannerHtml(''), '');
const tabs = landCardTabsHtml();
assert.match(tabs, /data-lp-tab="chi-tieu"/);
assert.match(tabs, /data-lp-tab="quy-dinh"/);
assert.match(regulationsPaneHtml(null), /Chưa gắn quy định/);
assert.doesNotMatch(regulationsPaneHtml(null), /Tab này sẽ mở/);
const regs = regulationsPaneHtml({ slug: 'da', docs: [{ role: 'quy-dinh', id: '1', at: 2 }] });
assert.match(regs, /data-dossier="quy-dinh"/);
assert.match(regs, /class="lp-reg-btn"/);
assert.doesNotMatch(regs, /lp-reg-btn lp-dossier|class="lp-reg-btn lp-dossier"/);
assert.doesNotMatch(regs, /lp-reg-hint|Tab này sẽ mở/);

assert.deepEqual(dossierButtons(null), []);
assert.deepEqual(dossierButtons({ proposal: { name: 'chờ' } }), []);
assert.deepEqual(dossierButtons({ decision: { slug: 'a', at: 1 } }).map(b => b.label), ['Quyết định']);
assert.deepEqual(
  dossierButtons({ slug: 'da', decision: { slug: 'a' }, docs: [{ role: 'quy-dinh', id: '1', at: 2 }] }).map(b => b.label),
  ['Quy chế', 'Quyết định']
);
const row = projectValueHtml('QHPK Khu A - ĐTM An Vân Dương', { slug: 'da', docs: [{ role: 'quy-dinh', id: '1', at: 2 }] });
assert.match(row, /Quy hoạch phân khu/);
assert.match(row, /data-dossier="quy-dinh"/);
assert.doesNotMatch(row, /data-dossier="phe-duyet"/);

const token = pointToken('QH', 'CX14');
assert.deepEqual(parseLotToken(token), { type: 'point', scenario: 'QH', id: 'CX14' });
const land = landToken('QH', 'QHPK Khu A', 'lô 1');
assert.equal(parseLotToken(land).file, 'QHPK Khu A');
assert.equal(parseLotToken(land).id, 'lô 1');
assert.equal(parseLotToken(''), null);

const mix = summarizeLotAreas([
  { id: 'O', label: 'Đất ở', areaM2: 600, color: '#f59e0b' },
  { id: 'CX', label: 'Cây xanh', areaM2: 300, color: '#22c55e' },
  { id: 'O', label: 'Đất ở', areaM2: 100, color: '#f59e0b' }
]);
assert.equal(mix.count, 3);
assert.equal(mix.totalM2, 1000);
assert.equal(mix.types.length, 2);
assert.equal(mix.types[0].id, 'O');
assert.equal(mix.types[0].count, 2);
assert.equal(mix.types[0].pct, 70);
assert.equal(mix.types[1].pct, 30);
const multi = multiLandCardHtml(mix);
assert.match(multi, /Đã chọn 3 lô/);
assert.match(multi, /Tổng hợp sử dụng đất/);
assert.match(multi, /lp-mix-row/);
assert.match(multi, /Giữ Shift/);
assert.match(multi, /Đất ở/);
assert.match(multi, /Cây xanh/);
const multiLv = multiLandCardHtml(mix, { eyebrow: 'QHPK 1/2.000 · Đã chọn 3 lô', hint: 'cùng cấp' });
assert.match(multiLv, /QHPK 1\/2\.000 · Đã chọn 3 lô/);
assert.match(multiLv, /cùng cấp/);

assert.equal(isHumanLandName('Đất cây xanh sử dụng công cộng'), true);
assert.equal(isHumanLandName('DAT_HTXH_CayxanhCC'), false);
assert.equal(isHumanLandName('QH-833'), false);
assert.equal(lotTypeLabel({ layer: 'Đất cây xanh sử dụng công cộng' }), 'Đất cây xanh sử dụng công cộng');
assert.equal(lotTypeLabel({ layer: 'Đất cây xanh sử dụng công cộng → CV' }), 'Đất cây xanh sử dụng công cộng');
assert.equal(lotTypeLabel({ layer: 'DAT_HTXH_CayxanhCC' }), 'Đất cây xanh công cộng');
assert.equal(cadLayerName('HT_DAT_HTXH_CayxanhCC'), 'Đất cây xanh công cộng');
assert.equal(lotTypeLabel({ layer: 'DAT_x', chucNang: 'Đất công viên trung tâm' }), 'Đất công viên trung tâm');
const table = JSON.parse(fs.readFileSync(new URL('../public/data/cad-layer-names.json', import.meta.url), 'utf8'));
assert.equal(table.DAT_HTXH_CayxanhCC, 'Đất cây xanh công cộng');

assert.equal(isTrueDatKhacLabel('Đất khác'), true);
assert.equal(isTrueDatKhacLabel('ĐẤT KHÁC'), true);
assert.equal(isTrueDatKhacLabel('Khác'), false);
assert.equal(landStatLabel({ layer: 'Đất khác' }), 'Đất khác');
assert.equal(landStatLabel({ layer: 'Chưa xác định' }), PENDING_LAND_STAT_LABEL);
assert.equal(landStatLabel({ layer: '' }), PENDING_LAND_STAT_LABEL);
assert.equal(landStatLabel({ layer: 'QH-QHC Quảng Phú' }), PENDING_LAND_STAT_LABEL);
assert.equal(landStatLabel({ layer: '[loaidat=49]' }), PENDING_LAND_STAT_LABEL);
assert.equal(landStatLabel({ layer: 'HG - khu bao ton thien nhien' }), PENDING_LAND_STAT_LABEL);
assert.equal(landStatLabel({ layer: 'Đất khai khoáng' }), 'Đất khai khoáng');
assert.equal(landStatLabel({ layer: 'Đất giao thông' }), 'Đất giao thông');

console.log('lot popup ok');
