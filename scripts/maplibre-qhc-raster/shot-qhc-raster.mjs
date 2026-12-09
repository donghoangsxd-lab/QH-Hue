#!/usr/bin/env node
/**
 * Chụp raster pháp lý QHC — Leaflet vs MapLibre (zoom ML = Leaflet − 1).
 * Bản 06 (qhc25) + bản 09 (qhc10); toàn vùng + zoom gần; + 1 ảnh stack.
 *
 *   node scripts/maplibre-qhc-raster/shot-qhc-raster.mjs --base=http://127.0.0.1:8787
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

const BASE = (arg('base') || process.env.SHOT_BASE || 'http://127.0.0.1:8787').replace(/\/$/, '');
const OUT = arg('out') || path.join(root, 'docs/screenshots/maplibre-qhc-raster');
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

/** Bản 06 ĐH không gian (qhc25) + bản 09 QH SDD (qhc10). */
const LAYERS = [
  {
    id: 'bando_dh_ptkh_kvtdt_1_25n',
    level: 'qhc25',
    tag: '06-qhc25',
    wide: { lat: 16.4637, lng: 107.5905, leafletZ: 12, maplibreZ: 11 },
    close: { lat: 16.4637, lng: 107.5905, leafletZ: 15, maplibreZ: 14 }
  },
  {
    id: 'bando_qhsdd_kvdttt_1_10n',
    level: 'qhc10',
    tag: '09-qhc10',
    // Khung TP Huế (Kinh thành / Sông Hương); ML = Leaflet − 1.
    wide: { lat: 16.4675, lng: 107.585, leafletZ: 15, maplibreZ: 14 },
    close: { lat: 16.4675, lng: 107.579, leafletZ: 16, maplibreZ: 15 }
  }
];

async function loadPw() {
  try { return require(path.join(root, 'node_modules/playwright-core')); }
  catch {
    try { return require('playwright-core'); }
    catch { return require('playwright'); }
  }
}

async function closeIntro(page) {
  await page.evaluate(() => {
    document.getElementById('overviewPanel')?.setAttribute('hidden', '');
    try { localStorage.setItem('qhhue_intro_off', '1'); } catch { /* */ }
    document.getElementById('introOverlay')?.remove();
    document.body.classList.remove('intro-open', 'overview-open');
    document.getElementById('btnOverview')?.setAttribute('aria-expanded', 'false');
  });
}

async function openQuyHoach(page) {
  await page.evaluate(() => {
    try { window.__maplibreShowAxis?.('quyhoach'); } catch { /* */ }
    try { window.showAxis?.('quyhoach'); } catch { /* */ }
    try { document.querySelector('#layerMagTrack [data-main-tab="quyhoach"]')?.click(); } catch { /* */ }
  }).catch(() => {});
  await page.locator('#layerMagTrack [data-main-tab="quyhoach"]').click({ force: true }).catch(() => {});
  await page.waitForTimeout(500);
}

async function setLevel(page, level) {
  await page.evaluate((lv) => {
    const sel = document.getElementById('qhLevelSelect');
    if (sel && sel.value !== lv) {
      sel.value = lv;
      sel.dispatchEvent(new Event('change', { bubbles: true }));
    }
    try { window.__maplibreAxes?.applyLevelToGl?.(lv); } catch { /* */ }
  }, level);
  await page.waitForTimeout(600);
}

