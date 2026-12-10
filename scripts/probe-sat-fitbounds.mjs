#!/usr/bin/env node
/**
 * CB-125: cùng fitBounds → so z tile Google Leaflet vs MapLibre (và thử tileSize).
 */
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

const PAD = { top: 40, bottom: 40, left: 40, right: 40 };
const FRAMES = {
  hue: [[107.560, 16.440], [107.620, 16.490]],
  aloi: [[107.180, 16.220], [107.290, 16.330]],
  phongdien: [[107.320, 16.540], [107.420, 16.620]],
  phuvang: [[107.660, 16.420], [107.760, 16.500]]
};

function parseZ(url) {
  if (!/mt\d*\.google\.com/i.test(url) || !/lyrs=s(?:&|$)/i.test(url)) return null;
  const m = /(?:[?&])z=(\d+)/i.exec(url);
  return m ? Number(m[1]) : null;
}

async function closeIntro(page) {
  await page.evaluate(() => {
    document.getElementById('overviewPanel')?.setAttribute('hidden', '');
    try { localStorage.setItem('qhhue_intro_off', '1'); } catch { /* */ }
    document.getElementById('introOverlay')?.remove();
    document.body.classList.remove('intro-open', 'overview-open');
  });
}

async function clearOverlays(page, engine) {
  await page.evaluate((eng) => {
    if (eng === 'maplibre') {
      const info = window.__maplibreProto?.paintInfo;
      try { info?.clearSchemeVisibility?.(); } catch { /* */ }
      try { window.__maplibreLots?.clear?.(); } catch { /* */ }
      const map = window.__maplibreProto?.map;
      if (!map) return;
      for (const layer of map.getStyle()?.layers || []) {
        const id = layer.id || '';
        if (/qhpk|qhct|qhc|plan-|scheme|lot|tt16|cn_/i.test(id) && map.getLayer(id)) {
          try { map.setLayoutProperty(id, 'visibility', 'none'); } catch { /* */ }
        }
      }
      return;
    }
    // Leaflet: cố gắng ẩn lớp quy hoạch nếu có hook
    try { window.__planMap?.setViewMode?.('hientrang'); } catch { /* */ }
  }, engine);
}

async function fit(page, engine, bbox) {
  await page.evaluate(({ eng, bbox: b, pad }) => {
    if (eng === 'maplibre') {
      const map = window.__maplibreProto.map;
      map.stop();
      map.fitBounds(b, { padding: pad, duration: 0, essential: true });
      return;
    }
    const L = window.L;
    const map = window.__qhMap;
    map.fitBounds(L.latLngBounds([b[0][1], b[0][0]], [b[1][1], b[1][0]]), {
      padding: [pad.top, pad.right],
      animate: false
    });
  }, { eng: engine, bbox, pad: PAD });
}

