#!/usr/bin/env node
/**
 * Chụp trước/sau MapLibre + Leaflet cùng bbox hotspot, zoom 17–18, đóng Giới thiệu.
 * MapLibre: /gcs/maplibre/qhc_10000.* → MERGED_OVERRIDE; các /gcs khác proxy GCS thật.
 *
 * Env: TAG, MERGED_OVERRIDE, HOTSPOT, SLUG, ZOOM, BOUNDS
 */
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pub = path.join(root, 'public');
const TAG = String(process.env.TAG || 'after').replace(/[^\w.-]+/g, '') || 'after';
const OUT = path.join(root, 'docs', 'screenshots', 'ml-drop-slivers');
const HOTSPOT_PATH = path.resolve(root, process.env.HOTSPOT || 'artifacts/drop-hotspot.json');
const GCS_HOST = 'storage.googleapis.com';
const GCS_BUCKET = 'hue-infra-data-us';

function loadHotspot() {
  if (!fs.existsSync(HOTSPOT_PATH)) return null;
  try { return JSON.parse(fs.readFileSync(HOTSPOT_PATH, 'utf8')); } catch { return null; }
}

const hotspot = loadHotspot();
// Ưu tiên ô z17 densest (Hương Sơn 59) nếu HOTSPOT_CELL=top17
const prefer = process.env.HOTSPOT_CELL === 'top17' ? hotspot?.top17?.[0] : null;
const shotInfo = prefer
  ? {
      zoom: 17.6,
      bounds: (() => {
        const [w, s, e, n] = prefer.bounds;
        const dx = (e - w) * 0.75;
        const dy = (n - s) * 0.75;
        return [w - dx, s - dy, e + dx, n + dy];
      })(),
      center: prefer.center,
      schemes: prefer.schemes,
      cell: prefer.key,
      n: prefer.n
    }
  : (hotspot?.shot || null);

const SLUG = process.env.SLUG || shotInfo?.schemes?.[0] || 'qhc-xa-quang-an-70f4db91';
const BOUNDS = (process.env.BOUNDS
  ? process.env.BOUNDS.split(',').map(Number)
  : (shotInfo?.bounds || [107.5386, 16.5470, 107.5421, 16.5503]));
const ZOOM = Number(process.env.ZOOM || shotInfo?.zoom || 17.6);
const BOUNDS_GL = [[BOUNDS[0], BOUNDS[1]], [BOUNDS[2], BOUNDS[3]]];
const BOUNDS_LL = [[BOUNDS[1], BOUNDS[0]], [BOUNDS[3], BOUNDS[2]]];
const PAD = { top: 36, bottom: 36, left: 36, right: 36 };
const PAD_LL = [36, 36];
const CROP = { x: 380, y: 120, width: 600, height: 560 };
const VIEW = { lng: (BOUNDS[0] + BOUNDS[2]) / 2, lat: (BOUNDS[1] + BOUNDS[3]) / 2, z: ZOOM };

const MERGED_OVERRIDE = process.env.MERGED_OVERRIDE
  ? path.resolve(process.env.MERGED_OVERRIDE)
  : null;
const MERGED_KEY = process.env.MERGED_KEY || 'qhc_10000';
const gcsLog = [];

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
  '.pmtiles': 'application/octet-stream',
  '.pbf': 'application/x-protobuf'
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

function sendLocalFile(req, res, file, type) {
  const stat = fs.statSync(file);
  const range = req.headers.range;
  if (range && /\.pmtiles$/i.test(file)) {
    const m = /^bytes=(\d+)-(\d*)$/i.exec(range);
    if (m) {
      const start = Number(m[1]);
      const end = m[2] ? Number(m[2]) : Math.min(stat.size - 1, start + 16383);
      res.writeHead(206, {
        'content-type': type,
        'content-length': String(end - start + 1),
        'content-range': `bytes ${start}-${end}/${stat.size}`,
        'accept-ranges': 'bytes',
        'cache-control': 'no-store'
      });
      fs.createReadStream(file, { start, end }).pipe(res);
      return;
    }
  }
  res.writeHead(200, {
    'content-type': type,
    'content-length': String(stat.size),
    'accept-ranges': 'bytes',
    'cache-control': 'no-store'
  });
  fs.createReadStream(file).pipe(res);
}

