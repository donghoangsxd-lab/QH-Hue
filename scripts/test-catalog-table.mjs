import assert from 'assert';
import { readFileSync } from 'fs';
import {
  catalogQueryStats, catalogYearOptions, NO_WARD_FILTER, yearRangeOf, dateRangeOf, catalogDateInputValue,
  planRowsFromCatalog, planRowsFromSoTay, schemePickOptions, investRowsFromItems, filterCatalogRows,
  pairStatsFromPlanRows, filterKeyFromMapLevel, rowsToCsv, catalogFilterOptions, catalogStatusStats,
  catalogWardLevelStats, catalogYearLevelStats, catalogWardFilterOptions,
  groupPlanRowsByLevel, sortPlanRowsByKeys, levelLabelOf, planYearOf, matchCatalogWard, resolvePlanWards,
  docsStatusOfCatalogProject, countDossierFiles, countDecisionStore, phaseLayerCountsOfCatalogProject, formatPhaseLayerLabel,
  mergeSoTayEdits, nextDccbId, newAdjustId, applySoTaySheetRows, sheetRowFromSoTayItem
} from '../public/js/catalogTableCore.js';
import { nameScore, areaScore, classifyPlanStatus, foldPlanName, matchSoTayToCatalog, zoneLetter, qdKey, mapIdOf, enrichCatalogWithSchemes } from '../public/js/soTayMatch.js';
import { WARD_NAMES } from '../public/js/facetStore.js';

assert.equal(filterKeyFromMapLevel('qhpk'), 'QHPK');
assert.equal(filterKeyFromMapLevel('qhct'), 'QHCT');
assert.equal(filterKeyFromMapLevel('qhc25'), 'QHC');
assert.equal(filterKeyFromMapLevel('urban'), '');

assert.ok(foldPlanName('QHPK phường Hương Hồ').includes('huong'));
assert.ok(foldPlanName('QHPKXD Các điểm du lịch phân tán thuộc KKT CM-LC').includes('chan'));
assert.ok(foldPlanName('QHPKXD Các điểm du lịch phân tán thuộc KKT CM-LC').includes('kinh'));
assert.ok(
  nameScore(
    'QHPKXD Các điểm du lịch phân tán thuộc KKT CM-LC',
    'QHPK Các điểm du lịch phân tán thuộc khu Kinh tế Chân Mây Lăng Cô'
  ) >= 0.99
);
assert.equal(mapIdOf('http://gissonganh.hue.gov.vn/geditor.aspx?mapid=22827'), 22827);
assert.ok(foldPlanName('QHPK Khu A - ĐTM An Vân Dương').split(' ').includes('a'));
assert.equal(zoneLetter('Điều chỉnh QHPK Khu B - Đô thị mới An Vân Dương'), 'b');
assert.equal(zoneLetter('QHPK Khu A - ĐTM An Vân Dương'), 'a');
assert.equal(
  nameScore('Điều chỉnh QHPK Khu A - Đô thị mới An Vân Dương', 'QHPK Khu B - ĐTM An Vân Dương'),
  0
);
assert.ok(
  nameScore('Điều chỉnh QHPK Khu A - Đô thị mới An Vân Dương', 'QHPK Khu A - ĐTM An Vân Dương') > 0.7
);
assert.ok(nameScore('QHPK phường Hương Hồ', 'QHPK phường Hương Hồ') >= 0.99);
assert.ok(nameScore('QHCTXD (tỷ lệ 1/2000) Đàn Nam Giao', 'QHCT Đàn Nam Giao và vùng phụ cận') >= 0.55);
assert.equal(areaScore(170, 170), 1);
assert.ok(areaScore(170, 200) < 1);

const sheet = [
  {
    ma: 'TH.B.001',
    ten: 'QHCTXD (tỷ lệ 1/2000) Đàn Nam Giao và vùng phụ cận',
    cap: 'QHPK',
    dvhc: 'Quận Thuận Hóa',
    dienTichHa: 170,
    dienTichText: '170,00',
    danSo: '5.000',
    quyetDinh: '23/QĐ-UBND',
    ngay: '18/11/2013',
    coQuan: 'UBND tỉnh',
    linkGis: 'http://example',
    soDccb: 1,
    children: [
      {
        id: 'TH.B.001.01',
        loaiDong: 'dccb',
        ten: 'ĐCCB khu đất dự án LK8,9',
        quyetDinh: '3314/QĐ-UBND',
        ngay: '23/12/2016',
        coQuan: 'UBND tỉnh',
        dienTichText: '',
        danSo: ''
      }
    ]
  },
  {
    ma: 'TH.B.099',
    ten: 'QHPK khu vực chưa lên bản đồ XYZ',
    cap: 'QHPK',
    dvhc: 'Quận Thuận Hóa',
    dienTichHa: 12,
    dienTichText: '12,00',
    quyetDinh: '1/QĐ',
    ngay: '04/06/2024',
    linkGis: '',
    soDccb: 0
  },
  {
    ma: 'TH.A.001',
    ten: 'QHC thử nhóm A',
    cap: 'QHC',
    dvhc: 'Phường An Cựu',
    dienTichHa: 50,
    dienTichText: '50,00',
    quyetDinh: '2/QĐ',
    ngay: '01/01/2020',
    linkGis: '',
    soDccb: 0
  }
];
const catalog = [
  {
    tenQH: 'QHCT Đàn Nam Giao và vùng phụ cận',
    wards: ['Phường Thuận Hóa'],
    boundary: { type: 'Polygon', coordinates: [[[0, 0], [1, 0], [1, 1], [0, 0]]] },
    decision: { name: '23/QĐ-UBND' }
  },
  {
    tenQH: 'QHPK chỉ trên bản đồ ABC',
    wards: ['Phường An Cựu'],
    boundary: null,
    legacy: true
  },
  {
    tenQH: 'QHPK Khu vực An Cựu',
    wards: ['Phường An Cựu'],
    boundary: { type: 'Polygon', coordinates: [[[2, 2], [3, 2], [3, 3], [2, 2]]] }
  }
];

