#!/usr/bin/env node
/**
 * Evidence GT25 style parity — MapLibre (+ Leaflet optional).
 * Preview: node artifacts/preview-gcs-direct.mjs 8790
 * PORT=8790 CHROME_PATH=… node scripts/shot-gt25-style.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
function loadPlaywright() {
  try { return require('playwright-core'); }
  catch {
    try { return require('playwright'); }
    catch (e) { throw new Error(`Cần playwright: ${e.message}`); }
  }
}
const { chromium } = loadPlaywright();

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.resolve(root, process.env.OUT || 'docs/screenshots/gt25-style');
const PORT = Number(process.env.PORT || 8790);
const BASE = (process.env.SHOT_BASE || `http://127.0.0.1:${PORT}`).replace(/\/$/, '');
const CHROME = process.env.CHROME_PATH
  || (fs.existsSync(path.join(process.env.LOCALAPPDATA || '', 'ms-playwright/chromium-1255/chrome-win64/chrome.exe'))
    ? path.join(process.env.LOCALAPPDATA, 'ms-playwright/chromium-1255/chrome-win64/chrome.exe')
    : undefined);
const ENGINES = (process.env.ENGINES || 'maplibre,leaflet').split(',').map((s) => s.trim()).filter(Boolean);

fs.mkdirSync(OUT, { recursive: true });

const FRAMES = [
  { id: 'city-z11', center: [107.58, 16.45], zoom: 11 },
  // nội thành Huế: QL1 + Ga Huế + hub đầu mối
  { id: 'noi-thanh-z12', center: [107.588, 16.462], zoom: 12 },
  { id: 'noi-thanh-z15', center: [107.591, 16.462], zoom: 15 },
  // kinh tế Thừa Thiên
  { id: 'kinh-z13', center: [107.57, 16.495], zoom: 13 },
  { id: 'kinh-z15', center: [107.57, 16.495], zoom: 15 },
  { id: 'chanmay-z13', center: [107.92, 16.32], zoom: 13 },
  { id: 'chanmay-z15', center: [107.92, 16.32], zoom: 15 },
  { id: 'langco-z13', center: [108.08, 16.23], zoom: 13 },
  { id: 'langco-z15', center: [108.08, 16.23], zoom: 15 }
];

async function closeIntro(page) {
  await page.evaluate(() => {
    try { localStorage.setItem('qhhue_intro_off', '1'); } catch { /* */ }
    document.getElementById('overviewPanel')?.setAttribute('hidden', '');
    document.querySelectorAll('.intro-panel, #introPanel, #introOverlay').forEach((el) => {
      el.hidden = true;
      el.style.display = 'none';
    });
  }).catch(() => {});
}

async function waitReady(page, engine) {
  if (engine === 'maplibre') {
    await page.waitForFunction(() => {
      const m = window.__maplibreProto?.map || window.__maplibreMap;
      const axes = window.__maplibreAxes;
      return !!(m && axes?.bootSyncPending === false);
    }, null, { timeout: 180000 });
  } else {
    await page.waitForFunction(() => !!document.querySelector('#map.leaflet-container'), null, { timeout: 120000 });
  }
  await closeIntro(page);
  await page.waitForTimeout(1200);
}

