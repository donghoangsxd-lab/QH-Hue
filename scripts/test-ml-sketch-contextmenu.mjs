#!/usr/bin/env node
/**
 * Regression: MapLibre phác thảo — chuột phải trên hình mở menu hình (Điều chỉnh / Xong,
 * Xem phân tích quy hoạch, Di chuyển, Xóa) kể cả khi palette phác thảo đang mở;
 * nhãn «Diện tích» của phác thảo không dính lại sau khi thả đỉnh / bỏ chọn / xóa / đóng palette,
 * và nhãn bám theo bản đồ khi kéo.
 *
 *   node scripts/test-ml-sketch-contextmenu.mjs
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pub = path.join(root, 'public');

// ---- unit: bắt hình ----
const { hitSketchItemAt, nearestDraftIndex } = await import('../public/js/maplibre/tools/sketchHit.js');
const fakeMap = { project: ([lng, lat]) => ({ x: (lng - 107) * 100000, y: (17 - lat) * 100000 }) };
const poly = {
  id: 'p', tool: 'polygon', kind: 'sketch',
  pts: [{ lng: 107.001, lat: 16.001 }, { lng: 107.003, lat: 16.001 }, { lng: 107.003, lat: 16.003 }, { lng: 107.001, lat: 16.003 }]
};
assert.equal(hitSketchItemAt(fakeMap, [poly], { lng: 107.002, lat: 16.002 })?.id, 'p', 'bấm trong lòng đa giác');
assert.equal(hitSketchItemAt(fakeMap, [poly], { lng: 107.002, lat: 16.00105 })?.id, 'p', 'bấm gần cạnh');
assert.equal(hitSketchItemAt(fakeMap, [poly], { lng: 107.006, lat: 16.002 }), null, 'ngoài đa giác');
const line = { id: 'l', tool: 'polyline', kind: 'sketch', pts: [{ lng: 107.01, lat: 16.01 }, { lng: 107.012, lat: 16.01 }] };
assert.equal(hitSketchItemAt(fakeMap, [line], { lng: 107.011, lat: 16.01005 })?.id, 'l', 'gần đường');
assert.equal(nearestDraftIndex(fakeMap, line.pts, { lng: 107.012, lat: 16.01002 }), 1, 'đỉnh nháp gần nhất');
const src = fs.readFileSync(path.join(pub, 'js/maplibre/tools/index.js'), 'utf8');
assert.match(src, /addEventListener\('contextmenu', onDomContextMenu, true\)/, 'gắn chuột phải pha capture');
assert.match(src, /function clearSelection\(\) \{\s*if \(state\.editSession\?\.isEditing\(\)\) commitEdit\(\);\s*hideLabel\(\);/, 'bỏ chọn thì ẩn nhãn');
console.log('unit ml-sketch-contextmenu ok');

if (process.env.UNIT_ONLY === '1') process.exit(0);

// ---- E2E ----
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };
const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1');
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/gcs/')) { res.writeHead(200, { 'content-type': 'application/json' }); res.end('{}'); return; }
  let rel = decodeURIComponent(url.pathname);
  if (rel.endsWith('/')) rel += 'index.html';
  const file = path.normalize(path.join(pub, rel));
  if (!file.startsWith(pub) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); res.end('nf'); return; }
  res.writeHead(200, { 'content-type': TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = 'http://127.0.0.1:' + server.address().port;

function findChrome() {
  const local = process.env.LOCALAPPDATA || '';
  return [
    process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH, process.env.CHROME_PATH,
    path.join(local, 'ms-playwright', 'chromium-1148', 'chrome-win', 'chrome.exe'),
    path.join(local, 'ms-playwright', 'chromium-1169', 'chrome-win', 'chrome.exe'),
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'
  ].filter(Boolean).find((c) => fs.existsSync(c)) || null;
}
let pw;
try { pw = await import('playwright-core'); } catch { try { pw = await import('playwright'); } catch { pw = null; } }
if (!pw) { console.warn('skip playwright: không có'); server.close(); process.exit(0); }
let browser;
try {
  browser = await (pw.chromium || pw.default.chromium).launch({ headless: true, executablePath: findChrome() || undefined, args: ['--use-gl=angle', '--enable-webgl', '--ignore-gpu-blocklist', '--no-sandbox'] });
} catch (err) { console.warn('skip playwright launch:', err?.message || err); server.close(); process.exit(0); }

const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
const errors = [];
page.on('pageerror', (e) => errors.push(String(e.message || e)));
await page.goto(base + '/?engine=maplibre&ll=16.463,107.585,16', { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.waitForFunction(() => window.__maplibreProto?.map && window.__maplibreTools && window.__maplibreToolbarWired, null, { timeout: 90000 });
await page.waitForTimeout(800);
await page.evaluate(() => {
  document.querySelectorAll('.ov-root, #whatsNewPanel, #maplibreProtoBar, .toast, .qh-toast').forEach((el) => { el.hidden = true; el.style.display = 'none'; });
  document.getElementById('introOverlay')?.remove();
  try { localStorage.setItem('qhhue_intro_off', '1'); } catch { /* */ }
});

