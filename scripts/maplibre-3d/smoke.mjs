#!/usr/bin/env node
/**
 * Smoke STEP 8: gắn initBuildings3D lên ?engine=maplibre (không sửa boot.js).
 * Chụp 2 ảnh 3D nghiêng + đo đủ màu 3D on/off + (tuỳ chọn) soak heap 5 phút.
 *
 *   node scripts/maplibre-3d/unit.mjs
 *   node scripts/maplibre-3d/smoke.mjs
 *   SOAK_MS=300000 node scripts/maplibre-3d/smoke.mjs
 *
 * Tile local (không commit): ~/qh-maplibre-upload/layers/buildings3d.b6d15ee6bd39.pmtiles
 * hoặc BUILDINGS3D_PMTILES=đường/tới/file.pmtiles
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { PNG } from 'pngjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '../..');
const pub = path.join(root, 'public');
const OUT = path.join(root, 'docs', 'screenshots', 'maplibre-step8');
fs.mkdirSync(OUT, { recursive: true });

const TAKE_SHOT = process.env.BLDG3D_SHOT !== '0';
const SOAK_MS = Math.max(0, Number(process.env.SOAK_MS || process.env.PARITY_SOAK_MS || 0) || 0);
const HASH = 'b6d15ee6bd39';
const MANIFEST_KEY = `maplibre/buildings3d.${HASH}.pmtiles`;
const TILE_URL_PATH = `/data/${MANIFEST_KEY}`;
/** boot.js maxPitch=60 — không chụp pitch > 58. */
const SHOT_A = { center: [107.5790, 16.4678], zoom: 16.2, pitch: 55, bearing: -28, file: 'hue-center-pitch58.png' };
const SHOT_B = { center: [107.5845, 16.4635], zoom: 16.3, pitch: 58, bearing: 42, file: 'hue-center-pitch62-bear42.png' };

function findTileFile() {
  const candidates = [
    process.env.BUILDINGS3D_PMTILES,
    path.join(os.homedir(), 'qh-maplibre-upload', 'layers', `buildings3d.${HASH}.pmtiles`),
    path.join(pub, 'data', 'maplibre', `buildings3d.${HASH}.pmtiles`)
  ].filter(Boolean);
  for (const c of candidates) {
    if (c && fs.existsSync(c) && fs.statSync(c).isFile()) return c;
  }
  return null;
}

const tileFile = findTileFile();
if (!tileFile) {
  console.error('Thiếu file PMTiles local. Đặt BUILDINGS3D_PMTILES hoặc ~/qh-maplibre-upload/layers/buildings3d.*.pmtiles');
  process.exit(2);
}
console.log('tile', tileFile, `(${(fs.statSync(tileFile).size / 1e6).toFixed(1)} MB)`);

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.geojson': 'application/geo+json',
  '.pbf': 'application/x-protobuf',
  '.pmtiles': 'application/octet-stream',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.wasm': 'application/wasm'
};

function sendFile(res, file, type, req) {
  const stat = fs.statSync(file);
  const range = req.headers.range;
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
  res.writeHead(200, {
    'content-type': type,
    'content-length': String(stat.size),
    'accept-ranges': 'bytes'
  });
  fs.createReadStream(file).pipe(res);
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1');
  // Stub API; /gcs chỉ stub JSON — basemap Google tải trực tiếp (không qua /gcs).
  if (url.pathname.startsWith('/api/')) {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end('{}');
    return;
  }
  if (url.pathname.startsWith('/gcs/')) {
    // Proxy nhẹ sang production cho asset tĩnh nếu cần; không ghi / không upload.
    const upstream = `https://qh-hue.donghoangsxd.workers.dev${url.pathname}${url.search}`;
    fetch(upstream)
      .then(async (r) => {
        const buf = Buffer.from(await r.arrayBuffer());
        res.writeHead(r.status, {
          'content-type': r.headers.get('content-type') || 'application/octet-stream',
          'content-length': String(buf.length),
          'cache-control': 'no-store'
        });
        res.end(buf);
      })
      .catch(() => {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end('{}');
      });
    return;
  }
  if (url.pathname === TILE_URL_PATH || url.pathname === decodeURIComponent(TILE_URL_PATH)) {
    sendFile(res, tileFile, 'application/octet-stream', req);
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
  sendFile(res, file, type, req);
});

await new Promise((r) => server.listen(0, '127.0.0.1', r));
const port = server.address().port;
const base = `http://127.0.0.1:${port}`;