const merged = planRowsFromSoTay(sheet, catalog, {
  areaHaOf: (p) => (p.tenQH.includes('Nam Giao') ? 170 : null)
});
assert.ok(merged.length >= 3);
const nam = merged.find((r) => r.maDoAn === 'TH.B.001');
assert.ok(nam);
assert.equal(nam.status, 'du');
assert.ok(nam.hasBoundary);
const missingMap = merged.find((r) => r.maDoAn === 'TH.B.099');
assert.equal(missingMap.status, 'chi_so_tay');
const orphan = merged.find((r) => /ABC/.test(r.name));
assert.ok(orphan);
assert.equal(orphan.status, 'chi_ban_do');

const picks = schemePickOptions(sheet, catalog, {
  areaHaOf: (p) => (p.tenQH.includes('Nam Giao') ? 170 : null)
});
assert.ok(picks.some((o) => o.value === 'QHCT Đàn Nam Giao và vùng phụ cận'));
const onlySheet = picks.find((o) => /XYZ/.test(o.label) || /XYZ/.test(o.value));
assert.ok(onlySheet, 'đồ án chỉ sổ tay phải có trong droplist Bổ sung');
assert.match(onlySheet.note, /chưa có trên bản đồ/);
assert.ok(picks.some((o) => /ABC/.test(o.value) && /ngoài sổ tay/.test(o.note || '')));
const sheetOnlyCat = schemePickOptions([], [{ tenQH: 'QHPK chỉ sheet', sheetOnly: true }]);
assert.equal(sheetOnlyCat.length, 1);
assert.equal(sheetOnlyCat[0].value, 'QHPK chỉ sheet');
assert.match(sheetOnlyCat[0].note, /chưa có ranh/);

const thieu = classifyPlanStatus(sheet[0], { project: catalog[0] }, false);
assert.equal(thieu.status, 'thieu');

const plans = planRowsFromCatalog([
  { tenQH: 'QHPK khu A', wards: ['Thuận Hóa'], boundary: { type: 'Polygon', coordinates: [] }, decision: { name: 'QĐ 1' } },
  { tenQH: 'QHCT lô B', wards: ['An Cựu'], boundary: null, legacy: true }
]);
assert.equal(plans.length, 2);
assert.equal(filterCatalogRows(plans, { level: 'QHPK' }).length, 1);
assert.ok(filterCatalogRows(merged, { status: 'chi_so_tay' }).length >= 1);
assert.equal(missingMap.status, 'chi_so_tay');

const invest = investRowsFromItems([
  { id: 'a', title: 'NMĐ 50MW Phong Điền', sheet: { 'Địa điểm': 'Phường Đúc', 'Lĩnh vực': 'Du lịch' }, hasBoundary: true, areaText: '12 ha', dtGroup: 'nangluong' },
  { id: 'b', title: 'Dự án Y', sheet: null, hasBoundary: false, sheetOnly: true, areaText: '', dtGroup: 'khac' }
]);
assert.equal(invest.length, 2);
assert.equal(filterCatalogRows(invest, { level: 'nangluong' }).length, 1);
assert.equal(invest.find(r => r.id === 'a')?.scale, '50 MW');
assert.equal(invest.find(r => r.id === 'a')?.areaText, '12 ha');
assert.equal(invest.find(r => r.id === 'b')?.scale, '—');

const csv = rowsToCsv(filterCatalogRows(merged, {}), 'plan');
assert.match(csv, /Tên quy hoạch/);
assert.match(csv, /Cấp độ/);
assert.match(csv, /Phường \/ xã/);
assert.match(csv, /Văn bản/);
assert.match(csv, /Dữ liệu/);
assert.doesNotMatch(csv, /Trạng thái/);
assert.doesNotMatch(csv.split('\n')[0], /Ranh/);
assert.match(csv, /Đàn Nam Giao/);
assert.match(csv, /Phường Thuận Hóa/);
assert.match(csv, /QHPK 1\/2\.000|QHC 1\/10\.000|QHCT 1\/500/);
assert.ok(nam.hasBoundary === true);
assert.ok(Number(nam.layerCount) >= 1);
assert.equal(levelLabelOf('QHC'), 'QHC 1/10.000');
assert.equal(levelLabelOf('QHPK'), 'QHPK 1/2.000');
assert.equal(levelLabelOf('QHCT'), 'QHCT 1/500');
assert.equal(formatPhaseLayerLabel(0, 3), '--/03');
assert.equal(docsStatusOfCatalogProject({ decision: { slug: 'a' }, docs: [{ id: '1', role: 'quy-dinh' }] }).label, 'QĐ/--/QL');
assert.equal(phaseLayerCountsOfCatalogProject({
  boundary: {}, lands: 2, nets: { 'ht-giao-thong': 1, 'qh-cap-nuoc': 2 }
}).ht, 1);

const sortedByName = sortPlanRowsByKeys(merged, [{ key: 'name' }, { key: 'level' }]);
assert.ok(sortedByName.length >= 2);
const namSorted = sortedByName.find((r) => r.maDoAn === 'TH.B.001');
assert.ok(namSorted);
assert.equal(namSorted.children?.[0]?.id, 'TH.B.001.01');
const byWardThenLevel = sortPlanRowsByKeys(merged, [{ key: 'ward' }, { key: 'level' }]);
assert.ok(byWardThenLevel.every((r) => !Array.isArray(r.children) || r.children.every((c) => typeof c === 'object')));
const byArea = sortPlanRowsByKeys([
  { name: 'a', areaHa: 10, maDoAn: 'A' },
  { name: 'b', areaHa: 50, maDoAn: 'B' },
  { name: 'c', areaHa: null, maDoAn: 'C' }
], [{ key: 'area' }]);
assert.equal(byArea[0].maDoAn, 'B');
assert.equal(byArea[1].maDoAn, 'A');
assert.equal(byArea[2].maDoAn, 'C');

