// Chụp z16 hai vùng chồng QHC trung tâm. Đóng panel Giới thiệu trước.
// SHOT_TAG=before|after SHOT_OUT=C:\opt\cursor\artifacts
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pub = path.join(root, 'public');
const TAG = process.env.SHOT_TAG || 'shot';
const OUT = process.env.SHOT_OUT
  || (fs.existsSync('C:\\opt\\cursor\\artifacts') ? 'C:\\opt\\cursor\\artifacts' : path.join(root, 'artifacts'));
fs.mkdirSync(OUT, { recursive: true });

const JOBS = [
  { key: 'tt-4966-x-3696', lat: 16.462881, lng: 107.494895, z: 16 },
  { key: 'tt-2165-x-4009', lat: 16.411849, lng: 107.399466, z: 16 }
];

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
  res.writeHead(200, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store'
  });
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
        const len = end - start + 1;
        res.writeHead(206, {
          'content-type': type,
          'content-length': String(len),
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

function chromePath() {
  if (process.env.CHROME_PATH && fs.existsSync(process.env.CHROME_PATH)) return process.env.CHROME_PATH;
  const candidates = [
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    `${process.env.LOCALAPPDATA}\\Google\\Chrome\\Application\\chrome.exe`
  ];
  return candidates.find((p) => fs.existsSync(p));
}

async function closeIntro(page) {
  await page.evaluate(() => {
    localStorage.setItem('qhhue_intro_off', '1');
    sessionStorage.setItem('qh_mobile_fs_dismiss', '1');
    document.getElementById('introOverlay')?.remove();
    document.body.classList.remove('intro-open', 'overview-open', 'ov-open', 'whats-new-open');
    const btn = document.getElementById('btnIntro');
    if (btn && btn.getAttribute('aria-pressed') === 'true') btn.click();
    document.querySelectorAll(
      '#overviewPanel, #ovPanel, .ov-panel, .overview-panel, #whatsNewPanel, .wn-panel'
    ).forEach((n) => {
      n.hidden = true;
      n.style.display = 'none';
      n.classList.remove('is-open', 'open');
    });
  });
}

async function openAxisPanel(page) {
  if (!(await page.evaluate(() => document.body.classList.contains('right-collapsed')))) return;
  await page.click('#axisDock [data-axis-dock="quyhoach"]');
  await page.waitForFunction(() => !document.body.classList.contains('right-collapsed'));
}

async function openLevel(page, id) {
  const current = await page.evaluate(() => document.body.dataset.level || '');
  if (current === id) return;
  await openAxisPanel(page);
  const onAxis = await page.evaluate(
    (want) => document.querySelector('#layerMagTrack .is-current')?.dataset.mainTab === want,
    'quyhoach'
  );
  if (!onAxis) {
    await page.locator('#layerMagTrack .is-current').click({ force: true });
    await page.locator('#layerMagMenu:not([hidden]) [data-mag-go="quyhoach"]').click();
    await page.waitForFunction(
      (want) => document.querySelector('#layerMagTrack .is-current')?.dataset.mainTab === want,
      'quyhoach'
    );
  }
  await page.evaluate(() => {
    const menu = document.getElementById('layerMagMenu');
    if (menu) menu.hidden = true;
  });
  const sel = page.locator('#qhLevelSelect');
  await sel.waitFor({ state: 'visible' });
  await sel.selectOption(id);
  await page.waitForFunction((want) => document.body.dataset.level === want, id);
}

async function bindMap(page) {
  await page.evaluate(async () => {
    const { map } = await import('./js/mapEngine.js');
    const { planMap, getViewMode } = await import('./js/planMap.js');
    window.__qhShotMap = getViewMode() === 'QH' && planMap ? planMap : map;
  });
}

async function waitInk(page) {
  let last = null;
  for (let i = 0; i < 60; i += 1) {
    last = await page.evaluate(() => {
      const fills = [...document.querySelectorAll('.qhpk-tile-fill')];
      let ink = 0;
      fills.forEach((cv) => {
        if (!(cv instanceof HTMLCanvasElement) || cv.width < 8) return;
        try {
          const ctx = cv.getContext('2d', { willReadFrequently: true });
          const { data } = ctx.getImageData(0, 0, Math.min(64, cv.width), Math.min(64, cv.height));
          for (let j = 3; j < data.length; j += 16) {
            if (data[j] > 8) { ink += 1; break; }
          }
        } catch { /* */ }
      });
      return { fills: fills.length, ink };
    });
    if (last.ink >= 2) return last;
    await page.waitForTimeout(500);
  }
  return last;
}

const server = await startServer();
const port = server.address().port;
const base = `http://127.0.0.1:${port}/`;
const chrome = chromePath();
if (!chrome) {
  server.close();
  throw new Error('Không tìm thấy Chrome');
}
const chromium = await loadChromium();
const browser = await chromium.launch({
  executablePath: chrome,
  headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage']
});
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const results = [];

try {
  await page.addInitScript(() => {
    localStorage.setItem('qhhue_intro_off', '1');
    sessionStorage.setItem('qh_mobile_fs_dismiss', '1');
  });
  await page.goto(`${base}?ll=${JOBS[0].lat},${JOBS[0].lng},${JOBS[0].z}`, {
    waitUntil: 'domcontentloaded',
    timeout: 90000
  });
  await closeIntro(page);
  await page.waitForTimeout(800);
  await openLevel(page, 'qhc10');
  await page.evaluate(() => {
    const box = document.getElementById('chk_qhc10');
    if (box && !box.checked) box.click();
  });
  await bindMap(page);

  for (const job of JOBS) {
    await page.evaluate((p) => {
      const m = window.__qhShotMap;
      if (m) m.setView([p.lat, p.lng], p.z, { animate: false });
    }, job);
    await page.waitForTimeout(400);
    await page.evaluate(() => {
      const m = window.__qhShotMap;
      if (!m) return;
      m.fire('moveend');
      m.fire('zoomend');
    });
    const ink = await waitInk(page);
    await closeIntro(page);
    const file = path.join(OUT, `qhc-center-overlap-${job.key}-${TAG}.png`);
    await page.screenshot({ path: file, fullPage: false });
    results.push({ key: job.key, tag: TAG, file, ink });
    console.log('shot', file, ink);
  }
} finally {
  await browser.close();
  server.close();
}

console.log(JSON.stringify({ ok: true, tag: TAG, results }, null, 2));
