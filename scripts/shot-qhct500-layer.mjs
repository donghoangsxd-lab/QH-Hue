#!/usr/bin/env node
/**
 * CB-136: chụp LF/ML cùng fitBounds — QHCT 1/500 (lô + ranh xanh).
 * Env: MERGED_OVERRIDE=artifacts/maplibre-merged-out/qhct_500.7aa5fc4935c6.pmtiles
 */
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { PNG } from 'pngjs';

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pub = path.join(root, 'public');
const OUT = path.join(root, 'docs', 'screenshots', 'qhct500-layer');
const GCS_HOST = 'storage.googleapis.com';
const GCS_BUCKET = 'hue-infra-data-us';
const PAD = { top: 48, bottom: 48, left: 48, right: 48 };
const PAD_LL = [48, 48];

const MERGED_OVERRIDE = process.env.MERGED_OVERRIDE
  ? path.resolve(process.env.MERGED_OVERRIDE)
  : path.join(root, 'artifacts', 'maplibre-merged-out', 'qhct_500.7aa5fc4935c6.pmtiles');

const FRAMES = [
  {
    id: 'city-z12',
    // Khung ~z12 phủ lõi TP (CITY_BOUNDS full chỉ ~z9 — dưới minzoom lô 11)
    bounds: [107.38, 16.28, 107.78, 16.60]
  },
  {
    id: 'thuy-thanh-z13',
    // ~16.455N 107.625E khu Thủy Thanh / An Vân Dương
    bounds: [107.58, 16.42, 107.67, 16.49]
  },
  {
    id: 'huong-long-z16',
    // Hương Long — khung chặt hơn để thấy màu TT16 + ranh xanh
    bounds: [107.548, 16.458, 107.568, 16.475]
  },
  {
    id: 'an-dong-z16',
    // An Đông — đồ án dày lô
    bounds: [107.592, 16.458, 107.612, 16.475]
  },
  {
    id: 'phu-my-an-z17',
    // Phú Mỹ An — zoom gần (ML ≈ LF−1 cùng fitBounds)
    bounds: [107.568, 16.448, 107.582, 16.460]
  },
  {
    id: 'thanh-thuy-z17',
    // Thanh Thủy
    bounds: [107.618, 16.448, 107.632, 16.460]
  }
];

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.geojson': 'application/geo+json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.webmanifest': 'application/manifest+json',
  '.woff2': 'font/woff2',
  '.pmtiles': 'application/octet-stream',
  '.pbf': 'application/x-protobuf'
};

function stubApi(res, url) {
  const empty = JSON.stringify({});
  const list = JSON.stringify({ projects: [], wards: [], items: [], features: [] });
  const body = /getProjectIndex|getWardStats|getAdjustments|getNoxh|getLayerDecisions|getSoTay/.test(url.search)
    ? list
    : empty;
  res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(body);
}

function sendLocalFile(req, res, file, type) {
  const stat = fs.statSync(file);
  const range = req.headers.range;
  if (range && /\.pmtiles$/i.test(file)) {
    const m = /^bytes=(\d+)-(\d*)$/i.exec(range);
    if (m) {
      const start = Number(m[1]);
      const end = m[2] ? Number(m[2]) : Math.min(stat.size - 1, start + 16383);
      res.writeHead(206, {
        'content-type': type,
        'content-length': String(end - start + 1),
        'content-range': `bytes ${start}-${end}/${stat.size}`,
        'accept-ranges': 'bytes',
        'cache-control': 'no-store'
      });
      fs.createReadStream(file, { start, end }).pipe(res);
      return;
    }
  }
  res.writeHead(200, {
    'content-type': type,
    'content-length': String(stat.size),
    'accept-ranges': 'bytes',
    'cache-control': 'no-store'
  });
  fs.createReadStream(file).pipe(res);
}

function proxyGcs(req, res, objectPath) {
  if (/\{|\}/.test(objectPath) || /\/glyphs\//i.test(objectPath)) {
    res.writeHead(204);
    res.end();
    return;
  }
  const enc = objectPath.split('/').map((p) => encodeURIComponent(p)).join('/');
  const opts = {
    hostname: GCS_HOST,
    path: `/${GCS_BUCKET}/${enc}`,
    method: 'GET',
    headers: {}
  };
  if (req.headers.range) opts.headers.range = req.headers.range;
  const up = https.request(opts, (upRes) => {
    const headers = {
      'content-type': upRes.headers['content-type'] || 'application/octet-stream',
      'accept-ranges': upRes.headers['accept-ranges'] || 'bytes',
      'cache-control': 'no-store'
    };
    if (upRes.headers['content-length']) headers['content-length'] = upRes.headers['content-length'];
    if (upRes.headers['content-range']) headers['content-range'] = upRes.headers['content-range'];
    res.writeHead(upRes.statusCode || 502, headers);
    upRes.pipe(res);
  });
  up.on('error', () => {
    res.writeHead(502);
    res.end('gcs proxy error');
  });
  up.end();
}

