#!/usr/bin/env node
/**
 * MapLibre cold-open: khung toàn thành phố ngay từ sample camera đầu (không PROTO z14 rồi fit muộn).
 * Ghi zoom/center mỗi 250 ms trong 40 s; chụp ảnh t=2s và t=30s.
 * SHOT_BASE=http://127.0.0.1:8787 node scripts/test-boot-city-frame.mjs
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright-core');

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.resolve(root, 'docs/screenshots/boot-city-frame');
const GCS_UPSTREAM = 'https://qh-hue.donghoangsxd.workers.dev';

const mime = (p) => {
  if (p.endsWith('.html')) return 'text/html; charset=utf-8';
  if (p.endsWith('.js')) return 'text/javascript; charset=utf-8';
  if (p.endsWith('.css')) return 'text/css; charset=utf-8';
  if (p.endsWith('.json')) return 'application/json';
  if (p.endsWith('.png')) return 'image/png';
  return 'application/octet-stream';
};

function startStaticServer() {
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
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve({ server, base: `http://127.0.0.1:${server.address().port}` }));
  });
}

const externalBase = process.env.SHOT_BASE;
let BASE;
let ownServer;
if (externalBase) {
  BASE = externalBase.replace(/\/$/, '');
} else {
  ({ server: ownServer, base: BASE } = await startStaticServer());
}
const CHROME = process.env.CHROME_PATH
  || path.join(process.env.LOCALAPPDATA || '', 'ms-playwright/chromium-1255/chrome-win64/chrome.exe');

const bootSrc = fs.readFileSync(path.join(root, 'public/js/maplibre/boot.js'), 'utf8');
assert.match(bootSrc, /fitBootCityFrame|cityFramePaddingForMap/, 'boot.js phải fit khung thành phố sớm');
assert.match(bootSrc, /hasSharedCamera/, 'boot.js tôn trọng ?ll=');
const axesSrc = fs.readFileSync(path.join(root, 'public/js/maplibre/axesUi.js'), 'utf8');
assert.match(axesSrc, /cityFrameAtBoot/, 'axesUi không fit lại sau boot city frame');

fs.mkdirSync(OUT, { recursive: true });

const SAMPLE_MS = 250;
const TOTAL_MS = 40000;
const VIEWPORT = { width: 1366, height: 768 };

async function sampleCamera(page, label, url, { expectLl, expectCityZoom } = {}) {
  await page.addInitScript(() => {
    try {
      localStorage.setItem('qhhue_intro_off', '1');
      localStorage.removeItem('qhhue_map_engine');
    } catch { /* */ }
  });
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 120000 });

  await page.waitForFunction(
    () => window.__maplibreProto?.map?.getCenter && document.documentElement.dataset.engine === 'maplibre',
    null,
    { timeout: 120000 }
  );

  const timeline = [];
  const t0 = Date.now();
  while (Date.now() - t0 < TOTAL_MS) {
    const row = await page.evaluate(() => {
      const map = window.__maplibreProto?.map;
      if (!map?.getCenter) return null;
      const c = map.getCenter();
      return { lat: c.lat, lng: c.lng, zoom: map.getZoom() };
    });
    timeline.push({ t: Date.now() - t0, ...(row || { lat: null, lng: null, zoom: null }) });
    await page.waitForTimeout(SAMPLE_MS);
  }

  const withCam = timeline.filter((r) => r.zoom != null);
  assert.ok(withCam.length > 0, `${label}: phải có ít nhất một sample camera`);
  const first = withCam[0];
  assert.ok(first.t <= 15000, `${label}: camera đầu phải xuất hiện trong 15s boot (t=${first.t}ms)`);

  if (expectCityZoom) {
    assert.ok(first.zoom >= 8.2 && first.zoom <= 9.6, `${label}: zoom đầu ~8.9 (got ${first.zoom})`);
  }

  if (expectLl) {
    const { lat, lng, z } = expectLl;
    assert.ok(Math.abs(first.lat - lat) < 0.02, `${label}: lat khớp ?ll=`);
    assert.ok(Math.abs(first.lng - lng) < 0.02, `${label}: lng khớp ?ll=`);
    assert.ok(Math.abs(first.zoom - z) < 0.25, `${label}: zoom khớp ?ll=`);
  }

  const eps = expectLl ? 0.03 : 0.015;
  const zEps = expectLl ? 0.2 : 0.08;
  for (let i = 1; i < withCam.length; i++) {
    const p = withCam[i];
    assert.ok(Math.abs(p.lat - first.lat) < eps, `${label}: lat đổi t=${p.t}ms`);
    assert.ok(Math.abs(p.lng - first.lng) < eps, `${label}: lng đổi t=${p.t}ms`);
    assert.ok(Math.abs(p.zoom - first.zoom) < zEps, `${label}: zoom đổi t=${p.t}ms z=${p.zoom}`);
  }

  await page.waitForTimeout(Math.max(0, 2000 - (Date.now() - t0)));
  await page.screenshot({ path: path.join(OUT, `${label}-t2s.png`), fullPage: false });
  await page.waitForTimeout(28000);
  await page.screenshot({ path: path.join(OUT, `${label}-t30s.png`), fullPage: false });

  const logPath = path.join(OUT, `${label}-camera.json`);
  fs.writeFileSync(logPath, JSON.stringify({ url, viewport: VIEWPORT, timeline }, null, 2));

  return { first, n: timeline.length, logPath };
}

const browser = await chromium.launch({
  headless: true,
  executablePath: fs.existsSync(CHROME) ? CHROME : undefined,
  args: ['--no-sandbox', '--disable-dev-shm-usage']
});

const report = {};

try {
  {
    const page = await browser.newPage({ viewport: VIEWPORT });
    report.default = await sampleCamera(page, 'default-maplibre', `${BASE}/?engine=maplibre`, {
      expectCityZoom: true
    });
    await page.close();
  }
  {
    const page = await browser.newPage({ viewport: VIEWPORT });
    const lat = 16.35;
    const lng = 107.9;
    const z = 12;
    report.ll = await sampleCamera(
      page,
      'shared-ll',
      `${BASE}/?engine=maplibre&ll=${lat},${lng},${z}`,
      { expectLl: { lat, lng, z } }
    );
    await page.close();
  }
  {
    const page = await browser.newPage({ viewport: VIEWPORT });
    report.lvPk = await sampleCamera(page, 'lv-pk', `${BASE}/?engine=maplibre&lv=pk`, {
      expectCityZoom: true
    });
    await page.close();
  }
} finally {
  await browser.close();
  ownServer?.close?.();
}

fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify(report, null, 2));
console.log('test-boot-city-frame: ok', OUT);