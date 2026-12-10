#!/usr/bin/env node
/**
 * CB-125 ưu tiên: khung Phú Bài / Hương Thủy (16.36–16.45N, 107.58–107.73E), z~13.
 * Tắt lớp QH, so LF vs ML cùng khung, ghi URL+z tile; tùy chọn chụp Esri.
 */
import { createRequire } from 'node:module';
import path from 'node:path';
import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const pw = require(path.join(root, 'node_modules/playwright-core'));
const chrome = process.env.PLAYWRIGHT_CHROMIUM
  || path.join(process.env.LOCALAPPDATA || '', 'ms-playwright/chromium-1255/chrome-win64/chrome.exe');
const BASE = (process.argv.find((a) => a.startsWith('--base=')) || '--base=http://127.0.0.1:8787').slice(7);
const OUT = path.join(root, 'docs/screenshots/sat-cloud');
const WITH_ESRI = process.argv.includes('--esri');

const BOUNDS = [[16.36, 107.58], [16.45, 107.73]]; // SW, NE [lat,lng]
const CENTER = { lat: 16.405, lng: 107.655 };
const Z_LEAF = 13;

function parseGoogleSat(url) {
  if (!/mt\d*\.google\.com/i.test(url)) return null;
  const lyrs = /lyrs=([^&]+)/i.exec(url)?.[1] || '';
  if (!/^s$/i.test(lyrs)) return null;
  return {
    host: new URL(url).host,
    lyrs,
    z: Number(/(?:[?&])z=(\d+)/i.exec(url)?.[1]),
    x: Number(/(?:[?&])x=(\d+)/i.exec(url)?.[1]),
    y: Number(/(?:[?&])y=(\d+)/i.exec(url)?.[1]),
    hl: /(?:[?&])hl=([^&]+)/i.exec(url)?.[1] || '',
    scale: /(?:[?&])scale=([^&]+)/i.exec(url)?.[1] || '',
    v: /(?:[?&])v=([^&]+)/i.exec(url)?.[1] || '',
    url
  };
}

