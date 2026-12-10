#!/usr/bin/env node
/**
 * CB-125 proof: cùng khung (LF z ↔ ML z−1), bắt URL tile, ẩn hết lớp trừ sat,
 * chụp sat-only + QHC tại khung Phong Điền / A Lưới.
 */
import { createRequire } from 'node:module';
import path from 'node:path';
import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const pw = require(path.join(root, 'node_modules/playwright-core'));
const { PNG } = require(path.join(root, 'node_modules/pngjs'));
const chrome = process.env.PLAYWRIGHT_CHROMIUM
  || path.join(process.env.LOCALAPPDATA || '', 'ms-playwright/chromium-1255/chrome-win64/chrome.exe');
const BASE = (process.argv.find((a) => a.startsWith('--base=')) || '--base=http://127.0.0.1:8787').slice(7);
const OUT = path.join(root, 'docs/screenshots/sat-cloud');

const FRAMES = [
  { id: 'phongdien-z12', lng: 107.364, lat: 16.582, zLeaf: 12 },
  { id: 'aloi-z12', lng: 107.233, lat: 16.272, zLeaf: 12 },
  { id: 'hue-z11', lng: 107.5909, lat: 16.4637, zLeaf: 11 }
];

function parseTile(url) {
  if (!/mt\d*\.google\.com|khms\d*\.google/i.test(url)) return null;
  if (!/lyrs=s/i.test(url)) return null;
  if (/lyrs=h(?:&|$)/i.test(url)) return null;
  const z = Number(/(?:[?&])z=(\d+)/i.exec(url)?.[1]);
  const x = Number(/(?:[?&])x=(\d+)/i.exec(url)?.[1]);
  const y = Number(/(?:[?&])y=(\d+)/i.exec(url)?.[1]);
  if (!Number.isFinite(z)) return null;
  return {
    host: new URL(url).host,
    lyrs: /lyrs=([^&]+)/i.exec(url)?.[1] || '',
    z, x, y,
    hl: /(?:[?&])hl=([^&]+)/i.exec(url)?.[1] || '',
    scale: /(?:[?&])scale=([^&]+)/i.exec(url)?.[1] || '',
    v: /(?:[?&])v=([^&]+)/i.exec(url)?.[1] || '',
    url
  };
}

function cloudPct(buf) {
  const png = PNG.sync.read(buf);
  let bright = 0;
  let n = 0;
  for (let y = 0; y < png.height; y += 2) {
    for (let x = 0; x < png.width; x += 2) {
      const i = (png.width * y + x) << 2;
      if (png.data[i + 3] < 200) continue;
      n += 1;
      const r = png.data[i];
      const g = png.data[i + 1];
      const b = png.data[i + 2];
      const max = Math.max(r, g, b);
      const min = Math.min(r, g, b);
      const sat = max === 0 ? 0 : (max - min) / max;
      if (max >= 200 && sat < 0.22) bright += 1;
    }
  }
  return n ? +(100 * bright / n).toFixed(2) : 0;
}

