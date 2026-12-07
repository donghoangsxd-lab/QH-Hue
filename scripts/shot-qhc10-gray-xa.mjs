// Chụp QHC 1/10.000 một xã (mặc định Hương Sơn) ở z14 — đóng Giới thiệu trước.
// SHOT_DIR=%USERPROFILE%\cb52-shots  TAG=before|after  XA=huong-son
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pub = path.join(root, 'public');
const TAG = String(process.env.TAG || 'after').replace(/[^\w.-]+/g, '');
const XA = String(process.env.XA || 'huong-son').toLowerCase();
const SHOT_DIR = process.env.SHOT_DIR
  || path.join(process.env.USERPROFILE || root, 'cb52-shots');

const XA_VIEWS = {
  'huong-son': { lat: 16.18516, lng: 107.64032, z: 14, slug: 'qhc-xa-huong-son-442d7813' },
  'quang-an': { lat: 16.56238, lng: 107.55335, z: 14, slug: 'qhc-xa-quang-an-70f4db91' },
  'huong-phu': { lat: 16.20797, lng: 107.73831, z: 14, slug: 'qhc-xa-huong-phu-5508dd54' },
  'huong-huu': { lat: 16.13332, lng: 107.66053, z: 14, slug: 'qhc-xa-huong-huu-cb7f4149' }
};
const view = XA_VIEWS[XA] || XA_VIEWS['huong-son'];

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.geojson': 'application/geo+json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.webmanifest': 'application/manifest+json',
  '.woff2': 'font/woff2',
  '.pmtiles': 'application/octet-stream'
};

function stubApi(res, url) {
  const empty = JSON.stringify({});
  const list = JSON.stringify({ projects: [], wards: [], items: [], features: [] });
  const body = /getProjectIndex|getWardStats|getAdjustments|getNoxh|getLayerDecisions/.test(url.search)
    ? list
    : empty;
  res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(body);
}

function startServer() {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/gcs/')) {
      stubApi(res, url);
      return;
    }
    let rel = decodeURIComponent(url.pathname);
    if (rel.endsWith('/')) rel += 'index.html';
    const file = path.normalize(path.join(pub, rel));
    if (!file.startsWith(pub) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      res.writeHead(404);
      res.end('not found');
      return;
    }
    const range = req.headers.range;
    const stat = fs.statSync(file);
    const type = TYPES[path.extname(file)] || 'application/octet-stream';
    if (range && /\.pmtiles$/i.test(file)) {
      const m = /^bytes=(\d+)-(\d*)$/i.exec(range);
      if (m) {
        const start = Number(m[1]);
        const end = m[2] ? Number(m[2]) : Math.min(stat.size - 1, start + 16383);
        res.writeHead(206, {
          'content-type': type,
          'content-length': String(end - start + 1),
          'content-range': `bytes ${start}-${end}/${stat.size}`,
          'accept-ranges': 'bytes'
        });
        fs.createReadStream(file, { start, end }).pipe(res);
        return;
      }
    }
    res.writeHead(200, {
      'content-type': type,
      'content-length': String(stat.size),
      'accept-ranges': 'bytes'
    });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}

function pathToFileUrl(p) {
  const abs = path.resolve(p);
  if (process.platform === 'win32') return `file:///${abs.replace(/\\/g, '/')}`;
  return `file://${abs}`;
}

function findChrome() {
  if (process.env.CHROME_PATH && fs.existsSync(process.env.CHROME_PATH)) return process.env.CHROME_PATH;
  const candidates = process.platform === 'win32'
    ? [
      'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
      'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe'
    ]
    : ['/usr/bin/google-chrome-stable', '/usr/bin/google-chrome', '/usr/bin/chromium'];
  return candidates.find((p) => fs.existsSync(p)) || '';
}

async function loadChromium() {
  try {
    const mod = await import('playwright-core');
    return mod.chromium || mod.default.chromium;
  } catch { /* cài tạm */ }
  const prefix = process.platform === 'win32'
    ? path.join(process.env.TEMP || 'C:\\Temp', 'qh-pw-core')
    : '/tmp';
  const candidate = path.join(prefix, 'node_modules', 'playwright-core', 'index.js');
  if (!fs.existsSync(candidate)) {
    fs.mkdirSync(prefix, { recursive: true });
    const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';
    const inst = spawnSync(
      npmCmd,
      ['install', '--prefix', prefix, 'playwright-core@1.49.1', '--no-save', '--silent'],
      { stdio: 'inherit' }
    );
    if (inst.status) throw new Error('không cài được playwright-core');
  }
  const mod = await import(pathToFileUrl(candidate));
  return mod.chromium || mod.default.chromium;
}

const server = await startServer();
const port = server.address().port;
const base = `http://127.0.0.1:${port}/`;
fs.mkdirSync(SHOT_DIR, { recursive: true });
const chrome = findChrome();
if (!chrome) throw new Error('Không tìm thấy Chrome');
const chromium = await loadChromium();
const browser = await chromium.launch({
  executablePath: chrome,
  headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage']
});
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
try {
  await page.addInitScript(() => {
    localStorage.setItem('qhhue_intro_off', '1');
    sessionStorage.setItem('qh_mobile_fs_dismiss', '1');
  });
  await page.goto(base, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.evaluate(() => {
    document.getElementById('introOverlay')?.remove();
    document.body.classList.remove('intro-open');
    const btn = document.getElementById('btnIntro');
    if (btn && btn.getAttribute('aria-pressed') === 'true') btn.click();
  });
  await page.waitForTimeout(800);
  await page.evaluate(() => {
    const sel = document.getElementById('qhLevelSelect');
    if (sel) {
      sel.value = 'qhc10';
      sel.dispatchEvent(new Event('change', { bubbles: true }));
    }
    const box = document.getElementById('chk_qhc10');
    if (box && !box.checked) box.click();
  });
  await page.waitForTimeout(600);
  await page.evaluate(async (v) => {
    const { map } = await import('./js/mapEngine.js');
    const { planMap, getViewMode } = await import('./js/planMap.js');
    const m = getViewMode() === 'QH' && planMap ? planMap : map;
    window.__shotMap = m;
    m.setView([v.lat, v.lng], v.z, { animate: false });
    m.fire('moveend');
    m.fire('zoomend');
  }, view);
  await page.waitForTimeout(2800);
  const out = path.join(SHOT_DIR, `qhc10-${XA}-${TAG}-z14.png`);
  await page.screenshot({ path: out, fullPage: false });
  console.log(JSON.stringify({ ok: true, out, view, tag: TAG }));
} finally {
  await browser.close();
  server.close();
}
