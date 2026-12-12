/**
 * Thửa địa chính MapLibre: viền đen + chọn vàng — Phường Thuận Hóa ~z17.
 * Dữ liệu PMTiles GCS thật, không stub lớp.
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

const VIEW = { lng: 107.58185, lat: 16.46125, zoomMl: 16.15 };
const VIEWPORT = { width: 1400, height: 900 };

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
  const tries = [
    () => import('playwright-core'),
    () => import('playwright'),
    () => createRequire(path.join(root, 'package.json'))('playwright-core'),
    () => createRequire(path.join(root, '../../QH-Hue/package.json'))('playwright-core')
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
  const url = `${base}/index.html?engine=maplibre`;
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await dismissChrome(page);
  await page.waitForFunction(() => {
    const map = window.__maplibreProto?.map || window.__maplibreContext?.map;
    return map?.loaded?.();
  }, { timeout: 120000 }).catch(() => null);
  await page.evaluate(async () => {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    document.querySelector('#layerMagTrack [data-mag-go="quyhoach"]')?.click?.()
      || document.querySelector('#layerMagMenu [data-mag-go="quyhoach"]')?.click?.();
    await sleep(400);
    document.getElementById('btnDockBase')?.click();
    document.getElementById('rpDock')?.classList.remove('is-collapsed');
    const fold = document.getElementById('axisBaseFold');
    if (fold) fold.hidden = false;
    try {
      const lvl = document.getElementById('qhLevelSelect');
      if (lvl) { lvl.value = 'qhc_10000'; lvl.dispatchEvent(new Event('change', { bubbles: true })); }
      window.__maplibreAxes?.syncAxisLayers?.('quyhoach');
      window.__maplibreProto?.paintInfo?.setPlanVisible?.('qhc_10000', true);
    } catch { /* */ }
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

async function pickLongParcel(page) {
  return page.evaluate(() => {
    const map = window.__maplibreProto?.map || window.__maplibreContext?.map;
    if (!map) return null;
    let feats = [];
    try { feats = map.queryRenderedFeatures({ layers: ['base-cadastre-fill'] }) || []; } catch { return null; }
    const byKey = new Map();
    for (const f of feats) {
      const p = f.properties || {};
      const key = `${p.m}|${p.t}|${p.s}`;
      if (!byKey.has(key)) byKey.set(key, []);
      byKey.get(key).push(f);
    }
    let best = null;
    let bestN = 0;
    for (const [key, list] of byKey) {
      if (list.length > bestN) { bestN = list.length; best = { key, list }; }
    }
    if (!best || bestN < 2) {
      const f = feats[Math.floor(feats.length / 2)];
      if (!f) return null;
      const c = f.geometry?.type === 'Polygon'
        ? f.geometry.coordinates?.[0]?.[0]
        : f.geometry?.coordinates?.[0]?.[0]?.[0];
      return c ? { lng: c[0], lat: c[1], pieces: 1 } : null;
    }
    const f0 = best.list[0];
    const c = f0.geometry?.type === 'Polygon'
      ? f0.geometry.coordinates?.[0]?.[0]
      : f0.geometry?.coordinates?.[0]?.[0]?.[0];
    const props = f0.properties || {};
    return c ? { lng: c[0], lat: c[1], pieces: bestN, props } : null;
  });
}

async function selectParcel(page, target) {
  if (!target) return { err: 'no-target' };
  const pick = await page.evaluate(async ({ lng, lat, props }) => {
    try {
      const map = window.__maplibreProto?.map || window.__maplibreContext?.map;
      if (!map) return { err: 'no-map' };
      const pt = map.project([lng, lat]);
      let feats = [];
      try { feats = map.queryRenderedFeatures(pt, { layers: ['base-cadastre-fill'] }) || []; } catch { /* */ }
      const p = feats[0]?.properties || props || {};
      const mod = await import('/js/maplibre/lots/parcel.js?v=20261213l');
      mod.selectParcelGl(map, p, { lng, lat });
      return { ok: true };
    } catch (e) {
      return { err: String(e && e.message || e) };
    }
  }, target);
  await page.waitForTimeout(5000);
  const state = await page.evaluate(() => {
    const map = window.__maplibreProto?.map || window.__maplibreContext?.map;
    const src = map?.getSource('cadastre-parcel-sel');
    const data = src?._data || src?.serialize?.()?.data;
    const n = data?.features?.length ?? 0;
    return {
      panelOpen: !!document.getElementById('maplibreParcelPanel')?.classList.contains('is-open'),
      selFeats: n,
      stroke: map?.getPaintProperty('base-cadastre-outline', 'line-color')
    };
  });
  return { ...pick, ...state };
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
try {
  await prepMap(pageAfter);
  await shot(pageAfter, '02-after-black-outline-z17.png');
  report.shots.push('02-after-black-outline-z17.png');
  const target = await pickLongParcel(pageAfter);
  report.pick = target;
  report.select = await selectParcel(pageAfter, target);
  await shot(pageAfter, '03-after-yellow-select-longparcel-z17.png');
  report.shots.push('03-after-yellow-select-longparcel-z17.png');
} finally {
  await pageAfter.close();
}

await context.close();
await browser.close();
server.close();
fs.writeFileSync(path.join(outDir, 'shot-report.json'), JSON.stringify(report, null, 2));
console.log('shots', outDir, report.shots);