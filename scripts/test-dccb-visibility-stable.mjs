/**
 * Ranh ĐCCB QHPK không được ẩn sau lần hiện đầu chỉ vì tile tạm reload.
 * Node thuần — không Playwright/WebGL.
 *
 *   node scripts/test-dccb-visibility-stable.mjs
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

const {
  isAdjustBasePlanReady,
  nextBasePlanReadyLatch
} = await import('../public/js/maplibre/adjustLotPaint.js');

const sid = 'plan-qhpk_2000';

// Lần đầu: chờ mount + load + tiles (tránh ĐCCB hiện trước đồ án gốc).
assert.equal(isAdjustBasePlanReady({
  engine: 'maplibre', parentShown: true, sourceId: sid,
  sourceMounted: true, sourceLoaded: true, tilesLoaded: false
}), false);

assert.equal(isAdjustBasePlanReady({
  engine: 'maplibre', parentShown: true, sourceId: sid,
  sourceMounted: true, sourceLoaded: true, tilesLoaded: true
}), true);

// Sau khi latch: zoom / lớp nền / PMTiles khác tải → areTilesLoaded false không được ẩn ĐCCB.
let latch = nextBasePlanReadyLatch(new Set(), { sourceId: sid, sourceMounted: true, ready: true });
assert.ok(latch.has(sid));

assert.equal(isAdjustBasePlanReady({
  engine: 'maplibre',
  parentShown: true,
  sourceId: sid,
  sourceMounted: true,
  sourceLoaded: false,
  tilesLoaded: false,
  stayReady: latch.has(sid)
}), true, 'ĐCCB giữ hiện khi tile viewport tạm chưa xong');

// parentShown false → ẩn đúng nghiệp vụ; latch nguồn vẫn giữ để bật lại nhanh.
assert.equal(isAdjustBasePlanReady({
  engine: 'maplibre',
  parentShown: false,
  sourceId: sid,
  sourceMounted: true,
  sourceLoaded: true,
  tilesLoaded: true,
  stayReady: latch.has(sid)
}), false);

latch = nextBasePlanReadyLatch(latch, { sourceId: sid, sourceMounted: true, ready: false });
assert.ok(latch.has(sid), 'ẩn theo parent không xóa latch nguồn');

assert.equal(isAdjustBasePlanReady({
  engine: 'maplibre',
  parentShown: true,
  sourceId: sid,
  sourceMounted: true,
  sourceLoaded: false,
  tilesLoaded: false,
  stayReady: latch.has(sid)
}), true, 'bật lại đồ án cha: ĐCCB hiện ngay nhờ latch');

latch = nextBasePlanReadyLatch(latch, { sourceId: sid, sourceMounted: false, ready: false });
assert.equal(latch.has(sid), false);

const al = read('public/js/adjustLayer.js');
assert.match(al, /baseReadyLatch/);
assert.match(al, /nextBasePlanReadyLatch/);
assert.match(al, /stayReady/);
assert.match(al, /parentBaseReady/);
assert.match(al, /areTilesLoaded/);

const paint = read('public/js/maplibre/adjustLotPaint.js');
assert.match(paint, /stayReady/);
assert.match(paint, /export function nextBasePlanReadyLatch/);

const gv = read('public/js/gbaVersion.js');
assert.match(gv, /SHELL_V = '20261223z3'/);

console.log('test-dccb-visibility-stable: ok');
