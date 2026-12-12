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
  citeNameHasPlanTypePrefix,
  resolveLotCiteMeta,
  findSoTayRowForCite,
  expandSoTayPlanName,
  expandLeadingPlanAbbrev,
  issuerDvhcFromCatalogWards,
  QHC25_CITE,
  formatZoneDescForCite,
  sanitizeZoneDescText
} from '../public/js/lotCiteCore.js';
import { QHC2045 } from '../public/js/qhc2045.js';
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

assert.match(
  expandLeadingPlanAbbrev('QHPK Kinh thành Huế'),
  /^Quy hoạch phân khu Kinh thành Huế$/
);
assert.equal(issuerDvhcFromCatalogWards(['Xã Nam Đông'], 'Xã Hương Hữu'), 'Huyện Nam Đông');
assert.equal(formatCiteDate('2013-05-01'), '01/05/2013');

const qhc10Cite = buildLotCiteText({
  pickLevel: 'qhc10',
  projectFullName: 'Quy hoạch chung xây dựng xã Hương Hữu đến năm 2030',
  agency: 'UBND huyện Nam Đông',
  decision: '1955/QĐ-UBND',
  decisionDate: '25/12/2023',
  landUse: 'Đất rừng sản xuất'
});
assert.match(qhc10Cite, /^Theo Quy hoạch chung xây dựng xã Hương Hữu/);
assert.match(qhc10Cite, /1955\/QĐ-UBND/);
assert.match(qhc10Cite, /ngày 25\/12\/2023/);
assert.match(qhc10Cite, /chức năng sử dụng đất là đất rừng sản xuất\.$/);
assert.doesNotMatch(qhc10Cite, /ký hiệu/);
assert.doesNotMatch(qhc10Cite, /^-/m);

