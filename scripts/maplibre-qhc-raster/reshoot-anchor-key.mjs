#!/usr/bin/env node
/** Chụp lại close-rest, wide-rest, wide-drag-2 (+crop) sau khi đợi phủ ô. */
import { createRequire } from 'node:module';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const require = createRequire(path.join(root, 'package.json'));
const BASE = (process.argv.find((a) => a.startsWith('--base=')) || '--base=http://127.0.0.1:8791').slice(7);
const OUT = path.join(root, 'docs/screenshots/maplibre-qhc-raster-anchor');
const LAYER = 'bando_dh_ptkh_kvtdt_1_25n';

async function prep(page, engine) {
  await page.goto(`${BASE}/?engine=${engine}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.evaluate(() => {
    document.getElementById('overviewPanel')?.setAttribute('hidden', '');
    document.getElementById('introOverlay')?.remove();
    document.body.classList.remove('intro-open', 'overview-open');
    try { localStorage.setItem('qhhue_intro_off', '1'); } catch { /* */ }
  });
  if (engine === 'maplibre') {
    await page.waitForFunction(() => !!window.__maplibreProto?.map && !!window.__maplibreQhcRaster, null, {
      timeout: 45000
    });
  } else {
    await page.waitForTimeout(3000);
  }
  await page.evaluate(() => {
    try { window.__maplibreShowAxis?.('quyhoach'); } catch { /* */ }
    try { window.showAxis?.('quyhoach'); } catch { /* */ }
  });
  await page.locator('#layerMagTrack [data-main-tab="quyhoach"]').click({ force: true }).catch(() => {});
  await page.waitForTimeout(700);
  await page.evaluate(() => {
    const sel = document.getElementById('qhLevelSelect');
    if (sel) {
      sel.value = 'qhc25';
      sel.dispatchEvent(new Event('change', { bubbles: true }));
    }
  });
  await page.waitForTimeout(900);
  await page.evaluate(() => {
    document.querySelectorAll('[data-qhc25-fold], .cn-fold').forEach((b) => {
      try {
        if (b.getAttribute('aria-expanded') !== 'true') b.click();
      } catch { /* */ }
    });
  });
  await page.waitForTimeout(500);
  await page.evaluate((id) => {
    const el = document.getElementById(`chk_qhcRaster_${id}`);
    if (el && !el.checked) {
      el.checked = true;
      el.dispatchEvent(new Event('change', { bubbles: true }));
    }
    try { window.__maplibreQhcRaster?.syncFromPanel?.(); } catch { /* */ }
  }, LAYER);
}

async function fit(page, engine, bbox) {
  await page.evaluate(({ engine, bbox }) => {
    if (engine === 'maplibre') {
      const map = window.__maplibreProto?.map;
      map?.fitBounds([[bbox.west, bbox.south], [bbox.east, bbox.north]], {
        padding: 48, duration: 0, bearing: 0, pitch: 0
      });
      return;
    }
    const m = window.__qhParityMap || window.map;
    if (typeof m?.fitBounds === 'function') {
      m.fitBounds([[bbox.south, bbox.west], [bbox.north, bbox.east]], {
        padding: [48, 48], animate: false
      });
    } else if (typeof m?.setView === 'function') {
      m.setView([(bbox.south + bbox.north) / 2, (bbox.west + bbox.east) / 2], 14, { animate: false });
    }
  }, { engine, bbox });
}

async function waitCover(page, engine) {
  if (engine === 'maplibre') {
    const r = await page.evaluate(async () => {
      const map = window.__maplibreProto?.map;
      await new Promise((res) => {
        const t = setTimeout(res, 8000);
        map?.once?.('idle', () => { clearTimeout(t); res(); });
      });
      return window.__maplibreQhcRaster?.waitTiles?.(22000);
    });
    // Thêm: mọi img ready phải complete
    await page.waitForFunction(() => {
      const imgs = [...document.querySelectorAll('#qhcDomRaster img[data-ready="1"]')];
      if (imgs.length < 8) return false;
      return imgs.every((i) => i.complete && i.naturalWidth >= 8);
    }, null, { timeout: 25000 }).catch(() => {});
    await page.waitForTimeout(500);
    return r;
  }
  await page.waitForTimeout(3500);
  return { engine: 'leaflet' };
}

async function shot(page, name) {
  await page.locator('#map').screenshot({ path: path.join(OUT, name) });
  const crop = name.replace('.png', '-crop.png');
  await page.locator('#map').screenshot({
    path: path.join(OUT, crop),
    clip: { x: 440, y: 220, width: 400, height: 320 }
  });
  return [name, crop];
}

async function main() {
  await mkdir(OUT, { recursive: true });
  const pw = require('playwright-core');
  const browser = await pw.chromium.launch({ headless: true, channel: 'chrome' });
  const report = { base: BASE, at: new Date().toISOString(), files: [] };
  const wide = { west: 107.565, south: 16.450, east: 107.605, north: 16.480 };
  const close = { west: 107.575, south: 16.458, east: 107.595, north: 16.472 };

  for (const engine of ['maplibre', 'leaflet']) {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    await prep(page, engine);
    await fit(page, engine, wide);
    const wWait = await waitCover(page, engine);
    report.files.push(...await shot(page, `${engine}-wide-rest.png`));
    if (engine === 'maplibre') {
      const box = await page.locator('#map').boundingBox();
      const x0 = box.x + box.width * 0.55;
      const y0 = box.y + box.height * 0.5;
      await page.mouse.move(x0, y0);
      await page.mouse.down();
      await page.mouse.move(x0 - 80, y0, { steps: 8 });
      report.files.push(...await shot(page, `${engine}-wide-drag-2.png`));
      await page.mouse.up();
    }
    await fit(page, engine, close);
    const cWait = await waitCover(page, engine);
    report.files.push(...await shot(page, `${engine}-close-rest.png`));
    report[`${engine}Wait`] = { wide: wWait, close: cWait };
    // Coverage meta
    if (engine === 'maplibre') {
      report.coverage = await page.evaluate(() => ({
        ready: window.__maplibreQhcRaster?.readyCount?.(),
        pending: window.__maplibreQhcRaster?.pendingCount?.(),
        live: document.querySelectorAll('#qhcDomRaster img').length
      }));
    }
    await page.close();
  }

  await writeFile(path.join(OUT, 'reshoot-report.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  await browser.close();
}

main().catch((e) => { console.error(e); process.exit(1); });
