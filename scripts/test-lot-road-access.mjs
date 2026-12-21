import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  extractFrontageEdges,
  detectLotRoadAccess,
  formatRoadWidth,
  roadAccessHtml,
  parseRoadWidth,
  normalizeRoadName,
  isParkingLot,
  isMedianGreenLot,
  roadAccessCiteSection,
  citeRoadName,
  citeRoadWidth,
  crossSectionText,
  compassDirection8
} from '../public/js/lotRoadAccessCore.js';
import { roadSectionOf } from '../public/js/roadSections.js';
import { buildLotCiteText } from '../public/js/lotCiteCore.js';

// Helper: tạo tọa độ [lng, lat] từ mét cục bộ quanh trung tâm Huế (107.59, 16.46)
const LNG0 = 107.59;
const LAT0 = 16.46;
const KX = 111320 * Math.cos((LAT0 * Math.PI) / 180);
const KY = 110540;
const pt = (x, y) => [LNG0 + x / KX, LAT0 + y / KY];
const rect = (x0, y0, x1, y1) => ({
  type: 'Polygon',
  coordinates: [[pt(x0, y0), pt(x1, y0), pt(x1, y1), pt(x0, y1), pt(x0, y0)]]
});
const line = (coords, props = {}) => ({
  type: 'Feature',
  properties: props,
  geometry: { type: 'LineString', coordinates: coords.map(([x, y]) => pt(x, y)) }
});
const lotFeat = (geom, props = {}) => ({ type: 'Feature', properties: props, geometry: geom });

// 1. Parse lộ giới & chuẩn hóa tên đường
assert.equal(parseRoadWidth({ logioi: '26' }).widthM, 26);
assert.equal(parseRoadWidth({ thanhphanduong: '2m+6,5m+2m' }).widthM, 10.5);
assert.deepEqual(parseRoadWidth({ logioimin: '19.5', logioimax: '26' }).widthRange, [19.5, 26]);
assert.equal(parseRoadWidth({ s: '4-4' }, { roadSectionOf }).widthM, 100);
assert.equal(normalizeRoadName('Đường Đống Đa (36m)'), 'dong da');
assert.equal(normalizeRoadName('Đường quy hoạch'), '');
assert.equal(isParkingLot({ l: 'QHDD_DAT_HTKT_Baidoxe' }), true);
assert.equal(isMedianGreenLot({ l: 'HT-DAT-Cayxanhcongcong' }), true);

// 2. Chọn cạnh mặt tiền: loại cạnh tiếp giáp lô khác (dung sai hở nét ~1.5 m) và cạnh vát ngắn (< 4 m)
{
  // Lô 30x20 có góc vát 2 m ở góc dưới-phải; lô bên trái (cách 1.5 m) và lô phía trên (cách 1.2 m)
  const chamferLot = {
    type: 'Polygon',
    coordinates: [[
      pt(0, 0), pt(28, 0), pt(30, 2), // cạnh vát ~2.83 m (< 4 m)
      pt(30, 20), pt(0, 20), pt(0, 0)
    ]]
  };
  const leftSib = lotFeat(rect(-21.5, 0, -1.5, 20), { l: 'HT_DAT_O_Nhomnhao' });
  const topSib = lotFeat(rect(0, 21.2, 30, 41.2), { l: 'HT_DAT_O_Nhomnhao' });
  const { frontages } = extractFrontageEdges(chamferLot, [leftSib, topSib]);
  assert.equal(frontages.length, 2, 'Chỉ giữ 2 cạnh mặt tiền mở (dưới & phải), loại 2 cạnh giáp lô và 1 cạnh vát < 4 m');
  assert.ok(frontages.every((f) => f.len >= 4), 'Mọi cạnh mặt tiền giữ lại đều >= 4 m');
}

