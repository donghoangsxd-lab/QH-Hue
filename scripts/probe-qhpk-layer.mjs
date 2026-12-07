// Chẩn đoán: có layer QHPK sau khi chọn cấp + setView?
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pub = path.join(root, 'public');
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json',
  '.pmtiles': 'application/octet-stream', '.png': 'image/png', '.svg': 'image/svg+xml',
  '.webp': 'image/webp', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json'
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
          'content-type': type, 'content-length': String(end - start + 1),
          'content-range': `bytes ${start}-${end}/${stat.size}`, 'accept-ranges': 'bytes'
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

const server = await startServer();
const port = server.address().port;
const chromium = await loadChromium();
const chrome = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const browser = await chromium.launch({ executablePath: chrome, headless: true, args: ['--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: 'domcontentloaded', timeout: 60000 });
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
await page.waitForTimeout(800);

const samples = [];
for (const wait of [0, 1500, 3000, 5000]) {
  if (wait) await page.waitForTimeout(wait - (samples.at(-1)?.wait || 0));
  const diag = await page.evaluate(async (w) => {
    const { map, refreshQhpkTiles } = await import('./js/mapEngine.js');
    if (w === 0) {
      map.setView([16.4505, 107.5955], 16, { animate: false });
      map.fire('moveend');
      refreshQhpkTiles();
    }
    const mod = await import('./js/qhpkTileLayer.js');
    const st = mod.qhpkTileStats();
    const live = mod.liveQhpkLayer(map);
    const paneN = map.getPane('qhpkTilePane') ? 1 : 0;
    let leafletN = 0;
    Object.values(map._layers || {}).forEach((ly) => {
      if (ly?.options?.pane === 'qhpkTilePane') leafletN += 1;
    });
    return {
      wait: w,
      ink: st.ink,
      painted: st.painted,
      schemesActive: st.schemesActive,
      hasLive: !!live,
      liveSchemes: live?.options?.schemes?.length || 0,
      liveTiles: live ? Object.keys(live._tiles || {}).length : 0,
      paneN,
      leafletN,
      fills: document.querySelectorAll('.qhpk-tile-fill').length,
      hatches: document.querySelectorAll('.qhpk-tile-hatch').length,
      level: document.body.dataset.level,
      zoom: map.getZoom()
    };
  }, wait);
  samples.push(diag);
  console.log(JSON.stringify(diag));
  if (diag.hasLive && diag.ink >= 4) break;
}

await browser.close();
server.close();
console.log(JSON.stringify({ ok: samples.some((s) => s.hasLive), samples }, null, 2));
