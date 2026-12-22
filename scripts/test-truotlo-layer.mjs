/**
 * Pure-Node: lớp «Trượt lở đất đá 1:50.000» — dữ liệu + UI độc lập khỏi ngập.
 *   node scripts/test-truotlo-layer.mjs
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dataDir = path.join(root, 'public', 'data', 'truotlo');
const pub = path.join(root, 'public');

const FILES = [
  'diem_truot_lo.geojson',
  'vung_truot_lo_gd.geojson',
  'vung_ks_chitiet.geojson',
  'lu_quet.geojson',
  'xoi_lo_bo_song.geojson',
  'metadata.json'
];

const EXPECTED = {
  'diem_truot_lo.geojson': 205,
  'vung_truot_lo_gd.geojson': 134,
  'vung_ks_chitiet.geojson': 9,
  'lu_quet.geojson': 1,
  'xoi_lo_bo_song.geojson': 9
};

/** Phạm vi WGS84 TP Huế (nới nhẹ so với bbox metadata). */
const HUE = { minLng: 106.9, maxLng: 108.35, minLat: 15.9, maxLat: 16.7 };

const PHONE_RE = /(?:\+?84|0)\s*(?:\d[\s.()-]*){8,10}\d/;

function walkCoords(geom, visit) {
  if (!geom) return;
  const t = geom.type;
  const c = geom.coordinates;
  if (t === 'Point') visit(c);
  else if (t === 'MultiPoint' || t === 'LineString') c.forEach(visit);
  else if (t === 'MultiLineString' || t === 'Polygon') c.forEach((ring) => ring.forEach(visit));
  else if (t === 'MultiPolygon') c.forEach((poly) => poly.forEach((ring) => ring.forEach(visit)));
  else if (t === 'GeometryCollection') (geom.geometries || []).forEach((g) => walkCoords(g, visit));
}

function assertInHue(coord, file, i) {
  const [lng, lat] = coord;
  assert.ok(Number.isFinite(lng) && Number.isFinite(lat), `${file}#${i}: tọa độ không hợp lệ`);
  assert.ok(
    lng >= HUE.minLng && lng <= HUE.maxLng && lat >= HUE.minLat && lat <= HUE.maxLat,
    `${file}#${i}: ngoài phạm vi Huế (${lng},${lat})`
  );
}

function scanPhones(value, file, i) {
  if (value == null) return;
  if (typeof value === 'object') {
    for (const v of Object.values(value)) scanPhones(v, file, i);
    return;
  }
  const s = String(value);
  assert.ok(!PHONE_RE.test(s), `${file}#${i}: còn số điện thoại cá nhân «${s.slice(0, 40)}»`);
}

// —— 6 file JSON hợp lệ ——
for (const name of FILES) {
  const full = path.join(dataDir, name);
  assert.ok(fs.existsSync(full), `thiếu ${name}`);
  const raw = fs.readFileSync(full, 'utf8');
  const j = JSON.parse(raw);
  assert.ok(j && typeof j === 'object', `${name}: JSON object`);
}

let total = 0;
for (const [name, n] of Object.entries(EXPECTED)) {
  const j = JSON.parse(fs.readFileSync(path.join(dataDir, name), 'utf8'));
  assert.equal(j.type, 'FeatureCollection', `${name}: FeatureCollection`);
  assert.equal(j.features.length, n, `${name}: ${n} đối tượng`);
  total += j.features.length;
  j.features.forEach((f, i) => {
    walkCoords(f.geometry, (c) => assertInHue(c, name, i));
    scanPhones(f.properties, name, i);
  });
  if (name === 'vung_truot_lo_gd.geojson') {
    for (const f of j.features) {
      const m = f.properties?.muc_do;
      assert.ok(m === 0 || m === 1 || m === '0' || m === '1', 'muc_do ∈ {0,1}');
      assert.ok(f.properties?.ten, 'vùng GD có ten');
      assert.ok(String(f.properties?.xa_2025 || '').trim(), 'vùng GD có xa_2025');
    }
  }
  if (name === 'vung_ks_chitiet.geojson') {
    for (const f of j.features) {
      assert.ok(f.properties?.ten, 'vùng KS có ten');
      assert.ok(String(f.properties?.xa_2025 || '').trim(), 'vùng KS có xa_2025');
    }
  }
}
assert.equal(total, 358, 'đủ 358 đối tượng (205+134+9+1+9)');

const meta = JSON.parse(fs.readFileSync(path.join(dataDir, 'metadata.json'), 'utf8'));
assert.match(JSON.stringify(meta), /7323\/SNNMT-TN/, 'metadata ghi nguồn 7323/SNNMT-TN');

