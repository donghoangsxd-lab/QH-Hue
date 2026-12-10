#!/usr/bin/env node
/**
 * CB-125 proof: cùng tâm + cùng tỷ lệ (LF z ↔ ML z−1), cùng trạng thái lớp.
 * sat: chỉ lyrs=s, tắt QHC + ranh + nhãn Google.
 * qhc: nền sat + QHC 1/25.000 (qhc25), tắt ranh + nhãn Google.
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
const ONLY = (process.argv.find((a) => a.startsWith('--only=')) || '').slice(7);

const FRAMES = [
  { id: 'phongdien-z12', lng: 107.364, lat: 16.582, zLeaf: 12 },
  { id: 'aloi-z12', lng: 107.233, lat: 16.272, zLeaf: 12 },
  { id: 'hue-z11', lng: 107.5909, lat: 16.4637, zLeaf: 11 }
].filter((f) => {
  if (!ONLY) return true;
  return ONLY.split(/[,+\s]+/).filter(Boolean).some((tok) => f.id.includes(tok));
});

function parseTile(url) {
  if (!/mt\d*\.google\.com|khms\d*\.google/i.test(url)) return null;
  const lyrs = /lyrs=([^&]+)/i.exec(url)?.[1] || '';
  if (!/^s$/i.test(lyrs)) return null;
  const z = Number(/(?:[?&])z=(\d+)/i.exec(url)?.[1]);
  const x = Number(/(?:[?&])x=(\d+)/i.exec(url)?.[1]);
  const y = Number(/(?:[?&])y=(\d+)/i.exec(url)?.[1]);
  if (!Number.isFinite(z)) return null;
  return {
    host: new URL(url).host,
    lyrs,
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

async function closeChrome(page) {
  await page.evaluate(() => {
    document.getElementById('overviewPanel')?.setAttribute('hidden', '');
    try { localStorage.setItem('qhhue_intro_off', '1'); } catch { /* */ }
    document.getElementById('introOverlay')?.remove();
    document.body.classList.remove('intro-open', 'overview-open');
    document.querySelectorAll('.intro-overlay,#introModal,#welcomeModal').forEach((el) => el.remove());
  });
}

async function boot(page, engine) {
  await page.addInitScript(() => {
    try { localStorage.setItem('qhhue_intro_off', '1'); } catch { /* */ }
  });
  await page.goto(`${BASE}/?engine=${engine === 'leaflet' ? 'leaflet' : 'maplibre'}&intro=0&_=${Date.now()}`, {
    waitUntil: 'domcontentloaded', timeout: 120000
  });
  await closeChrome(page);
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
  await closeChrome(page);
}

async function ensureGoogleSat(page, engine) {
  await page.evaluate(async (eng) => {
    const sel = document.getElementById('basemapSelect');
    if (sel && sel.value !== 'google') {
      sel.value = 'google';
      sel.dispatchEvent(new Event('change', { bubbles: true }));
    }
    const btn = document.getElementById('btnRoadLabels');
    if (btn?.classList.contains('active') || btn?.getAttribute('aria-pressed') === 'true') {
      btn.click();
    }
    if (eng === 'maplibre') {
      try {
        const mod = await import('./js/maplibre/basemapGl.js');
        await mod.selectBasemapGl?.('google');
        mod.setRoadLabelsGl?.(false);
      } catch { /* */ }
      const map = window.__maplibreProto?.map;
      if (map?.getLayer?.('basemap-labels-fill')) {
        map.setLayoutProperty('basemap-labels-fill', 'visibility', 'none');
      }
      if (map?.getLayer?.('basemap-sat-fill')) {
        map.setLayoutProperty('basemap-sat-fill', 'visibility', 'visible');
      }
    }
  }, engine);
}