const qhc25Cite = buildLotCiteText({
  pickLevel: 'qhc25',
  zoneName: 'Khu vực phát triển đô thị',
  zoneDesc: 'Bao gồm các chức năng trung tâm hành chính, dịch vụ cộng đồng…',
  decision: QHC25_CITE.decision,
  decisionDate: QHC25_CITE.decisionDate
});
assert.match(qhc25Cite, /Thủ tướng Chính phủ phê duyệt/);
assert.match(qhc25Cite, /108\/QĐ-TTg/);
assert.match(qhc25Cite, /ngày 26\/01\/2024/);
assert.match(qhc25Cite, /Sơ đồ định hướng phát triển không gian toàn đô thị/);
assert.match(qhc25Cite, /khu đất thuộc khu vực phát triển đô thị \(bao gồm/);
assert.doesNotMatch(qhc25Cite, /\(Bao gồm/);
assert.doesNotMatch(qhc25Cite, /;\)/);
assert.doesNotMatch(qhc25Cite, /01\/01\/2020/);

assert.equal(formatZoneDescForCite('Bao gồm các chức năng…;'), 'bao gồm các chức năng');
assert.equal(sanitizeZoneDescText('mô tả;'), 'mô tả');

const qhc25Industrial = buildLotCiteText({
  pickLevel: 'qhc25',
  zoneName: 'Khu công nghệ cao, công nghệ sạch',
  zoneDesc: 'Bao gồm các chức năng nghiên cứu phát triển;',
  decision: QHC25_CITE.decision,
  decisionDate: QHC25_CITE.decisionDate
});
assert.match(qhc25Industrial, /\(bao gồm các chức năng nghiên cứu phát triển\)/);

assert.equal(
  landUseWithSymbol('Dịch vụ - công cộng đô thị', 'Đất dịch vụ - công cộng đô thị'),
  'Đất dịch vụ - công cộng đô thị'
);
assert.equal(
  landUseWithSymbol('Nhóm nhà ở', 'OHT.A-21'),
  'Nhóm nhà ở · OHT.A-21'
);

const centerMeta = resolveLotCiteMeta({
  tenQH: 'QHC đô thị trung tâm Thừa Thiên Huế 1/10.000',
  slug: 'qhc_10000',
  catalogScheme: 'qhc-trung-tam',
  pickLevel: 'qhc10'
}, { schemes: [], soTay: [] });
assert.equal(centerMeta.planFullName, QHC2045.name);
assert.equal(centerMeta.decision, QHC25_CITE.decision);
assert.equal(centerMeta.decisionDate, QHC25_CITE.decisionDate);

const centerCite = buildLotCiteText({
  pickLevel: 'qhc10',
  projectFullName: centerMeta.planFullName,
  agency: centerMeta.agency || 'Thủ tướng Chính phủ',
  decision: centerMeta.decision,
  decisionDate: centerMeta.decisionDate,
  landUse: 'Đất thương mại dịch vụ'
});
assert.match(centerCite, /^Theo Quy hoạch chung đô thị Thừa Thiên Huế đến năm 2045/);
assert.doesNotMatch(centerCite, /trung tâm Thừa Thiên Huế 1\/10\.000/);
assert.match(centerCite, /108\/QĐ-TTg ngày 26\/01\/2024/);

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
const soItems = Array.isArray(soTay) ? soTay : soTay.items || [];
const hhSo = findSoTayRowForCite(soItems, { tenQH: 'QHC xã Hương Hữu', tenRutGon: 'Xã Hương Hữu' });
assert.equal(hhSo?.quyetDinh, '1955/QĐ-UBND');
assert.equal(hhSo?.ngay, '25/12/2023');
assert.match(expandSoTayPlanName(hhSo?.ten || ''), /^Quy hoạch chung xây dựng xã Hương Hữu/);
const hhMeta = resolveLotCiteMeta({
  tenQH: 'QHC xã Hương Hữu',
  slug: 'qhc-xa-huong-huu-cb7f4149',
  tenRutGon: 'Xã Hương Hữu',
  pickLevel: 'qhc10',
  catalogWards: ['Xã Nam Đông']
}, { schemes: [], soTay: soItems });
assert.equal(hhMeta.decision, '1955/QĐ-UBND');
assert.equal(hhMeta.decisionDate, '25/12/2023');
assert.equal(hhMeta.agency, 'UBND huyện Nam Đông');

const schemesDoc = JSON.parse(
  fs.readFileSync(new URL('../public/data/chuyen-nganh/schemes.json', import.meta.url), 'utf8')
);
const qhctMeta = resolveLotCiteMeta({
  tenQH: 'QHCT Dân Nam Giao và vùng phụ cận',
  slug: 'qhct-dan-nam-giao-va-vung-phu-can-a07164ce',
  pickLevel: 'qhct'
}, { schemes: schemesDoc.schemes || schemesDoc, soTay: soItems });
assert.match(qhctMeta.planFullName, /^Quy hoạch chi tiết/);
assert.doesNotMatch(qhctMeta.planFullName, /Quy hoạch chung xây dựng/);
assert.equal(qhctMeta.decisionDate, '2013-05-01');

const soRows = soItems.map((r) => ({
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
assert.match(mlTools, /resolveLotCiteMeta/);
assert.match(mlTools, /pickLevel: model\.pickLevel/);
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

// --- Hồi quy LỖI 2: lotSymbol với tên lô có nhiều "–" và mã bắt đầu bằng số ---
// Tên thật từ PMTiles QHPK TT Phong Điền – Phong Thu
assert.equal(
  lotSymbol('Đất cơ quan, trụ sở 1-CQ-10 – QHPK TT Phong Điền – Phong Thu #386', ''),
  '1-CQ-10',
  'lotSymbol: mã bắt đầu bằng số bị "–" ở giữa'
);
// Tên thật từ PMTiles QHPK Phong Hòa (2024)
assert.equal(
  lotSymbol('Đất sản xuất công nghiệp, kho bãi 6-CN-3 – QHPK Quy hoạch phân khu Khu vực Phong Hòa #157', ''),
  '6-CN-3',
  'lotSymbol: mã bắt đầu bằng số, nhiều từ "–"'
);
// Tên có mã chữ thông thường vẫn hoạt động
assert.equal(
  lotSymbol('Đất công cộng CXD.A-21 – QHPK Phong An (Định hướng thành lập phường) #42', ''),
  'CXD.A-21',
  'lotSymbol: mã chữ bình thường vẫn khớp sau sửa'
);
// Tên không có "#N" ở cuối không bị cắt sai
assert.equal(
  lotSymbol('Đất ở NC.A-05', ''),
  'NC.A-05',
  'lotSymbol: tên ngắn không có đuôi #N'
);

// --- Hồi quy LỖI 1: alias map phủ 24 đồ án đã biết ---
import { LOT_SCHEME_ALIAS } from '../public/js/lotSchemeAliasMap.js';
// Phong An
assert.equal(
  LOT_SCHEME_ALIAS['qhpk-phong-an-dinh-huong-thanh-lap-phuong-cc7a72ac'],
  'qhpk-khu-vuc-phong-an-dinh-huong-thanh-lap-phuong-51480bc3',
  'alias: Phong An'
);
// TT Phong Điền – Phong Thu
assert.equal(
  LOT_SCHEME_ALIAS['qhpk-tt-phong-dien-phong-thu-dinh-huong-thanh-lap-phuong-f058bfe9'],
  'qhpk-khu-vuc-trung-tam-phong-dien-phong-thu-dinh-huong-thanh-7f55a7d8',
  'alias: TT Phong Điền – Phong Thu'
);
// Điền Hải
assert.equal(
  LOT_SCHEME_ALIAS['qhpk-dien-hai-phong-hai-dinh-huong-thanh-lap-phuong-b21cbb69'],
  'qhpk-khu-vuc-dien-hai-phong-hai-dinh-huong-thanh-lap-phuong-e698365f',
  'alias: Điền Hải - Phong Hải'
);
// Phong Hòa (2024)
assert.equal(
  LOT_SCHEME_ALIAS['qhpk-quy-hoach-phan-khu-khu-vuc-phong-hoa-dinh-huong-thanh-l-2c3fe249'],
  'qhpk-quy-hoach-phan-khu-khu-vuc-phong-hoa-dinh-huong-thanh-l-8e72fc18',
  'alias: Phong Hòa (2024)'
);
assert.equal(
  LOT_SCHEME_ALIAS['qhpk-khu-phi-thue-quan-sg-cm-489d181a'],
  'qhpk-khu-phi-thue-quan-chan-may-86cf54e6',
  'alias SG-CM pilot -> Sài Gòn Chân Mây (2221/QĐ-UBND)'
);
assert.ok(Object.keys(LOT_SCHEME_ALIAS).length >= 25, 'alias map có ít nhất 25 mục');

console.log('test-lot-cite: ok');