/**
 * Hồi quy chọn nhiều lô (≥3) theo từng cấp: QHC10K / QHPK / QHCT / QH756.
 * Mô phỏng khóa geometry + toggle + sticky sau ≥2 lô (không cần Shift).
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(join(root, rel), 'utf8');

const eng = read('public/js/mapEngine.js');
const qhc = read('public/js/qhc2045Layer.js');
const qhct = read('public/js/qhctLayer.js');
const qh756 = read('public/js/qh756SddLayer.js');

// Mọi cấp quy hoạch đất đều vào clickLandLot (cùng isLandMultiPick).
assert.match(qhc, /pickLevel: 'qhc10'/);
assert.match(qhc, /pickLevel: 'qhc25'/);
assert.match(qhc, /clickLandLot\(lot, m, e/);
assert.match(qhc, /markQhcLotHandled/);
assert.match(qhc, /qhcLotHandledAt/);
assert.match(qhc, /performance\.now\(\) - qhcLotHandledAt < 120/);
assert.match(qhc, /openLotPopup\(p\._feature \|\| f, latlngOfLot\(p, latlng\), opts, mapHost/);
assert.match(qhc, /openVisionPopup\(p\._feature \|\| f, latlngOfLot\(p, latlng\), mapHost/);
assert.match(qhct, /pickLevel: 'qhct'/);
assert.match(qhct, /clickLandLot\(lot, m, e/);
assert.match(qh756, /pickLevel: 'qh756'/);
assert.match(qh756, /clickLandLot\(lotOf\(f\), host, e\)/);
assert.match(eng, /landLotShape[\s\S]*clickLandLot\(p, m, e\)/);
assert.match(eng, /function isLandMultiPick/);
assert.match(eng, /isLandMultiPick\(e, p, m\)/);
assert.match(eng, /lotGeomKeyIds/);
assert.match(eng, /selectedLandLots\.length < 2/);
assert.match(eng, /lastLandPickKey/);
assert.match(eng, /now - lastLandPickAt < 150/);
assert.match(eng, /closeOnClick: stick \? false/);
assert.match(qhc, /function deferQhcLot/);
assert.match(qhc, /qhcLotDeferAt/);
assert.match(read('public/js/app.js'), /qhcClick\(e, targetMap\)\) return;[\s\S]{0,220}popupAt < 300/);

/** Mô phỏng landLotKey + toggleLandLotSelection (cùng quy ước geometry WeakMap). */
function makePicker() {
  const geomIds = new WeakMap();
  let seq = 0;
  const keyOf = (p) => {
    const g = p?.geometry;
    if (g && typeof g === 'object') {
      let gid = geomIds.get(g);
      if (gid == null) {
        gid = `g${++seq}`;
        geomIds.set(g, gid);
      }
      return [p.phase || '', p.file || '', p.id || '', gid, p.pickLevel || ''].join('|');
    }
    return [p.phase || '', p.file || '', p.id || '', p.layer || '', p.pickLevel || ''].join('|');
  };
  let selected = [];
  let level = null;
  const toggle = (p) => {
    const lv = p.pickLevel;
    if (level && level !== lv) selected = [];
    level = lv;
    const key = keyOf(p);
    const i = selected.findIndex((x) => x.key === key);
    if (i >= 0) selected.splice(i, 1);
    else selected.push({ key, p });
    if (!selected.length) level = null;
    return selected.length;
  };
  const sticky = (p) => selected.length >= 2 && level === p.pickLevel;
  return { toggle, sticky, count: () => selected.length, keys: () => selected.map((x) => x.key) };
}

function poly(i) {
  // Mỗi lô một geometry object riêng (giống feature.geometry trên bản đồ).
  return {
    type: 'Polygon',
    coordinates: [[[107.5 + i * 0.001, 16.4], [107.5 + i * 0.001, 16.401], [107.501 + i * 0.001, 16.401], [107.5 + i * 0.001, 16.4]]]
  };
}

function lotsFor(pickLevel, file, n = 4) {
  return Array.from({ length: n }, (_, i) => ({
    phase: 'QH',
    file,
    id: `${pickLevel}-${i}`,
    pickLevel,
    layer: 'Đất ở',
    name: 'Đất ở',
    geometry: poly(i)
  }));
}

for (const [pickLevel, file] of [
  ['qhc10', 'QHC 1/10.000'],
  ['qhpk', 'QHPK mẫu'],
  ['qhct', 'QHCT 1/500'],
  ['qh756', 'QH756']
]) {
  const pick = makePicker();
  const lots = lotsFor(pickLevel, file, 4);
  // Cùng tên/layer nhưng geometry khác → 4 khóa khác nhau.
  assert.equal(new Set(lots.map((p) => {
    const g = p.geometry;
    return `${p.id}|${g.coordinates[0][0][0]}`;
  })).size, 4);

  assert.equal(pick.toggle(lots[0]), 1);
  assert.equal(pick.toggle(lots[1]), 2);
  assert.ok(pick.sticky(lots[2]), `${pickLevel}: sticky sau 2 lô`);
  assert.equal(pick.toggle(lots[2]), 3, `${pickLevel}: lô 3 cộng vào`);
  assert.equal(pick.toggle(lots[3]), 4, `${pickLevel}: lô 4 cộng vào`);
  assert.equal(pick.keys().length, new Set(pick.keys()).size, `${pickLevel}: không trùng key`);
  // Bấm lại lô 2 → bỏ chọn, còn 3.
  assert.equal(pick.toggle(lots[1]), 3);
}

// Cùng id/layer/tên nhưng geometry khác (lỗi cũ: coi là 1 lô).
{
  const pick = makePicker();
  const a = { phase: 'QH', file: 'da', id: 'DXF-001', pickLevel: 'qhpk', layer: 'O', name: 'O', geometry: poly(1) };
  const b = { phase: 'QH', file: 'da', id: 'DXF-001', pickLevel: 'qhpk', layer: 'O', name: 'O', geometry: poly(2) };
  const c = { phase: 'QH', file: 'da', id: 'DXF-001', pickLevel: 'qhpk', layer: 'O', name: 'O', geometry: poly(3) };
  assert.equal(pick.toggle(a), 1);
  assert.equal(pick.toggle(b), 2);
  assert.equal(pick.toggle(c), 3);
}

// preclick xếp xóa tập chọn theo epoch cũ; pick phải tăng epoch trước khi microtask xóa
// thì lô thứ 3 không bị kéo về 1.
{
  let epoch = 2;
  let selected = ['a', 'b'];
  const queuedEpoch = epoch;
  const clearIfStale = () => { if (epoch === queuedEpoch) selected = []; };
  epoch += 1;
  selected = [...selected, 'c'];
  clearIfStale();
  assert.deepEqual(selected, ['a', 'b', 'c']);
}

console.log('land multi pick ok');