function proxyGcs(req, res, objectPath) {
  // Glyph template `{fontstack}` / `{range}` — stub 204, không proxy.
  if (/\{|\}/.test(objectPath) || /\/glyphs\//i.test(objectPath)) {
    res.writeHead(204);
    res.end();
    return;
  }
  const enc = objectPath.split('/').map((p) => encodeURIComponent(p)).join('/');
  const opts = {
    hostname: GCS_HOST,
    path: `/${GCS_BUCKET}/${enc}`,
    method: 'GET',
    headers: {}
  };
  if (req.headers.range) opts.headers.range = req.headers.range;
  const up = https.request(opts, (upRes) => {
    const headers = {
      'content-type': upRes.headers['content-type'] || 'application/octet-stream',
      'accept-ranges': upRes.headers['accept-ranges'] || 'bytes',
      'cache-control': 'no-store'
    };
    if (upRes.headers['content-length']) headers['content-length'] = upRes.headers['content-length'];
    if (upRes.headers['content-range']) headers['content-range'] = upRes.headers['content-range'];
    res.writeHead(upRes.statusCode || 502, headers);
    upRes.pipe(res);
  });
  up.on('error', () => {
    res.writeHead(502);
    res.end('gcs proxy error');
  });
  up.end();
}

function resolveOverride(urlPath) {
  if (!MERGED_OVERRIDE || !fs.existsSync(MERGED_OVERRIDE)) return null;
  const m = /\/gcs\/maplibre\/(qhc_10000|qhpk_2000|qhct_500)\.[a-f0-9]+\.pmtiles$/i.exec(urlPath);
  if (!m) return null;
  if (m[1] !== MERGED_KEY) return null;
  return MERGED_OVERRIDE;
}

