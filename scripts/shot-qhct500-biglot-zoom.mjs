#!/usr/bin/env node
/**
 * CB-136 bổ sung: một LÔ LỚN — kiểm a–e tại mọi zoom z11…z20 trên MERGED_OVERRIDE.
 * Xuất docs/screenshots/qhct500-layer/bigLot-zoom-matrix.md + ảnh biglot/zNN-*.png
 * Exit 0 chỉ khi tất cả ô đạt.
 *
 * Env:
 *   MERGED_OVERRIDE=.../qhct_500.<hash>.pmtiles  (bắt buộc)
 *   BIGLOT_ID=...  (tuỳ chọn — bỏ qua chọn tự động)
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

const MERGED_OVERRIDE = process.env.MERGED_OVERRIDE
  ? path.resolve(process.env.MERGED_OVERRIDE)
  : path.join(root, 'artifacts', 'maplibre-merged-out', 'qhct_500.7aa5fc4935c6.pmtiles');

const BIGLOT_ID = (process.env.BIGLOT_ID || '').trim();

const PREFER_LOAI = /CAYXANH|CAY_XANH|MATNUOC|MAT_NUOC|DAT_MN|DAT_CX|CONGCONG|DVCC|DAT_CC|DAT_DD_DVCC|DAT_HTCC|DAT_CAY/i;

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
  if (!/\/gcs\/maplibre\/qhct_500\.[a-f0-9]+\.pmtiles$/i.test(urlPath)) return null;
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
      if (override) {
        sendLocalFile(req, res, override, 'application/octet-stream');
        return;
      }
      proxyGcs(req, res, objectPath);
      return;
    }
    let rel = decodeURIComponent(url.pathname);
    if (rel === '/') rel = '/index.html';
    const file = path.join(pub, rel.replace(/^\//, ''));
    if (!file.startsWith(pub) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      res.writeHead(404);
      res.end('missing');
      return;
    }
    const ext = path.extname(file).toLowerCase();
    sendLocalFile(req, res, file, TYPES[ext] || 'application/octet-stream');
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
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
  let minx = Infinity;
  let miny = Infinity;
  let maxx = -Infinity;
  let maxy = -Infinity;
  const walk = (node) => {
    if (!Array.isArray(node)) return;
    if (typeof node[0] === 'number') {
      minx = Math.min(minx, node[0]);
      miny = Math.min(miny, node[1]);
      maxx = Math.max(maxx, node[0]);
      maxy = Math.max(maxy, node[1]);
      return;
    }
    for (const c of node) walk(c);
  };
  walk(coords);
  if (!Number.isFinite(minx)) return null;
  return [minx, miny, maxx, maxy];
}

function centroidOfBbox(bbox) {
  return [(bbox[0] + bbox[2]) / 2, (bbox[1] + bbox[3]) / 2];
}

function lon2tile(lon, z) {
  return Math.floor(((lon + 180) / 360) * 2 ** z);
}
function lat2tile(lat, z) {
  const r = (lat * Math.PI) / 180;
  return Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * 2 ** z);
}

function tilesSpanned(bbox, z) {
  const x0 = lon2tile(bbox[0], z);
  const x1 = lon2tile(bbox[2], z);
  const y0 = lat2tile(bbox[3], z);
  const y1 = lat2tile(bbox[1], z);
  return (x1 - x0 + 1) * (y1 - y0 + 1);
}

function areaOfFeat(f) {
  const p = f.properties || {};
  const n = Number(p.dien_tich_m2 || p.area_m2 || p.area || 0);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

async function pickBigLot(pmtilesPath) {
  console.log('decode lots from', pmtilesPath);
  const pack = await readMergedLotFeatures(pmtilesPath, { layerName: 'lots' });
  const scored = [];
  for (const f of pack.features) {
    const area = areaOfFeat(f);
    if (!(area > 5000)) continue;
    const bbox = ringBbox(f.geometry?.coordinates);
    if (!bbox) continue;
    const loai = String(f.properties?.loai_dat || f.properties?.l || f.properties?.layer_goc || '');
    const prefer = PREFER_LOAI.test(loai) ? 1 : 0;
    const span14 = tilesSpanned(bbox, 14);
    const span16 = tilesSpanned(bbox, 16);
    scored.push({
      id: String(f.properties?.id || f.properties?.i || ''),
      area,
      loai,
      prefer,
      span14,
      span16,
      bbox,
      center: centroidOfBbox(bbox),
      ma: String(f.properties?.ma_do_an || f.properties?.s || ''),
      name: String(f.properties?.ten_lo || f.properties?.n || '')
    });
  }
  scored.sort((a, b) => {
    // Ưu tiên: prefer loại CX/MN/CC → span nhiều tile z16 → diện tích
    if (b.prefer !== a.prefer) return b.prefer - a.prefer;
    if (b.span16 !== a.span16) return b.span16 - a.span16;
    return b.area - a.area;
  });
  if (BIGLOT_ID) {
    const hit = scored.find((x) => x.id === BIGLOT_ID);
    if (!hit) throw new Error(`BIGLOT_ID không tìm thấy: ${BIGLOT_ID}`);
    return hit;
  }
  // Ưu tiên lô vắt ≥2 tile ở z16; nếu không có thì lấy lớn nhất prefer.
  const multi = scored.find((x) => x.span16 >= 2 && x.prefer);
  const anyMulti = scored.find((x) => x.span16 >= 2);
  const top = multi || anyMulti || scored[0];
  if (!top) throw new Error('Không tìm thấy lô lớn trong PMTiles');
  return top;
}

function mark(ok) {
  return ok ? 'đạt' : 'không';
}

function writeMatrixMd(lot, rows, allPass) {
  const lines = [];
  lines.push('# QHCT 1/500 — ma trận zoom lô lớn');
  lines.push('');
  lines.push(`- File: \`${path.basename(MERGED_OVERRIDE)}\``);
  lines.push(`- Lô: \`${lot.id}\` · đồ án \`${lot.ma}\` · loại \`${lot.loai || '—'}\``);
  lines.push(`- Diện tích props: **${lot.area.toLocaleString('vi-VN')} m²**`);
  lines.push(`- Tâm: [${lot.center[0].toFixed(6)}, ${lot.center[1].toFixed(6)}]`);
  lines.push(`- Tile span z14=${lot.span14}, z16=${lot.span16}`);
  lines.push(`- Kết luận: **${allPass ? 'TẤT CẢ ĐẠT' : 'CÒN Ô KHÔNG ĐẠT'}**`);
  lines.push('');
  lines.push('| Zoom | (a) fill+pattern | (b) không mép tile | (c) ranh khép | (d) viền chọn | (e) DT popup | Ảnh |');
  lines.push('|------|------------------|--------------------|---------------|---------------|--------------|-----|');
  for (const r of rows) {
    lines.push(
      `| z${r.z} | ${mark(r.a_fill)} | ${mark(r.b_no_tile_edge)} | ${mark(r.c_ranh_closed)} | ${mark(r.d_select_wrap)} | ${mark(r.e_popup_area)} | [z${String(r.z).padStart(2, '0')}](biglot/z${String(r.z).padStart(2, '0')}-ml.png) |`
    );
  }
  lines.push('');
  lines.push('## Chi tiết');
  lines.push('');
  for (const r of rows) {
    lines.push(`### z${r.z}`);
    lines.push('```json');
    lines.push(JSON.stringify(r, null, 2));
    lines.push('```');
    lines.push('');
  }
  fs.writeFileSync(path.join(OUT, 'bigLot-zoom-matrix.md'), `${lines.join('\n')}\n`);
}

fs.mkdirSync(SHOT_DIR, { recursive: true });
if (!fs.existsSync(MERGED_OVERRIDE)) {
  console.error('Thiếu MERGED_OVERRIDE', MERGED_OVERRIDE);
  process.exit(1);
}

const lot = await pickBigLot(MERGED_OVERRIDE);
console.log('bigLot', JSON.stringify(lot, null, 2));
fs.writeFileSync(path.join(OUT, 'bigLot-pick.json'), `${JSON.stringify({ mergedOverride: MERGED_OVERRIDE, lot }, null, 2)}\n`);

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
await page.evaluate(() => {
  try { localStorage.setItem('qhhue_intro_off', '1'); } catch { /* */ }
  document.querySelectorAll(
    '.ov-root, #overviewPanel, #introOverlay, #whatsNewPanel, #faqPanel, .toast, #appToast'
  ).forEach((el) => {
    el.hidden = true;
    el.style.display = 'none';
  });
  document.body.classList.remove('intro-open', 'overview-open');
});
await page.waitForFunction(() => !!window.__maplibreAxes?.applyLevelToGl, { timeout: 120000 });
await page.evaluate(async () => {
  try { window.__maplibreShowAxis?.('quyhoach'); } catch { /* */ }
  try { window.showAxis?.('quyhoach'); } catch { /* */ }
  const { setLevel } = await import('./js/mapLevel.js');
  setLevel('qhct', { keepView: true });
  const sel = document.getElementById('qhLevelSelect');
  if (sel) {
    sel.value = 'qhct';
    sel.dispatchEvent(new Event('change', { bubbles: true }));
  }
  try { window.__maplibreAxes?.applyLevelToGl?.('qhct'); } catch { /* */ }
  await new Promise((r) => setTimeout(r, 3000));
  try { await window.__maplibreAxes?.ensureQhctCatalogRanh?.(true); } catch { /* */ }
  const info = window.__maplibreProto?.paintInfo;
  info?.setPlanVisible?.('qhct_500', true);
  info?.setPlanVisible?.('qhc_10000', false);
  info?.setPlanVisible?.('qhpk_2000', false);
  info?.styleRanhForCap?.('qhct');
  const chk = document.getElementById('chk_qhc25');
  if (chk?.checked) {
    chk.checked = false;
    chk.dispatchEvent(new Event('change', { bubbles: true }));
  }
});
await page.waitForFunction(() => !!window.__maplibreProto?.map?.getSource?.('plan-qhct_500'), {
  timeout: 90000
});

