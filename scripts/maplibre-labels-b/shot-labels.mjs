#!/usr/bin/env node
/**
 * Chụp cặp Leaflet ↔ MapLibre nhãn trục B.
 * ML zoom = Leaflet − 1; đóng Giới thiệu; crop phóng to.
 *   node scripts/maplibre-labels-b/shot-labels.mjs --base=http://127.0.0.1:8794
 */
import { createRequire } from 'node:module';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '../..');
const require = createRequire(import.meta.url);

function arg(name, fallback = '') {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : fallback;
}

const BASE = (arg('base') || process.env.PARITY_BASE_URL || 'http://127.0.0.1:8794').replace(/\/$/, '');
const OUT = arg('out') || path.join(root, 'docs/screenshots/maplibre-labels-b');
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const CENTER = { lat: 16.4637, lng: 107.5905 };
const LOT_CENTER = { lat: 16.468, lng: 107.585 };

async function loadPw() {
  try { return require(path.join(root, 'node_modules/playwright-core')); }
  catch { return require('playwright-core'); }
}

async function closeIntro(page) {
  await page.evaluate(() => {
    document.getElementById('overviewPanel')?.setAttribute('hidden', '');
    try { localStorage.setItem('qhhue_intro_off', '1'); } catch { /* */ }
    document.getElementById('introOverlay')?.remove();
    document.body.classList.remove('intro-open', 'overview-open');
  });
}

async function cropMap(page, outPath, size = 440) {
  const box = await page.locator('#map').boundingBox();
  if (!box) return false;
  const w = Math.min(size, box.width);
  const h = Math.min(size, box.height);
  await page.locator('#map').screenshot({
    path: outPath,
    clip: {
      x: (box.width - w) / 2,
      y: (box.height - h) / 2,
      width: w,
      height: h
    }
  });
  return true;
}

async function openQhpkMl(page) {
  await page.evaluate(() => {
    document.dispatchEvent(new CustomEvent('qh:axis-tab', {
      detail: { id: 'quyhoach', openPanel: true, keepCamera: true }
    }));
  });
  await page.waitForTimeout(800);
  await page.evaluate(() => {
    const sel = document.getElementById('qhLevelSelect');
    if (sel) {
      sel.value = 'qhpk';
      sel.dispatchEvent(new Event('change', { bubbles: true }));
    }
  });
  for (let i = 0; i < 20; i += 1) {
    const ok = await page.evaluate(() => {
      const paint = window.__maplibreProto?.paintInfo;
      return !!(paint?.isPlanVisible?.('ranh_do_an') && paint?.isPlanVisible?.('qhpk_2000'));
    });
    if (ok) break;
    await page.waitForTimeout(400);
  }
}

async function lockZoom(page, lng, lat, z) {
  for (let i = 0; i < 8; i += 1) {
    await page.evaluate(({ lng, lat, z }) => {
      const map = window.__maplibreProto?.map;
      map?.jumpTo?.({ center: [lng, lat], zoom: z, pitch: 0 });
      map?.stop?.();
    }, { lng, lat, z });
    await page.waitForTimeout(600);
    const got = await page.evaluate(() => window.__maplibreProto?.map?.getZoom?.());
    if (Math.abs((got || 0) - z) < 0.25) return got;
  }
  return null;
}

