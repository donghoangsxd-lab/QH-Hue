#!/usr/bin/env node
/**
 * Hotfix: QHCT pilot trong QHPK_TILE_INDEX phải hiện trên MapLibre ở cấp QHPK.
 * Unit luôn chạy; Playwright (đếm lô render) khi không UNIT_ONLY=1.
 *
 *   node scripts/test-ml-qhct-in-qhpk.mjs
 *   UNIT_ONLY=1 node scripts/test-ml-qhct-in-qhpk.mjs
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pub = path.join(root, 'public');
const require = createRequire(import.meta.url);

const PILOT_QHCT = [
  'qhct-dan-nam-giao-va-vung-phu-can-a07164ce',
  'qhct-xay-dung-khu-vuc-huong-long-af939c14',
  'qhct-qh-chi-tiet-xd-khu-vuc-doi-vong-canh-va-vung-phu-can-7118ac5a'
];

{
  const catalog = fs.readFileSync(path.join(pub, 'js/maplibre/planCatalog.js'), 'utf8');
  assert.match(catalog, /sourceSlugForScheme/, 'planCatalog có sourceSlugForScheme');
  assert.match(catalog, /sourcesForLevel/, 'planCatalog có sourcesForLevel');
  assert.match(catalog, /qhpkPilotBridgePlans/, 'planCatalog bridge qhpk-pilot cho QHCT pilot');
  assert.match(catalog, /level === 'qhpk'.*hasQhpkPilotTile|hasQhpkPilotTile\(s\)/, 'QHPK: qhct-* → slug bridge');
  assert.match(catalog, /needed\.add\('qhct_500'\)/, 'QHPK sourcesForLevel kèm qhct_500 (handoff z≥14)');
  assert.match(catalog, /minzoom:\s*13/, 'bridge pilot minzoom 13 (z10–12 dùng qhpk_2000)');
  assert.match(catalog, /maxzoom:\s*14/, 'bridge pilot maxzoom 14 (exclusive → chỉ z13)');
  assert.match(
    fs.readFileSync(path.join(pub, 'js/maplibre/symbology.js'), 'utf8'),
    /id === ''/,
    'symbology bỏ qua promoteId i rỗng'
  );
  assert.match(
    fs.readFileSync(path.join(pub, 'js/maplibre/planning.js'), 'utf8'),
    /pilotBridge/,
    'planning lọc i rỗng trên bridge'
  );
  assert.match(catalog, /qhct_500/, 'QHCT cấp UI vẫn qhct_500');

  const axes = fs.readFileSync(path.join(pub, 'js/maplibre/axesUi.js'), 'utf8');
  assert.match(axes, /sourcesForLevel/, 'axesUi bật nguồn theo sourcesForLevel');
  assert.match(axes, /setSchemeAllowlist/, 'axesUi allowlist khi QHPK');
  assert.match(axes, /pilotBridge/, 'axesUi bật/tắt bridge pilot');

  const axisLayers = fs.readFileSync(path.join(pub, 'js/maplibre/axisLayers.js'), 'utf8');
  assert.match(axisLayers, /sourcesForLevel\('qhpk'\)/, 'axisLayers QHPK bật bridge/companion');
  assert.match(axisLayers, /setSchemeAllowlist/, 'axisLayers allowlist QHPK');
  assert.match(axisLayers, /pilotBridge/, 'axisLayers bật bridge pilot');

  const planning = fs.readFileSync(path.join(pub, 'js/maplibre/planning.js'), 'utf8');
  assert.match(planning, /setSchemeAllowlist/, 'planning API setSchemeAllowlist');
  assert.match(planning, /sourceMaxZoom/, 'planning tôn trọng plan.sourceMaxZoom (bridge overzoom)');
  assert.match(
    fs.readFileSync(path.join(pub, 'js/qhpkTileIndex.js'), 'utf8'),
    /qhpk-khu-vuc-thuy-thanh-54461ad5/,
    'QHPK Thủy Thanh trong QHPK_TILE_INDEX (allowlist MapLibre)'
  );

  const manifest = fs.readFileSync(path.join(pub, 'js/maplibre/manifestPlans.js'), 'utf8');
  assert.match(manifest, /qhpkPilotBridgePlans/, 'manifestPlans gắn bridge plans');

  const gba = fs.readFileSync(path.join(pub, 'js/gbaVersion.js'), 'utf8');
  const shellM = gba.match(/SHELL_V\s*=\s*'([^']+)'/);
  assert.ok(shellM, 'gbaVersion.js phải có SHELL_V');
  assert.ok(
    fs.readFileSync(path.join(pub, 'index.html'), 'utf8').includes(shellM[1]),
    'index.html khớp SHELL_V'
  );
  assert.ok(
    fs.readFileSync(path.join(pub, 'sw.js'), 'utf8').includes(shellM[1]),
    'sw.js khớp SHELL_V'
  );

  // Không import ESM trình duyệt (phụ thuộc document); kiểm tra index + chuỗi nguồn.
  const idxTxt = fs.readFileSync(path.join(pub, 'js/qhpkTileIndex.js'), 'utf8');
  const idxMatch = idxTxt.match(/export const QHPK_TILE_INDEX = (\[[\s\S]*?\]);/);
  assert.ok(idxMatch, 'parse QHPK_TILE_INDEX');
  const idx = JSON.parse(idxMatch[1]);
  for (const slug of PILOT_QHCT) {
    assert.ok(idx.some((r) => r.slug === slug), `${slug} trong QHPK_TILE_INDEX`);
  }
  assert.match(catalog, /sourcesForLevel\([\s\S]*qhct_500|needed\.add\(row\.sourceSlug\)/);
  console.log('unit ml-qhct-in-qhpk ok', { pilots: PILOT_QHCT.length, qhpkIndex: idx.length });
}

if (process.env.UNIT_ONLY === '1') process.exit(0);

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.pbf': 'application/x-protobuf',
  '.pmtiles': 'application/octet-stream',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2'
};

const UPSTREAM = process.env.GCS_UPSTREAM || 'https://qh-hue.donghoangsxd.workers.dev';

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1');
  if (url.pathname.startsWith('/api/')) {
    res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    res.end('{}');
    return;
  }
  if (url.pathname.startsWith('/gcs/')) {
    try {
      const headers = {};
      if (req.headers.range) headers.Range = req.headers.range;
      if (req.headers.referer) headers.Referer = req.headers.referer;
      headers.Origin = UPSTREAM;
      const up = await fetch(`${UPSTREAM}${url.pathname}${url.search}`, { headers });
      const out = { 'cache-control': 'no-store' };
      const ct = up.headers.get('content-type');
      if (ct) out['content-type'] = ct;
      const cr = up.headers.get('content-range');
      if (cr) out['content-range'] = cr;
      const cl = up.headers.get('content-length');
      if (cl) out['content-length'] = cl;
      if (up.status === 206) out['accept-ranges'] = 'bytes';
      res.writeHead(up.status, out);
      res.end(Buffer.from(await up.arrayBuffer()));
    } catch (err) {
      res.writeHead(502);
      res.end(String(err));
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
  const type = TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream';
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
  res.writeHead(200, { 'content-type': type, 'content-length': String(stat.size) });
  fs.createReadStream(file).pipe(res);
});

await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;

function findChrome() {
  const local = process.env.LOCALAPPDATA || '';
  for (const c of [
    process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    path.join(local, 'ms-playwright', 'chromium-1255', 'chrome-win64', 'chrome.exe'),
    path.join(local, 'ms-playwright', 'chromium-1148', 'chrome-win', 'chrome.exe')
  ].filter(Boolean)) {
    if (fs.existsSync(c)) return c;
  }
  return null;
}

const { chromium } = require('playwright-core');
let browser;
try {
  browser = await chromium.launch({
    headless: true,
    executablePath: findChrome() || undefined,
    args: ['--use-gl=angle', '--enable-webgl', '--ignore-gpu-blocklist', '--no-sandbox']
  });
} catch (err) {
  // CI outlines: playwright cài package nhưng chưa tải chromium — unit đã xanh.
  console.warn('skip playwright launch:', err?.message || err);
  server.close();
  process.exit(0);
}

const idxTxt = fs.readFileSync(path.join(pub, 'js/qhpkTileIndex.js'), 'utf8');
const idx = JSON.parse(idxTxt.match(/export const QHPK_TILE_INDEX = (\[[\s\S]*?\]);/)[1]);
const bboxBySlug = Object.fromEntries(idx.map((r) => [r.slug, r.bbox]));

const context = await browser.newContext({
  viewport: { width: 1280, height: 800 },
  serviceWorkers: 'block'
});
const page = await context.newPage();
await page.goto(`${base}/?engine=maplibre&intro=0`, { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.waitForFunction(() => !!window.__maplibreProto?.map, { timeout: 180000 });
await page.evaluate(() => {
  try { localStorage.setItem('qhhue_intro_off', '1'); } catch { /* */ }
  document.querySelectorAll('.ov-root, #overviewPanel, #introOverlay, #whatsNewPanel').forEach((el) => {
    el.hidden = true;
    el.style.display = 'none';
  });
  document.body.classList.remove('intro-open', 'overview-open');
});