const stats = catalogStatusStats(merged);
assert.ok(stats.total >= 3);
assert.ok(stats.byStatus.du >= 1);

assert.equal(matchCatalogWard('Phường An Cựu'), 'Phường An Cựu');
assert.equal(matchCatalogWard('An Cựu'), 'Phường An Cựu');
assert.ok(resolvePlanWards({ ten: 'QHPK phường Kim Long' }, null).includes('Phường Kim Long'));
assert.ok(nam.wards.includes('Phường Thuận Hóa'));

const wardStats = catalogWardLevelStats(merged);
assert.equal(wardStats.labels.length, WARD_NAMES.length);
assert.equal(wardStats.qhc.length, WARD_NAMES.length);
const iThuan = WARD_NAMES.indexOf('Phường Thuận Hóa');
const iAnCuu = WARD_NAMES.indexOf('Phường An Cựu');
assert.ok(iThuan >= 0 && iAnCuu >= 0);
assert.ok(wardStats.qhpk[iThuan] >= 1);
assert.ok(wardStats.qhpk[iAnCuu] + wardStats.qhct[iAnCuu] + wardStats.qhc[iAnCuu] >= 1);

assert.ok(catalogFilterOptions('plan').some(o => o.value === 'QHPK'));
assert.ok(catalogFilterOptions('invest').some(o => o.value === 'nangluong'));
assert.ok(catalogFilterOptions('invest').some(o => o.value === 'htkt_khac'));
assert.equal(planYearOf('18/11/2013'), 2013);
assert.equal(nam.year, 2013);
assert.equal(nam.quyetDinh, '23/QĐ-UBND');
assert.equal(nam.ngay, '18/11/2013');
assert.equal(nam.coQuan, 'UBND tỉnh');
assert.equal(nam.danSo, '5.000');
assert.equal(nam.children.length, 1);
assert.equal(nam.children[0].quyetDinh, '3314/QĐ-UBND');
assert.match(rowsToCsv([nam], 'plan'), /3314\/QĐ-UBND/);
assert.ok(filterCatalogRows(merged, { query: 'LK8' }).some((r) => r.maDoAn === 'TH.B.001'));

const yearStats = catalogYearLevelStats(merged);
assert.ok(yearStats.labels.includes('2013'));
assert.ok(yearStats.qhpk[yearStats.labels.indexOf('2013')] >= 1);

assert.ok(catalogWardFilterOptions().some(o => o.value === 'Phường An Cựu'));
assert.equal(filterCatalogRows(merged, { ward: 'Phường Thuận Hóa' }).length >= 1, true);

const grouped = groupPlanRowsByLevel(merged);
assert.equal(grouped[0].type, 'group');
assert.equal(grouped[0].label, 'A. QHC');
assert.ok(grouped.some(g => g.type === 'group' && g.label === 'B. QHPK'));

const linkAdjId = newAdjustId();
assert.match(linkAdjId, /^[a-f0-9]{16}$/);
const mergedEdits = mergeSoTayEdits(sheet, {
  projects: [{ ma: 'ZZ.B.001', ten: 'QHPK thử admin', cap: 'QHPK', quyetDinh: '1/QĐ', ngay: '01/01/2024', coQuan: 'UBND tỉnh', children: [] }],
  dccb: [{
    ma: 'TH.B.001',
    child: {
      id: nextDccbId('TH.B.001', nam.children),
      loaiDong: 'dccb',
      ten: 'ĐCCB thử',
      quyetDinh: '2/QĐ',
      ngay: '02/02/2024',
      coQuan: 'UBND tỉnh',
      adjustId: linkAdjId
    }
  }],
  links: [{ ma: 'TH.A.001', tenQH: 'QHPK Khu vực An Cựu' }],
  patches: [{
    ma: 'TH.A.001',
    ten: 'QHC thử nhóm A (đã sửa)',
    dvhc: 'Phường An Đông',
    quyetDinh: '99/QĐ-UBND',
    dienTichHa: 55,
    dienTichText: '55,00',
    danSo: '9.000'
  }]
});
assert.ok(mergedEdits.some((r) => r.ma === 'ZZ.B.001'));
const dccbChild = mergedEdits.find((r) => r.ma === 'TH.B.001').children.find((c) => /ĐCCB thử/.test(c.ten));
assert.ok(dccbChild);
assert.equal(dccbChild.adjustId, linkAdjId);
assert.equal(mergedEdits.find((r) => r.ma === 'TH.A.001').mapTenQH, 'QHPK Khu vực An Cựu');
// Cập nhật cùng adjustId không nhân đôi hàng ĐCCB.
const remapped = mergeSoTayEdits(mergedEdits, {
  projects: [],
  dccb: [{
    ma: 'TH.B.001',
    child: {
      id: dccbChild.id,
      loaiDong: 'dccb',
      ten: 'ĐCCB thử (đổi tên)',
      quyetDinh: '3/QĐ',
      ngay: '03/03/2024',
      coQuan: 'UBND tỉnh',
      adjustId: linkAdjId
    }
  }],
  links: [],
  patches: []
});
const sameAdj = remapped.find((r) => r.ma === 'TH.B.001').children.filter((c) => c.adjustId === linkAdjId);
assert.equal(sameAdj.length, 1);
assert.equal(sameAdj[0].ten, 'ĐCCB thử (đổi tên)');
const patched = mergedEdits.find((r) => r.ma === 'TH.A.001');
assert.equal(patched.ten, 'QHC thử nhóm A (đã sửa)');
assert.equal(patched.dvhc, 'Phường An Đông');
assert.equal(patched.quyetDinh, '99/QĐ-UBND');
assert.equal(patched.dienTichHa, 55);
assert.equal(patched.danSo, '9.000');

