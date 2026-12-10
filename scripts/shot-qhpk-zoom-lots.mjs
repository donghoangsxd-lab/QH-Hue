#!/usr/bin/env node
/**
 * CB-124: quét zoom 12→20 + chụp MapLibre/Leaflet 3 QHCT pilot (Nam Giao, Hương Long, Vọng Cảnh).
 *   node scripts/shot-qhpk-zoom-lots.mjs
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

const ZOOMS = [12, 13, 14, 16, 17, 18, 19, 20];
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
    path.join(local, 'ms-playwright', 'chromium-1255', 'chrome-win64', 'chrome.exe'),
    path.join(local, 'ms-playwright', 'chromium-1148', 'chrome-win', 'chrome.exe')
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
      await new Promise((r) => setTimeout(r, 2500));
      try { window.__maplibreAxes?.applyLevelToGl?.('qhpk'); } catch { /* */ }
    }
  }, engine);
  if (engine === 'maplibre') {
    await page.waitForFunction(() => {
      const info = window.__maplibreProto?.paintInfo;
      const map = window.__maplibreProto?.map;
      return info?.isPlanVisible?.('qhpk_2000') !== false
        && info?.isPlanVisible?.('qhct_500') !== false
        && !!map?.getSource?.('plan-qhct-dan-nam-giao-va-vung-phu-can-a07164ce');
    }, { timeout: 90000 });
  } else {
    await page.waitForTimeout(2500);
    await page.evaluate(async () => {
      const { map } = await import('./js/mapEngine.js');
      window.__qhMap = map;
    });
    await page.waitForFunction(() => typeof window.__qhMap?.fitBounds === 'function', { timeout: 30000 });
  }
}

async function waitMapReady(page, engine, sourceIds = []) {
  if (engine === 'maplibre') {
    await page.evaluate(async (sids) => {
      const map = window.__maplibreProto?.map;
      if (!map) return;
      const waitIdle = () => new Promise((resolve) => {
        if (!map.isMoving?.() && !map.isZooming?.() && !map.isRotating?.()) {
          map.once('idle', resolve);
          setTimeout(resolve, 8000);
        } else {
          map.once('idle', resolve);
          setTimeout(resolve, 8000);
        }
      });
      await waitIdle();
      for (const sid of sids) {
        if (!map.getSource(sid)) continue;
        if (map.isSourceLoaded?.(sid)) continue;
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
      await waitIdle();
    }, sourceIds);
  } else {
    await page.waitForTimeout(1800);
  }
}

async function jumpZoom(page, engine, center, zoom, sourceIds) {
  if (engine === 'maplibre') {
    await page.evaluate(async ({ center, zoom }) => {
      const map = window.__maplibreProto?.map;
      if (!map) return;
      map.jumpTo({ center, zoom });
    }, { center, zoom });
    await waitMapReady(page, engine, sourceIds);
  } else {
    await page.evaluate(({ center, zoom }) => {
      const map = window.__qhMap;
      if (!map) return;
      map.setView([center[1], center[0]], zoom, { animate: false });
      map.fire('moveend');
    }, { center, zoom });
    await waitMapReady(page, engine, []);
  }
}

async function countLots(page, engine, slug) {
  return page.evaluate(({ engineName, slug: s }) => {
    if (engineName === 'maplibre') {
      const map = window.__maplibreProto?.map;
      if (!map) return { n: -1, zoom: null };
      const layers = (map.getStyle()?.layers || [])
        .map((l) => l.id)
        .filter((id) =>
          id.startsWith(`plan-${s}-`)
          || /plan-qhpk_2000-(solid|white|pat-|line)/.test(id)
          || /plan-qhct_500-(solid|white|pat-|line)/.test(id)
        );
      const feats = map.queryRenderedFeatures({ layers });
      const ids = new Set();
      const bySrc = {};
      for (const f of feats) {
        const ma = f.properties?.ma_do_an || f.properties?.s || '';
        if (ma !== s) continue;
        ids.add(String(f.properties?.id || f.properties?.i || f.id || ids.size));
        bySrc[f.source] = (bySrc[f.source] || 0) + 1;
      }
      return {
        n: ids.size,
        zoom: map.getZoom(),
        center: map.getCenter?.(),
        bridge: !!map.getSource(`plan-${s}`),
        qhctOn: !!window.__maplibreProto?.paintInfo?.isPlanVisible?.('qhct_500'),
        bySrc,
        layers: layers.length
      };
    }
    const map = window.__qhMap;
    return {
      n: map ? 1 : -1,
      zoom: map?.getZoom?.() ?? null,
      center: map ? { lng: map.getCenter().lng, lat: map.getCenter().lat } : null,
      bridge: null,
      layers: null
    };
  }, { engineName: engine, slug });
}

const report = { after: {}, shots: [] };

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
  await prep(page);
  await openQhpk(page, engine);

  for (const t of TARGETS) {
    const [w, s, e, n] = t.bbox;
    const center = [(w + e) / 2, (s + n) / 2];
    report.after[`${engine}:${t.id}`] = {};
    const sourceIds = [
      `plan-${t.slug}`,
      'plan-qhct_500',
      'plan-qhpk_2000'
    ];

    for (const z of ZOOMS) {
      await jumpZoom(page, engine, center, z, sourceIds);
      await prep(page);
      const counts = await countLots(page, engine, t.slug);
      report.after[`${engine}:${t.id}`][`z${z}`] = counts;
      const shotName = `${t.id}-${engine}-z${z}.png`;
      const buf = await page.screenshot({ type: 'png' });
      fs.writeFileSync(path.join(OUT, shotName), buf);
      cropCenter(buf, path.join(OUT, `${t.id}-${engine}-z${z}-crop.png`));
      report.shots.push(shotName);
      console.log(engine, t.id, 'z' + z, counts);
    }
  }
  await context.close();
}

fs.writeFileSync(path.join(OUT, 'zoom-scan.json'), JSON.stringify(report, null, 2));
await browser.close();
server.close();
console.log('wrote', OUT);

let fail = false;
for (const t of TARGETS) {
  for (const z of ZOOMS) {
    const n = report.after[`maplibre:${t.id}`]?.[`z${z}`]?.n ?? 0;
    if (n <= 0) {
      console.error('FAIL', t.id, 'z' + z, 'n=', n);
      fail = true;
    }
  }
}
if (fail) process.exit(1);