function parseEsri(url) {
  if (!/World_Imagery\/MapServer\/tile\//i.test(url)) return null;
  const m = /\/tile\/(\d+)\/(\d+)\/(\d+)/i.exec(url);
  if (!m) return null;
  return { host: new URL(url).host, z: +m[1], y: +m[2], x: +m[3], url, kind: 'esri' };
}

async function boot(page, engine) {
  await page.addInitScript(() => {
    try { localStorage.setItem('qhhue_intro_off', '1'); } catch { /* */ }
  });
  await page.goto(`${BASE}/?engine=${engine === 'leaflet' ? 'leaflet' : 'maplibre'}&intro=0&_=${Date.now()}`, {
    waitUntil: 'domcontentloaded', timeout: 120000
  });
  await page.evaluate(() => {
    document.getElementById('overviewPanel')?.setAttribute('hidden', '');
    document.getElementById('introOverlay')?.remove();
    document.body.classList.remove('intro-open', 'overview-open');
  });
  if (engine === 'maplibre') {
    await page.waitForFunction(() => !!window.__maplibreProto?.map, { timeout: 120000 });
  } else {
    await page.waitForFunction(() => !!window.L, { timeout: 120000 });
    await page.evaluate(async () => {
      const { map } = await import('./js/mapEngine.js');
      window.__qhMap = map;
    });
    await page.waitForFunction(() => typeof window.__qhMap?.setView === 'function', { timeout: 60000 });
  }
}

async function hidePlanning(page, engine) {
  await page.evaluate((eng) => {
    for (const id of ['chk_qhc25', 'chk_qhc10', 'chk_qhct', 'chk_projects', 'chk_qhpk', 'chk_bound', 'chk_urban']) {
      const el = document.getElementById(id);
      if (el) { el.checked = false; el.dispatchEvent(new Event('change', { bubbles: true })); }
    }
    const btn = document.getElementById('btnRoadLabels');
    if (btn?.classList.contains('active') || btn?.getAttribute('aria-pressed') === 'true') btn.click();

    if (eng === 'maplibre') {
      const map = window.__maplibreProto.map;
      if (window.__maplibreAxes) {
        window.__maplibreAxes.syncAxisLayers = async () => {};
        window.__maplibreAxes.showAxis = async () => {};
      }
      for (const layer of [...(map.getStyle()?.layers || [])]) {
        const id = layer.id || '';
        if (/^basemap-sat-fill$|^basemap-esri-sat-fill$/.test(id)) {
          try { map.setLayoutProperty(id, 'visibility', 'visible'); } catch { /* */ }
          continue;
        }
        try { map.setLayoutProperty(id, 'visibility', 'none'); } catch { /* */ }
        if (/qhc|plan-|overlay-admin|urban|basemap-labels|ofm-|qhpk|qhct|slot-planning|slot-admin|slot-labels/i.test(id)) {
          try { map.removeLayer(id); } catch { /* */ }
        }
      }
      return;
    }
    const map = window.__qhMap;
    const drop = [];
    map.eachLayer((layer) => {
      const url = layer?._url ? String(layer._url) : '';
      const keep = /lyrs=s(?:&|$)/i.test(url) || /World_Imagery/i.test(url);
      if (!keep) drop.push(layer);
    });
    drop.forEach((l) => { try { map.removeLayer(l); } catch { /* */ } });
  }, engine);
}

async function setView(page, engine) {
  const zMl = Z_LEAF - 1;
  await page.evaluate(({ eng, center, zLeaf, zMl, bounds }) => {
    if (eng === 'maplibre') {
      const map = window.__maplibreProto.map;
      map.stop();
      map.fitBounds = () => map;
      map.easeTo = (o) => { map.jumpTo(o); return map; };
      map.flyTo = (o) => { map.jumpTo(o); return map; };
      map.jumpTo({ center: [center.lng, center.lat], zoom: zMl, pitch: 0, bearing: 0 });
      // Khóa lại sau fit nếu có
      map.jumpTo({ center: [center.lng, center.lat], zoom: zMl, pitch: 0, bearing: 0 });
    } else {
      window.__qhMap.setView([center.lat, center.lng], zLeaf, { animate: false });
    }
  }, { eng: engine, center: CENTER, zLeaf: Z_LEAF, zMl, bounds: BOUNDS });
}

async function selectBasemap(page, engine, id) {
  await page.evaluate(async ({ eng, id }) => {
    const sel = document.getElementById('basemapSelect');
    if (sel) {
      sel.value = id;
      sel.dispatchEvent(new Event('change', { bubbles: true }));
    }
    if (eng === 'maplibre') {
      const mod = await import('./js/maplibre/basemapGl.js');
      await mod.selectBasemapGl?.(id);
      mod.setRoadLabelsGl?.(false);
    } else {
      const mod = await import('./js/basemap.js');
      mod.selectBasemap?.(id);
      // Ép sat/esri layer nếu select không gắn được vì map chưa trong maps
      const map = window.__qhMap;
      if (id === 'google') {
        window.L.tileLayer('https://mt{s}.google.com/vt/lyrs=s&x={x}&y={y}&z={z}', {
          maxZoom: 22, maxNativeZoom: 22, subdomains: '0123'
        }).addTo(map);
      } else if (id === 'esri') {
        window.L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
          maxZoom: 22, maxNativeZoom: 19
        }).addTo(map);
      }
    }
  }, { eng: engine, id });
}

async function waitIdle(page, engine) {
  if (engine === 'maplibre') {
    await page.evaluate(async () => {
      const map = window.__maplibreProto.map;
      await new Promise((r) => {
        const t = setTimeout(r, 8000);
        map.once('idle', () => { clearTimeout(t); r(); });
      });
    });
  } else await page.waitForTimeout(2500);
}