const forced = matchSoTayToCatalog(
  [{ ma: 'TH.A.001', ten: 'Tên lệch hoàn toàn', cap: 'QHPK', mapTenQH: 'QHPK Khu vực An Cựu' }],
  catalog
);
assert.equal(forced.matches.get('TH.A.001')?.project?.tenQH, 'QHPK Khu vực An Cựu');
assert.equal(forced.matches.get('TH.A.001')?.forced, true);

const avd = matchSoTayToCatalog(
  [
    { ma: 'TH.B.019', ten: 'Điều chỉnh QHPK Khu A - Đô thị mới An Vân Dương', cap: 'QHPK' },
    { ma: 'TH.B.020', ten: 'Điều chỉnh QHPK Khu B - Đô thị mới An Vân Dương', cap: 'QHPK' },
    { ma: 'TH.B.021', ten: 'Điều chỉnh QHPK Khu C - Đô thị mới An Vân Dương', cap: 'QHPK' }
  ],
  [
    { tenQH: 'QHPK Khu A - ĐTM An Vân Dương' },
    { tenQH: 'QHPK Khu B - ĐTM An Vân Dương' },
    { tenQH: 'QHPK Khu C - ĐTM An Vân Dương (2024)' }
  ]
);
assert.equal(avd.matches.get('TH.B.019')?.project?.tenQH, 'QHPK Khu A - ĐTM An Vân Dương');
assert.equal(avd.matches.get('TH.B.020')?.project?.tenQH, 'QHPK Khu B - ĐTM An Vân Dương');
assert.equal(avd.matches.get('TH.B.021')?.project?.tenQH, 'QHPK Khu C - ĐTM An Vân Dương (2024)');

assert.equal(qdKey('432/QĐ-UBND'), '432');
const byQd = matchSoTayToCatalog(
  [{ ma: 'TH.B.019', ten: 'Tên lệch Khu A', cap: 'QHPK', quyetDinh: '432/QĐ-UBND' }],
  [{ tenQH: 'QHPK Khu A - ĐTM An Vân Dương', quyetDinh: '432/QĐ-UBND' }]
);
assert.equal(byQd.matches.get('TH.B.019')?.qd, true);
assert.equal(byQd.matches.get('TH.B.019')?.project?.tenQH, 'QHPK Khu A - ĐTM An Vân Dương');

const byMap = matchSoTayToCatalog(
  [{
    ma: 'PL.B.014',
    ten: 'QHPKXD Các điểm du lịch phân tán thuộc KKT CM-LC',
    cap: 'QHPK',
    quyetDinh: '2143/QĐ-UBND',
    linkGis: 'http://gissonganh.hue.gov.vn/geditor.aspx?mapid=22827'
  }],
  [{
    tenQH: 'QHPK Các điểm du lịch phân tán thuộc khu Kinh tế Chân Mây Lăng Cô',
    level: 'QHPK',
    mapid: 22827,
    boundary: { type: 'Point', coordinates: [0, 0] }
  }]
);
assert.equal(byMap.matches.get('PL.B.014')?.mapid, true);
assert.equal(
  byMap.matches.get('PL.B.014')?.project?.tenQH,
  'QHPK Các điểm du lịch phân tán thuộc khu Kinh tế Chân Mây Lăng Cô'
);

assert.ok(foldPlanName('QHPKXD KCN La Sơn').includes('cong'));
assert.ok(
  nameScore('QHPKXD KCN La Sơn', 'QHPK Khu công nghiệp La Sơn') >= 0.99
);
assert.ok(
  nameScore(
    'Điều chỉnh QHPK Khu trung tâm Văn hóa phía Tây Nam TP Huế',
    'QHPK TT Văn hóa Tây Nam'
  ) >= 0.55
);
const liveNoMapid = enrichCatalogWithSchemes(
  [{ tenQH: 'QHPK Đô thị Bắc Hương Long (2025)', slug: 'qhpk-khu-do-thi-phia-bac-phuong-huong-long-phuong-an-hoa-phu-e3db3e41' }],
  [{ slug: 'qhpk-khu-do-thi-phia-bac-phuong-huong-long-phuong-an-hoa-phu-e3db3e41', name: 'QHPK Đô thị Bắc Hương Long (2025)', mapid: 23929, decision: '2022/QĐ-UBND' }]
);
assert.equal(liveNoMapid[0].mapid, 23929);
assert.equal(liveNoMapid[0].quyetDinh, '2022/QĐ-UBND');
const three = matchSoTayToCatalog(
  [
    { ma: 'PX.B.011', ten: 'QHPK Khu đô thị phía Bắc (Hương Long, Kim Long, An Hòa)', cap: 'QHPK', quyetDinh: '2022/QĐ-UBND', linkGis: 'http://gissonganh.hue.gov.vn/geditor.aspx?mapid=23929' },
    { ma: 'PL.B.016', ten: 'QHPKXD KCN La Sơn', cap: 'QHPK', quyetDinh: '2806/QĐ-UBND', linkGis: 'https://gissonganh.hue.gov.vn/geditor.aspx?mapid=23943' },
    { ma: 'TH.B.003', ten: 'Điều chỉnh QHPK Khu trung tâm Văn hóa phía Tây Nam TP Huế', cap: 'QHPK', quyetDinh: '2454/QĐ-UBND', linkGis: 'https://gissonganh.hue.gov.vn/geditor.aspx?mapid=19550' }
  ],
  enrichCatalogWithSchemes(
    [
      { tenQH: 'QHPK Đô thị Bắc Hương Long (2025)', slug: 'qhpk-khu-do-thi-phia-bac-phuong-huong-long-phuong-an-hoa-phu-e3db3e41', boundary: { type: 'Point', coordinates: [0, 0] } },
      { tenQH: 'QHPK Khu công nghiệp La Sơn', slug: 'qhpk-khu-cong-nghiep-la-son-ac1fa391', boundary: { type: 'Point', coordinates: [0, 0] } },
      { tenQH: 'QHPK TT Văn hóa Tây Nam', slug: '2-dieu-chinh-quy-hoach-phan-khu-trung-tam-van-hoa-tay-nam-86b103c6', boundary: { type: 'Point', coordinates: [0, 0] } }
    ],
    [
      { slug: 'qhpk-khu-do-thi-phia-bac-phuong-huong-long-phuong-an-hoa-phu-e3db3e41', name: 'QHPK Đô thị Bắc Hương Long (2025)', mapid: 23929, decision: '2022/QĐ-UBND' },
      { slug: 'qhpk-khu-cong-nghiep-la-son-ac1fa391', name: 'QHPK Khu công nghiệp La Sơn', mapid: 23943, decision: '2806/QĐ-UBND' },
      { slug: '2-dieu-chinh-quy-hoach-phan-khu-trung-tam-van-hoa-tay-nam-86b103c6', name: 'QHPK TT Văn hóa Tây Nam', mapid: 19550, decision: '2454/QĐ-UBND' }
    ]
  )
);
assert.equal(three.matches.get('PX.B.011')?.project?.tenQH, 'QHPK Đô thị Bắc Hương Long (2025)');
assert.equal(three.matches.get('PL.B.016')?.project?.tenQH, 'QHPK Khu công nghiệp La Sơn');
assert.equal(three.matches.get('TH.B.003')?.project?.tenQH, 'QHPK TT Văn hóa Tây Nam');

