#!/usr/bin/env node
/**
 * Soak ngắn MapLibre: pan/zoom 3 QHCT pilot bridge (~2 phút).
 *   SOAK_MS=120000 node scripts/soak-qhpk-zoom-lots.mjs
 */
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pub = path.join(root, 'public');
const OUT = path.join(root, 'docs', 'screenshots', 'qhpk-zoom-lots');
fs.mkdirSync(OUT, { recursive: true });
const require = createRequire(import.meta.url);
const SOAK_MS = Number(process.env.SOAK_MS || 120000);
const UPSTREAM = process.env.GCS_UPSTREAM || 'https://qh-hue.donghoangsxd.workers.dev';

const TARGETS = [
  { slug: 'qhct-dan-nam-giao-va-vung-phu-can-a07164ce', center: [107.584665, 16.438425] },
  { slug: 'qhct-xay-dung-khu-vuc-huong-long-af939c14', center: [107.543495, 16.4675] },
  { slug: 'qhct-qh-chi-tiet-xd-khu-vuc-doi-vong-canh-va-vung-phu-can-7118ac5a', center: [107.562655, 16.42515] }
];

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.pmtiles': 'application/octet-stream',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2'
};

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1');
  if (url.pathname.startsWith('/api/')) {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end('{}');
    return;
  }
  if (url.pathname.startsWith('/gcs/')) {
    try {
      const headers = { Origin: UPSTREAM };
      if (req.headers.range) headers.Range = req.headers.range;
      const up = await fetch(`${UPSTREAM}${url.pathname}${url.search}`, { headers });
      const out = { 'cache-control': 'no-store' };
      const ct = up.headers.get('content-type');
      if (ct) out['content-type'] = ct;
      res.writeHead(up.status, out);
      res.end(Buffer.from(await up.arrayBuffer()));
    } catch (err) {
      res.writeHead(502);
      res.end(String(err));
    }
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
      const buf = Buffer.alloc(end - start + 1);
      const fd = fs.openSync(file, 'r');
      fs.readSync(fd, buf, 0, buf.length, start);
      fs.closeSync(fd);
      res.writeHead(206, {
        'content-type': type,
        'content-length': String(buf.length),
        'content-range': `bytes ${start}-${end}/${stat.size}`,
        'accept-ranges': 'bytes'
      });
      res.end(buf);
      return;
    }
  }
  res.writeHead(200, { 'content-type': type });
  fs.createReadStream(file).pipe(res);
});

await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;
const { chromium } = require('playwright-core');
const browser = await chromium.launch({
  headless: true,
  executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH
    || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  args: ['--use-gl=angle', '--enable-webgl', '--ignore-gpu-blocklist', '--no-sandbox', '--expose-gc']
});
const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, serviceWorkers: 'block' });
const page = await context.newPage();
const consoleErrs = [];
page.on('pageerror', (e) => consoleErrs.push(String(e.message || e)));
page.on('console', (m) => {
  if (m.type() === 'error') consoleErrs.push(m.text());
});

await page.goto(`${base}/?engine=maplibre&intro=0`, { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.waitForFunction(() => !!window.__maplibreProto?.map, { timeout: 180000 });
await page.evaluate(() => {
  try { localStorage.setItem('qhhue_intro_off', '1'); } catch { /* */ }
  document.querySelectorAll('.ov-root, #overviewPanel, #introOverlay, #whatsNewPanel').forEach((el) => {
    el.hidden = true;
    el.style.display = 'none';
  });
});
await page.waitForFunction(() => !!window.__maplibreAxes?.applyLevelToGl, { timeout: 120000 });
await page.evaluate(async () => {
  try { window.__maplibreShowAxis?.('quyhoach'); } catch { /* */ }
  const sel = document.getElementById('qhLevelSelect');
  if (sel) {
    sel.value = 'qhpk';
    sel.dispatchEvent(new Event('change', { bubbles: true }));
  }
  try { window.__maplibreAxes?.applyLevelToGl?.('qhpk'); } catch { /* */ }
  await new Promise((r) => setTimeout(r, 2500));
  try { window.__maplibreAxes?.applyLevelToGl?.('qhpk'); } catch { /* */ }
});

const t0 = Date.now();
let steps = 0;
const samples = [];
while (Date.now() - t0 < SOAK_MS) {
  const t = TARGETS[steps % TARGETS.length];
  const z = 12 + (steps % 8); // 12..19
  const dx = ((steps % 5) - 2) * 0.002;
  const dy = (((steps * 3) % 5) - 2) * 0.002;
  const sample = await page.evaluate(async ({ center, zoom, dx, dy, slug }) => {
    const map = window.__maplibreProto?.map;
    if (!map) return { n: -1 };
    map.jumpTo({ center: [center[0] + dx, center[1] + dy], zoom });
    await new Promise((r) => {
      map.once('idle', r);
      setTimeout(r, 2500);
    });
    const layers = (map.getStyle()?.layers || [])
      .map((l) => l.id)
      .filter((id) => id.startsWith(`plan-${slug}-`));
    const feats = map.queryRenderedFeatures({ layers });
    const ids = new Set();
    for (const f of feats) {
      const ma = f.properties?.ma_do_an || f.properties?.s || '';
      if (ma === slug) ids.add(String(f.properties?.id || f.properties?.i || f.id || ids.size));
    }
    let heap = null;
    try {
      if (typeof gc === 'function') gc();
      heap = performance.memory?.usedJSHeapSize || null;
    } catch { /* */ }
    return { n: ids.size, zoom: map.getZoom(), heap, layers: layers.length };
  }, { center: t.center, zoom: z, dx, dy, slug: t.slug });
  samples.push({ t: Date.now() - t0, slug: t.slug.slice(0, 24), z, ...sample });
  steps += 1;
  if (steps % 5 === 0) console.log('soak', steps, sample);
}

const heaps = samples.map((s) => s.heap).filter((h) => Number.isFinite(h));
const report = {
  soakMs: SOAK_MS,
  steps,
  consoleErrs: consoleErrs.slice(0, 30),
  heapFirst: heaps[0] || null,
  heapLast: heaps[heaps.length - 1] || null,
  heapGrowthPct: heaps.length >= 2
    ? Number((((heaps[heaps.length - 1] - heaps[0]) / Math.max(heaps[0], 1)) * 100).toFixed(1))
    : null,
  zeroLotSteps: samples.filter((s) => s.n === 0).length,
  samples: samples.slice(0, 40)
};
fs.writeFileSync(path.join(OUT, 'soak-report.json'), JSON.stringify(report, null, 2));
console.log('soak done', report);
await browser.close();
server.close();
if (report.zeroLotSteps > steps * 0.4) {
  console.error('FAIL: quá nhiều bước không có lô');
  process.exit(1);
}
