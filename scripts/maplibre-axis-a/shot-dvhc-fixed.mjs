#!/usr/bin/env node
/**
 * Chụp + probe tab-dvhc / tab-dothi trên cả hai engine sau khi sửa opacity DVHC.
 * Switch 3 lần để xác nhận chỉ một lớp tô hiển thị mỗi lúc.
 *   node scripts/maplibre-axis-a/shot-dvhc-fixed.mjs --base=http://127.0.0.1:8787
 */
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { mkdir, writeFile } from 'node:fs/promises';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '../..');
const require = createRequire(import.meta.url);
const BASE = (process.argv.find((a) => a.startsWith('--base='))?.slice(7)
  || 'http://127.0.0.1:8787').replace(/\/$/, '');
const OUT = path.join(root, 'docs/screenshots/axis-a-bugs');
const PAD = { top: 48, bottom: 48, left: 300, right: 56 };
const HUE_BOUNDS = [[16.35, 107.45], [16.55, 107.70]];
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

async function loadPw() {
  try { return require(path.join(root, 'node_modules/playwright-core')); }
  catch { return require('playwright-core'); }
}

async function openAxisA(page, engine, tab) {
  await page.evaluate(async ({ eng, tab }) => {
    document.dispatchEvent(new CustomEvent('qh:axis-tab', {
      detail: { id: 'hanhchinh', openPanel: true, keepCamera: true }
    }));
    await new Promise((r) => setTimeout(r, 800));
    const sel = document.getElementById('adminTabSelect');
    if (sel) {
      sel.value = tab;
      sel.dispatchEvent(new Event('change', { bubbles: true }));
    }
    document.querySelector(`[data-admin-tab="${tab}"]`)?.click();
    document.body.classList.toggle('dothi-browse', tab === 'dothi');
    document.body.classList.toggle('dvhc-browse', tab === 'dvhc');
    if (eng === 'maplibre' && window.__maplibreAxes?.paintUrbanOnMap) {
      const map = window.__maplibreProto?.map;
      const side = document.body.classList.contains('urban-plan-on-base') ? 'qh' : 'ht';
      await window.__maplibreAxes.paintUrbanOnMap(map, side);
      await window.__maplibreAxes.applyBaseBoundVisibility?.();
    }
    await new Promise((r) => setTimeout(r, 400));
  }, { eng: engine, tab });
  await page.waitForTimeout(600);
}

async function fitAndIdle(page, engine) {
  await page.evaluate(async ({ eng, bounds, PAD }) => {
    const sw = bounds[0];
    const ne = bounds[1];
    if (eng === 'maplibre') {
      window.__maplibreProto?.map?.fitBounds(
        [[sw[1], sw[0]], [ne[1], ne[0]]],
        { padding: PAD, duration: 0, essential: true }
      );
      return;
    }
    const { map } = await import('/js/mapEngine.js');
    if (map?.fitBounds && typeof L !== 'undefined') {
      map.fitBounds(L.latLngBounds(bounds), {
        animate: false,
        paddingTopLeft: [PAD.left, PAD.top],
        paddingBottomRight: [PAD.right, PAD.bottom]
      });
    }
  }, { eng: engine, bounds: HUE_BOUNDS, PAD });
  if (engine === 'maplibre') {
    await page.evaluate(async () => {
      const map = window.__maplibreProto?.map;
      if (!map) return;
      await new Promise((r) => {
        const t = setTimeout(r, 8000);
        map.once('idle', () => { clearTimeout(t); r(); });
      });
    });
  } else {
    await page.waitForTimeout(1500);
  }
}

async function probeMl(page, tab) {
  return page.evaluate((tab) => {
    const map = window.__maplibreProto?.map;
    if (!map) return { ok: false };
    const fillOp = map.getLayer('overlay-admin-fill')
      ? map.getPaintProperty('overlay-admin-fill', 'fill-opacity') : null;
    const fillVis = map.getLayer('overlay-admin-fill')
      ? map.getLayoutProperty('overlay-admin-fill', 'visibility') : null;
    const urbanFillVis = map.getLayer('axis-urban-areas-fill')
      ? map.getLayoutProperty('axis-urban-areas-fill', 'visibility') : 'missing';
    const rendered = map.queryRenderedFeatures(undefined, { layers: ['overlay-admin-fill'] }) || [];
    const colors = {};
    for (const f of rendered) {
      const c = f.properties?.fillColorHt || f.properties?.fillColor || '?';
      colors[c] = (colors[c] || 0) + 1;
    }
    return {
      tab,
      chk: {
        urban: !!document.getElementById('chk_urban')?.checked,
        dvhc: !!document.getElementById('chk_dvhc')?.checked
      },
      fillVis, fillOp, urbanFillVis,
      renderedN: rendered.length,
      colors,
      z: map.getZoom?.()
    };
  }, tab);
}