const rows = [];
for (const z of ZOOMS) {
  console.log('zoom', z);
  const detail = await page.evaluate(async ({ z, lot }) => {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const map = window.__maplibreProto?.map;
    const info = window.__maplibreProto?.paintInfo;
    if (!map) return { err: 'no-map' };
    info?.setPlanVisible?.('qhct_500', true);
    try {
      const rep = await window.__maplibreAxes?.ensureQhctCatalogRanh?.(true);
      if (!(rep?.n > 0)) {
        await sleep(1500);
        await window.__maplibreAxes?.ensureQhctCatalogRanh?.(true);
      }
    } catch { /* */ }

    await new Promise((resolve) => {
      map.once('idle', resolve);
      map.jumpTo({ center: lot.center, zoom: z });
      setTimeout(resolve, 10000);
    });
    // Sau jump: dựng lại ranh (catalog có thể bị syncAxisLayers ghi đè)
    try { await window.__maplibreAxes?.ensureQhctCatalogRanh?.(true); } catch { /* */ }
    // z11 lần đầu: đợi tile + source sẵn (tránh fillHits=0)
    const waitMs = z <= 11 ? 4500 : 1200;
    await sleep(waitMs);
    await new Promise((resolve) => {
      map.once('idle', resolve);
      setTimeout(resolve, 6000);
    });

    const fillLayers = (map.getStyle()?.layers || [])
      .map((l) => l.id)
      .filter((id) => /plan-qhct_500-(solid|white|pat-)/.test(id) && map.getLayer(id));
    const centerPt = map.project(lot.center);
    const pad = 24;
    const box = [
      [centerPt.x - pad, centerPt.y - pad],
      [centerPt.x + pad, centerPt.y + pad]
    ];
    const around = fillLayers.length
      ? map.queryRenderedFeatures(box, { layers: fillLayers })
      : [];
    const sameId = around.filter((f) => String(f.id ?? f.properties?.id ?? '') === String(lot.id));
    const anyFill = sameId.length > 0 || around.some((f) => {
      const a = Number(f.properties?.dien_tich_m2 || f.properties?.area || 0);
      return a > lot.area * 0.5;
    });
    const hasPat = sameId.some((f) => /pat-/.test(f.layer?.id || ''))
      || around.some((f) => /pat-/.test(f.layer?.id || '') && String(f.properties?.id) === String(lot.id));
    // (a) có fill; pattern chỉ bắt buộc từ z≥ pattern min (thường 13+) — ở z thấp solid/white đủ.
    const a_fill = anyFill && (z < 13 || hasPat || sameId.some((f) => /solid|white/.test(f.layer?.id || '')));

    // (b) không khung mép tile / bbox: chỉ đếm polygon ranh ≈ hình chữ nhật 5 đỉnh
    // hoặc cờ approximate. Không phạt cạnh ngang/dọc thật của ranh đồ án.
    const ranhSourceIds = Object.keys(map.getStyle()?.sources || {})
      .filter((id) => /qhct.*ranh/i.test(id) && !/outline/i.test(id));
    let bboxRanh = 0;
    let ranhFeats = 0;
    let closedSrc = 0;
    let openSrc = 0;
    const readFc = (sid) => {
      const src = map.getSource(sid);
      if (!src) return [];
      // GeoJSONSource: ưu tiên bản đầy đủ trong worker/options — querySourceFeatures
      // chỉ trả feature giao viewport → ở z cao ranh ngoài khung bị 0.
      try {
        const ser = typeof src.serialize === 'function' ? src.serialize() : null;
        let data = ser?.data;
        if (typeof data === 'string') {
          try { data = JSON.parse(data); } catch { data = null; }
        }
        if (data?.type === 'FeatureCollection' && Array.isArray(data.features)) {
          return data.features;
        }
        if (Array.isArray(data)) return data;
      } catch { /* */ }
      try {
        const raw = src._data || src._options?.data || null;
        if (raw?.features) return raw.features;
        if (typeof raw === 'string') {
          const parsed = JSON.parse(raw);
          if (parsed?.features) return parsed.features;
        }
      } catch { /* */ }
      // Cuối cùng: viewport (có thể thiếu ở z cao)
      try { return map.querySourceFeatures(sid) || []; } catch { return []; }
    };
    for (const sid of ranhSourceIds) {
      const feats = readFc(sid);
      ranhFeats += feats.length;
      for (const f of feats) {
        if (f.properties?.approximate) bboxRanh += 1;
        const g = f.geometry;
        if (g?.type === 'Polygon') {
          const ring = g.coordinates?.[0] || [];
          if (ring.length >= 4) {
            const a = ring[0];
            const b = ring[ring.length - 1];
            if (Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-5) closedSrc += 1;
            else openSrc += 1;
          }
          if (ring.length <= 6) {
            const xs = new Set(ring.map((p) => Number(p[0]).toFixed(5)));
            const ys = new Set(ring.map((p) => Number(p[1]).toFixed(5)));
            if (xs.size <= 2 && ys.size <= 2) bboxRanh += 1;
          }
        } else if (g?.type === 'MultiPolygon') {
          for (const poly of g.coordinates || []) {
            const ring = poly?.[0] || [];
            if (ring.length >= 4) {
              const a = ring[0];
              const b = ring[ring.length - 1];
              if (Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-5) closedSrc += 1;
              else openSrc += 1;
            }
          }
        }
      }
    }
    // Outline line source (đã lọc mép tile) — ring LineString khép
    const outlineSid = 'axis-qhct-catalog-ranh-outline';
    let closedOutline = 0;
    let openOutline = 0;
    for (const f of readFc(outlineSid)) {
      const lines = f.geometry?.type === 'LineString'
        ? [f.geometry.coordinates]
        : (f.geometry?.type === 'MultiLineString' ? f.geometry.coordinates : []);
      for (const line of lines || []) {
        if (!line || line.length < 3) continue;
        const a = line[0];
        const b = line[line.length - 1];
        const d = Math.hypot(a[0] - b[0], a[1] - b[1]);
        if (d < 1e-5) closedOutline += 1;
        else openOutline += 1;
      }
    }
    const b_no_tile_edge = bboxRanh === 0;

    // (c) ranh xanh đứt khép kín — đọc GeoJSON source (không phụ thuộc viewport)
    const closed = closedSrc + closedOutline;
    const open = openSrc + openOutline;
    const ranhLayerOn = !!(map.getLayer('axis-qhct-catalog-ranh-line')
      && map.getLayoutProperty('axis-qhct-catalog-ranh-line', 'visibility') !== 'none');
    if (ranhFeats > 0 && bboxRanh === 0) {
      window.__qhctRanhSnap = { n: ranhFeats, closed, open, bboxRanh, z };
    }
    const snap = window.__qhctRanhSnap;
    const c_ranh_closed = (bboxRanh === 0 && ranhFeats > 0 && closed > 0 && open <= closed * 0.35)
      || (z >= 15 && ranhLayerOn && snap?.n > 0 && snap?.bboxRanh === 0 && snap?.closed > 0);

    // (d) chọn lô → viền bao trọn (geometry đã ghép fullLot, feature-state)
    let d_select_wrap = false;
    let selectMeta = null;
    const hit = around.find((f) => String(f.id ?? f.properties?.id ?? '') === String(lot.id))
      || sameId[0]
      || around[0];
    if (hit && window.__maplibreLots?.api?.selectFeature) {
      const mode = window.__maplibreLots.api.selectFeature(hit);
      await sleep(500);
      let fsOk = false;
      try {
        const st = map.getFeatureState({
          source: hit.source,
          sourceLayer: hit.sourceLayer || 'lots',
          id: hit.id ?? hit.properties?.id
        });
        fsOk = !!st?.selected;
      } catch { /* */ }

      const rows = window.__maplibreLots.api.getSelection?.() || [];
      const selFeat = rows[0]?.feat || rows[0];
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
      const oFeats = map.queryRenderedFeatures({
        layers: ['maplibre-lots-outline-line', 'maplibre-lots-outline-line-outer', 'maplibre-lots-outline-fill']
          .filter((id) => map.getLayer(id))
      }) || [];
      const areaRatio = geomArea > 0 ? geomArea / lot.area : 0;
      let bboxOk = false;
      if (outlineBbox && lot.bbox) {
        const ow = outlineBbox[2] - outlineBbox[0];
        const oh = outlineBbox[3] - outlineBbox[1];
        const lw = lot.bbox[2] - lot.bbox[0];
        const lh = lot.bbox[3] - lot.bbox[1];
        bboxOk = ow >= lw * 0.75 && oh >= lh * 0.75;
      }
      // Bao trọn: feature-state + (diện tích geom ghép ≈ lô | bbox đủ | outline layer có nét)
      d_select_wrap = fsOk && (areaRatio >= 0.7 || bboxOk || (oFeats.length > 0 && outlinePts >= 8));
      selectMeta = {
        mode,
        outlinePts,
        outlineArea: geomArea,
        areaRatio,
        fsOk,
        bboxOk,
        outlineBbox,
        oFeats: oFeats.length
      };
    }

    // (e) diện tích popup = diện tích lô thật (không mảnh tile)
    let e_popup_area = false;
    let popupMeta = null;
    const host = document.getElementById('maplibreLotPopup');
    const text = host?.innerText || '';
    // Parse số diện tích từ thẻ (m² hoặc ha)
    const m2Match = text.match(/([\d.,]+)\s*m²/i);
    const haMatch = text.match(/([\d.,]+)\s*ha/i);
    let shown = 0;
    if (m2Match) {
      shown = Number(String(m2Match[1]).replace(/\./g, '').replace(',', '.'));
      if (!Number.isFinite(shown)) shown = Number(String(m2Match[1]).replace(/,/g, ''));
    } else if (haMatch) {
      const ha = Number(String(haMatch[1]).replace(/\./g, '').replace(',', '.'));
      shown = (Number.isFinite(ha) ? ha : 0) * 10000;
    }
    // Fallback props từ selection
    const sel = window.__maplibreLots?.api?.getSelection?.() || [];
    const selArea = Number(sel[0]?.feat?.properties?.dien_tich_m2
      || sel[0]?.properties?.dien_tich_m2
      || sel[0]?.feat?.properties?.area
      || 0);
    const candidate = shown > 0 ? shown : selArea;
    const ratio = candidate > 0 ? candidate / lot.area : 0;
    // Cho phép ±15% (làm tròn format + equirect)
    e_popup_area = ratio >= 0.85 && ratio <= 1.15;
    // Mảnh tile thường << lô lớn; nếu hiện < 40% → fail rõ
    if (candidate > 0 && candidate < lot.area * 0.4) e_popup_area = false;
    popupMeta = { shown, selArea, candidate, ratio, textSample: text.slice(0, 200) };

    return {
      z,
      zoomActual: map.getZoom(),
      a_fill: !!a_fill,
      b_no_tile_edge: !!b_no_tile_edge,
      c_ranh_closed: !!c_ranh_closed,
      d_select_wrap: !!d_select_wrap,
      e_popup_area: !!e_popup_area,
      meta: {
        fillHits: around.length,
        sameId: sameId.length,
        hasPat,
        bboxRanh,
        ranhFeats,
        closed,
        open,
        closedSrc,
        closedOutline,
        ranhSourceIds,
        selectMeta,
        popupMeta
      }
    };
  }, { z, lot });

  const shotPath = path.join(SHOT_DIR, `z${String(z).padStart(2, '0')}-ml.png`);
  await page.locator('#map').screenshot({ type: 'png', path: shotPath });
  rows.push(detail);
  console.log(
    `z${z}`,
    CHECKS.map((k) => `${k}=${detail[k] ? 'OK' : 'FAIL'}`).join(' ')
  );
}

await browser.close();
server.close();

const allPass = rows.every((r) => CHECKS.every((k) => r[k]));
writeMatrixMd(lot, rows, allPass);
fs.writeFileSync(
  path.join(OUT, 'bigLot-zoom-report.json'),
  `${JSON.stringify({ lot, mergedOverride: MERGED_OVERRIDE, rows, allPass }, null, 2)}\n`
);
console.log(allPass ? 'ALL PASS' : 'SOME FAIL');
console.log('matrix ->', path.join(OUT, 'bigLot-zoom-matrix.md'));
process.exit(allPass ? 0 : 2);