// —— Module UI độc lập khỏi ngập ——
const mod = fs.readFileSync(path.join(pub, 'js/maplibre/truotLoGl.js'), 'utf8');
assert.match(mod, /chk_truotlo/, 'truotLoGl gắn #chk_truotlo');
assert.match(mod, /independentFromFlood:\s*true/, 'đánh dấu tách khỏi ngập');
assert.doesNotMatch(mod, /chk_flood|chk_sarflood|floodSim|setFlood/, 'không gắn lớp ngập');
assert.match(mod, /diem_truot_lo\.geojson/, 'nguồn điểm trượt lở');
assert.match(mod, /vung_truot_lo_gd\.geojson/, 'nguồn vùng GD');
assert.match(mod, /vung_ks_chitiet\.geojson/, 'nguồn vùng KS');
assert.match(mod, /lu_quet\.geojson/, 'nguồn lũ quét');
assert.match(mod, /xoi_lo_bo_song\.geojson/, 'nguồn xói lở');
assert.match(mod, /truotLoLegend|Chú giải/, 'có chú giải');
assert.match(mod, /7323\/SNNMT-TN/, 'ghi chú nguồn 7323/SNNMT-TN');
assert.match(mod, /pointPopupHtml|polyPopupHtml|truotlo-popup/, 'có popup');
assert.match(mod, /function polyPopupHtml\(p,\s*lid\)/, 'polyPopupHtml nhận lid');
assert.match(mod, /polyPopupHtml[\s\S]*xa_2025/, 'popup vùng hiện xa_2025');
assert.match(mod, /Xã\/Phường 2025/, 'nhãn Xã/Phường 2025 trong popup');
assert.match(mod, /Vùng trượt lở giải đoán/, 'chú giải / popup dùng «giải đoán»');
assert.doesNotMatch(mod, /giao động/, 'không còn lỗi chính tả «giao động»');
assert.match(mod, /truotlo-advice/, 'khối khuyến cáo popup vùng');
assert.match(mod, /Mức 1 — Ưu tiên kiểm tra thực địa/, 'nhãn muc_do=1 rõ ràng');
assert.match(mod, /Mức 0 — Vùng giải đoán mức thường/, 'nhãn muc_do=0 rõ ràng');
assert.match(mod, /env-truotlo-hover/, 'nguồn hover');
assert.match(mod, /#fde047/, 'viền/vòng hover vàng');
assert.match(mod, /mousemove/, 'hover qua mousemove');
assert.match(mod, /lazy|loadAll|cache/, 'lazy-load + cache');
assert.match(mod, /#ea580c/, 'màu muc_do=1');
assert.match(mod, /#f59e0b/, 'màu muc_do=0');
assert.match(mod, /#9333ea/, 'viền vùng KS');
assert.match(mod, /#0284c7/, 'màu lũ quét');
assert.match(mod, /#0d9488/, 'màu xói lở');
assert.match(mod, /#b91c1c/, 'màu rủi ro cao');

const css = fs.readFileSync(path.join(pub, 'css/style.css'), 'utf8');
assert.match(css, /\.truotlo-advice/, 'CSS .truotlo-advice');
assert.match(css, /\.truotlo-popup/, 'CSS .truotlo-popup');

const axes = fs.readFileSync(path.join(pub, 'js/maplibre/axesUi.js'), 'utf8');
assert.match(axes, /initTruotLoGl/, 'axesUi gắn initTruotLoGl');
assert.match(axes, /from '\.\/truotLoGl\.js'/, 'import truotLoGl độc lập');

const html = fs.readFileSync(path.join(pub, 'index.html'), 'utf8');
assert.match(html, /id="chk_truotlo"/, 'HTML có chk_truotlo');
assert.match(html, /Trượt lở đất đá 1:50\.000/, 'nhãn lớp đúng');
assert.match(html, /id="chk_flood"/, 'chk_flood vẫn riêng');
assert.ok(
  html.indexOf('chk_truotlo') !== html.indexOf('chk_flood'),
  'checkbox trượt lở tách khỏi checkbox ngập'
);

const shellM = fs.readFileSync(path.join(pub, 'js/gbaVersion.js'), 'utf8')
  .match(/export const SHELL_V = '(2026\d{4}[a-z]+)'/);
assert.ok(shellM, 'gbaVersion.js SHELL_V dạng 2026\\d{4}[a-z]+');
const shellV = shellM[1];
assert.match(
  fs.readFileSync(path.join(pub, 'sw.js'), 'utf8'),
  new RegExp(`const SHELL_V = '${shellV}'`),
  `sw.js SHELL_V khớp ${shellV}`
);
assert.equal(
  (html.match(new RegExp(shellV, 'g')) || []).length,
  3,
  `index.html phải có đúng 3 chỗ SHELL_V ${shellV}`
);
assert.equal(
  (html.match(new RegExp(`\\?v=${shellV}`, 'g')) || []).length,
  2,
  `index.html có 2 ?v=${shellV} (css + app.js)`
);

console.log('test-truotlo-layer: ok');