const dual = matchSoTayToCatalog(
  [{
    ma: 'TH.A.012',
    ten: 'Quy hoạch chung đô thị Thừa Thiên Huế đến năm 2045, tầm nhìn đến năm 2065',
    cap: 'QHC',
    quyetDinh: '108/QĐ-TTg',
    mapTenQH: 'QHC đô thị Thừa Thiên Huế 1/25.000',
    mapTenQHs: [
      'QHC đô thị Thừa Thiên Huế 1/25.000',
      'QHC đô thị trung tâm Thừa Thiên Huế 1/10.000'
    ]
  }],
  [
    { tenQH: 'QHC đô thị Thừa Thiên Huế 1/25.000', level: 'QHC', boundary: { type: 'Point', coordinates: [0, 0] } },
    { tenQH: 'QHC đô thị trung tâm Thừa Thiên Huế 1/10.000', level: 'QHC', boundary: { type: 'Point', coordinates: [0, 0] } }
  ]
);
assert.equal(dual.matches.get('TH.A.012')?.forced, true);
assert.equal(dual.orphans.length, 0);

const gisAdopt = matchSoTayToCatalog(
  [
    { ma: 'TH.C.132', ten: 'QHCT Trồng rừng ngập mặn Rú Chá', cap: 'QHCT', mapTenQH: 'QHCT Trồng rừng ngập mặn Rú Chá' },
    { ma: 'TH.C.133', ten: 'QHCT Khu dịch vụ bãi tắm Thuận An', cap: 'QHCT', mapTenQH: 'QHCT Khu dịch vụ bãi tắm Thuận An' }
  ],
  [
    { tenQH: 'QHCT Trồng rừng ngập mặn Rú Chá', level: 'QHCT', boundary: { type: 'Point', coordinates: [0, 0] } },
    { tenQH: 'QHCT Khu dịch vụ bãi tắm Thuận An', level: 'QHCT', boundary: { type: 'Point', coordinates: [0, 0] } }
  ]
);
assert.equal(gisAdopt.matches.get('TH.C.132')?.forced, true);
assert.equal(gisAdopt.matches.get('TH.C.133')?.forced, true);

const liveOrphans = matchSoTayToCatalog(
  [
    {
      ma: 'PD.B.007',
      ten: 'QHPKXD Trung tâm Bảo tồn tài nguyên thiên nhiên Việt Nam',
      cap: 'QHPK',
      mapTenQH: 'QHPK Bảo tàng thiên nhiên Phong Điền'
    },
    {
      ma: 'HTh.C.029',
      ten: 'QHCT Khu đô thị sinh thái tại phường Thanh Thủy',
      cap: 'QHCT',
      mapTenQH: 'QHCT Khu đô thị sinh thái Thanh Thủy',
      mapTenQHs: [
        'QHCT Khu đô thị sinh thái Thanh Thủy',
        'QHCT Khu đô thị sinh thái Thủy Thanh'
      ]
    },
    {
      ma: 'TH.C.098',
      ten: 'QHCT Khu đất TM2, OTM2, OTM4 và BT (Khu A – AVD)',
      cap: 'QHCT',
      quyetDinh: '1903/QĐ-UBND',
      dienTichHa: 16.41,
      mapTenQH: 'QHCT Khu đô thị Phú Mỹ An'
    },
    {
      ma: 'PL.B.007',
      ten: 'QHPKXD Khu phi thuế quan Chân Mây',
      cap: 'QHPK',
      mapTenQH: 'QHPK Khu phi thuế quan (2021)',
      mapTenQHs: [
        'QHPK Khu phi thuế quan (2021)',
        'QHPK Khu phi thue quan SG-CM'
      ]
    }
  ],
  [
    { tenQH: 'QHPK Bảo tàng thiên nhiên Phong Điền', level: 'QHPK', boundary: { type: 'Point', coordinates: [0, 0] } },
    { tenQH: 'QHCT Khu đô thị sinh thái Thanh Thủy', level: 'QHCT', boundary: { type: 'Point', coordinates: [0, 0] } },
    { tenQH: 'QHCT Khu đô thị sinh thái Thủy Thanh', level: 'QHCT', boundary: { type: 'Point', coordinates: [0, 0] } },
    { tenQH: 'QHCT Khu đô thị Phú Mỹ An', level: 'QHCT', boundary: { type: 'Point', coordinates: [0, 0] } },
    { tenQH: 'QHPK Khu phi thuế quan (2021)', level: 'QHPK', boundary: { type: 'Point', coordinates: [0, 0] } },
    { tenQH: 'QHPK Khu phi thue quan SG-CM', level: 'QHPK', boundary: { type: 'Point', coordinates: [0, 0] } }
  ]
);
assert.equal(liveOrphans.orphans.length, 0);
assert.equal(liveOrphans.matches.get('TH.C.098')?.project?.tenQH, 'QHCT Khu đô thị Phú Mỹ An');
assert.equal(liveOrphans.matches.get('HTh.C.029')?.forced, true);
assert.equal(liveOrphans.matches.get('PL.B.007')?.forced, true);