await page.waitForFunction(() => !!window.__maplibreAxes?.applyLevelToGl, { timeout: 120000 });
await page.evaluate(async () => {
  try { window.__maplibreShowAxis?.('quyhoach'); } catch { /* */ }
  try { window.showAxis?.('quyhoach'); } catch { /* */ }
  const sel = document.getElementById('qhLevelSelect');
  if (sel) {
    sel.value = 'qhpk';
    sel.dispatchEvent(new Event('change', { bubbles: true }));
  }
  try { window.__maplibreAxes?.applyLevelToGl?.('qhpk'); } catch { /* */ }
  // Chờ syncAxisLayers (waitIdle ~2s) xong rồi bật lại companion.
  await new Promise((r) => setTimeout(r, 3500));
  try { window.__maplibreAxes?.applyLevelToGl?.('qhpk'); } catch { /* */ }
  const info = window.__maplibreProto?.paintInfo;
  info?.setPlanVisible?.('qhpk_2000', true);
  for (const slug of [
    'qhct-dan-nam-giao-va-vung-phu-can-a07164ce',
    'qhct-xay-dung-khu-vuc-huong-long-af939c14',
    'qhct-qh-chi-tiet-xd-khu-vuc-doi-vong-canh-va-vung-phu-can-7118ac5a'
  ]) {
    info?.setPlanVisible?.(slug, true);
  }
});
await page.waitForFunction(() => {
  const map = window.__maplibreProto?.map;
  const info = window.__maplibreProto?.paintInfo;
  const slug = 'qhct-dan-nam-giao-va-vung-phu-can-a07164ce';
  return !!map?.getSource?.(`plan-${slug}`) && info?.isPlanVisible?.(slug) !== false;
}, { timeout: 60000 });

