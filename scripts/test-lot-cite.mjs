import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  resolveApprovingAgency,
  inferAgencyFromDecision,
  maxFloorsValue,
  buildLotCiteText,
  formatCiteDate,
  isMalformedDecisionDate,
  summarizeAgencySources
} from '../public/js/lotCiteCore.js';
import {
  lotTypeLabel, lotBannerLandUse, landUseWithSymbol, lotSymbol, shortLandUse, landUseBannerHtml
} from '../public/js/lotPopup.js';

const tinh = resolveApprovingAgency({ coQuan: 'UBND tỉnh', decision: '2603/QĐ-UBND' });
assert.equal(tinh.text, 'UBND tỉnh Thừa Thiên Huế');
assert.equal(tinh.source, 'coQuan');
assert.equal(tinh.certain, true);

const tp = resolveApprovingAgency({ authority: 'UBND thành phố Huế', decision: '193/QĐ-UBND' });
assert.equal(tp.text, 'UBND thành phố Huế');
assert.equal(tp.source, 'authority');

const phuong = resolveApprovingAgency({
  authority: 'UBND Phường Hóa Châu',
  decision: '13/QĐ-UBND',
  dvhc: 'Phường Hóa Châu'
});
assert.equal(phuong.text, 'UBND phường Hóa Châu');
assert.equal(phuong.certain, true);

const unknown = resolveApprovingAgency({ decision: '13/QĐ-UBND' });
assert.equal(unknown.text, 'UBND ...');
assert.equal(unknown.source, 'unknown');
assert.equal(unknown.certain, false);

assert.equal(inferAgencyFromDecision('108/QĐ-TTg')?.text, 'Thủ tướng Chính phủ');
assert.equal(inferAgencyFromDecision('1101/QĐ-UBND'), null);

const floors = maxFloorsValue('3-5');
assert.equal(floors.display, '5');
assert.match(floors.note, /tối đa 5/);

const cite = buildLotCiteText({
  projectFullName: 'Quy hoạch chi tiết Trồng rừng ngập mặn Rú Chá',
  agency: phuong.text,
  decision: '13/QĐ-UBND',
  decisionDate: '2024-05-10',
  lotCode: 'CX.01',
  landUse: 'Đất cây xanh (công viên)',
  coverage: 40,
  floors: '3-5',
  far: 1.2
});
assert.match(cite, /^Theo Quy hoạch chi tiết Trồng rừng ngập mặn Rú Chá đã được/);
assert.doesNotMatch(cite, /Theo Quy hoạch Quy hoạch/i);
assert.match(cite, /UBND phường Hóa Châu/);
assert.match(cite, /13\/QĐ-UBND/);
assert.match(cite, /Chức năng sử dụng đất: Đất cây xanh/);
assert.doesNotMatch(cite, /Chức năng sử dụng đất: Đất Đất/);
assert.match(cite, /Tầng cao xây dựng tối đa: 5 tầng/);
assert.doesNotMatch(cite, /UBND thành phố Huế phê duyệt/);
assert.doesNotMatch(cite, /\n\n- Mật độ xây dựng/, 'bullets: one line break between chức năng and mật độ');
assert.doesNotMatch(cite, /\n\n- Tầng cao/, 'bullets: no blank line between metric lines');
assert.match(cite, /\n- Chức năng sử dụng đất:[^\n]+\n- Mật độ xây dựng/);

const citeNeedPrefix = buildLotCiteText({
  projectFullName: 'phân khu Hương Vân',
  agency: 'UBND ...',
  decision: '',
  lotCode: 'A-01',
  landUse: 'Đất ở'
});
// unknown agency (UBND ...) → lược bỏ cả dòng quyết định
assert.match(citeNeedPrefix, /^Theo Quy hoạch phân khu Hương Vân,/);
assert.doesNotMatch(citeNeedPrefix, /đã được/);
assert.ok(!citeNeedPrefix.includes('UBND ...'), 'citeNeedPrefix should not contain UBND ...');
assert.ok(!citeNeedPrefix.includes('...'), 'citeNeedPrefix should not contain ...');

assert.equal(formatCiteDate('2024-05-10'), '10/05/2024');
assert.equal(formatCiteDate('2024-27-06'), '27/06/2024');
assert.equal(formatCiteDate('10/05/2024'), '10/05/2024');
assert.equal(formatCiteDate('2024-40-06'), '...');
assert.equal(isMalformedDecisionDate('2024-27-06'), true);
assert.equal(isMalformedDecisionDate('2024-06-27'), false);
const citeSwapDate = buildLotCiteText({
  projectFullName: 'Quy hoạch phân khu Hương Văn',
  agency: 'UBND tỉnh Thừa Thiên Huế',
  decision: '1749/QĐ-UBND',
  decisionDate: '2024-27-06',
  lotCode: 'A-01',
  landUse: 'Đất ở'
});
assert.match(citeSwapDate, /ngày 27\/06\/2024/);
assert.doesNotMatch(citeSwapDate, /06\/27\/2024/);

