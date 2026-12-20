// Kiểm thử Dashboard thống kê quy hoạch toàn TP. Huế:
// 1. Snapshot tĩnh public/data/planning-dashboard.json (schema, dung lượng, không NaN).
// 2. Lọc chéo toàn cục & tính toán đủ 6 khối trong planningDashboardCore.js.
// 3. Xuất CSV đầy đủ các bảng tóm tắt.
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { planRowsFromSoTay, NO_WARD_FILTER } from '../public/js/catalogTableCore.js';
import { urbanizationRateHt2025 } from '../public/js/doThiQd756.js';
import {
  DASH_DEFAULT_FILTER,
  normalizeAuthority,
  filterDashboardPlans,
  computeDashboardMetrics,
  buildDashboardCsv,
  coverRatioPct,
  coverOverlapNote,
  planApprovalDateMs,
  isPlanOverFiveYears
} from '../public/js/planningDashboardCore.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const readJson = (rel) => JSON.parse(readFileSync(resolve(ROOT, rel), 'utf8'));

// 1. Kiểm tra snapshot tĩnh
const snapPath = resolve(ROOT, 'public/data/planning-dashboard.json');
const snapBytes = statSync(snapPath).size;
assert.ok(snapBytes > 1000 && snapBytes < 100 * 1024, `Snapshot phải < 100 KB, thực tế ${snapBytes} B`);

const snap = readJson('public/data/planning-dashboard.json');
assert.equal(snap.schemaVersion, 1);
assert.match(snap.generatedAt, /^\d{4}-\d{2}-\d{2}$/);
assert.ok(snap.landUse?.qh756?.totalHa > 400000, 'QH756 totalHa phải hợp lệ');
assert.ok(snap.landUse?.qh756?.groups.length >= 20, 'QH756 phải có >= 20 nhóm đất');
assert.ok(snap.landUse?.qhc108?.totalLandHa > 100000, 'QHC108 totalLandHa phải > 100.000 ha');
assert.ok(snap.landUse?.qhc108?.groups.length >= 25, 'QHC108 phải có >= 25 nhóm đất');
assert.equal(snap.chuyenNganh?.sectors?.length, 8, 'Phải đủ 8 ngành GIS chuyên ngành');
assert.ok(snap.chuyenNganh.totalLayers >= 2800, 'Tổng lớp GIS phải >= 2800');
assert.ok(snap.qhpkScopes?.length >= 15, 'Phải có >= 15 phạm vi đô thị & vùng lõi');
for (const g of snap.landUse.qh756.groups) {
  assert.ok(Number.isFinite(g.ha) && Number.isFinite(g.pct), `Không có NaN ở QH756 ${g.code}`);
}
for (const g of snap.landUse.qhc108.groups) {
  assert.ok(Number.isFinite(g.ha) && Number.isFinite(g.pct), `Không có NaN ở QHC108 ${g.code}`);
}

// 2. Kiểm tra chuẩn hóa cơ quan phê duyệt
assert.equal(normalizeAuthority('UBND tỉnh Thừa Thiên Huế'), 'UBND tỉnh');
assert.equal(normalizeAuthority('BQLKKTCN'), 'BQL KKT, CN');
assert.equal(normalizeAuthority('UBND TPTW'), 'UBND TP Huế (TPTW)');
assert.equal(normalizeAuthority('Thủ tướng Chính phủ'), 'Thủ tướng CP');
assert.equal(normalizeAuthority(''), 'Chưa rõ');

// 2b. Tỉ lệ phủ không kẹp 100%; >100% kèm ghi chú chồng lấn
assert.equal(coverRatioPct(80, 100), 80);
assert.equal(coverRatioPct(120, 100), 120);
assert.equal(coverRatioPct(null, 100), null);
assert.equal(coverOverlapNote(100), '');
assert.equal(coverOverlapNote(100.1), '(chồng lấn ranh)');
assert.equal(coverOverlapNote(80), '');

