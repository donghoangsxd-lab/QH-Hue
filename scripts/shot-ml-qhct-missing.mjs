#!/usr/bin/env node
/**
 * Chụp cặp Leaflet / MapLibre cùng fitBounds bbox 3 QHCT pilot + crop.
 *   node scripts/shot-ml-qhct-missing.mjs
 */
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { PNG } from 'pngjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pub = path.join(root, 'public');
const OUT = path.join(root, 'docs', 'screenshots', 'ml-qhct-missing');
fs.mkdirSync(OUT, { recursive: true });
const require = createRequire(import.meta.url);

const TARGETS = [
  {
    id: 'nam-giao',
    slug: 'qhct-dan-nam-giao-va-vung-phu-can-a07164ce',
    bbox: [107.57547, 16.42794, 107.59386, 16.44891]
  },
  {
    id: 'huong-long',
    slug: 'qhct-xay-dung-khu-vuc-huong-long-af939c14',
    bbox: [107.52266, 16.44751, 107.56433, 16.48749]
  },
  {
    id: 'vong-canh',
    slug: 'qhct-qh-chi-tiet-xd-khu-vuc-doi-vong-canh-va-vung-phu-can-7118ac5a',
    bbox: [107.55217, 16.41288, 107.57314, 16.43742]
  }
];

const UPSTREAM = process.env.GCS_UPSTREAM || 'https://qh-hue.donghoangsxd.workers.dev';
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.pbf': 'application/x-protobuf',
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
      const headers = {};
      if (req.headers.range) headers.Range = req.headers.range;
      headers.Origin = UPSTREAM;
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

function findChrome() {
  const local = process.env.LOCALAPPDATA || '';
  for (const c of [
    process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    path.join(local, 'ms-playwright', 'chromium-1255', 'chrome-win64', 'chrome.exe'),
    path.join(local, 'ms-playwright', 'chromium-1148', 'chrome-win', 'chrome.exe')
  ].filter(Boolean)) {
    if (fs.existsSync(c)) return c;
  }
  return null;
}

const { chromium } = require('playwright-core');
const browser = await chromium.launch({
  headless: true,
  executablePath: findChrome() || undefined,
  args: ['--use-gl=angle', '--enable-webgl', '--ignore-gpu-blocklist', '--no-sandbox']
});

async function prep(page) {
  await page.evaluate(() => {
    try { localStorage.setItem('qhhue_intro_off', '1'); } catch { /* */ }
    document.querySelectorAll(
      '.ov-root, #overviewPanel, #introOverlay, #whatsNewPanel, #faqPanel, .toast, #appToast'
    ).forEach((el) => {
      el.hidden = true;
      el.style.display = 'none';
    });
    document.body.classList.remove('intro-open', 'overview-open');
    document.getElementById('btnOverview')?.setAttribute('aria-expanded', 'false');
  });
}

async function openQhpk(page, engine) {
  if (engine === 'maplibre') {
    await page.waitForFunction(() => !!window.__maplibreAxes?.applyLevelToGl, { timeout: 120000 });
  }
  await page.evaluate(async (engineName) => {
    try { window.__maplibreShowAxis?.('quyhoach'); } catch { /* */ }
    try { window.showAxis?.('quyhoach'); } catch { /* */ }
    const sel = document.getElementById('qhLevelSelect');
    if (sel) {
      sel.value = 'qhpk';
      sel.dispatchEvent(new Event('change', { bubbles: true }));
    }
    try { window.setLevel?.('qhpk'); } catch { /* */ }
    if (engineName === 'maplibre') {
      try { window.__maplibreAxes?.applyLevelToGl?.('qhpk'); } catch { /* */ }
      await new Promise((r) => setTimeout(r, 3500));
      try { window.__maplibreAxes?.applyLevelToGl?.('qhpk'); } catch { /* */ }
      const info = window.__maplibreProto?.paintInfo;
      info?.setPlanVisible?.('qhpk_2000', true);
      info?.setPlanVisible?.('qhct_500', true);
    }
  }, engine);
  if (engine === 'maplibre') {
    await page.waitForFunction(() => !!window.__maplibreProto?.map?.getSource?.('plan-qhct_500'), {
      timeout: 60000
    });
  } else {
    await page.waitForTimeout(2500);
    await page.evaluate(async () => {
      const { map } = await import('./js/mapEngine.js');
      window.__qhMap = map;
    });
    await page.waitForFunction(() => typeof window.__qhMap?.fitBounds === 'function', { timeout: 30000 });
  }
}