const soTay = JSON.parse(fs.readFileSync(new URL('../public/data/qh-so-tay.json', import.meta.url), 'utf8'));
const soRows = (Array.isArray(soTay) ? soTay : soTay.items || []).map((r) => ({
  coQuan: r.coQuan || '',
  decision: r.quyetDinh || '',
  dvhc: r.dvhc || ''
}));
const soStats = summarizeAgencySources(soRows);
assert.ok(soStats.total === soRows.length);
console.log('so-tay agencies', JSON.stringify({
  total: soStats.total,
  unknown: soStats.unknown,
  fromField: soStats.fromField,
  fromDecision: soStats.fromDecision,
  top: Object.entries(soStats.byText).sort((a, b) => b[1] - a[1]).slice(0, 12)
}, null, 2));

const schemes = JSON.parse(fs.readFileSync(new URL('../public/data/chuyen-nganh/schemes.json', import.meta.url), 'utf8'));
const schemeList = Array.isArray(schemes) ? schemes : schemes.schemes || [];
const scRows = schemeList.map((r) => ({
  authority: r.authority || '',
  decision: r.decision || '',
  dvhc: ''
}));
const scStats = summarizeAgencySources(scRows);
console.log('schemes agencies', JSON.stringify({
  total: scStats.total,
  unknown: scStats.unknown,
  fromField: scStats.fromField,
  fromDecision: scStats.fromDecision,
  top: Object.entries(scStats.byText).sort((a, b) => b[1] - a[1]).slice(0, 12)
}, null, 2));

const badDateSchemes = schemeList
  .filter((r) => isMalformedDecisionDate(r.decisionDate || ''))
  .map((r) => r.slug || r.name || String(r.mapid || r.id || ''))
  .filter(Boolean)
  .sort();
console.log('schemes decisionDate malformed', JSON.stringify({
  count: badDateSchemes.length,
  slugs: badDateSchemes
}, null, 2));

// Cite land use = nhãn banner Chức năng SDĐ (không kèm ký hiệu), QHPK PMTiles + QHCT.
const qhpkLot = {
  pickLevel: 'qhpk',
  layer: 'O-NO',
  name: '5-OCT1',
  lotCode: '5-OCT1',
  file: 'QHPK TT phía Nam'
};
const qhpkBannerType = lotBannerLandUse(qhpkLot);
const qhpkCode = lotSymbol(qhpkLot.name, qhpkLot.lotCode);
const qhpkBannerHtml = landUseBannerHtml(landUseWithSymbol(qhpkBannerType, qhpkCode));
assert.equal(qhpkBannerType, 'Nhóm nhà ở');
assert.equal(lotTypeLabel(qhpkLot), 'Nhóm nhà ở');
assert.match(qhpkBannerHtml, /Nhóm nhà ở/);
assert.match(qhpkBannerHtml, /5-OCT1/);
assert.equal(shortLandUse(landUseWithSymbol(qhpkBannerType, qhpkCode)).split('·')[0].trim(), qhpkBannerType);
const qhpkCite = buildLotCiteText({
  projectFullName: 'Quy hoạch phân khu TT phía Nam',
  agency: 'UBND tỉnh Thừa Thiên Huế',
  decision: '2882/QĐ-UBND',
  decisionDate: '2024-11-08',
  lotCode: qhpkCode,
  landUse: qhpkBannerType,
  coverage: 40,
  floors: '3-5',
  far: 1.2
});
assert.match(qhpkCite, /- Chức năng sử dụng đất: Nhóm nhà ở$/m);
assert.doesNotMatch(qhpkCite, /Đất khác/);
assert.doesNotMatch(qhpkCite, /Đất Nhóm nhà ở/);

const qhctLot = {
  pickLevel: 'qhct',
  chucNang: 'Đất cây xanh sử dụng công cộng',
  layer: 'Đất cây xanh sử dụng công cộng',
  name: 'Đất cây xanh sử dụng công cộng',
  lotCode: 'CX.01'
};
const qhctBannerType = lotBannerLandUse(qhctLot);
const qhctCode = lotSymbol(qhctLot.name, qhctLot.lotCode);
const qhctBannerHtml = landUseBannerHtml(landUseWithSymbol(qhctBannerType, qhctCode));
assert.equal(qhctBannerType, 'Đất cây xanh sử dụng công cộng');
assert.match(qhctBannerHtml, /Đất cây xanh sử dụng công cộng/);
assert.equal(shortLandUse(landUseWithSymbol(qhctBannerType, qhctCode)).split('·')[0].trim(), qhctBannerType);
const qhctCite = buildLotCiteText({
  projectFullName: 'Quy hoạch chi tiết mẫu',
  agency: 'UBND ...',
  decision: '1/QĐ-UBND',
  lotCode: qhctCode,
  landUse: qhctBannerType
});
assert.match(qhctCite, /- Chức năng sử dụng đất: Đất cây xanh sử dụng công cộng$/m);
assert.doesNotMatch(qhctCite, /Đất Đất cây xanh/);
assert.ok(!qhctCite.includes('UBND ...'), 'qhctCite should not contain UBND ...');

