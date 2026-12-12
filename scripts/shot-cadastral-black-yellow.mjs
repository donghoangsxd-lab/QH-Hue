/**
 * Thửa địa chính MapLibre: viền đen + chọn vàng — Phường Thuận Hóa z17.
 * PMTiles GCS thật; chọn thửa bằng chuột phải (contextmenu), không gọi API nội bộ.
 *
 *   node scripts/shot-cadastral-black-yellow.mjs
 */
import http from 'node:http';
import https from 'node:https';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pub = path.join(root, 'public');
const outDir = path.join(root, 'docs/screenshots/cadastral-black-yellow');
fs.mkdirSync(outDir, { recursive: true });

const CAD_FILES = [
  'public/js/maplibre/cadastreGl.js',
  'public/js/maplibre/lots/parcel.js',
  'public/js/cadastreLayer.js'
];

const GCS_PM = 'https://storage.googleapis.com/hue-infra-data-us/cadastre/thuadat-2016.pmtiles';
const GCS_BUCKET = 'https://storage.googleapis.com/hue-infra-data-us/';
const PROD_API = 'https://qh-hue.donghoangsxd.workers.dev/api/gee';

/** MapLibre zoom 17 (~ Leaflet 18 cho cùng khung thửa). */
const VIEW = { lng: 107.58185, lat: 16.46125, zoomMl: 17 };
const VIEWPORT = { width: 1400, height: 900 };
const CROP = 380;

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.png': 'image/png',
  '.pmtiles': 'application/octet-stream'
};

function proxyHttps(targetUrl, req, res) {
  const headers = { 'user-agent': 'qh-hue-shot-cadastral/1' };
  if (req.headers.range) headers.Range = req.headers.range;
  https.get(targetUrl, { headers, timeout: 25000 }, (up) => {
    const out = {
      'access-control-allow-origin': '*',
      'access-control-expose-headers': 'Content-Length, Content-Range, Accept-Ranges, Content-Type, ETag',
      'cache-control': up.headers['cache-control'] || 'public, max-age=300'
    };
    for (const k of ['content-type', 'accept-ranges', 'content-range', 'content-length', 'etag']) {
      if (up.headers[k]) out[k] = up.headers[k];
    }
    res.writeHead(up.statusCode || 200, out);
    up.pipe(res);
  }).on('error', (err) => {
    if (!res.headersSent) res.writeHead(502, { 'content-type': 'text/plain' });
    res.end(String(err.message));
  });
}

