/**
 * ĐCCB MapLibre: (1) màu/hoa văn TT16 không tô đen; (2) đồ án gốc nạp trước, ĐCCB phủ sau.
 * Node thuần <1s — không Playwright/WebGL.
 *
 *   node scripts/test-dccb-color-load-order.mjs
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

globalThis.window = globalThis.window || { dispatchEvent() {} };
globalThis.CustomEvent = globalThis.CustomEvent || class {
  constructor(type, init) { this.type = type; this.detail = init?.detail; }
};

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

const {
  isUnusableLandFill,
  resolveAdjustLotKey,
  resolveAdjustLotPaint,
  adjustLotProps,
  basePlanSourceIdForLevel,
  isAdjustBasePlanReady,
  nextBasePlanReadyLatch
} = await import('../public/js/maplibre/adjustLotPaint.js');
const { TT16_STYLES, setLotOpacity } = await import('../public/js/tt16Symbols.js');
const { imageIdForKey } = await import('../public/js/maplibre/tt16Images.js');

setLotOpacity(0);

// ——— 1) Màu / hoa văn: không đen, khớp QHPK/TT16 ———
assert.equal(isUnusableLandFill('#000'), true);
assert.equal(isUnusableLandFill('#000000'), true);
assert.equal(isUnusableLandFill('#111'), true);
assert.equal(isUnusableLandFill('#FFD400'), false);
assert.equal(isUnusableLandFill(TT16_STYLES['O-NO'].color), false);

// Lô ĐCCB chỉ có tone CAD đen + layer nhà ở → dùng màu O-NO, không #000.
const blackToneLot = {
  layer: 'QHDD_Datnhao',
  name: 'NO-01',
  tone: '#000000',
  color: '#000000'
};
assert.equal(resolveAdjustLotKey(blackToneLot), 'O-NO');
const solid = resolveAdjustLotPaint(blackToneLot, { detailed: false });
assert.notEqual(solid.fill.toLowerCase(), '#000000');
assert.notEqual(solid.fill.toLowerCase(), '#000');
assert.equal(solid.fill, TT16_STYLES['O-NO'].color);
assert.equal(solid.pattern, '');
assert.ok(solid.fillOpacity > 0, 'z thấp: tô đặc, không trong suốt');

// loaiDat / kyHieu / color giống props tile QHPK.
const props = adjustLotProps({
  loaiDat: 'O-NO',
  kyHieu: 'NO12',
  color: '#000000',
  name: 'Lô thử'
}, 'qhpk-a-6cfacf24');
assert.equal(props.loai_dat, 'O-NO');
assert.equal(props.ky_hieu, 'NO12');
assert.equal(props.c, '#000000');

// z≥16: chỉ gắn pattern khi sprite có; thiếu ảnh → tô đặc màu TT16 (không fill-pattern → không đen MapLibre).
const withPat = resolveAdjustLotPaint(
  { layer: 'QHDD_Datnhao', name: 'NO-02', pattern: 'O-NO' },
  { detailed: true, images: new Set(['O-NO']) }
);
assert.equal(withPat.pattern, 'O-NO');
assert.equal(withPat.patternId, imageIdForKey('O-NO'));
assert.ok(!isUnusableLandFill(withPat.fill));

const noSprite = resolveAdjustLotPaint(
  { layer: 'QHDD_Datnhao', name: 'NO-03', pattern: 'O-NO', tone: '#000' },
  { detailed: true, images: new Set(), hasImage: () => false }
);
assert.equal(noSprite.pattern, '', 'thiếu sprite: không set pattern (tránh tô đen)');
assert.equal(noSprite.fill, TT16_STYLES['O-NO'].color);
assert.ok(noSprite.fillOpacity > 0);

// QHPK Khu A: CTR → O-NO (cùng schemeLotCodeRule với lớp gốc).
const ctr = resolveAdjustLotPaint(
  { layer: 'Đất ở hỗn hợp', name: 'Đất ở hỗn hợp CTR18 – QHPK A #14', tone: '#000000' },
  { detailed: false, slug: 'qhpk-a-6cfacf24' }
);
assert.equal(ctr.key, 'O-NO');
assert.equal(ctr.fill, TT16_STYLES['O-NO'].color);

// Nối dây runtime: adjustGl dùng resolveAdjustLotPaint + registerTt16Images; không ẩn layer.
const gl = read('public/js/maplibre/adjustGl.js');
assert.match(gl, /resolveAdjustLotPaint/);
assert.match(gl, /registerTt16Images/);
assert.doesNotMatch(gl, /visibility:\s*['"]none['"]/);
assert.match(gl, /'fill-pattern': \['concat', 'tt16-', \['get', 'pattern'\]\]/);

const al = read('public/js/adjustLayer.js');
assert.match(al, /resolveAdjustLotKey/);
assert.match(al, /parentBaseReady/);
assert.match(al, /isAdjustBasePlanReady/);
assert.match(al, /watchBasePlanThenRefresh/);
assert.match(al, /basePlanSourceIdForLevel/);
// patternKey chỉ khóa TT16 có pattern — không landPatternKey \|\| lot\.pattern thô.
assert.match(al, /patternKey: key && TT16_STYLES\[key\]\?\.pattern \? key : ''/);

// ——— 2) Thứ tự tải: base plan trước, ĐCCB sau ———
assert.equal(basePlanSourceIdForLevel('QHPK'), 'plan-qhpk_2000');
assert.equal(basePlanSourceIdForLevel('QHC'), 'plan-qhc_10000');
assert.equal(basePlanSourceIdForLevel('QHCT'), 'plan-qhct_500');

assert.equal(isAdjustBasePlanReady({ engine: 'leaflet' }), true, 'Leaflet không chặn');
assert.equal(isAdjustBasePlanReady({
  engine: 'maplibre', parentShown: true, sourceId: 'plan-qhpk_2000',
  sourceMounted: false, sourceLoaded: false
}), false, 'chưa mount nguồn gốc → chưa phủ ĐCCB');
assert.equal(isAdjustBasePlanReady({
  engine: 'maplibre', parentShown: true, sourceId: 'plan-qhpk_2000',
  sourceMounted: true, sourceLoaded: false
}), false, 'nguồn chưa load xong → chưa phủ ĐCCB');
assert.equal(isAdjustBasePlanReady({
  engine: 'maplibre', parentShown: true, sourceId: 'plan-qhpk_2000',
  sourceMounted: true, sourceLoaded: true, tilesLoaded: false
}), false, 'tile viewport chưa xong → chờ');
assert.equal(isAdjustBasePlanReady({
  engine: 'maplibre', parentShown: true, sourceId: 'plan-qhpk_2000',
  sourceMounted: true, sourceLoaded: true, tilesLoaded: true
}), true, 'gốc đã nạp → được phủ ĐCCB lên trên');
assert.equal(isAdjustBasePlanReady({
  engine: 'maplibre', parentShown: false, sourceId: 'plan-qhpk_2000',
  sourceMounted: true, sourceLoaded: true
}), false, 'đồ án cha ẩn → không hiện ĐCCB');

// Đã từng sẵn sàng: không ẩn khi areTilesLoaded / isSourceLoaded tạm false.
assert.equal(isAdjustBasePlanReady({
  engine: 'maplibre', parentShown: true, sourceId: 'plan-qhpk_2000',
  sourceMounted: true, sourceLoaded: false, tilesLoaded: false, stayReady: true
}), true, 'stayReady: giữ ĐCCB khi tile tạm reload');
assert.equal(isAdjustBasePlanReady({
  engine: 'maplibre', parentShown: true, sourceId: 'plan-qhpk_2000',
  sourceMounted: false, sourceLoaded: false, tilesLoaded: false, stayReady: true
}), false, 'unmount nguồn → bỏ stayReady');

let latch = new Set();
latch = nextBasePlanReadyLatch(latch, { sourceId: 'plan-qhpk_2000', sourceMounted: true, ready: true });
assert.ok(latch.has('plan-qhpk_2000'));
latch = nextBasePlanReadyLatch(latch, { sourceId: 'plan-qhpk_2000', sourceMounted: true, ready: false });
assert.ok(latch.has('plan-qhpk_2000'), 'parent tạm không ready không xóa latch');
latch = nextBasePlanReadyLatch(latch, { sourceId: 'plan-qhpk_2000', sourceMounted: false, ready: false });
assert.equal(latch.has('plan-qhpk_2000'), false, 'unmount mới xóa latch');

// visible() trên MapLibre gọi parentBaseReady — ĐCCB không vẽ trước base; có latch ổn định.
assert.match(al, /if \(isMapLibreEngine\(\) && !parentBaseReady\(it\)\)/);
assert.match(al, /watchBasePlanThenRefresh\(\)/);
assert.match(al, /return false;/);
assert.match(al, /baseReadyLatch/);
assert.match(al, /nextBasePlanReadyLatch/);
assert.match(al, /stayReady/);

console.log('test-dccb-color-load-order: ok');