async function enableRaster(page, layerId) {
  await page.evaluate(() => {
    document.querySelectorAll('[data-qhc25-fold], .cn-fold, [data-qhc10-fold], button.cn-fold').forEach((btn) => {
      try {
        if (btn.getAttribute('aria-expanded') !== 'true') btn.click();
      } catch { /* */ }
    });
  });
  await page.waitForTimeout(500);
  const chkSel = `#chk_qhcRaster_${layerId}`;
  await page.waitForSelector(chkSel, { timeout: 25000 }).catch(() => {});
  if ((await page.locator(chkSel).count()) === 0) {
    // Thử mở lại fold rồi đợi catalog.
    await page.evaluate(() => {
      document.querySelectorAll('[data-qhc25-fold], .cn-fold, [data-qhc10-fold]').forEach((btn) => {
        try { btn.click(); } catch { /* */ }
      });
    });
    await page.waitForSelector(chkSel, { timeout: 15000 }).catch(() => {});
  }
  if ((await page.locator(chkSel).count()) === 0) {
    return { ok: false, reason: 'checkbox-missing', overlay: !!await page.evaluate(() => !!window.__maplibreQhcRaster) };
  }
  // Mở fold / hàng QHC10 tĩnh nếu slot còn nằm ở planStaticRows.
  await page.evaluate(() => {
    document.querySelector('[data-qhc-expand="10"]')?.click();
    const layers = document.getElementById('qhc10Layers');
    if (layers) layers.hidden = false;
    document.querySelectorAll('[data-map-group-toggle]').forEach((btn) => {
      try {
        if (btn.getAttribute('aria-expanded') !== 'true') btn.click();
      } catch { /* */ }
    });
    ['qhcRasterSlot10Qh', 'qhcRasterSlot10Ht'].forEach((id) => {
      const slot = document.getElementById(id);
      if (slot && slot.innerHTML.trim()) slot.hidden = false;
    });
  }).catch(() => {});
  await page.waitForTimeout(400);
  await page.waitForSelector(chkSel, { state: 'attached', timeout: 10000 }).catch(() => {});
  await page.evaluate((sel) => {
    document.querySelector(sel)?.scrollIntoView?.({ block: 'center' });
  }, chkSel).catch(() => {});
  // Click thật qua DOM (bypass visibility panel/park); vẫn bắn change.
  const clicked = await page.evaluate((sel) => {
    const el = document.querySelector(sel);
    if (!el) return { ok: false, reason: 'missing' };
    el.scrollIntoView({ block: 'center' });
    if (!el.checked) el.click();
    if (!el.checked) {
      el.checked = true;
      el.dispatchEvent(new Event('change', { bubbles: true }));
    }
    return { ok: !!el.checked, checked: !!el.checked };
  }, chkSel);
  await page.waitForTimeout(400);
  try { await page.evaluate(() => window.__maplibreQhcRaster?.syncFromPanel?.()); } catch { /* */ }
  const ok = await page.evaluate((id) => {
    const el = document.getElementById(`chk_qhcRaster_${id}`);
    return {
      ok: !!(el && el.checked),
      checked: !!el?.checked,
      click: 'real',
      imgs: window.__maplibreQhcRaster?.imgCount?.() ?? null,
      active: window.__maplibreQhcRaster?.isActive?.() ?? null,
      overlay: !!window.__maplibreQhcRaster
    };
  }, layerId);
  if (!ok.ok && clicked) Object.assign(ok, clicked);
  await page.waitForTimeout(1500);
  return ok;
}

async function setView(page, engine, frame) {
  const z = engine === 'maplibre' ? frame.maplibreZ : frame.leafletZ;
  await page.evaluate(({ engine, lat, lng, z }) => {
    if (engine === 'maplibre') {
      const map = window.__maplibreProto?.map;
      try { map?.jumpTo?.({ center: [lng, lat], zoom: z, bearing: 0, pitch: 0 }); } catch { /* */ }
      if (!document.body.classList.contains('compare-on')) document.body.classList.remove('plan-on');
      return;
    }
    const m = window.__qhParityMap || window.map;
    try { m?.setView?.([lat, lng], z, { animate: false }); } catch { /* */ }
    try { m?.invalidateSize?.(false); } catch { /* */ }
  }, { engine, lat: frame.lat, lng: frame.lng, z });
}

async function waitTiles(page, engine, ms = 5000) {
  if (engine === 'maplibre') {
    await page.evaluate(async (timeout) => {
      const map = window.__maplibreProto?.map;
      if (!map) return;
      try { map.resize(); } catch { /* */ }
      await new Promise((r) => {
        const t = setTimeout(r, timeout);
        map.once('idle', () => { clearTimeout(t); r(); });
      });
    }, ms).catch(() => {});
    // Chờ ô raster DOM tải xong (pending=0) trước khi chụp.
    const settle = await page.evaluate(async () => {
      const api = window.__maplibreQhcRaster;
      if (!api?.waitTiles) return { skipped: true };
      return api.waitTiles(14000);
    }).catch(() => ({ error: true }));
    await page.waitForTimeout(800);
    return settle;
  }
  await page.waitForTimeout(2000);
  return { engine: 'leaflet' };
}