async function enableAllGt25(page, engine) {
  await page.evaluate(async () => {
    document.querySelector('[data-main-tab="quyhoach"]')?.click();
    try {
      const ml = await import('/js/mapLevel.js');
      ml.setLevel?.('qhc25', { keepView: true });
    } catch { /* */ }
    const head = document.getElementById('chk_gt25');
    if (head && !head.checked) {
      head.checked = true;
      head.dispatchEvent(new Event('change', { bubbles: true }));
    }
    document.querySelector('[data-gt25-fold]')?.click();
    const box = document.getElementById('gt25Children');
    box?.querySelectorAll('input[type="checkbox"]').forEach((el) => {
      if (!el.checked) {
        el.checked = true;
        el.dispatchEvent(new Event('change', { bubbles: true }));
      }
    });
  });
  if (engine === 'maplibre') {
    await page.evaluate(async () => {
      try { await window.__maplibreQhcRoads?.refreshGt25?.(); } catch { /* */ }
    });
    // Đóng right panel để khung nhìn giống Leaflet
    await page.evaluate(() => {
      document.getElementById('btnCollapseRightPanel')?.click();
    });
  } else {
    // Leaflet: force load hub/road/water GIS layers
    await page.evaluate(async () => {
      try {
        const mod = await import('/js/mapEngine.js');
        if (mod?.map) window.__shotLeafletMap = mod.map;
      } catch { /* */ }
      document.getElementById('gt25Children')
        ?.querySelectorAll('input[type="checkbox"]')
        .forEach((el) => {
          el.checked = true;
          el.dispatchEvent(new Event('change', { bubbles: true }));
        });
    });
  }
  // Chờ màu fill refresh (TRAFFIC_WASH_EVENT → refreshQhc25VisionColors)
  await page.waitForTimeout(engine === 'leaflet' ? 6000 : 5000);
}

async function jump(page, engine, center, zoom) {
  await page.evaluate(({ eng, c, z }) => {
    if (eng === 'maplibre') {
      const m = window.__maplibreProto?.map || window.__maplibreMap;
      m?.jumpTo?.({ center: c, zoom: z });
      return;
    }
    const map = window.__shotLeafletMap;
    map?.setView?.([c[1], c[0]], z, { animate: false });
  }, { eng: engine, c: center, z: zoom });
  await page.waitForTimeout(1800);
}

async function clickLongRoad(page) {
  return page.evaluate(async () => {
    const m = window.__maplibreProto?.map || window.__maplibreMap;
    if (!m) return { ok: false, reason: 'no-map' };
    const layers = ['qhc-roads-25-hit', 'qhc-roads-25-stroke'].filter((id) => m.getLayer(id));
    if (!layers.length) return { ok: false, reason: 'no-layers' };
    // Tìm đoạn dài (QL) gần tâm
    const c = m.getCenter();
    const pt = m.project([c.lng, c.lat]);
    let best = null;
    for (let dx = -80; dx <= 80; dx += 20) {
      for (let dy = -80; dy <= 80; dy += 20) {
        const feats = m.queryRenderedFeatures([pt.x + dx, pt.y + dy], { layers }) || [];
        for (const f of feats) {
          const p = f.properties || {};
          if (p.c === 'ql' || p.c === 'ct' || (p.l || 0) > 5000) {
            best = { f, x: pt.x + dx, y: pt.y + dy, p };
            break;
          }
        }
        if (best) break;
      }
      if (best) break;
    }
    if (!best) {
      const any = m.queryRenderedFeatures({ layers }) || [];
      if (!any.length) return { ok: false, reason: 'no-feats' };
      const f = any[0];
      const g = f.geometry;
      const coord = g.type === 'LineString' ? g.coordinates[Math.floor(g.coordinates.length / 2)]
        : g.coordinates?.[0]?.[Math.floor((g.coordinates[0]?.length || 1) / 2)];
      if (!coord) return { ok: false, reason: 'no-coord' };
      const p2 = m.project(coord);
      best = { f, x: p2.x, y: p2.y, p: f.properties };
    }
    const el = m.getCanvas();
    const rect = el.getBoundingClientRect();
    const clientX = rect.left + best.x;
    const clientY = rect.top + best.y;
    el.dispatchEvent(new MouseEvent('click', {
      bubbles: true, clientX, clientY, view: window
    }));
    // Gọi trực tiếp qua query — đảm bảo chọn
    m.fire('click', {
      lngLat: m.unproject([best.x, best.y]),
      point: { x: best.x, y: best.y },
      originalEvent: { target: el }
    });
    await new Promise((r) => setTimeout(r, 400));
    const focus = m.getSource('qhc-roads-25-focus');
    const n = focus?._data?.features?.length
      ?? (m.querySourceFeatures('qhc-roads-25-focus') || []).length;
    return {
      ok: true,
      sel: best.p?._sel || best.p?.n || best.p?.c,
      focusN: n,
      popup: !!document.querySelector('.maplibregl-popup, .qhc-popup')
    };
  });
}

