#!/usr/bin/env node
/**
 * Thanh Thủy QHPK z17 — before/after MapLibre + Leaflet cùng khung + crop dải ngang.
 *   node scripts/maplibre-qhc25-outline/shot-thanhthuy-qhpk.mjs --base=http://127.0.0.1:8794 --tag=after
 *   node scripts/maplibre-qhc25-outline/shot-thanhthuy-qhpk.mjs --base=http://127.0.0.1:8795 --tag=before
 */
import { createRequire } from 'node:module';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const require = createRequire(import.meta.url);
const BASE = (process.argv.find((a) => a.startsWith('--base='))?.slice(7) || 'http://127.0.0.1:8794').replace(/\/$/, '');
const TAG = (process.argv.find((a) => a.startsWith('--tag='))?.slice(5) || 'after').replace(/[^a-z0-9_-]/gi, '');
const OUT = path.join(root, 'docs/screenshots/qhc25-outline');
const CENTER = { lng: 107.60, lat: 16.43, z: 17 };
const CROP = { x: 320, y: 360, width: 760, height: 200 };

async function loadPw() {
  try { return require(path.join(root, 'node_modules/playwright-core')); }
  catch { try { return require('playwright-core'); } catch { return require('playwright'); } }
}

async function boot(page, engine) {
  await page.goto(`${BASE}/?engine=${engine}&intro=0&_=${Date.now()}`, {
    waitUntil: 'domcontentloaded',
    timeout: 120000
  });
  if (engine === 'maplibre') {
    await page.waitForFunction(() => !!window.__maplibreProto?.map, { timeout: 120000 });
  } else {
    await page.waitForFunction(() => !!window.L || !!document.querySelector('#map .leaflet-container'), { timeout: 120000 });
  }
  await page.evaluate(() => {
    document.getElementById('overviewPanel')?.setAttribute('hidden', '');
    try { localStorage.setItem('qhhue_intro_off', '1'); } catch { /* */ }
    document.getElementById('introOverlay')?.remove();
    document.body.classList.remove('intro-open', 'overview-open');
  });
  await page.locator('#layerMagTrack [data-main-tab="quyhoach"]').click({ force: true }).catch(() => {});
  await page.waitForTimeout(500);

  if (engine === 'maplibre') {
    await page.waitForTimeout(3000);
    // Chặn fitCityFrame / fitBounds từ syncAxis — giữ khung Thanh Thủy.
    await page.evaluate(() => {
      const map = window.__maplibreProto?.map;
      if (map && !map.__qhShotLock) {
        map.__qhShotLock = true;
        map.fitBounds = () => map;
        if (window.__maplibreAxes) {
          window.__maplibreAxes.fitCityFrameGl = () => null;
        }
      }
    });
    const force = async () => {
      await page.evaluate((c) => {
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
            if (String(l.id).startsWith('axis-qhc25-vision')) {
              map.setLayoutProperty(l.id, 'visibility', 'none');
            }
          }
          map.jumpTo({ center: [c.lng, c.lat], zoom: c.z });
        } catch { /* */ }
      }, CENTER);
    };
    for (let i = 0; i < 5; i++) {
      await force();
      await page.waitForTimeout(700);
    }
  } else {
    await page.evaluate(() => {
      const sel = document.getElementById('qhLevelSelect');
      if (sel && sel.value !== 'qhpk') {
        sel.value = 'qhpk';
        sel.dispatchEvent(new Event('change', { bubbles: true }));
      }
      const chk = document.getElementById('chk_projects');
      if (chk && !chk.checked) {
        chk.checked = true;
        chk.dispatchEvent(new Event('change', { bubbles: true }));
      }
    });
  }
  await page.waitForTimeout(1200);

  if (engine === 'maplibre') {
    await page.evaluate((c) => {
      window.__maplibreProto.map.jumpTo({ center: [c.lng, c.lat], zoom: c.z });
    }, CENTER);
  } else {
    await page.evaluate(async (c) => {
      try {
        const { map } = await import('./js/mapEngine.js');
        window.__qhMap = map;
      } catch { /* */ }
      const m = window.__qhMap || window.map;
      if (m?.setView) m.setView([c.lat, c.lng], c.z, { animate: false });
    }, CENTER);
    for (let i = 0; i < 2; i++) {
      await page.waitForTimeout(1000);
      await page.evaluate((c) => {
        const m = window.__qhMap || window.map;
        if (m?.setView) m.setView([c.lat, c.lng], c.z, { animate: false });
      }, CENTER);
    }
  }

  if (engine === 'maplibre') {
    await page.evaluate(async (c) => {
      const map = window.__maplibreProto.map;
      map.jumpTo({ center: [c.lng, c.lat], zoom: c.z });
      window.__maplibreProto?.paintInfo?.setPlanVisible?.('qhpk_2000', true);
      await new Promise((r) => {
        const t = setTimeout(r, 8000);
        map.once('idle', () => { clearTimeout(t); r(); });
      });
      try { window.__maplibreProto?.paintInfo?.resync?.(); } catch { /* */ }
      map.jumpTo({ center: [c.lng, c.lat], zoom: c.z });
    }, CENTER);
  }
  await page.waitForTimeout(2000);
}

