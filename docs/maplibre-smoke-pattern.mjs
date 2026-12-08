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
page.on('pageerror', (e) => console.log('pageerror', e.message));
await page.goto(`http://127.0.0.1:${port}/?engine=maplibre&ll=16.4625,107.5865,17`, {
  waitUntil: 'load', timeout: 120000
});
await page.waitForFunction(() => window.__maplibreProto?.map, null, { timeout: 90000 });
await page.waitForTimeout(2000);
const info = await page.evaluate(async () => {
  const map = window.__maplibreProto.map;
  map.jumpTo({ center: [107.5865, 16.4625], zoom: 17 });
  await new Promise((r) => map.once('idle', r));
  window.__maplibreProto.paintInfo?.resync?.();
  await new Promise((r) => setTimeout(r, 800));
  await new Promise((r) => map.once('idle', r));
  const layers = map.getStyle().layers.map((l) => l.id).filter((id) => id.includes('-pat-') || /-(solid|white|line)$/.test(id));
  const pat = layers.filter((id) => id.includes('-pat-'));
  return {
    zoom: map.getZoom(),
    center: [map.getCenter().lng, map.getCenter().lat],
    patLayers: pat.length,
    samplePat: pat.slice(0, 8),
    viewport: window.__maplibreViewportSymbology,
    fillOp: map.getPaintProperty('plan-qhpk-kinh-thanh-hue-ed57054e-white', 'fill-opacity')
  };
});
console.log(JSON.stringify(info, null, 2));
await page.screenshot({ path: path.join(OUT, 'smoke-z17.png'), fullPage: false });
await browser.close();
server.close();
