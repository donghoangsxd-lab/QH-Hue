#!/usr/bin/env node
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const require = createRequire(import.meta.url);
let pw;
try { pw = require(path.join(root, 'node_modules/playwright-core')); }
catch { pw = require('playwright-core'); }

const browser = await pw.chromium.launch({
  headless: true,
  executablePath: process.env.CHROME_PATH || undefined
});
const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
await page.goto(`http://127.0.0.1:8794/?engine=maplibre&intro=0&_=${Date.now()}`, {
  waitUntil: 'domcontentloaded',
  timeout: 120000
});
await page.waitForFunction(() => !!window.__maplibreProto?.map, { timeout: 120000 });
await page.evaluate(() => { document.getElementById('introOverlay')?.remove(); });
await page.locator('#layerMagTrack [data-main-tab="quyhoach"]').click({ force: true }).catch(() => {});
await page.selectOption('#qhLevelSelect', 'qhc25');
await page.evaluate(async () => {
  try { await window.__maplibreAxes.syncAxisLayers('quyhoach', { level: 'qhc25' }); } catch { /* */ }
});
await page.waitForTimeout(2500);
await page.evaluate(() => window.__maplibreProto.map.jumpTo({ center: [107.65, 16.5], zoom: 12 }));
await page.waitForTimeout(1500);

const info = await page.evaluate(() => {
  const map = window.__maplibreProto.map;
  const id = 'axis-qhc25-vision-line-dash';
  const expr = map.getPaintProperty(id, 'line-width');
  const dash = map.getPaintProperty(id, 'line-dasharray');
  const feats = map.queryRenderedFeatures({ layers: [id] }) || [];
  return {
    expr,
    dash,
    sample: feats[0]?.properties,
    n: feats.length
  };
});
const asset = await page.evaluate(async () => {
  const r = await fetch(`/js/maplibre/axisLayers.js?v=${Date.now()}`);
  const t = await r.text();
  return {
    has055: t.includes('0.55'),
    hasRawCoalesceAt12: t.includes("12, ['coalesce', ['get', '_lineW']")
      || t.includes('12, ["coalesce", ["get", "_lineW"]')
  };
});
console.log(JSON.stringify({ info, asset }, null, 2));
await browser.close();