function findChrome() {
  const local = process.env.LOCALAPPDATA || '';
  const candidates = [
    process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
    process.env.CHROME_PATH,
    path.join(local, 'ms-playwright', 'chromium-1148', 'chrome-win', 'chrome.exe'),
    path.join(local, 'ms-playwright', 'chromium-1169', 'chrome-win', 'chrome.exe'),
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'
  ].filter(Boolean);
  for (const c of candidates) {
    if (c && fs.existsSync(c)) return c;
  }
  return null;
}

const { chromium } = await import('playwright-core');
const exe = findChrome();
const browser = await chromium.launch({
  headless: true,
  executablePath: exe || undefined,
  args: [
    '--use-gl=angle',
    '--enable-webgl',
    '--ignore-gpu-blocklist',
    '--js-flags=--expose-gc'
  ]
});
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
const pageErrors = [];
const consoleErrors = [];
page.on('pageerror', (e) => pageErrors.push(e.message));
page.on('console', (msg) => {
  if (msg.type() === 'error') consoleErrors.push(msg.text());
});

await page.goto(`${base}/?engine=maplibre&ll=16.4678,107.5790,16`, {
  waitUntil: 'load',
  timeout: 120000
});

// Chờ CSS app (tránh chụp HTML thô khi stylesheet chưa áp).
await page.waitForFunction(() => {
  const sheets = [...document.styleSheets];
  const hasApp = sheets.some((s) => {
    try { return (s.href || '').includes('style.css'); } catch { return false; }
  });
  if (!hasApp) return false;
  const probe = document.querySelector('#btnOverview, #layerTools, #sidePanel, .maplibregl-ctrl');
  if (!probe) return true;
  const cs = getComputedStyle(probe);
  return cs && cs.display !== 'none' && (cs.fontSize || '').length > 0;
}, null, { timeout: 60000 });

await page.waitForFunction(() => window.__maplibreProto?.map, null, { timeout: 90000 });
await page.waitForTimeout(800);

async function closeIntro() {
  await page.evaluate(() => {
    document.getElementById('btnCloseOverview')?.click();
    document.querySelector('#overviewModal .ov-close')?.click();
    document.getElementById('btnOverview')?.setAttribute('aria-expanded', 'false');
    for (const id of ['overviewModal', 'overviewPanel', 'overviewBackdrop']) {
      const ov = document.getElementById(id);
      if (!ov) continue;
      ov.classList.add('hidden');
      ov.classList.remove('is-open', 'open', 'overview-open', 'ov-open');
      ov.style.display = 'none';
      ov.setAttribute('hidden', '');
      ov.hidden = true;
    }
    document.body.classList.remove('overview-open', 'ov-open');
  });
}
await closeIntro();

const bootPaint = await page.evaluate(() => window.__maplibreMetrics?.afterLoad || null);
console.log('boot paint (badge)', JSON.stringify(bootPaint));

const canvasesBefore = await page.evaluate(
  () => document.querySelectorAll('.maplibregl-canvas, .mapboxgl-canvas').length
);

/** Chờ idle có trần — pitch cao / tile vệ tinh xa có thể không bao giờ idle. */
async function waitIdlePage(timeoutMs = 12000) {
  return page.evaluate(async (ms) => {
    const map = window.__maplibreProto?.map;
    if (!map) return false;
    return new Promise((resolve) => {
      let done = false;
      const finish = (v) => { if (done) return; done = true; resolve(v); };
      const t = setTimeout(() => finish(false), ms);
      map.once('idle', () => { clearTimeout(t); finish(true); });
      try { map.triggerRepaint?.(); } catch { /* */ }
    });
  }, timeoutMs);
}

/** Đo idle tại cùng khung nhìn — trước/sau khi bật 3D. */
async function measureIdleMs(label) {
  return page.evaluate(async (lab) => {
    const map = window.__maplibreProto?.map;
    if (!map) return { label: lab, ms: null, ok: false };
    const t0 = performance.now();
    const ok = await new Promise((resolve) => {
      let done = false;
      const finish = (v) => { if (done) return; done = true; resolve(v); };
      const t = setTimeout(() => finish(false), 12000);
      map.once('idle', () => { clearTimeout(t); finish(true); });
      map.triggerRepaint?.();
    });
    return { label: lab, ms: Math.round(performance.now() - t0), ok };
  }, label);
}

