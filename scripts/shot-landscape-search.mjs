/**
 * Chụp ô tìm ngang thấp (1024×473), dọc 412×915, desktop 1440×900.
 * Lưu docs/screenshots/landscape-search/
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pub = path.join(root, 'public');
const outDir = path.join(root, 'docs', 'screenshots', 'landscape-search');
const LIVE = 'https://qh-hue.donghoangsxd.workers.dev';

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
      fetch(target, { method: req.method, headers: { accept: req.headers.accept || '*/*' } })
        .then(async (up) => {
          res.writeHead(up.status, { 'content-type': up.headers.get('content-type') || 'application/octet-stream' });
          res.end(Buffer.from(await up.arrayBuffer()));
        })
        .catch((err) => {
          res.writeHead(502);
          res.end(String(err?.message || err));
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
    document.getElementById('btnOverviewClose')?.click();
    document.getElementById('overview')?.classList.remove('is-open');
    document.body.classList.remove('overview-open');
    document.getElementById('whatsNewPanel')?.setAttribute('hidden', '');
    document.querySelectorAll('.sw-update, .app-toast, .install-app, #installApp').forEach((el) => {
      el.style.display = 'none';
      el.setAttribute('hidden', '');
    });
  });
  await page.waitForTimeout(200);
}

async function prepPhone(page, { landscape, panelOpen }) {
  await page.evaluate(({ landscape: land, panelOpen: open }) => {
    document.documentElement.classList.add('is-phone');
    document.documentElement.classList.toggle('is-landscape', land);
    document.body.classList.toggle('right-collapsed', !open);
    document.body.classList.add('bottom-collapsed');
    try { localStorage.setItem('qhhue_title_off', '0'); } catch { /* ignore */ }
    document.documentElement.classList.remove('title-dismissed');
  }, { landscape, panelOpen });
  if (panelOpen) {
    await page.evaluate(() => {
      document.getElementById('btnExpandRightPanel')?.click();
      document.body.classList.remove('right-collapsed');
    });
  }
  await page.waitForTimeout(400);
}

async function waitMap(page) {
  await page.waitForSelector('#quickLaunchInput', { timeout: 90000 });
  await closeIntro(page);
  await page.waitForTimeout(2000);
}

async function overlapCheck(page) {
  return page.evaluate(() => {
    const q = document.getElementById('quickLaunch')?.getBoundingClientRect();
    const sel = document.getElementById('qhLevelSelect')?.getBoundingClientRect();
    const collapse = document.getElementById('btnCollapseRightPanel')?.getBoundingClientRect();
    const title = document.getElementById('mapTitle')?.getBoundingClientRect();
    const tb = document.querySelector('.map-toolbar')?.getBoundingClientRect();
    const hits = (a, b) => {
      if (!a || !b) return false;
      return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
    };
    return {
      searchOverlapsSelect: hits(q, sel),
      searchOverlapsCollapse: hits(q, collapse),
      titleRight: title?.right,
      toolbarLeft: tb?.left,
      titlePastToolbar: title && tb ? title.right > tb.left - 2 : false
    };
  });
}

async function run() {
  fs.mkdirSync(outDir, { recursive: true });
  const chrome = chromePath();
  if (!chrome) throw new Error('Không tìm thấy Chrome — đặt CHROME_PATH');
  const chromium = await loadChromium();
  const server = await startServer();
  const port = server.address().port;
  const base = `http://127.0.0.1:${port}/index.html`;

  const shots = [
    { file: 'landscape-1024x473-panel-open.png', w: 1024, h: 473, landscape: true, panelOpen: true, hasTouch: true },
    { file: 'portrait-412x915.png', w: 412, h: 915, landscape: false, panelOpen: true, hasTouch: true },
    { file: 'desktop-1440x900.png', w: 1440, h: 900, landscape: false, panelOpen: false, hasTouch: false }
  ];

  const browser = await chromium.launch({
    executablePath: chrome,
    headless: true,
    args: ['--disable-dev-shm-usage']
  });

  let landscapeMetrics = null;
  for (const s of shots) {
    const ctx = await browser.newContext({
      viewport: { width: s.w, height: s.h },
      deviceScaleFactor: 1,
      isMobile: s.hasTouch,
      hasTouch: s.hasTouch
    });
    const page = await ctx.newPage();
    await page.goto(base, { waitUntil: 'domcontentloaded', timeout: 120000 });
    await waitMap(page);
    if (s.w <= 840 || s.hasTouch) {
      await prepPhone(page, { landscape: s.landscape, panelOpen: s.panelOpen });
      await page.waitForTimeout(500);
    }
    if (s.file.startsWith('landscape')) {
      landscapeMetrics = await overlapCheck(page);
      console.log('overlap', landscapeMetrics);
    }
    await page.screenshot({ path: path.join(outDir, s.file), type: 'png' });
    await ctx.close();
  }

  await browser.close();
  server.close();

  if (landscapeMetrics?.searchOverlapsSelect || landscapeMetrics?.searchOverlapsCollapse || landscapeMetrics?.titlePastToolbar) {
    process.exitCode = 1;
    console.error('FAIL overlap checks', landscapeMetrics);
  }
}

run().catch((e) => {
  console.error(e);
  process.exit(1);
});