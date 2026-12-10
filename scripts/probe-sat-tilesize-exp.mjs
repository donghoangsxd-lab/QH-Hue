#!/usr/bin/env node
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

async function lockZoom(page, engine, zoom) {
  if (engine === 'maplibre') {
    await page.evaluate(async (z) => {
      const map = window.__maplibreProto.map;
      map.stop();
      for (let i = 0; i < 10; i += 1) {
        map.jumpTo({ center: [107.5909, 16.4637], zoom: z, pitch: 0, bearing: 0 });
        await new Promise((r) => setTimeout(r, 150));
        if (Math.abs(map.getZoom() - z) < 0.05) break;
      }
    }, zoom);
    return;
  }
  await page.evaluate((z) => {
    window.__qhMap.setView([16.4637, 107.5909], z, { animate: false });
  }, zoom);
}

async function run(browser, engine, dpr, zoom, patchTileSize) {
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
    timeout: 180000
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
      await page.evaluate(async (ts) => {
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
    await lockZoom(page, engine, zoom);
    capture = true;
    zs.clear();
    nReq = 0;
    await lockZoom(page, engine, zoom);
    await page.evaluate(async () => {
      const map = window.__maplibreProto.map;
      map.triggerRepaint();
      await new Promise((r) => {
        const t = setTimeout(r, 5000);
        map.once('idle', () => { clearTimeout(t); r(); });
      });
    });
    const meta = await page.evaluate(() => ({
      zoom: window.__maplibreProto.map.getZoom(),
      tileSize: window.__maplibreProto.map.getSource('basemap-sat')?.tileSize
    }));
    const tag = `exp-ml-dpr${dpr}-z${zoom}-ts${patchTileSize ?? 'cur'}`;
    const el = await page.$('#map, .maplibregl-map');
    await (el || page).screenshot({ path: path.join(OUT, `${tag}.png`), type: 'png' });
    await ctx.close();
    return { engine, dpr, zoom, ...meta, tileZ: [...zs].sort((a, b) => a - b), nReq, tag };
  }

  await page.waitForFunction(() => !!window.L, { timeout: 120000 });
  await page.evaluate(async () => {
    const { map } = await import('./js/mapEngine.js');
    window.__qhMap = map;
  });
  await page.waitForFunction(() => typeof window.__qhMap?.setView === 'function', { timeout: 60000 });
  await lockZoom(page, engine, zoom);
  capture = true;
  zs.clear();
  nReq = 0;
  await lockZoom(page, engine, zoom);
  await page.waitForTimeout(1500);
  const meta = await page.evaluate(() => ({ zoom: window.__qhMap.getZoom(), tileSize: 256 }));
  const tag = `exp-lf-dpr${dpr}-z${zoom}`;
  const el = await page.$('#map, .leaflet-container');
  await (el || page).screenshot({ path: path.join(OUT, `${tag}.png`), type: 'png' });
  await ctx.close();
  return { engine, dpr, zoom, ...meta, tileZ: [...zs].sort((a, b) => a - b), nReq, tag };
}

const browser = await pw.chromium.launch({ headless: true, executablePath: chrome });
const rows = [];
for (const dpr of [1, 2]) {
  rows.push(await run(browser, 'leaflet', dpr, 15, null));
  rows.push(await run(browser, 'maplibre', dpr, 15, null));
  rows.push(await run(browser, 'maplibre', dpr, 15, 512));
  rows.push(await run(browser, 'maplibre', dpr, 15, 128));
  rows.push(await run(browser, 'leaflet', dpr, 13, null));
  rows.push(await run(browser, 'maplibre', dpr, 13, null));
  rows.push(await run(browser, 'maplibre', dpr, 13, 512));
}
await browser.close();
console.log(JSON.stringify(rows, null, 2));
await writeFile(path.join(OUT, 'tile-size-experiment.json'), JSON.stringify(rows, null, 2));