const labelState = () => page.evaluate(() => {
  const els = [...document.querySelectorAll('.maplibre-tools-measure-label')];
  return { n: els.length, visible: els.filter((e) => e.style.display !== 'none' && e.textContent.trim()).map((e) => e.textContent.trim()), api: window.__maplibreTools.__testLabelVisible?.() };
});
const menuState = () => page.evaluate(() => {
  const m = document.querySelector('.maplibre-sketch-menu');
  return { open: !!m, items: m ? [...m.querySelectorAll('button')].map((b) => b.textContent.trim()) : [], ctx: !!document.querySelector('.map-ctx-menu') };
});
const xy = (lng, lat) => page.evaluate(([lng, lat]) => {
  const map = window.__maplibreProto.map;
  const p = map.project([lng, lat]);
  const r = map.getContainer().getBoundingClientRect();
  return { x: r.left + p.x, y: r.top + p.y };
}, [lng, lat]);
async function rightClick(lng, lat) {
  const p = await xy(lng, lat);
  await page.mouse.click(p.x, p.y, { button: 'right' });
  await page.waitForTimeout(250);
}
async function leftClick(lng, lat) {
  const p = await xy(lng, lat);
  await page.mouse.click(p.x, p.y);
  await page.waitForTimeout(200);
}

// mở palette phác thảo + vẽ đa giác
await page.evaluate(() => document.getElementById('btnSketch')?.click());
await page.waitForTimeout(300);
await page.evaluate(() => document.querySelector('#sketchPalette [data-tool="polygon"]')?.click());
await page.waitForTimeout(200);
const A = [107.5840, 16.4620], B = [107.5865, 16.4620], C = [107.5865, 16.4642], D = [107.5840, 16.4642];
for (const q of [A, B, C, D]) await leftClick(q[0], q[1]);
await page.keyboard.press('Enter');
await page.waitForTimeout(600);
const items = await page.evaluate(() => window.__maplibreTools.getItems().map((i) => ({ id: i.id, tool: i.tool })));
assert.equal(items.length, 1, 'đã vẽ 1 đa giác: ' + JSON.stringify(items));
const center = [107.5852, 16.4631];

// chọn hình (nếu chưa chọn)
await page.evaluate(() => { const t = window.__maplibreTools; if (!t.getSelectedId()) t.startEdit(t.getItems()[0].id); });
await page.waitForTimeout(200);
let sel = await page.evaluate(() => window.__maplibreTools.getSelectedId());
assert.ok(sel, 'hình đang được chọn');

// 1. chuột phải trong lòng hình đang chọn → menu hình
await rightClick(center[0], center[1]);
let ms = await menuState();
console.log('menu khi đang chọn:', JSON.stringify(ms));
assert.ok(ms.open, 'chuột phải trên hình đang chọn phải mở menu phác thảo');
assert.ok(ms.items.some((s) => /Xem phân tích quy hoạch/.test(s)), 'có mục Xem phân tích quy hoạch');
assert.ok(ms.items.some((s) => /Xong|Điều chỉnh/.test(s)), 'có mục sửa (Điều chỉnh/Xong)');
assert.ok(!ms.ctx, 'không mở menu bản đồ chung đè lên');

