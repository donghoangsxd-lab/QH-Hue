#!/usr/bin/env node
/**
 * Chụp cặp Leaflet ↔ MapLibre — đợt 2 (chú giải, viền chọn, lô GT, opacity 50%).
 * ML zoom = Leaflet − 1; đóng Giới thiệu; chờ idle.
 *
 *   node scripts/maplibre-display2/shot-display2.mjs --base=http://127.0.0.1:8792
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

const BASE = (arg('base') || process.env.PARITY_BASE_URL || 'http://127.0.0.1:8792').replace(/\/$/, '');
const OUT = arg('out') || path.join(root, 'docs/screenshots/maplibre-display2');
const CHROME = process.env.CHROME_PATH
  || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';

const FRAME_LEGEND = { lat: 16.4637, lng: 107.5905, leafletZ: 13, maplibreZ: 12 };
const FRAME_LOT = { lat: 16.4678, lng: 107.5792, leafletZ: 17, maplibreZ: 16 };

const AXES = [
  { axis: 'hanhchinh', file: 'legend-a' },
  { axis: 'quyhoach', file: 'legend-b' },
  { axis: 'hatang', file: 'legend-c' },
  { axis: 'xahoi', file: 'legend-d' },
  { axis: 'kientruc', file: 'legend-e' },
  { axis: 'dautu', file: 'legend-f' }
];

async function loadPw() {
  const candidates = [
    path.join(root, 'node_modules/playwright-core'),
    'D:\\QH-Hue-maplibre-step1\\node_modules\\playwright-core',
    'playwright-core'
  ];
  let last;
  for (const c of candidates) {
    try { return require(c); } catch (err) { last = err; }
  }
  throw last || new Error('playwright-core missing');
}

async function closeIntro(page) {
  await page.evaluate(() => {
    document.getElementById('overviewPanel')?.setAttribute('hidden', '');
    try { localStorage.setItem('qhhue_intro_off', '1'); } catch { /* */ }
    document.getElementById('introOverlay')?.remove();
    document.body.classList.remove('intro-open', 'overview-open');
  });
}

async function openPage(browser, engine) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const url = engine === 'maplibre'
    ? `${BASE}/?engine=maplibre&ll=16.4637,107.5905,12`
    : `${BASE}/?engine=leaflet&ll=16.4637,107.5905,13`;
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await closeIntro(page);
  if (engine === 'leaflet') {
    await page.evaluate(async () => {
      try {
        const { map } = await import('./js/mapEngine.js');
        window.__qhParityMap = map;
      } catch { /* */ }
    });
  } else {
    await page.waitForFunction(() => !!window.__maplibreProto?.map, { timeout: 90000 }).catch(() => {});
  }
  await page.waitForTimeout(1500);
  await closeIntro(page);
  return page;
}

async function setFrame(page, engine, frame) {
  const z = engine === 'maplibre' ? frame.maplibreZ : frame.leafletZ;
  return page.evaluate(({ lat, lng, z, engine }) => {
    if (engine === 'maplibre') {
      const map = window.__maplibreProto?.map;
      try { map?.jumpTo?.({ center: [lng, lat], zoom: z, pitch: 0 }); } catch { /* */ }
      document.body.classList.remove('plan-on');
      const c = map?.getCenter?.();
      return { zoom: map?.getZoom?.(), lat: c?.lat, lng: c?.lng };
    }
    const m = window.__qhParityMap;
    try { m?.setView?.([lat, lng], z, { animate: false }); } catch { /* */ }
    const c = m?.getCenter?.();
    return { zoom: m?.getZoom?.(), lat: c?.lat, lng: c?.lng };
  }, { ...frame, z, engine });
}

async function waitIdle(page, engine, ms = 12000) {
  if (engine !== 'maplibre') {
    await page.waitForTimeout(1600);
    return;
  }
  await page.evaluate(async (timeout) => {
    const map = window.__maplibreProto?.map;
    if (!map) return;
    try { map.resize(); } catch { /* */ }
    await new Promise((r) => {
      const t = setTimeout(r, timeout);
      map.once('idle', () => { clearTimeout(t); r(); });
    });
  }, ms).catch(() => {});
}

async function openAxis(page, axis) {
  await page.evaluate(() => {
    document.body.classList.remove('right-collapsed');
    const panel = document.getElementById('layerPanel') || document.getElementById('leftPanel');
    if (panel) {
      panel.hidden = false;
      panel.classList.remove('is-collapsed', 'collapsed');
    }
  });
  for (let i = 0; i < 5; i++) {
    const on = await page.evaluate(
      (want) => document.getElementById('layerMain')?.dataset?.active === want,
      axis
    );
    if (on) break;
    await page.locator('#layerMagTrack .is-current').click({ force: true }).catch(() => {});
    await page.waitForTimeout(180);
    await page.locator(`#layerMagMenu [data-mag-go="${axis}"]`).click({ force: true }).catch(() => {});
    await page.waitForTimeout(280);
    await page.evaluate((want) => {
      document.dispatchEvent(new CustomEvent('qh:axis-tab', {
        detail: { id: want, openPanel: true, keepCamera: true }
      }));
    }, axis);
    await page.waitForTimeout(350);
  }
  // Mở Chú giải
  await page.evaluate(() => {
    const dock = document.getElementById('rpDock');
    dock?.classList.remove('is-collapsed');
    document.getElementById('btnDockLegend')?.click();
    const legend = document.getElementById('legendFold');
    if (legend) legend.hidden = false;
  });
  await page.waitForTimeout(400);
}

