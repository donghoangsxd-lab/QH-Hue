// Chụp lô Đất đào tạo/nghiên cứu (TT phía Nam NC.A-06, Phan Bội Châu) — trước (main) / sau (nhánh).
// Đóng panel Giới thiệu. Ảnh → docs/screenshots/qhpk-daotao-nc-{before|after}.png
// (Nhóm O-NO/HO/9-TM: scripts/shot-qhpk-pattern-verify.mjs)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pub = path.join(root, 'public');
const SHOT_DIR = path.join(root, 'docs/screenshots');
const SITE = { lat: 16.45672, lng: 107.58815, z: 18 };
const FILES = ['public/js/tt16Symbols.js'];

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

function startServer() {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/gcs/')) {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end('{}');
      return;
    }
    let rel = decodeURIComponent(url.pathname);
    if (rel.endsWith('/')) rel += 'index.html';
    const file = path.normalize(path.join(pub, rel));
    if (!file.startsWith(pub) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      res.writeHead(404); res.end('nf'); return;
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
    res.writeHead(200, { 'content-type': type, 'content-length': String(stat.size), 'accept-ranges': 'bytes' });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}

function pathToFileUrl(p) {
  const abs = path.resolve(p);
  return process.platform === 'win32' ? `file:///${abs.replace(/\\/g, '/')}` : `file://${abs}`;
}

async function loadChromium() {
  try {
    const mod = await import('playwright-core');
    return mod.chromium || mod.default.chromium;
  } catch { /* */ }
  const prefix = path.join(process.env.TEMP || 'C:\\Temp', 'qh-pw-core');
  const candidate = path.join(prefix, 'node_modules', 'playwright-core', 'index.js');
  if (!fs.existsSync(candidate)) {
    fs.mkdirSync(prefix, { recursive: true });
    spawnSync(process.platform === 'win32' ? 'npm.cmd' : 'npm',
      ['install', '--prefix', prefix, 'playwright-core@1.49.1', '--no-save', '--silent'],
      { stdio: 'inherit' });
  }
  const mod = await import(pathToFileUrl(candidate));
  return mod.chromium || mod.default.chromium;
}

function swapMain() {
  const bak = {};
  for (const rel of FILES) {
    const abs = path.join(root, rel);
    bak[rel] = fs.readFileSync(abs);
    const r = spawnSync('git', ['show', `origin/main:${rel}`], { cwd: root, encoding: 'buffer', maxBuffer: 20e6 });
    if ((r.status || 0) !== 0) throw new Error(`git show origin/main:${rel} failed`);
    fs.writeFileSync(abs, r.stdout);
  }
  return bak;
}

function restore(bak) {
  for (const [rel, buf] of Object.entries(bak)) {
    fs.writeFileSync(path.join(root, rel), buf);
  }
}

