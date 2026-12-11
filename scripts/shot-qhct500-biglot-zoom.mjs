#!/usr/bin/env node
/**
 * CB-136: LÔ LỚN (CX + lô pattern TT16) — kiểm a–e tại z11…z20 trên MERGED_OVERRIDE.
 * Tiêu chí từ số đo: areaRatio ∈ [0.97, 1.03], bboxOk, popup shown≥1 (click thật).
 * Exit 0 chỉ khi mọi ô đạt.
 *
 * Env: MERGED_OVERRIDE=.../qhct_500.<hash>.pmtiles  BIGLOT_ID=... (tuỳ chọn)
 */
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { readMergedLotFeatures } from './lib/read-merged-lots.mjs';

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pub = path.join(root, 'public');
const OUT = path.join(root, 'docs', 'screenshots', 'qhct500-layer');
const SHOT_DIR = path.join(OUT, 'biglot');
const GCS_HOST = 'storage.googleapis.com';
const GCS_BUCKET = 'hue-infra-data-us';

const ZOOMS = [11, 12, 13, 14, 15, 16, 17, 18, 19, 20];
const CHECKS = ['a_fill', 'b_no_tile_edge', 'c_ranh_closed', 'd_select_wrap', 'e_popup_area'];
const AREA_LO = 0.97;
const AREA_HI = 1.03;

const MERGED_OVERRIDE = process.env.MERGED_OVERRIDE
  ? path.resolve(process.env.MERGED_OVERRIDE)
  : path.join(root, 'artifacts', 'maplibre-merged-out', 'qhct_500.7aa5fc4935c6.pmtiles');
const BIGLOT_ID = (process.env.BIGLOT_ID || '').trim();
const PREFER_LOAI = /CAYXANH|CAY_XANH|MATNUOC|MAT_NUOC|DAT_MN|DAT_CX|CONGCONG|DVCC|DAT_CC|DAT_DD_DVCC|DAT_HTCC|DAT_CAY/i;
const PAT_LOAI = /CAYXANH|DVCC|CONGCONG|DAOTAO|TRUONG|YTE|CX-|CC-|DAT_DD_DVCC|DAT_CAY/i;

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.geojson': 'application/geojson',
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
  const body = /getProjectIndex|getWardStats|getAdjustments|getNoxh|getLayerDecisions|getSoTay/.test(url.search)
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
  if (/\{|\}/.test(objectPath) || /\/glyphs\//i.test(objectPath)) {
    res.writeHead(204);
    res.end();
    return;
  }
  const enc = objectPath.split('/').map((p) => encodeURIComponent(p)).join('/');
  const opts = { hostname: GCS_HOST, path: `/${GCS_BUCKET}/${enc}`, method: 'GET', headers: {} };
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
  up.on('error', () => { res.writeHead(502); res.end('gcs proxy error'); });
  up.end();
}

function resolveOverride(urlPath) {
  if (!MERGED_OVERRIDE || !fs.existsSync(MERGED_OVERRIDE)) return null;
  if (!/\/gcs\/maplibre\/qhct_500\.[a-f0-9]+\.pmtiles$/i.test(urlPath)) return null;
  return MERGED_OVERRIDE;
}

