#!/usr/bin/env node
/**
 * Chụp A–F MapLibre + Leaflet cùng khung (cùng tâm; zoom ML = Leaflet − 1).
 * Click thật dock/mag + droplist. Không gọi showAxis nội bộ.
 *
 *   node scripts/maplibre-axes/shot-axes.mjs --base=https://…workers.dev
 */
import { createRequire } from 'node:module';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '../..');
const require = createRequire(import.meta.url);

function arg(name, fallback = '') {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : fallback;
}

const BASE = (arg('base') || process.env.PARITY_BASE_URL
  || 'https://cursor-maplibre-axes-panels-188c-qh-hue.donghoangsxd.workers.dev').replace(/\/$/, '');
const OUT = arg('out') || path.join(root, 'docs/screenshots/maplibre-axes');
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

/** Cùng khung: tâm Huế; Leaflet z=11 → MapLibre z=10 (tile 512 vs 256). */
const FRAME = { lat: 16.4637, lng: 107.5905, leafletZ: 11, maplibreZ: 10 };

const AXES = [
  { id: 'hanhchinh', file: 'a-hanh-chinh' },
  { id: 'quyhoach', file: 'b-quy-hoach', level: 'qhpk' },
  { id: 'hatang', file: 'c-htkt' },
  { id: 'xahoi', file: 'd-htxh' },
  { id: 'kientruc', file: 'e-kien-truc' },
  { id: 'dautu', file: 'f-dau-tu' }
];

async function loadPw() {
  try { return require(path.join(root, 'node_modules/playwright-core')); }
  catch { return require('playwright-core'); }
}

async function closeIntro(page) {
  await page.evaluate(() => {
    document.getElementById('overviewPanel')?.setAttribute('hidden', '');
    try { localStorage.setItem('qhhue_intro_off', '1'); } catch { /* */ }
    document.getElementById('introOverlay')?.remove();
    document.body.classList.remove('intro-open', 'overview-open');
  });
}

async function setFrame(page, engine) {
  const z = engine === 'maplibre' ? FRAME.maplibreZ : FRAME.leafletZ;
  await page.evaluate(({ lat, lng, z, engine }) => {
    if (engine === 'maplibre') {
      const map = window.__maplibreProto?.map;
      try { map?.jumpTo?.({ center: [lng, lat], zoom: z }); } catch { /* */ }
      if (!document.body.classList.contains('compare-on')) document.body.classList.remove('plan-on');
      return;
    }
    const m = window.__qhParityMap || window.map;
    try { m?.setView?.([lat, lng], z, { animate: false }); } catch { /* */ }
  }, { ...FRAME, z, engine });
}

async function waitIdle(page, engine, ms = 8000) {
  if (engine !== 'maplibre') {
    await page.waitForTimeout(800);
    return;
  }
  await page.evaluate(async (timeout) => {
    const map = window.__maplibreProto?.map;
    if (!map) return;
    try { map.resize(); } catch { /* */ }
    await new Promise((r) => {
      const t = setTimeout(r, timeout);
      map.once('idle', () => { clearTimeout(t); r(); });
    });
  }, ms).catch(() => {});
}

async function openAxis(page, axis) {
  const dock = page.locator(`#axisDock [data-axis-dock="${axis}"]`);
  if (await dock.count()) await dock.first().click({ force: true }).catch(() => {});
  await page.waitForTimeout(200);
  const on = await page.evaluate(
    (want) => document.getElementById('layerMain')?.dataset?.active === want,
    axis
  );
  if (!on) {
    await page.locator('#layerMagTrack .is-current').click({ force: true }).catch(() => {});
    await page.waitForTimeout(100);
    await page.locator(`#layerMagMenu:not([hidden]) [data-mag-go="${axis}"]`).click({ force: true }).catch(() => {});
  }
}

async function syncAxis(page, axis, level) {
  await page.evaluate(async ({ axis: ax, level: lv }) => {
    if (lv) {
      const sel = document.getElementById('qhLevelSelect');
      if (sel && sel.value !== lv) {
        sel.value = lv;
        sel.dispatchEvent(new Event('change', { bubbles: true }));
      }
    }
    if (window.__maplibreAxes?.syncAxisLayers) {
      return window.__maplibreAxes.syncAxisLayers(ax, { level: lv || selValue() });
    }
    function selValue() { return document.getElementById('qhLevelSelect')?.value; }
    return null;
  }, { axis, level }).catch(() => null);
}

async function probe(page, axis) {
  return page.evaluate((ax) => {
    const active = document.getElementById('layerMain')?.dataset?.active;
    const pane = document.querySelector(`#layerMain [data-main-pane="${ax}"]`);
    const text = (pane?.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 100);
    const counted = window.__maplibreAxes?.countAxisFeatures?.(ax) || null;
    const last = window.__maplibreAxesLast || null;
    const cn = window.__maplibreInfra?.getCnLayers?.() || [];
    return {
      active,
      textLen: (pane?.innerText || '').length,
      head: text,
      counted,
      last,
      cnReady: cn,
      level: document.getElementById('qhLevelSelect')?.value || ''
    };
  }, axis);
}

