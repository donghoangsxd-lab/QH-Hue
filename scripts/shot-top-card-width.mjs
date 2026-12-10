/**
 * Đo + chụp độ rộng #mapTitle / #quickLaunch lúc DOMContentLoaded và sau 3s.
 * PHASE=before|after (mặc định after). Lưu docs/screenshots/top-card-width/.
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pub = path.join(root, 'public');
const outDir = path.join(root, 'docs', 'screenshots', 'top-card-width');
const LIVE = 'https://qh-hue.donghoangsxd.workers.dev';
const PHASE = (process.env.PHASE || 'after').toLowerCase() === 'before' ? 'before' : 'after';

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.geojson': 'application/geo+json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.webmanifest': 'application/manifest+json',
  '.pmtiles': 'application/octet-stream'
};

function chromePath() {
  const fromEnv = process.env.CHROME_PATH;
  if (fromEnv && fs.existsSync(fromEnv)) return fromEnv;
  return [
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'Google\\Chrome\\Application\\chrome.exe') : '',
    '/usr/bin/google-chrome-stable'
  ].find((p) => p && fs.existsSync(p)) || null;
}

async function loadChromium() {
  try {
    const mod = await import('playwright-core');
    return mod.chromium || mod.default.chromium;
  } catch { /* fallback */ }
  const prefix = path.join(process.env.TEMP || 'C:\\Temp', 'pw-core-shot');
  const candidate = path.join(prefix, 'node_modules', 'playwright-core', 'index.js');
  if (!fs.existsSync(candidate)) {
    fs.mkdirSync(prefix, { recursive: true });
    const inst = spawnSync('npm', ['install', '--prefix', prefix, 'playwright-core@1.49.1', '--no-save', '--silent'], {
      stdio: 'inherit',
      shell: process.platform === 'win32'
    });
    if (inst.status) throw new Error('không cài được playwright-core');
  }
  const mod = await import(pathToFileURL(candidate).href);
  return mod.chromium || mod.default.chromium;
}

