// Đo double-paint khi pan QHPK khu trung tâm phía Nam.
// Đếm: createTile, fullRedraw, pmtiles Range, paintGen, schemeSig đổi.
// Chạy: node scripts/probe-qhpk-pan-double.mjs
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pub = path.join(root, 'public');
const SHOT_DIR = process.env.SHOT_DIR
  || (fs.existsSync('/opt/cursor/artifacts') ? '/opt/cursor/artifacts' : path.join(root, 'artifacts'));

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

function stubApi(res) {
  res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
  res.end('{}');
}

function startServer() {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/gcs/')) {
      stubApi(res);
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
  const candidates = process.platform === 'win32'
    ? [
      'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
      'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe'
    ]
    : ['/usr/bin/google-chrome-stable', '/usr/bin/google-chrome', '/usr/bin/chromium'];
  return candidates.find((p) => fs.existsSync(p)) || null;
}

async function openLevel(page) {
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
const base = `http://127.0.0.1:${port}/`;
const chrome = chromePath();
if (!chrome) {
  server.close();
  throw new Error('Không tìm thấy Chrome');
}
const chromium = await loadChromium();
fs.mkdirSync(SHOT_DIR, { recursive: true });

const browser = await chromium.launch({
  executablePath: chrome,
  headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage']
});
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });

let pmtilesReqs = 0;
let pmtilesBytes = 0;
page.on('response', async (res) => {
  try {
    if (!/\.pmtiles(\?|$)/i.test(res.url())) return;
    pmtilesReqs += 1;
    const len = Number(res.headers()['content-length'] || 0);
    if (len > 0) pmtilesBytes += len;
  } catch { /* bỏ */ }
});

