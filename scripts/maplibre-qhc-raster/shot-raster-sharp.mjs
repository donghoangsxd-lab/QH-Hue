#!/usr/bin/env node
/**
 * Bằng chứng sắc nét raster gisHue — MapLibre vs Leaflet cùng khung.
 * ML zoom Z ↔ Leaflet Z+1; Bản đồ 06 tại z13/15/16/17 + một lớp khác tại z15.
 *
 *   node scripts/maplibre-qhc-raster/shot-raster-sharp.mjs --phase=before --base=http://127.0.0.1:8793
 *   node scripts/maplibre-qhc-raster/shot-raster-sharp.mjs --phase=after  --base=http://127.0.0.1:8793
 */
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { mkdir, writeFile, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '../..');
const require = createRequire(import.meta.url);

function arg(name, fallback = '') {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : fallback;
}

const BASE = (arg('base') || process.env.SHOT_BASE || 'http://127.0.0.1:8793').replace(/\/$/, '');
const PHASE = arg('phase') || 'after';
const OUT = arg('out') || path.join(root, 'docs/screenshots/raster-sharp');
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const CENTER = { lat: 16.4675, lng: 107.585 };

const LAYER_06 = {
  id: 'bando_dh_ptkh_kvtdt_1_25n',
  level: 'qhc25',
  tag: '06'
};

const LAYER_OTHER = {
  id: 'bando_qhsdd_kvdttt_1_10n',
  level: 'qhc10',
  tag: '09'
};

const ZOOMS_06 = [13, 15, 16, 17];
const ZOOM_OTHER = 15;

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

async function openRasterFolds(page) {
  await page.evaluate(() => {
    document.querySelector('[data-qhc-expand="10"]')?.click();
    const layers = document.getElementById('qhc10Layers');
    if (layers) layers.hidden = false;
    ['qhcRasterSlot10Qh', 'qhcRasterSlot10Ht', 'qhcRasterSlot25Qh', 'qhcRasterSlot25Ht'].forEach((id) => {
      const slot = document.getElementById(id);
      if (slot && slot.innerHTML.trim()) slot.hidden = false;
    });
    // Chỉ mở (không toggle đóng): aria-expanded !== true thì click một lần.
    document.querySelectorAll('[data-qhc25-fold], [data-qhc10-fold], .cn-fold, [data-map-group-toggle]').forEach((btn) => {
      try {
        if (btn.getAttribute('aria-expanded') !== 'true') btn.click();
      } catch { /* */ }
    });
  });
}

async function enableRaster(page, layerId) {
  const chkSel = `#chk_qhcRaster_${layerId}`;
  await page.waitForFunction(() => document.querySelectorAll('[id^="chk_qhcRaster_"]').length > 0
    || document.querySelectorAll('[data-qhc25-fold]').length > 0, null, { timeout: 20000 }).catch(() => {});
  for (let i = 0; i < 8; i += 1) {
    await openRasterFolds(page);
    if (await page.locator(chkSel).count()) break;
    await page.waitForTimeout(500);
  }
  await page.waitForSelector(chkSel, { timeout: 20000 }).catch(() => {});
  return page.evaluate((sel) => {
    const el = document.querySelector(sel);
    if (!el) {
      return {
        ok: false,
        reason: 'missing',
        present: [...document.querySelectorAll('[id^="chk_qhcRaster_"]')].map((e) => e.id).slice(0, 12)
      };
    }
    el.scrollIntoView({ block: 'center' });
    if (!el.checked) el.click();
    if (!el.checked) {
      el.checked = true;
      el.dispatchEvent(new Event('change', { bubbles: true }));
    }
    try { window.__maplibreQhcRaster?.syncFromPanel?.(); } catch { /* */ }
    return { ok: !!el.checked, checked: !!el.checked };
  }, chkSel);
}

async function setView(page, engine, lat, lng, z) {
  await page.evaluate(({ engine, lat, lng, z }) => {
    if (engine === 'maplibre') {
      const map = window.__maplibreProto?.map;
      try { map?.jumpTo?.({ center: [lng, lat], zoom: z, bearing: 0, pitch: 0 }); } catch { /* */ }
      return;
    }
    const m = window.__qhParityMap || window.map;
    try { m?.setView?.([lat, lng], z, { animate: false }); } catch { /* */ }
    try { m?.invalidateSize?.(false); } catch { /* */ }
  }, { engine, lat, lng, z });
}

