// Chụp trước/sau chỗ giao cắt QHPK (lô cũ bị ẩn cả polygon). Đóng Giới thiệu.
// Ảnh → docs/screenshots/qhpk-supersede-{site}-{before|after}.png
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pub = path.join(root, 'public');
const SHOT_DIR = process.env.SHOT_DIR || path.join(root, 'docs', 'screenshots');

const SITES = [
  // Mép đông Bac HL ∩ Kim Long — phần lô cũ ngoài ranh mới (trước đây bị ẩn cả lô)
  { id: 'huong-long', lat: 16.47163, lng: 107.55548, z: 16 },
  { id: 'vy-da', lat: 16.4708, lng: 107.5955, z: 16 },
  { id: 'phu-hau', lat: 16.4820, lng: 107.5805, z: 16 }
];

const TILES = [
  'qhct-xay-dung-khu-vuc-huong-long-af939c14.pmtiles',
  'qhpk-khu-do-thi-phia-bac-phuong-huong-long-phuong-an-hoa-phu-e3db3e41.pmtiles',
  'qhpk-kim-long-b479902d.pmtiles',
  'qhpk-huong-an-a1028a1f.pmtiles',
  'qhpk-vy-da-1b5f0ef9.pmtiles',
  'qhpk-phu-hau-phu-hiep-phu-cat-a90b5eea.pmtiles'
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

function swapTilesFromMain() {
  const bak = {};
  for (const name of TILES) {
    const abs = path.join(pub, 'data/qhpk-pilot', name);
    if (!fs.existsSync(abs)) continue;
    bak[name] = fs.readFileSync(abs);
    const r = spawnSync('git', ['show', `origin/main:public/data/qhpk-pilot/${name}`], {
      cwd: root, encoding: 'buffer', maxBuffer: 40e6
    });
    if ((r.status || 0) !== 0 || !r.stdout?.length) {
      console.warn('skip restore', name);
      continue;
    }
    fs.writeFileSync(abs, r.stdout);
  }
  return bak;
}

function restoreTiles(bak) {
  for (const [name, buf] of Object.entries(bak)) {
    fs.writeFileSync(path.join(pub, 'data/qhpk-pilot', name), buf);
  }
}

async function shootAll(page, tag) {
  const out = [];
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
    const tiles = await import('./js/qhpkTiles.js');
    window.__qhMap = map;
    window.__qhRefresh = refreshQhpkTiles;
    window.__qhTiles = tiles;
  });
  // QHCT mặc định tắt lô — bật rõ các đồ án vùng chồng.
  await page.evaluate(() => {
    const keys = ['huong-long', 'kim-long', 'huong-an', 'vy-da', 'phu-hau', 'bac-phuong-huong'];
    const {
      setQhpkTileLots, setQhctTileLots, QHPK_TILE_SCHEMES, QHCT_TILE_SCHEMES
    } = window.__qhTiles;
    for (const s of [...(QHPK_TILE_SCHEMES || []), ...(QHCT_TILE_SCHEMES || [])]) {
      const id = `${s.slug || ''} ${s.name || ''}`.toLowerCase();
      if (!keys.some((k) => id.includes(k))) continue;
      setQhpkTileLots(s.name, true);
      setQhctTileLots?.(s.name, true);
    }
    window.__qhRefresh?.();
  });
  for (const site of SITES) {
    await page.evaluate(({ lat, lng, z }) => {
      window.__qhMap.setView([lat, lng], z, { animate: false });
      window.__qhMap.fire('moveend');
      window.__qhRefresh?.();
    }, site);
    await page.waitForTimeout(5000);
    await page.waitForFunction(() => {
      const canvases = [...document.querySelectorAll('.qhpk-tile-fill')];
      let ink = 0;
      for (const c of canvases) {
        try {
          const ctx = c.getContext('2d', { willReadFrequently: true });
          if (!ctx) continue;
          const { data } = ctx.getImageData(0, 0, Math.min(c.width, 64), Math.min(c.height, 64));
          for (let i = 3; i < data.length; i += 16) if (data[i] > 8) { ink += 1; break; }
        } catch { /* */ }
      }
      return ink >= 2;
    }, { timeout: 90000 }).catch(() => {});
    await page.waitForTimeout(1500);
    await page.evaluate(() => {
      document.getElementById('overviewPanel')?.setAttribute('hidden', '');
      document.body.classList.remove('overview-open', 'intro-open');
    });
    const file = path.join(SHOT_DIR, `qhpk-supersede-${site.id}-${tag}.png`);
    await page.screenshot({ path: file, fullPage: false });
    out.push(file);
    console.log(file);
  }
  return out;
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
  bak = swapTilesFromMain();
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
    shots.push(...await shootAll(page, 'before'));
  } finally {
    await browser.close();
    server.close();
  }
} finally {
  if (bak) restoreTiles(bak);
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
    shots.push(...await shootAll(page, 'after'));
  } finally {
    await browser.close();
    server.close();
  }
}

console.log(JSON.stringify({ ok: true, shots }, null, 2));
