#!/usr/bin/env node
import { createRequire } from 'node:module';
import path from 'node:path';
import { mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const pw = require(path.join(root, 'node_modules/playwright-core'));
const chrome = process.env.PLAYWRIGHT_CHROMIUM
  || path.join(process.env.LOCALAPPDATA || '', 'ms-playwright/chromium-1255/chrome-win64/chrome.exe');
const BASE = 'http://127.0.0.1:8787';
const OUT = path.join(root, 'docs/screenshots/sat-cloud');
await mkdir(OUT, { recursive: true });
const BBOX = [[107.180, 16.220], [107.290, 16.330]];
const PAD = { top: 48, bottom: 48, left: 48, right: 48 };

const browser = await pw.chromium.launch({ headless: true, executablePath: chrome });
for (const engine of ['maplibre', 'leaflet']) {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  await page.goto(`${BASE}/?engine=${engine === 'leaflet' ? 'leaflet' : 'maplibre'}&intro=0&_=${Date.now()}`, {
    waitUntil: 'domcontentloaded', timeout: 120000
  });
  await page.evaluate(() => {
    document.getElementById('overviewPanel')?.setAttribute('hidden', '');
    try { localStorage.setItem('qhhue_intro_off', '1'); } catch { /* */ }
    document.getElementById('introOverlay')?.remove();
    document.body.classList.remove('intro-open', 'overview-open');
  });
  if (engine === 'maplibre') {
    await page.waitForFunction(() => !!window.__maplibreProto?.map, { timeout: 120000 });
    await page.evaluate(async () => {
      const map = window.__maplibreProto.map;
      try { window.__maplibreProto?.paintInfo?.clearSchemeVisibility?.(); } catch { /* */ }
      for (const layer of map.getStyle()?.layers || []) {
        const id = layer.id || '';
        if (/qhpk|qhct|qhc_|plan-|scheme|lot|tt16|cn_/i.test(id)) {
          try { map.setLayoutProperty(id, 'visibility', 'none'); } catch { /* */ }
        }
      }
      await new Promise((r) => { const t = setTimeout(r, 8000); map.once('idle', () => { clearTimeout(t); r(); }); });
    });
  } else {
    await page.waitForFunction(() => !!window.L, { timeout: 120000 });
    await page.evaluate(async () => {
      const { map } = await import('./js/mapEngine.js');
      window.__qhMap = map;
    });
    await page.waitForFunction(() => typeof window.__qhMap?.fitBounds === 'function', { timeout: 60000 });
  }
  for (let i = 0; i < 5; i += 1) {
    await page.evaluate(({ eng, bbox, pad }) => {
      if (eng === 'maplibre') {
        window.__maplibreProto.map.stop();
        window.__maplibreProto.map.fitBounds(bbox, { padding: pad, duration: 0, essential: true });
      } else {
        const L = window.L;
        window.__qhMap.fitBounds(L.latLngBounds([bbox[0][1], bbox[0][0]], [bbox[1][1], bbox[1][0]]), {
          padding: [pad.top, pad.right], animate: false
        });
      }
    }, { eng: engine, bbox: BBOX, pad: PAD });
    await page.waitForTimeout(400);
  }
  if (engine === 'maplibre') {
    await page.evaluate(async () => {
      const map = window.__maplibreProto.map;
      await new Promise((r) => { const t = setTimeout(r, 6000); map.once('idle', () => { clearTimeout(t); r(); }); });
    });
  } else await page.waitForTimeout(1500);
  const el = engine === 'maplibre' ? await page.$('#map, .maplibregl-map') : await page.$('#map, .leaflet-container');
  const tag = `after-${engine}-dpr1-aloi`;
  await (el || page).screenshot({ path: path.join(OUT, `${tag}.png`), type: 'png' });
  const box = await (el || page).boundingBox();
  if (box) {
    await page.screenshot({
      path: path.join(OUT, `${tag}-crop.png`),
      type: 'png',
      clip: {
        x: Math.max(0, box.x + box.width * 0.25),
        y: Math.max(0, box.y + box.height * 0.25),
        width: Math.min(box.width * 0.5, 640),
        height: Math.min(box.height * 0.5, 480)
      }
    });
  }
  await ctx.close();
  console.log('shot', tag);
}
await browser.close();