async function hideAdminAndExtras(page, engine) {
  await page.evaluate((eng) => {
    for (const id of ['chk_bound', 'chk_admin', 'chk_ward', 'chkUrbanBoundary', 'chk_projects', 'chk_qhct', 'chk_qhc10', 'chk_qhpk']) {
      const el = document.getElementById(id);
      if (el && el.checked) {
        el.checked = false;
        el.dispatchEvent(new Event('change', { bubbles: true }));
      }
    }
    if (eng === 'maplibre') {
      const map = window.__maplibreProto.map;
      for (const layer of map.getStyle()?.layers || []) {
        const id = layer.id || '';
        if (/overlay-admin|urban|ward-label|plan-label|basemap-labels|ofm-/i.test(id)) {
          try { map.setLayoutProperty(id, 'visibility', 'none'); } catch { /* */ }
        }
      }
    }
  }, engine);
}

async function satOnly(page, engine) {
  await ensureGoogleSat(page, engine);
  await page.evaluate((eng) => {
    if (eng === 'maplibre') {
      const map = window.__maplibreProto.map;
      // Chặn sync/idle bật lại QHC25 + ranh + nhãn hybrid trong lúc proof sat-only.
      if (window.__maplibreAxes) {
        window.__maplibreAxes.syncAxisLayers = async () => {};
        window.__maplibreAxes.showAxis = async () => {};
      }
      try { window.__maplibreProto.paintInfo = { clearSchemeVisibility() {}, setPlanVisible() {}, resync() {} }; } catch { /* */ }
      try { window.__maplibreLots?.clear?.(); } catch { /* */ }
      for (const id of [
        'chk_qhc25', 'chk_qhc10', 'chk_qhct', 'chk_projects', 'chk_bound', 'chk_qhpk'
      ]) {
        const el = document.getElementById(id);
        if (el) el.checked = false;
      }
      for (const layer of [...(map.getStyle()?.layers || [])]) {
        const id = layer.id || '';
        if (id === 'basemap-sat-fill') {
          try { map.setLayoutProperty(id, 'visibility', 'visible'); } catch { /* */ }
          continue;
        }
        try { map.setLayoutProperty(id, 'visibility', 'none'); } catch { /* */ }
        if (/qhc25|overlay-admin|basemap-labels|plan-|qhpk|qhct|urban|ofm-/i.test(id)) {
          try { map.removeLayer(id); } catch { /* */ }
        }
      }
      document.getElementById('qhcDomSat')?.setAttribute('hidden', '');
      return;
    }
    const map = window.__qhMap;
    for (const id of ['chk_qhc25', 'chk_qhc10', 'chk_qhct', 'chk_projects', 'chk_bound']) {
      const el = document.getElementById(id);
      if (el) {
        el.checked = false;
        el.dispatchEvent(new Event('change', { bubbles: true }));
      }
    }
    const keep = [];
    const drop = [];
    map.eachLayer((layer) => {
      const url = layer?._url ? String(layer._url) : '';
      if (/lyrs=s(?:&|$)/i.test(url) && !/lyrs=h/i.test(url)) keep.push(layer);
      else drop.push(layer);
    });
    drop.forEach((layer) => { try { map.removeLayer(layer); } catch { /* */ } });
    if (!keep.length) {
      window.L.tileLayer('https://mt{s}.google.com/vt/lyrs=s&x={x}&y={y}&z={z}', {
        maxZoom: 22, maxNativeZoom: 22, subdomains: '0123', crossOrigin: 'anonymous'
      }).addTo(map);
    }
  }, engine);
}