async function main() {
  await mkdir(OUT, { recursive: true });
  const pw = await loadPw();
  const browser = await pw.chromium.launch({
    headless: true,
    executablePath: process.env.CHROME_PATH || undefined,
    args: ['--use-gl=angle']
  });
  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    userAgent: UA,
    serviceWorkers: 'block'
  });
  const report = { base: BASE, shots: [] };

  // ——— MapLibre ———
  const ml = await context.newPage();
  await ml.addInitScript(() => {
    try { localStorage.setItem('qhhue_intro_off', '1'); } catch { /* */ }
  });
  await ml.goto(`${BASE}/?engine=maplibre`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await closeIntro(ml);
  await ml.waitForFunction(
    () => !!window.__maplibreProto?.map && !!window.__maplibreAxes && !!window.__maplibrePlanLabelsB,
    { timeout: 180000 }
  );
  await openQhpkMl(ml);
  await lockZoom(ml, CENTER.lng, CENTER.lat, 12);
  await ml.waitForTimeout(2500);
  let schemeN = 0;
  for (let i = 0; i < 6; i += 1) {
    schemeN = await ml.evaluate(() => {
      const paint = window.__maplibreProto.paintInfo;
      window.__maplibrePlanLabelsB.sync({ cap: 'qhpk', paintInfo: paint });
      return window.__maplibrePlanLabelsB.rebuild();
    });
    if (schemeN > 5) break;
    await ml.waitForTimeout(1200);
  }
  await ml.waitForTimeout(1500);
  const mlScheme = await ml.evaluate(() => {
    const map = window.__maplibreProto.map;
    const f = map.queryRenderedFeatures({
      layers: ['plan-b-scheme-label'].filter((id) => map.getLayer(id))
    });
    return {
      srcN: (() => { try { return map.querySourceFeatures('plan-b-scheme-src').length; } catch { return -1; } })(),
      rendered: f.length,
      sample: f[0]?.properties?.short || null,
      zoom: map.getZoom()
    };
  });
  await ml.screenshot({ path: path.join(OUT, 'b-scheme-qhpk-maplibre.png'), type: 'png' });
  await cropMap(ml, path.join(OUT, 'b-scheme-qhpk-maplibre-crop.png'));
  report.shots.push({ name: 'b-scheme-qhpk', engine: 'maplibre', rebuild: schemeN, ...mlScheme });

  await lockZoom(ml, LOT_CENTER.lng, LOT_CENTER.lat, 16);
  await ml.waitForTimeout(5000);
  await ml.evaluate(() => {
    window.__maplibrePlanLabelsB.sync({
      cap: 'qhpk',
      paintInfo: window.__maplibreProto.paintInfo
    });
  });
  const mlLot = await ml.evaluate(() => {
    const map = window.__maplibreProto.map;
    const f = map.queryRenderedFeatures({
      layers: ['plan-b-lot-label-qhpk'].filter((id) => map.getLayer(id))
    });
    return {
      rendered: f.length,
      sample: f.slice(0, 6).map((x) => x.properties?.ten_lo),
      zoom: map.getZoom()
    };
  });
  await ml.screenshot({ path: path.join(OUT, 'b-lot-close-maplibre.png'), type: 'png' });
  await cropMap(ml, path.join(OUT, 'b-lot-close-maplibre-crop.png'));
  report.shots.push({ name: 'b-lot-close', engine: 'maplibre', ...mlLot });
  await ml.close();

  // ——— Leaflet ———
  const leaf = await context.newPage();
  await leaf.addInitScript(() => {
    try { localStorage.setItem('qhhue_intro_off', '1'); } catch { /* */ }
  });
  await leaf.goto(`${BASE}/`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await closeIntro(leaf);
  await leaf.evaluate(async () => {
    const { map } = await import('./js/mapEngine.js');
    window.__qhParityMap = map;
  });
  await leaf.waitForTimeout(5000);
  await leaf.evaluate(() => {
    document.dispatchEvent(new CustomEvent('qh:axis-tab', {
      detail: { id: 'quyhoach', openPanel: true, keepCamera: true }
    }));
  });
  await leaf.waitForTimeout(800);
  await leaf.evaluate(() => {
    const sel = document.getElementById('qhLevelSelect');
    if (sel) {
      sel.value = 'qhpk';
      sel.dispatchEvent(new Event('change', { bubbles: true }));
    }
  });
  await leaf.waitForTimeout(2000);
  await leaf.evaluate(({ lat, lng }) => {
    window.__qhParityMap?.setView?.([lat, lng], 13, { animate: false });
  }, CENTER);
  await leaf.waitForTimeout(12000);
  const leafScheme = await leaf.evaluate(() => ({
    schemeDom: document.querySelectorAll('.leaflet-marker-icon.project-label').length,
    zoom: window.__qhParityMap?.getZoom?.()
  }));
  await leaf.screenshot({ path: path.join(OUT, 'b-scheme-qhpk-leaflet.png'), type: 'png' });
  await cropMap(leaf, path.join(OUT, 'b-scheme-qhpk-leaflet-crop.png'));
  report.shots.push({ name: 'b-scheme-qhpk', engine: 'leaflet', ...leafScheme });

  await leaf.evaluate(({ lat, lng }) => {
    window.__qhParityMap?.setView?.([lat, lng], 17, { animate: false });
  }, LOT_CENTER);
  await leaf.waitForTimeout(5000);
  await leaf.screenshot({ path: path.join(OUT, 'b-lot-close-leaflet.png'), type: 'png' });
  await cropMap(leaf, path.join(OUT, 'b-lot-close-leaflet-crop.png'));
  report.shots.push({ name: 'b-lot-close', engine: 'leaflet', zoom: 17 });
  await leaf.close();

  await writeFile(path.join(OUT, 'shot-report.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  await browser.close();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
