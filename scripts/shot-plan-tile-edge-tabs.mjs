#!/usr/bin/env node
/**
 * Chụp Phú Xuân z14/z16 × 4 tab — mỗi ảnh phải có lô/vùng của tab (queryRenderedFeatures > 0).
 * QHCT: bật đồ án Nam Giao (gần Phú Xuân); nếu viewport Phú Xuân = 0 thì nhảy tâm Nam Giao.
 *
 *   node scripts/shot-plan-tile-edge-tabs.mjs --base=http://127.0.0.1:8794 --phase=after
 */
import { createRequire } from 'node:module';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const require = createRequire(import.meta.url);

const BASE = (process.argv.find((a) => a.startsWith('--base='))?.slice(7)
  || process.env.SHOT_BASE
  || 'http://127.0.0.1:8787').replace(/\/$/, '');
const PHASE = (process.argv.find((a) => a.startsWith('--phase='))?.slice(8) || 'after');
const OUT = path.join(root, 'docs/screenshots/qhc25-outline-click');

/** Phú Xuân / Đại Nội — cùng khung before/after. */
const PHU_XUAN = { lng: 107.5845, lat: 16.4678 };
/** QHCT Đàn Nam Giao — cùng kinh độ, hơi nam; dùng khi Phú Xuân không có lô QHCT. */
const NAM_GIAO = { lng: 107.5847, lat: 16.4384 };
const QHCT_SLUG = 'qhct-dan-nam-giao-va-vung-phu-can-a07164ce';

