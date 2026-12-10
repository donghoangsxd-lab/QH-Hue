#!/usr/bin/env node
/**
 * Chụp QH756 MapLibre: click+panel, nhãn, chú giải, opacity, viền mép tile trước/sau.
 *   node scripts/maplibre-qd756/shot-qd756.mjs --base=http://127.0.0.1:PORT
 */
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '../..');
const OUT = path.join(root, 'docs/screenshots/qd756-click');

function arg(name, fallback = '') {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : fallback;
}

const BASE = (arg('base') || process.env.SHOT_BASE || 'http://127.0.0.1:8787').replace(/\/$/, '');
// Khung trung tâm Huế — có nhiều lô ONT/DGT.
const VIEW = { center: [107.5845, 16.4682], zoom: 15.2 };
const CROP = { x: 480, y: 200, width: 440, height: 400 };

const { launchBrowser } = await import(
  pathToFileURL(path.join(root, 'tests/parity/lib/browser.mjs')).href
);

async function closeIntro(page) {
  await page.evaluate(() => {
    try { localStorage.setItem('qhhue_intro_off', '1'); } catch { /* */ }
    document.getElementById('overviewPanel')?.setAttribute('hidden', '');
    document.getElementById('introOverlay')?.remove();
    document.body.classList.remove('intro-open', 'overview-open');
    document.getElementById('maplibreProtoBar')?.remove();
    document.querySelectorAll('.maplibre-lots-toast, .toast, .data-load-notice').forEach((el) => {
      el.hidden = true;
      el.style.display = 'none';
    });
    document.getElementById('dataLoadNotice')?.setAttribute('hidden', '');
  });
}

async function waitIdle(page, ms = 12000) {
  await page.evaluate(async (timeout) => {
    const map = window.__maplibreProto?.map;
    if (!map) return;
    await new Promise((resolve) => {
      const t = setTimeout(resolve, timeout);
      try { map.once('idle', () => { clearTimeout(t); resolve(); }); }
      catch { clearTimeout(t); resolve(); }
    });
  }, ms);
}

async function openQh756(page) {
  await page.waitForFunction(
    () => !!window.__maplibreProto?.map && !!window.__maplibreAxes?.ensureQh756Sdd,
    null,
    { timeout: 90000 }
  ).catch(() => {});
  return page.evaluate(async () => {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    document.getElementById('layerPanel')?.removeAttribute('hidden');
    document.body.classList.remove('right-collapsed');
    document.querySelector('#layerMagTrack .is-current')?.click?.();
    await sleep(300);
    document.querySelector('#layerMagMenu [data-mag-go="quyhoach"]')?.click?.();
    await sleep(800);
    const sel = document.getElementById('qhLevelSelect');
    if (sel) {
      sel.hidden = false;
      sel.value = 'qh756';
      sel.dispatchEvent(new Event('change', { bubbles: true }));
    }
    let rep = null;
    let ensure = null;
    for (let i = 0; i < 16; i += 1) {
      ensure = await window.__maplibreAxes?.ensureQh756Sdd?.(true);
      rep = await window.__maplibreAxes?.syncAxisLayers?.('quyhoach', { level: 'qh756' });
      const map = window.__maplibreProto?.map;
      if (map?.getLayer?.('axis-qh756-sdd-fill')
        && map.getLayoutProperty('axis-qh756-sdd-fill', 'visibility') !== 'none') break;
      await sleep(600);
    }
    const chk = document.getElementById('chk_qh756');
    if (chk && !chk.checked) {
      chk.checked = true;
      chk.dispatchEvent(new Event('change', { bubbles: true }));
    }
    document.getElementById('btnDockLegend')?.click?.();
    await sleep(400);
    const map = window.__maplibreProto?.map;
    try { window.__maplibreAxes?.syncQh756Outlines?.(); } catch { /* */ }
    return {
      level: sel?.value,
      chk: !!chk?.checked,
      layers: rep?.layers || [],
      ensure,
      fillVis: map?.getLayoutProperty?.('axis-qh756-sdd-fill', 'visibility'),
      lineSrc: map?.getLayer?.('axis-qh756-sdd-line')?.source
    };
  });
}

async function setView(page, { center, zoom }) {
  await page.evaluate(({ center, zoom }) => {
    const map = window.__maplibreProto?.map;
    if (!map) return;
    map.jumpTo({ center, zoom, pitch: 0, bearing: 0 });
  }, { center, zoom });
  await waitIdle(page, 8000);
}