// Khi thiếu số liệu → không ghi '...' trong output
const citeMissingMetrics = buildLotCiteText({
  projectFullName: 'Quy hoạch phân khu mẫu',
  agency: 'UBND tỉnh Thừa Thiên Huế',
  decision: '100/QĐ-UBND',
  decisionDate: '2024-01-01',
  lotCode: 'A-01',
  landUse: 'Đất ở'
});
assert.ok(!citeMissingMetrics.includes('...'), 'citeMissingMetrics no ellipsis');
assert.ok(!citeMissingMetrics.includes('undefined'), 'citeMissingMetrics no undefined');
assert.match(citeMissingMetrics, /Đất ở/);

// Khi có một số chỉ tiêu → chỉ in dòng có giá trị
const citePartialMetrics = buildLotCiteText({
  projectFullName: 'Quy hoạch chi tiết mẫu 2',
  agency: 'UBND thành phố Huế',
  decision: '50/QĐ-UBND',
  decisionDate: '2024-06-15',
  lotCode: 'B-02',
  landUse: 'Đất thương mại dịch vụ',
  coverage: 70
});
assert.ok(!citePartialMetrics.includes('...'), 'citePartialMetrics no ellipsis');
assert.match(citePartialMetrics, /Mật độ xây dựng tối đa: 70 %/);
assert.doesNotMatch(citePartialMetrics, /Tầng cao xây dựng tối đa/);
assert.doesNotMatch(citePartialMetrics, /Hệ số sử dụng đất tối đa/);

// MapLibre tools.js phải import và gọi resolveCiteAgency
const utilsJs = fs.readFileSync(new URL('../public/js/utils.js', import.meta.url), 'utf8');
assert.match(utilsJs, /showLotCiteCopiedTip/);
assert.match(utilsJs, /Đã trích xuất thông tin quy hoạch/);
assert.match(
  fs.readFileSync(new URL('../public/css/style.css', import.meta.url), 'utf8'),
  /\.pp-cite-copy-tip/
);

const mlTools = fs.readFileSync(new URL('../public/js/maplibre/lots/tools.js', import.meta.url), 'utf8');
assert.match(mlTools, /showLotCiteCopiedTip/);
assert.match(mlTools, /resolveCiteAgency/);
assert.doesNotMatch(mlTools, /Đã chép thông tin quy hoạch lô/);
assert.match(mlTools, /await resolveCiteAgency/);
// Nút copy phải dùng meta.agency, không còn agency: '' cứng trong click handler
assert.match(mlTools, /agency: meta\.agency/);
assert.doesNotMatch(mlTools, /agency: '',\s*\n\s*decision: '',/);

// Nút chép phải gắn trong hàng icon thật (addLotLocateTools), không chỉ mock screenshot.
const engine = fs.readFileSync(new URL('../public/js/mapEngine.js', import.meta.url), 'utf8');
const start = engine.indexOf('export function addLotLocateTools');
assert.ok(start >= 0, 'addLotLocateTools missing');
const end = engine.indexOf('\nfunction decisionFile', start);
const tools = end > start ? engine.slice(start, end) : engine.slice(start, start + 2500);
assert.match(tools, /data-lot-cite/);
assert.match(tools, /pp-cite-btn/);
assert.match(tools, /pp-buildup-btn/);
// Thứ tự tạo: chép trước mật độ (CSS đặt chép bên trái mật độ).
const citeMake = tools.indexOf("make('pp-cite-btn'");
const buildupMake = tools.indexOf("make('pp-buildup-btn'");
assert.ok(citeMake >= 0 && buildupMake >= 0, 'cite/buildup make() missing');
assert.ok(citeMake < buildupMake, 'cite icon must be created before buildup icon');
assert.match(engine, /showLotCiteCopiedTip/);
assert.doesNotMatch(engine, /Đã chép thông tin quy hoạch lô/);
assert.match(engine, /cite:\s*lotCiteEligible\(p\)/);
assert.match(engine, /chép thông tin quy hoạch › mật độ xây dựng/i);

const qhct = fs.readFileSync(new URL('../public/js/qhctLayer.js', import.meta.url), 'utf8');
assert.match(qhct, /addLotLocateTools\([\s\S]*?cite:\s*true/);
assert.match(qhct, /bindLotCiteCopy/);

console.log('test-lot-cite: ok');