async function shotLegend(page, engine) {
  const box = await page.evaluate(() => {
    const el = document.querySelector('#legendPanel, .legend-panel, #legendHtkt, .cn-legend, .qr-legend');
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { x: r.x, y: r.y, w: r.width, h: r.height };
  });
  if (!box || box.w < 40) return false;
  await page.screenshot({
    path: path.join(OUT, `legend-${engine}.png`),
    clip: {
      x: Math.max(0, box.x),
      y: Math.max(0, box.y),
      width: Math.min(box.w, 420),
      height: Math.min(box.h, 520)
    }
  });
  return true;
}

async function runEngine(browser, engine) {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
  });
  const page = await context.newPage();
  const q = engine === 'leaflet' ? '?engine=leaflet' : '';
  await page.goto(`${BASE}/${q}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await waitReady(page, engine);
  if (engine === 'leaflet') {
    await page.evaluate(async () => {
      try {
        const mod = await import('/js/mapEngine.js');
        if (mod?.map) window.__shotLeafletMap = mod.map;
      } catch { /* */ }
    });
  }
  await enableAllGt25(page, engine);

  const report = { engine, frames: [], click: null, legend: false };

  for (const fr of FRAMES) {
    await jump(page, engine, fr.center, fr.zoom);
    const file = path.join(OUT, `${fr.id}-${engine}.png`);
    await page.screenshot({ path: file, fullPage: false });
    report.frames.push({ id: fr.id, file: path.basename(file) });
    console.log('shot', engine, fr.id);
  }

  // Labels/shields: vùng có QL1A + ĐT — đối chiếu 2 engine
  await jump(page, engine, [107.591, 16.462], 13);
  await page.screenshot({
    path: path.join(OUT, `labels-${engine}.png`),
    clip: { x: 380, y: 140, width: 760, height: 480 }
  });
  // Crop z15: đường QL1A nội thành
  await jump(page, engine, [107.591, 16.462], 15);
  await page.screenshot({
    path: path.join(OUT, `labels-z15-${engine}.png`),
    clip: { x: 380, y: 140, width: 760, height: 480 }
  });

  // Hubs z12 / z15 — center gần Ga Huế [107.578, 16.456] để có hub icon
  for (const z of [12, 15]) {
    await jump(page, engine, [107.578, 16.456], z);
    await page.screenshot({ path: path.join(OUT, `hubs-z${z}-${engine}.png`) });
  }

  report.legend = await shotLegend(page, engine);

  if (engine === 'maplibre') {
    const clickZooms = [];
    for (let z = 10; z <= 17; z++) {
      await jump(page, engine, [107.57, 16.47], z);
      const r = await clickLongRoad(page);
      await page.waitForTimeout(500);
      await page.screenshot({ path: path.join(OUT, `click-z${z}-maplibre.png`) });
      clickZooms.push({ z, ...r });
      console.log('click z', z, r);
    }
    report.click = clickZooms;
  }

  await context.close();
  return report;
}

const browser = await chromium.launch({
  headless: true,
  executablePath: CHROME,
  args: ['--disable-dev-shm-usage']
});
const all = [];
for (const eng of ENGINES) {
  try {
    all.push(await runEngine(browser, eng));
  } catch (err) {
    console.error('engine fail', eng, err);
    all.push({ engine: eng, error: String(err?.message || err) });
  }
}
await browser.close();
fs.writeFileSync(path.join(OUT, 'shot-report.json'), JSON.stringify({ base: BASE, at: new Date().toISOString(), all }, null, 2));
console.log('done →', OUT);
