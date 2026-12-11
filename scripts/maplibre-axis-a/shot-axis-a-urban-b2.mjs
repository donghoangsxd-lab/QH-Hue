#!/usr/bin/env node
/**
 * CB-137 đợt 2: chụp LF/ML cùng khung z9 / z11 / z13 / z15.
 * Mỗi khung = browser mới (tránh crash Chrome trên máy host).
 *   node scripts/maplibre-axis-a/shot-axis-a-urban-b2.mjs --base=http://127.0.0.1:8787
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

const BASE = (arg('base') || 'http://127.0.0.1:8787').replace(/\/$/, '');
const OUT = arg('out') || path.join(root, 'docs/screenshots/axisA-fix2');
const CENTER = [107.58, 16.47];
const ZOOMS = [9, 11, 13, 15];
const chromePath = process.env.CHROME
  || path.join(process.env.LOCALAPPDATA || '', 'ms-playwright/chromium-1255/chrome-win64/chrome.exe');

async function loadPw() {
  try { return require(path.join(root, 'node_modules/playwright-core')); }
  catch { return require('playwright-core'); }
}

async function waitLeaflet(page) {
  await page.waitForFunction(() => window.__qhMapEngine === 'leaflet', null, { timeout: 120000 });
  for (let i = 0; i < 400; i++) {
    const ok = await page.evaluate(async () => {
      try {
        const { map } = await import('/js/mapEngine.js');
        return !!(map && typeof map.setView === 'function');
      } catch { return false; }
    });
    if (ok) return;
    await page.waitForTimeout(500);
  }
  throw new Error('leaflet map timeout');
}

async function shot(pw, eng, zoom) {
  const browser = await pw.chromium.launch({
    headless: true,
    executablePath: chromePath,
    args: ['--disable-dev-shm-usage', '--disable-gpu']
  });
  try {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
    const page = await ctx.newPage();
    page.setDefaultTimeout(180000);
    await page.goto(`${BASE}/?engine=${eng}&intro=0`, { waitUntil: 'domcontentloaded', timeout: 180000 });
    await page.evaluate(() => {
      try { localStorage.setItem('qhhue_intro_off', '1'); } catch { /* */ }
      document.getElementById('introOverlay')?.remove();
      document.body.classList.remove('intro-open', 'overview-open', 'right-collapsed');
    });
    if (eng === 'maplibre') {
      await page.waitForFunction(() => !!window.__maplibreAxes?.paintUrbanOnMap, null, { timeout: 180000 });
      await page.waitForTimeout(1200);
    } else {
      await waitLeaflet(page);
      await page.waitForTimeout(2500);
    }
    await page.evaluate(async (eng) => {
      document.dispatchEvent(new CustomEvent('qh:axis-tab', {
        detail: { id: 'hanhchinh', openPanel: true, keepCamera: true }
      }));
      await new Promise((r) => setTimeout(r, 900));
      const sel = document.getElementById('adminTabSelect');
      if (sel) {
        sel.value = 'dothi';
        sel.dispatchEvent(new Event('change', { bubbles: true }));
      }
      document.body.classList.add('dothi-browse');
      const urban = document.getElementById('chk_urban');
      if (urban) {
        urban.checked = true;
        urban.dispatchEvent(new Event('change', { bubbles: true }));
      }
      const slider = document.getElementById('lotOpacity');
      if (slider) {
        slider.value = '100';
        slider.dispatchEvent(new Event('input', { bubbles: true }));
      }
      try { (await import('/js/generalPlanUi.js')).clearUrbanMapPick?.(); } catch { /* */ }
      if (eng === 'maplibre') {
        const map = window.__maplibreProto.map;
        await window.__maplibreAxes.paintUrbanOnMap(map, 'ht');
        window.__maplibreAxes.clearUrbanScope?.();
        window.__maplibreAxes.syncUrbanFillOpacity?.(map);
      }
    }, eng);
    await page.waitForTimeout(1000);
    await page.evaluate(async ({ eng, zoom, CENTER }) => {
      if (eng === 'maplibre') {
        const map = window.__maplibreProto.map;
        map.jumpTo({ center: CENTER, zoom });
        window.__maplibreAxes.syncUrbanFillOpacity?.(map);
      } else {
        const { map } = await import('/js/mapEngine.js');
        map.setView([CENTER[1], CENTER[0]], zoom + 1, { animate: false });
      }
    }, { eng, zoom, CENTER });
    if (eng === 'maplibre') {
      await page.evaluate(async () => {
        const m = window.__maplibreProto.map;
        await new Promise((r) => {
          const t = setTimeout(r, 10000);
          m.once('idle', () => { clearTimeout(t); r(); });
        });
      });
    } else {
      await page.waitForTimeout(1500);
    }
    const file = path.join(OUT, `urban-z${zoom}-${eng}.png`);
    await page.screenshot({ path: file, fullPage: false });
    const meta = await page.evaluate(async (eng) => {
      const btn = document.querySelector('#urbanLegend [data-layer-decision="do-thi-hien-trang"]');
      const xemFile = !!(btn && !btn.hidden && (btn.textContent || '').includes('Xem file'));
      if (eng === 'maplibre') {
        const s = window.__maplibreAxes.syncUrbanFillOpacity(window.__maplibreProto.map);
        return { z: window.__maplibreProto.map.getZoom(), ...s, xemFile };
      }
      const { map } = await import('/js/mapEngine.js');
      return { z: map.getZoom(), xemFile };
    }, eng);
    console.log('ok', eng, `z${zoom}`, JSON.stringify(meta));
    await ctx.close();
    return { file, meta };
  } finally {
    await browser.close();
  }
}

async function main() {
  await mkdir(OUT, { recursive: true });
  const pw = await loadPw();
  const report = { base: BASE, center: CENTER, files: [], notes: [] };
  for (const z of ZOOMS) {
    for (const eng of ['maplibre', 'leaflet']) {
      try {
        const r = await shot(pw, eng, z);
        report.files.push(r.file);
        report.notes.push({ zoom: z, engine: eng, ...r.meta });
      } catch (err) {
        console.error('FAIL', z, eng, err.message);
        report.notes.push({ zoom: z, engine: eng, err: String(err.message || err) });
      }
    }
  }
  await writeFile(path.join(OUT, 'report.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
