#!/usr/bin/env node
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { mkdir } from 'node:fs/promises';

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
await page.goto(`${BASE}/?engine=maplibre&intro=0&_=${Date.now()}`, {
  waitUntil: 'domcontentloaded',
  timeout: 120000
});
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
await page.waitForTimeout(3500);
await page.evaluate(() => {
  window.__maplibreProto.map.jumpTo({ center: [107.5845, 16.4678], zoom: 16 });
});
await page.waitForTimeout(2000);
await page.evaluate(async () => {
  const map = window.__maplibreProto.map;
  await new Promise((r) => {
    const t = setTimeout(r, 6000);
    map.once('idle', () => { clearTimeout(t); r(); });
  });
  try { window.__maplibreProto.paintInfo.resync(); } catch { /* */ }
  await new Promise((r) => setTimeout(r, 1500));
});

const info = await page.evaluate(() => {
  const map = window.__maplibreProto.map;
  const lines = [];
  for (const l of map.getStyle().layers || []) {
    if (l.type !== 'line') continue;
    let vis = 'visible';
    try { vis = map.getLayoutProperty(l.id, 'visibility') || 'visible'; } catch { /* */ }
    if (vis === 'none') continue;
    const row = { id: l.id, source: l.source, sl: l['source-layer'] || null };
    try { row.color = map.getPaintProperty(l.id, 'line-color'); } catch { /* */ }
    try { row.width = map.getPaintProperty(l.id, 'line-width'); } catch { /* */ }
    try { row.opacity = map.getPaintProperty(l.id, 'line-opacity'); } catch { /* */ }
    try { row.n = (map.queryRenderedFeatures({ layers: [l.id] }) || []).length; } catch { row.n = -1; }
    lines.push(row);
  }
  const fills = [];
  for (const id of ['plan-qhpk_2000-solid', 'plan-qhpk_2000-white']) {
    if (!map.getLayer(id)) continue;
    fills.push({
      id,
      vis: map.getLayoutProperty(id, 'visibility'),
      outline: map.getPaintProperty(id, 'fill-outline-color'),
      aa: map.getPaintProperty(id, 'fill-antialias'),
      n: (map.queryRenderedFeatures({ layers: [id] }) || []).length
    });
  }
  // Tắt white fill thử — nếu hết đường trắng thì thủ phạm là fill seam.
  try {
    map.setLayoutProperty('plan-qhpk_2000-white', 'visibility', 'none');
  } catch { /* */ }
  return { lines: lines.filter((x) => x.n !== 0), fills, zoom: map.getZoom() };
});
console.log('before hide white', JSON.stringify(info, null, 2));
await page.waitForTimeout(800);
await mkdir(OUT, { recursive: true });
await page.screenshot({ path: path.join(OUT, 'tile-edge-qhpk-z16-no-white.png'), fullPage: false });

// Bật lại white, tắt mọi line plan
await page.evaluate(() => {
  const map = window.__maplibreProto.map;
  try { map.setLayoutProperty('plan-qhpk_2000-white', 'visibility', 'visible'); } catch { /* */ }
  for (const l of map.getStyle().layers || []) {
    if (l.type === 'line' && String(l.id).startsWith('plan-')) {
      try { map.setLayoutProperty(l.id, 'visibility', 'none'); } catch { /* */ }
    }
  }
});
await page.waitForTimeout(800);
await page.screenshot({ path: path.join(OUT, 'tile-edge-qhpk-z16-no-plan-lines.png'), fullPage: false });
await browser.close();
console.log('wrote no-white and no-plan-lines probes');