let port = 0;
const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1');
  if (url.pathname === '/proxy/cadastre.pmtiles') {
    proxyHttps(GCS_PM, req, res);
    return;
  }
  if (url.pathname.startsWith('/gcs/')) {
    proxyHttps(GCS_BUCKET + decodeURIComponent(url.pathname.slice('/gcs/'.length)), req, res);
    return;
  }
  if (url.pathname.startsWith('/api/')) {
    const action = url.searchParams.get('action') || '';
    if (action === 'getCadastreInfo') {
      res.writeHead(200, { 'content-type': 'application/json', 'access-control-allow-origin': '*' });
      res.end(JSON.stringify({
        pmtiles: `http://127.0.0.1:${port}/proxy/cadastre.pmtiles`,
        year: 2016
      }));
      return;
    }
    if (action === 'getSatMeta' || action === 'getPopRasterTile') {
      https.get(`${PROD_API}?${url.searchParams}`, { timeout: 25000 }, (up) => {
        let body = '';
        up.setEncoding('utf8');
        up.on('data', (c) => { body += c; });
        up.on('end', () => {
          try {
            const j = JSON.parse(body);
            if (typeof j.urlFormat === 'string' && j.urlFormat.startsWith(GCS_BUCKET)) {
              j.urlFormat = `/gcs/${j.urlFormat.slice(GCS_BUCKET.length)}`;
            }
            res.writeHead(200, { 'content-type': 'application/json', 'access-control-allow-origin': '*' });
            res.end(JSON.stringify(j));
          } catch {
            res.writeHead(up.statusCode || 502);
            res.end(body || '{}');
          }
        });
      }).on('error', () => {
        res.writeHead(502);
        res.end('{}');
      });
      return;
    }
    if (/^(getSatTile|getDemTile)$/.test(action)) {
      proxyHttps(`${PROD_API}?${url.searchParams}`, req, res);
      return;
    }
    res.writeHead(200, { 'content-type': 'application/json' });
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
  res.writeHead(200, { 'content-type': TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
});

await new Promise((r) => server.listen(0, '127.0.0.1', r));
port = server.address().port;
const base = `http://127.0.0.1:${port}`;

async function loadPw() {
  const { createRequire } = await import('node:module');
  for (const t of [
    () => import('playwright-core'),
    () => createRequire(path.join(root, 'package.json'))('playwright-core')
  ]) {
    try { return await t(); } catch { /* */ }
  }
  throw new Error('playwright missing');
}

function findChrome() {
  const local = process.env.LOCALAPPDATA || '';
  for (const c of [
    process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
    path.join(local, 'ms-playwright', 'chromium-1169', 'chrome-win', 'chrome.exe'),
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
  ].filter(Boolean)) {
    if (fs.existsSync(c)) return c;
  }
  return undefined;
}

function fileFromGit(ref, file) {
  return execFileSync('git', ['show', `${ref}:${file}`], { cwd: root, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 });
}

async function withCadRef(ref, fn) {
  const saved = new Map();
  for (const rel of CAD_FILES) {
    const abs = path.join(root, rel);
    saved.set(rel, fs.readFileSync(abs, 'utf8'));
    fs.writeFileSync(abs, fileFromGit(ref, rel), 'utf8');
  }
  try {
    await fn();
  } finally {
    for (const [rel, text] of saved) {
      fs.writeFileSync(path.join(root, rel), text, 'utf8');
    }
  }
}

function mapHandle() {
  return 'window.__maplibreProto?.map || window.__maplibreContext?.map';
}

async function dismissChrome(page) {
  await page.evaluate(() => {
    try {
      localStorage.setItem('qhhue_intro_off', '1');
      localStorage.setItem('qh_whats_new_seen', '1');
    } catch { /* */ }
    for (const sel of ['#introOverlay', '#helpOverlay', '.ov-root', '#whatsNewPanel']) {
      document.querySelectorAll(sel).forEach((el) => { el.hidden = true; el.style.display = 'none'; });
    }
  });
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
}

async function prepMap(page) {
  await page.goto(`${base}/index.html?engine=maplibre&v=20261213l`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await dismissChrome(page);
  await page.waitForFunction(() => {
    const map = window.__maplibreProto?.map || window.__maplibreContext?.map;
    return map?.loaded?.();
  }, { timeout: 120000 }).catch(() => null);

  await page.evaluate(async () => {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const { ensureQuyHoachPane } = await import('/js/mapEngine.js?v=20261213l');
    ensureQuyHoachPane();
    await sleep(400);
    document.getElementById('btnDockBase')?.click();
    document.getElementById('rpDock')?.classList.remove('is-collapsed');
    const fold = document.getElementById('axisBaseFold');
    if (fold) fold.hidden = false;
    const lvl = document.getElementById('qhLevelSelect');
    if (lvl) {
      lvl.value = 'qhc_10000';
      lvl.dispatchEvent(new Event('change', { bubbles: true }));
    }
    try {
      window.__maplibreAxes?.syncAxisLayers?.('quyhoach');
      window.__maplibreProto?.paintInfo?.setPlanVisible?.('qhc_10000', true);
    } catch { /* */ }
    document.body.classList.remove('right-collapsed');
  });

  await page.waitForTimeout(800);
  await setChk(page, 'chk_cadastre', true);
  await page.evaluate(({ lng, lat, zoomMl }) => {
    const map = window.__maplibreProto?.map || window.__maplibreContext?.map;
    if (!map) return;
    map.jumpTo({ center: [lng, lat], zoom: zoomMl, bearing: 0, pitch: 0 });
  }, VIEW);

  await page.waitForFunction(() => {
    const map = window.__maplibreProto?.map || window.__maplibreContext?.map;
    return map?.getLayer?.('base-cadastre-fill')
      && map.getLayoutProperty('base-cadastre-fill', 'visibility') === 'visible';
  }, { timeout: 90000 }).catch(() => null);

  await page.waitForTimeout(14000);
}

async function shot(page, name) {
  await page.screenshot({ path: path.join(outDir, name), fullPage: false });
}

/** Thửa dài (≥2 mảnh tile) gần tâm #map — vùng không bị panel trái che. */
async function pickLongParcelCenter(page) {
  return page.evaluate(() => {
    const map = window.__maplibreProto?.map || window.__maplibreContext?.map;
    if (!map) return null;
  const canvas = map.getCanvas();
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    let all = [];
    try { all = map.queryRenderedFeatures({ layers: ['base-cadastre-fill'] }) || []; } catch { return null; }
    const byKey = new Map();
    for (const f of all) {
      const p = f.properties || {};
      const key = `${p.m}|${p.t}|${p.s}`;
      if (!byKey.has(key)) byKey.set(key, []);
      byKey.get(key).push(f);
    }
    const cx = w * 0.58;
    const cy = h * 0.48;
    let best = null;
    let bestScore = -1;
    for (const [key, list] of byKey) {
      if (list.length < 2) continue;
      const f0 = list[0];
      const ring = f0.geometry?.type === 'Polygon'
        ? f0.geometry.coordinates?.[0]
        : f0.geometry?.coordinates?.[0]?.[0];
      if (!ring?.length) continue;
      let sx = 0; let sy = 0;
      const n = Math.min(ring.length, 24);
      for (let i = 0; i < n; i++) {
        const pt = map.project([ring[i][0], ring[i][1]]);
        sx += pt.x;
        sy += pt.y;
      }
      const mx = sx / n;
      const my = sy / n;
      const dist = Math.hypot(mx - cx, my - cy);
      const score = list.length * 400 - dist;
      if (score > bestScore) {
        bestScore = score;
        best = { key, list, mx, my, props: f0.properties || {} };
      }
    }
    if (!best) return null;
    return {
      pixel: { x: best.mx, y: best.my },
      pieces: best.list.length,
      props: best.props,
      lng: undefined,
      lat: undefined
    };
  });
}

async function readSelectState(page) {
  return page.evaluate(() => {
    const map = window.__maplibreProto?.map || window.__maplibreContext?.map;
    let selFeats = 0;
    try {
      selFeats = (map?.queryRenderedFeatures({ layers: ['cadastre-parcel-sel-line', 'cadastre-parcel-sel-fill'] }) || []).length;
    } catch { /* */ }
    const title = document.querySelector('#maplibreParcelPanel .parcel-title')?.textContent?.trim() || '';
    return {
      zoom: map?.getZoom?.(),
      panelOpen: !!title,
      slotText: title.slice(0, 120),
      selFeats,
      stroke: map?.getPaintProperty('base-cadastre-outline', 'line-color'),
      selLine: map?.getPaintProperty('cadastre-parcel-sel-line', 'line-color')
    };
  });
}

async function rightClickParcel(page, pixel) {
  await page.evaluate(async () => {
    const { ensureQuyHoachPane } = await import('/js/mapEngine.js?v=20261213l');
    ensureQuyHoachPane();
  });
  await page.waitForTimeout(400);
  const canvas = page.locator('#map canvas.maplibregl-canvas').first();
  await canvas.waitFor({ state: 'visible', timeout: 30000 });
  await canvas.click({
    position: { x: pixel.x, y: pixel.y },
    button: 'right',
    timeout: 15000
  });
  await page.waitForFunction(() => {
    const slot = document.getElementById('planInfoSlot');
    return slot && !slot.hidden && (slot.innerText || '').includes('Thửa đất địa chính');
  }, { timeout: 18000 }).catch(() => null);
  await page.waitForTimeout(1200);
}

async function shotCrop(page, pixel, name) {
  const mapBox = await page.locator('#map').boundingBox();
  if (!mapBox) return;
  const x = Math.max(0, Math.round(mapBox.x + pixel.x - CROP / 2));
  const y = Math.max(0, Math.round(mapBox.y + pixel.y - CROP / 2));
  await page.screenshot({
    path: path.join(outDir, name),
    clip: { x, y, width: CROP, height: CROP }
  });
}

const pw = await loadPw();
const browser = await pw.chromium.launch({
  headless: true,
  executablePath: findChrome(),
  args: ['--use-gl=angle', '--enable-webgl', '--ignore-gpu-blocklist', '--no-sandbox']
});
const context = await browser.newContext({ serviceWorkers: 'block' });

const report = { view: VIEW, shots: [] };

if (!process.env.SKIP_BEFORE) {
  await withCadRef('origin/main', async () => {
    const pageBefore = await context.newPage({ viewport: VIEWPORT });
    try {
      await prepMap(pageBefore);
      await shot(pageBefore, '01-before-origin-main-z17.png');
      report.shots.push('01-before-origin-main-z17.png');
    } finally {
      await pageBefore.close();
    }
  });
}

const pageAfter = await context.newPage({ viewport: VIEWPORT });
let pick = null;
try {
  await prepMap(pageAfter);
  await shot(pageAfter, '02-after-black-outline-z17.png');
  report.shots.push('02-after-black-outline-z17.png');

  pick = await pickLongParcelCenter(pageAfter);
  report.pick = pick;
  if (pick?.pixel) {
    await rightClickParcel(pageAfter, pick.pixel);
  }

  await shot(pageAfter, '03-after-yellow-select-longparcel-z17.png');
  report.shots.push('03-after-yellow-select-longparcel-z17.png');
  report.select = await readSelectState(pageAfter);

  if (pick?.pixel && (report.select?.selFeats > 0 || report.select?.panelOpen)) {
    await shotCrop(pageAfter, pick.pixel, '04-crop-yellow-longparcel-z17.png');
    report.shots.push('04-crop-yellow-longparcel-z17.png');
  }
} finally {
  await pageAfter.close();
}

await context.close();
await browser.close();
server.close();

fs.writeFileSync(path.join(outDir, 'shot-report.json'), JSON.stringify(report, null, 2));
console.log('shots', outDir, report.shots);
console.log('selFeats', report.select?.selFeats, 'panelOpen', report.select?.panelOpen);