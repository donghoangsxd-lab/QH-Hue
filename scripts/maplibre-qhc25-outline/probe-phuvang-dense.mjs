#!/usr/bin/env node
import { createRequire } from 'node:module';
import { writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const require = createRequire(import.meta.url);
const BASE = (process.argv.find((a) => a.startsWith('--base='))?.slice(7) || 'http://127.0.0.1:8794').replace(/\/$/, '');
const OUT = path.join(root, 'docs/screenshots/qhc25-outline');

async function loadPw() {
  try { return require(path.join(root, 'node_modules/playwright-core')); }
  catch { try { return require('playwright-core'); } catch { return require('playwright'); } }
}

const browser = await (await loadPw()).chromium.launch({
  headless: true,
  executablePath: process.env.CHROME_PATH || undefined
});
const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
await page.goto(`${BASE}/?engine=maplibre&intro=0&_=${Date.now()}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.waitForFunction(() => !!window.__maplibreProto?.map, { timeout: 120000 });
await page.evaluate(() => {
  document.getElementById('introOverlay')?.remove();
  document.body.classList.remove('intro-open', 'overview-open');
});
await page.locator('#layerMagTrack [data-main-tab="quyhoach"]').click({ force: true }).catch(() => {});
await page.selectOption('#qhLevelSelect', 'qhc25').catch(() => {});
await page.evaluate(async () => {
  try { await window.__maplibreAxes?.syncAxisLayers?.('quyhoach', { level: 'qhc25' }); } catch { /* */ }
});
await page.waitForTimeout(3500);
await page.evaluate(() => {
  window.__maplibreProto.map.jumpTo({ center: [107.65, 16.50], zoom: 12 });
});
await page.waitForTimeout(3000);

const r = await page.evaluate(() => {
  const map = window.__maplibreProto.map;
  const allLayers = map.getStyle().layers || [];
  const lineIds = allLayers.filter((l) => l.type === 'line').map((l) => l.id).filter((id) => {
    try { return map.getLayoutProperty(id, 'visibility') !== 'none'; } catch { return true; }
  });
  const w = map.getCanvas().width;
  const h = map.getCanvas().height;
  const hits = {};
  for (let yi = 0; yi <= 12; yi++) {
    for (let xi = 0; xi <= 16; xi++) {
      const x = Math.round((w * xi) / 16);
      const y = Math.round((h * yi) / 12);
      let feats = [];
      try { feats = map.queryRenderedFeatures([x, y], { layers: lineIds }) || []; } catch { /* */ }
      for (const f of feats) {
        const id = String(f.layer?.id || '?');
        if (!hits[id]) hits[id] = { n: 0, colorCounts: {}, samples: [] };
        hits[id].n += 1;
        const c = String(f.properties?._line || f.properties?.color || '(none)');
        hits[id].colorCounts[c] = (hits[id].colorCounts[c] || 0) + 1;
        if (hits[id].samples.length < 3) {
          hits[id].samples.push({
            xy: [x, y],
            source: f.source,
            line: f.properties?._line,
            lineW: f.properties?._lineW,
            L: f.properties?.L,
            k: f.properties?.k
          });
        }
      }
    }
  }

  const hot = [];
  for (const [x, y] of [[1050, 650], [1100, 700], [1200, 720], [1000, 680], [1150, 600], [900, 750], [1080, 710]]) {
    let feats = [];
    try { feats = map.queryRenderedFeatures([x, y]) || []; } catch { /* */ }
    hot.push({
      xy: [x, y],
      feats: feats.slice(0, 10).map((f) => ({
        layer: f.layer?.id,
        type: f.layer?.type,
        source: f.source,
        line: f.properties?._line,
        lineW: f.properties?._lineW,
        L: f.properties?.L,
        k: f.properties?.k,
        tenXa: f.properties?.tenXa
      }))
    });
  }

  const visionColors = {};
  try {
    for (const f of map.querySourceFeatures('axis-qhc25-vision') || []) {
      if (f.properties?.L !== 'r') continue;
      const key = `${f.properties?._line}|w=${f.properties?._lineW}|solid=${f.properties?._lineSolid}|k=${f.properties?.k}`;
      visionColors[key] = (visionColors[key] || 0) + 1;
    }
  } catch (e) {
    visionColors._err = String(e);
  }

  return { level: document.getElementById('qhLevelSelect')?.value, lineIds, hits, hot, visionColors };
});

await mkdir(OUT, { recursive: true });
await writeFile(path.join(OUT, 'phuvang-dense.json'), JSON.stringify(r, null, 2));
console.log(JSON.stringify({
  level: r.level,
  hitLayers: Object.fromEntries(Object.entries(r.hits).map(([k, v]) => [k, { n: v.n, colors: v.colorCounts }])),
  hotSummary: r.hot.map((h) => ({
    xy: h.xy,
    layers: h.feats.map((f) => `${f.layer} L=${f.L} line=${f.line} w=${f.lineW}`)
  })),
  visionColorTop: Object.entries(r.visionColors).sort((a, b) => b[1] - a[1]).slice(0, 20)
}, null, 2));
await browser.close();