async function shotEngine(browser, engine) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, userAgent: UA });
  const url = engine === 'maplibre'
    ? `${BASE}/?engine=maplibre&intro=0`
    : `${BASE}/?intro=0`;
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 180000 });
  if (engine === 'maplibre') {
    await page.waitForFunction(() => !!window.__maplibreProto?.map, null, { timeout: 180000 });
    await page.waitForFunction(() => !!window.__maplibreAxes, null, { timeout: 120000 }).catch(() => {});
  } else {
    await page.waitForFunction(() => !!document.querySelector('#map.leaflet-container'), null, { timeout: 180000 });
  }
  await closeIntro(page);
  await setFrame(page, engine);
  await waitIdle(page, engine, 10000);

  const results = [];
  for (const ax of AXES) {
    await openAxis(page, ax.id);
    if (engine === 'maplibre') {
      if (ax.level) await page.locator('#qhLevelSelect').selectOption(ax.level).catch(() => {});
      await syncAxis(page, ax.id, ax.level);
    }
    await setFrame(page, engine);
    await waitIdle(page, engine, 8000);
    const meta = engine === 'maplibre' ? await probe(page, ax.id) : {
      active: await page.evaluate((a) => document.getElementById('layerMain')?.dataset?.active, ax.id),
      head: await page.evaluate((a) => (document.querySelector(`#layerMain [data-main-pane="${a}"]`)?.innerText || '').slice(0, 80), ax.id)
    };
    const file = `${engine}-${ax.file}.png`;
    await page.screenshot({ path: path.join(OUT, file), fullPage: false });
    results.push({ engine, axis: ax.id, file, ...meta });
  }

  if (engine === 'maplibre') {
    await openAxis(page, 'hatang');
    await syncAxis(page, 'hatang');
    await setFrame(page, engine);
    await waitIdle(page, engine, 10000);
    const before = await probe(page, 'hatang');
    await page.screenshot({ path: path.join(OUT, 'maplibre-c-before-toggle.png'), fullPage: false });
    await page.evaluate(() => {
      const api = window.__maplibreInfra;
      for (const key of (api?.getCnLayers?.() || [])) {
        try { api.setLayerVisible(key, false); } catch { /* */ }
      }
      try { api?.setLayerVisible?.('roads', false); } catch { /* */ }
    });
    await waitIdle(page, engine, 6000);
    const after = await probe(page, 'hatang');
    await page.screenshot({ path: path.join(OUT, 'maplibre-c-after-toggle.png'), fullPage: false });
    results.push({
      engine,
      axis: 'hatang-toggle',
      beforeFeats: before.counted?.n,
      afterFeats: after.counted?.n,
      cnReady: before.cnReady
    });
  }

  // B: qhc25 (raster) vs qhpk (PMTiles)
  await openAxis(page, 'quyhoach');
  if (engine === 'maplibre') {
    await page.locator('#qhLevelSelect').selectOption('qhc25').catch(() => {});
    await syncAxis(page, 'quyhoach', 'qhc25');
  } else {
    await page.locator('#qhLevelSelect').selectOption('qhc25').catch(() => {});
  }
  await setFrame(page, engine);
  await waitIdle(page, engine, 8000);
  const p25 = engine === 'maplibre' ? await probe(page, 'quyhoach') : null;
  await page.screenshot({ path: path.join(OUT, `${engine}-b-qhc25.png`), fullPage: false });

  if (engine === 'maplibre') {
    await page.locator('#qhLevelSelect').selectOption('qhpk').catch(() => {});
    await syncAxis(page, 'quyhoach', 'qhpk');
  } else {
    await page.locator('#qhLevelSelect').selectOption('qhpk').catch(() => {});
  }
  await setFrame(page, engine);
  await waitIdle(page, engine, 10000);
  const ppk = engine === 'maplibre' ? await probe(page, 'quyhoach') : null;
  await page.screenshot({ path: path.join(OUT, `${engine}-b-qhpk.png`), fullPage: false });
  results.push({ engine, axis: 'b-levels', qhc25: p25, qhpk: ppk });

  const paintMs = engine === 'maplibre'
    ? await page.evaluate(() => window.__maplibreMetrics?.afterLoad?.ms ?? null)
    : null;
  await page.close();
  return { results, paintMs, frame: FRAME };
}

async function main() {
  await mkdir(OUT, { recursive: true });
  const pw = await loadPw();
  const browser = await pw.chromium.launch({
    headless: true,
    executablePath: process.env.CHROME_PATH || undefined
  });
  const report = { base: BASE, at: new Date().toISOString(), frame: FRAME, engines: {} };
  try {
    for (const engine of ['maplibre', 'leaflet']) {
      report.engines[engine] = await shotEngine(browser, engine);
    }
  } finally {
    await browser.close();
  }
  await writeFile(path.join(OUT, 'shot-report.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
}

main().catch((err) => { console.error(err); process.exit(1); });
