// Probe: nạp QHPK → bump SHELL_V ảo → reload → PMTiles phải X-QH-Cache: sw, không hiện #dataLoadNotice.
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pub = path.join(root, 'public');
const shellBefore = /export const SHELL_V = '([^']+)'/
  .exec(fs.readFileSync(path.join(pub, 'js/gbaVersion.js'), 'utf8'))[1];
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.pmtiles': 'application/octet-stream',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2'
};

let shellOverride = null;

function startServer() {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/gcs/')) {
      res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
      res.end('{"projects":[],"wards":[],"items":[],"features":[]}');
      return;
    }
    let rel = decodeURIComponent(url.pathname);
    if (rel.endsWith('/')) rel += 'index.html';
    const file = path.normalize(path.join(pub, rel));
    if (!file.startsWith(pub) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      res.writeHead(404); res.end('not found'); return;
    }
    let body = fs.readFileSync(file);
    const type = TYPES[path.extname(file)] || 'application/octet-stream';
    if (shellOverride && /sw\.js$/i.test(file)) {
      let text = body.toString('utf8');
      text = text.replace(/const SHELL_V = '[^']+'/, `const SHELL_V = '${shellOverride}'`);
      text = text.replace(/const SHELL_CACHE = 'qh-hue-' \+ SHELL_V/, `const SHELL_CACHE = 'qh-hue-${shellOverride}'`);
      body = Buffer.from(text, 'utf8');
    }
    if (shellOverride && /gbaVersion\.js$/i.test(file)) {
      let text = body.toString('utf8');
      text = text.replace(/export const SHELL_V = '[^']+'/, `export const SHELL_V = '${shellOverride}'`);
      body = Buffer.from(text, 'utf8');
    }
    if (shellOverride && /index\.html$/i.test(file)) {
      let text = body.toString('utf8');
      text = text.replace(/\?v=20261207[a-z]/g, `?v=${shellOverride}`);
      text = text.replace(/var purge = '20261207[a-z]+'/, `var purge = '${shellOverride}'`);
      body = Buffer.from(text, 'utf8');
    }
    const range = req.headers.range;
    if (range && /\.pmtiles$/i.test(file)) {
      const m = /^bytes=(\d+)-(\d*)$/i.exec(range);
      if (m) {
        const start = Number(m[1]);
        const end = m[2] ? Number(m[2]) : Math.min(body.length - 1, start + 16383);
        const slice = body.subarray(start, end + 1);
        res.writeHead(206, {
          'content-type': type,
          'content-length': String(slice.length),
          'content-range': `bytes ${start}-${end}/${body.length}`,
          'accept-ranges': 'bytes'
        });
        res.end(slice);
        return;
      }
    }
    res.writeHead(200, {
      'content-type': type,
      'content-length': String(body.length),
      'accept-ranges': 'bytes'
    });
    res.end(body);
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}

function chromePath() {
  if (process.env.CHROME_PATH && fs.existsSync(process.env.CHROME_PATH)) return process.env.CHROME_PATH;
  return [
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/google-chrome'
  ].find((p) => fs.existsSync(p)) || null;
}

async function loadChromium() {
  const mod = await import('playwright-core');
  return mod.chromium || mod.default.chromium;
}

async function closeIntro(page) {
  await page.evaluate(() => {
    localStorage.setItem('qhhue_intro_off', '1');
    sessionStorage.setItem('qh_mobile_fs_dismiss', '1');
    document.getElementById('introOverlay')?.remove();
    document.body.classList.remove('intro-open');
    const ov = document.getElementById('overviewModal');
    if (ov && !ov.hidden) document.getElementById('btnOverviewClose')?.click();
  });
}

async function openQhpk(page) {
  await page.evaluate(() => {
    if (document.body.classList.contains('right-collapsed')) {
      document.querySelector('#axisDock [data-axis-dock="quyhoach"]')?.click();
    }
  });
  await page.waitForTimeout(400);
  const onAxis = await page.evaluate(
    () => document.querySelector('#layerMagTrack .is-current')?.dataset.mainTab === 'quyhoach'
  );
  if (!onAxis) {
    await page.locator('#layerMagTrack .is-current').click({ force: true });
    await page.locator('#layerMagMenu:not([hidden]) [data-mag-go="quyhoach"]').click();
  }
  await page.locator('#qhLevelSelect').selectOption('qhpk');
  await page.waitForFunction(() => document.body.dataset.level === 'qhpk');
  await page.evaluate(() => {
    const m = window.L && document.querySelector('#mapArea');
    // phóng trung tâm Huế để nạp vài archive
  });
  await page.evaluate(async () => {
    const { map } = await import('./js/mapEngine.js');
    map.setView([16.4637, 107.5905], 13, { animate: false });
  });
}

const server = await startServer();
const port = server.address().port;
const base = `http://127.0.0.1:${port}/`;
const chrome = chromePath();
if (!chrome) throw new Error('Thiếu Chrome');
const browser = await (await loadChromium()).launch({
  executablePath: chrome,
  headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage']
});
const context = await browser.newContext();
const page = await context.newPage();
const consoleErrors = [];
page.on('console', (msg) => {
  if (msg.type() === 'error') consoleErrors.push(msg.text());
});

const report = { firstSw: 0, firstNet: 0, afterSw: 0, afterNet: 0, noticeVisible: null, caches: [] };
let phase = 'first';
page.on('response', async (res) => {
  try {
    if (!/\.pmtiles(\?|$)/i.test(res.url())) return;
    const h = (res.headers()['x-qh-cache'] || '').toLowerCase();
    if (h === 'sw') report[phase + 'Sw'] += 1;
    else report[phase + 'Net'] += 1;
  } catch { /* ignore */ }
});

