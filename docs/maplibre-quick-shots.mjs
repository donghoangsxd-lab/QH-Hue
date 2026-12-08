import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pub = path.join(root, 'public');
const OUT = path.join(root, 'docs', 'screenshots', 'maplibre-step1');
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json',
  '.pbf': 'application/x-protobuf', '.pmtiles': 'application/octet-stream',
  '.png': 'image/png', '.svg': 'image/svg+xml'
};

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1');
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/gcs/')) {
    res.writeHead(200, { 'content-type': 'application/json' }); res.end('{}'); return;
  }
  let rel = decodeURIComponent(url.pathname);
  if (rel.endsWith('/')) rel += 'index.html';
  const file = path.normalize(path.join(pub, rel));
  if (!file.startsWith(pub) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    res.writeHead(404); res.end('nf'); return;
  }
  const range = req.headers.range;
  const stat = fs.statSync(file);
  const type = TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream';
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

await new Promise((r) => server.listen(0, '127.0.0.1', r));
const port = server.address().port;
const { chromium } = await import('playwright-core');
const browser = await chromium.launch({
  headless: true,
  args: ['--use-gl=angle', '--enable-webgl', '--ignore-gpu-blocklist']
});
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
await page.addInitScript(() => {
  try { navigator.serviceWorker.getRegistrations().then((rs) => rs.forEach((r) => r.unregister())); } catch {}
});
await page.goto(`http://127.0.0.1:${port}/?engine=maplibre`, { waitUntil: 'load', timeout: 120000 });
await page.waitForFunction(() => window.__maplibreProto?.map, null, { timeout: 90000 });

const afterLoad = await page.evaluate(() => window.__maplibreMetrics?.afterLoad);
const afterZoom = await page.evaluate(async () => {
  const map = window.__maplibreProto.map;
  map.jumpTo({ center: [107.5865, 16.4625], zoom: 14 });
  await new Promise((r) => map.once('idle', r));
  const t0 = performance.now();
  map.jumpTo({ center: [107.5865, 16.4625], zoom: 17 });
  await new Promise((r) => map.once('idle', r));
  return Math.round(performance.now() - t0);
});

await page.evaluate(async () => {
  const map = window.__maplibreProto.map;
  map.jumpTo({ center: [107.5865, 16.4625], zoom: 17 });
  await new Promise((r) => map.once('idle', r));
  const p = map.project([107.5865, 16.4625]);
  map.fire('click', {
    lngLat: { lng: 107.5865, lat: 16.4625 },
    point: p,
    originalEvent: { preventDefault() {} }
  });
});
await page.waitForTimeout(800);
await page.screenshot({ path: path.join(OUT, 'maplibre-popup.png'), fullPage: false });

const metricsPath = path.join(OUT, 'metrics.json');
const prev = fs.existsSync(metricsPath) ? JSON.parse(fs.readFileSync(metricsPath, 'utf8')) : {};
prev.metrics = {
  ...(prev.metrics || {}),
  afterLoad,
  afterZoomZ17: { ms: afterZoom },
  note: 'Soak/A3 giữ từ lần đo trước; ảnh z14/z17/popup cập nhật sau fix resize+màu.'
};
fs.writeFileSync(metricsPath, JSON.stringify(prev, null, 2));
console.log(JSON.stringify({ afterLoad, afterZoom }, null, 2));
await browser.close();
server.close();
