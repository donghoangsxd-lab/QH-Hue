// Chụp cận lô đất hỗn hợp QHPK (O-HH / C_HH): z18, opacity 50%, đóng panel Giới thiệu.
// Ảnh → %USERPROFILE%\cb51-shots\honhop-z18.png
// Chạy: node scripts/shot-qhpk-honhop-z18.mjs
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pub = path.join(root, 'public');
const SHOT_DIR = process.env.SHOT_DIR
  || path.join(process.env.USERPROFILE || process.env.HOME || root, 'cb51-shots');
const OUT = path.join(SHOT_DIR, 'honhop-z18.png');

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
  } catch { /* cài tạm */ }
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

async function openQhpk(page) {
  await page.evaluate(() => {
    localStorage.setItem('qhhue_intro_off', '1');
    sessionStorage.setItem('qh_mobile_fs_dismiss', '1');
    document.getElementById('introOverlay')?.remove();
    document.body.classList.remove('intro-open');
    document.getElementById('btnIntro')?.setAttribute('aria-pressed', 'false');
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
}

const server = await startServer();
const port = server.address().port;
const chrome = [
  process.env.CHROME_PATH,
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe'
].find((p) => p && fs.existsSync(p));
if (!chrome) throw new Error('Không tìm thấy Chrome');
const chromium = await loadChromium();
fs.mkdirSync(SHOT_DIR, { recursive: true });

const browser = await chromium.launch({
  executablePath: chrome,
  headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage']
});
const page = await browser.newPage({
  viewport: { width: 1440, height: 900 },
  deviceScaleFactor: 1
});

try {
  await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await openQhpk(page);

  const hit = await page.evaluate(async () => {
    const { map, refreshQhpkTiles } = await import('./js/mapEngine.js');
    const { liveQhpkLayer } = await import('./js/qhpkTileLayer.js');
    const { landPatternKey, setLotOpacity } = await import('./js/tt16Symbols.js');
    window.__qhMap = map;
    const scans = [
      [16.4505, 107.5955],
      [16.455, 107.590],
      [16.448, 107.600],
      [16.460, 107.585],
      [16.440, 107.595]
    ];
    for (const [lat, lng] of scans) {
      map.setView([lat, lng], 16, { animate: false });
      map.fire('moveend');
      refreshQhpkTiles();
      await new Promise((r) => setTimeout(r, 1800));
      const layer = liveQhpkLayer(map) || liveQhpkLayer();
      if (!layer?._tiles) continue;
      const tileToLatLng = (z, x, y, px, py, extent = 4096) => {
        const n = 2 ** z;
        const u = (x + px / extent) / n;
        const v = (y + py / extent) / n;
        const lng2 = u * 360 - 180;
        const lat2 = (Math.atan(Math.sinh(Math.PI * (1 - 2 * v))) * 180) / Math.PI;
        return { lat: lat2, lng: lng2 };
      };
      for (const rec of Object.values(layer._tiles)) {
        const src = rec?.el?._qhpkSrc;
        const feats = rec?.el?._qhpkFeats || [];
        if (!src) continue;
        for (const ft of feats) {
          const p = ft.props || {};
          const key = landPatternKey(String(p.l || ''), String(p.n || ''));
          if (key !== 'O-HH' && key !== 'C-HH') continue;
          const ring = ft.rings && ft.rings[0];
          if (!ring || ring.length < 3) continue;
          let sx = 0;
          let sy = 0;
          for (const [px, py] of ring) { sx += px; sy += py; }
          const mid = tileToLatLng(src.z, src.x, src.y, sx / ring.length, sy / ring.length, ft.extent || 4096);
          if (!Number.isFinite(mid.lat) || mid.lat < 10 || mid.lat > 25) continue;
          setLotOpacity(0.5);
          const slider = document.getElementById('lotOpacity');
          if (slider) {
            slider.value = '50';
            slider.dispatchEvent(new Event('input', { bubbles: true }));
          }
          map.setView([mid.lat, mid.lng], 18, { animate: false });
          map.fire('zoomend');
          map.fire('moveend');
          refreshQhpkTiles();
          return { key, lat: mid.lat, lng: mid.lng, layer: String(p.l || ''), name: String(p.n || '') };
        }
      }
    }
    return null;
  });
  console.log(JSON.stringify({ hit }, null, 2));
  if (!hit) throw new Error('Không tìm thấy lô O-HH/C-HH');
  await page.waitForTimeout(2200);
  await page.screenshot({ path: OUT, fullPage: false });
  console.log(OUT);
} finally {
  await browser.close();
  server.close();
}

console.log(JSON.stringify({ ok: true, file: OUT }, null, 2));