async function run(browser, { engine, dpr, frameKey, patchTileSize, shotName }) {
  const bbox = FRAMES[frameKey];
  const ctx = await browser.newContext({
    viewport: { width: 1366, height: 768 },
    deviceScaleFactor: dpr
  });
  await ctx.addInitScript(() => {
    try {
      navigator.serviceWorker?.getRegistrations?.().then((rs) => rs.forEach((r) => r.unregister()));
    } catch { /* */ }
  });
  const page = await ctx.newPage();
  const zs = new Set();
  let nReq = 0;
  let capture = false;
  page.on('request', (req) => {
    if (!capture) return;
    const z = parseZ(req.url());
    if (z == null) return;
    zs.add(z);
    nReq += 1;
  });

  const q = engine === 'leaflet' ? 'engine=leaflet' : 'engine=maplibre';
  await page.goto(`${BASE}/?${q}&intro=0&_=${Date.now()}`, {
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
    if (patchTileSize != null) {
      await page.evaluate((ts) => {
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
          tileSize: ts,
          attribution: 'Anh Google'
        });
        const before = map.getLayer('slot-basemap') ? 'slot-basemap' : undefined;
        map.addLayer({ id: 'basemap-sat-fill', type: 'raster', source: 'basemap-sat' }, before);
        map.setLayoutProperty('basemap-sat-fill', 'visibility', vis);
      }, patchTileSize);
    }
  } else {
    await page.waitForFunction(() => !!window.L, { timeout: 120000 });
    await page.evaluate(async () => {
      const { map } = await import('./js/mapEngine.js');
      window.__qhMap = map;
    });
    await page.waitForFunction(() => typeof window.__qhMap?.fitBounds === 'function', { timeout: 60000 });
  }

  await clearOverlays(page, engine);
  for (let i = 0; i < 4; i += 1) {
    await fit(page, engine, bbox);
    await page.waitForTimeout(400);
  }
  capture = true;
  zs.clear();
  nReq = 0;
  await fit(page, engine, bbox);
  if (engine === 'maplibre') {
    await page.evaluate(async () => {
      const map = window.__maplibreProto.map;
      map.triggerRepaint();
      await new Promise((r) => {
        const t = setTimeout(r, 6000);
        map.once('idle', () => { clearTimeout(t); r(); });
      });
    });
  } else {
    await page.waitForTimeout(1800);
  }

  const meta = await page.evaluate((eng) => {
    if (eng === 'maplibre') {
      const map = window.__maplibreProto.map;
      const c = map.getCenter();
      return {
        zoom: map.getZoom(),
        center: [c.lng, c.lat],
        tileSize: map.getSource('basemap-sat')?.tileSize,
        pixelRatio: map.getPixelRatio?.() ?? window.devicePixelRatio
      };
    }
    const map = window.__qhMap;
    const c = map.getCenter();
    return {
      zoom: map.getZoom(),
      center: [c.lng, c.lat],
      tileSize: 256,
      pixelRatio: window.devicePixelRatio
    };
  }, engine);

  const el = engine === 'maplibre'
    ? await page.$('#map, .maplibregl-map')
    : await page.$('#map, .leaflet-container');
  const shotPath = path.join(OUT, shotName);
  await (el || page).screenshot({ path: shotPath, type: 'png' });
  // crop giữa khung
  const box = await (el || page).boundingBox();
  let cropPath = null;
  if (box) {
    cropPath = shotPath.replace(/\.png$/, '-crop.png');
    await page.screenshot({
      path: cropPath,
      type: 'png',
      clip: {
        x: Math.max(0, box.x + box.width * 0.3),
        y: Math.max(0, box.y + box.height * 0.3),
        width: Math.min(box.width * 0.4, 520),
        height: Math.min(box.height * 0.4, 400)
      }
    });
  }

  await ctx.close();
  return {
    engine,
    dpr,
    frame: frameKey,
    patchTileSize,
    ...meta,
    tileZ: [...zs].sort((a, b) => a - b),
    nReq,
    shotPath,
    cropPath
  };
}

const browser = await pw.chromium.launch({ headless: true, executablePath: chrome });
const rows = [];
const plan = [];
for (const dpr of [1, 2]) {
  for (const frame of ['hue', 'aloi']) {
    plan.push({ engine: 'leaflet', dpr, frameKey: frame, patchTileSize: null, shotName: `fit-before-lf-dpr${dpr}-${frame}.png` });
    plan.push({ engine: 'maplibre', dpr, frameKey: frame, patchTileSize: null, shotName: `fit-before-ml-dpr${dpr}-${frame}-ts256.png` });
    plan.push({ engine: 'maplibre', dpr, frameKey: frame, patchTileSize: 512, shotName: `fit-exp-ml-dpr${dpr}-${frame}-ts512.png` });
  }
}

for (const step of plan) {
  process.stderr.write(`${step.engine} dpr=${step.dpr} ${step.frameKey} ts=${step.patchTileSize}\n`);
  try {
    const row = await run(browser, step);
    rows.push(row);
    console.log(JSON.stringify({
      engine: row.engine,
      dpr: row.dpr,
      frame: row.frame,
      patchTileSize: row.patchTileSize,
      zoom: row.zoom,
      tileSize: row.tileSize,
      tileZ: row.tileZ,
      nReq: row.nReq
    }));
  } catch (err) {
    console.log(JSON.stringify({ ...step, error: String(err?.message || err) }));
  }
}

await browser.close();
await writeFile(path.join(OUT, 'fitbounds-probe.json'), JSON.stringify(rows, null, 2));
console.log('WROTE fitbounds-probe.json', rows.length);