// menu Xong / Điều chỉnh
if (ms.items.some((s) => /^Xong$/.test(s))) {
  await page.evaluate(() => [...document.querySelectorAll('.maplibre-sketch-menu button')].find((b) => b.textContent.trim() === 'Xong')?.click());
  await page.waitForTimeout(300);
}
await page.keyboard.press('Escape');
await page.waitForTimeout(100);

// 2. chuột phải trên hình chưa chọn
await page.evaluate(() => window.__maplibreTools.clearSelection());
await page.waitForTimeout(200);
await rightClick(center[0], center[1]);
ms = await menuState();
console.log('menu khi chưa chọn:', JSON.stringify(ms));
assert.ok(ms.open, 'chuột phải trên hình chưa chọn phải mở menu phác thảo');
await page.keyboard.press('Escape');
await page.mouse.click(5, 5).catch(() => {});
await page.evaluate(() => document.querySelector('.maplibre-sketch-menu')?.remove());

// 3. kéo một đỉnh → nhãn hiện khi kéo, ẩn khi thả
await page.evaluate(() => { const t = window.__maplibreTools; t.startEdit(t.getItems()[0].id); });
await page.waitForTimeout(300);
{
  const v = await xy(B[0], B[1]);
  await page.mouse.move(v.x, v.y);
  await page.mouse.down();
  await page.mouse.move(v.x + 30, v.y - 20, { steps: 6 });
  await page.waitForTimeout(400);
  const during = await labelState();
  console.log('nhãn khi kéo đỉnh:', JSON.stringify(during));
  await page.mouse.up();
  await page.waitForTimeout(500);
  const after = await labelState();
  console.log('nhãn sau khi thả đỉnh:', JSON.stringify(after));
  assert.equal(after.visible.length, 0, 'thả đỉnh phác thảo thì nhãn Diện tích phải ẩn');
}

// 4. bỏ chọn bằng Esc
await page.evaluate(() => { const t = window.__maplibreTools; t.startEdit(t.getItems()[0].id); });
// giả lập nhãn còn sót: kéo nhẹ rồi Esc
{
  const v = await xy(C[0] + 0.0003, C[1] - 0.0002);
  await page.mouse.move(v.x, v.y);
  await page.mouse.down();
  await page.mouse.move(v.x + 10, v.y + 10, { steps: 4 });
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await page.waitForTimeout(400);
}
let ls = await labelState();
console.log('nhãn sau Esc:', JSON.stringify(ls));
assert.equal(ls.visible.length, 0, 'Esc kết thúc sửa thì nhãn ẩn');
assert.ok(ls.n <= 1, 'không trùng nhãn');

// 5. xóa hình đang chọn
await page.evaluate(() => { const t = window.__maplibreTools; t.startEdit(t.getItems()[0].id); });
await rightClick(107.5853, 16.4630);
ms = await menuState();
assert.ok(ms.open, 'menu mở lại để xóa');
await page.evaluate(() => [...document.querySelectorAll('.maplibre-sketch-menu button')].find((b) => /Xóa hình này/.test(b.textContent))?.click());
await page.waitForTimeout(400);
const left = await page.evaluate(() => window.__maplibreTools.getItems().length);
assert.equal(left, 0, 'Xóa hình này xóa hình');
ls = await labelState();
assert.equal(ls.visible.length, 0, 'xóa hình thì nhãn ẩn');

// 6. chuột phải chỗ trống khi palette mở: không mở menu hình
await rightClick(107.5800, 16.4600);
ms = await menuState();
assert.ok(!ms.open, 'chỗ trống không mở menu hình');



