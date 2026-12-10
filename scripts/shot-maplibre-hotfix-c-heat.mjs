#!/usr/bin/env node
/**
 * Ảnh cặp MapLibre/Leaflet: trục C, heatmap D, đô thị A HT/QH, badge crop, arch E.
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
    await page.waitForTimeout(300);
  }
  if (await page.evaluate(() => window.__qhMapEngine === 'maplibre')) {
    await page.evaluate(async (a) => { await window.__maplibreAxes?.syncAxisLayers?.(a); }, axis);
  }
  await page.waitForTimeout(900);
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
    await page.waitForTimeout(1200);
  }
}

async function shotEngine(engine) {
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  const q = engine === 'leaflet' ? 'engine=leaflet' : 'engine=maplibre';
  await page.goto(`${BASE}/?${q}&intro=0`, { waitUntil: 'domcontentloaded', timeout: 180000 });
  if (engine === 'maplibre') {
    await page.waitForFunction(() => !!window.__maplibreAxes, null, { timeout: 120000 });
  } else {
    await page.waitForFunction(() => !!window.L && document.querySelector('.leaflet-container'), null, { timeout: 120000 });
  }
  await prep(page);
  await page.waitForTimeout(1200);

  // C open (no layers)
  await openAxis(page, 'hatang');
  await waitIdle(page, engine);
  await page.screenshot({ path: path.join(OUT, `${engine}-c-open.png`), fullPage: false });

  // C tick giao thông / cấp nước
  if (engine === 'maplibre') {
    await page.evaluate(() => {
      const pick = document.querySelector('#layerMain input[data-cn-layer]:not(:checked)')
        || document.querySelector('#layerMain input[data-cn-scheme]:not(:checked)');
      if (pick) {
        pick.checked = true;
        pick.dispatchEvent(new Event('change', { bubbles: true }));
      }
      window.__maplibreAxes?.syncCnFromCheckboxes?.();
    });
  } else {
    await page.evaluate(() => {
      const pick = document.querySelector('#layerMain input[data-cn-layer]:not(:checked)');
      if (pick) {
        pick.checked = true;
        pick.dispatchEvent(new Event('change', { bubbles: true }));
      }
    });
  }
  await page.waitForTimeout(1200);
  await waitIdle(page, engine);
  await page.screenshot({ path: path.join(OUT, `${engine}-c-tick1.png`), fullPage: false });

  // D heatmap
  await openAxis(page, 'xahoi');
  await page.evaluate(() => {
    const chk = document.getElementById('chk_heat');
    if (chk && !chk.checked) {
      chk.checked = true;
      chk.dispatchEvent(new Event('change', { bubbles: true }));
    }
    window.__maplibreAxes?.setHeatVisible?.(true);
  });
  await page.waitForTimeout(engine === 'leaflet' ? 2500 : 800);
  await waitIdle(page, engine);
  await page.screenshot({ path: path.join(OUT, `${engine}-d-heatmap.png`), fullPage: false });

  // A đô thị HT / QH
  await openAxis(page, 'hanhchinh');
  await page.evaluate(() => {
    document.querySelector('[data-admin-tab="dothi"]')?.click();
    const sel = document.getElementById('adminTabSelect');
    if (sel) {
      sel.value = 'dothi';
      sel.dispatchEvent(new Event('change', { bubbles: true }));
    }
  });
  await page.waitForTimeout(500);
  await page.evaluate(async (eng) => {
    if (eng === 'maplibre') {
      await window.__maplibreAxes?.syncAxisLayers?.('hanhchinh');
    }
    document.querySelector('#layerTools [data-view-mode="HT"]')?.click();
    if (eng === 'maplibre') {
      await window.__maplibreAxes?.setAdminUrbanSide?.('HT');
    }
  }, engine);
  await page.waitForTimeout(800);
  await waitIdle(page, engine);
  await page.screenshot({ path: path.join(OUT, `${engine}-a-urban-ht.png`), fullPage: false });

  await page.evaluate(async (eng) => {
    document.querySelector('#layerTools [data-view-mode="QH"]')?.click();
    if (eng === 'maplibre') {
      await window.__maplibreAxes?.setAdminUrbanSide?.('QH');
    }
  }, engine);
  await page.waitForTimeout(1000);
  await waitIdle(page, engine);
  await page.screenshot({ path: path.join(OUT, `${engine}-a-urban-qh.png`), fullPage: false });

  // Crop badge vùng trung tâm Huế
  await page.evaluate(() => {
    if (window.__qhMapEngine === 'maplibre') {
      window.__maplibreProto?.map?.jumpTo?.({ center: [107.595, 16.47], zoom: 11 });
    } else if (window.L) {
      // best-effort
      const m = document.querySelector('#map')?._leaflet_id;
    }
  });
  await page.waitForTimeout(600);
  await page.screenshot({
    path: path.join(OUT, `${engine}-a-badge-crop.png`),
    clip: { x: 420, y: 220, width: 420, height: 320 }
  });

  // Legend crop
  const legend = page.locator('#legendPane, #layerPaneLegend, .ua-legend-pane').first();
  if (await legend.count()) {
    await legend.screenshot({ path: path.join(OUT, `${engine}-a-legend-crop.png`) }).catch(() => {});
  }

  // E arch focus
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
  await page.waitForTimeout(1000);
  await waitIdle(page, engine);
  await page.screenshot({ path: path.join(OUT, `${engine}-e-arch-focus.png`), fullPage: false });

  await page.close();
}

await shotEngine('maplibre');
await shotEngine('leaflet');
await browser.close();
console.log(JSON.stringify({ out: OUT, files: fs.readdirSync(OUT) }, null, 2));