function resolveOverride(urlPath) {
  if (!MERGED_OVERRIDE || !fs.existsSync(MERGED_OVERRIDE)) return null;
  if (!/\/gcs\/maplibre\/qhct_500\.[a-f0-9]+\.pmtiles$/i.test(urlPath)) return null;
  return MERGED_OVERRIDE;
}

function startServer() {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    if (url.pathname.startsWith('/api/')) {
      stubApi(res, url);
      return;
    }
    if (url.pathname.startsWith('/gcs/')) {
      const objectPath = decodeURIComponent(url.pathname.slice('/gcs/'.length));
      const override = resolveOverride(url.pathname);
      if (override) {
        sendLocalFile(req, res, override, 'application/octet-stream');
        return;
      }
      proxyGcs(req, res, objectPath);
      return;
    }
    let rel = decodeURIComponent(url.pathname);
    if (rel === '/') rel = '/index.html';
    const file = path.join(pub, rel.replace(/^\//, ''));
    if (!file.startsWith(pub) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      res.writeHead(404);
      res.end('missing');
      return;
    }
    const ext = path.extname(file).toLowerCase();
    sendLocalFile(req, res, file, TYPES[ext] || 'application/octet-stream');
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}

function findChrome() {
  const local = process.env.LOCALAPPDATA || '';
  for (const c of [
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    path.join(local, 'ms-playwright', 'chromium-1255', 'chrome-win64', 'chrome.exe'),
    path.join(local, 'ms-playwright', 'chromium-1148', 'chrome-win', 'chrome.exe')
  ]) {
    if (c && fs.existsSync(c)) return c;
  }
  return null;
}

function cropCenter(pngBuf, outPath, frac = 0.42) {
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

async function openQhct(page, engine) {
  if (engine === 'maplibre') {
    await page.waitForFunction(() => !!window.__maplibreAxes?.applyLevelToGl, { timeout: 120000 });
  }
  await page.evaluate(async (engineName) => {
    try { window.__maplibreShowAxis?.('quyhoach'); } catch { /* */ }
    try { window.showAxis?.('quyhoach'); } catch { /* */ }
    const { setLevel } = await import('./js/mapLevel.js');
    setLevel('qhct', { keepView: true });
    const sel = document.getElementById('qhLevelSelect');
    if (sel) {
      sel.value = 'qhct';
      sel.dispatchEvent(new Event('change', { bubbles: true }));
    }
    document.querySelector('[data-level="qhct"]')?.click();
    if (engineName === 'maplibre') {
      try { window.__maplibreAxes?.applyLevelToGl?.('qhct'); } catch { /* */ }
      await new Promise((r) => setTimeout(r, 4000));
      try {
        await window.__maplibreAxes?.ensureQhctCatalogRanh?.(true);
      } catch {
        try {
          const al = await import('./js/maplibre/axisLayers.js');
          await al.ensureQhctCatalogRanh?.(true);
        } catch { /* */ }
      }
      const info = window.__maplibreProto?.paintInfo;
      info?.setPlanVisible?.('qhct_500', true);
      info?.setPlanVisible?.('qhc_10000', false);
      info?.setPlanVisible?.('qhpk_2000', false);
      info?.styleRanhForCap?.('qhct');
      // Tắt vision QHC25 nếu còn đè.
      try { document.getElementById('chk_qhc25')?.click?.(); } catch { /* */ }
      const chk = document.getElementById('chk_qhc25');
      if (chk?.checked) {
        chk.checked = false;
        chk.dispatchEvent(new Event('change', { bubbles: true }));
      }
    }
  }, engine);
  if (engine === 'maplibre') {
    await page.waitForFunction(() => {
      const sel = document.getElementById('qhLevelSelect');
      return sel?.value === 'qhct' || document.querySelector('.level-pick-btn[data-level="qhct"].active');
    }, { timeout: 30000 }).catch(() => {});
    await page.waitForFunction(() => !!window.__maplibreProto?.map?.getSource?.('plan-qhct_500'), {
      timeout: 90000
    });
    await page.waitForTimeout(2000);
  } else {
    await page.waitForTimeout(2500);
    await page.evaluate(async () => {
      const { map } = await import('./js/mapEngine.js');
      window.__qhMap = map;
    });
    await page.waitForFunction(() => typeof window.__qhMap?.fitBounds === 'function', { timeout: 30000 });
  }
}

async function fitFrame(page, bounds, engine) {
  const [w, s, e, n] = bounds;
  if (engine === 'maplibre') {
    await page.evaluate(async ({ w, s, e, n, pad }) => {
      const map = window.__maplibreProto?.map;
      const info = window.__maplibreProto?.paintInfo;
      if (!map) return;
      info?.setPlanVisible?.('qhct_500', true);
      info?.setPlanVisible?.('ranh_do_an', true);
      info?.styleRanhForCap?.('qhct');
      // Không gọi applyLevelToGl ở đây — nó fitCity và ghi đè khung chụp.
      const fit = () => map.fitBounds([[w, s], [e, n]], { padding: pad, duration: 0 });
      await new Promise((resolve) => {
        map.once('idle', resolve);
        fit();
        setTimeout(resolve, 8000);
      });
      // Fit lại sau idle (tránh camera bị axis/boot kéo về CITY_BOUNDS).
      await new Promise((resolve) => {
        map.once('idle', resolve);
        fit();
        setTimeout(resolve, 6000);
      });
      // Header qhct_500 minZoom 11 — nếu fitBounds (padding) rơi dưới 11 thì nhảy lên 11 cùng tâm.
      if ((map.getZoom() || 0) < 11.05) {
        await new Promise((resolve) => {
          map.once('idle', resolve);
          map.jumpTo({ center: map.getCenter(), zoom: 11.1 });
          setTimeout(resolve, 5000);
        });
      }
    }, { w, s, e, n, pad: PAD });
  } else {
    await page.evaluate(({ w, s, e, n, pad }) => {
      const map = window.__qhMap;
      const L = window.L;
      if (!map || !L) throw new Error('no leaflet');
      map.fitBounds(L.latLngBounds([s, w], [n, e]), { padding: pad, animate: false });
      map.fire('moveend');
    }, { w, s, e, n, pad: PAD_LL });
    await page.waitForTimeout(3500);
  }
  await page.waitForTimeout(1200);
}

fs.mkdirSync(OUT, { recursive: true });
if (!fs.existsSync(MERGED_OVERRIDE)) {
  console.error('Thiếu MERGED_OVERRIDE', MERGED_OVERRIDE);
  process.exit(1);
}

const server = await startServer();
const { port } = server.address();
const base = `http://127.0.0.1:${port}`;
const { chromium } = require('playwright-core');
const browser = await chromium.launch({
  headless: true,
  executablePath: findChrome() || undefined,
  args: ['--use-gl=angle', '--enable-webgl', '--ignore-gpu-blocklist', '--no-sandbox']
});

const report = {
  mergedOverride: MERGED_OVERRIDE,
  frames: [],
  note: 'Cùng fitBounds + padding; không so theo số zoom.'
};

for (const engine of ['maplibre', 'leaflet']) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const q = engine === 'maplibre' ? 'engine=maplibre&intro=0' : 'engine=leaflet&intro=0';
  await page.goto(`${base}/?${q}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  if (engine === 'maplibre') {
    await page.waitForFunction(() => !!window.__maplibreProto?.map, { timeout: 120000 });
  } else {
    await page.waitForFunction(() => !!(window.map || window.L), { timeout: 120000 });
    await page.waitForTimeout(2500);
  }
  await prep(page);
  await openQhct(page, engine);

  for (const frame of FRAMES) {
    await fitFrame(page, frame.bounds, engine);
    const shot = await page.locator('#map').screenshot({ type: 'png' });
    const full = path.join(OUT, `${frame.id}-${engine}.png`);
    const crop = path.join(OUT, `${frame.id}-${engine}-crop.png`);
    fs.writeFileSync(full, shot);
    cropCenter(shot, crop, frame.id === 'city-z12' ? 0.35 : 0.42);
    let meta = null;
    if (engine === 'maplibre') {
      meta = await page.evaluate(() => {
        const map = window.__maplibreProto?.map;
        if (!map) return null;
        const layers = (map.getStyle()?.layers || [])
          .map((l) => l.id)
          .filter((id) => /plan-qhct_500-(solid|white|pat-)/.test(id));
        const feats = layers.length ? map.queryRenderedFeatures({ layers }) : [];
        const schemes = new Set();
        for (const f of feats) {
          const ma = f.properties?.ma_do_an || f.properties?.s;
          if (ma) schemes.add(String(ma));
        }
        return {
          zoom: map.getZoom(),
          center: map.getCenter(),
          lotFeatures: feats.length,
          schemes: schemes.size
        };
      });
    } else {
      meta = await page.evaluate(() => {
        const map = window.__qhMap;
        if (!map) return null;
        return { zoom: map.getZoom?.(), center: map.getCenter?.() };
      });
    }
    report.frames.push({
      id: frame.id,
      engine,
      file: path.basename(full),
      crop: path.basename(crop),
      bounds: frame.bounds,
      meta
    });
    console.log('shot', frame.id, engine, meta);
  }
  await page.close();
}

fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify(report, null, 2));
await browser.close();
server.close();
console.log('shots ->', OUT);
