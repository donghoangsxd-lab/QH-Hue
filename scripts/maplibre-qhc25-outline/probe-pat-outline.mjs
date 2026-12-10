#!/usr/bin/env node
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const require = createRequire(import.meta.url);
const BASE = (process.argv.find((a) => a.startsWith('--base='))?.slice(7) || 'http://127.0.0.1:8794').replace(/\/$/, '');
const OUT = path.join(root, 'docs/screenshots/qhc25-outline-click');

const pw = require(path.join(root, 'node_modules/playwright-core'));
const browser = await pw.chromium.launch({
  headless: true,
  executablePath: process.env.CHROME_PATH || undefined
});
const context = await browser.newContext({ serviceWorkers: 'block' });
const page = await context.newPage();
page.setDefaultNavigationTimeout(120000);
await page.goto(`${BASE}/?engine=maplibre&intro=0&_=${Date.now()}`, {
  waitUntil: 'domcontentloaded',
  timeout: 120000
});
await page.waitForFunction(() => !!window.__maplibreProto?.map, { timeout: 120000 });
await page.waitForTimeout(1500);
await page.evaluate(() => {
  document.getElementById('overviewPanel')?.setAttribute('hidden', '');
  document.body.classList.remove('intro-open', 'overview-open');
});
await page.locator('#layerMagTrack [data-main-tab="quyhoach"]').click({ force: true });
await page.waitForTimeout(800);
await page.selectOption('#qhLevelSelect', 'qhpk');
await page.waitForTimeout(4000);
await page.evaluate(() => {
  window.__maplibreProto.map.jumpTo({ center: [107.5845, 16.4678], zoom: 16 });
});
await page.waitForTimeout(6000);
await page.evaluate(async () => {
  const map = window.__maplibreProto.map;
  await new Promise((r) => {
    const t = setTimeout(r, 5000);
    map.once('idle', () => { clearTimeout(t); r(); });
  });
  try { window.__maplibreProto.paintInfo.resync(); } catch { /* */ }
  await new Promise((r) => setTimeout(r, 2000));
});

const info = await page.evaluate(() => {
  const map = window.__maplibreProto.map;
  const pats = [];
  for (const l of map.getStyle().layers || []) {
    if (!String(l.id).includes('-pat-')) continue;
    let vis = 'visible';
    try { vis = map.getLayoutProperty(l.id, 'visibility') || 'visible'; } catch { /* */ }
    if (vis === 'none') continue;
    let outline = null;
    let aa = null;
    let n = 0;
    try { outline = map.getPaintProperty(l.id, 'fill-outline-color'); } catch { /* */ }
    try { aa = map.getPaintProperty(l.id, 'fill-antialias'); } catch { /* */ }
    try { n = (map.queryRenderedFeatures({ layers: [l.id] }) || []).length; } catch { /* */ }
    pats.push({ id: l.id, outline, aa, n });
  }
  let outlineN = 0;
  try { outlineN = (map.querySourceFeatures('plan-qhpk_2000-outline') || []).length; } catch { /* */ }
  const lineVis = map.getLayer('plan-qhpk_2000-line')
    ? map.getLayoutProperty('plan-qhpk_2000-line', 'visibility')
    : null;
  return {
    pats: pats.slice(0, 20),
    patCount: pats.length,
    outlineN,
    lineVis,
    visionDash: map.getLayer('axis-qhc25-vision-line-dash')
      ? map.getLayoutProperty('axis-qhc25-vision-line-dash', 'visibility')
      : null
  };
});
console.log(JSON.stringify(info, null, 2));

await page.screenshot({ path: path.join(OUT, 'tile-edge-qhpk-z16-after.png'), fullPage: false });

// Force-fix all pattern outlines to transparent and re-shot
await page.evaluate(() => {
  const map = window.__maplibreProto.map;
  for (const l of map.getStyle().layers || []) {
    if (!String(l.id).includes('-pat-') && !/-white$|-solid$/.test(l.id)) continue;
    try { map.setPaintProperty(l.id, 'fill-outline-color', 'rgba(0,0,0,0)'); } catch { /* */ }
    try { map.setPaintProperty(l.id, 'fill-antialias', false); } catch { /* */ }
  }
});
await page.waitForTimeout(500);
await page.screenshot({ path: path.join(OUT, 'tile-edge-qhpk-z16-force-outline-off.png'), fullPage: false });
await browser.close();
