// Chẩn đoán symbology MapLibre: id, fallback %, mẫu resolve, ảnh đã đăng ký.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pub = path.join(root, 'public');
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json',
  '.pbf': 'application/x-protobuf', '.pmtiles': 'application/octet-stream',
  '.png': 'image/png', '.svg': 'image/svg+xml'
};

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1');
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/gcs/')) {
    res.writeHead(200, { 'content-type': 'application/json' }); res.end('{}'); return;
  }
  let rel = decodeURIComponent(url.pathname);
  if (rel.endsWith('/')) rel += 'index.html';
  const file = path.normalize(path.join(pub, rel));
  if (!file.startsWith(pub) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    res.writeHead(404); res.end('nf'); return;
  }
  const range = req.headers.range;
  const stat = fs.statSync(file);
  const type = TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream';
  if (range && /\.pmtiles$/i.test(file)) {
    const m = /^bytes=(\d+)-(\d*)$/i.exec(range);
    if (m) {
      const start = Number(m[1]);
      const end = m[2] ? Number(m[2]) : Math.min(stat.size - 1, start + 65535);
      res.writeHead(206, {
        'content-type': type, 'content-length': String(end - start + 1),
        'content-range': `bytes ${start}-${end}/${stat.size}`, 'accept-ranges': 'bytes'
      });
      fs.createReadStream(file, { start, end }).pipe(res);
      return;
    }
  }
  res.writeHead(200, { 'content-type': type, 'content-length': String(stat.size), 'accept-ranges': 'bytes' });
  fs.createReadStream(file).pipe(res);
});

await new Promise((r) => server.listen(0, '127.0.0.1', r));
const port = server.address().port;
const { chromium } = await import('playwright-core');
const browser = await chromium.launch({
  headless: true,
  args: ['--use-gl=angle', '--enable-webgl', '--ignore-gpu-blocklist']
});
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
let errN = 0;
page.on('console', (m) => {
  if (m.type() === 'error') {
    errN += 1;
    if (errN <= 3) console.log('[console]', m.text().slice(0, 200));
  }
});
page.on('pageerror', (e) => { if (errN < 5) console.log('[pageerror]', e.message); errN += 1; });
await page.addInitScript(() => {
  try { navigator.serviceWorker.getRegistrations().then((rs) => rs.forEach((r) => r.unregister())); } catch {}
});
await page.goto(`http://127.0.0.1:${port}/?engine=maplibre`, { waitUntil: 'load', timeout: 120000 });
await page.waitForFunction(() => window.__maplibreProto?.map, null, { timeout: 90000 });
await page.waitForTimeout(2500);

const diag = await page.evaluate(async () => {
  const map = window.__maplibreProto.map;
  const paintInfo = window.__maplibreProto.paintInfo;
  paintInfo?.resync?.();
  map.jumpTo({ center: [107.5865, 16.4625], zoom: 14 });
  await new Promise((r) => map.once('idle', r));
  paintInfo?.resync?.();
  await new Promise((r) => setTimeout(r, 500));

  const sources = Object.keys(map.getStyle().sources || {}).filter((s) => s.startsWith('plan-'));
  const sampleProps = [];
  let withId = 0;
  let withoutId = 0;
  let fsOk = 0;
  for (const sid of sources) {
    let feats = [];
    try { feats = map.querySourceFeatures(sid, { sourceLayer: 'lots' }); } catch { continue; }
    for (const f of feats.slice(0, 30)) {
      const id = f.id ?? f.properties?.i;
      if (id == null) withoutId += 1;
      else withId += 1;
      if (sampleProps.length < 25) {
        const st = id != null ? map.getFeatureState({ source: sid, sourceLayer: 'lots', id }) : null;
        sampleProps.push({
          sid,
          id,
          idType: typeof id,
          l: f.properties?.l,
          n: f.properties?.n,
          s: f.properties?.s,
          c: f.properties?.c,
          state: st
        });
        if (st && st.fill && st.fill !== '#94a3b8') fsOk += 1;
      }
    }
  }

  map.jumpTo({ center: [107.5865, 16.4625], zoom: 17 });
  await new Promise((r) => map.once('idle', r));
  paintInfo?.resync?.();
  await new Promise((r) => setTimeout(r, 800));

  const images = paintInfo?.registered || [];
  const hasImages = images.slice(0, 5).map((k) => ({
    key: k,
    id: `tt16-${k}`,
    has: map.hasImage(`tt16-${k}`)
  }));

  const layers = (paintInfo?.layerIds || []).filter((id) => /-(solid|white|pattern)$/.test(id));
  const rendered = map.queryRenderedFeatures({ layers: layers.filter((id) => map.getLayer(id)) });
  const patternLayerPaint = layers.find((id) => id.endsWith('-pattern'));
  let patternPaint = null;
  try {
    patternPaint = patternLayerPaint ? {
      pattern: map.getPaintProperty(patternLayerPaint, 'fill-pattern'),
      opacity: map.getPaintProperty(patternLayerPaint, 'fill-opacity')
    } : null;
  } catch (e) {
    patternPaint = { err: String(e) };
  }

  return {
    registered: images.length,
    missing: paintInfo?.missingPatterns || [],
    withId,
    withoutId,
    fsOkSample: fsOk,
    sampleProps,
    hasImages,
    symbology: window.__maplibreSymbology || null,
    viewport: window.__maplibreViewportSymbology || null,
    renderedCount: rendered.length,
    patternPaint,
    zoom: map.getZoom()
  };
});

console.log(JSON.stringify(diag, null, 2));
await browser.close();
server.close();
