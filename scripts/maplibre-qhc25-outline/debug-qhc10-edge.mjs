#!/usr/bin/env node
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const require = createRequire(import.meta.url);
const BASE = (process.argv.find((a) => a.startsWith('--base='))?.slice(7) || 'http://127.0.0.1:8794').replace(/\/$/, '');

async function loadPw() {
  try { return require(path.join(root, 'node_modules/playwright-core')); }
  catch { return require('playwright'); }
}

const pw = await loadPw();
const browser = await pw.chromium.launch({
  headless: true,
  executablePath: process.env.CHROME_PATH || undefined
});
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
await page.goto(`${BASE}/?engine=maplibre&intro=0&_=${Date.now()}`, {
  waitUntil: 'domcontentloaded',
  timeout: 120000
});
await page.waitForFunction(() => !!window.__maplibreProto?.map, { timeout: 120000 });
await page.evaluate(() => {
  document.getElementById('overviewPanel')?.setAttribute('hidden', '');
  document.body.classList.remove('intro-open', 'overview-open');
});
await page.waitForTimeout(1000);
await page.locator('#layerMagTrack [data-main-tab="quyhoach"]').click({ force: true }).catch(() => {});
await page.waitForTimeout(500);
await page.evaluate(async () => {
  const sel = document.getElementById('qhLevelSelect');
  sel.value = 'qhc10';
  sel.dispatchEvent(new Event('change', { bubbles: true }));
  await window.__maplibreAxes?.syncAxisLayers?.('quyhoach', { level: 'qhc10' });
});
await page.waitForTimeout(3000);
await page.evaluate(() => {
  window.__maplibreProto.map.jumpTo({ center: [107.5845, 16.4678], zoom: 14 });
});
await page.waitForTimeout(2000);
await page.evaluate(async () => {
  const map = window.__maplibreProto.map;
  await new Promise((r) => {
    const t = setTimeout(r, 6000);
    map.once('idle', () => { clearTimeout(t); r(); });
  });
  try { window.__maplibreProto?.paintInfo?.resync?.(); } catch { /* */ }
  await new Promise((r) => setTimeout(r, 1500));
});
const hit = await page.evaluate(() => {
  const TILE = 4096;
  const map = window.__maplibreProto.map;
  const z = Math.floor(map.getZoom());
  const toPx = (lng, lat) => {
    const n = 2 ** z;
    const x = ((lng + 180) / 360) * n * TILE;
    const latRad = lat * Math.PI / 180;
    const y = (0.5 - Math.log((1 + Math.sin(latRad)) / (1 - Math.sin(latRad))) / (4 * Math.PI)) * n * TILE;
    return [x, y];
  };
  const near = (v, eps = 3) => Math.abs(v - Math.round(v / TILE) * TILE) <= eps;
  const onEdge = (a, b) => {
    const [x0, y0] = toPx(a[0], a[1]);
    const [x1, y1] = toPx(b[0], b[1]);
    const len = Math.hypot(x1 - x0, y1 - y0);
    if (len < 12) return null;
    if (near(x0) && near(x1) && Math.round(x0 / TILE) === Math.round(x1 / TILE)) {
      return { kind: 'x', len, x: x0 };
    }
    if (near(y0) && near(y1) && Math.round(y0 / TILE) === Math.round(y1 / TILE)) {
      return { kind: 'y', len, y: y0 };
    }
    return null;
  };
  const out = [];
  for (const id of ['plan-qhc_10000-line', 'axis-qhc10-catalog-ranh-line']) {
    if (!map.getLayer(id)) {
      out.push({ id, missing: true });
      continue;
    }
    const vis = map.getLayoutProperty(id, 'visibility');
    if (vis === 'none') {
      out.push({ id, vis });
      continue;
    }
    const feats = map.queryRenderedFeatures({ layers: [id] }) || [];
    let n = 0;
    const samples = [];
    for (const f of feats) {
      const g = f.geometry;
      if (!g) continue;
      const lines = g.type === 'LineString'
        ? [g.coordinates]
        : (g.type === 'MultiLineString' ? g.coordinates : []);
      for (const line of lines) {
        for (let i = 0; i < line.length - 1; i += 1) {
          const e = onEdge(line[i], line[i + 1]);
          if (e) {
            n += 1;
            if (samples.length < 4) {
              samples.push({ ...e, a: line[i], b: line[i + 1], src: f.properties?.source });
            }
          }
        }
      }
    }
    out.push({ id, vis, feats: feats.length, edgeN: n, samples });
  }
  return { z, out, sync: window.__maplibrePlanSync };
});
console.log(JSON.stringify(hit, null, 2));
await browser.close();