// ---- bổ sung: đang sửa đỉnh (có núm), phân tích QH, palette đóng ----
await page.evaluate(() => { const pal = document.getElementById('sketchPalette'); if (pal?.hidden) document.getElementById('btnSketch')?.click(); });
await page.waitForTimeout(200);
await page.evaluate(() => window.__maplibreTools.activate('sketch-polygon'));
for (const q of [A, B, C, D]) await leftClick(q[0], q[1]);
await page.keyboard.press('Enter');
await page.waitForTimeout(600);
const n2 = await page.evaluate(() => window.__maplibreTools.getItems().length);
assert.equal(n2, 1, 'vẽ lại 1 đa giác');
await page.evaluate(() => { const t = window.__maplibreTools; t.startEdit(t.getItems()[0].id); });
await page.waitForTimeout(300);
await rightClick(center[0], center[1]);
ms = await menuState();
console.log('menu khi đang sửa đỉnh:', JSON.stringify(ms));
assert.ok(ms.open, 'đang sửa đỉnh: chuột phải mở menu');
assert.ok(ms.items.includes('Xong'), 'đang sửa đỉnh: menu có Xong');

// nhãn khi đang kéo đỉnh bám theo bản đồ
{
  const v = await xy(B[0], B[1]);
  await page.evaluate(() => document.querySelector('.maplibre-sketch-menu')?.remove());
  await page.mouse.move(v.x, v.y);
  await page.mouse.down();
  await page.mouse.move(v.x + 20, v.y - 10, { steps: 4 });
  await page.waitForTimeout(400);
  const before = await page.evaluate(() => { const e = document.querySelector('.maplibre-tools-measure-label'); return { d: e?.style.display, l: e?.style.left, t: e?.style.top }; });
  await page.evaluate(() => window.__maplibreProto.map.panBy([60, 40], { duration: 0 }));
  await page.waitForTimeout(300);
  const after = await page.evaluate(() => { const e = document.querySelector('.maplibre-tools-measure-label'); return { d: e?.style.display, l: e?.style.left, t: e?.style.top }; });
  await page.mouse.up();
  await page.waitForTimeout(300);
  console.log('nhãn trước/sau pan:', JSON.stringify(before), JSON.stringify(after));
  if (before.d !== 'none') {
    assert.ok(Math.abs(parseFloat(after.l) - parseFloat(before.l)) > 30, 'nhãn bám theo bản đồ khi kéo bản đồ');
  }
  await page.evaluate(() => window.__maplibreProto.map.panBy([-60, -40], { duration: 0 }));
  await page.waitForTimeout(300);
}
ls = await labelState();
assert.equal(ls.visible.length, 0, 'sau thả đỉnh nhãn ẩn');

// Xem phân tích quy hoạch
await rightClick(center[0], center[1]);
ms = await menuState();
assert.ok(ms.open, 'menu mở để phân tích');
await page.evaluate(() => [...document.querySelectorAll('.maplibre-sketch-menu button')].find((b) => /Xem phân tích/.test(b.textContent))?.click());
await page.waitForTimeout(2000);
const card = await page.evaluate(() => { const el = document.getElementById('cadParcelCard'); return { hidden: !el || el.hidden, text: (el?.textContent || '').replace(/\s+/g, ' ').slice(0, 160) }; });
console.log('thẻ phân tích QH:', JSON.stringify(card));
assert.ok(!card.hidden, 'Xem phân tích quy hoạch mở thẻ');

// palette đóng: hình vẫn còn, chuột phải vẫn mở menu hình
await page.evaluate(() => { const el = document.getElementById('cadParcelCard'); if (el) el.hidden = true; });
await page.evaluate(() => document.getElementById('btnSketchClose')?.click());
await page.waitForTimeout(400);
ls = await labelState();
console.log('nhãn sau đóng palette:', JSON.stringify(ls), 'palette hidden', await page.evaluate(() => document.getElementById('sketchPalette')?.hidden), 'items', await page.evaluate(() => window.__maplibreTools.getItems().length));
assert.equal(ls.visible.length, 0, 'đóng palette thì nhãn ẩn');
await rightClick(center[0], center[1]);
ms = await menuState();
console.log('menu khi palette đóng:', JSON.stringify(ms));
assert.ok(ms.open, 'palette đóng: chuột phải trên hình vẫn mở menu phác thảo');

assert.deepEqual(errors.filter((e) => !/ResizeObserver|WebGL|tile/i.test(e)), [], 'không lỗi trang');
console.log('e2e ml-sketch-contextmenu ok');
await browser.close();
server.close();
process.exit(0);
