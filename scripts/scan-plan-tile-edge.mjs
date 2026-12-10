#!/usr/bin/env node
/**
 * Quét 4 tab quy hoạch: đếm đoạn line render trùng mép tile (x/y = bội 4096).
 * Phải = 0 từng tab tại Phú Xuân z14 và z16.
 *
 *   node scripts/scan-plan-tile-edge.mjs --base=http://127.0.0.1:8787
 */
import { createRequire } from 'node:module';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const require = createRequire(import.meta.url);

const BASE = (process.argv.find((a) => a.startsWith('--base='))?.slice(7)
  || process.env.SCAN_BASE
  || 'http://127.0.0.1:8787').replace(/\/$/, '');
const OUT = path.join(root, 'docs/screenshots/qhc25-outline-click');
/** Phú Xuân / Kinh thành — đủ QHPK + QHC. */
const PHU_XUAN = { lng: 107.5845, lat: 16.4678 };

const TABS = [
  {
    id: 'qhc25',
    level: 'qhc25',
    // Chỉ viền quy hoạch tab này — không đếm overlay-admin (ranh hành chính GeoJSON).
    layers: [
      'axis-qhc25-vision-line',
      'axis-qhc25-vision-line-dash',
      'plan-qhpk_2000-line',
      'plan-qhc_10000-line',
      'plan-qhct_500-line',
      'plan-ranh_do_an-ranh'
    ]
  },
  {
    id: 'qhc10',
    level: 'qhc10',
    layers: [
      'plan-qhc_10000-line',
      'plan-ranh_do_an-ranh',
      'axis-qhc10-catalog-ranh-line'
    ]
  },
  {
    id: 'qhpk',
    level: 'qhpk',
    layers: [
      'plan-qhpk_2000-line',
      'plan-ranh_do_an-ranh'
    ]
  },
  {
    id: 'qhct',
    level: 'qhct',
    layers: [
      'plan-qhct_500-line',
      'plan-ranh_do_an-ranh',
      'axis-qhct-catalog-ranh-line'
    ]
  }
];

async function loadPw() {
  try { return require(path.join(root, 'node_modules/playwright-core')); }
  catch {
    try { return require('playwright-core'); }
    catch { return require('playwright'); }
  }
}

async function closeIntro(page) {
  await page.evaluate(() => {
    document.getElementById('overviewPanel')?.setAttribute('hidden', '');
    try { localStorage.setItem('qhhue_intro_off', '1'); } catch { /* */ }
    document.getElementById('introOverlay')?.remove();
    document.body.classList.remove('intro-open', 'overview-open');
  });
}

async function selectLevel(page, level) {
  await page.locator('#layerMagTrack [data-main-tab="quyhoach"]').click({ force: true }).catch(() => {});
  await page.waitForTimeout(500);
  await page.selectOption('#qhLevelSelect', level).catch(() => {});
  await page.evaluate(async (lv) => {
    try { await window.__maplibreAxes?.syncAxisLayers?.('quyhoach', { level: lv }); } catch { /* */ }
  }, level);
  await page.waitForTimeout(3500);
}

async function fly(page, z) {
  await page.evaluate(({ lng, lat, z: zoom }) => {
    const map = window.__maplibreProto?.map;
    if (!map) throw new Error('no map');
    map.jumpTo({ center: [lng, lat], zoom });
  }, { ...PHU_XUAN, z });
  await page.waitForTimeout(1000);
  await page.evaluate(async () => {
    const map = window.__maplibreProto?.map;
    if (!map) return;
    await new Promise((resolve) => {
      const t = setTimeout(resolve, 6000);
      map.once('idle', () => { clearTimeout(t); resolve(); });
    });
    try { window.__maplibreProto?.paintInfo?.resync?.(); } catch { /* */ }
    await new Promise((r) => setTimeout(r, 1200));
    try { window.__maplibreProto?.paintInfo?.resync?.(); } catch { /* */ }
    await new Promise((r) => setTimeout(r, 800));
  });
}