// 2c. Đồ án quá 5 năm theo ngày phê duyệt (không theo năm lịch đơn thuần)
const refAge = new Date(2026, 11, 9); // 09/12/2026 local
assert.equal(planApprovalDateMs('15/06/2018'), Date.UTC(2018, 5, 15));
assert.equal(planApprovalDateMs(''), null);
assert.equal(isPlanOverFiveYears('09/12/2021', refAge), false); // đúng 5 năm → chưa «quá»
assert.equal(isPlanOverFiveYears('08/12/2021', refAge), true);
assert.equal(isPlanOverFiveYears('05/05/2024', refAge), false);
assert.equal(isPlanOverFiveYears('', refAge), null);

// 3. Kiểm tra lọc chéo trên dữ liệu giả lập có kiểm soát
const sampleRows = [
  {
    id: 'QH-1', maDoAn: 'QH-1', name: 'QHPK Khu A', level: 'QHPK', loai: 'Đô thị',
    ward: 'Phường Thuận Hóa', wards: ['Phường Thuận Hóa'], year: 2018, ngay: '15/06/2018',
    coQuan: 'UBND tỉnh', areaHa: 250, status: 'du', hasBoundary: true, layerCount: 5,
    docsQd: true, docsQl: true, docsTm: true, hieuLuc: true,
    children: [
      { id: 'c1', loaiDong: 'dccb', ngay: '10/03/2022', quyetDinh: '100/QĐ' },
      { id: 'c2', loaiDong: 'dccb', ngay: '20/08/2024', quyetDinh: '200/QĐ' },
      { id: 'c3', loaiDong: 'dinh_chinh', ngay: '01/09/2024', quyetDinh: '201/QĐ' }
    ]
  },
  {
    id: 'QH-2', maDoAn: 'QH-2', name: 'QHCT Khu du lịch biển', level: 'QHCT', loai: 'Khu chức năng',
    ward: 'Xã Phú Lộc', wards: ['Xã Phú Lộc'], year: 2024, ngay: '05/05/2024',
    coQuan: 'BQLKKTCN', areaHa: 120.5, status: 'thieu', hasBoundary: true, layerCount: 2,
    docsQd: true, docsQl: false, docsTm: false, hieuLuc: true,
    children: []
  },
  {
    id: 'QH-3', maDoAn: 'QH-3', name: 'QHC xã cũ', level: 'QHC', loai: 'Nông thôn',
    ward: '', wards: [], year: 2012, ngay: '01/02/2012',
    coQuan: 'UBND huyện', areaHa: 1500, status: 'chi_so_tay', hasBoundary: false, layerCount: 0,
    docsQd: false, docsQl: false, docsTm: false, hieuLuc: false,
    children: []
  }
];

// Mặc định chỉ lấy hiệu lực
const fActive = filterDashboardPlans(sampleRows, DASH_DEFAULT_FILTER);
assert.equal(fActive.rows.length, 2);
assert.equal(fActive.matchedChildren.length, 3);

// Lọc hết hiệu lực
const fExp = filterDashboardPlans(sampleRows, { validity: 'expired' });
assert.equal(fExp.rows.length, 1);
assert.equal(fExp.rows[0].id, 'QH-3');

// Lọc chưa gán phường (tất cả hiệu lực)
const fNoWard = filterDashboardPlans(sampleRows, { validity: 'all', ward: NO_WARD_FILTER });
assert.equal(fNoWard.rows.length, 1);
assert.equal(fNoWard.rows[0].id, 'QH-3');

// Lọc khoảng năm 2024: QH-2 (cha 2024) + QH-1 (có 2 ĐCCB/đính chính năm 2024)
const fYr24 = filterDashboardPlans(sampleRows, { validity: 'active', yearFrom: '2024', yearTo: '2024' });
assert.equal(fYr24.rows.length, 2);
assert.equal(fYr24.matchedChildren.length, 2);

