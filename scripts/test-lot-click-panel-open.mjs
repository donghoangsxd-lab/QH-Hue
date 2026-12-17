// Bam mot lo QHPK tren MapLibre (truc He thong quy hoach): panel trai phai giu nguyen trang thai mo,
// lo duoc chon, the lo + the tom tat do an hien trong panel. Truoc day su kien qh:project-info tu bam lo
// bi projectReview.js bat va mo bang Thong tin do an -> openHost thu panel trai (right-collapsed).
// node scripts/test-lot-click-panel-open.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

// Tinh: su kien tu bam lo duoc danh dau fromLot va projectReview bo qua no.
const lotsJs = read('public/js/maplibre/lots/index.js');
assert.match(lotsJs, /ev\.fromLot = true;\s*document\.dispatchEvent\(ev\);/, 'bam lo phai danh dau fromLot');
assert.match(read('public/js/projectReview.js'), /PROJECT_INFO_EVENT, \(e\) => \{ if \(e\.fromLot\) return; openProjectInfo\(e\.detail\); \}/, 'projectReview bo qua su kien tu bam lo');

const pub = path.join(root, 'public');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.pbf': 'application/x-protobuf', '.pmtiles': 'application/octet-stream', '.webp': 'image/webp', '.jpg': 'image/jpeg' };
const PROD = 'https://qh-hue.donghoangsxd.workers.dev';
async function proxy(req, res) {
  try {
    const h = {};
    if (req.headers.range) h.range = req.headers.range;
    const up = await fetch(PROD + req.url, { headers: h });
    const buf = Buffer.from(await up.arrayBuffer());
    const out = {};
    for (const k of ['content-type', 'content-range', 'accept-ranges']) if (up.headers.get(k)) out[k] = up.headers.get(k);
    res.writeHead(up.status, out);
    res.end(buf);
  } catch { res.writeHead(502); res.end('proxy'); }
}
const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1');
  if (url.pathname.startsWith('/gcs/') || url.pathname.startsWith('/hue-infra-data-us/')) { void proxy(req, res); return; }
  if (url.pathname.startsWith('/api/')) { res.writeHead(200, { 'content-type': 'application/json' }); res.end('{}'); return; }
  let rel = decodeURIComponent(url.pathname); if (rel.endsWith('/')) rel += 'index.html';
  const file = path.normalize(path.join(pub, rel));
  if (!file.startsWith(pub) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); res.end('nf'); return; }
  res.writeHead(200, { 'content-type': TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
});
// Cong 8766 (hoac 8791): preview tinh -> app tai du lieu projects/ tu production, giong trang live.
let port = 0;
for (const p of [8766, 8791, 5500]) {
  try { await new Promise((ok, bad) => { server.once('error', bad); server.listen(p, '127.0.0.1', ok); }); port = p; break; } catch { /* cong ban */ }
}
if (!port) { await new Promise((ok) => server.listen(0, '127.0.0.1', ok)); port = server.address().port; }
const base = 'http://127.0.0.1:' + port;

async function loadChromium() {
  try { const mod = await import('playwright-core'); return mod.chromium || mod.default.chromium; } catch { /* */ }
  const mod = await import('playwright');
  return mod.chromium || mod.default.chromium;
}
function chromePath() {
  if (process.env.CHROME_PATH) return process.env.CHROME_PATH;
  const guesses = ['/usr/bin/google-chrome-stable', '/usr/bin/google-chrome'];
  const pwRoot = path.join(process.env.LOCALAPPDATA || '', 'ms-playwright');
  if (fs.existsSync(pwRoot)) {
    for (const d of fs.readdirSync(pwRoot).filter((x) => x.startsWith('chromium-')).sort().reverse()) {
      guesses.push(path.join(pwRoot, d, 'chrome-win64', 'chrome.exe'), path.join(pwRoot, d, 'chrome-win', 'chrome.exe'));
    }
  }
  guesses.push('C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', 'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe');
  return guesses.find((p) => fs.existsSync(p)) || '/usr/bin/google-chrome-stable';
}

let browser = null;
try {
  const chromium = await loadChromium();
  browser = await chromium.launch({ executablePath: chromePath(), args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const ctx = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 1600, height: 900 } });
  const page = await ctx.newPage();
  await page.goto(base + '/', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__maplibreAxes && window.__maplibreAxes.bootSyncPending === false, null, { timeout: 90000 }).catch(() => {});
  await page.waitForTimeout(3000);
  await page.evaluate(() => document.querySelector('#axisDock [data-axis-dock="quyhoach"]')?.click());
  await page.waitForTimeout(2500);
  await page.evaluate(() => { const s = document.getElementById('qhLevelSelect'); s.value = 'qhpk'; s.dispatchEvent(new Event('change', { bubbles: true })); });
  await page.waitForTimeout(2500);
  await page.evaluate(() => { window.__maplibreProto.map.jumpTo({ center: [107.5955, 16.4637], zoom: 16.5 }); });
  await page.waitForTimeout(10000);
  assert.equal(await page.evaluate(() => document.body.classList.contains('right-collapsed')), false, 'panel trai mo truoc khi bam lo');
  const hit = await page.evaluate(() => {
    const m = window.__maplibreProto.map;
    const layers = (window.__maplibreLots?.layerIds?.() || []).filter((id) => m.getLayer(id) && /^plan-qhpk/.test(id));
    for (let x = 420; x < 1560; x += 20) for (let y = 80; y < 860; y += 20) {
      const f = m.queryRenderedFeatures([x, y], { layers });
      if (f.length && f[0].properties?.cap === 'qhpk') return [x, y];
    }
    return null;
  });
  assert.ok(hit, 'tim thay lo QHPK tren ban do');
  await page.mouse.click(hit[0], hit[1]);
  await page.waitForTimeout(1500);
  const early = await page.evaluate(() => ({ sel: window.__maplibreLots.api.getSelection().length }));
  assert.equal(early.sel, 1, 'lo QHPK duoc chon');
  // Bang Thong tin do an (neu bi mo) xuat hien sau khi tai lo ~ vai giay.
  await page.waitForTimeout(9000);
  const after = await page.evaluate(() => ({
    collapsed: document.body.classList.contains('right-collapsed'),
    review: document.body.classList.contains('project-review'),
    panelW: Math.round(document.getElementById('rightPanel').getBoundingClientRect().width),
    sel: window.__maplibreLots.api.getSelection().length,
    lotCard: !!document.querySelector('#planInfoSlot .maplibre-lots-host.is-open'),
    brief: !document.getElementById('projectBrief')?.hidden
  }));
  console.log('after lot click', JSON.stringify(after));
  assert.equal(after.collapsed, false, 'panel trai khong duoc tu thu khi chon lo QHPK');
  assert.equal(after.review, false, 'bam lo khong mo bang Thong tin do an');
  assert.ok(after.panelW > 200, 'panel trai van rong');
  assert.equal(after.sel, 1, 'lo van dang chon');
  assert.equal(after.lotCard, true, 'the lo hien trong panel trai');
  await ctx.close();
} finally {
  if (browser) await browser.close();
  server.close();
}
console.log('test-lot-click-panel-open ok');

