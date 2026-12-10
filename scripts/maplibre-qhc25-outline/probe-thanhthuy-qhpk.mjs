#!/usr/bin/env node
/**
 * Probe Phường Thanh Thủy QHPK z17 — dải trắng ngang + lô GT trong suốt.
 * Ép QHPK qua setPlanVisible (không đổi #qhLevelSelect — tránh syncAxis tắt plan).
 */
import { createRequire } from 'node:module';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const require = createRequire(import.meta.url);
const BASE = (process.argv.find((a) => a.startsWith('--base='))?.slice(7) || 'http://127.0.0.1:8794').replace(/\/$/, '');
const OUT = path.join(root, 'docs/screenshots/qhc25-outline');
const CENTER = { lng: 107.60, lat: 16.43, z: 17 };

async function loadPw() {
  try { return require(path.join(root, 'node_modules/playwright-core')); }
  catch { try { return require('playwright-core'); } catch { return require('playwright'); } }
}

async function forceQhpk(page) {
  await page.evaluate(() => {
    // Không gọi syncAxisLayers (race setPlanSourcesVisible(null) + fitCityFrame).
    try { window.__maplibreAxes?.applyLevelToGl?.('qhpk'); } catch { /* */ }
    const info = window.__maplibreProto?.paintInfo;
    info?.clearSchemeVisibility?.();
    info?.setPlanVisible?.('qhpk_2000', true);
    info?.setPlanVisible?.('qhct_500', false);
    info?.setPlanVisible?.('qhc_10000', false);
    info?.setPlanVisible?.('ranh_do_an', false);
    info?.resync?.();
    try { window.__maplibreLots?.clear?.(); } catch { /* */ }
    try {
      const map = window.__maplibreProto.map;
      for (const l of map.getStyle()?.layers || []) {
        if (String(l.id).startsWith('axis-qhc25-vision') || String(l.id).startsWith('axis-qhc25-bound')) {
          map.setLayoutProperty(l.id, 'visibility', 'none');
        }
      }
    } catch { /* */ }
  });
}

async function openQhpk(page) {
  await page.locator('#layerMagTrack [data-main-tab="quyhoach"]').click({ force: true }).catch(() => {});
  // Chờ sync mặc định (qhc25) xong rồi mới bật QHPK — tránh bị đè visibility.
  await page.waitForTimeout(3500);
  await forceQhpk(page);
  await page.waitForTimeout(800);
}

