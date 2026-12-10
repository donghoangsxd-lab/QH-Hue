/**
 * Ảnh chứng minh Lớp nền MapLibre ↔ Leaflet (cùng fitBounds).
 * Lưu docs/screenshots/lop-nen-controls/
 *
 *   node scripts/shot-lop-nen-controls.mjs
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pub = path.join(root, 'public');
const outDir = path.join(root, 'docs/screenshots/lop-nen-controls');
fs.mkdirSync(outDir, { recursive: true });

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.pbf': 'application/x-protobuf',
  '.pmtiles': 'application/octet-stream',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2'
};

const SAMPLE_MAIN = {
  lines: [
    [[16.4637, 107.585], [16.47, 107.59], [16.475, 107.595]],
    [[16.45, 107.57], [16.455, 107.58], [16.46, 107.585]]
  ]
};

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1');
  if (url.pathname.startsWith('/api/')) {
    const action = url.searchParams.get('action') || '';
    res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    if (action === 'getMainRoads') {
      res.end(JSON.stringify(SAMPLE_MAIN));
      return;
    }
    res.end('{}');
    return;
  }
  if (url.pathname.startsWith('/gcs/')) {
    res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    res.end('{}');
    return;
  }
  let rel = decodeURIComponent(url.pathname);
  if (rel.endsWith('/')) rel += 'index.html';
  const file = path.normalize(path.join(pub, rel));
  if (!file.startsWith(pub) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    res.writeHead(404);
    res.end('nf');
    return;
  }
  const type = TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream';
  res.writeHead(200, { 'content-type': type });
  fs.createReadStream(file).pipe(res);
});

await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;

async function loadPw() {
  const { createRequire } = await import('node:module');
  const { pathToFileURL } = await import('node:url');
  const local = process.env.LOCALAPPDATA || '';
  const tries = [
    () => import('playwright-core'),
    () => import('playwright'),
    () => createRequire(path.join(root, 'package.json'))('playwright-core'),
    async () => {
      const cand = path.join(root, '../QH-Hue/.cache/playwright-core/node_modules/playwright-core/index.js');
      return import(pathToFileURL(cand).href);
    }
  ];
  for (const t of tries) {
    try { return await t(); } catch { /* */ }
  }
  throw new Error('playwright missing');
}

function findChrome() {
  const local = process.env.LOCALAPPDATA || '';
  for (const c of [
    process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
    path.join(local, 'ms-playwright', 'chromium-1169', 'chrome-win', 'chrome.exe'),
    path.join(local, 'ms-playwright', 'chromium-1148', 'chrome-win', 'chrome.exe'),
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'
  ].filter(Boolean)) {
    if (fs.existsSync(c)) return c;
  }
  return undefined;
}

const pw = await loadPw();
const browser = await pw.chromium.launch({
  headless: true,
  executablePath: findChrome(),
  args: ['--use-gl=angle', '--enable-webgl', '--ignore-gpu-blocklist', '--no-sandbox']
});

const BBOX = { w: 107.55, s: 16.44, e: 107.62, n: 16.49 }; // trung tâm Huế / Thuận Hóa
const PAD = 48;

async function prep(page) {
  await page.evaluate(() => {
    document.querySelectorAll('.ov-root, #overviewPanel, #whatsNewPanel, #maplibreProtoBar, .toast').forEach((el) => {
      el.hidden = true;
      el.style.display = 'none';
    });
    document.body.classList.remove('intro-open', 'overview-open');
    document.getElementById('introOverlay')?.remove();
    try { localStorage.setItem('qhhue_intro_off', '1'); } catch { /* */ }
    document.getElementById('btnDockBase')?.click();
    document.getElementById('rpDock')?.classList.remove('is-collapsed');
    const fold = document.getElementById('axisBaseFold');
    if (fold) fold.hidden = false;
  });
}

async function fitMl(page) {
  await page.evaluate(({ w, s, e, n, pad }) => {
    const map = window.__maplibreProto?.map;
    if (!map) return;
    map.fitBounds([[w, s], [e, n]], { padding: pad, duration: 0, essential: true });
  }, { ...BBOX, pad: PAD });
  await page.waitForTimeout(800);
  try {
    await page.waitForFunction(() => {
      const map = window.__maplibreProto?.map;
      return map && !map.isMoving?.() && map.areTilesLoaded?.() !== false;
    }, null, { timeout: 8000 });
  } catch { /* */ }
  await page.waitForTimeout(400);
}

async function fitLf(page) {
  await page.evaluate(async ({ w, s, e, n, pad }) => {
    const { map } = await import('./js/mapEngine.js');
    const Lref = window.L;
    if (!map || !Lref || typeof map.fitBounds !== 'function') {
      throw new Error('leaflet map missing fitBounds');
    }
    map.fitBounds(Lref.latLngBounds([s, w], [n, e]), {
      padding: [pad, pad],
      animate: false,
      maxZoom: 16
    });
    map.fire('moveend');
  }, { ...BBOX, pad: PAD });
  await page.waitForTimeout(1200);
}

async function shot(page, name) {
  const file = path.join(outDir, name);
  await page.locator('#map').screenshot({ path: file });
  return file;
}

