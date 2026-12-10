#!/usr/bin/env node
/**
 * Soak MapLibre: pan/zoom 3 QHCT pilot + Thủy Thanh (~4 phút).
 *   SOAK_MS=240000 node scripts/soak-qhpk-zoom-lots.mjs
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
const SOAK_MS = Number(process.env.SOAK_MS || 240000);
const UPSTREAM = process.env.GCS_UPSTREAM || 'https://qh-hue.donghoangsxd.workers.dev';

const TARGETS = [
  { id: 'nam-giao', slug: 'qhct-dan-nam-giao-va-vung-phu-can-a07164ce', center: [107.584665, 16.438425] },
  { id: 'huong-long', slug: 'qhct-xay-dung-khu-vuc-huong-long-af939c14', center: [107.543495, 16.4675] },
  { id: 'vong-canh', slug: 'qhct-qh-chi-tiet-xd-khu-vuc-doi-vong-canh-va-vung-phu-can-7118ac5a', center: [107.562655, 16.42515] },
  { id: 'thuy-thanh', slug: 'qhpk-khu-vuc-thuy-thanh-54461ad5', center: [107.64127, 16.46507] }
];
const ZOOMS = [12, 13, 14, 15, 16, 17, 18, 19, 20];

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

function pubFile(pathname) {
  let rel = decodeURIComponent(pathname || '/');
  if (rel.endsWith('/')) rel += 'index.html';
  rel = rel.replace(/^\/+/, '');
  return path.normalize(path.join(pub, rel));
}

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
      const cr = up.headers.get('content-range');
      if (cr) out['content-range'] = cr;
      const cl = up.headers.get('content-length');
      if (cl) out['content-length'] = cl;
      res.writeHead(up.status, out);
      res.end(Buffer.from(await up.arrayBuffer()));
    } catch (err) {
      res.writeHead(502);
      res.end(String(err));
    }
    return;
  }
  const file = pubFile(url.pathname);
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
    || (fs.existsSync('C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe')
      ? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
      : undefined),
  args: ['--use-gl=angle', '--enable-webgl', '--ignore-gpu-blocklist', '--no-sandbox', '--expose-gc']
});

const context = await browser.newContext({
  viewport: { width: 1280, height: 800 },
  serviceWorkers: 'block'
});
const page = await context.newPage();
const consoleErrs = [];
page.on('console', (m) => {
  if (m.type() === 'error') consoleErrs.push(m.text());
});

await page.goto(`${base}/?engine=maplibre&intro=0`, { waitUntil: 'domcontentloaded', timeout: 180000 });
await page.waitForFunction(() => !!window.__maplibreProto?.map, { timeout: 180000 });
await page.waitForFunction(() => !!window.__maplibreAxes?.applyLevelToGl, { timeout: 120000 });
await page.evaluate(async () => {
  try { localStorage.setItem('qhhue_intro_off', '1'); } catch { /* */ }
  document.querySelectorAll('.ov-root,#overviewPanel,#introOverlay').forEach((el) => {
    el.hidden = true;
    el.style.display = 'none';
  });
  window.__maplibreShowAxis?.('quyhoach');
  const sel = document.getElementById('qhLevelSelect');
  if (sel) {
    sel.value = 'qhpk';
    sel.dispatchEvent(new Event('change', { bubbles: true }));
  }
  window.__maplibreAxes?.applyLevelToGl?.('qhpk');
  await new Promise((r) => setTimeout(r, 3000));
  window.__maplibreAxes?.applyLevelToGl?.('qhpk');
});
await page.waitForFunction(() =>
  window.__maplibreProto?.paintInfo?.isPlanVisible?.('qhct_500') !== false
  && !!window.__maplibreProto?.map?.getSource?.('plan-qhpk_2000'), { timeout: 90000 });

async function heap() {
  return page.evaluate(() => {
    try {
      if (typeof gc === 'function') gc();
    } catch { /* */ }
    return performance.memory?.usedJSHeapSize ?? null;
  });
}

async function sample(target, z) {
  return page.evaluate(async ({ center, zoom, slug }) => {
    const map = window.__maplibreProto?.map;
    map.jumpTo({ center, zoom });
    await new Promise((resolve) => {
      map.once('idle', resolve);
      setTimeout(resolve, 6000);
    });
    const layers = (map.getStyle()?.layers || [])
      .map((l) => l.id)
      .filter((id) =>
        id.startsWith(`plan-${slug}-`)
        || /plan-qhpk_2000-(solid|white|pat-|line)/.test(id)
        || /plan-qhct_500-(solid|white|pat-|line)/.test(id)
      );
    const feats = map.queryRenderedFeatures({ layers });
    const ids = new Set();
    for (const f of feats) {
      const ma = f.properties?.ma_do_an || f.properties?.s || '';
      if (ma !== slug) continue;
      ids.add(String(f.properties?.id || f.properties?.i || f.id || ids.size));
    }
    return {
      slug: slug.slice(0, 28),
      z: zoom,
      n: ids.size,
      zoom: map.getZoom(),
      layers: layers.length,
      heap: performance.memory?.usedJSHeapSize ?? null
    };
  }, { center: target.center, zoom: z, slug: target.slug });
}

const t0 = Date.now();
const samples = [];
const heapFirst = await heap();
let step = 0;
let ti = 0;
let zi = 0;

while (Date.now() - t0 < SOAK_MS) {
  const target = TARGETS[ti % TARGETS.length];
  const z = ZOOMS[zi % ZOOMS.length];
  const s = await sample(target, z);
  s.t = Date.now() - t0;
  s.id = target.id;
  samples.push(s);
  console.log('step', step, target.id, 'z' + z, 'n=' + s.n, 'heap=' + s.heap);
  step++;
  zi++;
  if (zi % ZOOMS.length === 0) ti++;
}

const heapMid = samples[Math.floor(samples.length / 2)]?.heap ?? null;
const heapLast = await heap();
const zeroLotSteps = samples.filter((s) => s.n <= 0).length;

const report = {
  soakMs: SOAK_MS,
  steps: step,
  heapFirst,
  heapMid,
  heapLast,
  heapGrowthPct: heapFirst
    ? Math.round(((heapLast - heapFirst) / heapFirst) * 1000) / 10
    : null,
  zeroLotSteps,
  consoleErrs: consoleErrs.slice(0, 40),
  samples
};

fs.writeFileSync(path.join(OUT, 'soak-report.json'), JSON.stringify(report, null, 2));
console.log(JSON.stringify({
  soakMs: report.soakMs,
  steps: report.steps,
  heapFirst,
  heapMid,
  heapLast,
  heapGrowthPct: report.heapGrowthPct,
  zeroLotSteps,
  consoleErrs: consoleErrs.length
}, null, 2));

await browser.close();
server.close();
