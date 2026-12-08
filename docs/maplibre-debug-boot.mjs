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
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2'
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
const base = `http://127.0.0.1:${port}`;
console.log('serve', base);

const { chromium } = await import('playwright-core');
const browser = await chromium.launch({
  headless: true,
  args: ['--use-gl=angle', '--enable-webgl', '--ignore-gpu-blocklist']
});
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
const logs = [];
page.on('console', (m) => logs.push(`${m.type()}: ${m.text()}`));
page.on('pageerror', (e) => logs.push(`PAGEERROR: ${e.message}\n${e.stack}`));
page.on('requestfailed', (r) => logs.push(`REQFAIL: ${r.url()} ${r.failure()?.errorText}`));

await page.addInitScript(() => {
  try { navigator.serviceWorker.getRegistrations().then((rs) => rs.forEach((r) => r.unregister())); } catch {}
});

await page.goto(`${base}/?engine=maplibre`, { waitUntil: 'load', timeout: 120000 });
await page.waitForTimeout(12000);
const st = await page.evaluate(() => ({
  engine: window.__qhMapEngine,
  proto: !!window.__maplibreProto,
  notice: document.getElementById('maplibreEngineNotice')?.textContent || null,
  hasMaplibre: !!window.maplibregl,
  canvas: !!document.querySelector('canvas.maplibregl-canvas'),
  mapKids: document.getElementById('map')?.innerHTML?.slice(0, 200) || null
}));
console.log('STATE', JSON.stringify(st, null, 2));
console.log('LOGS\n' + logs.join('\n'));
await page.screenshot({ path: path.join(root, 'docs/screenshots/maplibre-step1/debug-boot.png'), fullPage: false });
await browser.close();
server.close();