async function shotOne(browser, engine, layer, kind, frame) {
  const z = engine === 'maplibre' ? frame.maplibreZ : frame.leafletZ;
  const url = engine === 'maplibre'
    ? `${BASE}/?engine=maplibre&ll=${frame.lat},${frame.lng},${z}`
    : `${BASE}/?engine=leaflet&ll=${frame.lat},${frame.lng},${z}`;
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, userAgent: UA });
  const consoleErr = [];
  page.on('pageerror', (e) => consoleErr.push(String(e)));
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await closeIntro(page);
  if (engine === 'maplibre') await waitAxes(page);
  else await page.waitForTimeout(2000);
  await openQuyHoach(page);
  await setLevel(page, layer.level);
  const en = await enableRaster(page, layer.id);
  await setView(page, engine, frame);
  await page.waitForTimeout(400);
  // Ép lại khung sau khi panel/level có thể fitBounds lệch.
  await setView(page, engine, frame);
  const tileWait = await waitTiles(page, engine);
  if (engine === 'maplibre') {
    await page.waitForFunction(() => (window.__maplibreQhcRaster?.readyCount?.() || 0) > 0
      || (window.__maplibreQhcRaster?.imgCount?.() || 0) > 0, null, { timeout: 25000 }).catch(() => {});
    await setView(page, engine, frame);
    await page.waitForTimeout(1200);
  }
  const file = `${engine}-${layer.tag}-${kind}.png`;
  const mapEl = page.locator('#map');
  await mapEl.screenshot({ path: path.join(OUT, file) });
  const meta = await page.evaluate((eng) => {
    if (eng === 'maplibre') {
      const map = window.__maplibreProto?.map;
      const c = map?.getCenter?.();
      return {
        zoom: map?.getZoom?.(),
        center: c ? { lat: c.lat, lng: c.lng } : null,
        bearing: map?.getBearing?.(),
        pitch: map?.getPitch?.(),
        imgs: window.__maplibreQhcRaster?.imgCount?.() ?? null,
        ready: window.__maplibreQhcRaster?.readyCount?.() ?? null,
        pending: window.__maplibreQhcRaster?.pendingCount?.() ?? null,
        satHidden: map?.getLayoutProperty?.('basemap-sat-fill', 'visibility'),
        nyi25: document.getElementById('maplibreQhc25Nyi')?.hidden,
        nyi10: document.getElementById('maplibreQhc10Nyi')?.hidden
      };
    }
    const m = window.__qhParityMap || window.map;
    const c = m?.getCenter?.();
    return { zoom: m?.getZoom?.(), center: c ? { lat: c.lat, lng: c.lng } : null };
  }, engine);
  if (tileWait && typeof tileWait === 'object') meta.tileWait = tileWait;
  await page.close();
  return { file, engine, layer: layer.id, kind, enable: en, meta, consoleErr: consoleErr.slice(0, 5) };
}

async function waitAxes(page) {
  await page.waitForFunction(() => !!window.__maplibreAxes && !!window.__maplibreQhcRaster, null, {
    timeout: 45000
  }).catch(() => {});
  await page.waitForTimeout(800);
}

async function setRasterOpacity(page, layerId, pct) {
  return page.evaluate(({ id, pct }) => {
    const el = document.getElementById(`qhcRasterOp_${id}`);
    if (el) {
      el.value = String(pct);
      el.dispatchEvent(new Event('input', { bubbles: true }));
    }
    try { window.__maplibreQhcRaster?.applyOverlayOpacity?.(id); } catch { /* */ }
    const gImgs = [...document.querySelectorAll('#qhcDomRaster img')];
    const opacities = gImgs.slice(0, 3).map((img) => img.style.opacity);
    return {
      slider: el ? Number(el.value) : null,
      sampleOpacity: opacities,
      imgs: window.__maplibreQhcRaster?.imgCount?.() ?? null
    };
  }, { id: layerId, pct });
}

/** Bản 06 — cùng khung, opacity 100 / 50 / 20 (vệ tinh lộ dần). */
async function shotOpacity06(browser) {
  const layer = LAYERS[0];
  const frame = layer.close;
  const url = `${BASE}/?engine=maplibre&ll=${frame.lat},${frame.lng},${frame.maplibreZ}`;
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, userAgent: UA });
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await closeIntro(page);
  await waitAxes(page);
  await openQuyHoach(page);
  await setLevel(page, layer.level);
  await enableRaster(page, layer.id);
  await setView(page, 'maplibre', frame);
  await waitTiles(page, 'maplibre');
  await page.waitForFunction(() => (window.__maplibreQhcRaster?.imgCount?.() || 0) > 0, null, { timeout: 25000 }).catch(() => {});
  await page.waitForTimeout(1500);
  const out = [];
  for (const pct of [100, 50, 20]) {
    const op = await setRasterOpacity(page, layer.id, pct);
    await page.waitForTimeout(600);
    const file = `maplibre-06-qhc25-opacity-${pct}.png`;
    await page.locator('#map').screenshot({ path: path.join(OUT, file) });
    out.push({ file, pct, op });
  }
  await page.close();
  return out;
}

