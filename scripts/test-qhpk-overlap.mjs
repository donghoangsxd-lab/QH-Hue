import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  sameLevelOverlaps, overlapTip, pickPlanningLot, formatOverlapHa,
  newerParty, parseDecisionYmd, overlapHides, decisionNumber, pointInGeom
} from '../public/js/qhpkOverlap.js';
import {
  installOverlapPairs, qhpkOverlapTipAllowed, revealTip
} from '../public/js/qhpkOverlapIndex.js';

const box = (x0, y0, x1, y1) => ({
  type: 'Polygon',
  coordinates: [[[x0, y0], [x0, y1], [x1, y1], [x1, y0], [x0, y0]]]
});

function ringBox(geom) {
  const r = geom.coordinates[0];
  const xs = r.map(c => c[0]);
  const ys = r.map(c => c[1]);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}

function intersect(a, b) {
  const A = ringBox(a);
  const B = ringBox(b);
  const x0 = Math.max(A[0], B[0]);
  const y0 = Math.max(A[1], B[1]);
  const x1 = Math.min(A[2], B[2]);
  const y1 = Math.min(A[3], B[3]);
  if (x1 - x0 < 1e-12 || y1 - y0 < 1e-12) return null;
  return box(x0, y0, x1, y1);
}

function area(geom) {
  const b = ringBox(geom);
  return (b[2] - b[0]) * (b[3] - b[1]) * 1e6;
}

assert.equal(formatOverlapHa(500000), '50ha');
assert.equal(formatOverlapHa(12000), '1,2ha');

const west = box(0, 0, 1, 1);
const east = box(0.5, 0, 1.5, 1);
const far = box(3, 3, 4, 4);

const rows = sameLevelOverlaps([
  { name: 'pk-a', label: 'QHPK TT phía Tây', level: 'QHPK', geom: west, year: 2017 },
  { name: 'pk-b', label: 'QHPK Thuận Hòa', level: 'QHPK', geom: east, year: 2020 },
  { name: 'pk-c', label: 'QHPK xa', level: 'QHPK', geom: far },
  { name: 'ct', label: 'QHCT nội đô', level: 'QHCT', geom: east }
], { intersect, area });

assert.equal(rows.length, 1);
assert.deepEqual(rows[0].names, ['pk-a', 'pk-b']);
assert.match(rows[0].tip, /Vùng chồng /);
assert.match(rows[0].tip, /TT phía Tây – 2017/);
assert.match(rows[0].tip, /Thuận Hòa – 2020/);
assert.match(rows[0].tip, /Đã được thay thế bởi QHPK Thuận Hòa – 2020/);
assert.doesNotMatch(rows[0].tip, /QHPK QHPK/);
assert.ok(rows[0].m2 > 200);

