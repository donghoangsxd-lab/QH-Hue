#!/usr/bin/env node
/**
 * Chụp neo raster QHC — cùng fitBounds bbox + padding trên MapLibre và Leaflet.
 * At-rest + mid-drag; 2 mức zoom; crop phóng to.
 *
 *   node scripts/maplibre-qhc-raster/shot-qhc-raster-anchor.mjs --base=http://127.0.0.1:8790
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

const BASE = (arg('base') || process.env.SHOT_BASE || 'http://127.0.0.1:8790').replace(/\/$/, '');
const OUT = arg('out') || path.join(root, 'docs/screenshots/maplibre-qhc-raster-anchor');
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

/** Cùng bbox + padding — không dựa zoom số. */
const BBOX = {
  // Phường Thuận Hóa / trung tâm Huế — khung hẹp để so lệch ≤5%.
  west: 107.565,
  south: 16.450,
  east: 107.605,
  north: 16.480
};
const PAD = 48;

const LAYER = {
  id: 'bando_dh_ptkh_kvtdt_1_25n',
  level: 'qhc25'
};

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

async function enableRaster(page, layerId) {
  await page.evaluate(() => {
    document.querySelectorAll('[data-qhc25-fold], .cn-fold, [data-qhc10-fold]').forEach((btn) => {
      try {
        if (btn.getAttribute('aria-expanded') !== 'true') btn.click();
      } catch { /* */ }
    });
  });
  await page.waitForTimeout(400);
  const chkSel = `#chk_qhcRaster_${layerId}`;
  await page.waitForSelector(chkSel, { timeout: 25000 }).catch(() => {});
  return page.evaluate((sel) => {
    const el = document.querySelector(sel);
    if (!el) return { ok: false };
    if (!el.checked) {
      el.checked = true;
      el.dispatchEvent(new Event('change', { bubbles: true }));
    }
    try { window.__maplibreQhcRaster?.syncFromPanel?.(); } catch { /* */ }
    return {
      ok: !!el.checked,
      active: window.__maplibreQhcRaster?.isActive?.() ?? null,
      imgs: window.__maplibreQhcRaster?.imgCount?.() ?? null
    };
  }, chkSel);
}

async function fitSame(page, engine) {
  return page.evaluate(({ engine, bbox, pad }) => {
    const sw = [bbox.west, bbox.south];
    const ne = [bbox.east, bbox.north];
    if (engine === 'maplibre') {
      const map = window.__maplibreProto?.map;
      if (!map) return { ok: false, reason: 'no-ml' };
      map.fitBounds([sw, ne], { padding: pad, duration: 0, bearing: 0, pitch: 0 });
      map.resize();
      const b = map.getBounds();
      const c = map.getCenter();
      return {
        ok: true,
        zoom: map.getZoom(),
        center: { lat: c.lat, lng: c.lng },
        bounds: {
          west: b.getWest(), south: b.getSouth(),
          east: b.getEast(), north: b.getNorth()
        }
      };
    }
    const m = window.__qhParityMap || window.map;
    if (!m?.fitBounds) return { ok: false, reason: 'no-leaflet' };
    m.fitBounds([[bbox.south, bbox.west], [bbox.north, bbox.east]], {
      padding: [pad, pad],
      animate: false
    });
    m.invalidateSize(false);
    const b = m.getBounds();
    const c = m.getCenter();
    return {
      ok: true,
      zoom: m.getZoom(),
      center: { lat: c.lat, lng: c.lng },
      bounds: {
        west: b.getWest(), south: b.getSouth(),
        east: b.getEast(), north: b.getNorth()
      }
    };
  }, { engine, bbox: BBOX, pad: PAD });
}