const TABS = [
  {
    id: 'qhc25',
    level: 'qhc25',
    layers: ['axis-qhc25-vision-fill', 'axis-qhc25-vision-water', 'axis-qhc25-vision-green']
  },
  {
    id: 'qhc10',
    level: 'qhc10',
    layers: ['plan-qhc_10000-solid', 'plan-qhc_10000-white']
  },
  {
    id: 'qhpk',
    level: 'qhpk',
    layers: ['plan-qhpk_2000-solid', 'plan-qhpk_2000-white']
  },
  {
    id: 'qhct',
    level: 'qhct',
    layers: ['plan-qhct_500-solid', 'plan-qhct_500-white'],
    enableSlug: QHCT_SLUG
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

async function selectLevel(page, tab) {
  await page.locator('#layerMagTrack [data-main-tab="quyhoach"]').click({ force: true }).catch(() => {});
  await page.waitForTimeout(500);
  await page.selectOption('#qhLevelSelect', tab.level).catch(() => {});
  await page.evaluate(async (lv) => {
    try { await window.__maplibreAxes?.syncAxisLayers?.('quyhoach', { level: lv }); } catch { /* */ }
  }, tab.level);
  await page.waitForTimeout(2500);

  if (tab.enableSlug) {
    await page.evaluate((slug) => {
      const info = window.__maplibreProto?.paintInfo;
      try {
        info?.setPlanVisible?.('qhct_500', true);
        info?.clearSchemeVisibility?.();
        info?.setSchemesVisible?.([slug], true);
        info?.resync?.();
      } catch { /* */ }
    }, tab.enableSlug);
    await page.waitForTimeout(1500);
  }
}

async function flyIdle(page, center, z) {
  await page.evaluate(({ lng, lat, z: zoom }) => {
    const map = window.__maplibreProto?.map;
    if (!map) throw new Error('no map');
    map.jumpTo({ center: [lng, lat], zoom });
  }, { ...center, z });
  await page.waitForTimeout(800);
  await page.evaluate(async () => {
    const map = window.__maplibreProto?.map;
    if (!map) return;
    await new Promise((resolve) => {
      const t = setTimeout(resolve, 6000);
      map.once('idle', () => { clearTimeout(t); resolve(); });
    });
    try { window.__maplibreProto?.paintInfo?.resync?.(); } catch { /* */ }
    await new Promise((r) => setTimeout(r, 1000));
  });
}

async function countLots(page, layerIds) {
  return page.evaluate((layers) => {
    const map = window.__maplibreProto?.map;
    if (!map) return { n: -1, ids: [] };
    const ids = layers.filter((id) => {
      if (!map.getLayer(id)) return false;
      try {
        return map.getLayoutProperty(id, 'visibility') !== 'none';
      } catch {
        return true;
      }
    });
    // Thêm pat layers cùng prefix
    const style = map.getStyle?.() || {};
    for (const l of style.layers || []) {
      const id = String(l.id || '');
      if (l.type !== 'fill') continue;
      if (!layers.some((p) => id.startsWith(p.replace(/-(solid|white)$/, '')))) continue;
      if (ids.includes(id)) continue;
      try {
        if (map.getLayoutProperty(id, 'visibility') === 'none') continue;
      } catch { /* */ }
      ids.push(id);
    }
    let n = 0;
    try {
      n = ids.length ? (map.queryRenderedFeatures({ layers: ids }) || []).length : 0;
    } catch {
      n = -1;
    }
    return { n, ids };
  }, layerIds);
}

async function ensureLots(page, tab, z) {
  // QHCT không có lô phủ Phú Xuân — luôn tâm Nam Giao (cùng hành lang lng).
  let center = tab.id === 'qhct' ? { ...NAM_GIAO } : { ...PHU_XUAN };
  await flyIdle(page, center, z);
  if (tab.id === 'qhct') {
    await page.evaluate((slug) => {
      const info = window.__maplibreProto?.paintInfo;
      try {
        info?.setPlanVisible?.('qhct_500', true);
        info?.clearSchemeVisibility?.();
        info?.setSchemesVisible?.([slug], true);
        info?.resync?.();
      } catch { /* */ }
    }, QHCT_SLUG);
    await page.waitForTimeout(2000);
    await page.evaluate(async () => {
      const map = window.__maplibreProto?.map;
      if (!map) return;
      await new Promise((r) => {
        const t = setTimeout(r, 5000);
        map.once('idle', () => { clearTimeout(t); r(); });
      });
      try { window.__maplibreProto?.paintInfo?.resync?.(); } catch { /* */ }
      await new Promise((r) => setTimeout(r, 1000));
    });
  }
  let hit = await countLots(page, tab.layers);
  // QHPK/QHC10: đôi khi solid ẩn ở z16 — đợi pat
  if (hit.n <= 0 && (tab.id === 'qhpk' || tab.id === 'qhc10')) {
    await page.waitForTimeout(2500);
    try { await page.evaluate(() => window.__maplibreProto?.paintInfo?.resync?.()); } catch { /* */ }
    await page.waitForTimeout(1500);
    hit = await countLots(page, tab.layers);
  }
  return { center, hit };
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

  const shots = [];
  let failed = 0;
  for (const tab of TABS) {
    await selectLevel(page, tab);
    for (const z of [14, 16]) {
      const { center, hit } = await ensureLots(page, tab, z);
      const tag = PHASE === 'before' ? 'before' : 'after';
      const name = `tile-edge-${tab.id}-z${z}-${tag}.png`;
      const full = path.join(OUT, name);
      await page.screenshot({ path: full, fullPage: false });
      const row = {
        tab: tab.id,
        z,
        center,
        feats: hit.n,
        layers: hit.ids,
        path: full
      };
      shots.push(row);
      if (hit.n <= 0) {
        failed += 1;
        console.error('FAIL no lots', name, hit);
      } else {
        console.log('shot', name, `feats=${hit.n}`, `center=${center.lng},${center.lat}`);
      }
    }
  }

  await writeFile(
    path.join(OUT, `tile-edge-shots-${PHASE}.json`),
    JSON.stringify({ base: BASE, phase: PHASE, at: new Date().toISOString(), shots }, null, 2)
  );
  await browser.close();
  if (failed) {
    console.error(`shot-plan-tile-edge-tabs: ${failed} ảnh không có lô`);
    process.exit(1);
  }
  console.log('shot-plan-tile-edge-tabs: ok', shots.length);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
