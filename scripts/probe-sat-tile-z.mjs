#!/usr/bin/env node
/**
 * CB-125: đo z tile Google thực sự request — Leaflet vs MapLibre, DPR 1 / 1.25 / 2.
 *   node scripts/probe-sat-tile-z.mjs --base=http://127.0.0.1:8787
 */
import { createRequire } from 'node:module';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const require = createRequire(import.meta.url);

function arg(name, fallback = '') {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : fallback;
}

const BASE = (arg('base') || process.env.SHOT_BASE || 'http://127.0.0.1:8787').replace(/\/$/, '');
const OUT = arg('out') || path.join(root, 'docs/screenshots/sat-cloud');
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const VIEW = { width: 1366, height: 768 };

const SITES = {
  hue: { lng: 107.5909, lat: 16.4637, label: 'Hue-center' },
  aloi: { lng: 107.233, lat: 16.272, label: 'A-Luoi' },
  phongdien: { lng: 107.364, lat: 16.582, label: 'Phong-Dien' },
  phuvang: { lng: 107.707, lat: 16.455, label: 'Phu-Vang' }
};
const QUICK = process.argv.includes('--quick');
const ZOOMS = QUICK ? [13, 15] : [11, 13, 15, 17];
const DPRS = QUICK ? [1, 2] : [1, 1.25, 2];
const SITE_KEYS = QUICK ? ['hue', 'aloi', 'phongdien'] : Object.keys(SITES);

async function loadPw() {
  try { return require(path.join(root, 'node_modules/playwright-core')); }
  catch {
    try { return require('playwright-core'); }
    catch { return require('playwright'); }
  }
}

function parseGoogleZ(url) {
  // Google vt URL thường không có dấu ?: .../vt/lyrs=s&x=&y=&z=
  if (!/mt\d*\.google\.com/i.test(url)) return null;
  if (!/lyrs=s(?:&|$)/i.test(url)) return null;
  const m = /(?:[?&])z=(\d+)/i.exec(url);
  if (!m) return null;
  return Number(m[1]);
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
      const map = window.__maplibreProto?.map;
      if (!map) return;
      await new Promise((resolve) => {
        const t = setTimeout(resolve, 10000);
        map.once('idle', () => { clearTimeout(t); resolve(); });
      });
    });
    return;
  }
  await page.waitForFunction(() => !!window.L, { timeout: 120000 });
  await page.evaluate(async () => {
    const { map } = await import('./js/mapEngine.js');
    window.__qhMap = map;
  });
  await page.waitForFunction(() => typeof window.__qhMap?.setView === 'function', { timeout: 60000 });
}

async function setView(page, engine, site, zoom) {
  await page.evaluate(({ eng, site: s, zoom: z }) => {
    if (eng === 'maplibre') {
      const map = window.__maplibreProto?.map;
      if (!map) throw new Error('no maplibre');
      map.jumpTo({ center: [s.lng, s.lat], zoom: z, pitch: 0, bearing: 0 });
      return;
    }
    const map = window.__qhMap;
    if (!map) throw new Error('no leaflet');
    map.setView([s.lat, s.lng], z, { animate: false });
  }, { eng: engine, site, zoom });
}

async function readZoom(page, engine) {
  return page.evaluate((eng) => {
    if (eng === 'maplibre') {
      const map = window.__maplibreProto?.map;
      return {
        zoom: map?.getZoom?.() ?? null,
        center: map?.getCenter?.() ? [map.getCenter().lng, map.getCenter().lat] : null,
        pixelRatio: map?.getPixelRatio?.() ?? window.devicePixelRatio
      };
    }
    const map = window.__qhMap;
    const c = map?.getCenter?.();
    return {
      zoom: map?.getZoom?.() ?? null,
      center: c ? [c.lng, c.lat] : null,
      pixelRatio: window.devicePixelRatio
    };
  }, engine);
}

async function waitIdle(page, engine) {
  if (engine === 'maplibre') {
    await page.evaluate(async () => {
      const map = window.__maplibreProto?.map;
      if (!map) return;
      await new Promise((resolve) => {
        const t = setTimeout(resolve, 6000);
        map.once('idle', () => { clearTimeout(t); resolve(); });
      });
    });
  } else {
    await page.waitForTimeout(1200);
  }
}