const pairDemo = pairStatsFromPlanRows([
  { status: 'du', matched: true, hasBoundary: true },
  { status: 'thieu', matched: true, hasBoundary: true },
  { status: 'chi_so_tay', matched: false, hasBoundary: false },
  { status: 'chi_ban_do', matched: false, hasBoundary: true }
]);
assert.equal(pairDemo.paired, 2);
assert.equal(pairDemo.sheetUnpaired, 1);
assert.equal(pairDemo.mapUnpaired, 1);

// Ghi ngược chi_ban_do: thêm mã mới + mapTenQH → không còn orphan «ABC».
const adoptEdits = mergeSoTayEdits(sheet, {
  projects: [{
    ma: 'ZZ.ABC.01',
    ten: 'QHPK chỉ trên bản đồ ABC',
    cap: 'QHPK',
    sheetNguon: 'admin',
    ghiChu: 'Thêm bởi admin (từ bản đồ)',
    children: []
  }],
  links: [{ ma: 'ZZ.ABC.01', tenQH: 'QHPK chỉ trên bản đồ ABC' }],
  dccb: [],
  patches: []
});
const afterAdopt = planRowsFromSoTay(adoptEdits, catalog);
assert.ok(afterAdopt.some((r) => r.maDoAn === 'ZZ.ABC.01' && r.matched));
assert.ok(!afterAdopt.some((r) => r.status === 'chi_ban_do' && /ABC/.test(r.name || r.fullName || '')));

const { catalogLinkLevelTab, diffLinkFields, buildLinkPatch } = await import('../public/js/catalogLinkCore.js');
assert.equal(catalogLinkLevelTab('QHC'), 'qhc10');
assert.equal(catalogLinkLevelTab('QHPK'), 'qhpk');
assert.equal(catalogLinkLevelTab('QHCT'), 'qhct');

const diffs = diffLinkFields(
  { ten: 'Dieu chinh QHPK Khu A', dienTichHa: 380, danSo: '18.000' },
  'QHPK Khu A An Van Duong',
  { full: 'QHPK Khu A An Van Duong', areaHa: 400, danSo: '' }
);
assert.ok(diffs.some((f) => f.key === 'ten'));
assert.ok(diffs.some((f) => f.key === 'dienTich'));
assert.ok(!diffs.some((f) => f.key === 'danSo')); // map trống → không ép resolve dân số

const patch = buildLinkPatch(
  'TH.B.019',
  { ten: 'Dieu chinh QHPK Khu A', dienTichHa: 380, danSo: '18.000', quyetDinh: '1/QĐ', dvhc: 'Phường An Đông' },
  'QHPK Khu A An Van Duong',
  { full: 'QHPK Khu A An Van Duong', areaHa: 400 },
  { ten: 'sheet', dienTich: 'map' }
);
assert.equal(patch.ten, 'Dieu chinh QHPK Khu A');
assert.equal(patch.dienTichHa, 400);
assert.equal(patch.danSo, '18.000');

const { displayNameForTenQH, decisionYearForTenQH, rebuildSoTayDisplayFromPlanRows } = await import('../public/js/soTayDisplay.js');
rebuildSoTayDisplayFromPlanRows([
  {
    hasBoundary: true,
    zoomKey: 'QHPK Khu A An Van Duong',
    name: 'Điều chỉnh QHPK Khu A - Đô thị mới An Vân Dương',
    year: 2017,
    slug: 'qhpk-khu-a'
  }
]);
assert.equal(
  displayNameForTenQH('QHPK Khu A An Van Duong'),
  'Điều chỉnh QHPK Khu A - Đô thị mới An Vân Dương'
);
const { withLevelPrefix } = await import('../public/js/projectNames.js');
assert.equal(
  withLevelPrefix('QHPK', 'Điều chỉnh QHPK Khu A - Đô thị mới An Vân Dương'),
  'QHPK Điều chỉnh Khu A - Đô thị mới An Vân Dương'
);
assert.equal(withLevelPrefix('QHPK', 'QHPK Khu D - An Vân Dương (2025)'), 'QHPK Khu D - An Vân Dương (2025)');
assert.equal(withLevelPrefix('QHPK', 'phường Kim Long'), 'QHPK phường Kim Long');
assert.equal(decisionYearForTenQH('QHPK Khu A An Van Duong'), 2017);
assert.equal(decisionYearForTenQH('qhpk-khu-a'), 2017);

// Hết hiệu lực: patch hieuLuc false → hàng archived; schemeValidity nhận diện theo zoomKey/slug.
const expiredEdits = mergeSoTayEdits(sheet, {
  projects: [],
  links: [],
  dccb: [],
  patches: [{
    ma: 'TH.B.001',
    hieuLuc: false,
    hetHieuLucAt: '2026-03-24T00:00:00.000Z',
    hetHieuLucBy: 'admin@example.com'
  }]
});
const expiredRows = planRowsFromSoTay(expiredEdits, catalog, {
  areaHaOf: (p) => (p.tenQH.includes('Nam Giao') ? 170 : null)
});
const expiredNam = expiredRows.find((r) => r.maDoAn === 'TH.B.001');
assert.ok(expiredNam);
assert.equal(expiredNam.hieuLuc, false);
assert.equal(expiredNam.archived, true);
assert.ok(expiredNam.hetHieuLucAt);
const activeOnly = expiredRows.filter((r) => r.hieuLuc !== false);
const expiredOnly = expiredRows.filter((r) => r.hieuLuc === false);
assert.ok(activeOnly.every((r) => r.maDoAn !== 'TH.B.001'));
assert.ok(expiredOnly.some((r) => r.maDoAn === 'TH.B.001'));