function startServer() {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    if (url.pathname.startsWith('/api/')) {
      stubApi(res, url);
      return;
    }
    if (url.pathname.startsWith('/gcs/')) {
      const objectPath = decodeURIComponent(url.pathname.slice('/gcs/'.length));
      const override = resolveOverride(url.pathname);
      gcsLog.push({
        path: url.pathname,
        override: !!override,
        range: req.headers.range || null
      });
      if (override) {
        sendLocalFile(req, res, override, 'application/octet-stream');
        return;
      }
      proxyGcs(req, res, objectPath);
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
    sendLocalFile(req, res, file, TYPES[path.extname(file)] || 'application/octet-stream');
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

async function waitIdle(page, engine, ms = 16000) {
  if (engine !== 'maplibre') {
    await page.waitForTimeout(2200);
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
    await sleep(800);
    const sel = document.getElementById('qhLevelSelect');
    if (sel) sel.hidden = false;
    if (engine === 'maplibre') {
      // Chờ paint/planning sẵn sàng trước khi sync QHC10.
      for (let i = 0; i < 40; i += 1) {
        if (window.__maplibreAxes?.paintInfo?.()?.setPlanVisible) break;
        await sleep(250);
      }
      let rep = null;
      for (let i = 0; i < 20; i += 1) {
        rep = await window.__maplibreAxes?.syncAxisLayers?.('quyhoach', { level: 'qhc10' });
        try { window.__maplibreAxes?.paintInfo?.()?.setPlanVisible?.('qhc_10000', true); } catch { /* */ }
        const hasSrc = !!window.__maplibreProto?.map?.getSource?.('plan-qhc_10000');
        if (rep && !rep.stale && rep.level === 'qhc10' && hasSrc) break;
        await sleep(600);
      }
      if (sel) sel.value = 'qhc10';
      try { await window.__maplibreAxes?.ensureQhc10CatalogRanh?.(true); } catch { /* */ }
      try { window.__maplibreAxes?.ensureQhc10FillZoomGl?.(); } catch { /* */ }
      await sleep(1500);
      const sources = Object.keys(window.__maplibreProto?.map?.getStyle()?.sources || {});
      const layers = (window.__maplibreProto?.map?.getStyle()?.layers || [])
        .map((l) => l.id)
        .filter((id) => /qhc_10000|plan-qhc/.test(id));
      return {
        engine,
        level: sel?.value,
        rep,
        hasSrc: !!window.__maplibreProto?.map?.getSource?.('plan-qhc_10000'),
        sources: sources.filter((s) => /qhc|plan/.test(s)).slice(0, 20),
        layers
      };
    }
    if (sel) {
      sel.value = 'qhc10';
      sel.dispatchEvent(new Event('change', { bubbles: true }));
    }
    const box = document.getElementById('chk_qhc10');
    if (box && !box.checked) box.click();
    await sleep(2800);
    return { engine, level: sel?.value, checked: !!box?.checked };
  }, engine);
}

async function selectScheme(page, engine, slug) {
  return page.evaluate(async ({ engine, slug }) => {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    if (engine === 'maplibre') {
      // Giữ lớp gộp (mọi đồ án) — không exclusive, để thấy lô vụn từ merged tiles.
      try { window.__maplibreAxes?.paintInfo?.()?.setPlanVisible?.('qhc_10000', true); } catch { /* */ }
      try {
        const peers = window.__maplibreAxes?.schemesForLevel?.('qhc') || [];
        window.__maplibreAxes?.paintInfo?.()?.setSchemesVisible?.(peers.map((s) => s.slug), true);
      } catch { /* */ }
      const res = window.__maplibreSchemeBridge?.setSchemeLotsGl?.(slug, true, {
        exclusive: false,
        zoom: false,
        level: 'qhc10'
      });
      await sleep(1800);
      return { ok: true, res };
    }
    // Leaflet: bật đúng đồ án trong danh sách project
    const nodes = [...document.querySelectorAll('#projectList [data-slug], #projectList input[type=checkbox], #projectList label')];
    let hit = null;
    for (const el of nodes) {
      const slugAttr = el.getAttribute?.('data-slug') || el.dataset?.slug || '';
      const blob = `${slugAttr} ${el.id || ''} ${el.value || ''} ${el.textContent || ''}`;
      if (blob.includes(slug) || /quảng an|quang an|hương sơn|huong son/i.test(blob)) {
        hit = el;
        const input = el.matches?.('input') ? el : el.querySelector?.('input[type=checkbox]');
        const clickable = input || el;
        if (input && !input.checked) clickable.click();
        else if (!input) clickable.click?.();
      }
    }
    // Fallback: lọc ô tìm
    const search = document.querySelector('#layerTools input[type=search], #projectSearch, input[placeholder*="Tìm"]');
    if (!hit && search) {
      search.focus();
      search.value = slug.includes('quang-an') ? 'Quảng An' : 'Hương Sơn';
      search.dispatchEvent(new Event('input', { bubbles: true }));
      await sleep(600);
    }
    await sleep(1500);
    return { ok: !!hit, hit: hit ? (hit.getAttribute?.('data-slug') || hit.id || hit.tagName) : null };
  }, { engine, slug });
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
        animate: false, padding: pad, duration: 0, essential: true, maxZoom: 18.4
      });
      const z = map.getZoom?.() || 0;
      if (z < 16.9 || z > 18.6) map.jumpTo({ center: [view.lng, view.lat], zoom: view.z });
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
    if (!m?.fitBounds || typeof L === 'undefined') return { ok: false, why: 'no-map' };
    m.fitBounds(L.latLngBounds(boundsLl), { animate: false, padding: pad, maxZoom: 18 });
    if ((m.getZoom?.() || 0) < 16.9) m.setView([view.lat, view.lng], Math.round(view.z), { animate: false });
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
      .filter((id) => id.startsWith('plan-qhc_10000') || /qhc_10000.*fill|qhc_10000.*line/.test(id));
    const ids = layers.filter((id) => map.getLayer(id));
    try {
      const feats = map.queryRenderedFeatures({ layers: ids });
      const uniq = new Set(feats.map((f) => f.id || f.properties?.id || JSON.stringify(f.geometry?.coordinates?.[0]?.[0])));
      return { n: feats.length, uniq: uniq.size, layers: ids.slice(0, 20) };
    } catch (err) {
      return { n: 0, err: String(err.message || err), layers: ids };
    }
  }, engine);
}

