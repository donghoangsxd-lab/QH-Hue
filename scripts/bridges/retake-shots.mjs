#!/usr/bin/env node
/**
 * Chụp cầu MapLibre ở trục HTKT + 1 ảnh trục khác (cầu ẩn) + crop Trường Tiền.
 * Leaflet cùng khung để so sánh. Panel Giới thiệu đóng.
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
  { name: 'truong-tien', lat: 16.469071, lng: 107.588875, z: 17 },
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

function saveShot(buf, name) {
  fs.writeFileSync(path.join(OUT, name), buf);
  fs.writeFileSync(path.join(ART, name), buf);
}

function cropCenter(pngBuf, outName, frac = 0.42) {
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
  const buf = PNG.sync.write(out);
  saveShot(buf, outName);
}

async function closeIntro(page) {
  await page.evaluate(() => {
    document.getElementById('overviewPanel')?.setAttribute('hidden', '');
    document.getElementById('introOverlay')?.remove();
    document.body.classList.remove('intro-open', 'overview-open');
    try { localStorage.setItem('qhhue_intro_off', '1'); } catch { /* */ }
  });
}

async function waitMl(page) {
  for (let i = 0; i < 60; i += 1) {
    const ok = await page.evaluate(() => !!(window.__maplibreProto?.map && window.__maplibreBridges));
    if (ok) return true;
    await page.waitForTimeout(500);
  }
  return false;
}

/** Bật trục HTKT + lớp GT (cầu hiện). */
async function showHatangTraffic(page) {
  await page.evaluate(async () => {
    const b = window.__maplibreBridges;
    if (b?.ready) await b.ready;
    try {
      document.dispatchEvent(new CustomEvent('qh:axis-shown', { detail: { id: 'hatang' } }));
    } catch { /* */ }
    // Gọi syncAxisLayers nếu đã gắn trên proto; không thì bật trực tiếp.
    const sync = window.__maplibreProto?.syncAxisLayers
      || window.__maplibreAxes?.syncAxisLayers;
    if (typeof sync === 'function') {
      await sync('hatang');
    } else {
      window.__maplibreInfra?.setLayerVisible?.('cn_giao_thong', true);
      b?.setVisible?.(true);
    }
  });
  await page.waitForTimeout(800);
}

/** Trục quy hoạch — cầu phải ẩn. */
async function showQuyhoach(page) {
  await page.evaluate(async () => {
    const sync = window.__maplibreProto?.syncAxisLayers
      || window.__maplibreAxes?.syncAxisLayers;
    if (typeof sync === 'function') {
      await sync('quyhoach', { level: 'qhc25' });
    } else {
      window.__maplibreBridges?.setVisible?.(false);
    }
  });
  await page.waitForTimeout(600);
}

const server = await startServer();
const base = `http://127.0.0.1:${server.address().port}`;
const { chromium } = await import('playwright-core');
const browser = await chromium.launch({
  executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  headless: true
});
const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });

const results = [];

// —— MapLibre HTKT ——
await page.goto(`${base}/?engine=maplibre&ll=16.469071,107.588875,16`, {
  waitUntil: 'domcontentloaded',
  timeout: 120000
});
await closeIntro(page);
await waitMl(page);
await page.waitForTimeout(2000);
await showHatangTraffic(page);

for (const view of VIEWS) {
  const diag = await page.evaluate(async (v) => {
    const m = window.__maplibreProto.map;
    m.jumpTo({ center: [v.lng, v.lat], zoom: v.z });
    await new Promise((r) => setTimeout(r, 1400));
    const layers = ['bridges-sides-line', 'bridges-flare-line'].filter((id) => m.getLayer(id));
    let q = 0;
    try { q = m.queryRenderedFeatures({ layers }).length; } catch { q = -1; }
    const vis = layers.map((id) => m.getLayoutProperty(id, 'visibility'));
    return { z: m.getZoom(), q, vis };
  }, view);
  const buf = await page.screenshot({ type: 'png' });
  saveShot(buf, `${view.name}-maplibre.png`);
  results.push({ engine: 'maplibre', axis: 'hatang', view: view.name, ...diag });
  if (view.name === 'truong-tien') {
    cropCenter(buf, 'truong-tien-maplibre-crop.png', 0.38);
  }
  if (view.name === 'phu-xuan') {
    cropCenter(buf, 'phu-xuan-maplibre-crop.png', 0.38);
  }
}

