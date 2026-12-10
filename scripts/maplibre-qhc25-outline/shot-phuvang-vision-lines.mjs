#!/usr/bin/env node
/**
 * Phú Vang (~16.50N 107.65E) QHC 1/25.000 — before/after MapLibre + Leaflet cùng khung.
 *   node scripts/maplibre-qhc25-outline/shot-phuvang-vision-lines.mjs --base=http://127.0.0.1:8794
 */
import { createRequire } from 'node:module';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const require = createRequire(import.meta.url);
const BASE = (process.argv.find((a) => a.startsWith('--base='))?.slice(7) || 'http://127.0.0.1:8794').replace(/\/$/, '');
const OUT = path.join(root, 'docs/screenshots/qhc25-outline');
const CENTER = { lng: 107.65, lat: 16.50, z: 12 };

async function loadPw() {
  try { return require(path.join(root, 'node_modules/playwright-core')); }
  catch { try { return require('playwright-core'); } catch { return require('playwright'); } }
}

async function boot(page, engine) {
  await page.goto(`${BASE}/?engine=${engine}&intro=0&_=${Date.now()}`, {
    waitUntil: 'domcontentloaded',
    timeout: 120000
  });
  if (engine === 'maplibre') {
    await page.waitForFunction(() => !!window.__maplibreProto?.map, { timeout: 120000 });
  } else {
    await page.waitForFunction(() => !!window.map || !!document.querySelector('#map .leaflet-container'), { timeout: 120000 });
  }
  await page.evaluate(() => {
    document.getElementById('overviewPanel')?.setAttribute('hidden', '');
    try { localStorage.setItem('qhhue_intro_off', '1'); } catch { /* */ }
    document.getElementById('introOverlay')?.remove();
    document.body.classList.remove('intro-open', 'overview-open');
  });
  await page.locator('#layerMagTrack [data-main-tab="quyhoach"]').click({ force: true }).catch(() => {});
  await page.waitForTimeout(500);
  await page.selectOption('#qhLevelSelect', 'qhc25').catch(() => {});
  if (engine === 'maplibre') {
    await page.evaluate(async () => {
      try { await window.__maplibreAxes?.syncAxisLayers?.('quyhoach', { level: 'qhc25' }); } catch { /* */ }
    });
  } else {
    await page.waitForTimeout(1500);
    await page.evaluate(() => {
      const chk = document.getElementById('chk_qhc25');
      if (chk && !chk.checked) {
        chk.checked = true;
        chk.dispatchEvent(new Event('change', { bubbles: true }));
        chk.click?.();
      }
    });
  }
  await page.waitForTimeout(3500);
  if (engine === 'maplibre') {
    await page.evaluate((c) => {
      window.__maplibreProto.map.jumpTo({ center: [c.lng, c.lat], zoom: c.z });
    }, CENTER);
  } else {
    await page.evaluate((c) => {
      document.body.classList.remove('right-collapsed');
      const panel = document.getElementById('layerPanel') || document.getElementById('leftPanel');
      if (panel) {
        panel.hidden = false;
        panel.classList.remove('is-collapsed', 'collapsed');
      }
      const m = window.__qhMap || window.map;
      if (m?.setView) m.setView([c.lat, c.lng], c.z, { animate: false });
    }, CENTER);
    for (let i = 0; i < 3; i++) {
      await page.waitForTimeout(1200);
      await page.evaluate((c) => {
        const m = window.__qhMap || window.map;
        if (m?.setView) m.setView([c.lat, c.lng], c.z, { animate: false });
      }, CENTER);
    }
  }
  await page.waitForTimeout(2000);
}

async function probeLines(page) {
  return page.evaluate(() => {
    const map = window.__maplibreProto?.map;
    if (!map) return { engine: 'leaflet' };
    const ids = ['axis-qhc25-vision-line', 'axis-qhc25-vision-line-dash'];
    const out = {};
    for (const id of ids) {
      if (!map.getLayer(id)) continue;
      let w = null;
      let vis = null;
      try { w = map.getPaintProperty(id, 'line-width'); } catch { /* */ }
      try { vis = map.getLayoutProperty(id, 'visibility'); } catch { /* */ }
      let n = 0;
      try { n = (map.queryRenderedFeatures({ layers: [id] }) || []).length; } catch { /* */ }
      out[id] = { vis, width: w, n };
    }
    return { engine: 'maplibre', layers: out };
  });
}

async function forceThickBefore(page) {
  // Mô phỏng bề dày cũ (width = Leaflet weight thô từ z12).
  await page.evaluate(() => {
    const map = window.__maplibreProto?.map;
    if (!map) return;
    const old = [
      'interpolate', ['linear'], ['zoom'],
      9, ['*', ['coalesce', ['get', '_lineW'], 1.5], 0.65],
      12, ['coalesce', ['get', '_lineW'], 1.5],
      16, ['coalesce', ['get', '_lineW'], 1.5]
    ];
    for (const id of ['axis-qhc25-vision-line', 'axis-qhc25-vision-line-dash']) {
      if (!map.getLayer(id)) continue;
      try { map.setPaintProperty(id, 'line-width', old); } catch { /* */ }
    }
  });
  await page.waitForTimeout(800);
}

const pw = await loadPw();
const browser = await pw.chromium.launch({
  headless: true,
  executablePath: process.env.CHROME_PATH || undefined
});
await mkdir(OUT, { recursive: true });
const report = { base: BASE, center: CENTER, at: new Date().toISOString(), shots: [] };

{
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 }, serviceWorkers: 'block' });
  await boot(page, 'maplibre');
  await forceThickBefore(page);
  const beforeProbe = await probeLines(page);
  const beforePath = path.join(OUT, 'phuvang-before-maplibre.png');
  await page.screenshot({ path: beforePath, fullPage: false });
  report.shots.push({ name: 'phuvang-before-maplibre.png', probe: beforeProbe });
  console.log('shot before-maplibre', beforeProbe);

  // After = reload để lấy paint mới từ axisLayers.js
  await boot(page, 'maplibre');
  const afterProbe = await probeLines(page);
  const afterPath = path.join(OUT, 'phuvang-after-maplibre.png');
  await page.screenshot({ path: afterPath, fullPage: false });
  report.shots.push({ name: 'phuvang-after-maplibre.png', probe: afterProbe });
  console.log('shot after-maplibre', afterProbe);
  await page.close();
}

{
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 }, serviceWorkers: 'block' });
  await boot(page, 'leaflet');
  const leafPath = path.join(OUT, 'phuvang-leaflet.png');
  await page.screenshot({ path: leafPath, fullPage: false });
  report.shots.push({ name: 'phuvang-leaflet.png', probe: { engine: 'leaflet' } });
  console.log('shot leaflet');
  await page.close();
}

await writeFile(path.join(OUT, 'phuvang-shots.json'), JSON.stringify(report, null, 2));
await browser.close();
console.log('shot-phuvang-vision-lines: ok');