try {
  await page.goto(base, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await openLevel(page);
  await page.waitForTimeout(800);

  // Khu trung tâm phía Nam (An Cựu / Vỹ Dạ / phía nam sông Hương).
  await page.evaluate(async () => {
    const { map } = await import('./js/mapEngine.js');
    window.__qhMap = map;
    map.setView([16.4505, 107.5955], 14, { animate: false });
    map.fire('moveend');
  });
  await page.waitForTimeout(2500);

  // Instrument createTile / redraw / scheduleSchemeRedraw / syncMap sig.
  await page.evaluate(async () => {
    const mod = await import('./js/qhpkTileLayer.js');
    window.__qhProbe = {
      createTile: 0,
      createByKey: Object.create(null),
      fullRedraw: 0,
      paintGenBump: 0,
      schemeSigChange: 0,
      refreshCalls: 0,
      moveend: 0,
      zoomend: 0
    };
    const m = window.__qhMap;
    let layer = null;
    if (m && m._layers) {
      Object.values(m._layers).forEach((ly) => {
        if (ly && ly.options && ly.options.pane === 'qhpkTilePane') layer = ly;
      });
    }
    if (!layer) throw new Error('no qhpk layer');
    window.__qhLayer = layer;
    const origCreate = layer.createTile.bind(layer);
    layer.createTile = function probedCreate(coords, done) {
      window.__qhProbe.createTile += 1;
      const key = `${coords.z}/${coords.x}/${coords.y}`;
      window.__qhProbe.createByKey[key] = (window.__qhProbe.createByKey[key] || 0) + 1;
      return origCreate(coords, done);
    };
    const origRedraw = layer.redraw.bind(layer);
    layer.redraw = function probedRedraw() {
      window.__qhProbe.fullRedraw += 1;
      return origRedraw();
    };
    // wrap refresh via map events
    m.on('moveend', () => { window.__qhProbe.moveend += 1; });
    m.on('zoomend', () => { window.__qhProbe.zoomend += 1; });
    const { refreshQhpkTiles } = await import('./js/mapEngine.js');
    const origRefresh = refreshQhpkTiles;
    // Không thay export; đếm qua event QHPK_TILE
    document.addEventListener('qh:qhpk-tiles', () => {
      window.__qhProbe.refreshCalls += 1;
    });
    window.__qhRefresh = origRefresh;
  });

  // Chờ settle sau load đầu (debounce 1.2s).
  await page.waitForTimeout(1500);

  const before = await page.evaluate(async () => {
    const st = (await import('./js/qhpkTileLayer.js')).qhpkTileStats();
    const ov = (await import('./js/qhpkTileLayer.js')).overlapPaintStats();
    const layer = window.__qhLayer;
    return {
      probe: { ...window.__qhProbe, createByKey: { ...window.__qhProbe.createByKey } },
      stats: st,
      overlap: ov,
      paintGen: layer._paintGen || 0,
      schemeSig: layer._schemeSig || '',
      schemeN: (layer.options.schemes || []).length,
      tileN: Object.keys(layer._tiles || {}).length
    };
  });

  // Reset counters for one pan.
  await page.evaluate(() => {
    window.__qhProbe.createTile = 0;
    window.__qhProbe.createByKey = Object.create(null);
    window.__qhProbe.fullRedraw = 0;
    window.__qhProbe.refreshCalls = 0;
    window.__qhProbe.moveend = 0;
    window.__qhProbe.zoomend = 0;
  });
  const reqs0 = pmtilesReqs;
  const bytes0 = pmtilesBytes;

  // Một lần pan ngang ~400px bản đồ.
  await page.evaluate(() => {
    const m = window.__qhMap;
    m.panBy([280, -40], { animate: false });
    m.fire('moveend');
  });

  // Chờ debounce scheduleSchemeRedraw 1.2s + vẽ.
  await page.waitForTimeout(2000);

  const after = await page.evaluate(async () => {
    const st = (await import('./js/qhpkTileLayer.js')).qhpkTileStats();
    const ov = (await import('./js/qhpkTileLayer.js')).overlapPaintStats();
    const layer = window.__qhLayer;
    const keys = window.__qhProbe.createByKey;
    const dupKeys = Object.entries(keys).filter(([, n]) => n > 1);
    const maxPerKey = Object.values(keys).reduce((a, b) => Math.max(a, b), 0);
    return {
      probe: {
        createTile: window.__qhProbe.createTile,
        fullRedraw: window.__qhProbe.fullRedraw,
        refreshCalls: window.__qhProbe.refreshCalls,
        moveend: window.__qhProbe.moveend,
        zoomend: window.__qhProbe.zoomend,
        uniqueKeys: Object.keys(keys).length,
        maxPerKey,
        dupKeyCount: dupKeys.length,
        dupKeys: dupKeys.slice(0, 12)
      },
      stats: st,
      overlap: ov,
      paintGen: layer._paintGen || 0,
      schemeSig: layer._schemeSig || '',
      schemeN: (layer.options.schemes || []).length,
      tileN: Object.keys(layer._tiles || {}).length,
      schemeSigChanged: (layer._schemeSig || '') !== (window.__qhBeforeSig || '')
    };
  });

  // Ghi sig trước pan (đã mất) — lấy từ before
  after.schemeSigChanged = before.schemeSig !== after.schemeSig;
  after.paintGenDelta = after.paintGen - before.paintGen;

  const shot = path.join(SHOT_DIR, 'probe-qhpk-pan-double.png');
  await page.screenshot({ path: shot, fullPage: false });

  const report = {
    ok: true,
    before: {
      schemeN: before.schemeN,
      tileN: before.tileN,
      paintGen: before.paintGen,
      fullRedrawsCum: before.overlap.fullRedraws
    },
    pan: after.probe,
    after: {
      schemeN: after.schemeN,
      tileN: after.tileN,
      paintGen: after.paintGen,
      paintGenDelta: after.paintGenDelta,
      schemeSigChanged: after.schemeSigChanged,
      fullRedrawsCum: after.overlap.fullRedraws,
      fullRedrawsDelta: after.overlap.fullRedraws - before.overlap.fullRedraws
    },
    pmtilesReqsDuringPan: pmtilesReqs - reqs0,
    pmtilesBytesDuringPan: pmtilesBytes - bytes0,
    doublePaintSuspect: after.probe.fullRedraw > 0 || after.probe.maxPerKey > 1 || after.paintGenDelta > 0,
    shot
  };
  console.log(JSON.stringify(report, null, 2));
} finally {
  await browser.close();
  server.close();
}