async function cropCenter(page, name, size = 360) {
  const box = await page.locator('#map').boundingBox();
  if (!box) return null;
  const file = path.join(outDir, name);
  await page.screenshot({
    path: file,
    clip: {
      x: box.x + box.width / 2 - size / 2,
      y: box.y + box.height / 2 - size / 2,
      width: size,
      height: size
    }
  });
  return file;
}

async function setChk(page, id, on) {
  await page.evaluate(({ id: chk, on: want }) => {
    const el = document.getElementById(chk);
    if (!el) return;
    if (el.checked !== want) {
      el.checked = want;
      el.dispatchEvent(new Event('change', { bubbles: true }));
    }
  }, { id, on });
  await page.waitForTimeout(500);
}

async function runEngine(engine) {
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  await page.goto(`${base}/?engine=${engine}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  if (engine === 'maplibre') {
    await page.waitForFunction(() => window.__maplibreProto?.map && window.__maplibreAxes, null, { timeout: 120000 });
  } else {
    await page.waitForFunction(async () => {
      try {
        const { map } = await import('./js/mapEngine.js');
        return !!(map && document.querySelector('#map.leaflet-container'));
      } catch {
        return false;
      }
    }, null, { timeout: 120000 });
  }
  await page.waitForTimeout(1500);
  await prep(page);
  if (engine === 'maplibre') await fitMl(page);
  else await fitLf(page);

  const tag = engine === 'maplibre' ? 'ml' : 'lf';

  // Bound ON
  await setChk(page, 'chk_bound', true);
  if (engine === 'maplibre') {
    await page.evaluate(async () => { await window.__maplibreAxes?.applyBaseBoundVisibility?.(); });
    await page.waitForTimeout(600);
  }
  await shot(page, `${tag}-bound-on.png`);
  await cropCenter(page, `${tag}-bound-on-crop.png`);

  // Bound OFF
  await setChk(page, 'chk_bound', false);
  if (engine === 'maplibre') {
    await page.evaluate(async () => { await window.__maplibreAxes?.applyBaseBoundVisibility?.(); });
    await page.waitForTimeout(400);
  }
  await shot(page, `${tag}-bound-off.png`);
  await cropCenter(page, `${tag}-bound-off-crop.png`);

  // Names ON/OFF (bound on)
  await setChk(page, 'chk_bound', true);
  await page.evaluate(() => {
    document.body.classList.remove('ward-names-off');
    const b = document.getElementById('btnWardNames');
    if (b) { b.classList.add('active'); b.setAttribute('aria-pressed', 'true'); }
  });
  if (engine === 'maplibre') {
    await page.evaluate(async () => {
      await window.__maplibreAxes?.applyBaseBoundVisibility?.();
      window.__maplibreAxes?.syncWardLabelVisibility?.();
    });
  }
  await page.waitForTimeout(500);
  await shot(page, `${tag}-names-on.png`);
  await cropCenter(page, `${tag}-names-on-crop.png`);

  await page.evaluate(() => {
    document.getElementById('btnWardNames')?.click();
  });
  await page.waitForTimeout(400);
  await shot(page, `${tag}-names-off.png`);
  await cropCenter(page, `${tag}-names-off-crop.png`);

  // Roads
  if (engine === 'maplibre') {
    await page.evaluate(() => {
      window.__maplibreProto?.map?.easeTo?.({ center: [107.585, 16.4637], zoom: 12, duration: 0 });
    });
  } else {
    await page.evaluate(async () => {
      const { map } = await import('./js/mapEngine.js');
      map?.setView?.([16.4637, 107.585], 13, { animate: false });
    });
  }
  await page.waitForTimeout(400);
  await setChk(page, 'chk_roads', true);
  await page.waitForTimeout(1200);
  await shot(page, `${tag}-roads-on.png`);
  await cropCenter(page, `${tag}-roads-on-crop.png`);
  await setChk(page, 'chk_roads', false);
  await page.waitForTimeout(400);
  await shot(page, `${tag}-roads-off.png`);
  await cropCenter(page, `${tag}-roads-off-crop.png`);

  // Street basemap
  await page.evaluate(() => {
    const sel = document.getElementById('basemapSelect');
    if (!sel) return;
    sel.value = 'positron';
    sel.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await page.waitForTimeout(2000);
  if (engine === 'maplibre') await fitMl(page);
  else await fitLf(page);
  await shot(page, `${tag}-street.png`);
  await cropCenter(page, `${tag}-street-crop.png`);

  await page.evaluate(() => {
    const sel = document.getElementById('basemapSelect');
    if (!sel) return;
    sel.value = 'google';
    sel.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await page.waitForTimeout(1500);
  await shot(page, `${tag}-sat.png`);

  await page.close();
}

const only = (process.env.SHOT_ENGINE || '').toLowerCase();
if (only !== 'leaflet') await runEngine('maplibre');
if (only !== 'maplibre') await runEngine('leaflet');

await browser.close();
server.close();
console.log('shots written', outDir);
console.log(fs.readdirSync(outDir).join('\n'));