async function setLotSlider(page, pct) {
  await page.evaluate((v) => {
    const slider = document.getElementById('lotOpacity');
    const out = document.getElementById('lotOpacityValue');
    if (!slider) return;
    slider.value = String(v);
    if (out) out.textContent = `${v}%`;
    slider.dispatchEvent(new Event('input', { bubbles: true }));
    slider.dispatchEvent(new Event('change', { bubbles: true }));
  }, pct);
  await page.waitForTimeout(500);
}

async function clickMapCenter(page) {
  const box = await page.locator('#map').boundingBox();
  if (!box) return;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await page.waitForTimeout(900);
}

async function cropMap(page, outPath, size = 420) {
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

async function cropPanelLegend(page, outPath) {
  const dock = page.locator('#rpDock, #legendFold, #tabLegend').first();
  const box = await dock.boundingBox().catch(() => null);
  if (!box || box.width < 40 || box.height < 40) {
    await page.screenshot({ path: outPath, fullPage: false });
    return false;
  }
  await page.screenshot({
    path: outPath,
    clip: {
      x: Math.max(0, box.x - 4),
      y: Math.max(0, box.y - 4),
      width: Math.min(box.width + 8, 520),
      height: Math.min(box.height + 8, 640)
    }
  });
  return true;
}

async function main() {
  await mkdir(OUT, { recursive: true });
  const pw = await loadPw();
  const browser = await pw.chromium.launch({
    headless: true,
    executablePath: CHROME,
    args: ['--use-gl=angle', '--ignore-gpu-blocklist']
  });
  const report = { base: BASE, at: new Date().toISOString(), shots: [] };

  for (const engine of ['leaflet', 'maplibre']) {
    const page = await openPage(browser, engine);

    // Chú giải từng trục
    for (const a of AXES) {
      await openAxis(page, a.axis);
      await setFrame(page, engine, FRAME_LEGEND);
      await waitIdle(page, engine, 8000);
      await page.waitForTimeout(500);
      const name = `${engine}-${a.file}.png`;
      await cropPanelLegend(page, path.join(OUT, name));
      report.shots.push({ file: name, axis: a.axis, kind: 'legend' });
      console.log('shot', name);
    }

    // Trục B — lô chọn + GT + slider 50%
    await openAxis(page, 'quyhoach');
    await page.evaluate(() => {
      const sel = document.getElementById('qhLevelSelect');
      if (sel) {
        sel.value = 'qhpk';
        sel.dispatchEvent(new Event('change', { bubbles: true }));
      }
      document.dispatchEvent(new CustomEvent('qh:axis-tab', {
        detail: { id: 'quyhoach', openPanel: true, keepCamera: true }
      }));
    });
    await setLotSlider(page, 50);
    await setFrame(page, engine, FRAME_LOT);
    await waitIdle(page, engine, 15000);
    await page.waitForTimeout(1200);

    const lotName = `${engine}-lot-select-z17.png`;
    await clickMapCenter(page);
    await waitIdle(page, engine, 6000);
    await page.locator('#map').screenshot({ path: path.join(OUT, lotName) });
    await cropMap(page, path.join(OUT, `${engine}-lot-select-z17-crop.png`), 440);
    report.shots.push({ file: lotName, kind: 'lot-select' });
    console.log('shot', lotName);

    const gtName = `${engine}-lot-gt-z17.png`;
    await page.locator('#map').screenshot({ path: path.join(OUT, gtName) });
    await cropMap(page, path.join(OUT, `${engine}-lot-gt-z17-crop.png`), 440);
    report.shots.push({ file: gtName, kind: 'lot-gt' });
    console.log('shot', gtName);

    const opName = `${engine}-slider-50.png`;
    await page.locator('#map').screenshot({ path: path.join(OUT, opName) });
    await cropMap(page, path.join(OUT, `${engine}-slider-50-crop.png`), 440);
    const opMeta = await page.evaluate((engine) => {
      const slider = document.getElementById('lotOpacity');
      const pct = slider ? Number(slider.value) : null;
      if (engine === 'maplibre') {
        const map = window.__maplibreProto?.map;
        const layers = (map?.getStyle?.()?.layers || [])
          .filter((l) => /-(solid|white)$/.test(l.id))
          .slice(0, 4)
          .map((l) => ({
            id: l.id,
            opacity: map.getPaintProperty(l.id, 'fill-opacity')
          }));
        return { pct, layers, formula: 'LOT_FILL_FULL×slider' };
      }
      return { pct };
    }, engine);
    report.shots.push({ file: opName, kind: 'slider-50', ...opMeta });
    console.log('shot', opName, opMeta);

    await page.close();
  }

  await writeFile(path.join(OUT, 'shot-report.json'), JSON.stringify(report, null, 2));
  await browser.close();
  console.log('done', OUT);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