const focused = sameLevelOverlaps([
  { name: 'pk-a', label: 'QHPK TT phía Tây', level: 'QHPK', geom: west, year: 2017 },
  { name: 'pk-b', label: 'Quy hoạch phân khu Thuận Hòa', level: 'QHPK', geom: east, year: 2020 }
], { intersect, area, onlyName: 'pk-a' });
assert.equal(focused.length, 1);
assert.match(focused[0].tip, /TT phía Tây – 2017/);
assert.match(focused[0].tip, /Thuận Hòa – 2020/);
assert.equal(
  overlapTip('QHPK A', 'QHPK B', { areaM2: 500000, yearA: 2017, yearB: 2020 }),
  'Vùng chồng 50,00 ha\nQHPK A – 2017\nĐã được thay thế bởi QHPK B – 2020'
);
assert.equal(
  overlapTip('QHPK B', 'QHPK A', { areaM2: 500000, yearA: 2020, yearB: 2017 }),
  'Vùng chồng 50,00 ha\nQHPK A – 2017\nĐã được thay thế bởi QHPK B – 2020'
);
assert.equal(parseDecisionYmd('2025-06-23'), 20250623);
assert.equal(parseDecisionYmd('2015-16-12'), 20151216);
assert.equal(parseDecisionYmd('23/06/2025'), 20250623);
assert.equal(decisionNumber('1769/QĐ-UBND'), 1769);
assert.equal(newerParty(
  { decision: '1769/QĐ-UBND', decisionDate: '2025-06-23', order: 1 },
  { decision: '2020/QĐ-UBND', decisionDate: '2025-06-30', order: 2 }
), 'b');
assert.equal(newerParty(
  { decision: '100/QĐ-UBND', decisionDate: '2024-01-01', order: 1 },
  { decision: '200/QĐ-UBND', decisionDate: '2024-01-01', order: 2 }
), 'b');
assert.equal(newerParty(
  { decision: '10/QĐ-UBND', decisionDate: '2020-01-01', order: 9 },
  { decision: '10/QĐ-UBND', decisionDate: '2020-01-01', order: 3 }
), 'a');
assert.equal(overlapHides('old', 'new', 'old', ''), true);
assert.equal(overlapHides('old', 'new', 'new', ''), false);
assert.equal(overlapHides('old', 'new', 'old', 'old'), false);
assert.equal(overlapHides('old', 'new', 'new', 'old'), true);
assert.equal(
  overlapTip('Điều chỉnh QHPK khu vực Thủy Xuân', 'Điều chỉnh QHPK khu trung tâm phía Tây thành phố Huế', {
    areaM2: 140000,
    citeA: '1769/QĐ-UBND ngày 23/06/2025',
    citeB: '2020/QĐ-UBND ngày 30/06/2025',
    winner: 'b'
  }),
  'Vùng chồng 14,00 ha\nĐiều chỉnh QHPK khu vực Thủy Xuân – QĐ 1769/QĐ-UBND 23/06/2025\nĐã được thay thế bởi Điều chỉnh QHPK khu trung tâm phía Tây thành phố Huế – QĐ 2020/QĐ-UBND 30/06/2025'
);

const overlapDoc = JSON.parse(fs.readFileSync('public/data/qhpk-overlaps.json', 'utf8'));
const thuy = overlapDoc.pairs.find((p) => p.loser && p.loser.slug === 'qhpk-thuy-xuan-38831d2c' && p.winner && p.winner.slug === 'qhpk-tt-phia-tay-8e910b7b');
assert.ok(thuy, 'cặp Thủy Xuân / phía Tây');
assert.ok(thuy.areaM2 > 100000 && thuy.areaM2 < 200000);
assert.equal(thuy.missingDate, false);
assert.match(thuy.tip, /^Vùng chồng /);
assert.match(thuy.tip, /Đã được thay thế bởi /);
assert.match(thuy.tip, /QĐ 1769\/QĐ-UBND 23\/06\/2025/);
assert.match(thuy.tip, /QĐ 2020\/QĐ-UBND 30\/06\/2025/);
assert.equal(thuy.tip.split('\n').length, 3);
assert.equal(thuy.loser.ma, 'TH.B.016');
assert.equal(thuy.winner.ma, 'TH.B.017');
const golf = overlapDoc.pairs.find((p) => p.winner && p.winner.ma === 'PD.B.008' && p.loser && p.loser.ma === 'PD.B.001');
assert.ok(golf, 'sân gôn Phong Phú thắng Điền Lộc');
assert.ok(golf.areaM2 > 2600000 && golf.areaM2 < 2800000);
assert.match(golf.winner.decisionDate, /^2025-05-19/);
assert.match(golf.loser.decisionDate, /^2023-01-19/);
const cang = overlapDoc.pairs.find((p) => p.winner && p.winner.ma === 'PL.B.015' && p.loser && p.loser.ma === 'PL.B.012');
assert.ok(cang, 'Cảng Chân Mây thắng Cảnh Dương');
assert.match(cang.winner.decisionDate, /^2026-01-21/);
assert.match(cang.loser.decisionDate, /^2023-06-02/);
assert.equal(overlapDoc.pairs.filter((p) => p.missingDate).length, 0);
assert.ok(overlapDoc.pairs.length > 1);
assert.equal(overlapDoc.pairs.filter((p) => p.missingDate).length, 0);

