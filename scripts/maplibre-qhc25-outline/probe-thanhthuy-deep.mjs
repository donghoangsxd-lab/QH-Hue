#!/usr/bin/env node
import { createRequire } from 'node:module';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const require = createRequire(import.meta.url);
const BASE = (process.argv.find((a) => a.startsWith('--base='))?.slice(7) || 'http://127.0.0.1:8794').replace(/\/$/, '');

async function loadPw() {
  try { return require(path.join(root, 'node_modules/playwright-core')); }
  catch { try { return require('playwright-core'); } catch { return require('playwright'); } }
}

const browser = await (await loadPw()).chromium.launch({
  headless: true,
  executablePath: process.env.CHROME_PATH || undefined
});
const page = await browser.newPage({ viewport: { width: 1400, height: 900 }, serviceWorkers: 'block' });
await page.goto(`${BASE}/?engine=maplibre&intro=0&_=${Date.now()}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.waitForFunction(() => !!window.__maplibreProto?.map, { timeout: 120000 });
await page.evaluate(() => { document.getElementById('introOverlay')?.remove(); });
await page.locator('#layerMagTrack [data-main-tab="quyhoach"]').click({ force: true }).catch(() => {});
await page.waitForTimeout(3500);

async function forceQhpk() {
  await page.evaluate(() => {
    try { window.__maplibreAxes?.applyLevelToGl?.('qhpk'); } catch { /* */ }
    const info = window.__maplibreProto?.paintInfo;
    info?.setPlanVisible?.('qhpk_2000', true);
    info?.setPlanVisible?.('qhct_500', false);
    info?.setPlanVisible?.('qhc_10000', false);
    info?.resync?.();
    try {
      const map = window.__maplibreProto.map;
      for (const l of map.getStyle()?.layers || []) {
        if (String(l.id).startsWith('axis-qhc25-vision')) {
          map.setLayoutProperty(l.id, 'visibility', 'none');
        }
      }
    } catch { /* */ }
  });
}

await forceQhpk();
for (let i = 0; i < 3; i++) {
  await page.evaluate(() => {
    window.__maplibreProto.map.jumpTo({ center: [107.60, 16.43], zoom: 17 });
  });
  await forceQhpk();
  await page.waitForTimeout(800);
}
await page.evaluate(async () => {
  const map = window.__maplibreProto.map;
  await new Promise((r) => {
    const t = setTimeout(r, 8000);
    map.once('idle', () => { clearTimeout(t); r(); });
  });
  try { window.__maplibreProto?.paintInfo?.resync?.(); } catch { /* */ }
  await new Promise((r) => setTimeout(r, 1500));
});

const report = await page.evaluate(() => {
  const map = window.__maplibreProto.map;
  const style = map.getStyle() || {};
  const planSrc = (style.layers || []).find((l) => String(l.id).startsWith('plan-qhpk_2000-'))?.source || 'plan-qhpk_2000';
  const sourceLayer = (style.layers || []).find((l) => l.id === 'plan-qhpk_2000-white')?.['source-layer'] || 'lots';
  let srcFeats = [];
  try { srcFeats = map.querySourceFeatures(planSrc, { sourceLayer }) || []; } catch { /* */ }
  if (!srcFeats.length) {
    try { srcFeats = map.querySourceFeatures(planSrc) || []; } catch { /* */ }
  }
  const counts = {};
  const gtSamples = [];
  for (const f of srcFeats) {
    const loai = String(f.properties?.loai_dat || f.properties?.l || '');
    counts[loai] = (counts[loai] || 0) + 1;
    if (/GT|Giao|DuongGT|DUONGGT|GIAOTHONG/i.test(loai) && gtSamples.length < 10) {
      let fs = null;
      try {
        fs = map.getFeatureState({
          source: planSrc,
          sourceLayer: f.sourceLayer || sourceLayer,
          id: f.id
        });
      } catch { /* */ }
      gtSamples.push({ loai, id: f.id, sourceLayer: f.sourceLayer, fs });
    }
  }

  const w = map.getCanvas().width;
  const mid = [];
  for (const [x, y] of [[700, 450], [750, 480], [650, 500], [800, 420], [600, 400], [720, 520]]) {
    const feats = map.queryRenderedFeatures([x, y]) || [];
    mid.push({
      xy: [x, y],
      layers: feats.slice(0, 10).map((f) => ({
        id: f.layer?.id,
        type: f.layer?.type,
        loai: f.properties?.loai_dat || f.properties?.l,
        ink: f.properties?.ink
      }))
    });
  }

  const seam = [];
  for (let xi = 0; xi <= 24; xi++) {
    const x = Math.round((w * xi) / 24);
    const feats = map.queryRenderedFeatures([x, 432]) || [];
    for (const f of feats) {
      seam.push({
        x,
        id: f.layer?.id,
        type: f.layer?.type,
        source: f.source,
        loai: f.properties?.loai_dat || f.properties?.l,
        ink: f.properties?.ink
      });
    }
  }
  const seamByLayer = seam.reduce((a, h) => {
    a[h.id] = (a[h.id] || 0) + 1;
    return a;
  }, {});

  let whiteOp = null;
  let lineColor = null;
  try { whiteOp = map.getPaintProperty('plan-qhpk_2000-white', 'fill-opacity'); } catch { /* */ }
  try { lineColor = map.getPaintProperty('plan-qhpk_2000-line', 'line-color'); } catch { /* */ }

  return {
    zoom: map.getZoom(),
    nSrc: srcFeats.length,
    sourceLayer,
    topLoai: Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, 30),
    gtSamples,
    mid,
    seamByLayer,
    seamSample: seam.filter((s) => s.type === 'line').slice(0, 20),
    whiteOpType: Array.isArray(whiteOp) ? whiteOp[0] : typeof whiteOp,
    lineColor
  };
});

await writeFile(
  path.join(root, 'docs/screenshots/qhc25-outline/thanhthuy-qhpk-deep.json'),
  JSON.stringify(report, null, 2)
);
console.log(JSON.stringify(report, null, 2));
await browser.close();
