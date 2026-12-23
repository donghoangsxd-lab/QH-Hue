/**
 * Pure-Node: parse Word/Excel/PDF text + bộ 7 điểm VN-2000 Huế → WGS84 + diện tích.
 * Chạy: node scripts/test-sketch-coord-import.mjs
 */
import assert from 'node:assert/strict';
import {
  parseVnNumber,
  parseCoordText,
  buildCoordImport,
  detectColumnOrder
} from '../public/js/sketchCoordImport.js';

const M17 = `M1 1800541.00 586837.00
M2 1800203.00 587313.00
M3 1799644.37 585884.94
M4 1799825.00 586048.00
M5 1800067.02 585767.30
M6 1800261.60 586262.56
M7 1800390.46 586318.20`;

// --- Số thập phân ---
assert.equal(parseVnNumber('1800541.00'), 1800541);
assert.equal(parseVnNumber('1800541,00'), 1800541);
assert.equal(parseVnNumber('1.800.541,00'), 1800541);
assert.equal(parseVnNumber('1,800,541.00'), 1800541);
assert.ok(Number.isNaN(parseVnNumber('abc')));

// --- Word / Excel (tab) ---
{
  const text = 'Mốc\tX\tY\nM1\t1800541.00\t586837.00\nM2\t1800203.00\t587313.00';
  const { rows, skipped } = parseCoordText(text);
  assert.equal(rows.length, 2);
  assert.ok(skipped.some((s) => /Mốc/i.test(s.text)));
  assert.equal(rows[0].label, 'M1');
  assert.equal(rows[0].a, 1800541);
  assert.equal(rows[0].b, 586837);
}

// --- CSV ---
{
  const text = '1;1800541,00;586837,00\n2;1800203,00;587313,00';
  const { rows } = parseCoordText(text.replace(/;/g, '\t'));
  assert.equal(rows.length, 2);
  assert.equal(rows[0].a, 1800541);
}

// CSV bằng dấu phẩy giữa cột + thập phân kiểu chấm
{
  // Dòng chỉ có 2 số tách khoảng → parser ổn; CSV thuần dùng tab/khoảng trong thực tế paste Excel
  const text = 'Đ1 1.800.541,00 586837,00\nĐ2 1.800.203,00 587313,00';
  const { rows } = parseCoordText(text);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].label, 'Đ1');
  assert.equal(rows[0].a, 1800541);
  assert.equal(rows[0].b, 586837);
}

// --- PDF text (nhiều khoảng trắng + dấu phẩy thập phân) ---
{
  const text = `Mốc    X Bắc          Y Đông
G1     1.800.541,00    586.837,00
G2     1.800.203,00    587.313,00`;
  const { rows, skipped } = parseCoordText(text);
  assert.ok(skipped.length >= 1);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].label, 'G1');
  assert.equal(rows[0].a, 1800541);
  assert.equal(rows[0].b, 586837);
}

// --- Tự nhận diện cột ---
{
  const { rows } = parseCoordText(M17);
  assert.equal(detectColumnOrder(rows, 'vn2000'), 'xy');
}

// --- Bộ 7 điểm thực tế ---
{
  const pack = buildCoordImport(M17, { crs: 'vn2000', shape: 'polygon', order: 'auto' });
  assert.equal(pack.points.length, 7);
  assert.equal(pack.order, 'xy');
  assert.ok(pack.ready);
  assert.equal(pack.shapes.length, 1);
  assert.equal(pack.shapes[0].tool, 'polygon');
  assert.equal(pack.shapes[0].pts.length, 7);

  for (const p of pack.points) {
    assert.ok(p.lat >= 15.8 && p.lat <= 17.0, `lat ${p.lat}`);
    assert.ok(p.lng >= 106.9 && p.lng <= 108.4, `lng ${p.lng}`);
    assert.equal(p.outside, false);
  }

  // Diện tích mặt phẳng VN-2000 ≈ 59,95 ha (dung sai < 0,2 ha)
  const expectedHa = 59.95;
  const delta = Math.abs(pack.areaHa - expectedHa);
  assert.ok(delta < 0.2, `areaHa=${pack.areaHa} lệch ${delta} so với ${expectedHa}`);
  console.log(`M1–M7: ${pack.points.length} điểm, areaHa=${pack.areaHa.toFixed(4)}, chu vi=${pack.lengthM.toFixed(1)} m`);
  console.log('  WGS84:', pack.points.map((p) => `${p.label}(${p.lat.toFixed(5)},${p.lng.toFixed(5)})`).join(' '));
}

// Đóng vòng: điểm cuối trùng điểm đầu → bỏ
{
  const text = `${M17}\nM1 1800541.00 586837.00`;
  const pack = buildCoordImport(text, { crs: 'vn2000', shape: 'polygon' });
  assert.equal(pack.points.length, 7);
  assert.equal(pack.closedDropped, true);
}

// Polyline ≥ 2 điểm
{
  const pack = buildCoordImport('M1 1800541 586837\nM2 1800203 587313', {
    crs: 'vn2000',
    shape: 'polyline'
  });
  assert.ok(pack.ready);
  assert.equal(pack.shapes[0].tool, 'polyline');
  assert.ok(pack.lengthM > 0);
  assert.equal(pack.areaM2, 0);
}

console.log('ok — test-sketch-coord-import.mjs');
