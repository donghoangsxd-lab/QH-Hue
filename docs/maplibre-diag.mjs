import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pub = path.join(root, 'public');
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.pbf': 'application/x-protobuf',
  '.pmtiles': 'application/octet-stream',
  '.png': 'image/png',
  '.svg': 'image/svg+xml'
};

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
  const range = req.headers.range;
  const stat = fs.statSync(file);
  const type = TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream';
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
page.on('console', (m) => {
  const t = m.text();
  if (m.type() === 'error' || /maplibre|pmtiles|source/i.test(t)) console.log(m.type() + ':', t);
});
await page.addInitScript(() => {
  try { navigator.serviceWorker.getRegistrations().then((rs) => rs.forEach((r) => r.unregister())); } catch {}
});
await page.goto(`http://127.0.0.1:${port}/?engine=maplibre`, { waitUntil: 'load', timeout: 120000 });
await page.waitForFunction(() => window.__maplibreProto?.map, null, { timeout: 90000 });
const info = await page.evaluate(async () => {
  const map = window.__maplibreProto.map;
  map.resize();
  map.jumpTo({ center: [107.5865, 16.4625], zoom: 14 });
  await new Promise((r) => map.once('idle', r));
  const layerIds = map.getStyle().layers.map((l) => l.id).filter((id) => id.startsWith('plan-') && /solid|white|pattern/.test(id));
  const feats = map.queryRenderedFeatures({ layers: layerIds.filter((id) => map.getLayer(id)) });
  const props = feats.slice(0, 8).map((f) => ({ l: f.properties?.l, k: f.properties?.k, s: f.properties?.s, source: f.source }));
  return {
    feats: feats.length,
    props,
    canvas: `${map.getCanvas().width}x${map.getCanvas().height}`,
    container: `${map.getContainer().clientWidth}x${map.getContainer().clientHeight}`
  };
});
console.log(JSON.stringify(info, null, 2));
await page.screenshot({ path: path.join(root, 'docs/screenshots/maplibre-step1/diag-z14.png'), fullPage: false });
await page.evaluate(async () => {
  const map = window.__maplibreProto.map;
  map.jumpTo({ center: [107.5865, 16.4625], zoom: 17 });
  await new Promise((r) => map.once('idle', r));
});
await page.screenshot({ path: path.join(root, 'docs/screenshots/maplibre-step1/diag-z17.png'), fullPage: false });
await browser.close();
server.close();
