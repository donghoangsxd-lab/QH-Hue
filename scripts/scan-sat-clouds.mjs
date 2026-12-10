#!/usr/bin/env node
/**
 * CB-125 review: quét khung có mây — MapLibre vs Leaflet cùng fitBounds.
 * Ghi URL tile + điểm mây (pixel sáng) + chụp.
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
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const VIEW = { width: 1366, height: 768 };
const PAD = { top: 40, bottom: 40, left: 40, right: 40 };

/** Khung quanh tâm — nửa cạnh độ (lng/lat) theo mức xem. */
const SITES = {
  hue: { lng: 107.5909, lat: 16.4637 },
  phuvang: { lng: 107.707, lat: 16.455 },
  aloi: { lng: 107.233, lat: 16.272 },
  phongdien: { lng: 107.364, lat: 16.582 }
};
/** Nửa cạnh theo Leaflet zoom (ước lượng ~ viewport 1366). */
const HALF = {
  10: 0.22,
  11: 0.11,
  12: 0.055,
  13: 0.028,
  14: 0.014
};

function bboxAt(site, z) {
  const h = HALF[z];
  return [[site.lng - h, site.lat - h * 0.85], [site.lng + h, site.lat + h * 0.85]];
}

function parseTile(url) {
  if (!/google\.(com|com\.vn)|googleapis|gstatic|khms/i.test(url)) return null;
  if (!/lyrs=s|vt\/lyrs=s|kh\?|maps\/vt/i.test(url) && !/lyrs=s/i.test(url)) {
    // vẫn nhận /vt/ không lyrs nếu là khms
    if (!/khms\d*\.google/i.test(url)) return null;
  }
  if (!/lyrs=s/i.test(url) && !/khms/i.test(url)) return null;
  if (/lyrs=h(?:&|$)/i.test(url)) return null; // nhãn
  const z = Number(/(?:[?&])z=(\d+)/i.exec(url)?.[1]);
  const x = Number(/(?:[?&])x=(\d+)/i.exec(url)?.[1]);
  const y = Number(/(?:[?&])y=(\d+)/i.exec(url)?.[1]);
  if (!Number.isFinite(z)) return null;
  let host = '';
  try { host = new URL(url).hostname; } catch { host = url.slice(0, 40); }
  const lyrs = /lyrs=([^&]+)/i.exec(url)?.[1] || '';
  const hl = /(?:[?&])hl=([^&]+)/i.exec(url)?.[1] || '';
  const scale = /(?:[?&])scale=([^&]+)/i.exec(url)?.[1] || '';
  const v = /(?:[?&])v=([^&]+)/i.exec(url)?.[1] || '';
  return { host, lyrs, z, x, y, hl, scale, v, url };
}

async function closeIntro(page) {
  await page.evaluate(() => {
    document.getElementById('overviewPanel')?.setAttribute('hidden', '');
    try { localStorage.setItem('qhhue_intro_off', '1'); } catch { /* */ }
    document.getElementById('introOverlay')?.remove();
    document.body.classList.remove('intro-open', 'overview-open');
    document.getElementById('btnOverview')?.setAttribute('aria-expanded', 'false');
  });
}