// 3. Tầng 1 ưu tiên cao nhất (lớp BĐ QH giao thông đồ án) + góc ngã tư Đống Đa (T1) – Ngô Gia Tự (T3)
{
  const cornerLot = rect(0, 0, 30, 20);
  const leftSib = lotFeat(rect(-21, 0, -1, 20), { l: 'HT_DAT_O_Nhomnhao' });
  const topSib = lotFeat(rect(0, 21, 30, 41), { l: 'HT_DAT_O_Nhomnhao' });
  // Lô đối diện qua đường phía dưới (rộng 26 m) và qua đường phía phải (rộng 12 m)
  const oppSouth = lotFeat(rect(-10, -46, 40, -26), { l: 'HT_DAT_Dichvu' });
  const oppEast = lotFeat(rect(42, -5, 62, 25), { l: 'HT_DAT_O_Nhomnhao' });

  const tier1Roads = [
    line([[-10, -13], [40, -13]], { tenduong: 'Đường Đống Đa', logioi: '26', kyhieumatcat: '2-2' }),
    line([[36, -5], [36, 25]], { tenduong: 'Đường Ngô Gia Tự', logioi: '' }) // có tên, chưa có lộ giới
  ];

  const res = detectLotRoadAccess({
    lotGeom: cornerLot,
    lotProps: { l: 'HT_DAT_Dichvu', n: 'TM.B-35' },
    siblingLots: [leftSib, topSib, oppSouth, oppEast],
    tier1Roads,
    decisionWidths: {}
  });

  assert.equal(res.frontages.length, 2, 'Lô góc phải nhận đủ 2 mặt tiền');
  const dongDa = res.frontages.find((f) => f.roadName === 'Đường Đống Đa');
  const ngoGiaTu = res.frontages.find((f) => f.roadName === 'Đường Ngô Gia Tự');
  assert.ok(dongDa && dongDa.tier === 1 && dongDa.widthM === 26, 'Đống Đa nhận Tầng 1 = 26 m');
  assert.ok(ngoGiaTu && ngoGiaTu.tier === 3 && Math.abs(ngoGiaTu.widthM - 12) <= 0.5 && ngoGiaTu.estimated === true, 'Ngô Gia Tự rơi về Tầng 3 ~12 m');
  assert.equal(formatRoadWidth(dongDa), '26 m');
  assert.equal(formatRoadWidth(ngoGiaTu), '~12 m');
}

// 4. Tầng 2: đối chiếu bảng lộ giới từ quyết định phê duyệt theo tên đường nền
{
  const lot = rect(0, 0, 30, 20);
  const leftSib = lotFeat(rect(-20.5, 0, -0.5, 20), { l: 'HT_DAT_O_Nhomnhao' });
  const rightSib = lotFeat(rect(30.5, 0, 50.5, 20), { l: 'HT_DAT_O_Nhomnhao' });
  const topSib = lotFeat(rect(0, 20.5, 30, 40.5), { l: 'HT_DAT_O_Nhomnhao' });
  const tier2Roads = [line([[-5, -10], [35, -10]], { name: 'Đường Hùng Vương' })];
  const decisionWidths = { 'hung vuong': { name: 'Đường Hùng Vương', widthM: 19, decision: 'QĐ phê duyệt QHPK' } };

  const res = detectLotRoadAccess({
    lotGeom: lot,
    siblingLots: [leftSib, rightSib, topSib],
    tier1Roads: [],
    tier2Roads,
    decisionWidths
  });
  assert.equal(res.frontages.length, 1);
  assert.equal(res.frontages[0].tier, 2);
  assert.equal(res.frontages[0].widthM, 19);
  assert.equal(res.frontages[0].estimated, false);
}