async function setOpacity(page, pct) {
  await page.evaluate((pct) => {
    const slider = document.getElementById('lotOpacity');
    const out = document.getElementById('lotOpacityValue');
    if (!slider) return;
    slider.value = String(pct);
    if (out) out.textContent = `${pct}%`;
    slider.dispatchEvent(new Event('input', { bubbles: true }));
  }, pct);
  await page.waitForTimeout(400);
  await waitIdle(page, 4000);
}

async function shot(page, name, crop = null) {
  const full = path.join(OUT, `${name}.png`);
  await page.screenshot({ path: full, fullPage: false });
  if (crop) {
    await page.screenshot({ path: path.join(OUT, `${name}-crop.png`), clip: crop });
  }
  return full;
}

async function clickLotCenter(page) {
  const hit = await page.evaluate(() => {
    const map = window.__maplibreProto?.map;
    if (!map) return null;
    const layers = ['axis-qh756-sdd-fill'].filter((id) => map.getLayer(id));
    if (!layers.length) return null;
    const c = map.project(map.getCenter());
    let feats = map.queryRenderedFeatures([c.x, c.y], { layers }) || [];
    let pt = { x: c.x, y: c.y };
    if (!feats.length) {
      const w = map.getCanvas().width;
      const h = map.getCanvas().height;
      for (let y = h * 0.3; y < h * 0.7; y += 36) {
        for (let x = w * 0.3; x < w * 0.7; x += 36) {
          const f = map.queryRenderedFeatures([x, y], { layers }) || [];
          if (f.length) {
            feats = f;
            pt = { x, y };
            break;
          }
        }
        if (feats.length) break;
      }
    }
    if (!feats.length) return null;
    const canvas = map.getCanvas();
    const rect = canvas.getBoundingClientRect();
    return {
      x: rect.left + pt.x,
      y: rect.top + pt.y,
      ma: feats[0]?.properties?.ma || null
    };
  });
  if (!hit) return { ok: false, reason: 'no-feat' };
  await page.mouse.click(hit.x, hit.y);
  await page.waitForTimeout(900);
  return page.evaluate((ma) => {
    const panel = document.getElementById('maplibreLotsPanel')
      || document.getElementById('maplibreLotPopup')
      || document.querySelector('.maplibre-lot-card, .land-popup-card, .land-popup');
    const text = panel?.innerText || '';
    const shown = !!(panel && text.trim() && panel.style.display !== 'none');
    return { ok: shown, text: text.slice(0, 280), ma };
  }, hit.ma);
}

async function legendPhaseVisible(page) {
  return page.evaluate(() => {
    const display = document.querySelector('#tabLegend .legend-display');
    const sub = display?.querySelector('.legend-sub')?.textContent || '';
    return {
      hidden: !!display?.hidden,
      sub: sub.trim(),
      hasPhase: /Viền lô theo giai đoạn/i.test(sub) && !display?.hidden
    };
  });
}

async function forceTileEdgeBefore(page, on) {
  // on=true: mô phỏng cũ — line từ polygon + fill-outline màu (khung mép tile).
  await page.evaluate((on) => {
    const map = window.__maplibreProto?.map;
    if (!map?.getLayer?.('axis-qh756-sdd-line')) return;
    if (on) {
      // Không đổi source runtime dễ — chỉ bật fill-outline để thấy khung.
      try {
        map.setPaintProperty('axis-qh756-sdd-fill', 'fill-outline-color', '#334155');
        map.setPaintProperty('axis-qh756-sdd-fill', 'fill-antialias', true);
      } catch { /* */ }
    } else {
      try {
        map.setPaintProperty('axis-qh756-sdd-fill', 'fill-outline-color', 'rgba(0,0,0,0)');
        map.setPaintProperty('axis-qh756-sdd-fill', 'fill-antialias', false);
        window.__maplibreAxes?.syncQh756Outlines?.()
          || (typeof window !== 'undefined' && window.dispatchEvent(new Event('resize')));
      } catch { /* */ }
    }
  }, on);
  await waitIdle(page, 5000);
}