const {
  rebuildValidityFromPlanRows, isSchemeArchived, archivedSchemeCount
} = await import('../public/js/schemeValidity.js');
rebuildValidityFromPlanRows(expiredRows);
assert.equal(isSchemeArchived(expiredNam.zoomKey || expiredNam.fullName), true);
assert.ok(archivedSchemeCount() >= 1);
rebuildValidityFromPlanRows(expiredRows.map((r) => ({ ...r, hieuLuc: true })));
assert.equal(isSchemeArchived(expiredNam.zoomKey || expiredNam.fullName), false);

const sheetBase = [
  { ma: 'TH.B.001', ten: 'Cu', cap: 'QHPK', children: [{ id: 'c1', ten: 'ĐCCB' }], dienTichHa: 10, dienTichText: '10', danSo: '1' },
  { ma: 'TH.B.002', ten: 'Hai', cap: 'QHCT', children: [] }
];
const sheetMerged = applySoTaySheetRows(sheetBase, [
  { rowId: 'TH.B.002', ten: 'Hai moi', dayDu: false },
  { rowId: 'WEB.A.001', ten: 'Them tu sheet', cap: 'QHC 1/10.000', dayDu: true, phuong: 'Phường Phú Xuân', dienTich: '', danSo: '' }
]);
assert.equal(sheetMerged[0].ten, 'Cu');
assert.equal(sheetMerged[0].children[0].ten, 'ĐCCB');
assert.equal(sheetMerged[1].ten, 'Hai moi');
assert.equal(sheetMerged[1].cap, 'QHCT');
assert.equal(sheetMerged[2].ma, 'WEB.A.001');
assert.equal(sheetMerged[2].cap, 'QHC');
assert.equal(sheetMerged[2].phuongSheet, 'Phường Phú Xuân');
const cleared = applySoTaySheetRows(sheetBase, [{
  rowId: 'TH.B.001', ten: 'Cu', cap: 'QHPK', phuong: '', quyetDinh: '', ngay: '', capPheDuyet: '', dienTich: '', danSo: '9', dayDu: true
}]);
assert.equal(cleared[0].danSo, '9');
assert.equal(cleared[0].dienTichHa, null);
assert.equal(cleared[0].children.length, 1);
const kept = applySoTaySheetRows(sheetBase, [{ rowId: 'TH.B.001', ten: '', danSo: '4', dayDu: false }]);
assert.equal(kept[0].ten, 'Cu');
assert.equal(kept[0].danSo, '4');
const payload = sheetRowFromSoTayItem(sheetBase[0], { danSo: '8' });
assert.equal(payload.rowId, 'TH.B.001');
assert.equal(payload.ma, 'TH.B.001');
assert.equal(payload.danSo, '8');
assert.equal(payload.dayDu, true);
const shown = planRowsFromSoTay(sheetMerged, [], {});
const added = shown.find((r) => r.maDoAn === 'WEB.A.001');
assert.equal(added.ward, 'Phường Phú Xuân');

assert.deepEqual(countDossierFiles([
  { decision: { at: 1, slug: 'a', name: 'qd.pdf' }, docs: [{ id: 'tm1', role: 'thuyet-minh', at: 2 }] },
  { decision: { slug: 'chua-file' } },
  { docs: [{ id: 'ql1', role: 'quy-dinh', at: 3 }, { id: 'bo', role: 'quy-dinh' }] }
]), { qd: 1, ql: 1, tm: 1 });
const decisionStore = {
  items: {
    'Do an A': {
      at: 1, slug: 'a', name: 'qd.pdf', kind: 'pdf',
      docs: [{ id: 'qlA', role: 'quy-dinh', at: 2 }, { id: 'tmA', role: 'thuyet-minh', at: 3 }]
    },
    'Do an B': { at: 4, slug: 'b', url: 'https://example.test/qd', name: 'link', kind: 'link' },
    'lop:qhc-2045': { slug: 'lop-qhc-2045', docs: [{ id: 'qlL', role: 'quy-dinh', at: 5 }] }
  }
};
assert.deepEqual(countDecisionStore(decisionStore, ['qhc-2045', 'do-thi-hien-trang']), { qd: 4, ql: 2, tm: 1 });
assert.deepEqual(countDecisionStore({
  items: { 'lop:qhc-2045': { at: 9, kind: 'pdf', slug: 'x', name: 'thay.pdf' } }
}, ['qhc-2045']), { qd: 1, ql: 0, tm: 0 });
assert.equal(countDecisionStore(null), null);
// Bộ lọc khoảng năm, chưa gán phường và dải thống kê (bảng B).
const yr = [
  { id: 'p1', source: 'plan', maDoAn: 'X.1', name: 'A', level: 'QHPK', status: 'du', wards: ['Phường Thuận Hóa'], ward: 'Phường Thuận Hóa', year: 2025,
    children: [
      { ngay: '10/03/2026', loaiDong: 'dccb' },
      { ngay: '05/06/2026', loaiDong: 'dccb' },
      { ngay: '01/02/2026', loaiDong: 'dinh_chinh' }
    ] },
  { id: 'p2', source: 'plan', maDoAn: 'X.2', name: 'B', level: 'QHPK', status: 'du', wards: ['Phường Thuận Hóa'], ward: 'Phường Thuận Hóa', year: 2026, children: [] },
  { id: 'p3', source: 'plan', maDoAn: 'X.3', name: 'C', level: 'QHPK', status: 'du', wards: ['Phường Phú Xuân'], ward: 'Phường Phú Xuân', year: 2000, children: [] },
  { id: 'p4', source: 'plan', maDoAn: 'X.4', name: 'D', level: 'QHPK', status: 'du', wards: [], ward: '', year: 2015,
    children: [{ ngay: '01/01/2026', loaiDong: 'dccb' }] },
  { id: 'p5', source: 'plan', maDoAn: 'X.5', name: 'E', level: 'QHPK', status: 'du', wards: ['Phường Phú Xuân'], ward: 'Phường Phú Xuân', year: 2025, children: [] },
  { id: 'p6', source: 'plan', maDoAn: 'X.6', name: 'F', level: 'QHPK', status: 'du', wards: ['Phường Phú Xuân'], ward: 'Phường Phú Xuân', year: 2025, children: [] }
];
assert.deepEqual(catalogYearOptions(yr), [2000, 2015, 2025, 2026]);

