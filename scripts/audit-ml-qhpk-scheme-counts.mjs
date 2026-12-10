#!/usr/bin/env node
/**
 * Đếm lô MapLibre (queryRenderedFeatures / querySourceFeatures) theo bbox từng đồ án
 * trong QHPK_TILE_INDEX — in tóm tắt đồ án =0 hoặc lệch nhiều vs Leaflet pilot (uniqueLots).
 *
 *   node scripts/audit-ml-qhpk-scheme-counts.mjs
 *   QUICK=1 — chỉ 7 slug QHCT trong index
 */
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { PMTiles } from 'pmtiles';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pub = path.join(root, 'public');
const require = createRequire(import.meta.url);
const { VectorTile } = require('@mapbox/vector-tile');
const Pbf = require('pbf').default || require('pbf');

const idx = JSON.parse(
  fs.readFileSync(path.join(pub, 'js/qhpkTileIndex.js'), 'utf8')
    .match(/export const QHPK_TILE_INDEX = (\[[\s\S]*?\]);/)[1]
);
const rows = process.env.QUICK === '1'
  ? idx.filter((r) => String(r.slug).startsWith('qhct-'))
  : idx;

async function leafletUnique(slug) {
  const candidates = [
    path.join(pub, 'data/qhpk-pilot', `${slug}.pmtiles`),
    path.join(pub, 'data/qhct-tiles', `${slug}.pmtiles`),
    path.join(pub, 'data/qhc10-tiles', `${slug}.pmtiles`)
  ];
  const file = candidates.find((f) => fs.existsSync(f));
  if (!file) return { leafletN: null, file: null };
  const fd = fs.openSync(file, 'r');
  try {
    const archive = new PMTiles({
      getKey: () => file,
      getBytes: async (offset, length) => {
        const buf = Buffer.alloc(length);
        fs.readSync(fd, buf, 0, length, Number(offset));
        return { data: buf.buffer.slice(buf.byteOffset, buf.byteOffset + length) };
      }
    });
    const h = await archive.getHeader();
    const z = h.maxZoom;
    const lon2x = (lon) => Math.floor(((lon + 180) / 360) * 2 ** z);
    const lat2y = (lat) => {
      const r = (lat * Math.PI) / 180;
      return Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * 2 ** z);
    };
    const ids = new Set();
    for (let x = lon2x(h.minLon); x <= lon2x(h.maxLon); x += 1) {
      for (let y = lat2y(h.maxLat); y <= lat2y(h.minLat); y += 1) {
        const t = await archive.getZxy(z, x, y);
        if (!t?.data) continue;
        const layers = new VectorTile(new Pbf(new Uint8Array(t.data))).layers;
        const layer = layers.lots || layers[Object.keys(layers)[0]];
        if (!layer) continue;
        for (let i = 0; i < layer.length; i += 1) {
          const p = layer.feature(i).properties || {};
          ids.add(String(p.i ?? p.id ?? `${x}-${y}-${i}`));
        }
      }
    }
    return { leafletN: ids.size, file: path.relative(root, file) };
  } finally {
    fs.closeSync(fd);
  }
}

const leafletStats = {};
for (const r of rows) {
  leafletStats[r.slug] = await leafletUnique(r.slug);
}

const UPSTREAM = process.env.GCS_UPSTREAM || 'https://qh-hue.donghoangsxd.workers.dev';
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1');
  if (url.pathname.startsWith('/api/')) {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end('{}');
    return;
  }
  if (url.pathname.startsWith('/gcs/')) {
    try {
      const headers = {};
      if (req.headers.range) headers.Range = req.headers.range;
      headers.Origin = UPSTREAM;
      const up = await fetch(`${UPSTREAM}${url.pathname}${url.search}`, { headers });
      const out = {};
      for (const k of ['content-type', 'content-range', 'content-length']) {
        const v = up.headers.get(k);
        if (v) out[k] = v;
      }
      res.writeHead(up.status, out);
      res.end(Buffer.from(await up.arrayBuffer()));
    } catch (e) {
      res.writeHead(502);
      res.end(String(e));
    }
    return;
  }
  let rel = decodeURIComponent(url.pathname);
  if (rel.endsWith('/')) rel += 'index.html';
  const file = path.normalize(path.join(pub, rel));
  if (!file.startsWith(pub) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    res.writeHead(404);
    res.end('nf');
    return;
  }
  const ext = path.extname(file).toLowerCase();
  const type = ext === '.js' || ext === '.mjs' ? 'text/javascript; charset=utf-8'
    : ext === '.css' ? 'text/css; charset=utf-8'
      : ext === '.html' ? 'text/html; charset=utf-8'
        : ext === '.json' ? 'application/json'
          : 'application/octet-stream';
  const stat = fs.statSync(file);
  const range = req.headers.range;
  if (range && /\.pmtiles$/i.test(file)) {
    const m = /^bytes=(\d+)-(\d*)$/i.exec(range);
    if (m) {
      const start = Number(m[1]);
      const end = m[2] ? Number(m[2]) : Math.min(stat.size - 1, start + 65535);
      const buf = Buffer.alloc(end - start + 1);
      const fd = fs.openSync(file, 'r');
      fs.readSync(fd, buf, 0, buf.length, start);
      fs.closeSync(fd);
      res.writeHead(206, {
        'content-type': type,
        'content-length': String(buf.length),
        'content-range': `bytes ${start}-${end}/${stat.size}`,
        'accept-ranges': 'bytes'
      });
      res.end(buf);
      return;
    }
  }
  res.writeHead(200, { 'content-type': type });
  fs.createReadStream(file).pipe(res);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;

