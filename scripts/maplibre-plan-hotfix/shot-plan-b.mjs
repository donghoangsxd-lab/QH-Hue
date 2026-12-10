#!/usr/bin/env node
/**
 * Chụp cặp MapLibre / Leaflet cùng khung — hotfix trục B (QH756, QHC10, QHPK, QHCT).
 * Đóng Giới thiệu, ẩn toast/debug, chờ idle.
 *
 *   node scripts/maplibre-plan-hotfix/shot-plan-b.mjs --base=http://127.0.0.1:PORT
 */
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '../..');

function arg(name, fallback = '') {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : fallback;
}

const BASE = (arg('base') || process.env.SHOT_BASE || 'http://127.0.0.1:8787').replace(/\/$/, '');
const OUT = arg('out') || path.join(root, 'docs/screenshots/maplibre-plan-hotfix');

const { launchBrowser } = await import(
  pathToFileURL(path.join(root, 'tests/parity/lib/browser.mjs')).href
);

async function closeChrome(page) {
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

async function waitIdle(page, engine, ms = 10000) {
  if (engine !== 'maplibre') {
    await page.waitForTimeout(1200);
    return;
  }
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

async function openAxisB(page, engine, level) {
  const open = await page.evaluate(async ({ engine, level }) => {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    document.getElementById('layerPanel')?.removeAttribute('hidden');
    document.body.classList.remove('right-collapsed');
    // Mở trục B qua mag/dock nếu có.
    const mag = document.getElementById('layerMag');
    const btn = [...(mag?.querySelectorAll('[data-axis], button') || [])]
      .find((el) => el.dataset?.axis === 'quyhoach' || /quyhoach|quy\s*hoạch/i.test(el.textContent || ''));
    btn?.click?.();
    const sel = document.getElementById('qhLevelSelect');
    if (engine === 'maplibre') {
      // Chỉ syncAxisLayers (có setLevel) — tránh dispatch change → đua stale với LEVEL_EVENT.
      let rep = null;
      for (let i = 0; i < 10; i += 1) {
        rep = await window.__maplibreAxes?.syncAxisLayers?.('quyhoach', { level });
        if (rep && !rep.stale && rep.level === level) break;
        await sleep(500);
      }
      if (sel) sel.value = level;
      await sleep(1500);
      return { level: sel?.value, repLevel: rep?.level, stale: !!rep?.stale, layers: rep?.layers };
    }
    if (sel && sel.value !== level) {
      sel.value = level;
      sel.dispatchEvent(new Event('change', { bubbles: true }));
    }
    await sleep(1500);
    return { level: sel?.value };
  }, { engine, level });
  await page.waitForTimeout(600);
  return open;
}

async function shotPair(browser, name, prepare) {
  const report = { name, maplibre: null, leaflet: null };
  for (const engine of ['maplibre', 'leaflet']) {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await page.addInitScript(() => {
      try { localStorage.setItem('qhhue_intro_off', '1'); } catch { /* */ }
    });
    const q = engine === 'leaflet' ? '?engine=leaflet' : '?engine=maplibre';
    await page.goto(`${BASE}/${q}`, { waitUntil: 'domcontentloaded', timeout: 180000 });
    await page.waitForFunction(() => {
      if (window.__qhMapEngine === 'leaflet' || window.__qhMapEngine === 'maplibre') return true;
      return !!window.__maplibreProto?.map || !!document.querySelector('#map.leaflet-container');
    }, null, { timeout: 120000 }).catch(() => {});
    await closeChrome(page);
    await page.waitForTimeout(800);
    const meta = await prepare(page, engine);
    await waitIdle(page, engine, 12000);
    await closeChrome(page);
    const file = path.join(OUT, `${name}-${engine}.png`);
    await page.screenshot({ path: file, fullPage: false });
    report[engine] = { file, ...meta };
    if (meta?.crop) {
      const cropFile = path.join(OUT, `${name}-${engine}-crop.png`);
      const clip = meta.crop;
      await page.screenshot({ path: cropFile, clip });
      report[engine].cropFile = cropFile;
    }
    await page.close();
  }
  return report;
}

const browser = await launchBrowser({
  args: ['--use-gl=angle', '--enable-webgl', '--ignore-gpu-blocklist']
});
await mkdir(OUT, { recursive: true });
const reports = [];

try {
  // (a) QH756 toàn tỉnh
  reports.push(await shotPair(browser, 'a-qh756-tinh', async (page, engine) => {
    const open = await openAxisB(page, engine, 'qh756');
    if (engine === 'maplibre') {
      await page.evaluate(() => window.__maplibreAxes?.fitCityFrameGl?.({ animate: false }));
    } else {
      await page.evaluate(() => {
        const m = window.map || window.__qhParityMap;
        m?.setView?.([16.4, 107.6], 9, { animate: false });
      });
    }
    await waitIdle(page, engine);
    const diag = await page.evaluate((eng) => {
      const sel = document.getElementById('qhLevelSelect')?.value;
      if (eng !== 'maplibre') return { sel };
      const map = window.__maplibreProto?.map;
      const ids = (map?.getStyle?.()?.layers || []).map((l) => l.id).filter((id) => /qh756|qhc|qhpk|qhct/i.test(id));
      return { sel, layerIds: ids.slice(0, 20), z: map?.getZoom?.() };
    }, engine);
    return { level: 'qh756', open, diag };
  }));

  // (b) QHC 1/10.000 — khung Phú Lộc / Chân Mây / Khe Tre
  reports.push(await shotPair(browser, 'b-qhc10-all', async (page, engine) => {
    const open = await openAxisB(page, engine, 'qhc10');
    if (engine === 'maplibre') {
      await page.evaluate(() => {
        const map = window.__maplibreProto?.map;
        map?.jumpTo?.({ center: [107.85, 16.25], zoom: 10 });
        window.__maplibreSchemeBridge?.setSchemeLotsGl?.('qhc-chan-may-lang-co-a44cfad0', true, {
          exclusive: false, zoom: false, level: 'qhc10'
        });
      });
    } else {
      await page.evaluate(() => {
        const m = window.map || window.__qhParityMap;
        m?.setView?.([16.25, 107.85], 10, { animate: false });
      });
    }
    await waitIdle(page, engine);
    const diag = await page.evaluate((eng) => {
      const sel = document.getElementById('qhLevelSelect')?.value;
      if (eng !== 'maplibre') return { sel };
      const map = window.__maplibreProto?.map;
      const ids = (map?.getStyle?.()?.layers || []).map((l) => l.id).filter((id) => /qhc|qh756|qhpk/i.test(id));
      return { sel, layerIds: ids.slice(0, 24), z: map?.getZoom?.() };
    }, engine);
    return { level: 'qhc10', center: [16.25, 107.85], z: 10, open, diag };
  }));

  // (c) crop Khe Tre
  reports.push(await shotPair(browser, 'c-qhc10-khe-tre', async (page, engine) => {
    const open = await openAxisB(page, engine, 'qhc10');
    if (engine === 'maplibre') {
      await page.evaluate(() => {
        window.__maplibreProto?.map?.jumpTo?.({ center: [107.72, 16.18], zoom: 12 });
        window.__maplibreSchemeBridge?.setSchemeLotsGl?.('qhc-khe-tre-4a4803cd', true, {
          exclusive: true, zoom: true, level: 'qhc10'
        });
      });
    } else {
      await page.evaluate(() => {
        const m = window.map || window.__qhParityMap;
        m?.setView?.([16.18, 107.72], 13, { animate: false });
      });
    }
    await waitIdle(page, engine);
    return {
      level: 'qhc10',
      open,
      crop: { x: 520, y: 220, width: 420, height: 420 }
    };
  }));

  // (d) QHPK đã chọn — z15.5+ + crop
  reports.push(await shotPair(browser, 'd-qhpk-selected', async (page, engine) => {
    const open = await openAxisB(page, engine, 'qhpk');
    if (engine === 'maplibre') {
      await page.evaluate(() => {
        window.__maplibreSchemeBridge?.setSchemeLotsGl?.('qhpk-kim-long-b479902d', true, {
          exclusive: true, zoom: true, level: 'qhpk'
        });
      });
      await page.waitForTimeout(1000);
      await page.evaluate(() => {
        const map = window.__maplibreProto?.map;
        if (map && map.getZoom() < 15) map.jumpTo({ zoom: 15.5, center: map.getCenter() });
      });
    } else {
      await page.evaluate(() => {
        const m = window.map || window.__qhParityMap;
        m?.setView?.([16.47, 107.545], 16, { animate: false });
      });
    }
    await waitIdle(page, engine);
    return {
      level: 'qhpk',
      open,
      crop: { x: 520, y: 220, width: 420, height: 420 }
    };
  }));

  // (e) QHCT sau click ranh — zoom đủ để lô hiện
  reports.push(await shotPair(browser, 'e-qhct-click', async (page, engine) => {
    const open = await openAxisB(page, engine, 'qhct');
    let picked = null;
    if (engine === 'maplibre') {
      picked = await page.evaluate(async () => {
        const map = window.__maplibreProto?.map;
        await new Promise((r) => setTimeout(r, 1500));
        map?.jumpTo?.({ center: [107.59, 16.46], zoom: 12 });
        await new Promise((r) => setTimeout(r, 800));
        const fill = 'axis-qhct-catalog-ranh-fill';
        if (!map?.getLayer(fill)) return { err: 'no-fill-layer' };
        const canvas = map.getCanvas();
        const feats = map.queryRenderedFeatures(
          [[0, 0], [canvas.width, canvas.height]],
          { layers: [fill] }
        );
        const f = feats.find((x) => x?.properties?.slug || x?.properties?.ma_do_an);
        if (!f) return { err: 'no-feat', n: feats.length };
        const slug = f.properties.slug || f.properties.ma_do_an;
        window.__maplibreSchemeBridge?.setSchemeLotsGl?.(slug, true, {
          exclusive: true, zoom: true, level: 'qhct'
        });
        await new Promise((r) => setTimeout(r, 1200));
        if (map.getZoom() < 14.5) {
          map.jumpTo({ zoom: 14.8, center: map.getCenter() });
        }
        return { slug, z: map.getZoom() };
      });
    } else {
      await page.evaluate(() => {
        const m = window.map || window.__qhParityMap;
        m?.setView?.([16.46, 107.59], 14, { animate: false });
      });
    }
    await waitIdle(page, engine);
    return { level: 'qhct', open, picked };
  }));
} finally {
  await browser.close().catch(() => {});
}

await writeFile(path.join(OUT, 'shot-report.json'), JSON.stringify({ base: BASE, reports }, null, 2));
console.log('shot-plan-b ok', OUT);
for (const r of reports) {
  console.log('-', r.name, 'ml=', r.maplibre?.file, 'll=', r.leaflet?.file);
}