async function probeOne(browser, { engine, dpr, siteKey, zoom, shot }) {
  const site = SITES[siteKey];
  const context = await browser.newContext({
    viewport: VIEW,
    deviceScaleFactor: dpr,
    userAgent: UA
  });
  await context.addInitScript(() => {
    try { navigator.serviceWorker?.getRegistrations?.().then((rs) => rs.forEach((r) => r.unregister())); } catch { /* */ }
  });
  const page = await context.newPage();
  const zs = new Set();
  const urls = [];
  let capture = false;
  page.on('request', (req) => {
    if (!capture) return;
    const z = parseGoogleZ(req.url());
    if (z == null || !Number.isFinite(z)) return;
    zs.add(z);
    if (urls.length < 40) urls.push(req.url());
  });

  const q = engine === 'leaflet' ? 'engine=leaflet' : 'engine=maplibre';
  await page.goto(`${BASE}/?${q}&intro=0&_=${Date.now()}`, {
    waitUntil: 'domcontentloaded',
    timeout: 180000
  });
  await closeIntro(page);
  await waitMap(page, engine);
  capture = true;
  zs.clear();
  await setView(page, engine, site, zoom);
  await waitIdle(page, engine);
  await setView(page, engine, site, zoom);
  await waitIdle(page, engine);
  const meta = await readZoom(page, engine);

  let shotPath = null;
  if (shot) {
    const mapEl = engine === 'maplibre'
      ? (await page.$('#map, .maplibregl-map'))
      : (await page.$('#map, .leaflet-container'));
    const target = mapEl || page;
    shotPath = path.join(OUT, `probe-${engine}-dpr${String(dpr).replace('.', '_')}-${site.label}-z${zoom}.png`);
    await target.screenshot({ path: shotPath, type: 'png' });
  }

  await context.close();
  return {
    engine,
    dpr,
    site: site.label,
    targetZoom: zoom,
    reportedZoom: meta.zoom,
    pixelRatio: meta.pixelRatio,
    tileZ: [...zs].sort((a, b) => a - b),
    sampleUrls: urls.slice(0, 8),
    shotPath
  };
}

async function main() {
  await mkdir(OUT, { recursive: true });
  const pw = await loadPw();
  const browser = await pw.chromium.launch({
    headless: true,
    executablePath: process.env.PLAYWRIGHT_CHROMIUM
      || path.join(process.env.LOCALAPPDATA || '', 'ms-playwright/chromium-1255/chrome-win64/chrome.exe')
  });

  const rows = [];
  // Full matrix would be huge; sample systematically then a denser DPR=2 Hue set.
  const plan = [];
  for (const dpr of DPRS) {
    for (const engine of ['leaflet', 'maplibre']) {
      for (const siteKey of SITE_KEYS) {
        for (const zoom of ZOOMS) {
          const shot = dpr === 2 && siteKey === 'hue' && (zoom === 13 || zoom === 15);
          plan.push({ engine, dpr, siteKey, zoom, shot });
        }
      }
    }
  }

  for (const step of plan) {
    process.stderr.write(`probe ${step.engine} dpr=${step.dpr} ${step.siteKey} z=${step.zoom}\n`);
    try {
      const row = await probeOne(browser, step);
      rows.push(row);
      console.log(JSON.stringify({
        engine: row.engine,
        dpr: row.dpr,
        site: row.site,
        targetZoom: row.targetZoom,
        reportedZoom: row.reportedZoom,
        tileZ: row.tileZ
      }));
    } catch (err) {
      console.log(JSON.stringify({
        engine: step.engine,
        dpr: step.dpr,
        site: SITES[step.siteKey].label,
        targetZoom: step.zoom,
        error: String(err?.message || err)
      }));
    }
  }

  const summaryPath = path.join(OUT, 'tile-z-probe.json');
  await writeFile(summaryPath, JSON.stringify({ base: BASE, view: VIEW, rows }, null, 2), 'utf8');
  await browser.close();
  console.log(`WROTE ${summaryPath} rows=${rows.length}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
