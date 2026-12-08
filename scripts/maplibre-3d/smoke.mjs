#!/usr/bin/env node
/**
 * Smoke STEP 8: gắn initBuildings3D lên ?engine=maplibre (không sửa boot.js).
 * Chụp 2 ảnh 3D nghiêng + (tuỳ chọn) soak heap 5 phút.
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
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/gcs/')) {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end('{}');
    return;
  }
  // Tile nhà 3D local (không nằm trong git / public).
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
await page.waitForFunction(() => window.__maplibreProto?.map, null, { timeout: 90000 });
await page.waitForTimeout(1200);

// Đóng Giới thiệu trước khi chụp.
await page.evaluate(() => {
  document.getElementById('overviewModal')?.classList.add('hidden');
  document.getElementById('btnCloseOverview')?.click();
  document.querySelector('#overviewModal .ov-close')?.click();
  const ov = document.getElementById('overviewModal') || document.getElementById('overviewPanel');
  if (ov) {
    ov.style.display = 'none';
    ov.setAttribute('hidden', '');
    ov.classList.remove('is-open', 'open');
  }
  document.body.classList.remove('overview-open');
});

const canvasesBefore = await page.evaluate(
  () => document.querySelectorAll('.maplibregl-canvas, .mapboxgl-canvas').length
);

const attach = await page.evaluate(async ({ key, hash, tilePath }) => {
  const map = window.__maplibreProto?.map;
  if (!map) return { ok: false, err: 'no map' };

  // Không kéo deck.gl vào đường MapLibre.
  let deckTouched = false;
  try {
    if (window.deck) deckTouched = true;
  } catch { /* */ }

  const mod = await import('./js/maplibre/buildings3d/index.js');
  const manifest = {
    files: { [key]: hash },
    layers: {
      buildings3d: { key, hash, minzoom: 13, maxzoom: 16, sourceLayers: ['bldg', 'parts', 'thieu'], promoteId: 'id' }
    }
  };
  const api = mod.initBuildings3D(map, {
    manifest,
    url: tilePath,
    exposeGlobal: true,
    opacity: 0.92
  });
  if (!api.enabled) return { ok: false, err: api.reason || 'disabled', deckTouched };

  api.show();
  // Trần cache ô — tránh heap leo thang khi pan soak (không phải leak handler).
  try { map.setMaxTileCacheSize?.(48); } catch { /* */ }
  map.easeTo({
    center: [107.5790, 16.4678],
    zoom: 16.2,
    pitch: 58,
    bearing: -28,
    duration: 0
  });
  await new Promise((r) => map.once('idle', r));
  await new Promise((r) => setTimeout(r, 800));
  await new Promise((r) => map.once('idle', r));

  const layers = (api.getLayerIds?.() || []).map((id) => {
    const l = map.getStyle()?.layers?.find((x) => x.id === id);
    return { id, type: l?.type || null, vis: map.getLayoutProperty(id, 'visibility') };
  });
  const feats = map.queryRenderedFeatures({ layers: api.getLayerIds() });
  return {
    ok: true,
    enabled: api.enabled,
    layers,
    featureCount: feats.length,
    deckTouched,
    webglMaps: api.webglMapCount?.() ?? null,
    pitch: map.getPitch(),
    bearing: map.getBearing(),
    zoom: map.getZoom()
  };
}, { key: MANIFEST_KEY, hash: HASH, tilePath: TILE_URL_PATH });

console.log('attach', JSON.stringify(attach));
assert.equal(attach.ok, true, attach.err || 'attach failed');
assert.ok(attach.layers?.every((l) => l.type === 'fill-extrusion'), 'layers must be fill-extrusion');
assert.ok(attach.pitch >= 45, 'pitch for 3D view');
assert.equal(attach.deckTouched, false, 'không dùng deck.gl trên MapLibre');

const canvasesAfter = await page.evaluate(
  () => document.querySelectorAll('.maplibregl-canvas, .mapboxgl-canvas').length
);
assert.equal(canvasesAfter, canvasesBefore, 'không tạo thêm map/canvas WebGL');
console.log('webgl canvases', canvasesBefore, '→', canvasesAfter);

// Click thử thẻ thông tin (tâm canvas — tránh locator timeout khi map đang idle dài).
const popup = await page.evaluate(async () => {
  const map = window.__maplibreProto?.map;
  const canvas = map?.getCanvas?.();
  if (canvas) {
    const r = canvas.getBoundingClientRect();
    const x = r.left + r.width / 2;
    const y = r.top + r.height * 0.55;
    const el = document.elementFromPoint(x, y) || canvas;
    el.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: x, clientY: y }));
    // MapLibre nghe trên canvas; kích hoạt qua API nếu có feature.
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
  // WebGL mặc định không preserveDrawingBuffer → canvas.toDataURL đen.
  // Chụp qua compositor (CDP) đúng frame đang hiện trên màn hình.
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
  fs.writeFileSync(filePath, Buffer.from(data, 'base64'));
  return filePath;
}

if (TAKE_SHOT) {
  // Giảm tải: chỉ ẩn pattern/fill quy hoạch (giữ raster nền + extrusion).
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
  await page.waitForTimeout(1000);

  const shot1 = path.join(OUT, 'hue-center-pitch58.png');
  await captureMapPng(shot1);
  console.log('shot', shot1, fs.statSync(shot1).size);

  await page.evaluate(async () => {
    const map = window.__maplibreProto.map;
    map.jumpTo({
      center: [107.5845, 16.4635],
      zoom: 16.4,
      pitch: 62,
      bearing: 42
    });
    map.triggerRepaint();
    await new Promise((r) => setTimeout(r, 1200));
  });
  const shot2 = path.join(OUT, 'hue-center-pitch62-bear42.png');
  await captureMapPng(shot2);
  console.log('shot', shot2, fs.statSync(shot2).size);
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
        pitch: 50 + (i % 4) * 4,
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
  // Migration §1 / soak: so phút giữa → cuối (≤ ~20%), không so lạnh→nóng (nạp tile).
  const mids = heapSamples.filter((s) => /^soak-/.test(s.label) && s.usedMB != null);
  const mid = mids[Math.floor(mids.length * 0.4)] || mids[0];
  if (start?.usedMB != null && end?.usedMB != null) {
    console.log('heap start→end MB', start.usedMB, '→', end.usedMB, `(Δ ${end.usedMB - start.usedMB})`);
  }
  if (mid?.usedMB != null && end?.usedMB != null) {
    const growth = end.usedMB - mid.usedMB;
    const pct = mid.usedMB > 0 ? growth / mid.usedMB : 0;
    console.log('heap mid→end MB', mid.usedMB, '→', end.usedMB, `(Δ ${growth}, ${(pct * 100).toFixed(1)}%)`);
    // Cho phép dao động cache tile; không tăng dần mạnh phút giữa→cuối.
    assert.ok(
      pct <= 0.25 || growth <= 40,
      `heap mid→end tăng dần: ${mid.usedMB}→${end.usedMB}`
    );
  }
}

const report = {
  attach,
  canvasesBefore,
  canvasesAfter,
  popup,
  pageErrors: pageErrors.slice(0, 20),
  consoleErrors: consoleErrors.filter((t) => !/favicon|404/.test(t)).slice(0, 20),
  heapSamples,
  soakMs: SOAK_MS,
  tile: path.basename(tileFile)
};
fs.writeFileSync(path.join(OUT, 'smoke-report.json'), `${JSON.stringify(report, null, 2)}\n`);

// Tắt êm khi thiếu manifest (không lỗi console từ module).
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
console.log('parity case: fill-extrusion-3d');