// 4. Tính đủ 6 khối với dữ liệu mẫu + dự án Trục F mẫu
const sampleInvest = [
  { id: 'da1', title: 'Nhà máy điện mặt trời 50 MW', dtGroup: 'nangluong', hasBoundary: true, areaHa: 60 },
  { id: 'da2', title: 'Sân gôn 36 lỗ ven biển', dtGroup: 'sangon', hasBoundary: false, areaText: '180,5' },
  { id: 'da3', title: 'Khu nhà ở xã hội 1.200 căn', dtGroup: 'noxh', hasBoundary: true, areaHa: 12 }
];
const mSample = computeDashboardMetrics({
  planRows: sampleRows,
  investItems: sampleInvest,
  snapshot: snap,
  qd108: readJson('public/data/htkt/qd-108-htkt.json'),
  qd3474: readJson('public/data/chuong-trinh/qd3474-chi-tieu.json'),
  qd1372: readJson('public/data/chuong-trinh/qd1372-chuyen-tiep.json'),
  urbanizationHt2025: urbanizationRateHt2025(),
  filter: { validity: 'all' },
  refYear: 2026,
  refDate: new Date(2026, 11, 9)
});

assert.equal(mSample.kpi.plans.total, 3);
assert.equal(mSample.kpi.adjustments.dccb, 2);
assert.equal(mSample.kpi.adjustments.dinhChinh, 1);
assert.equal(mSample.kpi.docs.allThree, 1);
assert.equal(mSample.kpi.gis.mappedCount, 2);
// Tuổi theo ngày: 15/06/2018 và 01/02/2012 quá 5 năm; 05/05/2024 chưa → 2/3
assert.equal(mSample.progress.age.overFiveCount, 2);
assert.equal(mSample.progress.age.knownDateCount, 3);
assert.equal(mSample.progress.age.unknownDateCount, 0);
assert.equal(mSample.progress.age.overFivePlans.length, 2);
assert.ok(mSample.progress.age.overFivePlans.every((p) => p.name && Number.isFinite(p.year)));
assert.equal(mSample.progress.topDccb[0].id, 'QH-1');
assert.equal(mSample.progress.topDccb[0].totalChildren, 3);

// Phủ QHPK: ratio thô >1 không bị kẹp 100 trong summarize
const mCover = computeDashboardMetrics({
  planRows: sampleRows,
  snapshot: snap,
  filter: { validity: 'all' },
  qhpkCoverLive: {
    qhpkCount: 1,
    rows: [{
      label: snap.qhpkScopes[0].label,
      total: 10000,
      covered: 12500,
      ratio: 1.25,
      projects: 1
    }]
  }
});
const coverRow = mCover.spatial.qhpkCover.find((r) => r.label === snap.qhpkScopes[0].label);
assert.equal(coverRow.ratioPct, 125);
assert.equal(coverRow.overlapNote, '(chồng lấn ranh)');
assert.equal(coverRow.exceeds100, true);
// Trần HTKT QĐ 108: đúng 2 ngành chốt trần (cấp nước 600.000, cấp điện 3.000)
const setCeilings = mSample.linked.htktCeilings.filter((t) => t.status === 'da-dien');
assert.equal(setCeilings.length, 2);
assert.equal(setCeilings.find((t) => t.key === 'cap-nuoc')?.value, 600000);
assert.equal(setCeilings.find((t) => t.key === 'cap-dien')?.value, 3000);
assert.equal(mSample.linked.housing3474.types.length, 7);
assert.equal(mSample.linked.housing3474.totalFloorM2, 18507613);
// Trục F: đủ 20 nhóm, cộng đúng quy mô MW / lỗ / căn
assert.equal(mSample.invest.groups.length, 20);
assert.equal(mSample.invest.total, 3);
assert.equal(mSample.invest.withBoundary, 2);
assert.equal(mSample.invest.groups.find((g) => g.id === 'nangluong')?.scaleSum, 50);
assert.equal(mSample.invest.groups.find((g) => g.id === 'sangon')?.scaleSum, 36);
assert.equal(mSample.invest.groups.find((g) => g.id === 'noxh')?.scaleSum, 1200);