/** Probe switch mutual-exclusion: 3 lần dvhc→dothi→dvhc, kiểm tra chỉ một lớp visible mỗi lúc. */
async function probeSwitchMl(page) {
  return page.evaluate(async () => {
    const map = window.__maplibreProto?.map;
    if (!map) return { ok: false };
    const result = [];
    for (const tab of ['dvhc', 'dothi', 'dvhc', 'dothi', 'dvhc', 'dothi']) {
      const sel = document.getElementById('adminTabSelect');
      if (sel) {
        sel.value = tab;
        sel.dispatchEvent(new Event('change', { bubbles: true }));
      }
      document.querySelector(`[data-admin-tab="${tab}"]`)?.click();
      document.body.classList.toggle('dothi-browse', tab === 'dothi');
      document.body.classList.toggle('dvhc-browse', tab === 'dvhc');
      await window.__maplibreAxes.applyBaseBoundVisibility?.();
      await new Promise((r) => setTimeout(r, 300));
      const adminFillVis = map.getLayer('overlay-admin-fill')
        ? map.getLayoutProperty('overlay-admin-fill', 'visibility') : 'missing';
      const adminFillOp = map.getLayer('overlay-admin-fill')
        ? map.getPaintProperty('overlay-admin-fill', 'fill-opacity') : null;
      const urbanFillVis = map.getLayer('axis-urban-areas-fill')
        ? map.getLayoutProperty('axis-urban-areas-fill', 'visibility') : 'missing';
      const chk = {
        urban: !!document.getElementById('chk_urban')?.checked,
        dvhc: !!document.getElementById('chk_dvhc')?.checked
      };
      result.push({ tab, adminFillVis, urbanFillVis, chk, adminFillOp });
    }
    return { ok: true, switches: result };
  });
}

const pw = await loadPw();
const browser = await pw.chromium.launch({ headless: true, channel: 'chrome', userAgent: UA });
await mkdir(OUT, { recursive: true });

const report = { base: BASE, files: [], probes: {} };

// Shot + probe both engines
for (const engine of ['maplibre', 'leaflet']) {
  for (const tab of ['dvhc', 'dothi']) {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, userAgent: UA, deviceScaleFactor: 1 });
    const page = await ctx.newPage();
    await page.goto(`${BASE}/?engine=${engine}&intro=0`, { waitUntil: 'domcontentloaded', timeout: 180000 });
    await page.evaluate(() => {
      try { localStorage.setItem('qhhue_intro_off', '1'); } catch { /* */ }
      document.getElementById('introOverlay')?.remove();
      document.body.classList.remove('intro-open');
    });
    await page.waitForFunction((eng) => {
      if (eng === 'maplibre') return !!window.__maplibreProto?.map && !!window.__maplibreAxes?.paintUrbanOnMap;
      return window.__qhMapEngine === 'leaflet' && typeof window.L !== 'undefined';
    }, engine, { timeout: 180000 });
    await page.waitForTimeout(2000);
    await openAxisA(page, engine, tab);
    await fitAndIdle(page, engine);
    const file = path.join(OUT, `tab-${tab}-${engine}.png`);
    await page.screenshot({ path: file, fullPage: false });
    report.files.push(file);
    if (engine === 'maplibre') {
      const p = await probeMl(page, tab);
      report.probes[`${engine}-${tab}`] = p;
      console.log(`PROBE ${engine} ${tab}:`, JSON.stringify(p));
    }
    await ctx.close();
  }
}

// Switch probe (MapLibre): start on dothi, switch 3 round-trips
{
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, userAgent: UA, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  await page.goto(`${BASE}/?engine=maplibre&intro=0`, { waitUntil: 'domcontentloaded', timeout: 180000 });
  await page.evaluate(() => {
    try { localStorage.setItem('qhhue_intro_off', '1'); } catch { /* */ }
    document.getElementById('introOverlay')?.remove();
  });
  await page.waitForFunction(
    () => !!window.__maplibreProto?.map && !!window.__maplibreAxes?.paintUrbanOnMap,
    null,
    { timeout: 180000 }
  );
  await page.waitForTimeout(2000);
  // Open axis A dothi first to init sources
  await openAxisA(page, 'maplibre', 'dothi');
  await fitAndIdle(page, 'maplibre');
  const switchResult = await probeSwitchMl(page);
  report.probes.switchProbe = switchResult;
  console.log('SWITCH:', JSON.stringify(switchResult, null, 2));
  await ctx.close();
}

await writeFile(path.join(OUT, 'report.json'), JSON.stringify(report, null, 2));
console.log('Done. Files:', report.files.map((f) => path.basename(f)).join(', '));
await browser.close();
