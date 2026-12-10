#!/usr/bin/env node
/** Cùng fitBounds + cache bypass → log URL tile Google + chụp. */
import { createRequire } from 'node:module';
import path from 'node:path';
import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const require = createRequire(import.meta.url);
const pw = require(path.join(root, 'node_modules/playwright-core'));
const chrome = process.env.PLAYWRIGHT_CHROMIUM
  || path.join(process.env.LOCALAPPDATA || '', 'ms-playwright/chromium-1255/chrome-win64/chrome.exe');
const BASE = (process.argv.find((a) => a.startsWith('--base=')) || '--base=http://127.0.0.1:8787').slice(7);
const OUT = path.join(root, 'docs/screenshots/sat-cloud');
await mkdir(OUT, { recursive: true });

const PAD = { top: 48, bottom: 48, left: 48, right: 48 };
const BBOX = [[107.180, 16.220], [107.290, 16.330]]; // A Lưới — vùng mây

function parseTile(url) {
  if (!/mt\d*\.google\.com/i.test(url) || !/lyrs=s(?:&|$)/i.test(url)) return null;
  const z = /(?:[?&])z=(\d+)/i.exec(url)?.[1];
  const x = /(?:[?&])x=(\d+)/i.exec(url)?.[1];
  const y = /(?:[?&])y=(\d+)/i.exec(url)?.[1];
  if (z == null) return null;
  return { z: Number(z), x: Number(x), y: Number(y), url };
}

async function closeIntro(page) {
  await page.evaluate(() => {
    document.getElementById('overviewPanel')?.setAttribute('hidden', '');
    try { localStorage.setItem('qhhue_intro_off', '1'); } catch { /* */ }
    document.getElementById('introOverlay')?.remove();
    document.body.classList.remove('intro-open', 'overview-open');
  });
}

async function clearPlan(page, engine) {
  await page.evaluate((eng) => {
    if (eng !== 'maplibre') return;
    try { window.__maplibreProto?.paintInfo?.clearSchemeVisibility?.(); } catch { /* */ }
    try { window.__maplibreLots?.clear?.(); } catch { /* */ }
    const map = window.__maplibreProto?.map;
    for (const layer of map?.getStyle()?.layers || []) {
      const id = layer.id || '';
      if (/qhpk|qhct|qhc_|plan-|scheme|lot|tt16|cn_|admin-fill|ward/i.test(id)) {
        try { map.setLayoutProperty(id, 'visibility', 'none'); } catch { /* */ }
      }
    }
  }, engine);
}

async function fit(page, engine) {
  await page.evaluate(({ eng, bbox, pad }) => {
    if (eng === 'maplibre') {
      const map = window.__maplibreProto.map;
      map.stop();
      map.fitBounds(bbox, { padding: pad, duration: 0, essential: true });
      return;
    }
    const L = window.L;
    window.__qhMap.fitBounds(L.latLngBounds([bbox[0][1], bbox[0][0]], [bbox[1][1], bbox[1][0]]), {
      padding: [pad.top, pad.right],
      animate: false
    });
  }, { eng: engine, bbox: BBOX, pad: PAD });
}

