#!/usr/bin/env node
/**
 * Probe nét đỏ/hồng/cam tại khung Phú Vang (~16.50N 107.65E) trên tab QHC 1/25.000.
 *   node scripts/maplibre-qhc25-outline/probe-phuvang-lines.mjs --base=http://127.0.0.1:8794
 */
import { createRequire } from 'node:module';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '../..');
const require = createRequire(import.meta.url);
const BASE = (process.argv.find((a) => a.startsWith('--base='))?.slice(7)
  || 'http://127.0.0.1:8794').replace(/\/$/, '');
const OUT = path.join(root, 'docs/screenshots/qhc25-outline');
const CENTER = { lng: 107.65, lat: 16.50, z: 12 };

async function loadPw() {
  try { return require(path.join(root, 'node_modules/playwright-core')); }
  catch {
    try { return require('playwright-core'); }
    catch { return require('playwright'); }
  }
}

async function main() {
  await mkdir(OUT, { recursive: true });
  const pw = await loadPw();
  const browser = await pw.chromium.launch({
    headless: true,
    executablePath: process.env.CHROME_PATH || undefined
  });
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  await page.goto(`${BASE}/?engine=maplibre&intro=0&_=${Date.now()}`, {
    waitUntil: 'domcontentloaded',
    timeout: 120000
  });
  await page.waitForFunction(() => !!window.__maplibreProto?.map, { timeout: 120000 });
  await page.evaluate(() => {
    document.getElementById('overviewPanel')?.setAttribute('hidden', '');
    try { localStorage.setItem('qhhue_intro_off', '1'); } catch { /* */ }
    document.getElementById('introOverlay')?.remove();
    document.body.classList.remove('intro-open', 'overview-open');
  });

  // Mở quy hoạch → QHC25; trước đó ghé QHC10 rồi QHCT để tái hiện leak ranh catalog.
  await page.locator('#layerMagTrack [data-main-tab="quyhoach"]').click({ force: true }).catch(() => {});
  await page.waitForTimeout(400);
  for (const lv of ['qhc10', 'qhct', 'qhc25']) {
    await page.selectOption('#qhLevelSelect', lv).catch(() => {});
    await page.evaluate(async (level) => {
      try { await window.__maplibreAxes?.syncAxisLayers?.('quyhoach', { level }); } catch { /* */ }
    }, lv);
    await page.waitForTimeout(2200);
  }

  await page.evaluate(({ lng, lat, z }) => {
    const map = window.__maplibreProto.map;
    map.jumpTo({ center: [lng, lat], zoom: z });
  }, CENTER);
  await page.waitForTimeout(800);
  await page.evaluate(async () => {
    const map = window.__maplibreProto.map;
    await new Promise((r) => {
      const t = setTimeout(r, 6000);
      map.once('idle', () => { clearTimeout(t); r(); });
    });
  });

  const probe = await page.evaluate(() => {
    const map = window.__maplibreProto.map;
    const style = map.getStyle() || {};
    const layers = (style.layers || []).map((l) => {
      let vis = 'unknown';
      let color = null;
      let width = null;
      try { vis = map.getLayoutProperty(l.id, 'visibility') || 'visible'; } catch { /* */ }
      if (l.type === 'line') {
        try { color = map.getPaintProperty(l.id, 'line-color'); } catch { /* */ }
        try { width = map.getPaintProperty(l.id, 'line-width'); } catch { /* */ }
      }
      return { id: l.id, type: l.type, source: l.source, vis, color, width };
    });
    const visibleLines = layers.filter((l) => l.type === 'line' && l.vis !== 'none');
    // Sample grid across viewport for line features
    const w = map.getCanvas().width;
    const h = map.getCanvas().height;
    const hits = [];
    const pts = [];
    for (let yi = 1; yi <= 5; yi++) {
      for (let xi = 1; xi <= 7; xi++) {
        pts.push([Math.round((w * xi) / 8), Math.round((h * yi) / 6)]);
      }
    }
    for (const [x, y] of pts) {
      let feats = [];
      try {
        feats = map.queryRenderedFeatures([x, y], {
          layers: visibleLines.map((l) => l.id)
        }) || [];
      } catch { /* */ }
      for (const f of feats) {
        const paint = {};
        try { paint.color = map.getPaintProperty(f.layer.id, 'line-color'); } catch { /* */ }
        try { paint.width = map.getPaintProperty(f.layer.id, 'line-width'); } catch { /* */ }
        hits.push({
          xy: [x, y],
          layer: f.layer?.id,
          source: f.source,
          sourceLayer: f.sourceLayer,
          type: f.geometry?.type,
          props: f.properties || {},
          paint
        });
      }
    }
    // Dedup by layer
    const byLayer = {};
    for (const h of hits) {
      const k = h.layer || '?';
      if (!byLayer[k]) byLayer[k] = { layer: k, source: h.source, n: 0, sample: h };
      byLayer[k].n += 1;
    }
    const catalog = layers.filter((l) => /catalog-ranh|ranh_do_an|vision-line|urban|outline|phase/i.test(l.id));
    return {
      center: map.getCenter(),
      zoom: map.getZoom(),
      level: document.getElementById('qhLevelSelect')?.value,
      byLayer: Object.values(byLayer).sort((a, b) => b.n - a.n),
      catalog,
      visibleLineIds: visibleLines.map((l) => l.id),
      hitCount: hits.length
    };
  });

  await page.screenshot({
    path: path.join(OUT, 'phuvang-probe-maplibre.png'),
    fullPage: false
  });
  await writeFile(path.join(OUT, 'phuvang-probe.json'), JSON.stringify(probe, null, 2));
  console.log(JSON.stringify(probe, null, 2));
  await browser.close();
}

main().catch((e) => { console.error(e); process.exit(1); });