async function countEdges(page, layerIds) {
  return page.evaluate((layers) => {
    const TILE_EXTENT = 4096;
    const map = window.__maplibreProto?.map;
    if (!map) return { n: -1, err: 'no map' };
    const zoom = Math.floor(Number(map.getZoom()) || 0);
    const lngLatToTilePx = (lng, lat, z) => {
      const n = 2 ** z;
      const x = ((Number(lng) + 180) / 360) * n * TILE_EXTENT;
      const latRad = Number(lat) * Math.PI / 180;
      const y = (0.5 - Math.log((1 + Math.sin(latRad)) / (1 - Math.sin(latRad))) / (4 * Math.PI))
        * n * TILE_EXTENT;
      return [x, y];
    };
    const nearMultiple = (v, step, eps) => {
      const k = Math.round(v / step);
      return Math.abs(v - k * step) <= eps;
    };
    // Mép tile giả: đoạn dài dọc x/y = k×4096 (khung ô). Bỏ đoạn ngắn (ranh thật trùng lưới).
    const onEdge = (lng0, lat0, lng1, lat1, z, eps = 2) => {
      const [x0, y0] = lngLatToTilePx(lng0, lat0, z);
      const [x1, y1] = lngLatToTilePx(lng1, lat1, z);
      const len = Math.hypot(x1 - x0, y1 - y0);
      if (len < 128) return false;
      if (
        nearMultiple(x0, TILE_EXTENT, eps)
        && nearMultiple(x1, TILE_EXTENT, eps)
        && Math.round(x0 / TILE_EXTENT) === Math.round(x1 / TILE_EXTENT)
      ) return true;
      if (
        nearMultiple(y0, TILE_EXTENT, eps)
        && nearMultiple(y1, TILE_EXTENT, eps)
        && Math.round(y0 / TILE_EXTENT) === Math.round(y1 / TILE_EXTENT)
      ) return true;
      return false;
    };
    // Chỉ các layer trong danh sách tab + đang visible (không auto-thêm — tránh race).
    const ids = [];
    const hidden = [];
    for (const id of layers) {
      if (!map.getLayer(id)) continue;
      let vis = 'visible';
      try { vis = map.getLayoutProperty(id, 'visibility') || 'visible'; } catch { /* */ }
      if (vis === 'none') {
        hidden.push(id);
        continue;
      }
      ids.push(id);
    }
    let feats = [];
    try {
      feats = ids.length ? (map.queryRenderedFeatures({ layers: ids }) || []) : [];
    } catch (e) {
      return { n: -1, err: String(e?.message || e), layers: ids, hidden, zoom };
    }
    let n = 0;
    const walk = (coords) => {
      for (let i = 0; i < coords.length - 1; i += 1) {
        const a = coords[i];
        const b = coords[i + 1];
        if (!a || !b || a.length < 2 || b.length < 2) continue;
        if (onEdge(a[0], a[1], b[0], b[1], zoom)) n += 1;
      }
    };
    for (const f of feats) {
      const g = f?.geometry;
      if (!g) continue;
      if (g.type === 'LineString') walk(g.coordinates || []);
      else if (g.type === 'MultiLineString') {
        for (const line of g.coordinates || []) walk(line || []);
      }
    }
    return { n, layers: ids, hidden, zoom, feats: feats.length };
  }, layerIds);
}

async function main() {
  await mkdir(OUT, { recursive: true });
  const pw = await loadPw();
  const browser = await pw.chromium.launch({
    headless: true,
    executablePath: process.env.CHROME_PATH || undefined
  });
  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    serviceWorkers: 'block'
  });
  const page = await context.newPage();
  await page.goto(`${BASE}/?engine=maplibre&intro=0&_=${Date.now()}`, {
    waitUntil: 'domcontentloaded',
    timeout: 120000
  });
  await page.waitForFunction(() => !!window.__maplibreProto?.map, { timeout: 120000 });
  await closeIntro(page);
  await page.waitForTimeout(1500);

  const report = { base: BASE, at: new Date().toISOString(), tabs: [] };
  let failed = 0;
  for (const tab of TABS) {
    await selectLevel(page, tab.level);
    const row = { id: tab.id, level: tab.level, zooms: {} };
    for (const z of [14, 16]) {
      await fly(page, z);
      const hit = await countEdges(page, tab.layers);
      row.zooms[z] = hit;
      if (hit.n !== 0) {
        failed += 1;
        console.error(`FAIL ${tab.id} z${z}: tile-edge segments = ${hit.n}`, hit);
      } else {
        console.log(`ok ${tab.id} z${z}: 0 (feats=${hit.feats}, layers=${hit.layers?.length})`);
      }
    }
    report.tabs.push(row);
  }

  const outPath = path.join(OUT, 'tile-edge-scan.json');
  await writeFile(outPath, JSON.stringify(report, null, 2));
  console.log('wrote', outPath);
  await browser.close();
  if (failed) {
    console.error(`scan-plan-tile-edge: ${failed} case(s) != 0`);
    process.exit(1);
  }
  console.log('scan-plan-tile-edge: ok');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