async function waitTiles(page, engine) {
  if (engine === 'maplibre') {
    await page.evaluate(async () => {
      const map = window.__maplibreProto?.map;
      if (!map) return;
      try { map.resize(); } catch { /* */ }
      await new Promise((r) => {
        const t = setTimeout(r, 4000);
        map.once('idle', () => { clearTimeout(t); r(); });
      });
    }).catch(() => {});
    const settle = await page.evaluate(async () => {
      const api = window.__maplibreQhcRaster;
      if (!api?.waitTiles) return { skipped: true };
      return api.waitTiles(16000);
    }).catch(() => ({ error: true }));
    await page.waitForTimeout(600);
    return settle;
  }
  await page.waitForTimeout(2500);
  return { engine: 'leaflet' };
}

async function cropCenter(page, mapSel, outPath, size = 320) {
  const box = await page.locator(mapSel).boundingBox();
  if (!box) {
    await page.locator(mapSel).screenshot({ path: outPath });
    return { w: null, h: null };
  }
  const side = Math.min(size, Math.floor(box.width), Math.floor(box.height));
  const x = Math.floor(box.x + (box.width - side) / 2);
  const y = Math.floor(box.y + (box.height - side) / 2);
  await page.screenshot({ path: outPath, clip: { x, y, width: side, height: side } });
  return { w: side, h: side, x, y };
}

function md5(buf) {
  return createHash('md5').update(buf).digest('hex');
}

async function probeMeta(page, engine) {
  return page.evaluate((eng) => {
    if (eng === 'maplibre') {
      const map = window.__maplibreProto?.map;
      const c = map?.getCenter?.();
      const keys = [...document.querySelectorAll('#qhcDomRaster img')]
        .map((img) => img.dataset.key || '')
        .filter(Boolean);
      const tileZs = [...new Set(keys.map((k) => Number(String(k).split('/')[0])).filter(Number.isFinite))];
      return {
        zoom: map?.getZoom?.(),
        center: c ? { lat: c.lat, lng: c.lng } : null,
        tileZs,
        sampleKeys: keys.slice(0, 4),
        imgs: window.__maplibreQhcRaster?.imgCount?.() ?? null,
        ready: window.__maplibreQhcRaster?.readyCount?.() ?? null,
        pending: window.__maplibreQhcRaster?.pendingCount?.() ?? null,
        dpr: window.devicePixelRatio
      };
    }
    const m = window.__qhParityMap || window.map;
    const c = m?.getCenter?.();
    const tiles = [...document.querySelectorAll('.leaflet-tile-pane img, .leaflet-layer img')]
      .map((img) => img.src || '')
      .filter((s) => /\/tile\/\d+\//.test(s) || /\/\d+\/\d+\/\d+/.test(s));
    const tileZs = [...new Set(tiles.map((s) => {
      const m1 = s.match(/\/tile\/(\d+)\//);
      if (m1) return Number(m1[1]);
      const m2 = s.match(/\/(\d+)\/\d+\/\d+(?:\.png)?(?:\?|$)/);
      return m2 ? Number(m2[1]) : NaN;
    }).filter(Number.isFinite))];
    return {
      zoom: m?.getZoom?.(),
      center: c ? { lat: c.lat, lng: c.lng } : null,
      tileZs,
      sampleTiles: tiles.slice(0, 3),
      dpr: window.devicePixelRatio
    };
  }, engine);
}

async function shotFrame(browser, engine, layer, mlZ) {
  const lfZ = mlZ + 1;
  const z = engine === 'maplibre' ? mlZ : lfZ;
  const url = `${BASE}/?engine=${engine}&ll=${CENTER.lat},${CENTER.lng},${z}`;
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, userAgent: UA });
  try {
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 120000 });
    await closeIntro(page);
    if (engine === 'maplibre') {
      await page.waitForFunction(() => !!window.__maplibreAxes && !!window.__maplibreQhcRaster, null, {
        timeout: 45000
      }).catch(() => {});
    } else {
      await page.waitForTimeout(2000);
    }
    await openQuyHoach(page);
    await setLevel(page, layer.level);
    const en = await enableRaster(page, layer.id);
    await setView(page, engine, CENTER.lat, CENTER.lng, z);
    await page.waitForTimeout(400);
    await setView(page, engine, CENTER.lat, CENTER.lng, z);
    const tileWait = await waitTiles(page, engine);
    if (engine === 'maplibre') {
      await page.waitForFunction(() => (window.__maplibreQhcRaster?.readyCount?.() || 0) > 0
        || (window.__maplibreQhcRaster?.imgCount?.() || 0) > 0, null, { timeout: 25000 }).catch(() => {});
      await setView(page, engine, CENTER.lat, CENTER.lng, z);
      await page.waitForTimeout(800);
    }
    const stem = `${PHASE}-${engine}-${layer.tag}-z${mlZ}`;
    const fullPath = path.join(OUT, `${stem}.png`);
    const cropPath = path.join(OUT, `${stem}-crop.png`);
    await page.locator('#map').screenshot({ path: fullPath });
    const crop = await cropCenter(page, '#map', cropPath, 320);
    const meta = await probeMeta(page, engine);
    meta.tileWait = tileWait;
    meta.enable = en;
    meta.requestedZoom = z;
    meta.maplibreZoomLabel = mlZ;
    meta.leafletZoomEquivalent = lfZ;
    const fullBuf = await readFile(fullPath);
    const cropBuf = await readFile(cropPath);
    return {
      stem,
      full: path.basename(fullPath),
      crop: path.basename(cropPath),
      engine,
      layer: layer.id,
      mlZ,
      meta,
      md5Full: md5(fullBuf),
      md5Crop: md5(cropBuf),
      crop
    };
  } finally {
    await page.close().catch(() => {});
  }
}

