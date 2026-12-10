#!/usr/bin/env node
/**
 * Chụp cặp MapLibre / Leaflet cùng bbox Hương Sơn (QHC xã) ~z16–17; crop phóng to.
 * MapLibre: setSchemeLotsGl exclusive → PMTiles qhc10-tiles/<slug>.
 *
 *   TAG=before|after node scripts/shot-ml-drop-slivers.mjs
 */
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pub = path.join(root, 'public');
const TAG = String(process.env.TAG || 'after').replace(/[^\w.-]+/g, '') || 'after';
const OUT = path.join(root, 'docs', 'screenshots', 'ml-drop-slivers');
const SLUG = 'qhc-xa-huong-son-442d7813';
const BOUNDS = [107.632, 16.178, 107.648, 16.192];
const BOUNDS_GL = [[BOUNDS[0], BOUNDS[1]], [BOUNDS[2], BOUNDS[3]]];
const BOUNDS_LL = [[BOUNDS[1], BOUNDS[0]], [BOUNDS[3], BOUNDS[2]]];
const PAD = { top: 48, bottom: 48, left: 48, right: 48 };
const PAD_LL = [48, 48];
const CROP = { x: 420, y: 160, width: 520, height: 480 };
const VIEW = { lng: (BOUNDS[0] + BOUNDS[2]) / 2, lat: (BOUNDS[1] + BOUNDS[3]) / 2, z: 16.5 };

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.geojson': 'application/geo+json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.webmanifest': 'application/manifest+json',
  '.woff2': 'font/woff2',
  '.pmtiles': 'application/octet-stream'
};

function stubApi(res, url) {
  const empty = JSON.stringify({});
  const list = JSON.stringify({ projects: [], wards: [], items: [], features: [] });
  const body = /getProjectIndex|getWardStats|getAdjustments|getNoxh|getLayerDecisions/.test(url.search)
    ? list
    : empty;
  res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(body);
}

function startServer() {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/gcs/')) {
      stubApi(res, url);
      return;
    }
    let rel = decodeURIComponent(url.pathname);
    if (rel.endsWith('/')) rel += 'index.html';
    const file = path.normalize(path.join(pub, rel));
    if (!file.startsWith(pub) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      res.writeHead(404);
      res.end('not found');
      return;
    }
    const range = req.headers.range;
    const stat = fs.statSync(file);
    const type = TYPES[path.extname(file)] || 'application/octet-stream';
    if (range && /\.pmtiles$/i.test(file)) {
      const m = /^bytes=(\d+)-(\d*)$/i.exec(range);
      if (m) {
        const start = Number(m[1]);
        const end = m[2] ? Number(m[2]) : Math.min(stat.size - 1, start + 16383);
        res.writeHead(206, {
          'content-type': type,
          'content-length': String(end - start + 1),
          'content-range': `bytes ${start}-${end}/${stat.size}`,
          'accept-ranges': 'bytes'
        });
        fs.createReadStream(file, { start, end }).pipe(res);
        return;
      }
    }
    res.writeHead(200, {
      'content-type': type,
      'content-length': String(stat.size),
      'accept-ranges': 'bytes'
    });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}

const { launchBrowser } = await import(
  pathToFileURL(path.join(root, 'tests/parity/lib/browser.mjs')).href
);

async function closeIntro(page) {
  await page.evaluate(() => {
    try { localStorage.setItem('qhhue_intro_off', '1'); } catch { /* */ }
    document.getElementById('overviewPanel')?.setAttribute('hidden', '');
    document.getElementById('introOverlay')?.remove();
    document.body.classList.remove('intro-open', 'overview-open');
    const btn = document.getElementById('btnIntro');
    if (btn && btn.getAttribute('aria-pressed') === 'true') btn.click();
  });
}