function findChrome() {
  const local = process.env.LOCALAPPDATA || '';
  for (const c of [
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    path.join(local, 'ms-playwright', 'chromium-1255', 'chrome-win64', 'chrome.exe'),
    path.join(local, 'ms-playwright', 'chromium-1148', 'chrome-win', 'chrome.exe')
  ]) {
    if (fs.existsSync(c)) return c;
  }
  return null;
}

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
  document.querySelectorAll('.ov-root,#overviewPanel,#introOverlay').forEach((el) => {
    el.hidden = true; el.style.display = 'none';
  });
  try { window.__maplibreShowAxis?.('quyhoach'); } catch { /* */ }
  const sel = document.getElementById('qhLevelSelect');
  if (sel) { sel.value = 'qhpk'; sel.dispatchEvent(new Event('change', { bubbles: true })); }
  try { window.__maplibreAxes?.applyLevelToGl?.('qhpk'); } catch { /* */ }
});
await page.waitForTimeout(2000);

const results = [];
for (const r of rows) {
  const ml = await page.evaluate(async ({ slug, bbox }) => {
    const map = window.__maplibreProto?.map;
    const info = window.__maplibreProto?.paintInfo;
    if (!map) return { rendered: -1, source: -1 };
    info?.setPlanVisible?.('qhpk_2000', true);
    info?.setPlanVisible?.('qhct_500', true);
    const [w, s, e, n] = bbox;
    await new Promise((resolve) => {
      map.once('idle', resolve);
      map.fitBounds([[w, s], [e, n]], { padding: 40, maxZoom: 16, duration: 0 });
      setTimeout(resolve, 5000);
    });
    if (map.getZoom() < 14.2) {
      map.jumpTo({ center: map.getCenter(), zoom: 14.5 });
      await new Promise((resolve) => {
        map.once('idle', resolve);
        setTimeout(resolve, 4000);
      });
    }
    await new Promise((x) => setTimeout(x, 800));
    const layers = (map.getStyle()?.layers || []).map((l) => l.id)
      .filter((id) => /plan-qh(ct_500|pk_2000)-(solid|white|pat-)/.test(id));
    const ids = new Set();
    for (const f of map.queryRenderedFeatures({ layers })) {
      const ma = f.properties?.ma_do_an || f.properties?.s || '';
      if (ma !== slug) continue;
      ids.add(String(f.properties?.id || f.id));
    }
    let source = 0;
    const srcIds = new Set();
    for (const sid of ['plan-qhct_500', 'plan-qhpk_2000']) {
      if (!map.getSource(sid)) continue;
      for (const f of map.querySourceFeatures(sid, { sourceLayer: 'lots' }) || []) {
        const ma = f.properties?.ma_do_an || f.properties?.s || '';
        if (ma !== slug) continue;
        if (f.properties?.bi_thay_the === true) continue;
        const id = String(f.properties?.id || f.id);
        if (srcIds.has(id)) continue;
        srcIds.add(id);
        source += 1;
      }
    }
    return { rendered: ids.size, source };
  }, { slug: r.slug, bbox: r.bbox });
  const leaf = leafletStats[r.slug] || {};
  const leafletN = leaf.leafletN;
  const ratio = leafletN > 0 ? (ml.rendered / leafletN) : null;
  const flag = ml.rendered === 0 || (ratio != null && ratio < 0.25)
    ? (ml.rendered === 0 ? 'ZERO' : 'LOW')
    : 'ok';
  results.push({
    slug: r.slug,
    name: r.name,
    leafletN,
    mlRendered: ml.rendered,
    mlSourceVisible: ml.source,
    flag
  });
  if (flag !== 'ok') console.log(flag, r.slug, 'L=', leafletN, 'ML=', ml.rendered, 'src=', ml.source);
}

const summary = {
  total: results.length,
  zero: results.filter((x) => x.flag === 'ZERO').map((x) => x.slug),
  low: results.filter((x) => x.flag === 'LOW').map((x) => x.slug),
  ok: results.filter((x) => x.flag === 'ok').length
};
console.log(JSON.stringify(summary, null, 2));
const outPath = path.join(root, 'docs/screenshots/ml-qhct-missing/audit-scheme-counts.json');
fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, JSON.stringify({ summary, results }, null, 2));
console.log('wrote', outPath);

await browser.close();
server.close();
