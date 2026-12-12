#!/usr/bin/env node
/**
 * So sánh cặp Leaflet / MapLibre cho điểm HTKT (trục C, 15-GT…21-TT).
 * node scripts/shot-htkt-points-parity.mjs --base=http://127.0.0.1:8787
 *   --out=docs/screenshots/htkt-points-parity
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const BASE = (process.argv.find((a) => a.startsWith('--base='))?.slice(7)
  || process.env.SHOT_BASE
  || 'http://127.0.0.1:8787').replace(/\/$/, '');
const OUT = process.argv.find((a) => a.startsWith('--out='))?.slice(6)
  || path.join(root, 'docs/screenshots/htkt-points-parity');
fs.mkdirSync(OUT, { recursive: true });

let pw;
try {
  pw = require(path.join(root, 'node_modules/playwright-core'));
} catch {
  pw = require(path.join(root, '../QH-Hue/node_modules/playwright-core'));
}
const chromePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH
  || process.env.CHROME_PATH
  || null;
const browser = await pw.chromium.launch({
  headless: true,
  executablePath: chromePath || undefined
});

/** Điểm hạ tầng kỹ thuật tập trung quanh TP.Huế. */
const FRAME = {
  city:  { center: [107.59, 16.46], lfZoom: 13 },
  north: { center: [107.60, 16.50], lfZoom: 14 }
};

async function prep(page) {
  await page.evaluate(() => {
    document.getElementById('overviewPanel')?.setAttribute('hidden', '');
    try { localStorage.setItem('qhhue_intro_off', '1'); } catch { /* */ }
    document.querySelectorAll('.toast, #dataLoadNotice, #loadProgress, #debugBar').forEach((el) => {
      el.hidden = true;
      el.style.display = 'none';
    });
  });
}

async function openAxis(page, axis) {
  await page.locator(`#axisDock [data-axis-dock="${axis}"]`).click({ force: true }).catch(() => {});
  await page.waitForTimeout(250);
  const on = await page.evaluate((a) => document.getElementById('layerMain')?.dataset?.active === a, axis);
  if (!on) {
    await page.locator('#layerMagTrack .is-current').click({ force: true }).catch(() => {});
    await page.waitForTimeout(100);
    await page.locator(`#layerMagMenu:not([hidden]) [data-mag-go="${axis}"]`).click({ force: true }).catch(() => {});
    await page.waitForTimeout(400);
  }
  if (await page.evaluate(() => window.__qhMapEngine === 'maplibre')) {
    await page.evaluate(async (a) => { await window.__maplibreAxes?.syncAxisLayers?.(a); }, axis);
  }
  await page.waitForTimeout(700);
}

async function setFrame(page, engine, frame) {
  const { center, lfZoom } = frame;
  await page.evaluate(async ({ eng, center: c, lfZoom: z }) => {
    if (eng === 'maplibre') {
      window.__maplibreProto?.map?.jumpTo?.({ center: c, zoom: z - 1 });
      return;
    }
    let Lmap = window.__leafletMap;
    if (!Lmap) {
      try {
        const me = await import('/js/mapEngine.js');
        Lmap = me.map;
        window.__leafletMap = Lmap;
      } catch { /* */ }
    }
    if (Lmap?.setView) Lmap.setView([c[1], c[0]], z, { animate: false });
  }, { eng: engine, center, lfZoom });
  await page.waitForTimeout(450);
}

async function waitIdle(page, engine, ms = 10000) {
  if (engine === 'maplibre') {
    await page.evaluate(async (timeout) => {
      const map = window.__maplibreProto?.map;
      if (!map) return;
      await new Promise((resolve) => {
        const t = setTimeout(resolve, timeout);
        map.once('idle', () => { clearTimeout(t); resolve(); });
      });
    }, ms);
  } else {
    await page.waitForTimeout(1500);
  }
}

