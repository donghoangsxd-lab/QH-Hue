#!/usr/bin/env node
/**
 * CB-125 v2: cùng khung bằng Leaflet zoom Z ↔ MapLibre zoom Z−1.
 * Bắt URL qua page.route; điểm mây từ PNG crop.
 */
import { createRequire } from 'node:module';
import path from 'node:path';
import { mkdir, writeFile, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { PNG } from 'pngjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const require = createRequire(import.meta.url);
const pw = require(path.join(root, 'node_modules/playwright-core'));
const chrome = process.env.PLAYWRIGHT_CHROMIUM
  || path.join(process.env.LOCALAPPDATA || '', 'ms-playwright/chromium-1255/chrome-win64/chrome.exe');
const BASE = (process.argv.find((a) => a.startsWith('--base=')) || '--base=http://127.0.0.1:8787').slice(7);
const OUT = path.join(root, 'docs/screenshots/sat-cloud');
const VIEW = { width: 1366, height: 768 };

const SITES = {
  hue: { lng: 107.5909, lat: 16.4637 },
  phuvang: { lng: 107.707, lat: 16.455 },
  aloi: { lng: 107.233, lat: 16.272 },
  phongdien: { lng: 107.364, lat: 16.582 }
};
const QUICK = process.argv.includes('--quick');
const ZOOMS = QUICK ? [11, 12, 13] : [10, 11, 12, 13, 14];
const SITE_KEYS = QUICK ? ['aloi', 'phongdien', 'hue'] : Object.keys(SITES);
/** sameScale: ML = LF−1; sameNumber: cùng số zoom (tái hiện lệch người dùng). */
const PAIR_MODES = process.argv.includes('--same-number')
  ? ['sameNumber']
  : (process.argv.includes('--both-pair') ? ['sameScale', 'sameNumber'] : ['sameScale']);

function parseTile(url) {
  if (!/mt\d*\.google\.com|khms\d*\.google/i.test(url)) return null;
  if (!/lyrs=s/i.test(url) && !/khms/i.test(url)) return null;
  if (/lyrs=h(?:&|$)/i.test(url)) return null;
  const z = Number(/(?:[?&])z=(\d+)/i.exec(url)?.[1]);
  const x = Number(/(?:[?&])x=(\d+)/i.exec(url)?.[1]);
  const y = Number(/(?:[?&])y=(\d+)/i.exec(url)?.[1]);
  if (!Number.isFinite(z)) return null;
  let host = '';
  try { host = new URL(url).host; } catch { /* */ }
  return {
    host,
    lyrs: /lyrs=([^&]+)/i.exec(url)?.[1] || '',
    z, x, y,
    hl: /(?:[?&])hl=([^&]+)/i.exec(url)?.[1] || '',
    scale: /(?:[?&])scale=([^&]+)/i.exec(url)?.[1] || '',
    v: /(?:[?&])v=([^&]+)/i.exec(url)?.[1] || '',
    url
  };
}

/** Đếm pixel mây (sáng, ít bão hòa) từ PNG. */
function cloudFromPng(buf) {
  try {
    const png = PNG.sync.read(buf);
    const { width, height, data } = png;
    let bright = 0;
    let n = 0;
    for (let y = 0; y < height; y += 2) {
      for (let x = 0; x < width; x += 2) {
        const i = (width * y + x) << 2;
        const r = data[i];
        const g = data[i + 1];
        const b = data[i + 2];
        const a = data[i + 3];
        if (a < 200) continue;
        n += 1;
        const max = Math.max(r, g, b);
        const min = Math.min(r, g, b);
        const sat = max === 0 ? 0 : (max - min) / max;
        if (max >= 195 && sat < 0.25) bright += 1;
        else if (max >= 175 && sat < 0.18) bright += 1;
      }
    }
    return { brightPct: n ? +(100 * bright / n).toFixed(2) : 0, n, width, height };
  } catch (e) {
    return { brightPct: null, err: String(e?.message || e) };
  }
}

async function closeIntro(page) {
  await page.evaluate(() => {
    document.getElementById('overviewPanel')?.setAttribute('hidden', '');
    try { localStorage.setItem('qhhue_intro_off', '1'); } catch { /* */ }
    document.getElementById('introOverlay')?.remove();
    document.body.classList.remove('intro-open', 'overview-open');
  });
}

async function waitMap(page, engine) {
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
    await page.waitForFunction(() => typeof window.__qhMap?.setView === 'function', { timeout: 60000 });
  }
}

