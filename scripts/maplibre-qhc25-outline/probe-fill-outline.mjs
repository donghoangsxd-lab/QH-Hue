#!/usr/bin/env node
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const require = createRequire(import.meta.url);
const BASE = (process.argv.find((a) => a.startsWith('--base='))?.slice(7) || 'http://127.0.0.1:8794').replace(/\/$/, '');

const pw = require(path.join(root, 'node_modules/playwright-core'));
const browser = await pw.chromium.launch({
  headless: true,
  executablePath: process.env.CHROME_PATH || undefined
});
const context = await browser.newContext();
const page = await context.newPage();
await page.goto(`${BASE}/?engine=maplibre&intro=0&_=${Date.now()}`, {
  waitUntil: 'domcontentloaded',
  timeout: 120000
});
await page.evaluate(async () => {
  if (navigator.serviceWorker) {
    const regs = await navigator.serviceWorker.getRegistrations();
    for (const r of regs) await r.unregister();
  }
  const keys = await caches.keys();
  for (const k of keys) await caches.delete(k);
});
await page.reload({ waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => !!window.__maplibreProto?.map, { timeout: 120000 });
await page.evaluate(() => {
  document.getElementById('overviewPanel')?.setAttribute('hidden', '');
  document.body.classList.remove('intro-open', 'overview-open');
});
await page.locator('#layerMagTrack [data-main-tab="quyhoach"]').click({ force: true });
await page.selectOption('#qhLevelSelect', 'qhpk');
await page.evaluate(async () => {
  await window.__maplibreAxes?.syncAxisLayers?.('quyhoach', { level: 'qhpk' });
});
await page.waitForTimeout(3000);
await page.evaluate(() => {
  window.__maplibreProto.map.jumpTo({ center: [107.5845, 16.4678], zoom: 16 });
});
await page.waitForTimeout(4000);
const info = await page.evaluate(() => {
  const map = window.__maplibreProto.map;
  const ids = ['plan-qhpk_2000-solid', 'plan-qhpk_2000-white', 'plan-qhpk_2000-line'];
  const paint = {};
  const safe = (fn) => {
    try { return fn(); } catch { return null; }
  };
  for (const id of ids) {
    if (!map.getLayer(id)) {
      paint[id] = null;
      continue;
    }
    paint[id] = {
      vis: safe(() => map.getLayoutProperty(id, 'visibility')),
      outline: safe(() => map.getPaintProperty(id, 'fill-outline-color')),
      antialias: safe(() => map.getPaintProperty(id, 'fill-antialias')),
      lineColor: safe(() => map.getPaintProperty(id, 'line-color')),
      source: map.getLayer(id)?.source
    };
  }
  // Có layer line nào còn source-layer polygon không?
  const bad = [];
  for (const l of map.getStyle().layers || []) {
    if (l.type !== 'line') continue;
    if (l['source-layer'] && String(l.id).startsWith('plan-')) {
      bad.push({
        id: l.id,
        sourceLayer: l['source-layer'],
        vis: map.getLayoutProperty(l.id, 'visibility'),
        opacity: map.getPaintProperty(l.id, 'line-opacity')
      });
    }
  }
  return { paint, bad, shell: window.SHELL_V || null };
});
console.log(JSON.stringify(info, null, 2));
await page.screenshot({
  path: path.join(root, 'docs/screenshots/qhc25-outline-click/tile-edge-qhpk-z16-after.png'),
  fullPage: false
});
await browser.close();
