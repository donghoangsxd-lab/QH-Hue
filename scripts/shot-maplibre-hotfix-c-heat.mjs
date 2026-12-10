#!/usr/bin/env node
/**
 * Ảnh cặp MapLibre/Leaflet — cùng tâm, ML zoom = LF zoom − 1.
 * node scripts/shot-maplibre-hotfix-c-heat.mjs --base=http://127.0.0.1:8787
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const BASE = (process.argv.find((a) => a.startsWith('--base='))?.slice(7)
  || 'http://127.0.0.1:8787').replace(/\/$/, '');
const OUT = path.join(root, 'docs/screenshots/maplibre-hotfix-c-heat');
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

/** Khung cặp: center [lng,lat], leafletZoom — MapLibre dùng zoom−1. */
const FRAME = {
  city: { center: [107.59, 16.46], lfZoom: 11 },
  bridge: { center: [107.588883, 16.469063], lfZoom: 16 }, // Cầu Trường Tiền
  arch: { center: [107.5796531, 16.4583297], lfZoom: 17 }, // Cơ quan ĐH Huế
  badge: { center: [107.595, 16.47], lfZoom: 12 }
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
      window.__maplibreProto?.map?.jumpTo?.({ center: c, zoom: Math.max(0, z - 1) });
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

async function waitIdle(page, engine, ms = 8000) {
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
    await page.waitForTimeout(900);
  }
}

