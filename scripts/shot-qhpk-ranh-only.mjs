#!/usr/bin/env node
/**
 * Chụp lại LF/ML ranh QHPK (city z12 + Kinh thành) — bật đúng trục QHPK.
 * SHOT_BASE=... CHROME_PATH=... node scripts/shot-qhpk-ranh-only.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
function loadPw() {
  try { return require('playwright-core'); }
  catch { return require('playwright'); }
}
const { chromium } = loadPw();

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.resolve(root, process.env.OUT || 'docs/screenshots/gt25-clip');
const BASE = (process.env.SHOT_BASE || 'http://127.0.0.1:8787').replace(/\/$/, '');
const CHROME = process.env.CHROME_PATH
  || path.join(process.env.LOCALAPPDATA || '', 'ms-playwright/chromium-1255/chrome-win64/chrome.exe');

fs.mkdirSync(OUT, { recursive: true });

const CITY = [107.45, 16.35, 107.75, 16.55];
const KINH = [107.54, 16.47, 107.60, 16.52];
const PAD = { top: 40, bottom: 40, left: 40, right: 40 };

async function closeIntro(page) {
  await page.evaluate(() => {
    try { localStorage.setItem('qhhue_intro_off', '1'); } catch { /* */ }
    document.getElementById('overviewPanel')?.setAttribute('hidden', '');
    document.getElementById('introOverlay')?.remove();
    document.body.classList.remove('intro-open', 'overview-open');
  }).catch(() => {});
}

async function waitIdle(page, ms = 20000) {
  await page.waitForFunction(() => {
    const eng = window.__qhMapEngine;
    if (eng === 'maplibre') {
      const m = window.__maplibreProto?.map || window.__maplibreMap;
      return !!(m && m.loaded?.());
    }
    return !!(window.L && document.querySelector('#map'));
  }, { timeout: ms }).catch(() => {});
  await page.waitForTimeout(1000);
}

async function openQuyHoach(page) {
  await page.locator('#layerMagTrack [data-main-tab="quyhoach"]').click({ force: true }).catch(() => {});
  await page.evaluate(() => {
    document.querySelector('[data-main-tab="quyhoach"]')?.click();
    const main = document.getElementById('layerMain');
    if (main) main.dataset.active = 'quyhoach';
  }).catch(() => {});
  await page.waitForTimeout(500);
}

async function enableQhpk(page, engine) {
  await openQuyHoach(page);
  if (engine === 'maplibre') {
    const stats = await page.evaluate(async () => {
      const axes = window.__maplibreAxes;
      const info = window.__maplibreProto?.paintInfo || window.__maplibrePaintInfo;
      // Droplist + LEVEL_EVENT
      const sel = document.getElementById('qhLevelSelect');
      if (sel) {
        sel.hidden = false;
        sel.value = 'qhpk';
        sel.dispatchEvent(new Event('change', { bubbles: true }));
      }
      try { axes?.applyLevelToGl?.('qhpk'); } catch { /* */ }
      try {
        info?.clearSchemeVisibility?.();
        info?.setPlanVisible?.('qhpk_2000', true);
        info?.setPlanVisible?.('qhct_500', false);
        info?.setPlanVisible?.('qhc_10000', false);
        info?.setPlanVisible?.('ranh_do_an', true);
        info?.styleRanhForCap?.(null);
        info?.resync?.();
      } catch { /* */ }
      // Catalog ranh đỏ — API export qua init
      let ranh = null;
      try {
        const mod = axes?.ensureQhpkCatalogRanh
          || window.__maplibreQhpkRanh?.ensureQhpkCatalogRanh;
        if (typeof mod === 'function') {
          ranh = await mod(true, {
            map: window.__maplibreProto?.map || window.__maplibreMap,
            paintInfo: () => info
          });
        }
      } catch (e) {
        ranh = { err: String(e) };
      }
      await new Promise((r) => setTimeout(r, 1500));
      const map = window.__maplibreProto?.map || window.__maplibreMap;
      const layers = [
        'axis-qhpk-catalog-ranh-line',
        'axis-qhpk-catalog-ranh-fill',
        'plan-ranh_do_an-ranh',
        'plan-ranh_do_an-ranh-fill'
      ].filter((id) => map?.getLayer?.(id));
      let n = 0;
      try { n = layers.length ? map.queryRenderedFeatures({ layers }).length : 0; } catch { /* */ }
      const selVal = document.getElementById('qhLevelSelect')?.value;
      const title = document.querySelector('#qhLevelSelect option:checked')?.textContent || '';
      return { ranh, n, layers, selVal, title, hasAxes: !!axes, hasInfo: !!info };
    });
    return stats;
  }
  await page.evaluate(() => {
    const sel = document.getElementById('qhLevelSelect');
    if (sel) {
      sel.hidden = false;
      sel.value = 'qhpk';
      sel.dispatchEvent(new Event('change', { bubbles: true }));
    }
  });
  await page.waitForTimeout(4000);
  return { engine: 'leaflet' };
}

