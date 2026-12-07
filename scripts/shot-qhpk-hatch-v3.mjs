// Chụp v3: z18 desktop op 20/80/100 tại lô tôn giáo (DT-TG) và khu Nam QHPK.
// Chạy: node scripts/shot-qhpk-hatch-v3.mjs
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pub = path.join(root, 'public');
const SHOT_DIR = process.env.SHOT_DIR
  || path.join(process.env.USERPROFILE || process.env.HOME || root, 'cb51-shots');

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
const shots = [];

try {
  await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await openQhpk(page);

  // Quét khu Nam + rộng hơn để tìm lô DT-TG.
  const religion = await page.evaluate(async () => {
    const { map, refreshQhpkTiles } = await import('./js/mapEngine.js');
    const { liveQhpkLayer } = await import('./js/qhpkTileLayer.js');
    const { landPatternKey } = await import('./js/tt16Symbols.js');
    window.__qhMap = map;
    const scans = [
      [16.4505, 107.5955],
      [16.463, 107.585],
      [16.47, 107.58],
      [16.455, 107.605],
      [16.44, 107.59]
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
        const lng = u * 360 - 180;
        const lat = (Math.atan(Math.sinh(Math.PI * (1 - 2 * v))) * 180) / Math.PI;
        return { lat, lng };
      };
      for (const rec of Object.values(layer._tiles)) {
        const src = rec?.el?._qhpkSrc;
        const feats = rec?.el?._qhpkFeats || [];
        if (!src) continue;
        for (const ft of feats) {
          const p = ft.props || {};
          const key = landPatternKey(String(p.l || ''), String(p.n || ''));
          if (key !== 'DT-TG' && key !== 'T-DTTG' && key !== 'C-DTTG') continue;
          const ring = ft.rings && ft.rings[0];
          if (!ring || ring.length < 3) continue;
          let sx = 0;
          let sy = 0;
          for (const [px, py] of ring) { sx += px; sy += py; }
          const mid = tileToLatLng(src.z, src.x, src.y, sx / ring.length, sy / ring.length, ft.extent || 4096);
          if (!Number.isFinite(mid.lat) || mid.lat < 10 || mid.lat > 25) continue;
          return { key, lat: mid.lat, lng: mid.lng, layer: String(p.l || ''), name: String(p.n || '') };
        }
      }
    }
    return null;
  });
  console.log(JSON.stringify({ religion }, null, 2));
  if (!religion) throw new Error('Không tìm thấy lô DT-TG/T-DTTG/C-DTTG');

  const sites = [
    { tag: 'dttg', lat: religion.lat, lng: religion.lng },
    { tag: 'south', lat: 16.4505, lng: 107.5955 }
  ];
  const opacities = [0.2, 0.8, 1];

  for (const site of sites) {
    for (const op of opacities) {
      await page.evaluate(async ({ lat, lng, op }) => {
        const { setLotOpacity } = await import('./js/tt16Symbols.js');
        const m = window.__qhMap;
        m.setView([lat, lng], 18, { animate: false });
        m.fire('zoomend');
        m.fire('moveend');
        setLotOpacity(op);
        const slider = document.getElementById('lotOpacity');
        if (slider) {
          slider.value = String(Math.round(op * 100));
          slider.dispatchEvent(new Event('input', { bubbles: true }));
        }
      }, { lat: site.lat, lng: site.lng, op });
      await page.waitForTimeout(1800);
      const file = path.join(
        SHOT_DIR,
        `qhpk-${site.tag}-z18-desktop-dpr1-op${Math.round(op * 100)}-v3.png`
      );
      await page.screenshot({ path: file, fullPage: false });
      shots.push(file);
      console.log(file);
    }
  }
} finally {
  await browser.close();
  server.close();
}

console.log(JSON.stringify({ ok: true, dir: SHOT_DIR, shots }, null, 2));