const browser = await (await loadPw()).chromium.launch({
  headless: true,
  executablePath: process.env.CHROME_PATH || undefined
});
const page = await browser.newPage({ viewport: { width: 1400, height: 900 }, serviceWorkers: 'block' });
{
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
}
await page.goto(`${BASE}/?engine=maplibre&intro=0&_=${Date.now()}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.waitForFunction(() => !!window.__maplibreProto?.map, { timeout: 120000 });
await page.evaluate(() => {
  document.getElementById('introOverlay')?.remove();
  document.body.classList.remove('intro-open', 'overview-open');
});
await openQhpk(page);
for (let i = 0; i < 4; i++) {
  await page.evaluate((c) => {
    window.__maplibreProto.map.jumpTo({ center: [c.lng, c.lat], zoom: c.z });
  }, CENTER);
  await forceQhpk(page);
  await page.waitForTimeout(900);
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
await forceQhpk(page);
await page.evaluate((c) => {
  window.__maplibreProto.map.jumpTo({ center: [c.lng, c.lat], zoom: c.z });
}, CENTER);
await page.waitForTimeout(2000);

const report = await page.evaluate(() => {
  const map = window.__maplibreProto.map;
  const style = map.getStyle() || {};
  const planLayers = (style.layers || [])
    .filter((l) => String(l.id).startsWith('plan-qhpk') || String(l.id).includes('qhpk_2000'))
    .map((l) => {
      let vis = 'unknown';
      try { vis = map.getLayoutProperty(l.id, 'visibility') || 'visible'; } catch { /* */ }
      const paint = {};
      if (l.type === 'fill') {
        try { paint.opacity = map.getPaintProperty(l.id, 'fill-opacity'); } catch { /* */ }
        try { paint.outline = map.getPaintProperty(l.id, 'fill-outline-color'); } catch { /* */ }
        try { paint.color = map.getPaintProperty(l.id, 'fill-color'); } catch { /* */ }
      }
      let n = 0;
      try { n = (map.queryRenderedFeatures({ layers: [l.id] }) || []).length; } catch { /* */ }
      return { id: l.id, type: l.type, vis, n, paint };
    });

  const w = map.getCanvas().width;
  const h = map.getCanvas().height;
  const midY = Math.round(h * 0.48);

  const seamHits = {};
  for (let xi = 0; xi <= 40; xi++) {
    const x = Math.round((w * xi) / 40);
    let feats = [];
    try { feats = map.queryRenderedFeatures([x, midY]) || []; } catch { /* */ }
    for (const f of feats) {
      const id = f.layer?.id || '?';
      if (!seamHits[id]) seamHits[id] = { n: 0, types: {}, samples: [] };
      seamHits[id].n += 1;
      const loai = String(f.properties?.loai_dat || f.properties?.l || '');
      seamHits[id].types[loai] = (seamHits[id].types[loai] || 0) + 1;
      if (seamHits[id].samples.length < 2) {
        seamHits[id].samples.push({
          xy: [x, midY],
          source: f.source,
          loai,
          layerType: f.layer?.type
        });
      }
    }
  }

  const gtHits = [];
  for (let yi = 2; yi <= 10; yi++) {
    for (let xi = 2; xi <= 14; xi++) {
      const x = Math.round((w * xi) / 16);
      const y = Math.round((h * yi) / 12);
      let feats = [];
      try { feats = map.queryRenderedFeatures([x, y]) || []; } catch { /* */ }
      for (const f of feats) {
        const loai = String(f.properties?.loai_dat || f.properties?.l || '');
        if (!/^(GT|T-GT|C-GTDT|C-GTDN)$/i.test(loai) && !/GIAOTHONG|DUONGGT/i.test(loai)) continue;
        let fs = null;
        try {
          fs = map.getFeatureState({
            source: f.source,
            sourceLayer: f.sourceLayer,
            id: f.id
          });
        } catch { /* */ }
        let opacity = null;
        try { opacity = map.getPaintProperty(f.layer.id, 'fill-opacity'); } catch { /* */ }
        gtHits.push({
          xy: [x, y],
          layer: f.layer?.id,
          type: f.layer?.type,
          source: f.source,
          loai,
          featureState: fs,
          opacityExpr: opacity
        });
      }
    }
  }

  const whiteId = 'plan-qhpk_2000-white';
  let whiteOpacity = null;
  let whiteVis = null;
  try { whiteOpacity = map.getPaintProperty(whiteId, 'fill-opacity'); } catch { /* */ }
  try { whiteVis = map.getLayoutProperty(whiteId, 'visibility'); } catch { /* */ }

  return {
    center: map.getCenter(),
    zoom: map.getZoom(),
    qhpkVisible: window.__maplibreProto?.paintInfo?.isPlanVisible?.('qhpk_2000'),
    planLayers: planLayers.filter((l) => l.vis !== 'none' && l.n > 0).slice(0, 20),
    seamHits: Object.entries(seamHits).sort((a, b) => b[1].n - a[1].n).slice(0, 12)
      .map(([id, v]) => ({ id, ...v })),
    gtHits: gtHits.slice(0, 25),
    gtLayerCounts: gtHits.reduce((acc, h) => {
      acc[h.layer] = (acc[h.layer] || 0) + 1;
      return acc;
    }, {}),
    white: { id: whiteId, vis: whiteVis, opacity: whiteOpacity }
  };
});

await mkdir(OUT, { recursive: true });
await page.screenshot({ path: path.join(OUT, 'thanhthuy-qhpk-probe-maplibre.png'), fullPage: false });
await page.screenshot({
  path: path.join(OUT, 'thanhthuy-qhpk-probe-seam-crop.png'),
  clip: { x: 350, y: 380, width: 700, height: 160 }
});
await writeFile(path.join(OUT, 'thanhthuy-qhpk-probe.json'), JSON.stringify(report, null, 2));
console.log(JSON.stringify({
  zoom: report.zoom,
  center: report.center,
  qhpkVisible: report.qhpkVisible,
  planTop: report.planLayers.slice(0, 8),
  seamTop: report.seamHits.slice(0, 8),
  gtLayerCounts: report.gtLayerCounts,
  gtSample: report.gtHits.slice(0, 6),
  white: report.white
}, null, 2));
await browser.close();