async function waitMap(page, engine) {
  if (engine === 'maplibre') {
    await page.waitForFunction(() => !!window.__maplibreProto?.map, { timeout: 120000 });
    await page.evaluate(async () => {
      const map = window.__maplibreProto.map;
      await new Promise((r) => {
        const t = setTimeout(r, 10000);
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
}

async function setPlanVisible(page, engine, on) {
  await page.evaluate(({ eng, on: want }) => {
    if (eng === 'maplibre') {
      const map = window.__maplibreProto?.map;
      const info = window.__maplibreProto?.paintInfo;
      if (want) {
        try {
          info?.setPlanVisible?.('qhpk_2000', true);
          info?.setPlanVisible?.('qhc_10000', true);
          info?.resync?.();
        } catch { /* */ }
      } else {
        try { info?.clearSchemeVisibility?.(); } catch { /* */ }
        try { window.__maplibreLots?.clear?.(); } catch { /* */ }
        for (const layer of map?.getStyle()?.layers || []) {
          const id = layer.id || '';
          if (/qhpk|qhct|qhc_|plan-|scheme|lot|tt16|cn_/i.test(id)) {
            try { map.setLayoutProperty(id, 'visibility', 'none'); } catch { /* */ }
          }
        }
      }
      return;
    }
    // Leaflet: bật/tắt qua qhLevel nếu có
    try {
      const sel = document.getElementById('qhLevelSelect');
      if (sel && want && sel.value !== 'qhpk') {
        sel.value = 'qhpk';
        sel.dispatchEvent(new Event('change', { bubbles: true }));
      }
    } catch { /* */ }
  }, { eng: engine, on });
}

async function lockFit(page, engine, bbox) {
  await page.evaluate(({ eng, bbox: b, pad }) => {
    if (eng === 'maplibre') {
      const map = window.__maplibreProto.map;
      map.stop();
      // Chặn fitCity tạm: gắn listener ghi đè
      if (!map.__satLock) {
        map.__satLock = (e) => {
          /* no-op marker */
        };
      }
      for (let i = 0; i < 6; i += 1) {
        map.fitBounds(b, { padding: pad, duration: 0, essential: true });
      }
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

async function forceReloadSat(page, engine) {
  await page.evaluate((eng) => {
    if (eng === 'maplibre') {
      const map = window.__maplibreProto.map;
      let vis = 'visible';
      try { vis = map.getLayoutProperty('basemap-sat-fill', 'visibility') || 'visible'; } catch { /* */ }
      const prev = map.getSource('basemap-sat');
      const tileSize = prev?.tileSize || 256;
      // Giữ đúng template đang dùng trên trang (đo URL thật, không thay hl).
      const tiles = (prev && prev.tiles && prev.tiles.length)
        ? [...prev.tiles]
        : [
          'https://mt0.google.com/vt/lyrs=s&hl=vi&x={x}&y={y}&z={z}',
          'https://mt1.google.com/vt/lyrs=s&hl=vi&x={x}&y={y}&z={z}',
          'https://mt2.google.com/vt/lyrs=s&hl=vi&x={x}&y={y}&z={z}',
          'https://mt3.google.com/vt/lyrs=s&hl=vi&x={x}&y={y}&z={z}'
        ];
      if (map.getLayer('basemap-sat-fill')) map.removeLayer('basemap-sat-fill');
      if (map.getSource('basemap-sat')) map.removeSource('basemap-sat');
      map.addSource('basemap-sat', {
        type: 'raster',
        tiles,
        tileSize,
        attribution: 'Anh Google'
      });
      const before = map.getLayer('slot-basemap') ? 'slot-basemap' : undefined;
      map.addLayer({ id: 'basemap-sat-fill', type: 'raster', source: 'basemap-sat' }, before);
      map.setLayoutProperty('basemap-sat-fill', 'visibility', vis);
      return;
    }
    const map = window.__qhMap;
    let url = 'https://mt{s}.google.com/vt/lyrs=s&x={x}&y={y}&z={z}';
    map.eachLayer((layer) => {
      if (layer?._url && /lyrs=s/i.test(String(layer._url))) {
        url = layer._url;
        try { map.removeLayer(layer); } catch { /* */ }
      }
    });
    window.L.tileLayer(url, {
      maxZoom: 22,
      maxNativeZoom: 22,
      subdomains: '0123',
      crossOrigin: 'anonymous'
    }).addTo(map);
  }, engine);
}

async function cloudScore(page, mapSel) {
  return page.evaluate(async (sel) => {
    const el = document.querySelector(sel) || document.querySelector('#map');
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    // Chụp vùng giữa map bằng canvas từ video/canvas nếu có
    const canvas = el.querySelector('canvas');
    let imgData;
    if (canvas) {
      const c = document.createElement('canvas');
      const w = Math.min(640, canvas.width);
      const h = Math.min(480, canvas.height);
      c.width = w;
      c.height = h;
      const ctx = c.getContext('2d');
      // lấy giữa
      const sx = Math.floor((canvas.width - w) / 2);
      const sy = Math.floor((canvas.height - h) / 2);
      ctx.drawImage(canvas, sx, sy, w, h, 0, 0, w, h);
      imgData = ctx.getImageData(0, 0, w, h).data;
    } else {
      // Leaflet: lấy tile images
      const imgs = [...el.querySelectorAll('img.leaflet-tile')].filter((i) => i.complete && i.naturalWidth);
      if (!imgs.length) return { brightPct: 0, n: 0 };
      const c = document.createElement('canvas');
      c.width = 512;
      c.height = 384;
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, c.width, c.height);
      // vẽ vài ô giữa
      let x = 0;
      for (const img of imgs.slice(0, 12)) {
        try {
          ctx.drawImage(img, x % 512, Math.floor(x / 512) * 128, 128, 128);
        } catch { /* tainted */ }
        x += 128;
      }
      imgData = ctx.getImageData(0, 0, c.width, c.height).data;
    }
    let bright = 0;
    let n = 0;
    for (let i = 0; i < imgData.length; i += 16) { // sample
      const r = imgData[i];
      const g = imgData[i + 1];
      const b = imgData[i + 2];
      const a = imgData[i + 3];
      if (a < 200) continue;
      n += 1;
      // mây: sáng + ít bão hòa
      const max = Math.max(r, g, b);
      const min = Math.min(r, g, b);
      const sat = max === 0 ? 0 : (max - min) / max;
      if (max >= 200 && sat < 0.22) bright += 1;
      else if (max >= 180 && sat < 0.15) bright += 1;
    }
    return { brightPct: n ? +(100 * bright / n).toFixed(2) : 0, n, sample: n };
  }, mapSel);
}

async function runOne(browser, { engine, siteKey, zLeaf, planOn, shot }) {
  const site = SITES[siteKey];
  const bbox = bboxAt(site, zLeaf);
  const ctx = await browser.newContext({
    viewport: VIEW,
    deviceScaleFactor: 1,
    userAgent: UA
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
  await waitMap(page, engine);
  await setPlanVisible(page, engine, planOn);

  for (let i = 0; i < 4; i += 1) {
    await lockFit(page, engine, bbox);
    await page.waitForTimeout(300);
  }

  capture = true;
  tiles.length = 0;
  await forceReloadSat(page, engine);
  await lockFit(page, engine, bbox);
  if (engine === 'maplibre') {
    await page.evaluate(async () => {
      const map = window.__maplibreProto.map;
      map.triggerRepaint();
      await new Promise((r) => {
        const t = setTimeout(r, 7000);
        map.once('idle', () => { clearTimeout(t); r(); });
      });
    });
  } else {
    await page.waitForTimeout(2000);
  }
  // khóa lại sau idle (fitCity có thể xen)
  await lockFit(page, engine, bbox);
  await page.waitForTimeout(800);

  const meta = await page.evaluate((eng) => {
    if (eng === 'maplibre') {
      const map = window.__maplibreProto.map;
      const c = map.getCenter();
      const b = map.getBounds();
      return {
        zoom: map.getZoom(),
        center: [c.lng, c.lat],
        bounds: [[b.getWest(), b.getSouth()], [b.getEast(), b.getNorth()]],
        tileSize: map.getSource('basemap-sat')?.tileSize
      };
    }
    const map = window.__qhMap;
    const c = map.getCenter();
    const b = map.getBounds();
    return {
      zoom: map.getZoom(),
      center: [c.lng, c.lat],
      bounds: [[b.getWest(), b.getSouth()], [b.getEast(), b.getNorth()]],
      tileSize: 256
    };
  }, engine);

  const score = await cloudScore(
    page,
    engine === 'maplibre' ? '.maplibregl-canvas, canvas.maplibregl-canvas, #map canvas' : '.leaflet-container'
  );

  let shotPath = null;
  let cropPath = null;
  if (shot) {
    const el = engine === 'maplibre'
      ? await page.$('#map, .maplibregl-map')
      : await page.$('#map, .leaflet-container');
    const tag = `${shot}-${engine}`;
    shotPath = path.join(OUT, `${tag}.png`);
    await (el || page).screenshot({ path: shotPath, type: 'png' });
    const box = await (el || page).boundingBox();
    if (box) {
      cropPath = path.join(OUT, `${tag}-crop.png`);
      await page.screenshot({
        path: cropPath,
        type: 'png',
        clip: {
          x: Math.max(0, box.x + box.width * 0.28),
          y: Math.max(0, box.y + box.height * 0.28),
          width: Math.min(box.width * 0.44, 560),
          height: Math.min(box.height * 0.44, 420)
        }
      });
    }
  }

  const zs = [...new Set(tiles.map((t) => t.z))].sort((a, b) => a - b);
  const samples = tiles.slice(0, 12).map((t) => ({
    host: t.host, lyrs: t.lyrs, z: t.z, x: t.x, y: t.y, hl: t.hl, scale: t.scale, v: t.v, url: t.url
  }));
  const keys = [...new Set(tiles.map((t) => `${t.z}/${t.x}/${t.y}`))];

  await ctx.close();
  return {
    engine,
    site: siteKey,
    zLeaf,
    planOn,
    ...meta,
    tileZ: zs,
    nReq: tiles.length,
    tileKeys: keys.slice(0, 40),
    samples,
    cloud: score,
    shotPath,
    cropPath,
    bbox
  };
}

async function main() {
  await mkdir(OUT, { recursive: true });
  const browser = await pw.chromium.launch({ headless: true, executablePath: chrome });
  const rows = [];
  const zooms = [10, 11, 12, 13, 14];
  const sites = Object.keys(SITES);

  // Quét nhanh: chỉ sat, không plan — tìm mây
  for (const siteKey of sites) {
    for (const zLeaf of zooms) {
      for (const engine of ['leaflet', 'maplibre']) {
        process.stderr.write(`scan ${engine} ${siteKey} z${zLeaf}\n`);
        try {
          const row = await runOne(browser, {
            engine,
            siteKey,
            zLeaf,
            planOn: false,
            shot: `scan-${siteKey}-z${zLeaf}`
          });
          rows.push(row);
          console.log(JSON.stringify({
            engine: row.engine,
            site: row.site,
            zLeaf: row.zLeaf,
            zoom: row.zoom,
            tileZ: row.tileZ,
            cloudPct: row.cloud?.brightPct,
            nReq: row.nReq,
            sample0: row.samples[0]?.url || null
          }));
        } catch (err) {
          console.log(JSON.stringify({ engine, site: siteKey, zLeaf, error: String(err?.message || err) }));
        }
      }
    }
  }

  // So lệch mây theo cặp
  const diffs = [];
  for (const siteKey of sites) {
    for (const zLeaf of zooms) {
      const lf = rows.find((r) => r.engine === 'leaflet' && r.site === siteKey && r.zLeaf === zLeaf && !r.error);
      const ml = rows.find((r) => r.engine === 'maplibre' && r.site === siteKey && r.zLeaf === zLeaf && !r.error);
      if (!lf || !ml) continue;
      const d = (ml.cloud?.brightPct || 0) - (lf.cloud?.brightPct || 0);
      diffs.push({
        site: siteKey,
        zLeaf,
        leafletZoom: lf.zoom,
        maplibreZoom: ml.zoom,
        zoomDelta: (lf.zoom ?? 0) - (ml.zoom ?? 0),
        leafletTileZ: lf.tileZ,
        maplibreTileZ: ml.tileZ,
        leafletCloud: lf.cloud?.brightPct,
        maplibreCloud: ml.cloud?.brightPct,
        cloudDelta: +d.toFixed(2),
        leafletUrl: lf.samples[0]?.url || null,
        maplibreUrl: ml.samples[0]?.url || null,
        leafletKeys: lf.tileKeys.slice(0, 8),
        maplibreKeys: ml.tileKeys.slice(0, 8)
      });
    }
  }
  diffs.sort((a, b) => b.cloudDelta - a.cloudDelta);

  await writeFile(path.join(OUT, 'cloud-scan.json'), JSON.stringify({ rows, diffs }, null, 2));
  await writeFile(path.join(OUT, 'cloud-diff-top.json'), JSON.stringify(diffs.slice(0, 15), null, 2));
  console.log('TOP_CLOUD_DELTA');
  console.log(JSON.stringify(diffs.slice(0, 10), null, 2));
  await browser.close();
}

main().catch((e) => { console.error(e); process.exit(1); });
