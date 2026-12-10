#!/usr/bin/env node
/**
 * CB-124 bổ sung: chụp QHPK khu vực Thủy Thanh MapLibre vs Leaflet.
 *   node scripts/shot-qhpk-thuy-thanh.mjs
 */
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { PNG } from 'pngjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pub = path.join(root, 'public');
const OUT = path.join(root, 'docs', 'screenshots', 'qhpk-zoom-lots');
fs.mkdirSync(OUT, { recursive: true });
const require = createRequire(import.meta.url);

const TARGET = {
  id: 'thuy-thanh',
  slug: 'qhpk-khu-vuc-thuy-thanh-54461ad5',
  bbox: [107.62755, 16.44312, 107.66602, 16.4907]
};
const ZOOMS = [12, 13, 14, 16, 17, 18];
const UPSTREAM = process.env.GCS_UPSTREAM || 'https://qh-hue.donghoangsxd.workers.dev';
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
  res.writeHead(200, { 'content-type': type });
  fs.createReadStream(file).pipe(res);
});

await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;
const { chromium } = require('playwright-core');
const browser = await chromium.launch({
  headless: true,
  executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  args: ['--use-gl=angle', '--enable-webgl', '--ignore-gpu-blocklist', '--no-sandbox']
});

function cropCenter(pngBuf, outPath, size = 320) {
  const png = PNG.sync.read(pngBuf);
  const w = Math.min(size, png.width);
  const h = Math.min(size, png.height);
  const x0 = Math.floor((png.width - w) / 2);
  const y0 = Math.floor((png.height - h) / 2);
  const out = new PNG({ width: w, height: h });
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const si = ((y0 + y) * png.width + (x0 + x)) << 2;
      const di = (y * w + x) << 2;
      out.data[di] = png.data[si];
      out.data[di + 1] = png.data[si + 1];
      out.data[di + 2] = png.data[si + 2];
      out.data[di + 3] = png.data[si + 3];
    }
  }
  fs.writeFileSync(outPath, PNG.sync.write(out));
}

const report = { slug: TARGET.slug, after: {} };

for (const engine of ['maplibre', 'leaflet']) {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    serviceWorkers: 'block'
  });
  const page = await context.newPage();
  const q = engine === 'maplibre' ? 'engine=maplibre' : 'engine=leaflet';
  await page.goto(`${base}/?${q}&intro=0`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  if (engine === 'maplibre') {
    await page.waitForFunction(() => !!window.__maplibreProto?.map, { timeout: 180000 });
  } else {
    await page.waitForTimeout(4000);
  }
  await page.evaluate(() => {
    try { localStorage.setItem('qhhue_intro_off', '1'); } catch { /* */ }
    document.querySelectorAll(
      '.ov-root, #overviewPanel, #introOverlay, #whatsNewPanel'
    ).forEach((el) => {
      el.hidden = true;
      el.style.display = 'none';
    });
  });

  if (engine === 'maplibre') {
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
  } else {
    await page.evaluate(async () => {
      try { window.showAxis?.('quyhoach'); } catch { /* */ }
      const sel = document.getElementById('qhLevelSelect');
      if (sel) {
        sel.value = 'qhpk';
        sel.dispatchEvent(new Event('change', { bubbles: true }));
      }
      const { map } = await import('./js/mapEngine.js');
      window.__qhMap = map;
    });
    await page.waitForTimeout(2500);
  }

  const [w, s, e, n] = TARGET.bbox;
  const center = [(w + e) / 2, (s + n) / 2];
  report.after[engine] = {};

  if (engine === 'maplibre') {
    await page.evaluate(async ({ w, s, e, n }) => {
      const map = window.__maplibreProto?.map;
      await new Promise((resolve) => {
        map.once('idle', resolve);
        map.fitBounds([[w, s], [e, n]], { padding: 48, maxZoom: 16, duration: 0 });
        setTimeout(resolve, 8000);
      });
    }, { w, s, e, n });
  } else {
    await page.evaluate(({ w, s, e, n }) => {
      const map = window.__qhMap;
      const L = window.L;
      map.fitBounds(L.latLngBounds([s, w], [n, e]), { padding: [48, 48], maxZoom: 16, animate: false });
    }, { w, s, e, n });
    await page.waitForTimeout(2000);
  }

  for (const z of ZOOMS) {
    if (engine === 'maplibre') {
      await page.evaluate(async ({ center, zoom }) => {
        const map = window.__maplibreProto?.map;
        await new Promise((resolve) => {
          map.once('idle', resolve);
          map.jumpTo({ center, zoom });
          setTimeout(resolve, 6000);
        });
      }, { center, zoom: z });
    } else {
      await page.evaluate(({ center, zoom }) => {
        window.__qhMap?.setView([center[1], center[0]], zoom, { animate: false });
      }, { center, zoom: z });
      await page.waitForTimeout(1500);
    }

    const counts = await page.evaluate(({ engineName, slug }) => {
      if (engineName !== 'maplibre') {
        return { n: window.__qhMap ? 1 : -1, zoom: window.__qhMap?.getZoom?.() ?? null };
      }
      const map = window.__maplibreProto?.map;
      const layers = (map.getStyle()?.layers || [])
        .map((l) => l.id)
        .filter((id) => /plan-qhpk_2000-(solid|white|pat-|line)/.test(id));
      const feats = map.queryRenderedFeatures({ layers });
      const ids = new Set();
      for (const f of feats) {
        const ma = f.properties?.ma_do_an || f.properties?.s || '';
        if (ma !== slug) continue;
        ids.add(String(f.properties?.id || f.id || ids.size));
      }
      return { n: ids.size, zoom: map.getZoom(), layers: layers.length };
    }, { engineName: engine, slug: TARGET.slug });

    report.after[engine][`z${z}`] = counts;
    const buf = await page.screenshot({ type: 'png' });
    const name = `${TARGET.id}-${engine}-z${z}.png`;
    fs.writeFileSync(path.join(OUT, name), buf);
    cropCenter(buf, path.join(OUT, `${TARGET.id}-${engine}-z${z}-crop.png`));
    console.log(engine, 'z' + z, counts);
  }
  await context.close();
}

fs.writeFileSync(path.join(OUT, 'thuy-thanh-scan.json'), JSON.stringify(report, null, 2));
await browser.close();
server.close();
console.log('wrote', OUT);
if ((report.after.maplibre?.z14?.n || 0) <= 0) {
  console.error('FAIL: MapLibre z14 không có lô Thủy Thanh');
  process.exit(1);
}