// Gắn module nhưng chưa show — đo nền quy hoạch không 3D.
const prepare = await page.evaluate(async ({ key, hash, tilePath }) => {
  const map = window.__maplibreProto?.map;
  if (!map) return { ok: false, err: 'no map' };
  let deckTouched = false;
  try { if (window.deck) deckTouched = true; } catch { /* */ }

  const mod = await import('./js/maplibre/buildings3d/index.js');
  const manifest = {
    files: { [key]: hash },
    layers: {
      buildings3d: { key, hash, minzoom: 15, maxzoom: 16, sourceLayers: ['bldg', 'parts', 'thieu'], promoteId: 'id' }
    }
  };
  const api = mod.initBuildings3D(map, {
    manifest,
    url: tilePath,
    exposeGlobal: true,
    opacity: 0.92,
    deferUntilIdle: false,
    atmosphere: true
  });
  if (!api.enabled) return { ok: false, err: api.reason || 'disabled', deckTouched };

  map.jumpTo({
    center: [107.5790, 16.4678],
    zoom: 16.2,
    pitch: 55,
    bearing: -28
  });
  try { map.setMaxTileCacheSize?.(48); } catch { /* */ }
  await new Promise((r) => {
    const t = setTimeout(() => r(false), 12000);
    map.once('idle', () => { clearTimeout(t); r(true); });
  });
  return { ok: true, deckTouched, enabled: api.enabled };
}, { key: MANIFEST_KEY, hash: HASH, tilePath: TILE_URL_PATH });

assert.equal(prepare.ok, true, prepare.err || 'prepare failed');
assert.equal(prepare.deckTouched, false, 'không dùng deck.gl trên MapLibre');

const paintOff = await measureIdleMs('planning-3d-off');
console.log('paint 3D off', JSON.stringify(paintOff));

const attach = await page.evaluate(async () => {
  const map = window.__maplibreProto?.map;
  const api = window.__maplibreBuildings3d?.api;
  if (!api) return { ok: false, err: 'no api' };
  api.show();
  const waitIdle = (ms = 12000) => new Promise((r) => {
    const t = setTimeout(() => r(false), ms);
    map.once('idle', () => { clearTimeout(t); r(true); });
    try { map.triggerRepaint?.(); } catch { /* */ }
  });
  await waitIdle();
  await new Promise((r) => setTimeout(r, 400));
  await waitIdle();

  const layers = (api.getLayerIds?.() || []).map((id) => {
    const l = map.getStyle()?.layers?.find((x) => x.id === id);
    return { id, type: l?.type || null, vis: map.getLayoutProperty(id, 'visibility') };
  });
  const feats = map.queryRenderedFeatures({ layers: api.getLayerIds() });
  const colorSample = feats.slice(0, 40).map((f) => ({
    c: f.properties?.c,
    fc: f.properties?.fc,
    tang: f.properties?.tang
  }));
  return {
    ok: true,
    enabled: api.enabled,
    layers,
    featureCount: feats.length,
    webglMaps: api.webglMapCount?.() ?? null,
    pitch: map.getPitch(),
    bearing: map.getBearing(),
    zoom: map.getZoom(),
    colorSample
  };
});

console.log('attach', JSON.stringify({ ...attach, colorSample: attach.colorSample?.slice(0, 5) }));
assert.equal(attach.ok, true, attach.err || 'attach failed');
assert.ok(attach.layers?.every((l) => l.type === 'fill-extrusion'), 'layers must be fill-extrusion');
assert.ok(attach.pitch >= 45, 'pitch for 3D view');

const paintOn = await measureIdleMs('planning-3d-on');
console.log('paint 3D on', JSON.stringify(paintOn));

const canvasesAfter = await page.evaluate(
  () => document.querySelectorAll('.maplibregl-canvas, .mapboxgl-canvas').length
);
assert.equal(canvasesAfter, canvasesBefore, 'không tạo thêm map/canvas WebGL');
console.log('webgl canvases', canvasesBefore, '→', canvasesAfter);

const popup = await page.evaluate(async () => {
  const map = window.__maplibreProto?.map;
  const canvas = map?.getCanvas?.();
  if (canvas) {
    const r = canvas.getBoundingClientRect();
    const x = r.left + r.width / 2;
    const y = r.top + r.height * 0.55;
    const el = document.elementFromPoint(x, y) || canvas;
    el.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: x, clientY: y }));
    try {
      const pt = map.project(map.getCenter());
      const feats = map.queryRenderedFeatures(pt, {
        layers: window.__maplibreBuildings3d?.api?.getLayerIds?.() || []
      });
      if (feats[0]) {
        map.fire('click', { lngLat: map.getCenter(), point: pt, originalEvent: { stopPropagation() {} } });
      }
    } catch { /* */ }
  }
  await new Promise((r) => setTimeout(r, 400));
  const host = document.getElementById('maplibreBldgPopup');
  return {
    visible: !!(host && getComputedStyle(host).display !== 'none'),
    htmlLen: host?.innerHTML?.length || 0
  };
});
console.log('popup', JSON.stringify(popup));

