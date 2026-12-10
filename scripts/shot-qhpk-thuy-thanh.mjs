#!/usr/bin/env node
/**
 * Chụp QHPK khu vực Thủy Thanh — cùng center/zoom MapLibre vs Leaflet, chờ idle + source loaded.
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
const ZOOMS = [12, 13, 14, 16, 17, 18, 19];
// Tâm có lô dày (ô z16 trong bbox) — midpoint bbox đôi khi rơi chỗ trống khi zoom cao.
const CENTER = [107.64127, 16.46507];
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
  res.writeHead(200, { 'content-type': type, 'content-length': String(stat.size) });
  fs.createReadStream(file).pipe(res);
});

await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;

function findChrome() {
  const local = process.env.LOCALAPPDATA || '';
  for (const c of [
    process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    path.join(local, 'ms-playwright', 'chromium-1255', 'chrome-win64', 'chrome.exe')
  ].filter(Boolean)) {
    if (fs.existsSync(c)) return c;
  }
  return null;
}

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
  });
}

async function waitReady(page, engine) {
  if (engine !== 'maplibre') {
    await page.waitForTimeout(1800);
    return;
  }
  await page.evaluate(async () => {
    const map = window.__maplibreProto?.map;
    if (!map) return;
    const sid = 'plan-qhpk_2000';
    await new Promise((resolve) => {
      map.once('idle', resolve);
      setTimeout(resolve, 8000);
    });
    if (map.getSource(sid) && !map.isSourceLoaded?.(sid)) {
      await new Promise((resolve) => {
        const on = (e) => {
          if (e?.sourceId === sid && map.isSourceLoaded?.(sid)) {
            map.off('sourcedata', on);
            resolve();
          }
        };
        map.on('sourcedata', on);
        setTimeout(() => { map.off('sourcedata', on); resolve(); }, 10000);
      });
    }
    await new Promise((resolve) => {
      map.once('idle', resolve);
      setTimeout(resolve, 5000);
    });
  });
}

const report = { slug: TARGET.slug, center: CENTER, after: {} };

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
    await page.waitForFunction(() => !!window.__maplibreAxes?.applyLevelToGl, { timeout: 120000 });
  } else {
    await page.waitForTimeout(4000);
  }
  await prep(page);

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
      window.__maplibreAxes?.applyLevelToGl?.('qhpk');
      await new Promise((r) => setTimeout(r, 2500));
      window.__maplibreAxes?.applyLevelToGl?.('qhpk');
    }
  }, engine);

  if (engine === 'maplibre') {
    await page.waitForFunction(() =>
      window.__maplibreProto?.paintInfo?.isPlanVisible?.('qhpk_2000') !== false
      && !!window.__maplibreProto?.map?.getSource?.('plan-qhpk_2000'), { timeout: 90000 });
  } else {
    await page.evaluate(async () => {
      const { map } = await import('./js/mapEngine.js');
      window.__qhMap = map;
    });
    await page.waitForTimeout(2500);
  }

  report.after[engine] = {};

  for (const z of ZOOMS) {
    if (engine === 'maplibre') {
      await page.evaluate(({ center, zoom }) => {
        window.__maplibreProto?.map?.jumpTo({ center, zoom });
      }, { center: CENTER, zoom: z });
    } else {
      await page.evaluate(({ center, zoom }) => {
        window.__qhMap?.setView([center[1], center[0]], zoom, { animate: false });
      }, { center: CENTER, zoom: z });
    }
    await waitReady(page, engine);
    await prep(page);

    const counts = await page.evaluate(({ engineName, slug, expectCenter }) => {
      if (engineName !== 'maplibre') {
        const map = window.__qhMap;
        const c = map?.getCenter?.();
        return {
          n: map ? 1 : -1,
          zoom: map?.getZoom?.() ?? null,
          center: c ? { lng: c.lng, lat: c.lat } : null,
          expectCenter
        };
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
      const c = map.getCenter();
      return {
        n: ids.size,
        zoom: map.getZoom(),
        center: { lng: c.lng, lat: c.lat },
        expectCenter,
        layers: layers.length
      };
    }, { engineName: engine, slug: TARGET.slug, expectCenter: CENTER });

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

let fail = false;
for (const z of ZOOMS) {
  const n = report.after.maplibre?.[`z${z}`]?.n ?? 0;
  if (n <= 0) {
    console.error('FAIL MapLibre Thủy Thanh z' + z, 'n=', n);
    fail = true;
  }
}
if (fail) process.exit(1);
