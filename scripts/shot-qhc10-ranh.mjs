#!/usr/bin/env node
/**
 * Bằng chứng ranh QHC 1/10.000 trung tâm: ML vs LF tại z11/13/15/17 + crop đè lên ranh phường.
 * Cần SHOT_BASE có /gcs (serve-local) để tô lô PMTiles — static thuần sẽ chỉ thấy ranh.
 * SHOT_BASE=http://127.0.0.1:8798 CHROME_PATH=... node scripts/shot-qhc10-ranh.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
function loadPw() {
  try { return require('playwright-core'); }
  catch { return require('playwright'); }
}
const { chromium } = loadPw();

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.resolve(root, process.env.OUT || 'docs/screenshots/qhc10-ranh');
const BASE = (process.env.SHOT_BASE || 'http://127.0.0.1:8798').replace(/\/$/, '');
const CHROME = process.env.CHROME_PATH
  || path.join(process.env.LOCALAPPDATA || '', 'ms-playwright/chromium-1255/chrome-win64/chrome.exe');

fs.mkdirSync(OUT, { recursive: true });

/** Cạnh đông ranh trung tâm (A3 Hương Thủy) — giao ranh phường/xã; trong viewport vẫn có tô SDĐ. */
const EDGE = { lng: 107.73469, lat: 16.40162 };
const ZOOMS = [11, 13, 15, 17];

async function closeIntro(page) {
  await page.evaluate(() => {
    try { localStorage.setItem('qhhue_intro_off', '1'); } catch { /* */ }
    document.getElementById('overviewPanel')?.setAttribute('hidden', '');
    document.getElementById('introOverlay')?.remove();
    document.body.classList.remove('intro-open', 'overview-open');
  }).catch(() => {});
}

async function ensureLeafletMap(page) {
  return page.evaluate(async () => {
    if (window.__qhMap?.getZoom) return true;
    try {
      const mod = await import('/js/mapEngine.js');
      window.__qhMap = mod.map;
      return !!window.__qhMap?.getZoom;
    } catch {
      return false;
    }
  });
}

async function waitMap(page, engine, ms = 90000) {
  if (engine === 'maplibre') {
    await page.waitForFunction(() => {
      const m = window.__maplibreProto?.map || window.__maplibreMap;
      const axes = window.__maplibreAxes;
      return !!(m && (m.loaded?.() || m.isStyleLoaded?.())
        && axes?.syncAxisLayers && axes.bootSyncPending === false);
    }, { timeout: ms }).catch(() => {});
  } else {
    await page.waitForFunction(() => !!window.L, { timeout: ms }).catch(() => {});
    for (let i = 0; i < 30; i += 1) {
      if (await ensureLeafletMap(page)) break;
      await page.waitForTimeout(1000);
    }
  }
  await page.waitForTimeout(1000);
}

async function openQhc10(page, engine) {
  await page.locator('#layerMagTrack [data-main-tab="quyhoach"]').click({ force: true }).catch(() => {});
  await page.waitForTimeout(500);
  // selectOption giữ UI đúng cấp (gán .value thuần dễ bị boot sync đè về qhc25).
  await page.locator('#qhLevelSelect').selectOption('qhc10').catch(() => {});
  await page.waitForTimeout(400);
  await page.evaluate(async (eng) => {
    const sel = document.getElementById('qhLevelSelect');
    if (sel) {
      sel.hidden = false;
      sel.value = 'qhc10';
      sel.dispatchEvent(new Event('change', { bubbles: true }));
    }
    if (eng === 'maplibre') {
      try {
        const ml = await import('/js/mapLevel.js');
        ml.setLevel?.('qhc10', { keepView: true });
      } catch { /* */ }
      try { await window.__maplibreAxes?.syncAxisLayers?.('quyhoach', { level: 'qhc10' }); } catch { /* */ }
      let r = null;
      for (let i = 0; i < 8; i += 1) {
        try { r = await window.__maplibreAxes?.ensureQhc10CatalogRanh?.(true); } catch (e) { r = { err: String(e) }; }
        if (r?.core && r?.n > 0 && !r.superseded && !r.stale) break;
        await new Promise((x) => setTimeout(x, 600));
      }
      try {
        const info = window.__maplibreProto?.paintInfo || window.__maplibrePaintInfo;
        info?.setPlanVisible?.('qhc_10000', true);
        try { info?.clearSchemeVisibility?.(); } catch { /* */ }
        info?.setSchemesVisible?.(['qhc-trung-tam'], true);
        info?.resync?.();
      } catch { /* */ }
      window.__qhc10RanhShot = r;
    } else {
      try {
        const chk = document.getElementById('chk_qhc10');
        if (chk && !chk.checked) {
          chk.checked = true;
          chk.dispatchEvent(new Event('change', { bubbles: true }));
        }
      } catch { /* */ }
    }
  }, engine);
  await page.waitForFunction(
    () => (document.getElementById('qhLevelSelect')?.value || '') === 'qhc10',
    { timeout: 15000 }
  ).catch(() => {});
  await page.waitForTimeout(2000);
}