// 5. Chạy trên toàn bộ dữ liệu thật qh-so-tay.json (583 đồ án)
const soTay = readJson('public/data/qh-so-tay.json');
const realRows = planRowsFromSoTay(soTay.items, []);
const mReal = computeDashboardMetrics({
  planRows: realRows,
  snapshot: snap,
  qd108: readJson('public/data/htkt/qd-108-htkt.json'),
  qd3474: readJson('public/data/chuong-trinh/qd3474-chi-tieu.json'),
  qd1372: readJson('public/data/chuong-trinh/qd1372-chuyen-tiep.json'),
  urbanizationHt2025: urbanizationRateHt2025(),
  refYear: 2026,
  refDate: new Date(2026, 11, 9)
});
assert.equal(mReal.kpi.plans.total, 562); // 583 - 21 do an ghi «Het hieu luc» trong o dien tich
assert.equal(mReal.kpi.plans.byLevel.QHC + mReal.kpi.plans.byLevel.QHPK + mReal.kpi.plans.byLevel.QHCT, 562);
assert.equal(mReal.spatial.wards.length, 40);
assert.ok(mReal.progress.timeline.length >= 20, 'Chuỗi năm phải trải >= 20 năm');
assert.ok(mReal.progress.byLoai.some((x) => x.label === 'Đô thị' && x.count === 282));
assert.equal(mReal.progress.age.overFiveCount, 284); // 304 - 20 do an het hieu luc (theo ghi chu dien tich) co nam <= 2021
assert.equal(mReal.progress.age.unknownDateCount, 2);
assert.equal(mReal.progress.age.overFivePlans.length, 284);
assert.equal(
  mReal.progress.age.knownDateCount + mReal.progress.age.unknownDateCount,
  mReal.kpi.plans.total
);

assert.equal(mReal.axisA.wardCount, 40);
assert.equal(mReal.axisA.wards.length, 40);
assert.ok(mReal.axisA.pop > 1000000);
assert.equal(mReal.axisC.ready, true);
assert.equal(mReal.axisC.sectors.length, 7);
assert.ok(mReal.axisC.totalLayers > 1000);
assert.equal(mReal.axisD.ready, false);
assert.equal(mReal.axisD.approved, null);
assert.equal(mReal.axisE.ready, false);
assert.equal(mReal.axisE.total, null);
assert.equal(mReal.overview.A.value, mReal.axisA.urbanPct);
assert.equal(mReal.overview.B.value, mReal.kpi.plans.total);

const congTrinh = readJson('public/data/kien-truc/cong-trinh.json');
const quyChe = readJson('public/data/kien-truc/quy-che.json');
const quyChePhamVi = readJson('public/data/kien-truc/quy-che-pham-vi.json');
const congSuat = readJson('public/data/htkt/cong-suat.json');
const mAxes = computeDashboardMetrics({
  planRows: realRows,
  snapshot: snap,
  qd108: readJson('public/data/htkt/qd-108-htkt.json'),
  urbanizationHt2025: urbanizationRateHt2025(),
  archItems: congTrinh.items,
  quyChe,
  quyChePhamVi,
  congSuat,
  htPoints: [
    { id: 'CV-1', name: 'Công viên A', type: '1-CV', ward: 'Phường Thuận Hóa', status: true, planChange: 'keep' },
    { id: 'TH-1', name: 'Tiểu học B', type: '4-TH', ward: 'Phường Thuận Hóa', status: false, planChange: 'new' },
    { id: 'YT-1', name: 'Trạm y tế C', type: '7-YT', ward: 'Xã Phú Lộc', status: true, planChange: 'expand' },
    { id: 'NOXH-1', name: 'Chung cư', type: '14-NOXH', ward: 'Phường Thuận Hóa', status: true, planChange: 'none' }
  ],
  planPoints: [
    { id: 'CV-1', name: 'Công viên A', type: '1-CV', ward: 'Phường Thuận Hóa', status: true, planChange: 'keep' },
    { id: 'TH-1', name: 'Tiểu học B', type: '4-TH', ward: 'Phường Thuận Hóa', status: false, planChange: 'new' }
  ],
  htLayers: [
    { sector: 'giao-thong', kind: 'hien-trang', level: 'QHC10' },
    { sector: 'cap-nuoc', kind: 'quy-hoach', level: 'QHPK' },
    { sector: 'sdd', kind: 'quy-hoach', level: 'QHPK' },
    { sector: 'giao-thong', kind: 'hien-trang', level: null, base: true }
  ],
  filter: { validity: 'all' },
  refYear: 2026,
  refDate: new Date(2026, 11, 9)
});
assert.equal(mAxes.axisC.source, 'catalog');
assert.equal(mAxes.axisC.totalLayers, 2);
assert.equal(mAxes.axisC.ht, 1);
assert.equal(mAxes.axisC.qh, 1);
assert.equal(mAxes.axisC.qhpkHookNote, '');
assert.equal(mAxes.axisD.ready, true);
assert.equal(mAxes.axisD.approved, 2);
assert.equal(mAxes.axisD.pending, 1);
assert.equal(mAxes.axisD.planCount, 2);
assert.equal(mAxes.axisD.types.some((t) => t.id === '14-NOXH'), false);
assert.equal(mAxes.axisE.total, 27);
assert.equal(mAxes.axisE.groupA + mAxes.axisE.groupB, 27);
assert.equal(mAxes.axisE.quyCheCount, 1);
assert.equal(mAxes.axisE.phamViCount, 24);
assert.equal(mAxes.overview.D.value, 2);
assert.equal(mAxes.overview.E.value, 27);