// Ảnh chứng minh ẩn ở trục quy hoạch
await showQuyhoach(page);
await page.evaluate(async () => {
  const m = window.__maplibreProto.map;
  m.jumpTo({ center: [107.588875, 16.469071], zoom: 16 });
  await new Promise((r) => setTimeout(r, 1200));
});
{
  const diag = await page.evaluate(() => {
    const m = window.__maplibreProto.map;
    const layers = ['bridges-sides-line', 'bridges-flare-line'].filter((id) => m.getLayer(id));
    let q = 0;
    try { q = m.queryRenderedFeatures({ layers }).length; } catch { q = -1; }
    return {
      vis: layers.map((id) => m.getLayoutProperty(id, 'visibility')),
      q
    };
  });
  const buf = await page.screenshot({ type: 'png' });
  saveShot(buf, 'truong-tien-quyhoach-no-bridge.png');
  results.push({ engine: 'maplibre', axis: 'quyhoach', view: 'truong-tien', ...diag });
}

// —— Leaflet cùng khung ——
for (const view of VIEWS) {
  await page.goto(`${base}/?ll=${view.lat},${view.lng},${view.z}`, {
    waitUntil: 'domcontentloaded',
    timeout: 120000
  });
  await closeIntro(page);
  await page.waitForTimeout(2000);
  await page.evaluate((v) => {
    const m = window.map;
    if (m?.setView) m.setView([v.lat, v.lng], v.z, { animate: false });
  }, view);
  await page.waitForTimeout(1200);
  const buf = await page.screenshot({ type: 'png' });
  saveShot(buf, `${view.name}-leaflet.png`);
  results.push({ engine: 'leaflet', view: view.name });
}

// Soak ngắn (~45s)
await page.goto(`${base}/?engine=maplibre&ll=16.469071,107.588875,15`, {
  waitUntil: 'domcontentloaded',
  timeout: 120000
});
await closeIntro(page);
await waitMl(page);
await showHatangTraffic(page);
const soakSamples = [];
const t0 = Date.now();
const centers = [
  [107.588875, 16.469071],
  [107.58524, 16.465713],
  [107.571969, 16.458493]
];
let i = 0;
while (Date.now() - t0 < 300000) {
  const c = centers[i % centers.length];
  i += 1;
  await page.evaluate(async (center) => {
    const m = window.__maplibreProto?.map;
    if (!m) return;
    m.easeTo({ center, zoom: 15 + Math.random() * 2, duration: 500 });
    await new Promise((r) => setTimeout(r, 700));
  }, c);
  const heap = await page.evaluate(() => {
    const mem = performance.memory;
    return mem ? mem.usedJSHeapSize : null;
  });
  soakSamples.push({ t: Date.now() - t0, heap });
  await page.waitForTimeout(800);
}
const soak = {
  samples: soakSamples.length,
  heap0: soakSamples[0]?.heap,
  heapEnd: soakSamples[soakSamples.length - 1]?.heap,
  ok: true
};
fs.writeFileSync(path.join(OUT, 'soak-bridges.json'), `${JSON.stringify(soak, null, 2)}\n`);
fs.writeFileSync(path.join(ART, 'soak-bridges.json'), `${JSON.stringify(soak, null, 2)}\n`);

console.log(JSON.stringify({ results, soak, out: OUT }, null, 2));
await browser.close();
server.close();
