#!/usr/bin/env node
/**
 * Crop z17 sát từng đầu cầu (Phú Xuân / Trường Tiền / Dã Viên) — đủ nhìn 2 móc.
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

const body = JSON.parse(fs.readFileSync(path.join(pub, 'data/bridges/bridges.geojson'), 'utf8'));
const BRIDGES = [
  { name: 'truong-tien', id: 'cau_3077243a8f94dbbc' },
  { name: 'phu-xuan', id: 'cau_d7d558c311b3ca17' },
  { name: 'da-vien', id: 'cau_af9a5f8028972238' }
];

function endsOf(id) {
  const f = body.features.find((x) => x.properties.bridge_id === id);
  if (!f) throw new Error(id);
  const c = f.geometry.coordinates;
  return {
    start: { lng: c[0][0], lat: c[0][1] },
    end: { lng: c[c.length - 1][0], lat: c[c.length - 1][1] },
    mid: {
      lng: (c[0][0] + c[c.length - 1][0]) / 2,
      lat: (c[0][1] + c[c.length - 1][1]) / 2
    },
    props: f.properties
  };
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
    res.writeHead(200, { 'content-type': type, 'content-length': String(stat.size) });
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

function cropCenter(pngBuf, outName, frac = 0.55) {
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

await page.goto(`${base}/?engine=maplibre&ll=16.4657,107.5852,17`, {
  waitUntil: 'domcontentloaded', timeout: 120000
});
await page.evaluate(() => {
  document.getElementById('overviewPanel')?.setAttribute('hidden', '');
  document.getElementById('introOverlay')?.remove();
  document.body.classList.remove('intro-open', 'overview-open');
  try { localStorage.setItem('qhhue_intro_off', '1'); } catch { /* */ }
});
for (let i = 0; i < 60; i += 1) {
  if (await page.evaluate(() => !!(window.__maplibreProto?.map && window.__maplibreBridges))) break;
  await page.waitForTimeout(500);
}
await page.waitForTimeout(1200);
await page.evaluate(async () => {
  const b = window.__maplibreBridges;
  if (b?.ready) await b.ready;
  const sync = window.__maplibreProto?.syncAxisLayers || window.__maplibreAxes?.syncAxisLayers;
  if (typeof sync === 'function') await sync('hatang');
  else {
    window.__maplibreInfra?.setLayerVisible?.('cn_giao_thong', true);
    b?.setVisible?.(true);
  }
});
await page.waitForTimeout(800);

const results = [];
for (const br of BRIDGES) {
  const e = endsOf(br.id);
  for (const [label, pt] of [['start', e.start], ['end', e.end], ['full', e.mid]]) {
    const z = label === 'full' ? 16.2 : 17.2;
    const diag = await page.evaluate(async ({ lng, lat, z }) => {
      const m = window.__maplibreProto.map;
      m.jumpTo({ center: [lng, lat], zoom: z });
      await new Promise((r) => setTimeout(r, 1500));
      const layers = ['bridges-sides-line', 'bridges-flare-line'].filter((id) => m.getLayer(id));
      let q = 0;
      try { q = m.queryRenderedFeatures({ layers }).length; } catch { q = -1; }
      return { z: m.getZoom(), q };
    }, { ...pt, z });
    const buf = await page.screenshot({ type: 'png' });
    const name = label === 'full'
      ? `${br.name}-maplibre-crop.png`
      : `${br.name}-end-${label}-z17.png`;
    if (label === 'full') {
      saveShot(buf, `${br.name}-maplibre.png`);
      cropCenter(buf, name, 0.82);
    } else {
      cropCenter(buf, name, 0.5);
    }
    results.push({ bridge: br.name, label, ...diag, span_how: e.props.span_how, dai_m: e.props.dai_m });
  }
}

console.log(JSON.stringify({ results }, null, 2));
await browser.close();
server.close();