async function fitBbox(page, engine, bbox) {
  await page.evaluate(({ eng, bbox: b, pad }) => {
    if (eng === 'maplibre') {
      const m = window.__maplibreProto?.map || window.__maplibreMap;
      if (!m?.fitBounds) return;
      m.fitBounds([[b[0], b[1]], [b[2], b[3]]], { padding: pad, duration: 0 });
      m.resize?.();
      return;
    }
    const map = window.map || window.__leafletMap;
    if (map?.fitBounds) {
      map.fitBounds([[b[1], b[0]], [b[3], b[2]]], { padding: [pad.top, pad.right] });
    }
  }, { eng: engine, bbox, pad: PAD });
  await waitIdle(page, 12000);
  await page.waitForTimeout(800);
}

async function shotOne(browser, name, engine, bbox) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const url = `${BASE}/?engine=${engine}`;
  console.log('goto', name, engine);
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await closeIntro(page);
  await waitIdle(page, 45000);
  // Chờ axes boot (MapLibre)
  if (engine === 'maplibre') {
    await page.waitForFunction(
      () => !!(window.__maplibreAxes?.applyLevelToGl || window.__maplibrePaintInfo),
      { timeout: 60000 }
    ).catch(() => {});
    await page.waitForTimeout(2000);
  }
  const stats = await enableQhpk(page, engine);
  console.log('stats', name, engine, JSON.stringify(stats));
  await fitBbox(page, engine, bbox);
  // Refresh ranh sau fit (tile/catalog)
  if (engine === 'maplibre') {
    await page.evaluate(async () => {
      const axes = window.__maplibreAxes;
      try { axes?.applyLevelToGl?.('qhpk'); } catch { /* */ }
      await new Promise((r) => setTimeout(r, 2000));
    });
  } else {
    await page.waitForTimeout(2500);
  }
  const file = path.join(OUT, `${name}-${engine}.png`);
  await page.screenshot({ path: file, fullPage: false });
  const after = engine === 'maplibre'
    ? await page.evaluate(() => {
      const map = window.__maplibreProto?.map || window.__maplibreMap;
      const layers = [
        'axis-qhpk-catalog-ranh-line',
        'axis-qhpk-catalog-ranh-fill',
        'plan-ranh_do_an-ranh'
      ].filter((id) => map?.getLayer?.(id));
      let n = 0;
      try { n = layers.length ? map.queryRenderedFeatures({ layers }).length : 0; } catch { /* */ }
      const z = map?.getZoom?.();
      return { n, layers, z, sel: document.getElementById('qhLevelSelect')?.value };
    })
    : null;
  await page.close();
  return { file, stats, after };
}

const report = { at: new Date().toISOString(), base: BASE, shots: {} };
const browser = await chromium.launch({
  headless: true,
  executablePath: fs.existsSync(CHROME) ? CHROME : undefined,
  args: ['--use-gl=angle']
});
try {
  for (const [name, bbox] of [
    ['qhpk-ranh-city', CITY],
    ['qhpk-ranh-kinhthanh', KINH]
  ]) {
    for (const engine of ['maplibre', 'leaflet']) {
      report.shots[`${name}-${engine}`] = await shotOne(browser, name, engine, bbox);
    }
  }
} finally {
  await browser.close();
}

fs.writeFileSync(path.join(OUT, 'qhpk-ranh-report.json'), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