// 5. Tầng 3: bỏ qua dải phân cách cây xanh giữa đường, đo xuyên sang mép lô đối diện
{
  const lot = rect(0, 0, 40, 20);
  const leftSib = lotFeat(rect(-20.5, 0, -0.5, 20), { l: 'HT_DAT_O_Nhomnhao' });
  const rightSib = lotFeat(rect(40.5, 0, 60.5, 20), { l: 'HT_DAT_O_Nhomnhao' });
  const topSib = lotFeat(rect(0, 20.5, 40, 40.5), { l: 'HT_DAT_O_Nhomnhao' });
  // Dải phân cách cây xanh rộng 4 m ở giữa đường (y = -14..-10)
  const median = lotFeat(rect(-5, -14, 45, -10), { l: 'HT-DAT-Cayxanhcongcong', n: 'CX-01' });
  // Lô đối diện ở y = -44..-24 (lộ giới thực = 24 m)
  const opp = lotFeat(rect(-5, -44, 45, -24), { l: 'HT_DAT_O_Nhomnhao' });

  const res = detectLotRoadAccess({
    lotGeom: lot,
    siblingLots: [leftSib, rightSib, topSib, median, opp],
    tier1Roads: [],
    tier2Roads: []
  });
  assert.equal(res.frontages.length, 1);
  assert.equal(res.frontages[0].tier, 3);
  assert.ok(Math.abs(res.frontages[0].widthM - 24) <= 0.5, 'Phải bỏ qua dải phân cách cây xanh, đo được ~24 m (thực tế: ' + res.frontages[0].widthM + ')');
}

// 6. Ca đặc biệt: đường đâm thẳng vuông góc vào lô đất → bỏ qua (không phát hiện)
{
  const lot = rect(0, 0, 30, 20);
  const leftSib = lotFeat(rect(-20.5, 0, -0.5, 20), { l: 'HT_DAT_O_Nhomnhao' });
  const rightSib = lotFeat(rect(30.5, 0, 50.5, 20), { l: 'HT_DAT_O_Nhomnhao' });
  const topSib = lotFeat(rect(0, 20.5, 30, 40.5), { l: 'HT_DAT_O_Nhomnhao' });
  // Đường cụt đâm vuông góc vào giữa cạnh dưới từ y = -35 đến y = -1
  const stabRoad = [line([[15, -35], [15, -1]], { tenduong: 'Kiệt cụt', logioi: '7' })];

  const res = detectLotRoadAccess({
    lotGeom: lot,
    siblingLots: [leftSib, rightSib, topSib],
    tier1Roads: stabRoad
  });
  assert.equal(res.frontages.length, 0, 'Đường đâm thẳng vuông góc vào lô phải bị bỏ qua');
}

// 7. Ca đặc biệt: lô nằm ngay sau lô bãi đỗ xe → bỏ qua (không phát hiện)
{
  const lot = rect(0, 0, 30, 20);
  const leftSib = lotFeat(rect(-20.5, 0, -0.5, 20), { l: 'HT_DAT_O_Nhomnhao' });
  const rightSib = lotFeat(rect(30.5, 0, 50.5, 20), { l: 'HT_DAT_O_Nhomnhao' });
  const topSib = lotFeat(rect(0, 20.5, 30, 40.5), { l: 'HT_DAT_O_Nhomnhao' });
  // Bãi đỗ xe nằm ngay phía trước cách 3 m, tim đường nằm sau bãi đỗ xe (y = -25)
  const parking = lotFeat(rect(0, -18, 30, -3), { l: 'QHDD_DAT_HTKT_Baidoxe', i: 'BDX-01' });
  const roadBehindParking = [line([[-10, -25], [40, -25]], { tenduong: 'Đường Đống Đa', logioi: '26' })];

  const res = detectLotRoadAccess({
    lotGeom: lot,
    siblingLots: [leftSib, rightSib, topSib, parking],
    tier1Roads: roadBehindParking
  });
  assert.equal(res.frontages.length, 0, 'Lô nằm ngay sau bãi đỗ xe phải bị bỏ qua');
}

// 8. HTML bảng thông tin lô
{
  const html = roadAccessHtml({
    frontages: [
      { tier: 1, roadName: 'Đường Đống Đa', widthM: 26, estimated: false },
      { tier: 3, roadName: 'Đường Ngô Gia Tự', widthM: 12, estimated: true }
    ]
  });
  assert.match(html, /Đường tiếp cận/);
  assert.match(html, /Đường Đống Đa/);
  assert.match(html, /26 m/);
  assert.match(html, /~12 m/);
  assert.equal(roadAccessHtml({ frontages: [] }), '');
}

