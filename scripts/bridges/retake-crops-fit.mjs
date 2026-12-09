#!/usr/bin/env node
/** Chup crop fitBounds tung cau — du hai dau; an panel. */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PNG } from 'pngjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const pub = path.join(root, 'public');
const OUT = path.join(root, 'docs/screenshots/maplibre-bridges');
const ART = path.join(root, 'artifacts', 'bridges');
fs.mkdirSync(OUT, { recursive: true });
fs.mkdirSync(ART, { recursive: true });

const body = JSON.parse(fs.readFileSync(path.join(pub, 'data/bridges/bridges.geojson'), 'utf8'));
const BRIDGES = [
  { name: 'truong-tien', id: 'cau_3077243a8f94dbbc' },
  { name: 'phu-xuan', id: 'cau_d7d558c311b3ca17' },
  { name: 'da-vien', id: 'cau_af9a5f8028972238' }
];

function bboxOf(id) {
  const f = body.features.find((x) => x.properties.bridge_id === id);
  if (!f) throw new Error(id);
  let minLng = Infinity, minLat = Infinity, maxLng = -Infinity, maxLat = -Infinity;
  for (const [lng, lat] of f.geometry.coordinates) {
    minLng = Math.min(minLng, lng); maxLng = Math.max(maxLng, lng);
    minLat = Math.min(minLat, lat); maxLat = Math.max(maxLat, lat);
  }
  const padLng = (maxLng - minLng) * 0.18 + 0.0008;
  const padLat = (maxLat - minLat) * 0.18 + 0.0008;
  return [[minLng - padLng, minLat - padLat], [maxLng + padLng, maxLat + padLat]];
}

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json',
  '.geojson': 'application/geo+json', '.png': 'image/png', '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2', '.pmtiles': 'application/octet-stream'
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
    const type = TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream';
    const stat = fs.statSync(file);
    const range = req.headers.range;
    if (range && /\.pmtiles$/i.test(file)) {
      const m = /^bytes=(\d+)-(\d*)$/i.exec(range);
      if (m) {
        const start = Number(m[1]);
        const end = m[2] ? Number(m[2]) : Math.min(stat.size - 1, start + 65535);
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

function saveShot(buf, name) {
  fs.writeFileSync(path.join(OUT, name), buf);
  fs.writeFileSync(path.join(ART, name), buf);
}

function cropCenter(pngBuf, outName, frac = 0.92) {
  const png = PNG.sync.read(pngBuf);
  const w = Math.floor(png.width * frac);
  const h = Math.floor(png.height * frac);
  const x0 = Math.floor((png.width - w) / 2);
  const y0 = Math.floor((png.height - h) / 2);
  const out = new PNG({ width: w, height: h });
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const si = ((y0 + y) * png.width + (x0 + x)) << 2;
      const di = (y * w + x) << 2;
      out.data[di] = png.data[si];
      out.data[di + 1] = png.data[si + 1];
      out.data[di + 2] = png.data[si + 2];
      out.data[di + 3] = png.data[si + 3];
    }
  }
  saveShot(PNG.sync.write(out), outName);
}

const server = await startServer();
const base = `http://127.0.0.1:${server.address().port}`;
const { chromium } = await import('playwright-core');
const browser = await chromium.launch({
  executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  headless: true
});
const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });

await page.goto(`${base}/?engine=maplibre&ll=16.469071,107.588875,15`, {
  waitUntil: 'domcontentloaded', timeout: 120000
});
await page.evaluate(() => {
  document.getElementById('overviewPanel')?.setAttribute('hidden', '');
  document.getElementById('introOverlay')?.remove();
  document.body.classList.remove('intro-open', 'overview-open');
  document.getElementById('leftPanel')?.style && (document.getElementById('leftPanel').style.display = 'none');
  document.querySelector('.panel-left')?.style && (document.querySelector('.panel-left').style.display = 'none');
  document.getElementById('sidebar')?.setAttribute('hidden', '');
  try { localStorage.setItem('qhhue_intro_off', '1'); } catch { /* */ }
});
for (let i = 0; i < 60; i += 1) {
  const ok = await page.evaluate(() => !!(window.__maplibreProto?.map && window.__maplibreBridges));
  if (ok) break;
  await page.waitForTimeout(500);
}
await page.waitForTimeout(1500);
await page.evaluate(async () => {
  const b = window.__maplibreBridges;
  if (b?.ready) await b.ready;
  const sync = window.__maplibreProto?.syncAxisLayers || window.__maplibreAxes?.syncAxisLayers;
  if (typeof sync === 'function') await sync('hatang');
  else { window.__maplibreInfra?.setLayerVisible?.('cn_giao_thong', true); b?.setVisible?.(true); }
});
await page.waitForTimeout(1000);

const results = [];
for (const br of BRIDGES) {
  const bounds = bboxOf(br.id);
  const diag = await page.evaluate(async (b) => {
    const m = window.__maplibreProto.map;
    m.fitBounds(b, { padding: 40, duration: 0, maxZoom: 17 });
    await new Promise((r) => setTimeout(r, 1800));
    const layers = ['bridges-sides-line', 'bridges-flare-line'].filter((id) => m.getLayer(id));
    let q = 0;
    try { q = m.queryRenderedFeatures({ layers }).length; } catch { q = -1; }
    return { z: m.getZoom(), q, center: m.getCenter(), vis: layers.map((id) => m.getLayoutProperty(id, 'visibility')) };
  }, bounds);
  const buf = await page.screenshot({ type: 'png' });
  saveShot(buf, `${br.name}-maplibre.png`);
  cropCenter(buf, `${br.name}-maplibre-crop.png`, 0.9);
  results.push({ view: br.name, ...diag });
}

console.log(JSON.stringify({ results }, null, 2));
await browser.close();
server.close();