async function jump(page, engine, mlZ) {
  const lfZ = mlZ + 1;
  if (engine === 'leaflet') await ensureLeafletMap(page);
  if (engine === 'maplibre') {
    await page.locator('#qhLevelSelect').selectOption('qhc10').catch(() => {});
  }
  await page.evaluate(({ eng, mlZ: z, lfZ: lz, lng, lat }) => {
    if (eng === 'maplibre') {
      const m = window.__maplibreProto?.map || window.__maplibreMap;
      m?.jumpTo?.({ center: [lng, lat], zoom: z });
    } else {
      const m = window.__qhMap || window.__leafletMap;
      if (m?.setView) m.setView([lat, lng], lz, { animate: false });
    }
  }, { eng: engine, mlZ, lfZ, ...EDGE });
  await page.waitForTimeout(engine === 'maplibre' ? 2800 : 1800);
  if (engine === 'maplibre') {
    await page.evaluate(async () => {
      const map = window.__maplibreProto?.map || window.__maplibreMap;
      if (!map) return;
      await new Promise((r) => {
        const t = setTimeout(r, 8000);
        map.once('idle', () => { clearTimeout(t); r(); });
      });
      try {
        const ml = await import('/js/mapLevel.js');
        ml.setLevel?.('qhc10', { keepView: true });
      } catch { /* */ }
      try {
        await window.__maplibreAxes?.syncAxisLayers?.('quyhoach', { level: 'qhc10' });
      } catch { /* */ }
      try {
        const info = window.__maplibreProto?.paintInfo;
        info?.setPlanVisible?.('qhc_10000', true);
        info?.setSchemesVisible?.(['qhc-trung-tam'], true);
        info?.resync?.();
      } catch { /* */ }
      try { window.__qhc10RanhShot = await window.__maplibreAxes?.ensureQhc10CatalogRanh?.(true); } catch { /* */ }
      // Chờ tô lô PMTiles (cần /gcs).
      for (let i = 0; i < 10; i += 1) {
        const fillLayers = (map.getStyle()?.layers || [])
          .map((l) => l.id)
          .filter((id) => /plan-qhc_10000-(solid|pat-|white|fill)/i.test(id)
            && !/outline|line|ranh|label|highlight/i.test(id)
            && map.getLayoutProperty(id, 'visibility') !== 'none');
        const n = fillLayers.length
          ? (map.queryRenderedFeatures({ layers: fillLayers }) || []).length
          : 0;
        window.__qhc10FillN = n;
        if (n > 0) break;
        await new Promise((x) => setTimeout(x, 700));
      }
    });
  }
}

