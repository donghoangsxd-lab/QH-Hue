#!/usr/bin/env node
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const pub = path.join(root, 'public');
const OUT = path.join(root, 'docs/screenshots/maplibre-bridges');
const ART = path.join(root, 'artifacts/bridges');
fs.mkdirSync(OUT, { recursive: true });
fs.mkdirSync(ART, { recursive: true });

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.geojson': 'application/geo+json',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.pmtiles': 'application/octet-stream'
};

const VIEWS = [
  { name: 'truong-tien', lat: 16.469071, lng: 107.588875, z: 16 },
  { name: 'phu-xuan', lat: 16.465713, lng: 107.58524, z: 16 },
  { name: 'da-vien', lat: 16.458493, lng: 107.571969, z: 16 },
  { name: 'hue-center', lat: 16.4675, lng: 107.5905, z: 15 }
];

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
      res.writeHead(404);
      res.end('nf');
      return;
    }
    const type = TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream';
    const stat = fs.statSync(file);
    const range = req.headers.range;
    if (range && /\.pmtiles$/i.test(file)) {
      const m = /^bytes=(\d+)-(\d*)$/i.exec(range);
      if (m) {
        const start = Number(m[1]);
        const end = m[2] ? Number(m[2]) : Math.min(stat.size - 1, start + 65535);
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

const server = await startServer();
const base = `http://127.0.0.1:${server.address().port}`;
const { chromium } = await import('playwright-core');
const browser = await chromium.launch({
  executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  headless: true
});
const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });

page.on('console', (m) => {
  const t = m.text();
  if (/line-offset|bridges-side|bridgeLayer/i.test(t)) console.log('CON', t.slice(0, 220));
});

await page.goto(`${base}/?engine=maplibre&ll=16.469071,107.588875,16`, {
  waitUntil: 'domcontentloaded',
  timeout: 120000
});
await page.evaluate(() => {
  document.getElementById('overviewPanel')?.setAttribute('hidden', '');
  document.getElementById('introOverlay')?.remove();
  try { localStorage.setItem('qhhue_intro_off', '1'); } catch { /* */ }
});

for (let i = 0; i < 60; i += 1) {
  const ok = await page.evaluate(() => !!(window.__maplibreProto?.map && window.__maplibreBridges));
  if (ok) break;
  await page.waitForTimeout(500);
}
await page.waitForTimeout(2500);

await page.evaluate(async () => {
  const m = window.__maplibreProto.map;
  const b = window.__maplibreBridges;
  if (b.ready) await b.ready;
  b.setVisible(true);
});

const results = [];
for (const view of VIEWS) {
  const diag = await page.evaluate(async (v) => {
    const m = window.__maplibreProto.map;
    window.__maplibreBridges.setVisible(true);
    m.jumpTo({ center: [v.lng, v.lat], zoom: v.z });
    await new Promise((r) => setTimeout(r, 1600));
    const layers = ['bridges-side-left', 'bridges-side-right', 'bridges-flare-line'];
    let q = 0;
    try { q = m.queryRenderedFeatures({ layers }).length; } catch (e) { q = -1; }
    return { z: m.getZoom(), q, vis: layers.map((id) => m.getLayoutProperty(id, 'visibility')) };
  }, view);
  const file = `${view.name}-maplibre.png`;
  await page.screenshot({ path: path.join(OUT, file) });
  await page.screenshot({ path: path.join(ART, file) });
  results.push({ view: view.name, ...diag, file });
}

console.log(JSON.stringify(results, null, 2));
await browser.close();
server.close();
