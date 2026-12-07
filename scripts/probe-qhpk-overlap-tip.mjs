// Chụp tooltip vùng chồng: trong phần giao / ngoài phần giao.
// SHOT_DIR=%USERPROFILE%\cb48-shots  node scripts/probe-qhpk-overlap-tip.mjs
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pub = path.join(root, 'public');
const SHOT_DIR = process.env.SHOT_DIR
  || path.join(process.env.USERPROFILE || process.env.HOME || root, 'cb48-shots');
fs.mkdirSync(SHOT_DIR, { recursive: true });

const INSIDE = { lat: 16.44541, lng: 107.56077, z: 15, id: 'tip-inside-overlap' };
const OUTSIDE = { lat: 16.44933, lng: 107.56803, z: 15, id: 'tip-outside-overlap' };

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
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
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}

async function loadChromium() {
  const candidates = [
    path.join(root, 'node_modules', 'playwright-core', 'index.js'),
    path.join(process.env.TEMP || 'C:\\Temp', 'qh-pw-core', 'node_modules', 'playwright-core', 'index.js'),
    path.join(root, '..', 'QH-Hue-wt-review-tiles-d64d', 'node_modules', 'playwright-core', 'index.js'),
    path.join(root, '..', 'QH-Hue-qhct-pmtiles', 'node_modules', 'playwright-core', 'index.js')
  ];
  for (const candidate of candidates) {
    if (!fs.existsSync(candidate)) continue;
    const mod = await import(pathToFileUrl(candidate));
    return mod.chromium || mod.default.chromium;
  }
  try {
    const mod = await import('playwright-core');
    return mod.chromium || mod.default.chromium;
  } catch { /* cài tạm */ }
  const prefix = path.join(process.env.TEMP || 'C:\\Temp', 'qh-pw-core');
  const candidate = path.join(prefix, 'node_modules', 'playwright-core', 'index.js');
  if (!fs.existsSync(candidate)) {
    fs.mkdirSync(prefix, { recursive: true });
    const inst = spawnSync(
      process.platform === 'win32' ? 'npm.cmd' : 'npm',
      ['install', '--prefix', prefix, 'playwright-core@1.49.1', '--no-save', '--silent'],
      { stdio: 'inherit', shell: true }
    );
    if (inst.status) throw new Error('không cài được playwright-core');
  }
  const mod = await import(pathToFileUrl(candidate));
  return mod.chromium || mod.default.chromium;
}

function pathToFileUrl(p) {
  let abs = path.resolve(p).replace(/\\/g, '/');
  if (!abs.startsWith('/')) abs = `/${abs}`;
  return `file://${abs}`;
}

function chromePath() {
  const candidates = process.platform === 'win32'
    ? [
      'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
      'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe'
    ]
    : ['/usr/bin/google-chrome-stable', '/usr/bin/google-chrome', '/usr/bin/chromium'];
  return candidates.find((p) => fs.existsSync(p)) || null;
}

async function closeIntro(page) {
  await page.evaluate(() => {
    localStorage.setItem('qhhue_intro_off', '1');
    sessionStorage.setItem('qh_mobile_fs_dismiss', '1');
    document.getElementById('introOverlay')?.remove();
    document.body.classList.remove('intro-open');
    const btn = document.getElementById('btnIntro');
    if (btn && btn.getAttribute('aria-pressed') === 'true') btn.click();
    document.getElementById('btnOverviewClose')?.click();
    document.getElementById('overviewPanel')?.classList.remove('is-open');
  });
}

async function openAxisPanel(page) {
  if (!(await page.evaluate(() => document.body.classList.contains('right-collapsed')))) return;
  await page.click('#axisDock [data-axis-dock="quyhoach"]');
  await page.waitForFunction(() => !document.body.classList.contains('right-collapsed'));
}

async function openQhpk(page) {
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
  await sel.selectOption('qhpk');
  await page.waitForFunction((want) => document.body.dataset.level === want, 'qhpk', { timeout: 90000 });
}