try {
  await page.addInitScript(() => {
    localStorage.setItem('qhhue_intro_off', '1');
    sessionStorage.setItem('qh_mobile_fs_dismiss', '1');
  });
  await page.goto(base, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await closeIntro(page);
  await page.waitForTimeout(800);
  // Chờ SW control
  await page.waitForFunction(async () => {
    if (!navigator.serviceWorker) return false;
    const reg = await navigator.serviceWorker.getRegistration();
    return !!(reg && (reg.active || reg.waiting || navigator.serviceWorker.controller));
  }, null, { timeout: 20000 }).catch(() => {});
  await openQhpk(page);
  // Đợi vài request pmtiles
  for (let i = 0; i < 40; i += 1) {
    if (report.firstNet + report.firstSw >= 3) break;
    await page.waitForTimeout(500);
  }
  report.caches = await page.evaluate(async () => (await caches.keys()).sort());
  assert.ok(report.caches.includes('qh-hue-data-v1'), `thiếu DATA_CACHE: ${report.caches.join(',')}`);
  assert.ok(report.firstNet + report.firstSw >= 1, 'chưa thấy request pmtiles lần 1');

  // Bump SHELL_V ảo — URL PMTiles (?v=GBA_V) không đổi
  shellOverride = '20261207probe';
  phase = 'after';
  await page.goto(base + '?probe=1', { waitUntil: 'domcontentloaded', timeout: 60000 });
  await closeIntro(page);
  await page.evaluate(async () => {
    const reg = await navigator.serviceWorker.getRegistration();
    if (reg) await reg.update();
  });
  await page.waitForTimeout(1500);
  await page.reload({ waitUntil: 'domcontentloaded', timeout: 60000 });
  await closeIntro(page);
  await openQhpk(page);
  for (let i = 0; i < 40; i += 1) {
    if (report.afterSw + report.afterNet >= 2) break;
    await page.waitForTimeout(500);
  }
  // Chờ wave tải xong / ẩn khung nếu chỉ còn cache.
  for (let i = 0; i < 30; i += 1) {
    const vis = await page.evaluate(() => {
      const el = document.getElementById('dataLoadNotice');
      return {
        visible: !!(el && !el.hidden && el.getAttribute('aria-hidden') !== 'true'),
        text: (el && el.querySelector('#dataLoadText')?.textContent) || ''
      };
    });
    report.noticeVisible = vis.visible;
    report.noticeText = vis.text;
    if (!vis.visible) break;
    await page.waitForTimeout(400);
  }
  report.cachesAfter = await page.evaluate(async () => (await caches.keys()).sort());
  // Entry trong DATA_CACHE đã gắn X-QH-Cache: sw lúc put; sau bump SHELL_V vẫn còn.
  report.cachedProbe = await page.evaluate(async () => {
    const cache = await caches.open('qh-hue-data-v1');
    const keys = await cache.keys();
    const pm = keys.filter((r) => /\.pmtiles/i.test(r.url));
    if (!pm.length) return { ok: false, reason: 'no-pmtiles-in-data-cache', n: 0 };
    const req = pm.find((r) => !/[?&]qh-range=/.test(r.url)) || pm[0];
    const hit = await cache.match(req);
    const base = req.url.replace(/([?&])qh-range=[^&]*/g, '').replace(/[?&]$/, '');
    return {
      ok: !!hit,
      n: pm.length,
      url: base,
      cacheHeader: (hit && hit.headers.get('x-qh-cache')) || '',
      shellVInUrl: /[?&]v=20261207[a-z]/.test(base),
      gbaVInUrl: /[?&]v=20261026\b/.test(base)
    };
  });
  console.log(JSON.stringify({ ...report, consoleErrors: consoleErrors.slice(0, 5) }, null, 2));
  assert.ok(report.cachesAfter.includes('qh-hue-data-v1'), 'DATA_CACHE bị xóa sau bump SHELL_V');
  assert.ok(report.cachesAfter.includes('qh-hue-20261207probe'), 'vỏ trang phải đổi theo SHELL_V mới');
  assert.ok(!report.cachesAfter.includes(`qh-hue-${shellBefore}`), 'cache vỏ cũ phải bị xóa');
  assert.ok(report.cachedProbe && report.cachedProbe.ok, 'DATA_CACHE phải còn ít nhất một .pmtiles');
  assert.ok(report.cachedProbe.n >= 1, 'phải có entry PMTiles trong DATA_CACHE');
  assert.equal(report.cachedProbe.cacheHeader, 'sw', 'bản ghi DATA_CACHE phải mang X-QH-Cache: sw');
  assert.equal(report.cachedProbe.shellVInUrl, false, 'URL PMTiles không được gắn SHELL_V');
  assert.equal(report.cachedProbe.gbaVInUrl, false, 'URL PMTiles không dùng GBA_V');
  assert.ok(/[?&]v=[0-9a-f]{8,}/i.test(report.cachedProbe.url || ''), 'URL PMTiles gắn hash manifest');
  assert.ok(report.afterSw >= 1, `sau bump phải thấy X-QH-Cache: sw (sw=${report.afterSw})`);
  assert.equal(report.noticeVisible, false, `không được hiện thông báo tải khi lấy từ cache (${report.noticeText})`);
  console.log(JSON.stringify({
    ok: true,
    afterSw: report.afterSw,
    afterNet: report.afterNet,
    dataEntries: report.cachedProbe.n,
    cachedProbe: report.cachedProbe
  }));
} finally {
  await browser.close();
  server.close();
}