async function captureMapPng(filePath) {
  await closeIntro();
  await waitIdlePage(10000);
  await page.waitForTimeout(500);
  await page.evaluate(async () => {
    const map = window.__maplibreProto?.map;
    map?.triggerRepaint?.();
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  });
  const client = await page.context().newCDPSession(page);
  const { data } = await client.send('Page.captureScreenshot', {
    format: 'png',
    fromSurface: true,
    captureBeyondViewport: false
  });
  await client.detach().catch(() => {});
  const buf = Buffer.from(data, 'base64');
  fs.writeFileSync(filePath, buf);
  return buf;
}

/** Tỷ lệ pixel gần trắng ở dải giữa-trên (địa hình nghiêng, không phải bầu trời). */
function whiteRatioBand(pngBuf, { y0 = 0.18, y1 = 0.45 } = {}) {
  const png = PNG.sync.read(pngBuf);
  const { width: w, height: h, data } = png;
  const row0 = Math.floor(h * y0);
  const row1 = Math.floor(h * y1);
  let n = 0;
  let white = 0;
  for (let y = row0; y < row1; y++) {
    for (let x = Math.floor(w * 0.15); x < Math.floor(w * 0.85); x++) {
      const i = (w * y + x) << 2;
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      n += 1;
      if (r > 245 && g > 245 && b > 245) white += 1;
    }
  }
  return n ? white / n : 1;
}

async function cssHealth() {
  return page.evaluate(() => {
    const styleHref = [...document.styleSheets].some((s) => {
      try { return (s.href || '').includes('style.css'); } catch { return false; }
    });
    const btn = document.querySelector('#btnOverview');
    const cs = btn ? getComputedStyle(btn) : null;
    return {
      styleHref,
      overviewClosed: !document.body.classList.contains('overview-open'),
      btnFont: cs?.fontFamily || null,
      btnDisplay: cs?.display || null
    };
  });
}

const paintMetrics = {
  bootAfterLoad: bootPaint,
  before: paintOff,
  after3d: paintOn,
  deltaMs: (paintOn?.ms != null && paintOff?.ms != null) ? paintOn.ms - paintOff.ms : null
};

if (TAKE_SHOT) {
  // Đóng thẻ nhà / lô còn mở từ bước click thử — ảnh sạch hơn.
  await page.evaluate(() => {
    const host = document.getElementById('maplibreBldgPopup');
    if (host) { host.style.display = 'none'; host.innerHTML = ''; }
    document.getElementById('lotPopup')?.remove();
    document.querySelectorAll('.land-popup, .lp-card').forEach((el) => {
      if (el.id === 'maplibreBldgPopup') return;
      try { el.style.display = 'none'; } catch { /* */ }
    });
  });
  // Giảm tải GPU: ẩn fill/line quy hoạch, giữ raster + extrusion.
  await page.evaluate(() => {
    const map = window.__maplibreProto?.map;
    if (!map?.getStyle) return;
    for (const l of map.getStyle().layers || []) {
      if (/maplibre-bldg/.test(l.id)) continue;
      if (l.type === 'background' || l.type === 'raster') continue;
      if (l.type === 'fill' || l.type === 'fill-extrusion' || l.type === 'line' || /pat|solid|white/.test(l.id)) {
        try { map.setLayoutProperty(l.id, 'visibility', 'none'); } catch { /* */ }
      }
    }
  });

  for (const shot of [SHOT_A, SHOT_B]) {
    await closeIntro();
    await page.evaluate(async (cam) => {
      const map = window.__maplibreProto.map;
      map.jumpTo({
        center: cam.center,
        zoom: cam.zoom,
        pitch: cam.pitch,
        bearing: cam.bearing
      });
      map.triggerRepaint();
      await new Promise((r) => {
        const t = setTimeout(() => r(false), 12000);
        map.once('idle', () => { clearTimeout(t); r(true); });
      });
    }, shot);
    // Cho tile vệ tinh xa thêm thời gian trước khi chụp (không chờ idle vô hạn).
    await page.waitForTimeout(2500);
    await waitIdlePage(8000);
    const out = path.join(OUT, shot.file);
    const buf = await captureMapPng(out);
    const white = whiteRatioBand(buf);
    const health = await cssHealth();
    console.log('shot', out, fs.statSync(out).size, 'whiteBand=', white.toFixed(3), 'css=', JSON.stringify(health));
    assert.ok(health.styleHref, 'CSS style.css phải đã nạp khi chụp');
    assert.ok(health.overviewClosed, 'phải đóng Giới thiệu trước khi chụp');
    // Dải địa hình nghiêng không được phần lớn trắng (tile nền thiếu).
    assert.ok(white < 0.45, `${shot.file}: nền vệ tinh thiếu (whiteRatio=${white.toFixed(3)})`);
  }
}

