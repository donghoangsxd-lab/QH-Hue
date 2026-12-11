#!/usr/bin/env node
/**
 * Bằng chứng ranh QHC 1/10.000 trung tâm: ML vs LF tại z11/13/15/17 + crop đè lên ranh phường.
 * SHOT_BASE=http://127.0.0.1:8799 CHROME_PATH=... node scripts/shot-qhc10-ranh.mjs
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
const BASE = (process.env.SHOT_BASE || 'http://127.0.0.1:8799').replace(/\/$/, '');
const CHROME = process.env.CHROME_PATH
  || path.join(process.env.LOCALAPPDATA || '', 'ms-playwright/chromium-1255/chrome-win64/chrome.exe');

fs.mkdirSync(OUT, { recursive: true });

/** Cạnh ranh trung tâm giao ranh phường (phía nam lõi). */
const EDGE = { lng: 107.5848, lat: 16.4215 };
const ZOOMS = [11, 13, 15, 17];

async function closeIntro(page) {
  await page.evaluate(() => {
    try { localStorage.setItem('qhhue_intro_off', '1'); } catch { /* */ }
    document.getElementById('overviewPanel')?.setAttribute('hidden', '');
    document.getElementById('introOverlay')?.remove();
    document.body.classList.remove('intro-open', 'overview-open');
  }).catch(() => {});
}

async function waitMap(page, engine, ms = 90000) {
  await page.waitForFunction((eng) => {
    if (eng === 'maplibre') {
      const m = window.__maplibreProto?.map || window.__maplibreMap;
      return !!(m && (m.loaded?.() || m.isStyleLoaded?.()));
    }
    return !!(window.L && (window.map || document.querySelector('#map')));
  }, engine, { timeout: ms }).catch(() => {});
  await page.waitForTimeout(1000);
}

async function openQhc10(page, engine) {
  await page.locator('#layerMagTrack [data-main-tab="quyhoach"]').click({ force: true }).catch(() => {});
  await page.waitForTimeout(500);
  await page.evaluate(async (eng) => {
    const sel = document.getElementById('qhLevelSelect');
    if (sel) {
      sel.hidden = false;
      sel.value = 'qhc10';
      sel.dispatchEvent(new Event('change', { bubbles: true }));
    }
    if (eng === 'maplibre') {
      try { await window.__maplibreAxes?.syncAxisLayers?.('quyhoach', { level: 'qhc10' }); } catch { /* */ }
      let r = null;
      try { r = await window.__maplibreAxes?.ensureQhc10CatalogRanh?.(true); } catch (e) { r = { err: String(e) }; }
      try {
        const info = window.__maplibreProto?.paintInfo || window.__maplibrePaintInfo;
        info?.setPlanVisible?.('qhc_10000', true);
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
  await page.waitForTimeout(2500);
}

async function jump(page, engine, mlZ) {
  const lfZ = mlZ + 1;
  await page.evaluate(({ eng, mlZ: z, lfZ: lz, lng, lat }) => {
    if (eng === 'maplibre') {
      const m = window.__maplibreProto?.map || window.__maplibreMap;
      m?.jumpTo?.({ center: [lng, lat], zoom: z });
    } else {
      const m = window.map || window.__leafletMap;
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
      try { window.__qhc10RanhShot = await window.__maplibreAxes?.ensureQhc10CatalogRanh?.(true); } catch { /* */ }
    });
  }
}

async function probe(page, engine) {
  return page.evaluate((eng) => {
    if (eng !== 'maplibre') {
      const m = window.map || window.__leafletMap;
      return { engine: 'leaflet', z: m?.getZoom?.() ?? null, ensure: null };
    }
    const map = window.__maplibreProto?.map || window.__maplibreMap;
    const lineId = 'axis-qhc10-catalog-ranh-line';
    const adminId = 'overlay-admin-line';
    const order = (map?.getStyle?.()?.layers || []).map((l) => l.id);
    const iLine = order.indexOf(lineId);
    const iAdmin = order.indexOf(adminId);
    let feats = 0;
    let trung = false;
    let trungSource = null;
    try {
      const src = map?.getSource?.('axis-qhc10-catalog-ranh');
      const data = src?._data || src?._options?.data;
      const list = data?.features || [];
      feats = list.length;
      const hit = list.find((f) => f.properties?.slug === 'qhc-trung-tam');
      trung = !!hit;
      trungSource = hit?.properties?.source || null;
    } catch { /* */ }
    let rendered = 0;
    try {
      if (map?.getLayer?.(lineId)) {
        rendered = (map.queryRenderedFeatures({ layers: [lineId] }) || []).length;
      }
    } catch { /* */ }
    return {
      engine: 'maplibre',
      z: map?.getZoom?.() ?? null,
      feats,
      trung,
      trungSource,
      rendered,
      lineAboveAdmin: iLine > iAdmin && iAdmin >= 0,
      iLine,
      iAdmin,
      ensure: window.__qhc10RanhShot || null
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
console.log('shot-qhc10-ranh ok', OUT);