async function waitLots(page, engine, minN = 5, tries = 12) {
  if (engine !== 'maplibre') return { n: -1 };
  let last = { n: 0 };
  for (let i = 0; i < tries; i += 1) {
    await waitIdle(page, engine, 4000);
    last = await countLots(page, engine);
    if ((last.n || 0) >= minN) return last;
    await page.waitForTimeout(800);
  }
  return last;
}

async function shotOne(browser, base, engine) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await page.route('**/*', (route) => {
    const headers = { ...route.request().headers(), 'cache-control': 'no-cache' };
    route.continue({ headers });
  });
  await page.addInitScript(() => {
    localStorage.setItem('qhhue_intro_off', '1');
    sessionStorage.setItem('qh_mobile_fs_dismiss', '1');
  });
  const q = engine === 'leaflet' ? 'engine=leaflet' : 'engine=maplibre';
  await page.goto(`${base}?${q}&_shot=${TAG}-${Date.now()}`, { waitUntil: 'domcontentloaded', timeout: 180000 });
  await closeIntro(page);
  await page.waitForTimeout(1200);
  const open = await openQhc10(page, engine);
  const sel = await selectScheme(page, engine, SLUG);
  let fit = await fitFrame(page, engine);
  await waitIdle(page, engine);
  fit = await fitFrame(page, engine);
  const lots = await waitLots(page, engine, 8, 14);
  await page.waitForTimeout(engine === 'maplibre' ? 2000 : 1600);
  const stem = `hotspot-${TAG}-${engine}`;
  const full = path.join(OUT, `${stem}.png`);
  const crop = path.join(OUT, `${stem}-crop.png`);
  await page.screenshot({ path: full, fullPage: false });
  await page.screenshot({ path: crop, fullPage: false, clip: CROP });
  await page.close();
  return { engine, open, sel, fit, lots, full, crop };
}

fs.mkdirSync(OUT, { recursive: true });
if (!MERGED_OVERRIDE || !fs.existsSync(MERGED_OVERRIDE)) {
  console.error(`MERGED_OVERRIDE bắt buộc và phải tồn tại: ${MERGED_OVERRIDE}`);
  process.exit(1);
}

const server = await startServer();
const port = server.address().port;
const base = `http://127.0.0.1:${port}/`;
const browser = await launchBrowser();
try {
  const ml = await shotOne(browser, base, 'maplibre');
  const ll = await shotOne(browser, base, 'leaflet');
  const meta = {
    tag: TAG,
    slug: SLUG,
    bounds: BOUNDS,
    zoom: ZOOM,
    crop: CROP,
    mergedOverride: MERGED_OVERRIDE,
    shotInfo,
    gcsLog: gcsLog.slice(0, 40),
    gcsOverrideHits: gcsLog.filter((x) => x.override).length,
    maplibre: ml,
    leaflet: ll
  };
  fs.writeFileSync(path.join(OUT, `hotspot-${TAG}-meta.json`), `${JSON.stringify(meta, null, 2)}\n`);
  console.log(JSON.stringify({
    ok: true,
    tag: TAG,
    out: OUT,
    bounds: BOUNDS,
    zoom: ZOOM,
    slug: SLUG,
    gcsOverrideHits: meta.gcsOverrideHits,
    ml: { fit: ml.fit, lots: ml.lots, open: ml.open },
    ll: { fit: ll.fit, lots: ll.lots, sel: ll.sel }
  }, null, 2));
} finally {
  await browser.close();
  server.close();
}