const { indexSoTayParents, pickSoTayForPlan } = await import('../scripts/build-qhpk-overlaps.mjs');
const bag = indexSoTayParents([{
  ma: 'PD.B.008',
  ten: 'QHPKXD KDL nghỉ dưỡng kết hợp sân gôn Phong Phú',
  quyetDinh: '1425/QĐ-UBND',
  ngay: '19/05/2025',
  mapTenQH: 'QHPK Sân golf Phong Phú (2025)',
  children: [{ loaiDong: 'dccb', quyetDinh: '9999/QĐ-UBND', ngay: '01/01/2030', ten: 'ĐCCB sân gôn' }]
}, {
  ma: 'PL.B.012',
  ten: 'QHPKXD Khu đô thị du lịch sinh thái biển Cảnh Dương',
  quyetDinh: '1258/QĐ-UBND',
  ngay: '02/06/2023'
}]);
const golfHit = pickSoTayForPlan({ tenQH: 'QHPK Sân golf Phong Phú (2025)', slug: 'qhpk-golf' }, bag);
assert.equal(golfHit.how, 'mapTenQH');
assert.equal(golfHit.item.ma, 'PD.B.008');
assert.equal(golfHit.item.ngay, '19/05/2025');
const childOnly = pickSoTayForPlan({ tenQH: 'ĐCCB sân gôn', decision: '9999/QĐ-UBND' }, bag);
assert.equal(childOnly.item, null);
const byName = pickSoTayForPlan({ tenQH: 'QHPK Xây dựng Khu đô thị du lịch sinh thái biển Cảnh Dương' }, bag);
assert.equal(byName.item && byName.item.ma, 'PL.B.012');
assert.equal(byName.how, 'ten');
assert.match(fs.readFileSync('public/css/style.css', 'utf8'), /qhpk-overlap-tip[\s\S]*max-width:\s*380px/);
assert.match(fs.readFileSync('public/js/projectLayer.js', 'utf8'), /overlapTipDirection/);
const tipSrc = fs.readFileSync('public/js/qhpkOverlapIndex.js', 'utf8');
assert.match(tipSrc, /pointInGeom\(lng, lat, p\.geom\)/);
assert.doesNotMatch(tipSrc, /centerDist|best\.tip/);

// Tooltip chồng: chỉ khi điểm nằm trong geom giao đã cache.
installOverlapPairs(overlapDoc.pairs);
const tipInsideLng = 107.56077;
const tipInsideLat = 16.44541;
assert.equal(pointInGeom(tipInsideLng, tipInsideLat, thuy.geom), true);
assert.match(revealTip(tipInsideLng, tipInsideLat), /Vùng chồng/);
// Trong bbox đồ án gần vùng chồng nhưng ngoài phần giao → không tip chồng.
const tipOutsideLng = 107.56803;
const tipOutsideLat = 16.44933;
assert.equal(pointInGeom(tipOutsideLng, tipOutsideLat, thuy.geom), false);
assert.equal(revealTip(tipOutsideLng, tipOutsideLat), '');

// Tip chồng chỉ khi ngữ cảnh QHPK (cấp/panel + lớp đang hiện); QHC không hiện tip QHPK.
assert.equal(qhpkOverlapTipAllowed({ levelKey: 'QHPK', qhpkLayerOn: true }), true);
assert.equal(qhpkOverlapTipAllowed({ levelId: 'qhpk', qhpkLayerOn: true }), true);
assert.equal(qhpkOverlapTipAllowed({ levelKey: 'QHC', qhpkLayerOn: true }), false);
assert.equal(qhpkOverlapTipAllowed({ levelId: 'qhc10', qhpkLayerOn: true }), false);
assert.equal(qhpkOverlapTipAllowed({ levelId: 'qhc25' }), false);
assert.equal(qhpkOverlapTipAllowed({ levelKey: 'QHPK', qhpkLayerOn: false }), false);
assert.equal(qhpkOverlapTipAllowed({}), false);
assert.equal(revealTip(tipInsideLng, tipInsideLat, { levelKey: 'QHC' }), '');
assert.equal(revealTip(tipInsideLng, tipInsideLat, { levelId: 'qhc10' }), '');
assert.match(revealTip(tipInsideLng, tipInsideLat, { levelKey: 'QHPK', qhpkLayerOn: true }), /Vùng chồng/);