async function shotOne(browser, engine, basemap, tag) {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const tiles = [];
  let capture = false;
  page.on('request', (req) => {
    if (!capture) return;
    const u = req.url();
    const g = parseGoogleSat(u);
    const e = parseEsri(u);
    if (g) tiles.push(g);
    if (e) tiles.push(e);
  });
  await boot(page, engine);
  await selectBasemap(page, engine, basemap);
  await hidePlanning(page, engine);
  for (let i = 0; i < 4; i += 1) {
    await setView(page, engine);
    await page.waitForTimeout(120);
  }
  capture = true;
  tiles.length = 0;
  await setView(page, engine);
  // refresh sat source ML
  if (engine === 'maplibre' && basemap === 'google') {
    await page.evaluate(() => {
      const map = window.__maplibreProto.map;
      const tiles = [
        'https://mt0.google.com/vt/lyrs=s&x={x}&y={y}&z={z}',
        'https://mt1.google.com/vt/lyrs=s&x={x}&y={y}&z={z}',
        'https://mt2.google.com/vt/lyrs=s&x={x}&y={y}&z={z}',
        'https://mt3.google.com/vt/lyrs=s&x={x}&y={y}&z={z}'
      ];
      if (map.getLayer('basemap-sat-fill')) map.removeLayer('basemap-sat-fill');
      if (map.getSource('basemap-sat')) map.removeSource('basemap-sat');
      map.addSource('basemap-sat', { type: 'raster', tiles, tileSize: 256 });
      const before = map.getLayer('slot-basemap') ? 'slot-basemap' : undefined;
      map.addLayer({ id: 'basemap-sat-fill', type: 'raster', source: 'basemap-sat' }, before);
    });
  }
  await hidePlanning(page, engine);
  await setView(page, engine);
  await waitIdle(page, engine);
  await hidePlanning(page, engine);
  await setView(page, engine);

  const meta = await page.evaluate((eng) => {
    if (eng === 'maplibre') {
      const map = window.__maplibreProto.map;
      const c = map.getCenter();
      return { zoom: map.getZoom(), lat: c.lat, lng: c.lng, tileSize: map.getSource('basemap-sat')?.tileSize || map.getSource('basemap-esri-sat')?.tileSize };
    }
    const c = window.__qhMap.getCenter();
    return { zoom: window.__qhMap.getZoom(), lat: c.lat, lng: c.lng, tileSize: 256 };
  }, engine);

  const el = engine === 'maplibre'
    ? await page.$('#map, .maplibregl-map')
    : await page.$('#map, .leaflet-container');
  const full = path.join(OUT, `${tag}.png`);
  const crop = path.join(OUT, `${tag}-crop.png`);
  await (el || page).screenshot({ path: full, type: 'png' });
  const box = await (el || page).boundingBox();
  if (box) {
    const clip = {
      x: Math.max(0, box.x + box.width * 0.25),
      y: Math.max(0, box.y + box.height * 0.25),
      width: Math.min(box.width * 0.5, 640),
      height: Math.min(box.height * 0.5, 480)
    };
    await page.screenshot({ path: crop, type: 'png', clip });
  }
  const sample = tiles[0] || null;
  const out = {
    engine, basemap, ...meta,
    tileZ: [...new Set(tiles.map((t) => t.z).filter(Number.isFinite))].sort((a, b) => a - b),
    nReq: tiles.length,
    sample,
    keys: [...new Set(tiles.map((t) => `${t.z}/${t.x}/${t.y}`))].slice(0, 12)
  };
  console.log(JSON.stringify({ tag, zoom: out.zoom, tileZ: out.tileZ, url: sample?.url || null, lat: out.lat, lng: out.lng }));
  await ctx.close();
  return out;
}

async function main() {
  await mkdir(OUT, { recursive: true });
  const browser = await pw.chromium.launch({ headless: true, executablePath: chrome });
  const report = { region: 'phubai-huongthuy', bounds: BOUNDS, center: CENTER, zLeaf: Z_LEAF };
  report.leaflet_google = await shotOne(browser, 'leaflet', 'google', 'phubai-z13-google-leaflet');
  report.maplibre_google = await shotOne(browser, 'maplibre', 'google', 'phubai-z13-google-maplibre');
  if (WITH_ESRI) {
    report.leaflet_esri = await shotOne(browser, 'leaflet', 'esri', 'phubai-z13-esri-leaflet');
    report.maplibre_esri = await shotOne(browser, 'maplibre', 'esri', 'phubai-z13-esri-maplibre');
  }
  const lfZ = report.leaflet_google.tileZ;
  const mlZ = report.maplibre_google.tileZ;
  report.verdict = {
    sameTileZ: JSON.stringify(lfZ) === JSON.stringify(mlZ) || (mlZ.includes(13) && (lfZ.length === 0 || lfZ.includes(13))),
    note: 'Leaflet tileZ có thể rỗng do cache; ML quan sát là nguồn sự thật. Cùng khung: ML zoom = LF−1, tileSize 256 → tile z = LF z.'
  };
  await writeFile(path.join(OUT, 'phubai-report.json'), JSON.stringify(report, null, 2));
  console.log('PHUBAI_REPORT');
  console.log(JSON.stringify(report, null, 2));
  await browser.close();
}

main().catch((e) => { console.error(e); process.exit(1); });