/** Đo bề ngang pixel một đoạn lng cố định qua project — so lệch ML vs Leaflet. */
async function measureSpan(page, engine) {
  return page.evaluate((eng) => {
    const a = [107.575, 16.465];
    const b = [107.595, 16.465];
    if (eng === 'maplibre') {
      const map = window.__maplibreProto?.map;
      if (!map) return null;
      const p0 = map.project(a);
      const p1 = map.project(b);
      return { dx: Math.abs(p1.x - p0.x), dy: Math.abs(p1.y - p0.y) };
    }
    const m = window.__qhParityMap || window.map;
    if (!m?.latLngToContainerPoint) return null;
    const p0 = m.latLngToContainerPoint([a[1], a[0]]);
    const p1 = m.latLngToContainerPoint([b[1], b[0]]);
    return { dx: Math.abs(p1.x - p0.x), dy: Math.abs(p1.y - p0.y) };
  }, engine);
}

async function waitIdle(page, engine) {
  if (engine === 'maplibre') {
    await page.evaluate(async () => {
      const map = window.__maplibreProto?.map;
      if (!map) return;
      await new Promise((r) => {
        const t = setTimeout(r, 8000);
        map.once('idle', () => { clearTimeout(t); r(); });
      });
      try { await window.__maplibreQhcRaster?.waitTiles?.(12000); } catch { /* */ }
    }).catch(() => {});
  } else {
    await page.waitForTimeout(2500);
  }
}

async function openPage(browser, engine) {
  const url = `${BASE}/?engine=${engine}`;
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, userAgent: UA });
  const consoleErr = [];
  page.on('pageerror', (e) => consoleErr.push(String(e).slice(0, 200)));
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await closeIntro(page);
  if (engine === 'maplibre') {
    await page.waitForFunction(() => !!window.__maplibreProto?.map && !!window.__maplibreQhcRaster, null, {
      timeout: 45000
    }).catch(() => {});
  } else {
    await page.waitForTimeout(2000);
  }
  await openQuyHoach(page);
  await setLevel(page, LAYER.level);
  const en = await enableRaster(page, LAYER.id);
  await page.waitForTimeout(600);
  return { page, en, consoleErr };
}

async function shotRest(page, engine, tag) {
  const fit = await fitSame(page, engine);
  await page.waitForTimeout(200);
  await fitSame(page, engine);
  await waitIdle(page, engine);
  await fitSame(page, engine);
  await page.waitForTimeout(400);
  const file = `${engine}-${tag}-rest.png`;
  await page.locator('#map').screenshot({ path: path.join(OUT, file) });
  const span = await measureSpan(page, engine);
  // Crop giữa khung (phóng to chỗ neo).
  const crop = `${engine}-${tag}-rest-crop.png`;
  await page.locator('#map').screenshot({
    path: path.join(OUT, crop),
    clip: { x: 440, y: 220, width: 400, height: 320 }
  });
  return { file, crop, fit, span };
}

async function shotMidDrag(page, engine, tag) {
  // Chuẩn bị khung rồi kéo ngang giữa chừng — chụp khi đang animate/pan.
  await fitSame(page, engine);
  await waitIdle(page, engine);
  const box = await page.locator('#map').boundingBox();
  if (!box) return { ok: false };
  const x0 = box.x + box.width * 0.55;
  const y0 = box.y + box.height * 0.5;
  const frames = [];
  // Bắt đầu kéo; chụp 3 khung giữa drag.
  await page.mouse.move(x0, y0);
  await page.mouse.down();
  for (let i = 1; i <= 3; i += 1) {
    await page.mouse.move(x0 - i * 40, y0, { steps: 4 });
    await page.waitForTimeout(40);
    const file = `${engine}-${tag}-drag-${i}.png`;
    await page.locator('#map').screenshot({ path: path.join(OUT, file) });
    frames.push(file);
  }
  await page.mouse.up();
  await page.waitForTimeout(300);
  const after = `${engine}-${tag}-drag-end.png`;
  await page.locator('#map').screenshot({ path: path.join(OUT, after) });
  frames.push(after);
  // Crop khung giữa drag.
  const crop = `${engine}-${tag}-drag-2-crop.png`;
  // Re-drag ngắn để crop lúc đang lệch tiềm năng.
  await page.mouse.move(x0, y0);
  await page.mouse.down();
  await page.mouse.move(x0 - 80, y0, { steps: 6 });
  await page.locator('#map').screenshot({
    path: path.join(OUT, crop),
    clip: { x: 440, y: 220, width: 400, height: 320 }
  });
  await page.mouse.up();
  return { ok: true, frames, crop };
}