const projectJs = fs.readFileSync('public/js/projectLayer.js', 'utf8');
assert.match(projectJs, /qhpkOverlapTipAllowed/);
assert.match(projectJs, /overlapTipCtx/);
assert.match(projectJs, /clearQhpkOverlapUi/);
assert.match(projectJs, /revealTip\(latlng\.lng, latlng\.lat, ctx\)/);
// Không còn gọi syncOverlapTip khi đang ngoài ngữ cảnh QHPK (nhánh else cũ).
assert.match(projectJs, /clearQhpkOverlapUi\(m\)/);
assert.match(projectJs, /levelKeyOf\(getLevel\(\)\) !== 'QHPK'/);

const tileJs = fs.readFileSync('public/js/qhpkTileLayer.js', 'utf8');
assert.match(tileJs, /featCenterLngLat/);
assert.match(tileJs, /paintSharedList/);
assert.match(tileJs, /hiddenAt\(row\.slug/);
assert.match(tileJs, /repaintOverlapLayers/);
assert.doesNotMatch(tileJs, /schemeScratchCtx/);
assert.doesNotMatch(tileJs, /paintCompositeList/);
assert.doesNotMatch(tileJs, /drawImage\(scratch/);
assert.match(tileJs, /onOverlapReveal\(\(\) => \{\s*overlapHoverRepaints \+= 1;\s*repaintOverlapLayers\(\);/);
assert.doesNotMatch(tileJs, /function redrawOverlapLayers/);
// Không punch destination-out trên canvas chung trong vòng vẽ ô.
assert.doesNotMatch(tileJs, /punchSlug\s*=/);

const sliver = sameLevelOverlaps([
  { name: 'pk-a', label: 'A', geom: west },
  { name: 'pk-b', label: 'B', geom: east }
], { intersect, area: () => 10 });
assert.equal(sliver.length, 0);

const onlyA = sameLevelOverlaps([
  { name: 'pk-a', label: 'QHPK TT phía Tây', level: 'QHPK', geom: west, year: 2017 },
  { name: 'pk-b', label: 'QHPK Thuận Hòa', level: 'QHPK', geom: east, year: 2020 },
  { name: 'pk-c', label: 'QHPK xa', level: 'QHPK', geom: far }
], { intersect, area, onlyName: 'pk-a' });
assert.equal(onlyA.length, 1);
assert.deepEqual(onlyA[0].names, ['pk-a', 'pk-b']);
assert.match(onlyA[0].tip, /Thuận Hòa/);
assert.equal(sameLevelOverlaps([
  { name: 'pk-a', label: 'A', level: 'QHPK', geom: west },
  { name: 'pk-b', label: 'B', level: 'QHPK', geom: east }
], { intersect, area, onlyName: 'missing' }).length, 0);

function contains(geom, lng, lat) {
  const b = ringBox(geom);
  return lng >= b[0] && lng <= b[2] && lat >= b[1] && lat <= b[3];
}
const small = { phase: 'QH', kind: 'DXF', file: 'QHPK nhỏ', geometry: box(0, 0, 0.2, 0.2), area: 100 };
const big = { phase: 'QH', kind: 'DXF', file: 'QHPK lớn', geometry: box(0, 0, 1, 1), area: 9000 };
const infra = { phase: 'QH', kind: 'INFRA', file: 'QHPK nhỏ', geometry: box(0, 0, 0.05, 0.05), area: 1 };
const ht = { phase: 'HT', kind: 'DXF', file: 'QHPK nhỏ', geometry: box(0, 0, 0.05, 0.05), area: 1 };
const bare = { phase: 'QH', file: 'QHPK nhỏ', geometry: box(0, 0, 0.05, 0.05), area: 1 };
const qhct = { phase: 'QH', kind: 'DXF', file: 'QHCT ô', geometry: box(0, 0, 0.4, 0.4), area: 400 };
const levelOf = (name) => (String(name).startsWith('QHCT') ? 'QHCT' : 'QHPK');
const deps = { contains, area: (lot) => lot.area, levelOf };

assert.equal(pickPlanningLot([big, infra, ht, bare, small], 0.1, 0.1, 'QHPK', deps), small);
assert.equal(pickPlanningLot([big, qhct], 0.1, 0.1, 'QHCT', deps), qhct);
assert.equal(pickPlanningLot([infra, ht, bare], 0.02, 0.02, 'QHPK', deps), null);

console.log('test-qhpk-overlap: ok');
