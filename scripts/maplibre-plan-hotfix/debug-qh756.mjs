#!/usr/bin/env node
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const mime = (p) => {
  if (p.endsWith('.js')) return 'text/javascript';
  if (p.endsWith('.html')) return 'text/html';
  if (p.endsWith('.json')) return 'application/json';
  if (p.endsWith('.css')) return 'text/css';
  return 'application/octet-stream';
};

const server = http.createServer((req, res) => {
  const u = new URL(req.url || '/', 'http://127.0.0.1');
  if (u.pathname.startsWith('/api')) {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end('{}');
    return;
  }
  if (u.pathname.startsWith('/gcs/maplibre/')) {
    const headers = {};
    if (req.headers.range) headers.range = req.headers.range;
    fetch(`https://qh-hue.donghoangsxd.workers.dev${u.pathname}${u.search}`, { headers })
      .then(async (r) => {
        const b = Buffer.from(await r.arrayBuffer());
        const out = { 'content-type': r.headers.get('content-type') || 'application/octet-stream' };
        if (r.headers.get('content-range')) out['content-range'] = r.headers.get('content-range');
        res.writeHead(r.status, out);
        res.end(b);
      })
      .catch(() => { res.writeHead(502); res.end(); });
    return;
  }
  let rel = u.pathname === '/' ? 'public/index.html' : path.join('public', u.pathname.replace(/^\//, ''));
  rel = path.normalize(rel).replace(/^(\.\.[/\\])+/, '');
  const file = path.join(root, rel);
  fs.readFile(file, (err, buf) => {
    if (err) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'content-type': mime(file) });
    res.end(buf);
  });
});

await new Promise((r) => server.listen(0, '127.0.0.1', r));
const port = server.address().port;
const { launchBrowser } = await import(pathToFileURL(path.join(root, 'tests/parity/lib/browser.mjs')).href);
const browser = await launchBrowser({
  args: ['--use-gl=angle', '--enable-webgl', '--ignore-gpu-blocklist']
});
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
const cons = [];
page.on('pageerror', (e) => cons.push(['pageerror', e.message]));
page.on('console', (m) => {
  const t = m.text();
  if (m.type() === 'error' || /qh756|maplibre-axes|schemeBridge|QH756/i.test(t)) {
    cons.push([m.type(), t]);
  }
});
await page.addInitScript(() => {
  try { localStorage.setItem('qhhue_intro_off', '1'); } catch { /* */ }
});
await page.goto(`http://127.0.0.1:${port}/?engine=maplibre`, {
  waitUntil: 'domcontentloaded',
  timeout: 120000
});
await page.waitForFunction(
  () => !!window.__maplibreProto?.map && !!window.__maplibreAxes,
  null,
  { timeout: 120000 }
);
await page.waitForTimeout(1500);
const r = await page.evaluate(async () => {
  let rep = null;
  let err = null;
  try {
    rep = await window.__maplibreAxes.syncAxisLayers('quyhoach', { level: 'qh756' });
  } catch (e) {
    err = String(e?.message || e);
  }
  await new Promise((resolve) => setTimeout(resolve, 4000));
  const map = window.__maplibreProto.map;
  const hasSrc = !!map.getSource('axis-qh756-sdd');
  const hasFill = !!map.getLayer('axis-qh756-sdd-fill');
  let vis = null;
  let n = 0;
  let qErr = null;
  try { vis = hasFill ? map.getLayoutProperty('axis-qh756-sdd-fill', 'visibility') : null; } catch (e) { qErr = String(e); }
  try {
    const c = map.getCanvas();
    const layers = ['axis-qh756-sdd-fill', 'axis-qh756-sdd-line'].filter((id) => map.getLayer(id));
    n = layers.length ? map.queryRenderedFeatures([[0, 0], [c.width, c.height]], { layers }).length : 0;
  } catch (e) { qErr = String(e); }
  let srcN = 0;
  let sample = null;
  let paintColor = null;
  try {
    const feats = map.querySourceFeatures('axis-qh756-sdd') || [];
    srcN = feats.length;
    sample = feats[0] ? {
      props: feats[0].properties,
      geom: feats[0].geometry?.type
    } : null;
  } catch (e) { qErr = String(e); }
  try { paintColor = map.getPaintProperty('axis-qh756-sdd-fill', 'fill-color'); } catch { /* */ }
  // Bay sát nội thành Huế rồi đếm lại
  map.jumpTo({ center: [107.59, 16.46], zoom: 11 });
  await new Promise((resolve) => {
    const t = setTimeout(resolve, 3000);
    try { map.once('idle', () => { clearTimeout(t); resolve(); }); } catch { clearTimeout(t); resolve(); }
  });
  let n2 = 0;
  try {
    const c = map.getCanvas();
    const layers = ['axis-qh756-sdd-fill', 'axis-qh756-sdd-line'].filter((id) => map.getLayer(id));
    n2 = layers.length ? map.queryRenderedFeatures([[0, 0], [c.width, c.height]], { layers }).length : 0;
  } catch { /* */ }
  return {
    err,
    rep,
    hasSrc,
    hasFill,
    vis,
    n,
    n2,
    srcN,
    sample,
    paintColor,
    qErr,
    zoom: map.getZoom(),
    center: map.getCenter(),
    layerIds: (map.getStyle()?.layers || []).map((l) => l.id).filter((id) => /qh756|qhc25|plan-/.test(id))
  };
});
console.log(JSON.stringify({ r, cons }, null, 2));
await browser.close();
server.close();