/** Zoom gần hơn — cùng bbox nhỏ hơn. */
async function shotClose(page, engine) {
  const tight = {
    west: 107.575,
    south: 16.458,
    east: 107.595,
    north: 16.472
  };
  const fit = await page.evaluate(({ engine, bbox, pad }) => {
    if (engine === 'maplibre') {
      const map = window.__maplibreProto?.map;
      if (!map?.fitBounds) return { ok: false, reason: 'no-ml-fit' };
      map.fitBounds([[bbox.west, bbox.south], [bbox.east, bbox.north]], {
        padding: pad, duration: 0, bearing: 0, pitch: 0
      });
      return { ok: true, zoom: map.getZoom?.() };
    }
    const m = window.__qhParityMap || window.map;
    if (typeof m?.fitBounds !== 'function') {
      // Fallback setView tâm khung nếu map chưa sẵn sàng.
      const lat = (bbox.south + bbox.north) / 2;
      const lng = (bbox.west + bbox.east) / 2;
      try { m?.setView?.([lat, lng], 15, { animate: false }); } catch { /* */ }
      return { ok: false, reason: 'no-leaflet-fit', zoom: m?.getZoom?.() };
    }
    m.fitBounds([[bbox.south, bbox.west], [bbox.north, bbox.east]], {
      padding: [pad, pad], animate: false
    });
    return { ok: true, zoom: m.getZoom?.() };
  }, { engine, bbox: tight, pad: PAD });
  await waitIdle(page, engine);
  await page.waitForTimeout(400);
  const file = `${engine}-close-rest.png`;
  await page.locator('#map').screenshot({ path: path.join(OUT, file) });
  const crop = `${engine}-close-rest-crop.png`;
  await page.locator('#map').screenshot({
    path: path.join(OUT, crop),
    clip: { x: 440, y: 220, width: 400, height: 320 }
  });
  return { file, crop, fit };
}

async function main() {
  await mkdir(OUT, { recursive: true });
  const pw = await loadPw();
  const browser = await pw.chromium.launch({
    headless: true,
    channel: process.env.PW_CHANNEL || undefined
  });
  const report = { base: BASE, at: new Date().toISOString(), shots: [] };

  for (const engine of ['maplibre', 'leaflet']) {
    const { page, en, consoleErr } = await openPage(browser, engine);
    const wide = await shotRest(page, engine, 'wide');
    const drag = await shotMidDrag(page, engine, 'wide');
    const close = await shotClose(page, engine);
    report.shots.push({
      engine,
      enable: en,
      wide,
      drag,
      close,
      consoleErr: consoleErr.slice(0, 5)
    });
    await page.close();
  }

  // So lệch span pixel MapLibre vs Leaflet (at-rest wide).
  const ml = report.shots.find((s) => s.engine === 'maplibre');
  const lf = report.shots.find((s) => s.engine === 'leaflet');
  if (ml?.wide?.span && lf?.wide?.span) {
    const dxMl = ml.wide.span.dx;
    const dxLf = lf.wide.span.dx;
    const pct = dxLf > 0 ? Math.abs(dxMl - dxLf) / dxLf * 100 : null;
    report.spanDeltaPct = pct;
    report.spanOk = pct != null && pct <= 5;
  }

  await writeFile(path.join(OUT, 'anchor-report.json'), JSON.stringify(report, null, 2), 'utf8');
  await browser.close();
  console.log(JSON.stringify({
    out: OUT,
    spanDeltaPct: report.spanDeltaPct,
    spanOk: report.spanOk,
    files: report.shots.map((s) => s.engine)
  }, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