function startServer() {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    if (url.pathname.startsWith('/api/')) { stubApi(res, url); return; }
    if (url.pathname.startsWith('/gcs/')) {
      const objectPath = decodeURIComponent(url.pathname.slice('/gcs/'.length));
      const override = resolveOverride(url.pathname);
      if (override) { sendLocalFile(req, res, override, 'application/octet-stream'); return; }
      proxyGcs(req, res, objectPath);
      return;
    }
    let rel = decodeURIComponent(url.pathname);
    if (rel === '/') rel = '/index.html';
    const file = path.join(pub, rel.replace(/^\//, ''));
    if (!file.startsWith(pub) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      res.writeHead(404); res.end('missing'); return;
    }
    sendLocalFile(req, res, file, TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream');
  });
  return new Promise((resolve) => { server.listen(0, '127.0.0.1', () => resolve(server)); });
}

function findChrome() {
  const local = process.env.LOCALAPPDATA || '';
  for (const c of [
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    path.join(local, 'ms-playwright', 'chromium-1255', 'chrome-win64', 'chrome.exe'),
    path.join(local, 'ms-playwright', 'chromium-1148', 'chrome-win', 'chrome.exe')
  ]) {
    if (c && fs.existsSync(c)) return c;
  }
  return null;
}

function ringBbox(coords) {
  let minx = Infinity; let miny = Infinity; let maxx = -Infinity; let maxy = -Infinity;
  const walk = (node) => {
    if (!Array.isArray(node)) return;
    if (typeof node[0] === 'number') {
      minx = Math.min(minx, node[0]); miny = Math.min(miny, node[1]);
      maxx = Math.max(maxx, node[0]); maxy = Math.max(maxy, node[1]);
      return;
    }
    for (const c of node) walk(c);
  };
  walk(coords);
  return Number.isFinite(minx) ? [minx, miny, maxx, maxy] : null;
}
function centroidOfBbox(bbox) { return [(bbox[0] + bbox[2]) / 2, (bbox[1] + bbox[3]) / 2]; }
function lon2tile(lon, z) { return Math.floor(((lon + 180) / 360) * 2 ** z); }
function lat2tile(lat, z) {
  const r = (lat * Math.PI) / 180;
  return Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * 2 ** z);
}
function tilesSpanned(bbox, z) {
  return (lon2tile(bbox[2], z) - lon2tile(bbox[0], z) + 1)
    * (lat2tile(bbox[1], z) - lat2tile(bbox[3], z) + 1);
}
function areaOfFeat(f) {
  const n = Number(f.properties?.dien_tich_m2 || f.properties?.area_m2 || f.properties?.area || 0);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

function scoreLot(f) {
  const area = areaOfFeat(f);
  if (!(area > 5000)) return null;
  const bbox = ringBbox(f.geometry?.coordinates);
  if (!bbox) return null;
  const loai = String(f.properties?.loai_dat || f.properties?.l || f.properties?.layer_goc || '');
  return {
    id: String(f.properties?.id || f.properties?.i || ''),
    area,
    loai,
    prefer: PREFER_LOAI.test(loai) ? 1 : 0,
    wantPat: PAT_LOAI.test(loai),
    span14: tilesSpanned(bbox, 14),
    span16: tilesSpanned(bbox, 16),
    bbox,
    center: centroidOfBbox(bbox),
    edge: [bbox[2], (bbox[1] + bbox[3]) / 2],
    ma: String(f.properties?.ma_do_an || f.properties?.s || ''),
    name: String(f.properties?.ten_lo || f.properties?.n || '')
  };
}

async function pickLots(pmtilesPath) {
  console.log('decode lots from', pmtilesPath);
  const pack = await readMergedLotFeatures(pmtilesPath, { layerName: 'lots' });
  const scored = [];
  for (const f of pack.features) {
    const s = scoreLot(f);
    if (s) scored.push(s);
  }
  scored.sort((a, b) => (b.prefer - a.prefer) || (b.span16 - a.span16) || (b.area - a.area));
  let primary;
  if (BIGLOT_ID) {
    primary = scored.find((x) => x.id === BIGLOT_ID);
    if (!primary) throw new Error(`BIGLOT_ID không tìm thấy: ${BIGLOT_ID}`);
  } else {
    primary = scored.find((x) => x.span16 >= 2 && x.prefer)
      || scored.find((x) => x.span16 >= 2)
      || scored[0];
  }
  if (!primary) throw new Error('Không tìm thấy lô lớn');
  const pattern = scored.find((x) => x.wantPat && x.id !== primary.id && x.area > 8000)
    || scored.find((x) => x.wantPat && x.id !== primary.id)
    || primary;
  return { primary, pattern };
}

function mark(ok) { return ok ? 'đạt' : 'không'; }

function writeMatrixMd(lots, tables, allPass) {
  const lines = [];
  lines.push('# QHCT 1/500 — ma trận zoom lô lớn');
  lines.push('');
  lines.push(`- File: \`${path.basename(MERGED_OVERRIDE)}\``);
  lines.push(`- z20 mất fill: sourceMaxZoom=20 lấy ô z20 trống → hạ sourceMaxZoom=19 (overzoom tile z19).`);
  lines.push(`- Viền chọn co ở z19–20: click/re-enrich từ mảnh tile trong viewport; fullLot cache geometry đủ lô theo promoteId.`);
  lines.push(`- Pattern TT16 trên tile DAT_*: filter pat-* khớp alias lớp CAD (không chỉ khóa CX-HC).`);
  lines.push(`- (e) popup: đọc #maplibreLotsPanel sau click thật; đạt khi shown≥1 và ratio ∈ [0.97,1.03].`);
  lines.push(`- Kết luận: **${allPass ? 'TẤT CẢ ĐẠT' : 'CÒN Ô KHÔNG ĐẠT'}** (tính từ số đo, không tự gán).`);
  lines.push('');
  for (const [tag, lot, rows] of tables) {
    lines.push(`## ${tag}: \`${lot.id}\` · ${lot.loai} · ${lot.area.toLocaleString('vi-VN')} m²`);
    lines.push('');
    lines.push('| Zoom | (a) fill | (b) no tile-edge | (c) ranh | (d) viền chọn | (e) popup DT | hasPat | areaRatio | Ảnh |');
    lines.push('|------|---------|------------------|----------|---------------|--------------|--------|-----------|-----|');
    for (const r of rows) {
      const img = `biglot/${tag}-z${String(r.z).padStart(2, '0')}-ml.png`;
      lines.push(
        `| z${r.z} | ${mark(r.a_fill)} | ${mark(r.b_no_tile_edge)} | ${mark(r.c_ranh_closed)} | ${mark(r.d_select_wrap)} | ${mark(r.e_popup_area)} | ${r.hasPat ? 'yes' : 'no'} | ${r.areaRatio?.toFixed?.(3) ?? '—'} | [${path.basename(img)}](${img}) |`
      );
    }
    lines.push('');
  }
  fs.writeFileSync(path.join(OUT, 'bigLot-zoom-matrix.md'), `${lines.join('\n')}\n`);
}

async function openQhct(page) {
  await page.evaluate(() => {
    try { localStorage.setItem('qhhue_intro_off', '1'); } catch { /* */ }
    document.querySelectorAll('.ov-root,#overviewPanel,#introOverlay,#whatsNewPanel,#faqPanel,.toast,#appToast')
      .forEach((el) => { el.hidden = true; el.style.display = 'none'; });
  });
  await page.waitForFunction(() => !!window.__maplibreAxes?.applyLevelToGl, { timeout: 120000 });
  await page.evaluate(async () => {
    try { window.__maplibreShowAxis?.('quyhoach'); } catch { /* */ }
    const { setLevel } = await import('./js/mapLevel.js');
    setLevel('qhct', { keepView: true });
    const sel = document.getElementById('qhLevelSelect');
    if (sel) { sel.value = 'qhct'; sel.dispatchEvent(new Event('change', { bubbles: true })); }
    try { window.__maplibreAxes?.applyLevelToGl?.('qhct'); } catch { /* */ }
    await new Promise((r) => setTimeout(r, 3000));
    try { await window.__maplibreAxes?.ensureQhctCatalogRanh?.(true); } catch { /* */ }
    const info = window.__maplibreProto?.paintInfo;
    info?.setPlanVisible?.('qhct_500', true);
    info?.setPlanVisible?.('qhc_10000', false);
    info?.setPlanVisible?.('qhpk_2000', false);
    info?.styleRanhForCap?.('qhct');
    const chk = document.getElementById('chk_qhc25');
    if (chk?.checked) { chk.checked = false; chk.dispatchEvent(new Event('change', { bubbles: true })); }
  });
  await page.waitForFunction(() => !!window.__maplibreProto?.map?.getSource?.('plan-qhct_500'), { timeout: 90000 });
}

async function runLotMatrix(page, lot, tag, { requirePat = false } = {}) {
  const rows = [];
  // Chọn ở z14 (lô còn vừa khung) để seed cache geometry đủ lô trước khi zoom cao.
  await page.evaluate(async ({ lot }) => {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const map = window.__maplibreProto.map;
    const info = window.__maplibreProto?.paintInfo;
    info?.setPlanVisible?.('qhct_500', true);
    try { await window.__maplibreAxes?.ensureQhctCatalogRanh?.(true); } catch { /* */ }
    await new Promise((resolve) => {
      map.once('idle', resolve);
      map.jumpTo({ center: lot.center, zoom: 14 });
      setTimeout(resolve, 8000);
    });
    await sleep(1500);
    const fillLayers = (map.getStyle()?.layers || [])
      .map((l) => l.id)
      .filter((id) => /plan-qhct_500-(solid|white|pat-)/.test(id) && map.getLayer(id));
    const centerPt = map.project(lot.center);
    const box = [[centerPt.x - 60, centerPt.y - 60], [centerPt.x + 60, centerPt.y + 60]];
    const around = fillLayers.length ? map.queryRenderedFeatures(box, { layers: fillLayers }) : [];
    const hit = around.find((f) => String(f.id ?? f.properties?.id ?? '') === String(lot.id)) || around[0];
    if (hit && window.__maplibreLots?.api?.selectFeature) {
      window.__maplibreLots.api.selectFeature(hit);
    } else {
      map.fire('click', {
        lngLat: { lng: lot.center[0], lat: lot.center[1] },
        point: centerPt,
        originalEvent: { clientX: centerPt.x, clientY: centerPt.y }
      });
    }
    await sleep(900);
    try { window.__maplibreLots?.api?.refreshSelectionGeom?.({ render: true }); } catch { /* */ }
    await sleep(400);
  }, { lot });

  for (const z of ZOOMS) {
    console.log(tag, 'zoom', z);
    const detail = await page.evaluate(async ({ z, lot, AREA_LO, AREA_HI, requirePat }) => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      const map = window.__maplibreProto?.map;
      const info = window.__maplibreProto?.paintInfo;
      if (!map) return { err: 'no-map', z };

      info?.setPlanVisible?.('qhct_500', true);
      try { await window.__maplibreAxes?.ensureQhctCatalogRanh?.(true); } catch { /* */ }
      try { window.__maplibreLots.api._shotLock = true; } catch { /* */ }

      await new Promise((resolve) => {
        map.once('idle', resolve);
        map.jumpTo({ center: lot.center, zoom: z });
        setTimeout(resolve, 12000);
      });
      await sleep(z >= 19 ? 3500 : 1200);
      await new Promise((resolve) => {
        map.once('idle', resolve);
        setTimeout(resolve, 6000);
      });
      try { window.__maplibreProto?.paintInfo?.resync?.(); } catch { /* */ }
      await sleep(400);

      const fillLayers = (map.getStyle()?.layers || [])
        .map((l) => l.id)
        .filter((id) => /plan-qhct_500-(solid|white|pat-)/.test(id) && map.getLayer(id));
      const centerPt = map.project(lot.center);
      const box = [[centerPt.x - 40, centerPt.y - 40], [centerPt.x + 40, centerPt.y + 40]];
      const around = fillLayers.length ? map.queryRenderedFeatures(box, { layers: fillLayers }) : [];
      const sameId = around.filter((f) => String(f.id ?? f.properties?.id ?? '') === String(lot.id));
      let hasPat = sameId.some((f) => /pat-/.test(f.layer?.id || ''));
      try {
        const hit0 = sameId[0];
        if (hit0) {
          const st = map.getFeatureState({
            source: hit0.source,
            sourceLayer: hit0.sourceLayer || 'lots',
            id: hit0.id ?? hit0.properties?.id
          });
          if (st?.hp === 1) hasPat = true;
        }
      } catch { /* */ }
      const anyFill = sameId.length > 0
        || around.some((f) => String(f.properties?.id) === String(lot.id));
      const a_fill = anyFill && (!requirePat || z < 16 || hasPat);

      const readFc = (sid) => {
        const src = map.getSource(sid);
        if (!src) return [];
        try {
          const ser = typeof src.serialize === 'function' ? src.serialize() : null;
          let data = ser?.data;
          if (typeof data === 'string') { try { data = JSON.parse(data); } catch { data = null; } }
          if (data?.features) return data.features;
        } catch { /* */ }
        try {
          const raw = src._data || src._options?.data;
          if (raw?.features) return raw.features;
        } catch { /* */ }
        try { return map.querySourceFeatures(sid) || []; } catch { return []; }
      };

      let bboxRanh = 0;
      let ranhFeats = 0;
      let closedSrc = 0;
      let openSrc = 0;
      for (const sid of Object.keys(map.getStyle()?.sources || {}).filter((id) => /qhct.*ranh/i.test(id) && !/outline/i.test(id))) {
        for (const f of readFc(sid)) {
          ranhFeats += 1;
          if (f.properties?.approximate) bboxRanh += 1;
          const rings = f.geometry?.type === 'Polygon'
            ? [f.geometry.coordinates?.[0]]
            : (f.geometry?.type === 'MultiPolygon' ? f.geometry.coordinates.map((p) => p[0]) : []);
          for (const ring of rings) {
            if (!ring || ring.length < 4) continue;
            const a = ring[0]; const b = ring[ring.length - 1];
            if (Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-5) closedSrc += 1;
            else openSrc += 1;
            if (ring.length <= 6) {
              const xs = new Set(ring.map((p) => Number(p[0]).toFixed(5)));
              const ys = new Set(ring.map((p) => Number(p[1]).toFixed(5)));
              if (xs.size <= 2 && ys.size <= 2) bboxRanh += 1;
            }
          }
        }
      }
      if (ranhFeats > 0 && bboxRanh === 0) {
        window.__qhctRanhSnap = { n: ranhFeats, closed: closedSrc, bboxRanh };
      }
      const snap = window.__qhctRanhSnap;
      const ranhLayerOn = !!(map.getLayer('axis-qhct-catalog-ranh-line')
        && map.getLayoutProperty('axis-qhct-catalog-ranh-line', 'visibility') !== 'none');
      const b_no_tile_edge = bboxRanh === 0;
      const c_ranh_closed = (bboxRanh === 0 && ranhFeats > 0 && closedSrc > 0 && openSrc <= closedSrc * 0.35)
        || (z >= 15 && ranhLayerOn && snap?.n > 0 && snap?.bboxRanh === 0);

      // Click thật: ưu tiên API (enrich + cache full geom), fallback map click.
      const canvas = map.getCanvas();
      const rect = canvas.getBoundingClientRect();
      const cx = rect.left + centerPt.x;
      const cy = rect.top + centerPt.y;
      const hit = sameId[0] || around.find((f) => String(f.properties?.id) === String(lot.id)) || around[0];
      if (hit && window.__maplibreLots?.api?.selectFeature) {
        window.__maplibreLots.api.selectFeature(hit);
      } else {
        const ev = (type) => canvas.dispatchEvent(new MouseEvent(type, {
          bubbles: true, clientX: cx, clientY: cy, buttons: 1
        }));
        ev('mousedown'); ev('mouseup'); ev('click');
        map.fire('click', {
          lngLat: { lng: lot.center[0], lat: lot.center[1] },
          point: centerPt,
          originalEvent: { clientX: cx, clientY: cy }
        });
      }
      await sleep(900);
      try { window.__maplibreLots?.api?.refreshSelectionGeom?.({ render: true }); } catch { /* */ }
      await sleep(600);

      const rows = window.__maplibreLots?.api?.getSelection?.() || [];
      const selFeat = rows[0]?.feat || rows[0];
      // Đo areaRatio từ geometry đã enrich/cache (đủ lô), KHÔNG từ queryRenderedFeatures viewport.
      let geomArea = 0;
      let outlineBbox = null;
      let outlinePts = 0;
      const geom = selFeat?.geometry;
      if (geom) {
        try {
          const { geometryAreaM2 } = await import('./js/maplibre/lots/area.js');
          geomArea = geometryAreaM2(geom) || 0;
        } catch { /* */ }
        const walk = (node) => {
          if (!Array.isArray(node)) return;
          if (typeof node[0] === 'number') {
            outlinePts += 1;
            if (!outlineBbox) outlineBbox = [node[0], node[1], node[0], node[1]];
            else {
              outlineBbox[0] = Math.min(outlineBbox[0], node[0]);
              outlineBbox[1] = Math.min(outlineBbox[1], node[1]);
              outlineBbox[2] = Math.max(outlineBbox[2], node[0]);
              outlineBbox[3] = Math.max(outlineBbox[3], node[1]);
            }
            return;
          }
          node.forEach(walk);
        };
        walk(geom.coordinates);
      }
      const propArea = Number(selFeat?.properties?.dien_tich_m2 || lot.area) || lot.area;
      const areaRatio = geomArea > 0 ? geomArea / propArea : 0;
      let bboxOk = false;
      if (outlineBbox && lot.bbox) {
        const ow = outlineBbox[2] - outlineBbox[0];
        const oh = outlineBbox[3] - outlineBbox[1];
        const lw = lot.bbox[2] - lot.bbox[0];
        const lh = lot.bbox[3] - lot.bbox[1];
        bboxOk = ow >= lw * 0.95 && oh >= lh * 0.95;
      }
      let fsOk = false;
      try {
        const id = selFeat?.id ?? selFeat?.properties?.id ?? hit?.id ?? hit?.properties?.id;
        const source = selFeat?.source || hit?.source || 'plan-qhct_500';
        if (id != null) {
          const st = map.getFeatureState({
            source,
            sourceLayer: selFeat?.sourceLayer || hit?.sourceLayer || 'lots',
            id
          });
          fsOk = !!st?.selected;
        }
      } catch { /* */ }
      const d_select_wrap = fsOk && areaRatio >= AREA_LO && areaRatio <= AREA_HI && bboxOk;

      // (e) thẻ thật #maplibreLotsPanel (không phải prototype #maplibreLotPopup)
      const host = document.getElementById('maplibreLotsPanel')
        || document.querySelector('.maplibre-lots-host.is-open')
        || document.getElementById('maplibreLotPopup');
      const text = (host?.innerText || host?.textContent || '').replace(/\s+/g, ' ').trim();
      const visible = !!(host
        && !host.hidden
        && getComputedStyle(host).display !== 'none'
        && text.length > 10);
      let shown = 0;
      const m2 = text.match(/([\d.\s]+)\s*m\s*[²2]/i);
      const raw = m2?.[1]?.replace(/\s/g, '');
      if (raw) {
        const parts = raw.split('.');
        if (parts.length === 2 && parts[1].length === 3) shown = Number(parts.join(''));
        else if (parts.length > 2) shown = Number(parts.join(''));
        else shown = Number(raw.replace(/\./g, '').replace(',', '.'));
      }
      if (!(shown > 0)) {
        const ha = text.match(/([\d,]+(?:\.\d+)?)\s*ha/i);
        if (ha) {
          const n = Number(String(ha[1]).replace(/\./g, '').replace(',', '.'));
          if (n > 0) shown = n * 10000;
        }
      }
      const ratioPopup = shown > 0 ? shown / lot.area : 0;
      const e_popup_area = visible && shown >= 1
        && ratioPopup >= AREA_LO && ratioPopup <= AREA_HI;

      try { window.__maplibreLots.api._shotLock = false; } catch { /* */ }

      return {
        z,
        zoomActual: map.getZoom(),
        a_fill: !!a_fill,
        b_no_tile_edge: !!b_no_tile_edge,
        c_ranh_closed: !!c_ranh_closed,
        d_select_wrap: !!d_select_wrap,
        e_popup_area: !!e_popup_area,
        hasPat: !!hasPat,
        areaRatio,
        bboxOk,
        fsOk,
        geomArea,
        propArea,
        shown,
        ratioPopup,
        fillHits: around.length,
        sameId: sameId.length,
        meta: {
          textSample: text.slice(0, 220),
          hostId: host?.id || null,
          outlinePts,
          outlineBbox,
          bboxRanh,
          ranhFeats,
          closedSrc,
          requirePat
        }
      };
    }, { z, lot, AREA_LO, AREA_HI, requirePat });

    const shot = path.join(SHOT_DIR, `${tag}-z${String(z).padStart(2, '0')}-ml.png`);
    await page.locator('#map').screenshot({ type: 'png', path: shot });

    if (z === 19) {
      await page.evaluate(async ({ lot }) => {
        const map = window.__maplibreProto.map;
        try { window.__maplibreLots.api._shotLock = true; } catch { /* */ }
        await new Promise((resolve) => {
          map.once('idle', resolve);
          map.jumpTo({ center: lot.edge, zoom: 19 });
          setTimeout(resolve, 8000);
        });
      }, { lot });
      await page.waitForTimeout(1500);
      await page.locator('#map').screenshot({
        type: 'png',
        path: path.join(SHOT_DIR, `${tag}-z19-edge-ml.png`)
      });
      await page.evaluate(async ({ lot }) => {
        const map = window.__maplibreProto.map;
        map.jumpTo({ center: lot.center, zoom: 19 });
        try { window.__maplibreLots.api._shotLock = false; } catch { /* */ }
      }, { lot });
    }

    rows.push(detail);
    console.log(
      tag,
      `z${z}`,
      CHECKS.map((k) => `${k}=${detail[k] ? 'OK' : 'FAIL'}`).join(' '),
      `areaRatio=${detail.areaRatio?.toFixed?.(3)} shown=${detail.shown} hasPat=${detail.hasPat}`
    );
  }
  return rows;
}

