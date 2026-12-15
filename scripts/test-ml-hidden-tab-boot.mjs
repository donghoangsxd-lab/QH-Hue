/**
 * Hồi quy: mở nhiều tab → tab nền không bị fallback Leaflet oan; mất WebGL giữa phiên không chuyển Leaflet.
 * Kèm: mặc định «Độ trong suốt» QHC 1/25.000 = 60%.
 * node scripts/test-ml-hidden-tab-boot.mjs
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---- document giả lập ----
const listeners = new Map();
const doc = {
  hidden: false,
  addEventListener(type, fn) { if (!listeners.has(type)) listeners.set(type, new Set()); listeners.get(type).add(fn); },
  removeEventListener(type, fn) { listeners.get(type)?.delete(fn); },
  getElementById() { return null; }
};
globalThis.document = doc;
const setHidden = (h) => { doc.hidden = h; for (const fn of listeners.get('visibilitychange') || []) fn(); };
const visCount = () => listeners.get('visibilitychange')?.size || 0;

const webgl = await import('../public/js/maplibre/webgl.js');
const { startVisibleTimer, waitUntilVisible, hasWebGLWithRetry } = webgl;

// 1. Tab ẩn: đồng hồ không chạy; hiện lại thì chạy tiếp phần còn lại.
{
  let fired = 0;
  setHidden(true);
  const t = startVisibleTimer(120, () => { fired++; });
  await sleep(300);
  assert.equal(fired, 0, 'tab ẩn quá 120ms không được hết giờ');
  setHidden(false);
  await sleep(60);
  assert.equal(fired, 0, 'mới hiện ~60ms, chưa đủ 120ms');
  setHidden(true);
  await sleep(200);
  assert.equal(fired, 0, 'ẩn lại thì tạm dừng');
  setHidden(false);
  await sleep(120);
  assert.equal(fired, 1, 'đủ 120ms thời gian hiện thì hết giờ');
  t.cancel();
  assert.equal(visCount(), 0, 'gỡ listener sau khi xong');
}

// 2. Trang hiện (CI/headless): hết giờ như cũ.
{
  let fired = 0;
  setHidden(false);
  startVisibleTimer(50, () => { fired++; });
  await sleep(120);
  assert.equal(fired, 1, 'trang hiện: hết giờ sau ms');
}

// 3. cancel trước khi hết giờ.
{
  let fired = 0;
  const t = startVisibleTimer(40, () => { fired++; });
  t.cancel();
  await sleep(90);
  assert.equal(fired, 0, 'cancel thì không gọi');
  assert.equal(visCount(), 0);
}

// 4. waitUntilVisible
{
  setHidden(true);
  let ok = false;
  const p = waitUntilVisible().then(() => { ok = true; });
  await sleep(50);
  assert.equal(ok, false);
  setHidden(false);
  await p;
  assert.equal(ok, true);
}

// 5. hasWebGLWithRetry: thất bại lần đầu, thành công lần hai; tab ẩn thì chờ hiện.
{
  // hasWebGL thử webgl2/webgl/experimental trên mỗi canvas → đếm số canvas (số lần gọi hasWebGL).
  let calls = 0;
  let okFrom = 2;
  const origCreate = doc.createElement;
  doc.createElement = () => {
    calls++;
    const ok = calls >= okFrom;
    return { getContext: () => (ok ? { getExtension: () => ({ loseContext() {} }) } : null) };
  };
  setHidden(true);
  let done = false;
  const p = hasWebGLWithRetry(30).then((v) => { done = true; return v; });
  await sleep(80);
  assert.equal(done, false, 'tab ẩn: chưa thử lại');
  assert.equal(calls, 1);
  setHidden(false);
  assert.equal(await p, true, 'hiện lại → thử lại và thành công');
  assert.equal(calls, 2);

  calls = 0;
  okFrom = Infinity;
  assert.equal(await hasWebGLWithRetry(20), false, 'không WebGL thật → false sau 1 lần thử lại');
  assert.equal(calls, 2, 'chỉ thử lại đúng một lần');
  doc.createElement = origCreate;
}

// 6. Nối dây trong mã nguồn
{
  const boot = read('public/js/maplibre/boot.js');
  const app = read('public/js/app.js');
  assert.match(boot, /startVisibleTimer\(ms, \(\) => reject\(new Error\('map-load-timeout'\)\)\)/, 'trần load chỉ đếm thời gian tab hiện');
  assert.doesNotMatch(boot, /setTimeout\(\(\) => reject\(new Error\('map-load-timeout'\)\)/, 'không còn setTimeout thường cho trần load');
  assert.match(boot, /CONTEXT_RESTORE_MS = 10000/);
  assert.match(boot, /webglcontextrestored/);
  assert.match(boot, /await hasWebGLWithRetry\(\)/);
  assert.match(app, /await hasWebGLWithRetry\(\)/);
  assert.match(boot, /showContextLostNotice/);
  assert.match(boot, /map\.triggerRepaint\(\)/);
  assert.equal(webgl.CONTEXT_LOST_NOTICE, 'Trình duyệt đã tạm tắt bản đồ do mở nhiều tab. Bấm để tải lại bản đồ.');
  const mid = boot.slice(boot.indexOf('Giữa phiên: mất WebGL'));
  assert.ok(mid.length > 0);
  assert.doesNotMatch(mid, /'leaflet'/, 'giữa phiên không chuyển Leaflet');
}

// 7. QHC 1/25.000: mặc định slider 60%, và lớp vision theo washFillOpacity(0.8 × 0.6)
{
  globalThis.window = globalThis.window || globalThis;
  if (!globalThis.window.addEventListener) {
    globalThis.window.addEventListener = () => {};
    globalThis.window.dispatchEvent = () => true;
  }
  const legend = await import('../public/js/maplibre/legendGl.js');
  assert.equal(legend.QHC25_SLIDER_DEFAULT, 0.6);
  assert.equal(legend.sliderDefaultRatio('qhc25'), 0.6);
  assert.equal(legend.sliderDefaultRatio('qh756'), 1);
  assert.equal(legend.sliderDefaultRatio('qhpk'), 0);
  assert.equal(legend.sliderDefaultRatio('qhct'), 0);
  assert.equal(legend.sliderDefaultRatio('qhc10'), 0);
  const src = read('public/js/maplibre/legendGl.js');
  assert.match(src, /document\.addEventListener\(LEVEL_EVENT/, 'đổi cấp thì đặt lại mặc định');
  assert.match(src, /const boot = sliderDefaultRatio\(\);/, 'lúc mở web dùng mặc định theo cấp');

  const tt16 = await import('../public/js/tt16Symbols.js');
  const { washFillOpacity } = await import('../public/js/trafficWash.js');
  tt16.setLotOpacity(legend.sliderDefaultRatio('qhc25'));
  assert.ok(Math.abs(tt16.lotFillAlpha() - 0.8 * 0.6) < 1e-9, 'lotFillAlpha = 0.8 × 0.6');
  assert.ok(Math.abs(washFillOpacity(tt16.lotFillAlpha()) - 0.48) < 1e-9, 'QHC25 vision fill-opacity = 0.48');
  const axis = read('public/js/maplibre/axisLayers.js');
  assert.match(axis, /window\.addEventListener\(LOT_OPACITY_EVENT, \(\) => \{ refreshQhc25VisionColors\(\); \}\)/);
  assert.match(axis, /const alpha = washFillOpacity\(lotFillAlpha\(\)\);/);
  // legendPanel (MapLibre axesUi gọi sau legendGl) cũng phải theo mặc định theo cấp.
  const lp = read('public/js/legendPanel.js');
  assert.match(lp, /if \(isMapLibreEngine\(\)\) return getLevel\(\) === 'qhc25' \? QHC25_SLIDER_DEFAULT : LOT_WHITE_SLIDER_DEFAULT;/);
  assert.match(lp, /document\.addEventListener\(LEVEL_EVENT, \(e\) => \{\r?\n\s*if \(axisNow\(\) === 'hanhchinh'\) return;/);
}

console.log('test-ml-hidden-tab-boot: OK');
