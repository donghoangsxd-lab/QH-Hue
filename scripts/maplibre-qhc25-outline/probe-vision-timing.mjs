/**
 * Probe: vision QHC25 có render sau bao lâu / sau syncAxisLayers?
 */
import fs from 'fs';
import path from 'path';
import { createRequire } from 'module';
import { fileURLToPath } from 'url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const OUT = path.join(root, 'docs/screenshots/qhc25-outline-click');
const BASE = process.env.BASE_URL || 'http://127.0.0.1:8787';
const require = createRequire(path.join(root, 'package.json'));

async function loadPw() {
  try { return await import('playwright-core'); } catch { /* */ }
  return require('playwright-core');
}

function chromePath() {
  const local = process.env.LOCALAPPDATA || '';
  return [
    path.join(local, 'ms-playwright', 'chromium-1148', 'chrome-win', 'chrome.exe'),
    path.join(local, 'ms-playwright', 'chromium-1169', 'chrome-win', 'chrome.exe')
  ].find((p) => fs.existsSync(p));
}

const pw = await loadPw();
const browser = await pw.chromium.launch({
  headless: true,
  executablePath: chromePath(),
  args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader']
});
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const t0 = Date.now();
const log = (m, o) => console.log(`${((Date.now() - t0) / 1000).toFixed(1)}s`, m, o ?? '');

await page.goto(`${BASE}/?engine=maplibre`, { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.evaluate(() => {
  try { localStorage.setItem('qhhue_intro_off', '1'); } catch { /* */ }
  document.getElementById('overviewPanel')?.setAttribute('hidden', '');
  document.getElementById('introOverlay')?.remove();
});
await page.waitForFunction(() => !!window.__maplibreProto?.map, null, { timeout: 120000 });
log('map ready');

for (let i = 0; i < 60; i += 1) {
  const st = await page.evaluate(() => ({
    axes: !!window.__maplibreAxes,
    ctx: !!window.__maplibreContext,
    visionLayer: !!window.__maplibreProto?.map?.getLayer?.('axis-qhc25-vision-fill'),
    chk: !!document.getElementById('chk_qhc25')?.checked,
    level: document.getElementById('qhLevelSelect')?.value
  }));
  if (i % 5 === 0) log('wait', st);
  if (st.axes) break;
  await page.waitForTimeout(1000);
}

const syncRep = await page.evaluate(async () => {
  try { window.__maplibreShowAxis?.('quyhoach'); } catch { /* */ }
  const sel = document.getElementById('qhLevelSelect');
  if (sel) {
    sel.value = 'qhc25';
    sel.dispatchEvent(new Event('change', { bubbles: true }));
  }
  const t = Date.now();
  let rep = null;
  try {
    rep = await window.__maplibreAxes?.syncAxisLayers?.('quyhoach', { level: 'qhc25' });
  } catch (e) {
    return { err: String(e), ms: Date.now() - t };
  }
  return { rep, ms: Date.now() - t };
});
log('sync done', { ms: syncRep.ms, visionN: syncRep.rep?.visionN, layers: syncRep.rep?.layers });

await page.evaluate(() => {
  const map = window.__maplibreProto?.map;
  map?.fitBounds([[107.18, 16.18], [107.72, 16.62]], { padding: 40, animate: false, duration: 0 });
});

let tilesOk = false;
for (let i = 0; i < 40; i += 1) {
  const st = await page.evaluate(() => {
    const map = window.__maplibreProto?.map;
    if (!map) return { ok: false };
    const layers = [
      'axis-qhc25-vision-fill', 'axis-qhc25-vision-water', 'axis-qhc25-vision-green',
      'axis-qhc25-vision-line', 'axis-qhc25-vision-line-dash'
    ].filter((id) => map.getLayer(id));
    const w = map.getContainer().clientWidth;
    const h = map.getContainer().clientHeight;
    let n = 0;
    for (let y = h * 0.25; y < h * 0.75; y += 50) {
      for (let x = w * 0.25; x < w * 0.75; x += 50) {
        n += map.queryRenderedFeatures([x, y], { layers }).length;
      }
    }
    const vis = layers.map((id) => ({
      id,
      vis: map.getLayoutProperty(id, 'visibility'),
      op: (() => { try { return map.getPaintProperty(id, 'fill-opacity'); } catch { return null; } })()
    }));
    return {
      ok: true,
      zoom: map.getZoom(),
      tiles: map.areTilesLoaded?.(),
      moving: map.isMoving?.(),
      nFeats: n,
      src: !!map.getSource('axis-qhc25-vision'),
      vis,
      chk: !!document.getElementById('chk_qhc25')?.checked
    };
  });
  if (i % 4 === 0) log('idle-loop', st);
  if (st.nFeats > 20 && st.tiles) {
    tilesOk = true;
    break;
  }
  await page.waitForTimeout(500);
  await page.evaluate(async () => {
    const map = window.__maplibreProto?.map;
    if (!map) return;
    await new Promise((r) => {
      map.once('idle', r);
      setTimeout(r, 2000);
    });
  });
}

fs.mkdirSync(OUT, { recursive: true });
await page.screenshot({ path: path.join(OUT, 'probe-city-after-wait.png') });
const final = await page.evaluate(() => {
  const map = window.__maplibreProto?.map;
  const layers = [
    'axis-qhc25-vision-fill', 'axis-qhc25-vision-line', 'axis-qhc25-vision-line-dash'
  ].filter((id) => map?.getLayer(id));
  const w = map.getContainer().clientWidth;
  const h = map.getContainer().clientHeight;
  let n = 0;
  const sample = [];
  for (let y = h * 0.3; y < h * 0.7; y += 40) {
    for (let x = w * 0.3; x < w * 0.7; x += 40) {
      const feats = map.queryRenderedFeatures([x, y], { layers });
      n += feats.length;
      if (feats[0] && sample.length < 5) {
        sample.push({
          L: feats[0].properties?.L,
          k: feats[0].properties?.k,
          layer: feats[0].layer?.id,
          fill: feats[0].properties?._fill,
          line: feats[0].properties?._line
        });
      }
    }
  }
  return { n, sample, zoom: map.getZoom(), tiles: map.areTilesLoaded?.() };
});
fs.writeFileSync(path.join(OUT, 'probe-vision-timing.json'), JSON.stringify({ syncRep, final, tilesOk }, null, 2));
log('FINAL', final);
await browser.close();
console.log('tilesOk', tilesOk);