fs.mkdirSync(SHOT_DIR, { recursive: true });
if (!fs.existsSync(MERGED_OVERRIDE)) {
  console.error('Thiếu MERGED_OVERRIDE', MERGED_OVERRIDE);
  process.exit(1);
}

const lots = await pickLots(MERGED_OVERRIDE);
console.log('primary', JSON.stringify(lots.primary, null, 2));
console.log('pattern', JSON.stringify(lots.pattern, null, 2));
fs.writeFileSync(path.join(OUT, 'bigLot-pick.json'), `${JSON.stringify({ mergedOverride: MERGED_OVERRIDE, lots }, null, 2)}\n`);

const server = await startServer();
const { port } = server.address();
const base = `http://127.0.0.1:${port}`;
const { chromium } = require('playwright-core');
const browser = await chromium.launch({
  headless: true,
  executablePath: findChrome() || undefined,
  args: ['--use-gl=angle', '--enable-webgl', '--ignore-gpu-blocklist', '--no-sandbox']
});

const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
await page.goto(`${base}/?engine=maplibre&intro=0`, { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.waitForFunction(() => !!window.__maplibreProto?.map, { timeout: 120000 });
await openQhct(page);

const primaryRows = await runLotMatrix(page, lots.primary, 'cx', { requirePat: false });
const patternRows = await runLotMatrix(page, lots.pattern, 'pat', { requirePat: true });

await browser.close();
server.close();

const tables = [
  ['cx', lots.primary, primaryRows],
  ['pat', lots.pattern, patternRows]
];
const allPass = tables.every(([, , rows]) => rows.every((r) => CHECKS.every((k) => r[k])));
writeMatrixMd(lots, tables, allPass);
fs.writeFileSync(
  path.join(OUT, 'bigLot-zoom-report.json'),
  `${JSON.stringify({ lots, mergedOverride: MERGED_OVERRIDE, primaryRows, patternRows, allPass, AREA_LO, AREA_HI }, null, 2)}\n`
);
console.log(allPass ? 'ALL PASS' : 'SOME FAIL');
console.log('matrix ->', path.join(OUT, 'bigLot-zoom-matrix.md'));
process.exit(allPass ? 0 : 2);