// 8b. Nội dung nút chép: khối «- Chỉ giới đường đỏ:» theo mẫu anh Đồng (21/12)
{
  const base = {
    pickLevel: 'qhpk',
    lotCode: 'TM.B-35',
    landUse: 'Đất dịch vụ',
    projectFullName: 'Quy hoạch phân khu khu vực trung tâm phía Nam',
    decision: '1234/QĐ-UBND',
    decisionDate: '12/05/2024',
    agency: 'UBND tỉnh Thừa Thiên Huế',
    coverage: 40,
    floors: 5,
    far: 2
  };
  const oldText = buildLotCiteText(base);
  // Không có đường → giữ nguyên text cũ, không thêm mục trống
  assert.equal(roadAccessCiteSection({ frontages: [] }), '');
  assert.equal(roadAccessCiteSection(null), '');
  assert.equal(buildLotCiteText({ ...base, roadAccessText: roadAccessCiteSection({ frontages: [] }) }), oldText);
  assert.doesNotMatch(oldText, /Chỉ giới đường đỏ/);

  const sample = roadAccessCiteSection({
    frontages: [
      { tier: 1, roadName: 'Đường A', widthM: 13.5, crossSection: '3,0m + 7,5m + 3,0m' },
      { tier: 1, roadName: 'Đường B', widthM: 26, crossSection: '6,0m + 14,0m + 6,0m' },
      { tier: 1, roadName: '', widthM: 36, direction: 'Tây Nam', crossSection: '6,0m + 10,5m + 3,0m + 10,5m + 6,0m' }
    ]
  });
  assert.equal(sample, [
    '- Chỉ giới đường đỏ:',
    '',
    '- Đường A: 13,5m (3,0m + 7,5m + 3,0m);',
    '- Đường B: 26,0m (6,0m + 14,0m + 6,0m);',
    '- Đường quy hoạch phía Tây Nam: 36,0m (6,0m + 10,5m + 3,0m + 10,5m + 6,0m).'
  ].join('\n'));
  const full = buildLotCiteText({ ...base, roadAccessText: sample });
  assert.ok(full.startsWith(oldText + '\n- Chỉ giới đường đỏ:\n\n'), 'Khối chỉ giới nằm ngay sau các dòng thông tin lô');
  assert.ok(full.endsWith('6,0m).'));

  // Tên: không lặp «Đường Đường»; tên chung chung / không tên → định vị 8 hướng
  assert.equal(citeRoadName({ roadName: 'Đường Đường Lê Lợi' }), 'Đường Lê Lợi');
  assert.equal(citeRoadName({ roadName: 'Đường Ngô Gia Tự' }), 'Đường Ngô Gia Tự');
  assert.equal(citeRoadName({ roadName: 'Đường quy hoạch', direction: 'Đông Bắc' }), 'Đường quy hoạch phía Đông Bắc');
  assert.equal(citeRoadName({ roadName: 'Đường 13.5m', direction: 'Nam' }), 'Đường quy hoạch phía Nam');
  assert.equal(citeRoadName({ roadName: '', direction: 'Tây' }), 'Đường quy hoạch phía Tây');
  assert.deepEqual(
    [[0, 1], [1, 1], [1, 0], [1, -1], [0, -1], [-1, -1], [-1, 0], [-1, 1]].map(([x, y]) => compassDirection8(x, y)),
    ['Bắc', 'Đông Bắc', 'Đông', 'Đông Nam', 'Nam', 'Tây Nam', 'Tây', 'Tây Bắc']
  );

  // Lộ giới: dấu phẩy, không cách trước m; tầng 3 giữ dấu ~
  assert.equal(citeRoadWidth({ tier: 2, widthM: 19.5 }), '19,5m');
  assert.equal(citeRoadWidth({ tier: 1, widthM: 26 }), '26,0m');
  assert.equal(citeRoadWidth({ tier: 2, widthM: 22.75, widthRange: [19.5, 26] }), '19,5–26,0m');
  assert.equal(citeRoadWidth({ tier: 3, widthM: 11.5, estimated: true }), '~11,5m');

  // Mặt cắt: chỉ lấy từ nguồn thanhphanduong, không bịa
  assert.equal(crossSectionText({ thanhphanduong: '2m+6,5m+2m' }), '2,0m + 6,5m + 2,0m');
  assert.equal(crossSectionText({ thanhphanduong: '' }), '');
  assert.equal(crossSectionText({ kyhieumatcat: '6-6' }), '');
  const t3 = roadAccessCiteSection({ frontages: [{ tier: 3, roadName: 'Đường Ngô Gia Tự', widthM: 12, estimated: true, crossSection: '3,0m + 6,0m + 3,0m' }] });
  assert.equal(t3, '- Chỉ giới đường đỏ:\n\n- Đường Ngô Gia Tự: ~12,0m.');
  const one = roadAccessCiteSection({ frontages: [{ tier: 1, roadName: 'Đường Lê Lợi', widthM: 19 }] });
  assert.equal(one, '- Chỉ giới đường đỏ:\n\n- Đường Lê Lợi: 19,0m.');

  // Hướng thực tế từ hình học: cạnh dưới của lô → phía Nam, cạnh phải → phía Đông
  {
    const lot = rect(0, 0, 30, 20);
    const sibs = [
      lotFeat(rect(-20.5, 0, -0.5, 20), { l: 'HT_DAT_O_Nhomnhao' }),
      lotFeat(rect(0, 20.5, 30, 40.5), { l: 'HT_DAT_O_Nhomnhao' }),
      lotFeat(rect(-10, -40, 60, -15), { l: 'HT_DAT_O_Nhomnhao' }),
      lotFeat(rect(42, -5, 62, 25), { l: 'HT_DAT_O_Nhomnhao' })
    ];
    const r = detectLotRoadAccess({ lotGeom: lot, siblingLots: sibs, tier1Roads: [], tier2Roads: [] });
    const dirs = r.frontages.map((f) => f.direction).sort();
    assert.deepEqual(dirs, ['Nam', 'Đông']);
    const txt = roadAccessCiteSection(r);
    assert.match(txt, /Đường quy hoạch phía Nam: ~15,0m/);
    assert.match(txt, /Đường quy hoạch phía Đông: ~12,0m/);
  }

  // Mặt cắt thực tế từ lớp giao thông đồ án (tier 1) đi vào kết quả
  {
    const lot = rect(0, 0, 30, 20);
    const sibs = [
      lotFeat(rect(-20.5, 0, -0.5, 20), { l: 'HT_DAT_O_Nhomnhao' }),
      lotFeat(rect(30.5, 0, 50.5, 20), { l: 'HT_DAT_O_Nhomnhao' }),
      lotFeat(rect(0, 20.5, 30, 40.5), { l: 'HT_DAT_O_Nhomnhao' })
    ];
    const r = detectLotRoadAccess({
      lotGeom: lot,
      siblingLots: sibs,
      tier1Roads: [line([[-5, -6], [35, -6]], { tenduong: 'Đường Đinh Công Tráng', logioi: '10.5', thanhphanduong: '2m+6,5m+2m' })]
    });
    assert.equal(r.frontages.length, 1);
    assert.equal(r.frontages[0].tier, 1);
    assert.equal(roadAccessCiteSection(r), '- Chỉ giới đường đỏ:\n\n- Đường Đinh Công Tráng: 10,5m (2,0m + 6,5m + 2,0m).');
  }

  // Nút chép MapLibre lấy kết quả nhận diện (dùng chung cache với bảng thông tin)
  const toolsSrc = fs.readFileSync(new URL('../public/js/maplibre/lots/tools.js', import.meta.url), 'utf8');
  assert.match(toolsSrc, /roadAccessCiteSection\(await resolveLotRoadAccess\(map, feat\)\)/);
  assert.match(toolsSrc, /roadAccessText,/);
}

// 9. Kiểm tra file dữ liệu bảng lộ giới tầng 2 hợp lệ
{
  const qd = JSON.parse(fs.readFileSync(new URL('../public/data/road-widths-qd.json', import.meta.url), 'utf8'));
  assert.ok(qd.count >= 200, 'Bảng lộ giới QĐ phải có >= 200 tuyến đường');
  assert.equal(qd.roads['dong da']?.widthM, 26);
}

console.log('test-lot-road-access: ALL PASSED');