async function fitBbox(page, bbox, engine) {
  const [w, s, e, n] = bbox;
  if (engine === 'maplibre') {
    await page.evaluate(async ({ w, s, e, n }) => {
      const map = window.__maplibreProto?.map;
      const info = window.__maplibreProto?.paintInfo;
      if (!map) return;
      info?.setPlanVisible?.('qhpk_2000', true);
      info?.setPlanVisible?.('qhct_500', true);
      try { window.__maplibreAxes?.applyLevelToGl?.('qhpk'); } catch { /* */ }
      await new Promise((resolve) => {
        map.once('idle', resolve);
        map.fitBounds([[w, s], [e, n]], { padding: 48, maxZoom: 16, duration: 0 });
        setTimeout(resolve, 8000);
      });
      if (map.getZoom() < 14.2) {
        map.jumpTo({ center: map.getCenter(), zoom: 14.5 });
        await new Promise((resolve) => {
          map.once('idle', resolve);
          setTimeout(resolve, 5000);
        });
      }
    }, { w, s, e, n });
  } else {
    await page.evaluate(({ w, s, e, n }) => {
      const map = window.__qhMap;
      const L = window.L;
      if (!map || !L || typeof map.fitBounds !== 'function') {
        throw new Error('leaflet map missing fitBounds');
      }
      map.fitBounds(L.latLngBounds([s, w], [n, e]), { padding: [48, 48], maxZoom: 16, animate: false });
      map.fire('moveend');
    }, { w, s, e, n });
    await page.waitForTimeout(3000);
  }
  await page.waitForTimeout(1500);
}

function cropCenter(pngBuf, outPath, frac = 0.45) {
  const png = PNG.sync.read(pngBuf);
  const cw = Math.floor(png.width * frac);
  const ch = Math.floor(png.height * frac);
  const x0 = Math.floor((png.width - cw) / 2);
  const y0 = Math.floor((png.height - ch) / 2);
  const out = new PNG({ width: cw, height: ch });
  for (let y = 0; y < ch; y += 1) {
    for (let x = 0; x < cw; x += 1) {
      const si = ((y0 + y) * png.width + (x0 + x)) << 2;
      const di = (y * cw + x) << 2;
      out.data[di] = png.data[si];
      out.data[di + 1] = png.data[si + 1];
      out.data[di + 2] = png.data[si + 2];
      out.data[di + 3] = png.data[si + 3];
    }
  }
  fs.writeFileSync(outPath, PNG.sync.write(out));
}

const report = [];
for (const engine of ['maplibre', 'leaflet']) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const q = engine === 'maplibre' ? 'engine=maplibre&intro=0' : 'engine=leaflet&intro=0';
  await page.goto(`${base}/?${q}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  if (engine === 'maplibre') {
    await page.waitForFunction(() => !!window.__maplibreProto?.map, { timeout: 120000 });
  } else {
    await page.waitForFunction(() => !!(window.map || window.L), { timeout: 120000 });
    await page.waitForTimeout(3000);
  }
  await prep(page);
  await openQhpk(page, engine);

  for (const t of TARGETS) {
    await fitBbox(page, t.bbox, engine);
    const shot = await page.locator('#map').screenshot({ type: 'png' });
    const full = path.join(OUT, `${t.id}-${engine}.png`);
    const crop = path.join(OUT, `${t.id}-${engine}-crop.png`);
    fs.writeFileSync(full, shot);
    cropCenter(shot, crop);
    let count = null;
    if (engine === 'maplibre') {
      count = await page.evaluate((slug) => {
        const map = window.__maplibreProto?.map;
        if (!map) return -1;
        const layers = (map.getStyle()?.layers || [])
          .map((l) => l.id)
          .filter((id) => /plan-qh(ct_500|pk_2000)-(solid|white|pat-)/.test(id));
        const feats = map.queryRenderedFeatures({ layers });
        const ids = new Set();
        for (const f of feats) {
          const ma = f.properties?.ma_do_an || f.properties?.s || '';
          if (ma !== slug) continue;
          ids.add(String(f.properties?.id || f.id));
        }
        return ids.size;
      }, t.slug);
    }
    report.push({ id: t.id, engine, file: path.basename(full), count });
    console.log('shot', t.id, engine, 'count=', count);
  }
  await page.close();
}

fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify(report, null, 2));
await browser.close();
server.close();
console.log('shots ->', OUT);
