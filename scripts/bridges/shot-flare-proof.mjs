#!/usr/bin/env node
/**
 * Ảnh chứng minh hình học: nền đen, chỉ sides+flare Phú Xuân, chấm đỏ 4 đầu móc.
 * Crop z18 sát từng đầu + full.
 */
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

const ID = 'cau_d7d558c311b3ca17';
const body = JSON.parse(fs.readFileSync(path.join(pub, 'data/bridges/bridges.geojson'), 'utf8'));
const sides = JSON.parse(fs.readFileSync(path.join(pub, 'data/bridges/bridges-sides.geojson'), 'utf8'));
const flare = JSON.parse(fs.readFileSync(path.join(pub, 'data/bridges/bridges-flare.geojson'), 'utf8'));
const b = body.features.find((f) => f.properties.bridge_id === ID);
const ss = sides.features.filter((f) => f.properties.bridge_id === ID);
const ff = flare.features.filter((f) => f.properties.bridge_id === ID);
if (!b || ss.length < 2 || ff.length < 4) throw new Error('missing px geometry');

const tips = {
  type: 'FeatureCollection',
  features: ff.map((f) => ({
    type: 'Feature',
    properties: { side: f.properties.side },
    geometry: { type: 'Point', coordinates: f.geometry.coordinates[1] }
  }))
};
const onlySides = { type: 'FeatureCollection', features: ss };
const onlyFlare = { type: 'FeatureCollection', features: ff };
const onlyBody = { type: 'FeatureCollection', features: [b] };
const c = b.geometry.coordinates;
const views = [
  { name: 'phu-xuan-end-start-z17', lng: c[0][0], lat: c[0][1], z: 18.5 },
  { name: 'phu-xuan-end-end-z17', lng: c[1][0], lat: c[1][1], z: 18.5 },
  { name: 'phu-xuan-maplibre-crop', lng: (c[0][0] + c[1][0]) / 2, lat: (c[0][1] + c[1][1]) / 2, z: 16.5 }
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
      res.writeHead(404); res.end('nf'); return;
    }
    const ext = path.extname(file).toLowerCase();
    const type = {
      '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css',
      '.json': 'application/json', '.geojson': 'application/geo+json',
      '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2',
      '.pmtiles': 'application/octet-stream'
    }[ext] || 'application/octet-stream';
    res.writeHead(200, { 'content-type': type });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}

function save(buf, name) {
  const n = name.endsWith('.png') ? name : `${name}.png`;
  fs.writeFileSync(path.join(OUT, n), buf);
  fs.writeFileSync(path.join(ART, n), buf);
}

function crop(buf, name, frac) {
  const png = PNG.sync.read(buf);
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
  save(PNG.sync.write(out), name);
}

const server = await startServer();
const base = `http://127.0.0.1:${server.address().port}`;
const { chromium } = await import('playwright-core');
const browser = await chromium.launch({
  executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  headless: true
});
const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
await page.goto(`${base}/?engine=maplibre&ll=16.4657,107.5852,16`, {
  waitUntil: 'domcontentloaded',
  timeout: 120000
});
await page.evaluate(() => {
  document.getElementById('overviewPanel')?.setAttribute('hidden', '');
  document.getElementById('introOverlay')?.remove();
  document.body.classList.remove('intro-open', 'overview-open');
  try { localStorage.setItem('qhhue_intro_off', '1'); } catch { /* */ }
});
for (let i = 0; i < 80; i += 1) {
  if (await page.evaluate(() => !!(window.__maplibreProto?.map && window.maplibregl))) break;
  await page.waitForTimeout(400);
}
await page.waitForTimeout(2500);
await page.evaluate(() => {
  const m = window.__maplibreProto?.map;
  if (!m) return;
  try { m.stop(); } catch { /* */ }
  try { m.scrollZoom?.disable?.(); } catch { /* */ }
});

const paintInfo = await page.evaluate(async ({ onlyBody, onlySides, onlyFlare, tips }) => {
  const map = window.__maplibreProto.map;
  for (const layer of map.getStyle().layers || []) {
    try { map.setLayoutProperty(layer.id, 'visibility', 'none'); } catch { /* */ }
  }
  try {
    if (map.getLayer('background')) {
      map.setPaintProperty('background', 'background-color', '#0b1220');
      map.setLayoutProperty('background', 'visibility', 'visible');
    }
  } catch { /* */ }
  const add = (id, data, kind) => {
    if (map.getLayer(id)) map.removeLayer(id);
    if (map.getSource(id)) map.removeSource(id);
    map.addSource(id, { type: 'geojson', data });
    if (kind === 'circle') {
      map.addLayer({
        id,
        type: 'circle',
        source: id,
        paint: {
          'circle-radius': 8,
          'circle-color': '#f56565',
          'circle-stroke-width': 2,
          'circle-stroke-color': '#ffffff'
        }
      });
      return;
    }
    const color = id.includes('flare') ? '#f6e05e' : (id.includes('body') ? '#4fd1c5' : '#ffffff');
    const width = id.includes('flare') ? 7 : 5;
    map.addLayer({
      id,
      type: 'line',
      source: id,
      layout: { 'line-cap': 'butt', 'line-join': 'miter' },
      paint: { 'line-color': color, 'line-width': width }
    });
  };
  add('proof-body', onlyBody, 'line');
  add('proof-sides', onlySides, 'line');
  add('proof-flare', onlyFlare, 'line');
  add('proof-tips', tips, 'circle');
  return { ok: true, nFlare: onlyFlare.features.length, nTips: tips.features.length };
}, { onlyBody, onlySides, onlyFlare, tips });

const results = [];
for (const v of views) {
  const diag = await page.evaluate(async ({ lng, lat, z }) => {
    const m = window.__maplibreProto.map;
    try { m.stop(); } catch { /* */ }
    m.jumpTo({ center: [lng, lat], zoom: z, bearing: 0, pitch: 0 });
    await new Promise((r) => setTimeout(r, 400));
    // Lần 2 — chống flyTo/fitBounds khởi tạo kéo camera đi chỗ khác.
    m.jumpTo({ center: [lng, lat], zoom: z, bearing: 0, pitch: 0 });
    await new Promise((r) => setTimeout(r, 1400));
    let q = 0;
    try {
      q = m.queryRenderedFeatures({ layers: ['proof-sides', 'proof-flare', 'proof-tips'] }).length;
    } catch {
      q = -1;
    }
    return { q, z: m.getZoom(), c: m.getCenter() };
  }, v);
  const buf = await page.screenshot({ type: 'png' });
  save(buf, `${v.name}-full.png`);
  if (v.name.includes('crop')) {
    save(buf, 'phu-xuan-maplibre.png');
    crop(buf, `${v.name}.png`, 0.78);
  } else {
    crop(buf, `${v.name}.png`, 0.55);
  }
  results.push({ ...v, ...diag });
}

console.log(JSON.stringify({ paintInfo, results, props: b.properties }, null, 2));
await browser.close();
server.close();