const heapSamples = [];
async function sampleHeap(label) {
  const h = await page.evaluate(() => {
    try { if (typeof gc === 'function') gc(); } catch { /* */ }
    const m = performance.memory;
    return m
      ? { usedMB: Math.round(m.usedJSHeapSize / 1048576), totalMB: Math.round(m.totalJSHeapSize / 1048576) }
      : null;
  });
  heapSamples.push({ t: Date.now(), label, ...h });
  console.log('heap', label, JSON.stringify(h));
  return h;
}

await sampleHeap('start');

let soakGrowthPct = null;
if (SOAK_MS > 0) {
  const t0 = Date.now();
  const centers = [
    [107.5790, 16.4678],
    [107.5845, 16.4635],
    [107.5750, 16.4700],
    [107.5880, 16.4610]
  ];
  let i = 0;
  while (Date.now() - t0 < SOAK_MS) {
    await page.evaluate(async ({ c, i }) => {
      const map = window.__maplibreProto.map;
      map.easeTo({
        center: c,
        zoom: 15.8 + (i % 3) * 0.3,
        pitch: 50 + (i % 4) * 2,
        bearing: (i * 37) % 360,
        duration: 400
      });
      await new Promise((r) => setTimeout(r, 500));
    }, { c: centers[i % centers.length], i });
    i += 1;
    if (i % 8 === 0) await sampleHeap(`soak-${i}`);
  }
  await sampleHeap('end');
  const start = heapSamples.find((s) => s.label === 'start');
  const end = heapSamples.find((s) => s.label === 'end');
  const mids = heapSamples.filter((s) => /^soak-/.test(s.label) && s.usedMB != null);
  // Phút 2→5: lấy mẫu gần 40% và cuối (≤ 20% theo yêu cầu).
  const mid = mids[Math.floor(mids.length * 0.4)] || mids[0];
  if (start?.usedMB != null && end?.usedMB != null) {
    console.log('heap start→end MB', start.usedMB, '→', end.usedMB, `(Δ ${end.usedMB - start.usedMB})`);
  }
  if (mid?.usedMB != null && end?.usedMB != null) {
    const growth = end.usedMB - mid.usedMB;
    const pct = mid.usedMB > 0 ? growth / mid.usedMB : 0;
    soakGrowthPct = Math.round(pct * 1000) / 10;
    console.log('heap mid→end MB', mid.usedMB, '→', end.usedMB, `(Δ ${growth}, ${(pct * 100).toFixed(1)}%)`);
    assert.ok(
      pct <= 0.20 || growth <= 0,
      `heap mid→end tăng >20%: ${mid.usedMB}→${end.usedMB}`
    );
  }
}

const report = {
  attach,
  canvasesBefore,
  canvasesAfter,
  popup,
  paintMetrics,
  pageErrors: pageErrors.slice(0, 20),
  consoleErrors: consoleErrors.filter((t) => !/favicon|404|GSI_LOGGER|origin is not allowed/i.test(t)).slice(0, 20),
  heapSamples,
  soakMs: SOAK_MS,
  soakGrowthPct,
  tile: path.basename(tileFile),
  notes: {
    colorAttr: 'fc (không c — c là phân vị GBA cũ)',
    bootPaintNote: 'Badge «màu sau load» đo lớp quy hoạch lúc boot, trước khi gắn 3D',
    maxPitchBoot: 60,
    shotsPitch: [SHOT_A.pitch, SHOT_B.pitch]
  }
};
fs.writeFileSync(path.join(OUT, 'smoke-report.json'), `${JSON.stringify(report, null, 2)}\n`);

const silentOk = await page.evaluate(async () => {
  const map = window.__maplibreProto.map;
  const mod = await import('./js/maplibre/buildings3d/index.js');
  const before = console.error;
  let errCalls = 0;
  console.error = (...a) => { errCalls += 1; before.apply(console, a); };
  const api = mod.initBuildings3D(map, { manifest: { files: {} } });
  console.error = before;
  api.show();
  return { enabled: api.enabled, errCalls };
});
assert.equal(silentOk.enabled, false);
assert.equal(silentOk.errCalls, 0, 'thiếu manifest không được console.error');

assert.equal(pageErrors.length, 0, `pageerror: ${pageErrors.join(' | ')}`);

await browser.close();
server.close();
console.log('maplibre-3d smoke: OK');
console.log('paintMetrics', JSON.stringify(paintMetrics));
console.log('parity case: fill-extrusion-3d');