const counts = {};
for (const slug of PILOT_QHCT) {
  const bbox = bboxBySlug[slug];
  assert.ok(bbox, `bbox ${slug}`);
  const n = await page.evaluate(async ({ slug: s, bbox: b }) => {
    const map = window.__maplibreProto?.map;
    const info = window.__maplibreProto?.paintInfo;
    if (!map || !info) return { n: -1, reason: 'no-map' };
    info.setPlanVisible?.('qhpk_2000', true);
    info.setPlanVisible?.(s, true);
    try { window.__maplibreAxes?.applyLevelToGl?.('qhpk'); } catch { /* */ }
    const [w, sLat, e, nLat] = b;
    await new Promise((resolve) => {
      map.once('idle', resolve);
      map.fitBounds([[w, sLat], [e, nLat]], { padding: 48, maxZoom: 16, duration: 0 });
      setTimeout(resolve, 10000);
    });
    // Bridge z10–16: giữ zoom thấp (12–13) vẫn phải có lô — không bump lên 14.5.
    if (map.getZoom() < 12) {
      map.jumpTo({ center: map.getCenter(), zoom: 12.5 });
      await new Promise((resolve) => {
        map.once('idle', resolve);
        setTimeout(resolve, 5000);
      });
    }
    await new Promise((r) => setTimeout(r, 1500));
    const layers = (map.getStyle()?.layers || [])
      .map((l) => l.id)
      .filter((id) => id.startsWith(`plan-${s}-`) || /plan-qhpk_2000-(solid|white|pat-)/.test(id));
    const feats = map.queryRenderedFeatures({ layers });
    const ids = new Set();
    let matched = 0;
    for (const f of feats) {
      const ma = f.properties?.ma_do_an || f.properties?.s || '';
      if (ma !== s) continue;
      const id = String(f.properties?.id || f.properties?.i || f.id || matched);
      if (ids.has(id)) continue;
      ids.add(id);
      matched += 1;
    }
    let srcN = 0;
    const srcIds = new Set();
    for (const sid of [`plan-${s}`, 'plan-qhpk_2000', 'plan-qhct_500']) {
      if (!map.getSource(sid)) continue;
      for (const f of map.querySourceFeatures(sid, { sourceLayer: 'lots' }) || []) {
        const ma = f.properties?.ma_do_an || f.properties?.s || '';
        if (ma !== s) continue;
        if (f.properties?.bi_thay_the === true) continue;
        const id = String(f.properties?.id || f.properties?.i || f.id || srcN);
        if (srcIds.has(id)) continue;
        srcIds.add(id);
        srcN += 1;
      }
    }
    const vis = {
      solid: map.getLayoutProperty?.(`plan-${s}-solid`, 'visibility'),
      hasSource: !!map.getSource(`plan-${s}`),
      layerCount: layers.length,
      zoom: map.getZoom()
    };
    return {
      n: matched,
      srcN,
      layers: layers.length,
      hideSuperseded: info.getHideSuperseded?.(),
      bridgeOn: info.isPlanVisible?.(s),
      qhpkOn: info.isPlanVisible?.('qhpk_2000'),
      vis
    };
  }, { slug, bbox });
  counts[slug] = n;
  assert.ok(n.n > 0 || n.srcN > 0, `${slug}: phải có >0 lô (rendered=${n.n} source=${n.srcN}) ${JSON.stringify(n)}`);
  console.log('ok', slug, n);
}

await browser.close();
server.close();
console.log('browser ml-qhct-in-qhpk ok', counts);
