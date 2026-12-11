#!/usr/bin/env node
/**
 * CB-137 đợt 3: hover tip + badge nhỏ — LF/ML cùng khung.
 *   node scripts/maplibre-axis-a/shot-axis-a-urban-b3.mjs --base=http://127.0.0.1:8787
 *
 * Ảnh:
 *  - hover-hue-{eng}.png        tip Huế trên ranh
 *  - hover-III-{eng}.png        tip đô thị loại III (Sịa)
 *  - hover-ward-z12-{eng}.png   tip phường ở z12 LF / z11 ML
 *  - badge-z9-{eng}.png         badge nhỏ (ua-zoom-low)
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
const OUT = arg('out') || path.join(root, 'docs/screenshots/axisA-fix3');
const chromePath = process.env.CHROME
  || path.join(process.env.LOCALAPPDATA || '', 'ms-playwright/chromium-1255/chrome-win64/chrome.exe');

const SCENES = [
  {
    id: 'hover-hue',
    // Badge / neo Đô thị Huế (loại I); offsetY âm vì icon-anchor bottom
    center: [107.58, 16.469],
    mlZoom: 12,
    hover: [107.57999, 16.46883],
    hoverOffsetY: -22,
    expectTip: /Huế|loại I/i
  },
  {
    id: 'hover-III',
    // Đô thị Sịa (loại III, part) — neo + tô
    center: [107.514, 16.575],
    mlZoom: 12,
    hover: [107.51427, 16.57493],
    hoverOffsetY: -16,
    expectTip: /Sịa|loại III/i
  },
  {
    id: 'hover-ward-z12',
    // Nội đô, tránh badge/ranh (LF z12 = ML z11)
    center: [107.595, 16.455],
    mlZoom: 11,
    hover: [107.595, 16.455],
    expectTip: /Phường|Xã|Dân số|đô thị/i
  },
  {
    id: 'badge-z9',
    center: [107.58, 16.47],
    mlZoom: 9,
    hover: null,
    expectTip: null
  }
];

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

async function openUrban(page, eng) {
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
  await page.waitForTimeout(800);
}

async function shot(pw, eng, scene) {
  const browser = await pw.chromium.launch({
    headless: true,
    executablePath: chromePath,
    args: ['--disable-dev-shm-usage', '--disable-gpu']
  });
  const consoleMsgs = [];
  try {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
    const page = await ctx.newPage();
    page.setDefaultTimeout(180000);
    page.on('console', (msg) => {
      const t = msg.type();
      if (t !== 'error' && t !== 'warning') return;
      const text = msg.text();
      // Bỏ 404/API/GSI ồn — chỉ giữ lỗi liên quan tip/badge/urban.
      if (/404|403|GSI_LOGGER|Failed to load resource|FABDEM|manifest fallback|wardStats|quyết định/i.test(text)
        && !/urban|ua-tip|axis-urban|badge|icon-size|text-opacity/i.test(text)) {
        return;
      }
      consoleMsgs.push({ type: t, text: text.slice(0, 240) });
    });
    page.on('pageerror', (err) => {
      consoleMsgs.push({ type: 'pageerror', text: String(err?.message || err).slice(0, 240) });
    });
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
    await openUrban(page, eng);

    await page.evaluate(async ({ eng, scene }) => {
      const { center, mlZoom } = scene;
      if (eng === 'maplibre') {
        const map = window.__maplibreProto.map;
        map.jumpTo({ center, zoom: mlZoom });
        window.__maplibreAxes.syncUrbanFillOpacity?.(map);
      } else {
        const { map } = await import('/js/mapEngine.js');
        map.setView([center[1], center[0]], mlZoom + 1, { animate: false });
      }
    }, { eng, scene });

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

    let tipText = '';
    if (scene.hover) {
      const screen = await page.evaluate(({ eng, hover }) => {
        const [lng, lat] = hover;
        if (eng === 'maplibre') {
          const map = window.__maplibreProto.map;
          const pt = map.project([lng, lat]);
          const rect = map.getCanvas().getBoundingClientRect();
          return { x: rect.left + pt.x, y: rect.top + pt.y };
        }
        return null;
      }, { eng, hover: scene.hover });

      const offY = scene.hoverOffsetY || 0;
      if (eng === 'maplibre' && screen) {
        // Chuột thật — map.on('mousemove') không nhận dispatchEvent giả.
        const x = screen.x;
        const y = screen.y + offY;
        await page.mouse.move(x + 4, y + 4);
        await page.waitForTimeout(80);
        await page.mouse.move(x, y);
        await page.waitForTimeout(450);
      } else {
        await page.evaluate(async ({ hover }) => {
          const [lng, lat] = hover;
          const { map } = await import('/js/mapEngine.js');
          const pt = map.latLngToContainerPoint([lat, lng]);
          const rect = map.getContainer().getBoundingClientRect();
          const x = rect.left + pt.x;
          const y = rect.top + pt.y;
          const el = document.elementFromPoint(x, y) || map.getContainer();
          el.dispatchEvent(new MouseEvent('mousemove', {
            bubbles: true, clientX: x, clientY: y, view: window
          }));
          await new Promise((r) => setTimeout(r, 350));
        }, { hover: scene.hover });
        // LF cũng dùng chuột thật cho chắc.
        const lfScreen = await page.evaluate(async ({ hover }) => {
          const [lng, lat] = hover;
          const { map } = await import('/js/mapEngine.js');
          const pt = map.latLngToContainerPoint([lat, lng]);
          const rect = map.getContainer().getBoundingClientRect();
          return { x: rect.left + pt.x, y: rect.top + pt.y };
        }, { hover: scene.hover });
        if (lfScreen) {
          await page.mouse.move(lfScreen.x + 3, lfScreen.y + 3);
          await page.waitForTimeout(60);
          await page.mouse.move(lfScreen.x, lfScreen.y);
          await page.waitForTimeout(400);
        }
      }

      tipText = await page.evaluate((eng) => {
        if (eng === 'maplibre') {
          const pop = document.querySelector(
            '.maplibregl-popup.ua-tip-popup .ua-tip, .maplibregl-popup.ua-tip-popup .maplibregl-popup-content'
          );
          return (pop?.textContent || '').trim();
        }
        const tip = document.querySelector('.leaflet-tooltip.ua-tip');
        return (tip?.textContent || '').trim();
      }, eng);
    }

    const file = path.join(OUT, `${scene.id}-${eng}.png`);
    await page.screenshot({ path: file, fullPage: false });

    const meta = await page.evaluate(async (eng) => {
      if (eng === 'maplibre') {
        const map = window.__maplibreProto.map;
        const s = window.__maplibreAxes.syncUrbanFillOpacity(map);
        return {
          z: map.getZoom(),
          ...s,
          hasUaZoomLow: map.getContainer().classList.contains('ua-zoom-low'),
          tipOpen: !!document.querySelector('.maplibregl-popup.ua-tip-popup')
        };
      }
      const { map } = await import('/js/mapEngine.js');
      return {
        z: map.getZoom(),
        hasUaZoomLow: map.getContainer().classList.contains('ua-zoom-low'),
        tipOpen: !!document.querySelector('.leaflet-tooltip.ua-tip')
      };
    }, eng);

    console.log('ok', eng, scene.id, JSON.stringify({ ...meta, tipText: tipText.slice(0, 80) }));
    await ctx.close();
    return { file, meta, tipText, consoleMsgs };
  } finally {
    await browser.close();
  }
}

async function main() {
  await mkdir(OUT, { recursive: true });
  const pw = await loadPw();
  const report = { base: BASE, files: [], notes: [], console: [] };
  const only = (process.env.SHOT_ONLY || '')
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean);
  for (const scene of SCENES) {
    if (only.length && !only.includes(scene.id)) continue;
    for (const eng of ['maplibre', 'leaflet']) {
      try {
        const r = await shot(pw, eng, scene);
        report.files.push(r.file);
        const tipOk = !scene.expectTip || scene.expectTip.test(r.tipText || '');
        report.notes.push({
          id: scene.id, engine: eng, tipOk, tipText: (r.tipText || '').slice(0, 120), ...r.meta
        });
        report.console.push({ id: scene.id, engine: eng, msgs: r.consoleMsgs });
      } catch (err) {
        console.error('FAIL', scene.id, eng, err.message);
        report.notes.push({ id: scene.id, engine: eng, err: String(err.message || err) });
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