async function shotStack(browser) {
  const layer = LAYERS[1];
  const frame = layer.close;
  const url = `${BASE}/?engine=maplibre&ll=${frame.lat},${frame.lng},${frame.maplibreZ}`;
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, userAgent: UA });
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await closeIntro(page);
  await waitAxes(page);
  await openQuyHoach(page);
  await setLevel(page, 'qhc10');
  await setView(page, 'maplibre', frame);
  await waitTiles(page, 'maplibre');
  // Trước khi bật raster — nền Google WebGL.
  const beforeFile = 'maplibre-before-raster-same-frame.png';
  await page.locator('#map').screenshot({ path: path.join(OUT, beforeFile) });
  const beforeMeta = await page.evaluate(() => ({
    satVis: window.__maplibreProto?.map?.getLayoutProperty?.('basemap-sat-fill', 'visibility'),
    underlay: (typeof window.__maplibreQhcRaster?.satUnderlay === 'function'
      ? window.__maplibreQhcRaster.satUnderlay()
      : window.__maplibreQhcRaster?.satUnderlay)?.mode || null,
    active: window.__maplibreQhcRaster?.isActive?.() || false
  }));
  await enableRaster(page, layer.id);
  await waitTiles(page, 'maplibre');
  await page.waitForFunction(() => (window.__maplibreQhcRaster?.imgCount?.() || 0) > 0, null, { timeout: 20000 }).catch(() => {});
  await page.waitForTimeout(2000);
  const afterFile = 'maplibre-after-raster-same-frame.png';
  await page.locator('#map').screenshot({ path: path.join(OUT, afterFile) });
  const file = 'maplibre-stack-vector-over-raster-over-sat.png';
  await page.locator('#map').screenshot({ path: path.join(OUT, file) });
  const meta = await page.evaluate(() => {
    const map = window.__maplibreProto?.map;
    const sat = document.getElementById('qhcDomSat');
    const ras = document.getElementById('qhcDomRaster');
    const canvas = map?.getCanvas?.();
    return {
      satZ: sat ? getComputedStyle(sat).zIndex : null,
      rasZ: ras ? getComputedStyle(ras).zIndex : null,
      canvasZ: canvas?.parentElement ? getComputedStyle(canvas.parentElement).zIndex : null,
      satImgs: sat?.querySelectorAll('img').length ?? 0,
      rasImgs: ras?.querySelectorAll('img').length ?? 0,
      satVis: map?.getLayoutProperty?.('basemap-sat-fill', 'visibility'),
      imgs: window.__maplibreQhcRaster?.imgCount?.(),
      underlay: typeof window.__maplibreQhcRaster?.satUnderlay === 'function'
        ? window.__maplibreQhcRaster.satUnderlay()
        : window.__maplibreQhcRaster?.satUnderlay || null,
      attrib: document.getElementById('qhcDomSatAttrib')?.textContent || null
    };
  });
  await page.close();
  return {
    file,
    beforeFile,
    afterFile,
    beforeMeta,
    meta
  };
}

async function main() {
  await mkdir(OUT, { recursive: true });
  const pw = await loadPw();
  const browser = await pw.chromium.launch({
    headless: true,
    channel: process.env.CHROME_CHANNEL || 'chrome',
    executablePath: process.env.CHROME_PATH || undefined
  });
  const onlyTag = arg('tag'); // vd --tag=09-qhc10
  const onlyKind = arg('kind'); // vd --kind=wide
  const onlyEngine = arg('engine'); // leaflet|maplibre
  const skipExtra = arg('skip-extra') === '1' || onlyTag;
  const shots = [];
  for (const layer of LAYERS) {
    if (onlyTag && layer.tag !== onlyTag) continue;
    for (const kind of ['wide', 'close']) {
      if (onlyKind && kind !== onlyKind) continue;
      const frame = layer[kind];
      for (const engine of ['leaflet', 'maplibre']) {
        if (onlyEngine && engine !== onlyEngine) continue;
        console.log('shot', engine, layer.tag, kind);
        shots.push(await shotOne(browser, engine, layer, kind, frame));
      }
    }
  }
  if (!skipExtra) {
    console.log('shot stack');
    const stack = await shotStack(browser);
    shots.push(stack);
    console.log('shot opacity 06');
    const opacityShots = await shotOpacity06(browser);
    shots.push(...opacityShots);
  }
  await browser.close();
  const reportPath = onlyTag
    ? path.join(OUT, `shot-report-${onlyTag}${onlyKind ? `-${onlyKind}` : ''}.json`)
    : path.join(OUT, 'shot-report.json');
  const report = { base: BASE, at: new Date().toISOString(), onlyTag: onlyTag || null, shots };
  await writeFile(reportPath, JSON.stringify(report, null, 2));
  if (!onlyTag) await writeFile(path.join(OUT, 'shot-report.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