async function shoot(page, tag) {
  await page.goto(`http://127.0.0.1:${page.__port}/?v=${tag}`, { waitUntil: 'domcontentloaded', timeout: 90000 });
  await page.evaluate(() => {
    localStorage.setItem('qhhue_intro_off', '1');
    sessionStorage.setItem('qh_mobile_fs_dismiss', '1');
    document.getElementById('introOverlay')?.remove();
    document.body.classList.remove('intro-open');
    document.getElementById('overviewPanel')?.setAttribute('hidden', '');
    document.body.classList.remove('overview-open');
  });
  await page.evaluate(() => {
    const btn = document.getElementById('btnOverviewClose') || document.querySelector('#overviewPanel .ov-close');
    btn?.click();
  });
  if (await page.evaluate(() => document.body.classList.contains('right-collapsed'))) {
    await page.click('#axisDock [data-axis-dock="quyhoach"]');
    await page.waitForFunction(() => !document.body.classList.contains('right-collapsed'));
  }
  const onAxis = await page.evaluate(
    () => document.querySelector('#layerMagTrack .is-current')?.dataset.mainTab === 'quyhoach'
  );
  if (!onAxis) {
    await page.locator('#layerMagTrack .is-current').click({ force: true });
    await page.locator('#layerMagMenu:not([hidden]) [data-mag-go="quyhoach"]').click();
  }
  await page.locator('#qhLevelSelect').selectOption('qhpk');
  await page.waitForFunction(() => document.body.dataset.level === 'qhpk');
  await page.evaluate(async () => {
    const { map, refreshQhpkTiles } = await import('./js/mapEngine.js');
    window.__qhMap = map;
    window.__qhRefresh = refreshQhpkTiles;
  });
  // Mở / tick đồ án TT phía Nam (NC.A-06 gần Phan Bội Châu)
  await page.evaluate(() => {
    const search = document.getElementById('layerSearch');
    if (search) {
      search.value = 'phía Nam';
      search.dispatchEvent(new Event('input', { bubbles: true }));
    }
    const rows = [...document.querySelectorAll('#projectList .project-row, #projectList [data-tenqh], #projectList label')];
    const hit = rows.find((el) => /TT phía Nam|phia Nam|tt-phia-nam/i.test(el.textContent || ''));
    if (hit) {
      const chk = hit.querySelector('input[type=checkbox]') || hit.closest('.project-row')?.querySelector('input[type=checkbox]');
      if (chk && !chk.checked) chk.click();
      hit.click();
    }
  });
  await page.waitForTimeout(800);
  await page.evaluate(({ lat, lng, z }) => {
    window.__qhMap.setView([lat, lng], z, { animate: false });
    window.__qhMap.fire('moveend');
    window.__qhRefresh?.();
  }, SITE);
  await page.waitForFunction(() => {
    const n = document.getElementById('dataLoadNotice');
    if (!n || n.hidden || !n.offsetParent) return true;
    const op = getComputedStyle(n).opacity;
    return op === '0';
  }, { timeout: 120000 }).catch(() => {});
  await page.waitForTimeout(3000);
  await page.evaluate(() => {
    document.getElementById('overviewPanel')?.setAttribute('hidden', '');
    document.body.classList.remove('overview-open', 'intro-open');
    document.getElementById('btnOverviewClose')?.click();
  });
  // Đảm bảo pane lô đã vẽ canvas
  await page.waitForFunction(() => document.querySelectorAll('.qhpk-tile-fill, .qhpk-tile-hatch').length > 0, {
    timeout: 60000
  }).catch(() => {});
  await page.waitForTimeout(1500);
  const file = path.join(SHOT_DIR, `qhpk-daotao-nc-${tag}.png`);
  await page.screenshot({ path: file, fullPage: false });
  console.log(file);
  return file;
}

fs.mkdirSync(SHOT_DIR, { recursive: true });
const chrome = [
  process.env.CHROME_PATH,
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe'
].find((p) => p && fs.existsSync(p));
if (!chrome) throw new Error('Không tìm thấy Chrome');

const chromium = await loadChromium();
const shots = [];
let bak = null;
try {
  bak = swapMain();
  const server = await startServer();
  const port = server.address().port;
  const browser = await chromium.launch({
    executablePath: chrome,
    headless: true,
    args: ['--no-sandbox', '--disable-dev-shm-usage']
  });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
    page.__port = port;
    shots.push(await shoot(page, 'before'));
  } finally {
    await browser.close();
    server.close();
  }
} finally {
  if (bak) restore(bak);
}

{
  const server = await startServer();
  const port = server.address().port;
  const browser = await chromium.launch({
    executablePath: chrome,
    headless: true,
    args: ['--no-sandbox', '--disable-dev-shm-usage']
  });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
    page.__port = port;
    shots.push(await shoot(page, 'after'));
  } finally {
    await browser.close();
    server.close();
  }
}

console.log(JSON.stringify({ ok: true, shots }, null, 2));