const mWard = computeDashboardMetrics({
  planRows: realRows,
  snapshot: snap,
  urbanizationHt2025: urbanizationRateHt2025(),
  archItems: congTrinh.items,
  htPoints: [
    { id: 'CV-1', name: 'Công viên A', type: '1-CV', ward: 'Phường Thuận Hóa', status: true, planChange: 'keep' },
    { id: 'YT-1', name: 'Trạm y tế C', type: '7-YT', ward: 'Xã Phú Lộc', status: true, planChange: 'expand' }
  ],
  planPoints: [],
  filter: { validity: 'all', ward: 'Phường Thuận Hóa' }
});
assert.equal(mWard.axisA.wardCount, 1);
assert.equal(mWard.axisA.wards[0].name, 'Phường Thuận Hóa');
assert.ok(mWard.axisA.pop > 0 && mWard.axisA.pop < mReal.axisA.pop);
assert.equal(mWard.axisA.urbanPct, null);
assert.equal(mWard.axisA.urbanPop, null);
assert.equal(mWard.overview.A.value, null);
assert.equal(mWard.axisD.approved, 1);
assert.equal(mWard.axisD.wards.length, 1);
assert.equal(mWard.axisE.total, congTrinh.items.filter((it) => it.phuong === 'Phường Thuận Hóa').length);
assert.match(mWard.axisC.wardNote, /không tách từng phường/);

const mEmptyC = computeDashboardMetrics({
  planRows: sampleRows,
  snapshot: null,
  htLayers: [],
  filter: { validity: 'all' }
});
assert.equal(mEmptyC.axisC.ready, false);
assert.equal(mEmptyC.axisC.totalLayers, null);
assert.equal(mEmptyC.overview.C.value, null);

// 6. Xuất CSV
const csv = buildDashboardCsv(mAxes);
assert.ok(csv.startsWith('\uFEFF'), 'CSV phải có UTF-8 BOM');
assert.match(csv, /I\. CHỈ SỐ TỔNG QUAN/);
assert.match(csv, /III\. PHÂN BỐ THEO 40 PHƯỜNG\/XÃ/);
assert.match(csv, /VI\. DỰ ÁN ĐẦU TƯ THEO 20 NHÓM/);
assert.match(csv, /VII\. HỆ THỐNG ĐÔ THỊ \(TRỤC A\)/);
assert.match(csv, /VIII\. HẠ TẦNG KỸ THUẬT \(TRỤC C\)/);
assert.match(csv, /IX\. HẠ TẦNG XÃ HỘI \(TRỤC D\)/);
assert.match(csv, /X\. QUẢN LÝ KIẾN TRÚC \(TRỤC E\)/);
assert.match(csv, /BÁO CÁO THỐNG KÊ HẠ TẦNG VÀ QUY HOẠCH/);

const csvMissing = buildDashboardCsv(mReal);
assert.match(csvMissing, /IX\. HẠ TẦNG XÃ HỘI \(TRỤC D\)/);
assert.match(csvMissing, /Đã duyệt,—/);

console.log('planning dashboard ok');