async function run(browser, engine, dpr) {
  const ctx = await browser.newContext({
    viewport: { width: 1366, height: 768 },
    deviceScaleFactor: dpr
  });
  const page = await ctx.newPage();
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
  const tiles = [];
  let capture = false;
  page.on('request', (req) => {
    if (!capture) return;
    const t = parseTile(req.url());
    if (t) tiles.push(t);
  });

  await page.goto(`${BASE}/?engine=${engine === 'leaflet' ? 'leaflet' : 'maplibre'}&intro=0&_=${Date.now()}`, {
    waitUntil: 'domcontentloaded',
    timeout: 120000
  });
  await closeIntro(page);

  if (engine === 'maplibre') {
    await page.waitForFunction(() => !!window.__maplibreProto?.map, { timeout: 120000 });
    await page.evaluate(async () => {
      const map = window.__maplibreProto.map;
      await new Promise((r) => {
        const t = setTimeout(r, 8000);
        map.once('idle', () => { clearTimeout(t); r(); });
      });
    });
  } else {
    await page.waitForFunction(() => !!window.L, { timeout: 120000 });
    await page.evaluate(async () => {
      const { map } = await import('./js/mapEngine.js');
      window.__qhMap = map;
    });
    await page.waitForFunction(() => typeof window.__qhMap?.fitBounds === 'function', { timeout: 60000 });
  }

  await clearPlan(page, engine);
  for (let i = 0; i < 5; i += 1) {
    await fit(page, engine);
    await page.waitForTimeout(350);
  }
  capture = true;
  tiles.length = 0;
  // Ép tải lại nguồn vệ tinh (tránh cache nội bộ map)
  await page.evaluate((eng) => {
    if (eng === 'maplibre') {
      const map = window.__maplibreProto.map;
      let vis = 'visible';
      try { vis = map.getLayoutProperty('basemap-sat-fill', 'visibility') || 'visible'; } catch { /* */ }
      if (map.getLayer('basemap-sat-fill')) map.removeLayer('basemap-sat-fill');
      if (map.getSource('basemap-sat')) map.removeSource('basemap-sat');
      map.addSource('basemap-sat', {
        type: 'raster',
        tiles: [
          'https://mt0.google.com/vt/lyrs=s&hl=vi&x={x}&y={y}&z={z}',
          'https://mt1.google.com/vt/lyrs=s&hl=vi&x={x}&y={y}&z={z}',
          'https://mt2.google.com/vt/lyrs=s&hl=vi&x={x}&y={y}&z={z}',
          'https://mt3.google.com/vt/lyrs=s&hl=vi&x={x}&y={y}&z={z}'
        ],
        tileSize: 256,
        attribution: 'Anh Google'
      });
      const before = map.getLayer('slot-basemap') ? 'slot-basemap' : undefined;
      map.addLayer({ id: 'basemap-sat-fill', type: 'raster', source: 'basemap-sat' }, before);
      map.setLayoutProperty('basemap-sat-fill', 'visibility', vis);
      return;
    }
    // Leaflet: gỡ/gắn lại lớp ảnh nền
    const map = window.__qhMap;
    map.eachLayer((layer) => {
      if (layer?._url && /lyrs=s/i.test(String(layer._url))) {
        try { map.removeLayer(layer); } catch { /* */ }
      }
    });
    if (window.L) {
      window.L.tileLayer('https://mt{s}.google.com/vt/lyrs=s&x={x}&y={y}&z={z}', {
        maxZoom: 22,
        maxNativeZoom: 22,
        subdomains: '0123',
        crossOrigin: 'anonymous'
      }).addTo(map);
    }
  }, engine);
  await fit(page, engine);
  if (engine === 'maplibre') {
    await page.evaluate(async () => {
      const map = window.__maplibreProto.map;
      await new Promise((r) => {
        const t = setTimeout(r, 7000);
        map.once('idle', () => { clearTimeout(t); r(); });
      });
    });
  } else {
    await page.waitForTimeout(2000);
  }

  const meta = await page.evaluate((eng) => {
    if (eng === 'maplibre') {
      const map = window.__maplibreProto.map;
      const c = map.getCenter();
      const b = map.getBounds();
      return {
        zoom: map.getZoom(),
        center: [c.lng, c.lat],
        bounds: [[b.getWest(), b.getSouth()], [b.getEast(), b.getNorth()]],
        tileSize: map.getSource('basemap-sat')?.tileSize,
        dpr: window.devicePixelRatio
      };
    }
    const map = window.__qhMap;
    const c = map.getCenter();
    const b = map.getBounds();
    return {
      zoom: map.getZoom(),
      center: [c.lng, c.lat],
      bounds: [[b.getWest(), b.getSouth()], [b.getEast(), b.getNorth()]],
      tileSize: 256,
      dpr: window.devicePixelRatio
    };
  }, engine);

  const zs = [...new Set(tiles.map((t) => t.z))].sort((a, b) => a - b);
  const keys = [...new Set(tiles.map((t) => `${t.z}/${t.x}/${t.y}`))];
  const el = engine === 'maplibre'
    ? await page.$('#map, .maplibregl-map')
    : await page.$('#map, .leaflet-container');
  const tag = `sameframe-${engine}-dpr${dpr}-aloi`;
  await (el || page).screenshot({ path: path.join(OUT, `${tag}.png`), type: 'png' });
  const box = await (el || page).boundingBox();
  if (box) {
    await page.screenshot({
      path: path.join(OUT, `${tag}-crop.png`),
      type: 'png',
      clip: {
        x: Math.max(0, box.x + box.width * 0.25),
        y: Math.max(0, box.y + box.height * 0.25),
        width: Math.min(box.width * 0.5, 640),
        height: Math.min(box.height * 0.5, 480)
      }
    });
  }
  await ctx.close();
  return {
    engine,
    dpr,
    ...meta,
    tileZ: zs,
    nReq: tiles.length,
    tileKeys: keys.slice(0, 30),
    sample: tiles.slice(0, 8).map((t) => t.url)
  };
}

const browser = await pw.chromium.launch({ headless: true, executablePath: chrome });
const rows = [];
for (const dpr of [1, 2]) {
  for (const engine of ['leaflet', 'maplibre']) {
    process.stderr.write(`run ${engine} dpr=${dpr}\n`);
    rows.push(await run(browser, engine, dpr));
    console.log(JSON.stringify({
      engine: rows.at(-1).engine,
      dpr: rows.at(-1).dpr,
      zoom: rows.at(-1).zoom,
      tileZ: rows.at(-1).tileZ,
      nReq: rows.at(-1).nReq,
      tileKeys: rows.at(-1).tileKeys.slice(0, 12)
    }));
  }
}
await browser.close();

// Giao ô cùng z/x/y giữa hai engine theo từng DPR
for (const dpr of [1, 2]) {
  const lf = rows.find((r) => r.engine === 'leaflet' && r.dpr === dpr);
  const ml = rows.find((r) => r.engine === 'maplibre' && r.dpr === dpr);
  const setL = new Set(lf.tileKeys);
  const setM = new Set(ml.tileKeys);
  const inter = [...setL].filter((k) => setM.has(k));
  console.log(JSON.stringify({
    dpr,
    leafletZoom: lf.zoom,
    maplibreZoom: ml.zoom,
    zoomDelta: lf.zoom - ml.zoom,
    leafletTileZ: lf.tileZ,
    maplibreTileZ: ml.tileZ,
    overlapKeys: inter.length,
    leafletOnly: [...setL].filter((k) => !setM.has(k)).slice(0, 8),
    maplibreOnly: [...setM].filter((k) => !setL.has(k)).slice(0, 8)
  }));
}

await writeFile(path.join(OUT, 'sameframe-probe.json'), JSON.stringify(rows, null, 2));
console.log('WROTE sameframe-probe.json');