async function showQhc25(page, engine) {
  await ensureGoogleSat(page, engine);
  await hideAdminAndExtras(page, engine);
  await page.evaluate(async (eng) => {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    document.querySelector('#layerMagTrack .is-current')?.click?.();
    await sleep(150);
    document.querySelector('#layerMagMenu [data-mag-go="quyhoach"]')?.click?.();
    await sleep(400);
    const sel = document.getElementById('qhLevelSelect');
    if (sel) {
      sel.value = 'qhc25';
      sel.dispatchEvent(new Event('change', { bubbles: true }));
    }
    const chk = document.getElementById('chk_qhc25');
    if (chk) {
      chk.checked = true;
      chk.dispatchEvent(new Event('change', { bubbles: true }));
    }
    if (eng === 'maplibre') {
      const map = window.__maplibreProto.map;
      try {
        await window.__maplibreAxes?.syncAxisLayers?.('quyhoach', { level: 'qhc25' });
      } catch { /* */ }
      // Chỉ nền sat + lớp vision QHC25 — không nhãn Google (lyrs=h), không ranh.
      for (const layer of map.getStyle()?.layers || []) {
        const id = layer.id || '';
        if (id === 'basemap-sat-fill' || /^axis-qhc25-vision/i.test(id)) {
          try { map.setLayoutProperty(id, 'visibility', 'visible'); } catch { /* */ }
          continue;
        }
        if (/basemap-labels|overlay-admin|ofm-|plan-|qhpk|qhct|qhc10|urban/i.test(id)) {
          try { map.setLayoutProperty(id, 'visibility', 'none'); } catch { /* */ }
        }
      }
      try {
        const mod = await import('./js/maplibre/basemapGl.js');
        mod.setRoadLabelsGl?.(false);
      } catch { /* */ }
    } else {
      // Leaflet: đảm bảo sat còn, QHC25 bật qua checkbox/level.
      const map = window.__qhMap;
      let hasSat = false;
      map.eachLayer((layer) => {
        const url = layer?._url ? String(layer._url) : '';
        if (/lyrs=s(?:&|$)/i.test(url)) hasSat = true;
      });
      if (!hasSat) {
        window.L.tileLayer('https://mt{s}.google.com/vt/lyrs=s&x={x}&y={y}&z={z}', {
          maxZoom: 22, maxNativeZoom: 22, subdomains: '0123', crossOrigin: 'anonymous'
        }).addTo(map);
      }
    }
    await sleep(800);
  }, engine);
}

async function lock(page, engine, frame) {
  const z = engine === 'maplibre' ? frame.zLeaf - 1 : frame.zLeaf;
  await page.evaluate(({ eng, f, z }) => {
    if (eng === 'maplibre') {
      const map = window.__maplibreProto.map;
      try { map.stop(); } catch { /* */ }
      // Chặn fitCityFrame / easeTo từ syncAxisLayers khi đang proof.
      try {
        map.fitBounds = () => map;
        map.easeTo = (o) => { map.jumpTo(o); return map; };
        map.flyTo = (o) => { map.jumpTo(o); return map; }
      } catch { /* */ }
      for (let i = 0; i < 8; i += 1) {
        map.jumpTo({ center: [f.lng, f.lat], zoom: z, pitch: 0, bearing: 0 });
      }
    } else {
      window.__qhMap.setView([f.lat, f.lng], z, { animate: false });
    }
  }, { eng: engine, f: frame, z });
}

async function waitTiles(page, engine) {
  if (engine === 'maplibre') {
    await page.evaluate(async () => {
      const map = window.__maplibreProto.map;
      await new Promise((r) => {
        const t = setTimeout(r, 8000);
        map.once('idle', () => { clearTimeout(t); r(); });
      });
    });
  } else {
    await page.waitForTimeout(2500);
  }
}

