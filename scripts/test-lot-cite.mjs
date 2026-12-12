import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  resolveApprovingAgency,
  inferAgencyFromDecision,
  maxFloorsValue,
  buildLotCiteText,
  formatCiteDate,
  isMalformedDecisionDate,
  summarizeAgencySources,
  resolveCiteApprover,
  formatLandUseCite,
  formatCiteFar,
  lotCiteLevelOk,
  projectOfficialCiteName,
  projectCiteDisplayName,
  citeNameHasPlanTypePrefix
} from '../public/js/lotCiteCore.js';
import {
  lotTypeLabel, lotBannerLandUse, landUseWithSymbol, lotSymbol, shortLandUse, landUseBannerHtml
} from '../public/js/lotPopup.js';

const UBND_TP = 'UBND thành phố Huế';
const UBND_TINH = 'UBND tỉnh Thừa Thiên Huế';

const tinh = resolveApprovingAgency({ coQuan: 'UBND tỉnh', decision: '2603/QĐ-UBND' });
assert.equal(tinh.text, UBND_TINH);
assert.equal(tinh.source, 'coQuan');

const tp = resolveApprovingAgency({ authority: 'UBND thành phố Huế', decision: '193/QĐ-UBND' });
assert.equal(tp.text, UBND_TP);

assert.equal(resolveCiteApprover({ decisionDate: '2025-06-30' }), UBND_TP);
assert.equal(resolveCiteApprover({ decisionDate: '2024-12-31' }), UBND_TINH);
assert.equal(resolveCiteApprover({ coQuan: 'UBND tỉnh', decisionDate: '2025-06-30' }), UBND_TINH);

assert.equal(formatLandUseCite('Nhóm nhà ở'), 'Đất nhóm nhà ở');
assert.equal(formatLandUseCite('Đất cây xanh (công viên)'), 'Đất cây xanh');
assert.equal(formatCiteFar(3), '3,0');
assert.equal(formatCiteFar(1.2), '1,2');

assert.ok(lotCiteLevelOk('qhpk'));
assert.ok(lotCiteLevelOk('qhct'));
assert.ok(lotCiteLevelOk('qhc10'));
assert.ok(lotCiteLevelOk('qhc25'));
assert.ok(!lotCiteLevelOk('qh756'));

const ttNam = projectCiteDisplayName('QHPK TT phía Nam', 'qhpk');
assert.match(ttNam, /^Quy hoạch phân khu /);
assert.ok(citeNameHasPlanTypePrefix(ttNam));
assert.ok(citeNameHasPlanTypePrefix('Điều chỉnh QHPK khu A'));
assert.ok(citeNameHasPlanTypePrefix('QHPK Kinh thành Huế'));

const qhpkCite = buildLotCiteText({
  projectFullName: 'Điều chỉnh QHPK khu trung tâm phía Tây thành phố Huế',
  agency: UBND_TP,
  decision: '2020/QĐ-UBND',
  decisionDate: '2025-06-30',
  lotCode: 'OHT.A-21',
  landUse: 'Nhóm nhà ở',
  coverage: 60,
  floors: 5,
  far: 3
});
assert.match(qhpkCite, /^Theo Điều chỉnh QHPK khu trung tâm phía Tây thành phố Huế đã được/);
assert.match(qhpkCite, /ngày 30\/06\/2025/);
assert.match(qhpkCite, /- Chức năng sử dụng đất: Đất nhóm nhà ở;/);
assert.match(qhpkCite, /- Mật độ xây dựng: ≤ 60 %;/);
assert.match(qhpkCite, /- Tầng cao xây dựng: ≤ 5 tầng;/);
assert.match(qhpkCite, /- Hệ số sử dụng đất: ≤ 3,0 lần\.$/m);
assert.doesNotMatch(qhpkCite, /tối đa/);
assert.doesNotMatch(qhpkCite, /\n\n- /);

const qhctCite = buildLotCiteText({
  projectFullName: 'Quy hoạch chi tiết khu dân cư mẫu',
  authority: 'UBND phường Hóa Châu',
  coQuan: '',
  decision: '13/QĐ-UBND',
  decisionDate: '2024-05-10',
  dvhc: 'Phường Hóa Châu',
  lotCode: 'CX.01',
  landUse: 'Đất cây xanh sử dụng công cộng',
  coverage: 40,
  floors: '3-5',
  far: 1.2
});
assert.match(qhctCite, /UBND phường Hóa Châu/);
assert.match(qhctCite, /13\/QĐ-UBND/);
assert.match(qhctCite, /- Chức năng sử dụng đất: Đất cây xanh sử dụng công cộng;/);
assert.doesNotMatch(qhctCite, /Chức năng sử dụng đất: Đất Đất/);
assert.match(qhctCite, /≤ 5 tầng;/);
assert.match(qhctCite, /≤ 1,2 lần\.$/);
assert.doesNotMatch(qhctCite, /\n\n- /);