async function boot(page, engine) {
  await page.goto(`${BASE}/?engine=${engine === 'leaflet' ? 'leaflet' : 'maplibre'}&intro=0&_=${Date.now()}`, {
    waitUntil: 'domcontentloaded', timeout: 120000
  });
  await page.evaluate(() => {
    document.getElementById('overviewPanel')?.setAttribute('hidden', '');
    try { localStorage.setItem('qhhue_intro_off', '1'); } catch { /* */ }
    document.getElementById('introOverlay')?.remove();
    document.body.classList.remove('intro-open', 'overview-open');
  });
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

async function satOnly(page, engine) {
  await page.evaluate((eng) => {
    if (eng === 'maplibre') {
      const map = window.__maplibreProto.map;
      try { window.__maplibreProto?.paintInfo?.clearSchemeVisibility?.(); } catch { /* */ }
      try { window.__maplibreLots?.clear?.(); } catch { /* */ }
      for (const layer of map.getStyle()?.layers || []) {
        const id = layer.id || '';
        if (id === 'basemap-sat-fill') {
          try { map.setLayoutProperty(id, 'visibility', 'visible'); } catch { /* */ }
          continue;
        }
        try { map.setLayoutProperty(id, 'visibility', 'none'); } catch { /* */ }
      }
      // Ẩn DOM overlay nếu có
      document.getElementById('qhcDomSat')?.setAttribute('hidden', '');
      document.querySelectorAll('.qhc-dom-raster, .qhc-dom-sat').forEach((el) => { el.hidden = true; });
      return;
    }
    // Leaflet: gỡ mọi layer không phải tile sat
    const map = window.__qhMap;
    map.eachLayer((layer) => {
      const url = layer?._url ? String(layer._url) : '';
      if (/lyrs=s/i.test(url)) return;
      try { map.removeLayer(layer); } catch { /* */ }
    });
    // đảm bảo có sat
    let has = false;
    map.eachLayer((layer) => {
      if (layer?._url && /lyrs=s/i.test(String(layer._url))) has = true;
    });
    if (!has) {
      window.L.tileLayer('https://mt{s}.google.com/vt/lyrs=s&x={x}&y={y}&z={z}', {
        maxZoom: 22, maxNativeZoom: 22, subdomains: '0123', crossOrigin: 'anonymous'
      }).addTo(map);
    }
  }, engine);
}

async function showQhc(page, engine) {
  await page.evaluate((eng) => {
    if (eng === 'maplibre') {
      const map = window.__maplibreProto.map;
      const info = window.__maplibreProto?.paintInfo;
      // bật lại slot cần thiết rồi QHC
      for (const layer of map.getStyle()?.layers || []) {
        const id = layer.id || '';
        if (/slot-|basemap-sat|qhc|plan-ranh|admin|ward|label/i.test(id)) {
          try { map.setLayoutProperty(id, 'visibility', 'visible'); } catch { /* */ }
        }
      }
      try {
        info?.clearSchemeVisibility?.();
        info?.setPlanVisible?.('qhc_10000', true);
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

async function lock(page, engine, frame) {
  const z = engine === 'maplibre' ? frame.zLeaf - 1 : frame.zLeaf;
  await page.evaluate(({ eng, f, z }) => {
    if (eng === 'maplibre') {
      const map = window.__maplibreProto.map;
      map.stop();
      for (let i = 0; i < 10; i += 1) {
        map.jumpTo({ center: [f.lng, f.lat], zoom: z, pitch: 0, bearing: 0 });
      }
    } else {
      window.__qhMap.setView([f.lat, f.lng], z, { animate: false });
    }
  }, { eng: engine, f: frame, z });
}

async function burst(page, engine) {
  await page.evaluate((eng) => {
    if (eng === 'maplibre') {
      const map = window.__maplibreProto.map;
      const prev = map.getSource('basemap-sat');
      const tiles = prev?.tiles?.length ? [...prev.tiles] : [
        'https://mt0.google.com/vt/lyrs=s&x={x}&y={y}&z={z}',
        'https://mt1.google.com/vt/lyrs=s&x={x}&y={y}&z={z}',
        'https://mt2.google.com/vt/lyrs=s&x={x}&y={y}&z={z}',
        'https://mt3.google.com/vt/lyrs=s&x={x}&y={y}&z={z}'
      ];
      const tileSize = prev?.tileSize || 256;
      if (map.getLayer('basemap-sat-fill')) map.removeLayer('basemap-sat-fill');
      if (map.getSource('basemap-sat')) map.removeSource('basemap-sat');
      map.addSource('basemap-sat', { type: 'raster', tiles, tileSize, attribution: 'G' });
      const before = map.getLayer('slot-basemap') ? 'slot-basemap' : undefined;
      map.addLayer({ id: 'basemap-sat-fill', type: 'raster', source: 'basemap-sat' }, before);
      return;
    }
    const map = window.__qhMap;
    let url = 'https://mt{s}.google.com/vt/lyrs=s&x={x}&y={y}&z={z}';
    const drop = [];
    map.eachLayer((layer) => {
      if (layer?._url && /lyrs=s/i.test(String(layer._url))) {
        url = layer._url;
        drop.push(layer);
      }
    });
    drop.forEach((l) => { try { map.removeLayer(l); } catch { /* */ } });
    window.L.tileLayer(url, {
      maxZoom: 22, maxNativeZoom: 22, subdomains: '0123', crossOrigin: 'anonymous'
    }).addTo(map);
  }, engine);
}

async function shotPair(browser, frame, mode) {
  const out = {};
  for (const engine of ['leaflet', 'maplibre']) {
    const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 }, deviceScaleFactor: 1 });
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
    await boot(page, engine);
    if (mode === 'sat') await satOnly(page, engine);
    else await showQhc(page, engine);
    for (let i = 0; i < 6; i += 1) {
      await lock(page, engine, frame);
      await page.waitForTimeout(200);
    }
    capture = true;
    tiles.length = 0;
    await burst(page, engine);
    await lock(page, engine, frame);
    if (engine === 'maplibre') {
      await page.evaluate(async () => {
        const map = window.__maplibreProto.map;
        await new Promise((r) => {
          const t = setTimeout(r, 7000);
          map.once('idle', () => { clearTimeout(t); r(); });
        });
      });
    } else await page.waitForTimeout(2000);
    await lock(page, engine, frame);
    if (mode === 'sat') await satOnly(page, engine);
    await page.waitForTimeout(500);

    const meta = await page.evaluate((eng) => {
      if (eng === 'maplibre') {
        const map = window.__maplibreProto.map;
        return { zoom: map.getZoom(), tileSize: map.getSource('basemap-sat')?.tileSize };
      }
      return { zoom: window.__qhMap.getZoom(), tileSize: 256 };
    }, engine);

    const el = engine === 'maplibre'
      ? await page.$('#map, .maplibregl-map')
      : await page.$('#map, .leaflet-container');
    const tag = `proof-${frame.id}-${mode}-${engine}`;
    const full = path.join(OUT, `${tag}.png`);
    const crop = path.join(OUT, `${tag}-crop.png`);
    await (el || page).screenshot({ path: full, type: 'png' });
    const box = await (el || page).boundingBox();
    let cloud = null;
    if (box) {
      const clip = {
        x: Math.max(0, box.x + box.width * 0.3),
        y: Math.max(0, box.y + box.height * 0.3),
        width: Math.min(box.width * 0.4, 520),
        height: Math.min(box.height * 0.4, 400)
      };
      const buf = await page.screenshot({ type: 'png', clip });
      await writeFile(crop, buf);
      cloud = cloudPct(buf);
    }
    out[engine] = {
      ...meta,
      tileZ: [...new Set(tiles.map((t) => t.z))].sort((a, b) => a - b),
      nReq: tiles.length,
      samples: tiles.slice(0, 8),
      tileKeys: [...new Set(tiles.map((t) => `${t.z}/${t.x}/${t.y}`))].slice(0, 20),
      cloud,
      full,
      crop
    };
    await ctx.close();
    console.log(JSON.stringify({
      frame: frame.id, mode, engine,
      zoom: out[engine].zoom,
      tileZ: out[engine].tileZ,
      cloud: out[engine].cloud,
      url0: out[engine].samples[0]?.url || null
    }));
  }
  return out;
}

async function main() {
  await mkdir(OUT, { recursive: true });
  const browser = await pw.chromium.launch({ headless: true, executablePath: chrome });
  const report = [];
  for (const frame of FRAMES) {
    for (const mode of ['sat', 'qhc']) {
      process.stderr.write(`proof ${frame.id} ${mode}\n`);
      const pair = await shotPair(browser, frame, mode);
      report.push({
        frame: frame.id,
        mode,
        leaflet: {
          zoom: pair.leaflet.zoom,
          tileZ: pair.leaflet.tileZ,
          cloud: pair.leaflet.cloud,
          url: pair.leaflet.samples[0] || null,
          keys: pair.leaflet.tileKeys.slice(0, 8)
        },
        maplibre: {
          zoom: pair.maplibre.zoom,
          tileZ: pair.maplibre.tileZ,
          cloud: pair.maplibre.cloud,
          url: pair.maplibre.samples[0] || null,
          keys: pair.maplibre.tileKeys.slice(0, 8)
        },
        overlapKeys: pair.leaflet.tileKeys.filter((k) => pair.maplibre.tileKeys.includes(k)).length
      });
    }
  }
  await writeFile(path.join(OUT, 'proof-report.json'), JSON.stringify(report, null, 2));
  console.log('PROOF_TABLE');
  console.log(JSON.stringify(report, null, 2));
  await browser.close();
}

main().catch((e) => { console.error(e); process.exit(1); });