async function waitIdle(page, engine, ms = 14000) {
  if (engine !== 'maplibre') {
    await page.waitForTimeout(2000);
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

async function openQhc10(page, engine) {
  return page.evaluate(async (engine) => {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    document.getElementById('layerPanel')?.removeAttribute('hidden');
    document.body.classList.remove('right-collapsed');
    document.querySelector('#layerMagTrack .is-current')?.click?.();
    await sleep(250);
    document.querySelector('#layerMagMenu [data-mag-go="quyhoach"]')?.click?.();
    await sleep(700);
    const sel = document.getElementById('qhLevelSelect');
    if (sel) sel.hidden = false;
    if (engine === 'maplibre') {
      let rep = null;
      for (let i = 0; i < 14; i += 1) {
        rep = await window.__maplibreAxes?.syncAxisLayers?.('quyhoach', { level: 'qhc10' });
        if (rep && !rep.stale && rep.level === 'qhc10') break;
        await sleep(500);
      }
      if (sel) sel.value = 'qhc10';
      try { await window.__maplibreAxes?.ensureQhc10CatalogRanh?.(true); } catch { /* */ }
      try { window.__maplibreAxes?.ensureQhc10FillZoomGl?.(); } catch { /* */ }
      await sleep(1200);
      return { engine, level: sel?.value, repLevel: rep?.level, stale: !!rep?.stale };
    }
    if (sel) {
      sel.value = 'qhc10';
      sel.dispatchEvent(new Event('change', { bubbles: true }));
    }
    const box = document.getElementById('chk_qhc10');
    if (box && !box.checked) box.click();
    await sleep(2500);
    return { engine, level: sel?.value };
  }, engine);
}

async function selectHuongSon(page, engine) {
  return page.evaluate(async ({ engine, slug }) => {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    if (engine === 'maplibre') {
      const res = window.__maplibreSchemeBridge?.setSchemeLotsGl?.(slug, true, {
        exclusive: true,
        zoom: true,
        level: 'qhc10'
      });
      await sleep(1500);
      return { ok: !!res?.ok || res == null, res };
    }
    // Leaflet: tick đúng đồ án trong danh sách
    const inputs = [...document.querySelectorAll('#projectList input[type=checkbox]')];
    let hit = null;
    for (const el of inputs) {
      const row = el.closest('[data-slug], .project-row, li, label') || el.parentElement;
      const blob = `${el.id || ''} ${el.name || ''} ${el.value || ''} ${row?.dataset?.slug || ''} ${row?.textContent || ''}`;
      const on = blob.includes(slug) || /hương sơn|huong son/i.test(blob);
      if (on) {
        hit = el;
        if (!el.checked) el.click();
      } else if (el.checked) {
        el.click();
      }
    }
    await sleep(1200);
    return { ok: !!hit, checked: !!hit?.checked };
  }, { engine, slug: SLUG });
}

async function fitFrame(page, engine) {
  if (engine === 'maplibre') {
    for (let i = 0; i < 40; i += 1) {
      const ready = await page.evaluate(() => Boolean(window.__maplibreProto?.map?.fitBounds));
      if (ready) break;
      await page.waitForTimeout(250);
    }
    return page.evaluate(({ boundsGl, pad, view }) => {
      const map = window.__maplibreProto?.map;
      if (!map?.fitBounds) return { ok: false, why: 'no-maplibre' };
      map.fitBounds(boundsGl, {
        animate: false, padding: pad, duration: 0, essential: true, maxZoom: 17.2
      });
      if ((map.getZoom?.() || 0) < 15.5) {
        map.jumpTo({ center: [view.lng, view.lat], zoom: view.z });
      }
      const b = map.getBounds?.();
      return {
        ok: true,
        zoom: map.getZoom?.(),
        center: map.getCenter?.()?.toArray?.(),
        bounds: b ? [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()] : null
      };
    }, { boundsGl: BOUNDS_GL, pad: PAD, view: VIEW });
  }
  return page.evaluate(async ({ boundsLl, pad, view }) => {
    const { map } = await import('./js/mapEngine.js');
    const { planMap, getViewMode } = await import('./js/planMap.js');
    const m = getViewMode() === 'QH' && planMap ? planMap : map;
    window.__shotMap = m;
    if (!m?.fitBounds || typeof L === 'undefined') return { ok: false, why: 'no-map' };
    m.fitBounds(L.latLngBounds(boundsLl), { animate: false, padding: pad, maxZoom: 17.2 });
    if ((m.getZoom?.() || 0) < 15.5) {
      m.setView([view.lat, view.lng], Math.round(view.z), { animate: false });
    }
    m.fire('moveend');
    m.fire('zoomend');
    const b = m.getBounds?.();
    const c = m.getCenter?.();
    return {
      ok: true,
      zoom: m.getZoom?.(),
      center: c ? [c.lng, c.lat] : null,
      bounds: b ? [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()] : null
    };
  }, { boundsLl: BOUNDS_LL, pad: PAD_LL, view: VIEW });
}

async function countLots(page, engine) {
  return page.evaluate((engine) => {
    if (engine !== 'maplibre') return { n: -1 };
    const map = window.__maplibreProto?.map;
    if (!map) return { n: 0 };
    const layers = (map.getStyle()?.layers || [])
      .map((l) => l.id)
      .filter((id) => /plan-qhc|qhc_10000|qhc-xa-huong-son/i.test(id));
    try {
      const feats = map.queryRenderedFeatures({ layers: layers.filter((id) => map.getLayer(id)) });
      return { n: feats.length, layers: layers.slice(0, 12) };
    } catch (err) {
      return { n: 0, err: String(err.message || err), layers };
    }
  }, engine);
}

async function shotOne(browser, base, engine) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await page.addInitScript(() => {
    localStorage.setItem('qhhue_intro_off', '1');
    sessionStorage.setItem('qh_mobile_fs_dismiss', '1');
  });
  const q = engine === 'leaflet' ? 'engine=leaflet' : 'engine=maplibre';
  await page.goto(`${base}?${q}`, { waitUntil: 'domcontentloaded', timeout: 180000 });
  await closeIntro(page);
  await page.waitForTimeout(1000);
  const open = await openQhc10(page, engine);
  const sel = await selectHuongSon(page, engine);
  await page.waitForTimeout(800);
  let fit = await fitFrame(page, engine);
  await waitIdle(page, engine);
  fit = await fitFrame(page, engine);
  await waitIdle(page, engine, 8000);
  await page.waitForTimeout(engine === 'maplibre' ? 2500 : 1800);
  const lots = await countLots(page, engine);
  const full = path.join(OUT, `huong-son-${TAG}-${engine}.png`);
  const crop = path.join(OUT, `huong-son-${TAG}-${engine}-crop.png`);
  await page.screenshot({ path: full, fullPage: false });
  await page.screenshot({ path: crop, fullPage: false, clip: CROP });
  await page.close();
  return { engine, open, sel, fit, lots, full, crop };
}

fs.mkdirSync(OUT, { recursive: true });
const server = await startServer();
const port = server.address().port;
const base = `http://127.0.0.1:${port}/`;
const browser = await launchBrowser();
try {
  const ml = await shotOne(browser, base, 'maplibre');
  const ll = await shotOne(browser, base, 'leaflet');
  const meta = { tag: TAG, slug: SLUG, bounds: BOUNDS, pad: PAD, crop: CROP, maplibre: ml, leaflet: ll };
  fs.writeFileSync(path.join(OUT, `huong-son-${TAG}-meta.json`), `${JSON.stringify(meta, null, 2)}\n`);
  console.log(JSON.stringify({
    ok: true,
    tag: TAG,
    out: OUT,
    ml: { fit: ml.fit, lots: ml.lots, sel: ml.sel, open: ml.open },
    ll: { fit: ll.fit, lots: ll.lots, sel: ll.sel, open: ll.open }
  }, null, 2));
} finally {
  await browser.close();
  server.close();
}