async function main() {
  await mkdir(OUT, { recursive: true });
  const browser = await launchBrowser();
  const page = await browser.newPage();
  await page.setViewportSize({ width: 1440, height: 900 });
  const report = { base: BASE, shots: [] };

  try {
    await page.goto(`${BASE}/?engine=maplibre`, { waitUntil: 'domcontentloaded', timeout: 120000 });
    await page.waitForTimeout(2500);
    await closeIntro(page);
    const open = await openQh756(page);
    report.open = open;
    await setView(page, VIEW);
    await setOpacity(page, 100);

    // (b) nhãn mã loại đất — zoom đủ ≥15
    await setView(page, { center: VIEW.center, zoom: 15.5 });
    report.shots.push(await shot(page, 'b-labels-maplibre', CROP));

    // (a) click lô + panel
    const click = await clickLotCenter(page);
    report.click = click;
    report.shots.push(await shot(page, 'a-click-panel-maplibre', CROP));

    // (c) chú giải chỉ 756 — không viền giai đoạn
    await page.evaluate(() => {
      document.getElementById('btnDockLegend')?.click?.();
      document.getElementById('chk_projects') && (document.getElementById('chk_projects').checked = false);
      document.getElementById('chk_qhct') && (document.getElementById('chk_qhct').checked = false);
      document.getElementById('chk_qhc10') && (document.getElementById('chk_qhc10').checked = false);
      document.getElementById('chk_qhc25') && (document.getElementById('chk_qhc25').checked = false);
      document.dispatchEvent(new CustomEvent('qh:legend-sync'));
    });
    await page.waitForTimeout(300);
    report.legend756 = await legendPhaseVisible(page);
    // Crop góc chú giải
    const legendBox = await page.evaluate(() => {
      const el = document.getElementById('legendFold') || document.getElementById('tabLegend');
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { x: Math.max(0, r.x), y: Math.max(0, r.y), width: Math.min(420, r.width), height: Math.min(360, r.height) };
    });
    report.shots.push(await shot(page, 'c-legend-qh756-only', legendBox));

    // (d) bật QHPK → vẫn có mục viền giai đoạn
    await page.evaluate(async () => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      const sel = document.getElementById('qhLevelSelect');
      if (sel) {
        sel.value = 'qhpk';
        sel.dispatchEvent(new Event('change', { bubbles: true }));
      }
      await window.__maplibreAxes?.syncAxisLayers?.('quyhoach', { level: 'qhpk' });
      const chk = document.getElementById('chk_projects');
      if (chk) { chk.checked = true; chk.dispatchEvent(new Event('change', { bubbles: true })); }
      document.dispatchEvent(new CustomEvent('qh:legend-sync'));
      await sleep(400);
    });
    report.legendQhpk = await legendPhaseVisible(page);
    report.shots.push(await shot(page, 'd-legend-qhpk-phase', legendBox));

    // Trở lại QH756 cho opacity + tile edge
    await openQh756(page);
    await setView(page, { center: VIEW.center, zoom: 14 });
    await setOpacity(page, 100);
    report.shots.push(await shot(page, 'e-opacity-100', CROP));
    await setOpacity(page, 40);
    report.shots.push(await shot(page, 'f-opacity-40', CROP));

    // Tile edge trước/sau z14 / z16
    await setOpacity(page, 100);
    for (const z of [14, 16]) {
      await setView(page, { center: VIEW.center, zoom: z });
      await forceTileEdgeBefore(page, true);
      report.shots.push(await shot(page, `tile-edge-before-z${z}`, CROP));
      await forceTileEdgeBefore(page, false);
      // Ép sync outline nếu export có
      await page.evaluate(async () => {
        try {
          const mod = await import('/js/maplibre/axisLayers.js');
          mod.syncQh756Outlines?.();
        } catch { /* */ }
      });
      await waitIdle(page, 5000);
      report.shots.push(await shot(page, `tile-edge-after-z${z}`, CROP));
    }

    // Pair Leaflet click (cùng khung)
    const pageLl = await browser.newPage();
    await pageLl.setViewportSize({ width: 1440, height: 900 });
    await pageLl.goto(`${BASE}/?engine=leaflet`, { waitUntil: 'domcontentloaded', timeout: 120000 });
    await pageLl.waitForTimeout(3000);
    await closeIntro(pageLl);
    await pageLl.evaluate(async () => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      document.querySelector('#layerMagTrack .is-current')?.click?.();
      await sleep(200);
      document.querySelector('#layerMagMenu [data-mag-go="quyhoach"]')?.click?.();
      await sleep(500);
      const sel = document.getElementById('qhLevelSelect');
      if (sel) {
        sel.value = 'qh756';
        sel.dispatchEvent(new Event('change', { bubbles: true }));
      }
      await sleep(2500);
    });
    await pageLl.evaluate(({ center, zoom }) => {
      const Lmap = window.__qhMap || window.map;
      // window.map may be div — try leaflet map from module later
      if (Lmap?.setView) Lmap.setView([center[1], center[0]], zoom, { animate: false });
    }, VIEW);
    await pageLl.waitForTimeout(2000);
    report.shots.push(await shot(pageLl, 'a-click-panel-leaflet', CROP));
    await pageLl.close();

    await writeFile(path.join(OUT, 'shot-report.json'), JSON.stringify(report, null, 2));
    console.log(JSON.stringify(report, null, 2));
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
