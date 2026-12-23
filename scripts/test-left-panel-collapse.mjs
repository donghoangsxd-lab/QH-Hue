
// Panel trai tu thu / dai 6 truc dan het chieu cao: cua so chuot hep (<=840px) khong duoc vao bo cuc dien thoai;
// pointercancel tren tay nam sheet khong duoc thu panel. Dien thoai (pointer coarse) giu nguyen bo cuc.
// node scripts/test-left-panel-collapse.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');
const css = read('public/css/style.css');

// 1. Cua so chuot (pointer fine) hep <=840px: panel trai va dai truc giu bo cuc desktop
//    bang khoi ghi de cuoi style.css, khong doi media query dien thoai (tieu de / chu giai giu nguyen).
const ovr = css.indexOf('/* left-panel-narrow-mouse');
assert.ok(ovr > 0, 'thieu khoi ghi de cho cua so chuot hep');
const ovrEnd = css.indexOf('\n}', ovr);
const ovrBody = css.slice(ovr, ovrEnd);
assert.match(css.slice(ovr, ovrEnd + 2).replace(/\s+/g, ' '), /@media \(pointer: fine\) and \(max-width: 840px\)/, 'khoi ghi de phai chi ap cho pointer fine hep <=840px');
assert.match(ovrBody, /\.right-panel \{[\s\S]*top:\s*12px;[\s\S]*bottom:\s*12px;/, 'khoi ghi de phai dat panel trai ben trai nhu desktop');
assert.match(ovrBody, /\.rp-sheet-handle \{ display: none; \}/, 'khoi ghi de phai an tay nam sheet');
assert.match(ovrBody, /\.axis-dock \{[\s\S]*bottom:\s*auto;/, 'khoi ghi de phai bo dan het chieu cao cua dai truc');
assert.match(ovrBody, /\.axis-dock button \{ flex: 0 0 auto;/, 'nut dai truc khong duoc gian deu');
assert.ok(ovr > css.indexOf('/* phone-axis-rail */'), 'khoi ghi de phai nam sau khoi dien thoai');
// Dai truc dien thoai van dan het chieu cao (hanh vi dien thoai co y giu).
const rail = css.slice(css.indexOf('/* phone-axis-rail */'), css.indexOf('/* phone-axis-rail-end */'));
assert.match(rail, /bottom:\s*max\(8px,\s*var\(--safe-bottom\)\)/);
assert.match(rail, /flex:\s*1 1 0/);
// 2. Sheet handle: pointercancel khong goi thu panel.
for (const f of ['public/js/maplibre/toolbarWire.js', 'public/js/app.js']) {
  const js = read(f);
  assert.ok(!js.includes("addEventListener('pointercancel', up)"), f + ': pointercancel van thu panel');
  assert.match(js, /const cancel = \(\) => \{[\s\S]{0,300}sheetDrag = 0;/, f + ': thieu xu ly pointercancel rieng');
}

// 3. Trinh duyet: chuot hep giu bo cuc desktop; dien thoai cam ung giu bo cuc dien thoai.
const pub = path.join(root, 'public');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.pbf': 'application/x-protobuf', '.pmtiles': 'application/octet-stream' };
const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1');
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/gcs/')) { res.writeHead(200, { 'content-type': 'application/json' }); res.end('{}'); return; }
  let rel = decodeURIComponent(url.pathname); if (rel.endsWith('/')) rel += 'index.html';
  const file = path.normalize(path.join(pub, rel));
  if (!file.startsWith(pub) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); res.end('nf'); return; }
  res.writeHead(200, { 'content-type': TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const base = 'http://127.0.0.1:' + server.address().port;
// CI chi co playwright-core va google-chrome-stable; may Windows dung Chromium cua Playwright.
async function loadChromium() {
  try {
    const mod = await import('playwright-core');
    return mod.chromium || mod.default.chromium;
  } catch { /* thu playwright day du */ }
  const mod = await import('playwright');
  return mod.chromium || mod.default.chromium;
}
const chromium = await loadChromium();
function chromePath() {
  if (process.env.CHROME_PATH) return process.env.CHROME_PATH;
  const guesses = ['/usr/bin/google-chrome-stable', '/usr/bin/google-chrome'];
  const pwRoot = path.join(process.env.LOCALAPPDATA || '', 'ms-playwright');
  if (fs.existsSync(pwRoot)) {
    for (const d of fs.readdirSync(pwRoot).filter(x => x.startsWith('chromium-')).sort().reverse()) {
      guesses.push(path.join(pwRoot, d, 'chrome-win64', 'chrome.exe'), path.join(pwRoot, d, 'chrome-win', 'chrome.exe'));
    }
  }
  guesses.push('C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', 'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe');
  return guesses.find(p => fs.existsSync(p)) || '/usr/bin/google-chrome-stable';
}
const exe = chromePath();
const browser = await chromium.launch({ executablePath: exe, args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });

async function check(label, opts, phone) {
  const ctx = await browser.newContext({ ...opts, serviceWorkers: 'block' });
  const page = await ctx.newPage();
  await page.goto(base + '/', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__maplibreAxes && window.__maplibreAxes.bootSyncPending === false, null, { timeout: 60000 }).catch(() => {});
  await page.waitForTimeout(1500);
  const coarse = await page.evaluate(() => matchMedia('(pointer: coarse)').matches);
  assert.equal(coarse, phone, label + ': pointer coarse khong nhu mong doi');
  // Boot: panel trai giu thu (HTML right-collapsed; MapLibre khong tu mo).
  const boot = await page.evaluate(() => ({
    collapsed: document.body.classList.contains('right-collapsed')
  }));
  assert.equal(boot.collapsed, true, label + ': panel phai thu luc mo trang');
  // Bam nut truc tren dai -> mo panel.
  await page.evaluate(() => document.querySelector('#axisDock [data-axis-dock="hatang"]').click());
  await page.waitForTimeout(600);
  const open = await page.evaluate(() => {
    const p = document.getElementById('rightPanel').getBoundingClientRect();
    return { collapsed: document.body.classList.contains('right-collapsed'), top: p.top, left: p.left, h: p.height, w: p.width, handle: getComputedStyle(document.getElementById('btnSheetHandle')).display, html: document.documentElement.className };
  });
  assert.equal(open.collapsed, false, label + ': bam dai truc khong mo panel');
  // Nguoi dung bam nut thu panel.
  await page.evaluate(() => document.getElementById('btnCollapseRightPanel').click());
  await page.waitForTimeout(600);
  const col = await page.evaluate(() => {
    const d = document.getElementById('axisDock').getBoundingClientRect();
    return { collapsed: document.body.classList.contains('right-collapsed'), top: d.top, h: d.height, vh: innerHeight };
  });
  assert.equal(col.collapsed, true, label + ': nut thu panel khong thu duoc');
  console.log(label, JSON.stringify({ boot, open, col }));
  if (phone && label.includes('ngang')) {
    // giu nguyen
  } else if (phone) {
    assert.ok(col.h > col.vh * 0.8, label + ': dien thoai phai giu dai truc dan het chieu cao');
  } else {
    assert.ok(col.h <= 340 && col.h < col.vh - 40, label + ': dai truc khi thu bi dan het chieu cao (' + Math.round(col.h) + '/' + col.vh + ')');
    assert.equal(open.handle, 'none', label + ': tay nam sheet dien thoai hien tren cua so chuot');
    assert.ok(open.top < 40, label + ': panel khong nam ben trai phia tren nhu desktop (top ' + Math.round(open.top) + ')');
    assert.ok(open.w > 200, label + ': panel trai bi co chieu rong (' + Math.round(open.w) + 'px)');
  }
  // Bam nut truc tren dai -> mo lai panel sau khi thu.
  await page.evaluate(() => document.querySelector('#axisDock [data-axis-dock="hatang"]').click());
  await page.waitForTimeout(600);
  assert.equal(await page.evaluate(() => document.body.classList.contains('right-collapsed')), false, label + ': bam dai truc khong mo lai panel');
  await ctx.close();
}

try {
  await check('chuot hep 420x1214', { viewport: { width: 420, height: 1214 } }, false);
  await check('chuot hep 800x900', { viewport: { width: 800, height: 900 } }, false);
  await check('desktop 1400x900', { viewport: { width: 1400, height: 900 } }, false);
  await check('chuot hep ngang 760x420', { viewport: { width: 760, height: 420 } }, false);
  await check('dien thoai 420x1214', { viewport: { width: 420, height: 1214 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }, true);
  await check('dien thoai ngang 844x390', { viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }, true);
} finally {
  await browser.close();
  server.close();
}
console.log('test-left-panel-collapse ok');