async function shotEngine(engine) {
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  const q = engine === 'leaflet' ? 'engine=leaflet' : 'engine=maplibre';
  await page.goto(`${BASE}/?${q}&intro=0`, { waitUntil: 'domcontentloaded', timeout: 180000 });
  if (engine === 'maplibre') {
    await page.waitForFunction(() => !!window.__maplibreAxes, null, { timeout: 120000 });
  } else {
    await page.waitForFunction(() => !!window.L && document.querySelector('.leaflet-container'), null, {
      timeout: 120000
    });
  }
  // Expose Leaflet map for setFrame
  await page.evaluate(async () => {
    try {
      const me = await import('/js/mapEngine.js');
      if (me.map) window.__leafletMap = me.map;
    } catch { /* */ }
  });
  await prep(page);
  await page.waitForTimeout(1000);

  // --- C open ---
  await openAxis(page, 'hatang');
  await setFrame(page, engine, FRAME.city);
  await waitIdle(page, engine);
  await page.screenshot({ path: path.join(OUT, `${engine}-c-open.png`), fullPage: false });

  // --- C tick «Cầu giao thông dạng đường» + crop cầu ---
  const bridgeInfo = await page.evaluate(async (eng) => {
    const labels = [...document.querySelectorAll('#layerMain label')];
    let input = null;
    for (const lab of labels) {
      if (/Cầu giao thông dạng đường/i.test(lab.textContent || '')) {
        input = lab.querySelector('input[type="checkbox"]');
        break;
      }
    }
    if (!input) {
      input = document.querySelector('#layerMain input[data-htkt-sector="giao-thong"]');
    }
    if (input && !input.checked) {
      input.checked = true;
      input.dispatchEvent(new Event('change', { bubbles: true }));
    }
    if (eng === 'maplibre') {
      window.__maplibreAxes?.syncCnFromCheckboxes?.();
      await window.__maplibreAxes?.syncAxisLayers?.('hatang');
      window.__maplibreProto?.map?.jumpTo?.({ center: [107.588883, 16.469063], zoom: 15 });
      await new Promise((r) => {
        const t = setTimeout(r, 4000);
        window.__maplibreProto?.map?.once?.('idle', () => { clearTimeout(t); r(); });
      });
      const map = window.__maplibreProto?.map;
      const live = ['bridges-sides-line', 'bridges-flare-line'].filter((id) => map?.getLayer?.(id));
      let n = 0;
      try { n = map.queryRenderedFeatures({ layers: live }).length; } catch { /* */ }
      return {
        found: !!input,
        bridgesOn: window.__maplibreAxes?.syncBridgesToTraffic?.(),
        n,
        vis: live.map((id) => map.getLayoutProperty(id, 'visibility'))
      };
    }
    return { found: !!input };
  }, engine);
  console.log(engine, 'bridge', bridgeInfo);
  await page.waitForTimeout(600);
  await setFrame(page, engine, FRAME.bridge);
  await waitIdle(page, engine, 10000);
  await page.screenshot({ path: path.join(OUT, `${engine}-c-tick1.png`), fullPage: false });
  await page.screenshot({
    path: path.join(OUT, `${engine}-c-bridge-crop.png`),
    clip: { x: 380, y: 200, width: 520, height: 400 }
  });

  // --- D heatmap ---
  await openAxis(page, 'xahoi');
  await page.evaluate(() => {
    const chk = document.getElementById('chk_heat');
    if (chk && !chk.checked) {
      chk.checked = true;
      chk.dispatchEvent(new Event('change', { bubbles: true }));
    }
    window.__maplibreAxes?.setHeatVisible?.(true);
  });
  await setFrame(page, engine, FRAME.city);
  await page.waitForTimeout(engine === 'leaflet' ? 2000 : 600);
  await waitIdle(page, engine);
  await page.screenshot({ path: path.join(OUT, `${engine}-d-heatmap.png`), fullPage: false });

  // --- A: D→A (heatmap/icon D phải tắt) ---
  await openAxis(page, 'hanhchinh');
  await page.evaluate(() => {
    const sel = document.getElementById('adminTabSelect');
    if (sel) {
      sel.value = 'dothi';
      sel.dispatchEvent(new Event('change', { bubbles: true }));
    }
    document.querySelector('[data-admin-tab="dothi"]')?.click();
  });
  await page.waitForTimeout(400);
  if (engine === 'maplibre') {
    await page.evaluate(async () => {
      await window.__maplibreAxes?.syncAxisLayers?.('hanhchinh');
    });
  }
  await setFrame(page, engine, FRAME.city);

  // HT
  await page.evaluate(async (eng) => {
    document.querySelector('#layerTools [data-view-mode="HT"]')?.click();
    if (eng === 'maplibre') await window.__maplibreAxes?.setAdminUrbanSide?.('HT');
  }, engine);
  await page.waitForTimeout(700);
  await waitIdle(page, engine);
  await page.screenshot({ path: path.join(OUT, `${engine}-a-urban-ht.png`), fullPage: false });

  // QH — cùng mode cả hai engine
  await page.evaluate(async (eng) => {
    document.querySelector('#layerTools [data-view-mode="QH"]')?.click();
    if (eng === 'maplibre') await window.__maplibreAxes?.setAdminUrbanSide?.('QH');
  }, engine);
  await page.waitForTimeout(900);
  await setFrame(page, engine, FRAME.city);
  await waitIdle(page, engine);
  await page.screenshot({ path: path.join(OUT, `${engine}-a-urban-qh.png`), fullPage: false });

  // Badge crop — vẫn QH
  await setFrame(page, engine, FRAME.badge);
  await waitIdle(page, engine);
  await page.screenshot({
    path: path.join(OUT, `${engine}-a-badge-crop.png`),
    clip: { x: 420, y: 220, width: 420, height: 320 }
  });

  // --- E arch focus ---
  await openAxis(page, 'kientruc');
  if (engine === 'maplibre') {
    await page.evaluate(async () => {
      await window.__maplibreAxes?.syncAxisLayers?.('kientruc');
      const btn = document.querySelector('#axisKienTruc [data-arch-focus]');
      if (btn) {
        const { focusArch } = await import('/js/chuyenNganh.js');
        focusArch(btn.dataset.archFocus);
      }
    });
  } else {
    await page.locator('#axisKienTruc [data-arch-focus]').first().click({ force: true }).catch(() => {});
  }
  await page.waitForTimeout(1200);
  // Ép cùng khung sau fly (tránh lệch zoom)
  await setFrame(page, engine, FRAME.arch);
  await waitIdle(page, engine);
  await page.screenshot({ path: path.join(OUT, `${engine}-e-arch-focus.png`), fullPage: false });
  await page.screenshot({
    path: path.join(OUT, `${engine}-e-arch-crop.png`),
    clip: { x: 400, y: 180, width: 520, height: 420 }
  });

  await page.close();
}

await shotEngine('maplibre');
await shotEngine('leaflet');
await browser.close();
console.log(JSON.stringify({ out: OUT, files: fs.readdirSync(OUT) }, null, 2));