async function launchBrowser(pw) {
  return pw.chromium.launch({
    headless: true,
    args: ['--disable-dev-shm-usage', '--disable-gpu']
  });
}

async function shotWithRetry(pw, getBrowser, setBrowser, engine, layer, mlZ, tries = 3) {
  let lastErr;
  for (let i = 1; i <= tries; i += 1) {
    try {
      let browser = getBrowser();
      if (!browser || !browser.isConnected()) {
        browser = await launchBrowser(pw);
        setBrowser(browser);
      }
      return await shotFrame(browser, engine, layer, mlZ);
    } catch (err) {
      lastErr = err;
      console.warn('retry', i, engine, layer.tag, 'z' + mlZ, String(err?.message || err).slice(0, 120));
      try { await getBrowser()?.close(); } catch { /* */ }
      setBrowser(null);
      await new Promise((r) => setTimeout(r, 800));
    }
  }
  throw lastErr;
}

async function main() {
  await mkdir(OUT, { recursive: true });
  const pw = await loadPw();
  let browser = await launchBrowser(pw);
  const shots = [];
  try {
    for (const mlZ of ZOOMS_06) {
      for (const engine of ['maplibre', 'leaflet']) {
        console.log('shot', PHASE, engine, '06', 'z' + mlZ);
        shots.push(await shotWithRetry(
          pw,
          () => browser,
          (b) => { browser = b; },
          engine,
          LAYER_06,
          mlZ
        ));
      }
    }
    for (const engine of ['maplibre', 'leaflet']) {
      console.log('shot', PHASE, engine, '09', 'z' + ZOOM_OTHER);
      shots.push(await shotWithRetry(
        pw,
        () => browser,
        (b) => { browser = b; },
        engine,
        LAYER_OTHER,
        ZOOM_OTHER
      ));
    }
  } finally {
    await browser?.close?.().catch(() => {});
  }

  const hashes = shots.flatMap((s) => [
    { file: s.full, md5: s.md5Full },
    { file: s.crop, md5: s.md5Crop }
  ]);
  const byHash = new Map();
  for (const h of hashes) {
    if (!byHash.has(h.md5)) byHash.set(h.md5, []);
    byHash.get(h.md5).push(h.file);
  }
  const dupes = [...byHash.entries()].filter(([, files]) => files.length > 1);

  const report = {
    phase: PHASE,
    base: BASE,
    at: new Date().toISOString(),
    center: CENTER,
    shots,
    md5: hashes,
    duplicates: dupes.map(([md5v, files]) => ({ md5: md5v, files }))
  };
  await writeFile(path.join(OUT, `shot-${PHASE}.json`), JSON.stringify(report, null, 2));
  if (dupes.length) {
    console.error('DUPLICATE md5:', JSON.stringify(dupes, null, 2));
    process.exitCode = 2;
  }
  console.log(JSON.stringify({
    phase: PHASE,
    n: shots.length,
    duplicates: dupes.length,
    tileZs: shots.map((s) => ({
      stem: s.stem,
      zoom: s.meta.zoom,
      tileZs: s.meta.tileZs
    }))
  }, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
