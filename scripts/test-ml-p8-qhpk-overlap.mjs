// P8 MapLibre parity Leaflet (Node unit/wiring test — không mở trình duyệt WebGL):
//  (1) Chồng lấn / thay thế QHPK: rê vào đồ án QHPK cũ → gạch chéo đỏ phần giao + tooltip «Vùng chồng … Đã được thay thế bởi …»;
//      canvas gạch + tooltip pointer-events:none (không nuốt click lô).
//  (2) Đang xem hồ sơ đồ án (brief mở) → bấm lô vẫn chọn lô, mở thẻ lô, viền chọn hiện.
//  node scripts/test-ml-p8-qhpk-overlap.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pointInGeom } from '../public/js/qhpkOverlap.js';
import {
  installOverlapPairs, setOverlapHover, revealRows, revealTip, qhpkOverlapTipAllowed
} from '../public/js/qhpkOverlapIndex.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

// ---- Wiring MapLibre ----
const ov = read('public/js/maplibre/qhpkOverlapGl.js');
const axes = read('public/js/maplibre/axesUi.js');
assert.match(axes, /import \{[^}]*initQhpkOverlapGl[^}]*\} from '\.\/qhpkOverlapGl\.js'/, 'axesUi import overlap GL');
assert.match(axes, /initQhpkOverlapGl\(mapGl\(\)\)/, 'khởi tạo overlap GL khi boot MapLibre');
assert.ok(ov.includes("from '../qhpkOverlapIndex.js'"), 'dùng chung dữ liệu vùng chồng với Leaflet');
assert.match(ov, /revealRows\(\)/, 'gạch chỉ của đồ án cũ đang rê (revealRows như Leaflet)');
assert.match(ov, /revealTip\(/, 'tooltip dùng revealTip như Leaflet');
assert.match(ov, /qhpkOverlapTipAllowed\(/, 'chỉ hiện khi cấp QHPK + lớp QHPK bật');
assert.match(ov, /#ef4444/, 'gạch chéo đỏ như Leaflet');
assert.match(ov, /pointer-events:none/, 'canvas gạch / tooltip không bắt chuột');
assert.match(ov, /const isLoser = \(p\) => !!\(p && p\.slug && loserSlugs\.has\(p\.slug\)\)/, 'isLoser dựa trên tập đồ án cũ ổn định');
assert.match(ov, /if \(!isLoser\(hit\.line\) && isLoser\(hit\.interior\)\) proj = hit\.interior;/, 'mép chung vùng chồng: ưu tiên đồ án cũ ở trong lòng');
assert.match(ov, /loserSlugs\.add\(p\.loser\.slug\)/, 'ghi nhận đồ án cũ từ các cặp chồng');
assert.match(ov, /document\.addEventListener\(LEVEL_EVENT, \(\) => \{ if \(!qhpkOverlapTipAllowed\(overlapTipCtxGl\(mapRef\)\)\) clearAll\(\); else refreshRows\(\); \}\)/, 'đổi cấp rời QHPK thì bỏ gạch / tooltip ngay');
assert.match(ov, /map\.on\('mousemove', onMove\)/, 'rê chuột trên bản đồ MapLibre');
assert.match(read('public/css/style.css'), /\.qhpk-overlap-tip-gl \{/, 'CSS tooltip GL');
const tipCss = read('public/css/style.css').slice(read('public/css/style.css').indexOf('.qhpk-overlap-tip-gl {'));

// ---- Click lô khi đang xem hồ sơ đồ án ----
const lots = read('public/js/maplibre/lots/index.js');
const clickBody = lots.slice(lots.indexOf('const onClick = (e) => {'), lots.indexOf("map.on('click', onClick);"));
assert.ok(clickBody.length > 100, 'tìm thấy handler click lô');
assert.doesNotMatch(clickBody, /focusedProject|plan-brief-open|projectBrief/, 'click lô không bị chặn khi đang xem hồ sơ đồ án');
assert.match(lots, /maplibre-lots-outline/, 'có nguồn viền chọn lô');

// ---- Logic vùng chồng trên dữ liệu thật ----
const data = JSON.parse(read('public/data/qhpk-overlaps.json'));
const pairs = installOverlapPairs(data.pairs);
assert.ok(pairs.length >= 1, 'có cặp chồng QHPK');
const pair = pairs.find((q) => q.loser?.slug === 'qhpk-thuy-xuan-38831d2c' && q.winner?.slug === 'qhpk-tt-phia-tay-8e910b7b');
assert.ok(pair, 'có cặp chồng Thủy Xuân × TT phía Tây');

function interiorPoint(p) {
  const [x0, y0, x1, y1] = p.bbox;
  for (let i = 1; i < 40; i += 1) for (let j = 1; j < 40; j += 1) {
    const lng = x0 + ((x1 - x0) * i) / 40;
    const lat = y0 + ((y1 - y0) * j) / 40;
    if (pointInGeom(lng, lat, p.geom)) return [lng, lat];
  }
  return null;
}
const inside = interiorPoint(pair);
assert.ok(inside, 'tìm được điểm trong vùng chồng');
const qhpkCtx = { levelId: 'qhpk', qhpkLayerOn: true };
assert.equal(qhpkOverlapTipAllowed(qhpkCtx), true);
assert.equal(qhpkOverlapTipAllowed({ levelId: 'qhc10', qhpkLayerOn: true }), false, 'sang QHC thì không hiện');
assert.equal(qhpkOverlapTipAllowed({ levelId: 'qhpk', qhpkLayerOn: false }), false, 'tắt lớp QHPK thì không hiện');

const tip = revealTip(inside[0], inside[1], qhpkCtx);
assert.match(tip, /Vùng chồng/, 'tooltip vùng chồng');
assert.match(tip, /Đã được thay thế bởi/, 'tooltip ghi đồ án thay thế như Leaflet');
assert.equal(revealTip(inside[0], inside[1], { levelId: 'qhc10' }), '', 'ngoài cấp QHPK không có tooltip');
assert.equal(revealTip(pair.bbox[0] - 1, pair.bbox[1] - 1, qhpkCtx), '', 'ngoài vùng giao không có tooltip');

// Rê đồ án cũ (bị thay thế) → có hàng gạch; rê đồ án mới → không gạch.
setOverlapHover({ slug: pair.loser.slug });
const rowsLoser = revealRows();
assert.ok(rowsLoser.length >= 1, 'rê đồ án QHPK cũ thì có phần gạch chéo');
assert.ok(rowsLoser.every((r) => r.geom), 'hàng gạch có hình học vùng giao');
setOverlapHover({ slug: pair.winner.slug });
assert.equal(revealRows().length, 0, 'rê đồ án mới (thay thế) thì không gạch');
setOverlapHover(null);
assert.equal(revealRows().length, 0, 'rời đồ án thì bỏ gạch');

// Mọi cặp đều có loser/winner/geom hợp lệ.
for (const p of pairs) {
  assert.ok(p.loser?.slug && p.winner?.slug && p.geom, 'cặp chồng đủ loser/winner/geom');
  assert.notEqual(p.loser.slug, p.winner.slug);
}

console.log('test-ml-p8-qhpk-overlap ok (node)', JSON.stringify({ pairs: pairs.length, rowsLoser: rowsLoser.length }));