async function waitTiles(page) {
  const t0 = Date.now();
  while (Date.now() - t0 < 90000) {
    const last = await page.evaluate(async () => {
      try {
        const mod = await import('./js/qhpkTileLayer.js');
        const s = mod.qhpkTileStats();
        const notice = document.getElementById('dataLoadNotice');
        const busy = notice && !notice.hidden && getComputedStyle(notice).display !== 'none'
          && (notice.textContent || '').includes('%')
          && !(notice.textContent || '').includes('100%');
        return { ...s, loadBusy: !!busy };
      } catch {
        return { ink: 0, slotActive: 1, jobs: 1, loadBusy: true };
      }
    });
    if ((last.ink || 0) >= 4 && (last.slotActive || 0) === 0 && (last.jobs || 0) === 0 && !last.loadBusy) {
      await page.waitForTimeout(600);
      return last;
    }
    await page.waitForTimeout(400);
  }
  return null;
}

async function hoverAndShot(page, spot) {
  await page.evaluate(({ lat, lng, zoom }) => {
    window.__qhMap.setView([lat, lng], zoom, { animate: false });
  }, { lat: spot.lat, lng: spot.lng, zoom: spot.z });
  await page.waitForTimeout(800);
  await waitTiles(page);
  await closeIntro(page);

  const tip = await page.evaluate(async ({ lat, lng }) => {
    const m = window.__qhMap;
    const pt = m.latLngToContainerPoint([lat, lng]);
    const { revealTip } = await import('./js/qhpkOverlapIndex.js');
    const text = revealTip(lng, lat);
    // Di chuyển chuột thật để syncOverlapTip chạy như người dùng.
    const el = m.getContainer();
    const rect = el.getBoundingClientRect();
    return {
      text,
      x: rect.left + pt.x,
      y: rect.top + pt.y,
      hasTipClass: !!document.querySelector('.qhpk-overlap-tip')
    };
  }, { lat: spot.lat, lng: spot.lng });

  await page.mouse.move(tip.x, tip.y);
  await page.waitForTimeout(500);
  const after = await page.evaluate(() => {
    const el = document.querySelector('.qhpk-overlap-tip');
    return {
      visible: !!(el && getComputedStyle(el).display !== 'none' && getComputedStyle(el).visibility !== 'hidden'),
      text: el ? (el.textContent || '').trim() : ''
    };
  });

  const file = path.join(SHOT_DIR, `${spot.id}.png`);
  await page.screenshot({ path: file, fullPage: false });
  return { id: spot.id, file, revealTip: tip.text, ui: after };
}

async function main() {
  const exe = chromePath();
  if (!exe) throw new Error('không tìm thấy Chrome');
  const chromium = await loadChromium();
  const server = await startServer();
  const port = server.address().port;
  const browser = await chromium.launch({
    executablePath: exe,
    headless: true,
    args: ['--disable-dev-shm-usage']
  });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await page.addInitScript(() => {
    localStorage.setItem('qhhue_intro_off', '1');
    sessionStorage.setItem('qh_mobile_fs_dismiss', '1');
  });
  await page.goto(`http://127.0.0.1:${port}/?lotTiles=1`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await closeIntro(page);
  await page.waitForTimeout(600);
  await openQhpk(page);
  await page.evaluate(async () => {
    const { map, refreshQhpkTiles } = await import('./js/mapEngine.js');
    const { planMap, getViewMode } = await import('./js/planMap.js');
    window.__qhMap = getViewMode() === 'QH' && planMap ? planMap : map;
    if (typeof refreshQhpkTiles === 'function') refreshQhpkTiles();
  });
  await page.waitForTimeout(1200);
  await waitTiles(page);

  const inside = await hoverAndShot(page, INSIDE);
  const outside = await hoverAndShot(page, OUTSIDE);
  const summary = { shotDir: SHOT_DIR, inside, outside };
  fs.writeFileSync(path.join(SHOT_DIR, 'tip-probe.json'), JSON.stringify(summary, null, 2));
  console.log(JSON.stringify(summary, null, 2));

  await browser.close();
  server.close();
  if (!inside.revealTip || !/Vùng chồng/.test(inside.revealTip)) {
    throw new Error('điểm trong giao phải có revealTip');
  }
  if (outside.revealTip) throw new Error('điểm ngoài giao không được có revealTip');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