async function hidePlans(page, engine) {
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

async function showQhc(page, engine) {
  await page.evaluate((eng) => {
    if (eng === 'maplibre') {
      const info = window.__maplibreProto?.paintInfo;
      try {
        info?.setPlanVisible?.('qhc_10000', true);
        info?.setPlanVisible?.('qhpk_2000', false);
        info?.resync?.();
      } catch { /* */ }
      return;
    }
    const sel = document.getElementById('qhLevelSelect');
    if (sel) {
      sel.value = 'qhc10';
      sel.dispatchEvent(new Event('change', { bubbles: true }));
    }
  }, engine);
}

async function lockView(page, engine, site, zLeaf, pairMode = 'sameScale') {
  const z = (engine === 'maplibre' && pairMode === 'sameScale') ? zLeaf - 1 : zLeaf;
  await page.evaluate(({ eng, site: s, z }) => {
    if (eng === 'maplibre') {
      const map = window.__maplibreProto.map;
      map.stop();
      for (let i = 0; i < 8; i += 1) {
        map.jumpTo({ center: [s.lng, s.lat], zoom: z, pitch: 0, bearing: 0 });
      }
      return;
    }
    window.__qhMap.setView([s.lat, s.lng], z, { animate: false });
  }, { eng: engine, site, z });
}

async function burstReload(page, engine) {
  await page.evaluate((eng) => {
    if (eng === 'maplibre') {
      const map = window.__maplibreProto.map;
      const prev = map.getSource('basemap-sat');
      const tileSize = prev?.tileSize || 256;
      const tiles = prev?.tiles?.length ? [...prev.tiles] : [
        'https://mt0.google.com/vt/lyrs=s&hl=vi&x={x}&y={y}&z={z}',
        'https://mt1.google.com/vt/lyrs=s&hl=vi&x={x}&y={y}&z={z}',
        'https://mt2.google.com/vt/lyrs=s&hl=vi&x={x}&y={y}&z={z}',
        'https://mt3.google.com/vt/lyrs=s&hl=vi&x={x}&y={y}&z={z}'
      ];
      let vis = 'visible';
      try { vis = map.getLayoutProperty('basemap-sat-fill', 'visibility') || 'visible'; } catch { /* */ }
      if (map.getLayer('basemap-sat-fill')) map.removeLayer('basemap-sat-fill');
      if (map.getSource('basemap-sat')) map.removeSource('basemap-sat');
      map.addSource('basemap-sat', { type: 'raster', tiles, tileSize, attribution: 'G' });
      const before = map.getLayer('slot-basemap') ? 'slot-basemap' : undefined;
      map.addLayer({ id: 'basemap-sat-fill', type: 'raster', source: 'basemap-sat' }, before);
      map.setLayoutProperty('basemap-sat-fill', 'visibility', vis);
      return;
    }
    const map = window.__qhMap;
    let url = 'https://mt{s}.google.com/vt/lyrs=s&x={x}&y={y}&z={z}';
    const keep = [];
    map.eachLayer((layer) => {
      if (layer?._url && /lyrs=s/i.test(String(layer._url))) {
        url = layer._url;
        keep.push(layer);
      }
    });
    keep.forEach((l) => { try { map.removeLayer(l); } catch { /* */ } });
    window.L.tileLayer(url, {
      maxZoom: 22, maxNativeZoom: 22, subdomains: '0123', crossOrigin: 'anonymous'
    }).addTo(map);
  }, engine);
}

async function runOne(browser, { engine, siteKey, zLeaf, mode, tag, pairMode = 'sameScale' }) {
  const site = SITES[siteKey];
  const ctx = await browser.newContext({ viewport: VIEW, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const tiles = [];
  let capture = false;
  await page.route('**/*', async (route) => {
    const url = route.request().url();
    if (capture) {
      const t = parseTile(url);
      if (t) tiles.push(t);
    }
    await route.continue();
  });

  await page.goto(`${BASE}/?engine=${engine === 'leaflet' ? 'leaflet' : 'maplibre'}&intro=0&_=${Date.now()}`, {
    waitUntil: 'domcontentloaded', timeout: 120000
  });
  await closeIntro(page);
  await waitMap(page, engine);
  if (mode === 'sat') await hidePlans(page, engine);
  else await showQhc(page, engine);

  for (let i = 0; i < 5; i += 1) {
    await lockView(page, engine, site, zLeaf, pairMode);
    await page.waitForTimeout(200);
  }

  capture = true;
  tiles.length = 0;
  await burstReload(page, engine);
  await lockView(page, engine, site, zLeaf, pairMode);
  if (engine === 'maplibre') {
    await page.evaluate(async () => {
      const map = window.__maplibreProto.map;
      await new Promise((r) => {
        const t = setTimeout(r, 6000);
        map.once('idle', () => { clearTimeout(t); r(); });
      });
    });
  } else await page.waitForTimeout(1800);
  await lockView(page, engine, site, zLeaf, pairMode);
  await page.waitForTimeout(600);

  const meta = await page.evaluate((eng) => {
    if (eng === 'maplibre') {
      const map = window.__maplibreProto.map;
      const c = map.getCenter();
      return { zoom: map.getZoom(), center: [c.lng, c.lat], tileSize: map.getSource('basemap-sat')?.tileSize };
    }
    const map = window.__qhMap;
    const c = map.getCenter();
    return { zoom: map.getZoom(), center: [c.lng, c.lat], tileSize: 256 };
  }, engine);

  const el = engine === 'maplibre'
    ? await page.$('#map, .maplibregl-map')
    : await page.$('#map, .leaflet-container');
  const full = path.join(OUT, `${tag}.png`);
  const crop = path.join(OUT, `${tag}-crop.png`);
  await (el || page).screenshot({ path: full, type: 'png' });
  const box = await (el || page).boundingBox();
  if (box) {
    await page.screenshot({
      path: crop,
      type: 'png',
      clip: {
        x: Math.max(0, box.x + box.width * 0.3),
        y: Math.max(0, box.y + box.height * 0.3),
        width: Math.min(box.width * 0.4, 520),
        height: Math.min(box.height * 0.4, 400)
      }
    });
  }
  let cloud = { brightPct: null };
  try { cloud = cloudFromPng(await readFile(crop)); } catch (e) { cloud = { brightPct: null, err: String(e) }; }

  const zs = [...new Set(tiles.map((t) => t.z))].sort((a, b) => a - b);
  const samples = tiles.slice(0, 10);
  await ctx.close();
  return {
    engine, site: siteKey, zLeaf, mode, pairMode, ...meta,
    tileZ: zs, nReq: tiles.length,
    samples, tileKeys: [...new Set(tiles.map((t) => `${t.z}/${t.x}/${t.y}`))].slice(0, 30),
    cloud, full, crop
  };
}

async function main() {
  await mkdir(OUT, { recursive: true });
  const browser = await pw.chromium.launch({ headless: true, executablePath: chrome });
  const rows = [];
  for (const pairMode of PAIR_MODES) {
    for (const siteKey of SITE_KEYS) {
      for (const zLeaf of ZOOMS) {
        for (const engine of ['leaflet', 'maplibre']) {
          const tag = `v2-${pairMode}-${siteKey}-z${zLeaf}-${engine}-sat`;
          process.stderr.write(`${tag}\n`);
          try {
            const row = await runOne(browser, { engine, siteKey, zLeaf, mode: 'sat', tag, pairMode });
            rows.push(row);
            console.log(JSON.stringify({
              pairMode, engine: row.engine, site: row.site, zLeaf: row.zLeaf,
              zoom: row.zoom, tileZ: row.tileZ, cloud: row.cloud?.brightPct,
              nReq: row.nReq, url0: row.samples[0]?.url || null
            }));
          } catch (err) {
            console.log(JSON.stringify({ pairMode, engine, site: siteKey, zLeaf, error: String(err?.message || err) }));
          }
        }
      }
    }
  }

  const diffs = [];
  for (const pairMode of PAIR_MODES) {
    for (const siteKey of SITE_KEYS) {
      for (const zLeaf of ZOOMS) {
        const lf = rows.find((r) => r.pairMode === pairMode && r.engine === 'leaflet' && r.site === siteKey && r.zLeaf === zLeaf);
        const ml = rows.find((r) => r.pairMode === pairMode && r.engine === 'maplibre' && r.site === siteKey && r.zLeaf === zLeaf);
        if (!lf || !ml) continue;
        diffs.push({
          pairMode,
          site: siteKey,
          zLeaf,
          lfZoom: lf.zoom,
          mlZoom: ml.zoom,
          lfTileZ: lf.tileZ,
          mlTileZ: ml.tileZ,
          lfCloud: lf.cloud?.brightPct,
          mlCloud: ml.cloud?.brightPct,
          cloudDelta: +(((ml.cloud?.brightPct || 0) - (lf.cloud?.brightPct || 0)).toFixed(2)),
          lfUrl: lf.samples[0]?.url || null,
          mlUrl: ml.samples[0]?.url || null,
          lfHost: lf.samples[0]?.host || null,
          mlHost: ml.samples[0]?.host || null,
          lfHl: lf.samples[0]?.hl || '',
          mlHl: ml.samples[0]?.hl || '',
          lfKeys: lf.tileKeys.slice(0, 6),
          mlKeys: ml.tileKeys.slice(0, 6),
          overlap: lf.tileKeys.filter((k) => ml.tileKeys.includes(k)).length
        });
      }
    }
  }
  diffs.sort((a, b) => b.cloudDelta - a.cloudDelta);
  await writeFile(path.join(OUT, 'cloud-scan-v2.json'), JSON.stringify({ rows, diffs }, null, 2));
  console.log('TOP');
  console.log(JSON.stringify(diffs.slice(0, 15), null, 2));
  await browser.close();
}

main().catch((e) => { console.error(e); process.exit(1); });