async function layerAudit(page, engine) {
  return page.evaluate((eng) => {
    if (eng === 'maplibre') {
      const map = window.__maplibreProto.map;
      const vis = (id) => {
        try { return map.getLayoutProperty(id, 'visibility') !== 'none'; } catch { return false; }
      };
      const src = map.getSource('basemap-sat');
      const tiles = src?.tiles || [];
      return {
        satVis: vis('basemap-sat-fill'),
        labelsVis: vis('basemap-labels-fill'),
        qhcVis: vis('axis-qhc25-vision-fill'),
        adminVis: vis('overlay-admin-line'),
        satTiles: tiles.slice(0, 2),
        labelsTiles: (map.getSource('basemap-labels')?.tiles || []).slice(0, 1)
      };
    }
    const map = window.__qhMap;
    const urls = [];
    let nOther = 0;
    map.eachLayer((layer) => {
      const url = layer?._url ? String(layer._url) : '';
      if (url) urls.push(url.slice(0, 120));
      else nOther += 1;
    });
    return { urls: urls.slice(0, 6), nOther };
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
    else await showQhc25(page, engine);

    for (let i = 0; i < 4; i += 1) {
      await lock(page, engine, frame);
      await page.waitForTimeout(150);
    }
    capture = true;
    tiles.length = 0;
    await lock(page, engine, frame);
    // Ép refresh sat source (cùng URL lyrs=s)
    await page.evaluate((eng) => {
      if (eng !== 'maplibre') return;
      const map = window.__maplibreProto.map;
      const tiles = [
        'https://mt0.google.com/vt/lyrs=s&x={x}&y={y}&z={z}',
        'https://mt1.google.com/vt/lyrs=s&x={x}&y={y}&z={z}',
        'https://mt2.google.com/vt/lyrs=s&x={x}&y={y}&z={z}',
        'https://mt3.google.com/vt/lyrs=s&x={x}&y={y}&z={z}'
      ];
      if (map.getLayer('basemap-sat-fill')) map.removeLayer('basemap-sat-fill');
      if (map.getSource('basemap-sat')) map.removeSource('basemap-sat');
      map.addSource('basemap-sat', { type: 'raster', tiles, tileSize: 256, attribution: 'G' });
      const before = map.getLayer('slot-basemap') ? 'slot-basemap' : undefined;
      map.addLayer({ id: 'basemap-sat-fill', type: 'raster', source: 'basemap-sat' }, before);
      if (map.getLayer('basemap-labels-fill')) {
        map.setLayoutProperty('basemap-labels-fill', 'visibility', 'none');
      }
    }, engine);
    if (mode === 'sat') await satOnly(page, engine);
    else await showQhc25(page, engine);
    await lock(page, engine, frame);
    await waitTiles(page, engine);
    await lock(page, engine, frame);
    // Khóa lớp ĐỒNG BỘ ngay trước screenshot — không chờ idle (sync module nội bộ vẫn chạy).
    if (mode === 'sat') {
      await page.evaluate(() => {
        const map = window.__maplibreProto?.map;
        if (!map) return;
        if (window.__maplibreAxes) {
          window.__maplibreAxes.syncAxisLayers = async () => {};
          window.__maplibreAxes.showAxis = async () => {};
        }
        for (const layer of [...(map.getStyle()?.layers || [])]) {
          const id = layer.id || '';
          if (id === 'basemap-sat-fill') {
            try { map.setLayoutProperty(id, 'visibility', 'visible'); } catch { /* */ }
            continue;
          }
          try { map.setLayoutProperty(id, 'visibility', 'none'); } catch { /* */ }
          if (/qhc25|overlay-admin|basemap-labels|plan-|qhpk|qhct|urban|ofm-|slot-planning|slot-admin|slot-labels/i.test(id)) {
            try { map.removeLayer(id); } catch { /* */ }
          }
        }
      });
      await satOnly(page, engine);
    } else {
      await showQhc25(page, engine);
      await page.evaluate(() => {
        const map = window.__maplibreProto?.map;
        if (!map?.getLayer?.('basemap-labels-fill')) return;
        try { map.setLayoutProperty('basemap-labels-fill', 'visibility', 'none'); } catch { /* */ }
      });
    }
    await lock(page, engine, frame);
    await closeChrome(page);

    const audit = await layerAudit(page, engine);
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
      audit,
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
      audit: out[engine].audit,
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
          audit: pair.leaflet.audit,
          url: pair.leaflet.samples[0] || null,
          keys: pair.leaflet.tileKeys.slice(0, 8)
        },
        maplibre: {
          zoom: pair.maplibre.zoom,
          tileZ: pair.maplibre.tileZ,
          cloud: pair.maplibre.cloud,
          audit: pair.maplibre.audit,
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