async function probe(page, engine) {
  return page.evaluate((eng) => {
    if (eng !== 'maplibre') {
      const m = window.__qhMap || window.__leafletMap;
      return { engine: 'leaflet', z: m?.getZoom?.() ?? null, ensure: null };
    }
    const map = window.__maplibreProto?.map || window.__maplibreMap;
    const lineId = 'axis-qhc10-catalog-ranh-line';
    const adminId = 'overlay-admin-line';
    const order = (map?.getStyle?.()?.layers || []).map((l) => l.id);
    const iLine = order.indexOf(lineId);
    const iAdmin = order.indexOf(adminId);
    const ensure = window.__qhc10RanhShot || null;
    let rendered = 0;
    let fillN = window.__qhc10FillN || 0;
    let vis = null;
    try {
      if (map?.getLayer?.(lineId)) {
        vis = map.getLayoutProperty(lineId, 'visibility');
        rendered = (map.queryRenderedFeatures({ layers: [lineId] }) || []).length;
      }
      const fillLayers = (map?.getStyle?.()?.layers || [])
        .map((l) => l.id)
        .filter((id) => /plan-qhc_10000-(solid|pat-|white|fill)/i.test(id)
          && !/outline|line|ranh|label|highlight/i.test(id)
          && map.getLayoutProperty(id, 'visibility') !== 'none');
      if (fillLayers.length) {
        fillN = (map.queryRenderedFeatures({ layers: fillLayers }) || []).length;
      }
    } catch { /* */ }
    return {
      engine: 'maplibre',
      z: map?.getZoom?.() ?? null,
      feats: ensure?.n || 0,
      trung: !!ensure?.core,
      trungSource: ensure?.core ? 'khung' : null,
      rendered,
      fillN,
      lotsOn: fillN > 0,
      vis,
      lineAboveAdmin: iLine > iAdmin && iAdmin >= 0,
      iLine,
      iAdmin,
      sel: document.getElementById('qhLevelSelect')?.value || null,
      ensure
    };
  }, engine);
}

async function shotEngine(browser, engine) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const url = `${BASE}/?engine=${engine}&intro=0&_=${Date.now()}`;
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await closeIntro(page);
  await waitMap(page, engine);
  await openQhc10(page, engine);
  const report = { engine, frames: [] };
  const tag = engine === 'maplibre' ? 'ml' : 'lf';
  for (const z of ZOOMS) {
    await jump(page, engine, z);
    const info = await probe(page, engine);
    const name = `qhc10-trungtam-${tag}-z${z}.png`;
    const file = path.join(OUT, name);
    await page.screenshot({ path: file, fullPage: false });
    report.frames.push({ name, z, info, bytes: fs.statSync(file).size });
  }
  await jump(page, engine, 15);
  const cropName = `qhc10-trungtam-${tag}-over-ward-crop.png`;
  const cropFile = path.join(OUT, cropName);
  await page.screenshot({
    path: cropFile,
    clip: { x: 440, y: 260, width: 400, height: 280 }
  });
  report.frames.push({
    name: cropName,
    z: 15,
    crop: true,
    info: await probe(page, engine),
    bytes: fs.statSync(cropFile).size
  });
  await page.close();
  return report;
}

function md5File(p) {
  return crypto.createHash('md5').update(fs.readFileSync(p)).digest('hex');
}

const browser = await chromium.launch({
  headless: true,
  executablePath: fs.existsSync(CHROME) ? CHROME : undefined
});

const reports = [];
try {
  reports.push(await shotEngine(browser, 'maplibre'));
  reports.push(await shotEngine(browser, 'leaflet'));
} finally {
  await browser.close();
}

const files = fs.readdirSync(OUT).filter((f) => f.endsWith('.png'));
const hashes = {};
const dupes = [];
for (const f of files) {
  const h = md5File(path.join(OUT, f));
  if (hashes[h]) dupes.push([hashes[h], f]);
  else hashes[h] = f;
}

const summary = {
  at: new Date().toISOString(),
  base: BASE,
  edge: EDGE,
  reports,
  png: files.length,
  uniqueMd5: Object.keys(hashes).length,
  dupes
};
fs.writeFileSync(path.join(OUT, 'shot-report.json'), `${JSON.stringify(summary, null, 2)}\n`);
console.log(JSON.stringify(summary, null, 2));
if (dupes.length) {
  console.error('md5 duplicates', dupes);
  process.exit(1);
}
const ml = reports.find((r) => r.engine === 'maplibre');
const bad = ml?.frames?.find((f) => f.info && f.info.trung === false);
if (bad) {
  console.error('missing qhc-trung-tam in catalog ranh', bad);
  process.exit(1);
}
const noLots = ml?.frames?.find((f) => f.info && f.info.lotsOn === false && f.z >= 11);
if (noLots) {
  console.error('ML missing qhc_10000 lot fills (cần /gcs proxy)', noLots);
  process.exit(1);
}
console.log('shot-qhc10-ranh ok', OUT);