async function probe(page, engine) {
  if (engine !== 'maplibre') return { engine: 'leaflet' };
  return page.evaluate(() => {
    const map = window.__maplibreProto.map;
    const ids = (map.getStyle()?.layers || []).map((l) => l.id).filter((id) => /qhpk_2000-(white|solid|line)|-pat-/.test(id));
    const layers = {};
    for (const id of ids) {
      let n = 0;
      let vis = null;
      let opacity = null;
      try { vis = map.getLayoutProperty(id, 'visibility'); } catch { /* */ }
      try { opacity = map.getPaintProperty(id, 'fill-opacity'); } catch { /* */ }
      try { n = (map.queryRenderedFeatures({ layers: [id] }) || []).length; } catch { /* */ }
      if (n || vis === 'visible') layers[id] = { n, vis, opacity };
    }
    const gt = [];
    const w = map.getCanvas().width;
    const h = map.getCanvas().height;
    for (let yi = 3; yi <= 9; yi++) {
      for (let xi = 3; xi <= 13; xi++) {
        const x = Math.round((w * xi) / 16);
        const y = Math.round((h * yi) / 12);
        const feats = map.queryRenderedFeatures([x, y]) || [];
        for (const f of feats) {
          const loai = String(f.properties?.loai_dat || f.properties?.l || '');
          if (!/^(GT|T-GT|C-GTDT|C-GTDN)$/i.test(loai)) continue;
          gt.push({ layer: f.layer?.id, type: f.layer?.type, loai, xy: [x, y] });
        }
      }
    }
    return {
      engine: 'maplibre',
      zoom: map.getZoom(),
      center: map.getCenter(),
      layers,
      gtSample: gt.slice(0, 12),
      gtLayerCounts: gt.reduce((a, h) => { a[h.layer] = (a[h.layer] || 0) + 1; return a; }, {})
    };
  });
}

const browser = await (await loadPw()).chromium.launch({
  headless: true,
  executablePath: process.env.CHROME_PATH || undefined
});
await mkdir(OUT, { recursive: true });
const summary = { tag: TAG, base: BASE, center: CENTER };

for (const engine of ['maplibre', 'leaflet']) {
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 }, serviceWorkers: 'block' });
  try {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
    await boot(page, engine);
    const info = await probe(page, engine);
    summary[engine] = info;
    const stem = `thanhthuy-qhpk-${TAG}-${engine}`;
    await page.screenshot({ path: path.join(OUT, `${stem}.png`), fullPage: false });
    await page.screenshot({ path: path.join(OUT, `${stem}-seam-crop.png`), clip: CROP });
    console.log('wrote', stem, info.gtLayerCounts || 'leaflet');
  } catch (err) {
    summary[engine] = { error: String(err) };
    console.error(engine, err);
  }
  await page.close();
}

await writeFile(path.join(OUT, `thanhthuy-qhpk-${TAG}-shots.json`), JSON.stringify(summary, null, 2));
await browser.close();
console.log(JSON.stringify(summary, null, 2));