/** Đổi sector trục C → kích hoạt ngành HTKT cụ thể. */
async function pickSector(page, sectorId) {
  await page.evaluate((id) => {
    // Tìm nút chip sector trong axisDock/layerPanel
    const btn = document.querySelector(`[data-cn-sector-pick="${id}"], [data-nganh="${id}"]`);
    if (btn) { btn.click(); return; }
    // Fallback: cập nhật browseState trực tiếp
    try {
      import('/js/facetStore.js').then(({ setBrowseState }) => {
        setBrowseState({ sector: id, axis: 'hatang' });
      });
    } catch { /* */ }
  }, sectorId);
  await page.waitForTimeout(500);
}

async function getHtktPointCount(page, engine) {
  if (engine === 'maplibre') {
    return page.evaluate(() => {
      try {
        const map = window.__maplibreProto?.map;
        if (!map) return -1;
        const feats = map.queryRenderedFeatures({ layers: ['infra-ht-circle', 'infra-ht-pending'] }) || [];
        return feats.filter((f) => /^1[5-9]-|^2[01]-/.test(f.properties?.type || '')).length;
      } catch { return -1; }
    });
  }
  return page.evaluate(() => {
    try {
      const { state } = window.__qhState || {};
      if (!state) return -1;
      return (state.rawDataList || []).filter((p) => /^(15|16|17|18|19|20|21)-/.test(p.type || '')).length;
    } catch { return -1; }
  });
}

async function shotEngine(engine) {
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  const q = engine === 'leaflet' ? 'engine=leaflet' : 'engine=maplibre';
  await page.goto(`${BASE}/?${q}&intro=0`, { waitUntil: 'domcontentloaded', timeout: 180000 });
  if (engine === 'maplibre') {
    await page.waitForFunction(() => !!window.__maplibreAxes, null, { timeout: 120000 });
  } else {
    await page.waitForFunction(
      () => !!window.L && !!document.querySelector('.leaflet-container'),
      null, { timeout: 120000 }
    );
  }
  await page.evaluate(async () => {
    try { const me = await import('/js/mapEngine.js'); if (me.map) window.__leafletMap = me.map; } catch { /* */ }
  });
  await prep(page);
  await page.waitForTimeout(1500);

  // Mở trục C (Hạ tầng kỹ thuật)
  await openAxis(page, 'hatang');
  await page.waitForTimeout(1000);

  // Khung thành phố — tất cả sector
  await setFrame(page, engine, FRAME.city);
  await waitIdle(page, engine);
  const nAll = await getHtktPointCount(page, engine);
  console.log(engine, 'htkt-city nPoints=', nAll);
  await page.screenshot({ path: path.join(OUT, `${engine}-c-city.png`), fullPage: false });

  // Zoom gần hơn — ảnh pair chính
  await setFrame(page, engine, FRAME.north);
  await waitIdle(page, engine);
  const nZoom = await getHtktPointCount(page, engine);
  console.log(engine, 'htkt-north nPoints=', nZoom);
  await page.screenshot({ path: path.join(OUT, `${engine}-c-north.png`), fullPage: false });

  // Thử đổi sector giao-thong
  await pickSector(page, 'giao-thong');
  if (engine === 'maplibre') {
    await page.evaluate(async () => { await window.__maplibreAxes?.syncAxisLayers?.('hatang'); });
  }
  await waitIdle(page, engine);
  await page.screenshot({ path: path.join(OUT, `${engine}-c-gt.png`), fullPage: false });

  await page.close();
  return { nAll, nZoom };
}

console.log('Chụp Leaflet...');
const lf = await shotEngine('leaflet');
console.log('Chụp MapLibre...');
const ml = await shotEngine('maplibre');

console.log('\n=== HTKT parity shot summary ===');
console.log('Leaflet  city:', lf.nAll, 'north:', lf.nZoom);
console.log('MapLibre city:', ml.nAll, 'north:', ml.nZoom);

const report = { leaflet: lf, maplibre: ml, engine: 'both', out: OUT };
fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify(report, null, 2));
console.log('Ảnh đã lưu vào', OUT);

await browser.close();
