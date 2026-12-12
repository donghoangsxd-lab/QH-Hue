#!/usr/bin/env node
/**
 * Cold-open MapLibre: droplist phải là QHC 1/25.000 tại t=0.5s, 3s, 10s.
 * Deep link ?lv=qhpk giữ QHPK sau 15s.
 * SHOT_BASE=http://127.0.0.1:8787 node scripts/shot-boot-qhc25.mjs
 * (Không set SHOT_BASE → HTTP tĩnh local + proxy /gcs/maplibre như test-engine-flag.)
 */
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright-core');

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.resolve(root, 'docs/screenshots/boot-qhc25');
const GCS_UPSTREAM = 'https://qh-hue.donghoangsxd.workers.dev';

function mime(p) {
  if (p.endsWith('.html')) return 'text/html; charset=utf-8';
  if (p.endsWith('.js')) return 'text/javascript; charset=utf-8';
  if (p.endsWith('.css')) return 'text/css; charset=utf-8';
  if (p.endsWith('.json')) return 'application/json';
  if (p.endsWith('.svg')) return 'image/svg+xml';
  if (p.endsWith('.png')) return 'image/png';
  if (p.endsWith('.woff2')) return 'font/woff2';
  if (p.endsWith('.pmtiles')) return 'application/vnd.pmtiles';
  return 'application/octet-stream';
}

async function startStaticServer() {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url || '/', 'http://127.0.0.1');
    if (url.pathname === '/api' || url.pathname.startsWith('/api/')) {
      res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
      res.end('{"ok":true,"stub":true}');
      return;
    }
    if (url.pathname.startsWith('/gcs/maplibre/')) {
      const upstream = `${GCS_UPSTREAM}${url.pathname}${url.search}`;
      const headers = {};
      if (req.headers.range) headers.range = req.headers.range;
      fetch(upstream, { headers })
        .then(async (r) => {
          const buf = Buffer.from(await r.arrayBuffer());
          const out = { 'content-type': r.headers.get('content-type') || 'application/octet-stream' };
          const cr = r.headers.get('content-range');
          if (cr) out['content-range'] = cr;
          const cl = r.headers.get('content-length');
          if (cl) out['content-length'] = cl;
          if (r.headers.get('accept-ranges')) out['accept-ranges'] = r.headers.get('accept-ranges');
          res.writeHead(r.status, out);
          res.end(buf);
        })
        .catch(() => {
          res.writeHead(502);
          res.end('gcs proxy fail');
        });
      return;
    }
    let rel = url.pathname === '/' ? 'public/index.html' : path.join('public', url.pathname.replace(/^\//, ''));
    rel = path.normalize(rel).replace(/^(\.\.[/\\])+/, '');
    const file = path.join(root, rel);
    if (!file.startsWith(root)) {
      res.writeHead(403);
      res.end();
      return;
    }
    fs.readFile(file, (err, buf) => {
      if (err) {
        res.writeHead(404);
        res.end();
        return;
      }
      res.writeHead(200, { 'content-type': mime(file) });
      res.end(buf);
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return { server, base: `http://127.0.0.1:${server.address().port}` };
}

let localServer = null;
let BASE = process.env.SHOT_BASE;
if (!BASE) {
  localServer = await startStaticServer();
  BASE = localServer.base;
}
BASE = BASE.replace(/\/$/, '');
const CHROME = process.env.CHROME_PATH
  || path.join(process.env.LOCALAPPDATA || '', 'ms-playwright/chromium-1255/chrome-win64/chrome.exe');

fs.mkdirSync(OUT, { recursive: true });

async function closeIntro(page) {
  await page.evaluate(() => {
    try { localStorage.setItem('qhhue_intro_off', '1'); } catch { /* */ }
    document.getElementById('overviewPanel')?.setAttribute('hidden', '');
    document.getElementById('introOverlay')?.remove();
    document.body.classList.remove('intro-open', 'overview-open');
  }).catch(() => {});
}

async function openPanel(page) {
  await page.evaluate(() => {
    document.body.classList.remove('right-collapsed');
    const panel = document.getElementById('layerPanel') || document.getElementById('leftPanel');
    if (panel) {
      panel.hidden = false;
      panel.classList.remove('is-collapsed', 'collapsed');
    }
    const sel = document.getElementById('qhLevelSelect');
    if (sel) sel.hidden = false;
  }).catch(() => {});
}

async function readState(page) {
  return page.evaluate(async () => {
    let lvl = null;
    try { lvl = (await import('/js/mapLevel.js')).getLevel(); } catch { /* */ }
    const qhpkVis = (() => {
      try {
        const map = window.__maplibreProto?.map;
        if (!map) return null;
        const layer = map.getLayer('plan-qhpk_2000-solid') || map.getLayer('plan-qhpk_2000-white');
        if (!layer) return 'no-layer';
        return map.getLayoutProperty(layer.id, 'visibility') || 'visible';
      } catch { return 'err'; }
    })();
    return {
      sel: document.getElementById('qhLevelSelect')?.value || null,
      lvl,
      body: document.body?.dataset?.level || null,
      engine: window.__QH_ENGINE__ || window.__qhMapEngine || null,
      qhpkLayerVis: qhpkVis,
      bootSync: window.__maplibreAxes?.bootSyncPending
    };
  });
}

async function shotLevel(page, name) {
  const p = path.join(OUT, name);
  await page.locator('#qhLevelSelect').screenshot({ path: p }).catch(async () => {
    await page.screenshot({ path: p, clip: { x: 0, y: 0, width: 420, height: 200 } });
  });
  return p;
}

async function runCase(browser, { id, url, expect, delays }) {
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  const samples = [];
  console.log('goto', id, url);
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await closeIntro(page);
  await page.waitForSelector('#qhLevelSelect', { timeout: 90000 });
  await openPanel(page);

  const t0 = Date.now();
  for (const waitMs of delays) {
    const elapsed = Date.now() - t0;
    if (waitMs > elapsed) await page.waitForTimeout(waitMs - elapsed);
    await openPanel(page);
    const state = await readState(page);
    const tag = `${id}-t${waitMs / 1000}s`;
    const shot = await shotLevel(page, `${tag}.png`);
    const ok = state.lvl === expect && state.sel === expect;
    samples.push({ waitMs, state, ok, shot });
    console.log(tag, ok ? 'OK' : 'FAIL', state);
  }

  await page.close();
  return { id, expect, samples };
}

const browser = await chromium.launch({
  headless: true,
  executablePath: CHROME,
  args: ['--no-sandbox', '--disable-dev-shm-usage']
});

const report = [];
report.push(await runCase(browser, {
  id: 'fresh',
  url: `${BASE}/`,
  expect: 'qhc25',
  delays: [500, 3000, 10000]
}));
report.push(await runCase(browser, {
  id: 'deeplink-qhpk',
  url: `${BASE}/?lv=qhpk&ly=bd,pk`,
  expect: 'qhpk',
  delays: [500, 3000, 15000]
}));

await browser.close();
localServer?.server?.close();

fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify({ base: BASE, report }, null, 2));
const failed = report.flatMap((r) => r.samples.filter((s) => !s.ok));
if (failed.length) {
  console.error('failed', failed.length);
  process.exit(1);
}
console.log('shot-boot-qhc25 ok', OUT);