const qhc10Cite = buildLotCiteText({
  projectFullName: 'Quy hoạch chung xây dựng đô thị phường An Cựu',
  decision: '100/QĐ-UBND',
  decisionDate: '2023-08-15',
  lotCode: 'ONT-12',
  landUse: 'Đất ở'
});
assert.match(qhc10Cite, new RegExp(`${UBND_TINH} phê duyệt`));
assert.match(qhc10Cite, /- Chức năng sử dụng đất: Đất ở\.$/m);
assert.doesNotMatch(qhc10Cite, /Mật độ xây dựng/);

const qhc25Cite = buildLotCiteText({
  projectFullName: 'Quy hoạch chung đô thị Thừa Thiên Huế',
  decision: '108/QĐ-TTg',
  decisionDate: '2020-01-01',
  lotCode: 'KV-A1',
  landUse: 'Đất công nghiệp'
});
assert.match(qhc25Cite, /Thủ tướng Chính phủ phê duyệt/);
assert.match(qhc25Cite, /Đất công nghiệp\.$/m);

const citeNoAgency = buildLotCiteText({
  projectFullName: 'phân khu Hương Vân',
  decision: '',
  lotCode: 'A-01',
  landUse: 'Đất ở'
});
assert.match(citeNoAgency, /^Theo phân khu Hương Vân, khu đất/);
assert.doesNotMatch(citeNoAgency, /đã được/);
assert.ok(!citeNoAgency.includes('...'));

const citePartial = buildLotCiteText({
  projectFullName: 'Quy hoạch chi tiết mẫu 2',
  agency: UBND_TP,
  decision: '50/QĐ-UBND',
  decisionDate: '2024-06-15',
  lotCode: 'B-02',
  landUse: 'Đất thương mại dịch vụ',
  coverage: 70
});
assert.match(citePartial, /≤ 70 %\.$/m);
assert.doesNotMatch(citePartial, /Tầng cao/);

assert.equal(formatCiteDate('2024-05-10'), '10/05/2024');
assert.equal(isMalformedDecisionDate('2024-27-06'), true);

const floors = maxFloorsValue('3-5');
assert.equal(floors.display, '5');

// Banner / cite land use (QHPK fixture)
const qhpkLot = {
  pickLevel: 'qhpk',
  layer: 'O-NO',
  name: '5-OCT1',
  lotCode: '5-OCT1',
  file: 'QHPK TT phía Nam'
};
const qhpkBannerType = lotBannerLandUse(qhpkLot);
assert.equal(qhpkBannerType, 'Nhóm nhà ở');

const soTay = JSON.parse(fs.readFileSync(new URL('../public/data/qh-so-tay.json', import.meta.url), 'utf8'));
const soRows = (Array.isArray(soTay) ? soTay : soTay.items || []).map((r) => ({
  coQuan: r.coQuan || '',
  decision: r.quyetDinh || '',
  dvhc: r.dvhc || ''
}));
assert.ok(summarizeAgencySources(soRows).total === soRows.length);

const citeMissingMetrics = buildLotCiteText({
  projectFullName: 'Quy hoạch phân khu mẫu',
  agency: UBND_TINH,
  decision: '100/QĐ-UBND',
  decisionDate: '2024-01-01',
  lotCode: 'A-01',
  landUse: 'Đất ở'
});
assert.ok(!citeMissingMetrics.includes('...'));
assert.match(citeMissingMetrics, /Đất ở\.$/m);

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
assert.match(mlTools, /lotCiteLevelOk/);
assert.match(mlTools, /projectCiteDisplayName/);
assert.match(mlTools, /agency: meta\.agency/);
assert.doesNotMatch(mlTools, /Đã chép thông tin quy hoạch lô/);

const engine = fs.readFileSync(new URL('../public/js/mapEngine.js', import.meta.url), 'utf8');
const start = engine.indexOf('export function addLotLocateTools');
assert.ok(start >= 0, 'addLotLocateTools missing');
const end = engine.indexOf('\nfunction decisionFile', start);
const tools = end > start ? engine.slice(start, end) : engine.slice(start, start + 2500);
assert.match(tools, /data-lot-cite/);
assert.match(tools, /pp-cite-btn/);
const citeMake = tools.indexOf("make('pp-cite-btn'");
const buildupMake = tools.indexOf("make('pp-buildup-btn'");
assert.ok(citeMake >= 0 && buildupMake >= 0);
assert.ok(citeMake < buildupMake);
assert.match(engine, /showLotCiteCopiedTip/);
assert.match(engine, /lotCiteLevelOk/);
assert.match(engine, /export function lotCiteEligible/);
assert.match(engine, /projectCiteDisplayName/);
assert.match(engine, /cite:\s*lotCiteEligible\(p\)/);

const qhct = fs.readFileSync(new URL('../public/js/qhctLayer.js', import.meta.url), 'utf8');
assert.match(qhct, /lotCiteEligible\(lot\)/);

assert.ok(projectOfficialCiteName('QHPK TT phía Nam').length > 0);

console.log('test-lot-cite: ok');