function startServer() {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/gcs/')) {
      const target = new URL(url.pathname + url.search, LIVE);
      const headers = { accept: req.headers.accept || '*/*' };
      if (req.headers.range) headers.range = req.headers.range;
      fetch(target, { method: req.method, headers }).then(async (up) => {
        const out = { 'content-type': up.headers.get('content-type') || 'application/octet-stream' };
        const cr = up.headers.get('content-range');
        if (cr) out['content-range'] = cr;
        if (up.headers.get('accept-ranges')) out['accept-ranges'] = up.headers.get('accept-ranges');
        res.writeHead(up.status, out);
        res.end(Buffer.from(await up.arrayBuffer()));
      }).catch((err) => {
        res.writeHead(502);
        res.end(String(err && err.message || err));
      });
      return;
    }
    let rel = decodeURIComponent(url.pathname);
    if (rel === '/' || rel.endsWith('/')) rel = '/index.html';
    const file = path.normalize(path.join(pub, rel.replace(/^\//, '')));
    if (!file.startsWith(pub) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      res.writeHead(404);
      res.end('not found');
      return;
    }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
    res.end(fs.readFileSync(file));
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}

async function closeIntro(page) {
  await page.evaluate(() => {
    try { localStorage.removeItem('qhhue_title_off'); } catch { /* */ }
    document.documentElement.classList.remove('title-dismissed');
    document.getElementById('btnOverviewClose')?.click();
    document.getElementById('overview')?.classList.remove('is-open');
    document.body.classList.remove('overview-open');
    document.getElementById('whatsNewPanel')?.setAttribute('hidden', '');
    document.querySelectorAll('.sw-update, .app-toast, [class*="toast"], .install-app, #installApp').forEach((el) => {
      el.style.display = 'none';
      el.setAttribute('hidden', '');
    });
  });
}

function measureFn() {
  const t = document.getElementById('mapTitle')?.getBoundingClientRect();
  const q = document.getElementById('quickLaunch')?.getBoundingClientRect();
  const cs = getComputedStyle(document.documentElement);
  return {
    titleW: t ? +t.width.toFixed(2) : null,
    searchW: q ? +q.width.toFixed(2) : null,
    titleL: t ? +t.left.toFixed(2) : null,
    searchL: q ? +q.left.toFixed(2) : null,
    dW: t && q ? +(q.width - t.width).toFixed(2) : null,
    dL: t && q ? +(q.left - t.left).toFixed(2) : null,
    cssW: cs.getPropertyValue('--top-card-w').trim() || cs.getPropertyValue('--map-title-w').trim(),
    titleHVar: cs.getPropertyValue('--title-h').trim()
  };
}

async function cdpPng(page, clip) {
  const cdp = await page.context().newCDPSession(page);
  try {
    const params = { format: 'png', fromSurface: true };
    if (clip) {
      params.clip = {
        x: clip.x,
        y: clip.y,
        width: clip.width,
        height: clip.height,
        scale: 1
      };
    }
    const { data } = await cdp.send('Page.captureScreenshot', params);
    return Buffer.from(data, 'base64');
  } finally {
    await cdp.detach().catch(() => {});
  }
}

async function shotPair(page, label) {
  fs.mkdirSync(outDir, { recursive: true });
  const full = path.join(outDir, `${label}.png`);
  const crop = path.join(outDir, `${label}-crop.png`);
  // CDP tránh Playwright chờ document.fonts.ready (font treo → timeout).
  fs.writeFileSync(full, await cdpPng(page));
  const box = await page.evaluate(() => {
    const t = document.getElementById('mapTitle')?.getBoundingClientRect();
    const q = document.getElementById('quickLaunch')?.getBoundingClientRect();
    if (!t || !q) return null;
    const left = Math.max(0, Math.min(t.left, q.left) - 12);
    const top = Math.max(0, Math.min(t.top, q.top) - 12);
    const right = Math.max(t.right, q.right) + 12;
    const bottom = Math.max(t.bottom, q.bottom) + 12;
    return {
      x: Math.floor(left),
      y: Math.floor(top),
      width: Math.ceil(right - left),
      height: Math.ceil(bottom - top)
    };
  });
  if (box && box.width > 8 && box.height > 8) {
    fs.writeFileSync(crop, await cdpPng(page, box));
  }
  return { full, crop: box ? crop : null };
}

async function runCase(browser, baseUrl, { engine, w, h, mobile }) {
  const context = await browser.newContext({
    viewport: { width: w, height: h },
    deviceScaleFactor: mobile ? 2 : 1,
    isMobile: !!mobile,
    hasTouch: !!mobile,
    userAgent: mobile
      ? 'Mozilla/5.0 (iPhone; CPU iPhone OS 16_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.0 Mobile/15E148 Safari/604.1'
      : undefined
  });
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  try {
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  } catch { /* không hỗ trợ */ }

  const q = engine === 'leaflet' ? 'engine=leaflet' : 'engine=maplibre';
  const url = `${baseUrl}/?${q}&ll=16.4637,107.5909,12`;
  const nav = page.goto(url, { waitUntil: 'domcontentloaded', timeout: 120000 });
  // Đo sớm nhất có thể sau khi #mapTitle và #quickLaunch có kích thước
  await page.waitForSelector('#mapTitle', { state: 'attached', timeout: 60000 });
  await page.waitForSelector('#quickLaunch', { state: 'attached', timeout: 60000 });
  await closeIntro(page);
  if (mobile) {
    await page.evaluate(() => {
      document.documentElement.classList.add('is-phone');
      document.body.classList.add('right-collapsed', 'bottom-collapsed');
    });
  }
  const t0 = await page.evaluate(measureFn);
  const tag = `${PHASE}-${engine}-${w}x${h}`;
  const shots0 = await shotPair(page, `${tag}-t0`);
  await nav.catch(() => {});
  await page.waitForTimeout(3000);
  await closeIntro(page);
  const t3 = await page.evaluate(measureFn);
  const shots3 = await shotPair(page, `${tag}-t3s`);
  await context.close();
  return {
    engine,
    viewport: `${w}x${h}`,
    mobile: !!mobile,
    t0,
    t3s: t3,
    equalT0: t0.dW != null && Math.abs(t0.dW) <= 1,
    equalT3: t3.dW != null && Math.abs(t3.dW) <= 1,
    shots: { t0: shots0, t3s: shots3 }
  };
}

const server = await startServer();
const port = server.address().port;
const baseUrl = `http://127.0.0.1:${port}`;
const chromium = await loadChromium();
const browser = await chromium.launch({
  executablePath: chromePath(),
  args: ['--no-sandbox', '--disable-gpu']
});

const cases = process.env.CASES === 'pair'
  ? [
    { engine: 'maplibre', w: 1366, h: 768, mobile: false },
    { engine: 'leaflet', w: 1366, h: 768, mobile: false },
    { engine: 'maplibre', w: 390, h: 844, mobile: true }
  ]
  : [
    { engine: 'maplibre', w: 1366, h: 768, mobile: false },
    { engine: 'maplibre', w: 1920, h: 1080, mobile: false },
    { engine: 'leaflet', w: 1366, h: 768, mobile: false },
    { engine: 'maplibre', w: 390, h: 844, mobile: true }
  ];

const report = { phase: PHASE, at: new Date().toISOString(), cases: [] };
try {
  for (const c of cases) {
    const row = await runCase(browser, baseUrl, c);
    report.cases.push(row);
    console.log(JSON.stringify({
      phase: PHASE,
      engine: row.engine,
      viewport: row.viewport,
      t0: { titleW: row.t0.titleW, searchW: row.t0.searchW, dW: row.t0.dW },
      t3s: { titleW: row.t3s.titleW, searchW: row.t3s.searchW, dW: row.t3s.dW },
      equalT0: row.equalT0,
      equalT3: row.equalT3
    }));
  }
} finally {
  await browser.close();
  server.close();
}

const reportPath = path.join(outDir, `report-${PHASE}.json`);
fs.writeFileSync(reportPath, JSON.stringify(report, null, 2));
console.log('wrote', reportPath);
if (PHASE === 'after') {
  const bad = report.cases.filter((c) => !c.equalT0 || !c.equalT3);
  if (bad.length) {
    console.error('FAIL: width lệch sau sửa', bad.map((b) => `${b.engine}@${b.viewport}`));
    process.exit(1);
  }
  console.log('shot-top-card-width after ok');
}