// Câu hỏi 1: ĐCCB năm 2026 tại Thuận Hóa = 2 (không tính đính chính); đồ án cha 2025 vẫn hiện vì có ĐCCB trong kỳ.
const thIn2026 = filterCatalogRows(yr, { yearFrom: '2026', yearTo: '2026', ward: 'Phường Thuận Hóa' });
assert.deepEqual(thIn2026.map((r) => r.id), ['p1', 'p2']);
assert.equal(thIn2026[0].rangeHit, false);
assert.equal(thIn2026[0].children.length, 3);
assert.equal(thIn2026[0].soDccb, 2);
assert.equal(thIn2026[1].rangeHit, true);
const th2026 = catalogQueryStats(thIn2026);
assert.equal(th2026.dccb, 2);
assert.equal(th2026.approvals, 1);
assert.equal(th2026.unassigned, 0);

// Câu hỏi 2: Phú Xuân từ 2000 đến nay, năm có nhiều đồ án nhất là 2025 (2 đồ án).
const px = filterCatalogRows(yr, { yearFrom: '2000', ward: 'Phường Phú Xuân' });
assert.deepEqual(px.map((r) => r.id).sort(), ['p3', 'p5', 'p6']);
assert.ok(px.every((r) => r.rangeHit !== false));
const pxStats = catalogQueryStats(px);
assert.deepEqual(pxStats.peakYears, [2025]);
assert.equal(pxStats.peakCount, 2);
assert.equal(pxStats.approvals, 3);
const pxEarly = catalogQueryStats(filterCatalogRows(yr, { yearFrom: '2000', yearTo: '2010', ward: 'Phường Phú Xuân' }));
assert.deepEqual(pxEarly.peakYears, [2000]);
assert.equal(pxEarly.approvals, 1);

// Chưa gán phường: đồ án không có phường trong sổ tay.
const none = filterCatalogRows(yr, { ward: NO_WARD_FILTER });
assert.deepEqual(none.map((r) => r.id), ['p4']);
assert.equal(catalogQueryStats(none).unassigned, 1);
const noneIn2026 = filterCatalogRows(yr, { ward: NO_WARD_FILTER, yearFrom: '2026' });
assert.deepEqual(noneIn2026.map((r) => r.id), ['p4']);
assert.equal(catalogQueryStats(noneIn2026).dccb, 1);
assert.equal(catalogQueryStats(noneIn2026).approvals, 0);

// Không lọc năm: không gắn rangeHit, giữ nguyên ĐCCB gốc.
const all = filterCatalogRows(yr, {});
assert.equal(all.length, 6);
assert.ok(all.every((r) => r.rangeHit === undefined));
assert.equal(all[0].children.length, 3);
assert.deepEqual(yearRangeOf('', ''), { from: null, to: null });
assert.deepEqual(yearRangeOf('2026', ''), { from: 2026, to: null });

// Lọc theo ngày ban hành (không chỉ năm).
const dated = [
  { id: 'd1', source: 'plan', maDoAn: 'D.1', name: 'Som', level: 'QHPK', status: 'du', wards: ['Phường Phú Xuân'], ward: 'Phường Phú Xuân', year: 2025, ngay: '15/03/2025', children: [] },
  { id: 'd2', source: 'plan', maDoAn: 'D.2', name: 'Muon', level: 'QHPK', status: 'du', wards: ['Phường Phú Xuân'], ward: 'Phường Phú Xuân', year: 2025, ngay: '20/09/2025', children: [] },
  { id: 'd3', source: 'plan', maDoAn: 'D.3', name: 'Cha', level: 'QHPK', status: 'du', wards: ['Phường Thuận Hóa'], ward: 'Phường Thuận Hóa', year: 2024, ngay: '01/02/2024',
    children: [{ ngay: '10/06/2025', loaiDong: 'dccb' }] }
];
const mid2025 = filterCatalogRows(dated, { yearFrom: '2025-03-01', yearTo: '2025-06-30' });
assert.deepEqual(mid2025.map((r) => r.id).sort(), ['d1', 'd3']);
assert.equal(mid2025.find((r) => r.id === 'd1').rangeHit, true);
assert.equal(mid2025.find((r) => r.id === 'd3').rangeHit, false);
assert.equal(mid2025.find((r) => r.id === 'd3').children.length, 1);
assert.deepEqual(filterCatalogRows(dated, { yearFrom: '15/03/2025', yearTo: '15/03/2025' }).map((r) => r.id), ['d1']);
assert.equal(catalogDateInputValue('2025', 'from'), '2025-01-01');
assert.equal(catalogDateInputValue('2025', 'to'), '2025-12-31');
assert.deepEqual(dateRangeOf('2025-03-01', '2025-06-30'), {
  from: Date.UTC(2025, 2, 1),
  to: Date.UTC(2025, 5, 30)
});

// Các id mới phải có trong trang để bảng nối được.
const indexHtml = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
for (const id of ['catalogYearFrom', 'catalogYearTo', 'catalogQueryStat']) {
  assert.ok(indexHtml.includes(`id="${id}"`), `thiếu #${id} trong index.html`);
}
assert.match(indexHtml, /<input type="date" id="catalogYearFrom"/);
assert.match(indexHtml, /<input type="date" id="catalogYearTo"/);

console.log('test-catalog-table: ok');
