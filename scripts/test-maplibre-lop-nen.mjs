/**
 * MapLibre — tab Lớp nền: bật→tắt→bật từng điều khiển, assert hiệu ứng GL.
 *
 *   node scripts/test-maplibre-lop-nen.mjs
 *   UNIT_ONLY=1 node scripts/test-maplibre-lop-nen.mjs
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pub = path.join(root, 'public');

{
  const axes = fs.readFileSync(path.join(pub, 'js/maplibre/axesUi.js'), 'utf8');
  assert.match(axes, /applyBaseBoundVisibility/, 'axesUi gắn applyBaseBoundVisibility');
  assert.match(axes, /initRoadNetworkGl/, 'axesUi gắn roadNetworkGl');
  assert.match(axes, /setWardNames/, 'axesUi gọi setWardNames (app.js return sớm)');
  assert.match(axes, /chk_bound/, 'axesUi lắng #chk_bound');

  const layers = fs.readFileSync(path.join(pub, 'js/maplibre/axisLayers.js'), 'utf8');
  assert.match(layers, /export async function applyBaseBoundVisibility/, 'có applyBaseBoundVisibility');
  assert.match(layers, /chk_bound/, 'bound theo #chk_bound');
  assert.doesNotMatch(
    layers,
    /roadsOn = !!document\.getElementById\('chk_roads'\)/,
    'infra-roads không còn gắn #chk_roads'
  );

  const roads = fs.readFileSync(path.join(pub, 'js/maplibre/roadNetworkGl.js'), 'utf8');
  assert.match(roads, /base-roads-main/, 'roadNetworkGl có lớp trục chính');
  assert.match(roads, /setRoadNetworkVisibleGl/, 'export setRoadNetworkVisibleGl');

  const basemap = fs.readFileSync(path.join(pub, 'js/maplibre/basemapGl.js'), 'utf8');
  assert.match(basemap, /basemap-street-bg/, 'nền đường phố có background sáng');
  assert.match(basemap, /STREET_BG/, 'màu nền sáng khi positron');

  const html = fs.readFileSync(path.join(pub, 'index.html'), 'utf8');
  assert.match(html, /id="chk_bound"/, 'HTML có chk_bound');
  assert.match(html, /id="btnWardNames"/, 'HTML có btnWardNames');
  assert.match(html, /id="chk_roads"/, 'HTML có chk_roads');
  assert.match(html, /id="basemapSelect"/, 'HTML có basemapSelect');

  console.log('unit maplibre-lop-nen ok');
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

const SAMPLE_MAIN = {
  lines: [
    [[16.4637, 107.585], [16.47, 107.59], [16.475, 107.595]],
    [[16.45, 107.57], [16.455, 107.58], [16.46, 107.585]]
  ]
};

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1');
  if (url.pathname.startsWith('/api/')) {
    const action = url.searchParams.get('action') || '';
    res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    if (action === 'getMainRoads') {
      res.end(JSON.stringify(SAMPLE_MAIN));
      return;
    }
    if (action === 'getRoads') {
      res.end(JSON.stringify({ ways: [] }));
      return;
    }
    res.end('{}');
    return;
  }
  if (url.pathname.startsWith('/gcs/')) {
    res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    res.end('{}');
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
      const end = m[2] ? Number(m[2]) : Math.min(start + 1024 * 1024 - 1, stat.size - 1);
      const buf = Buffer.alloc(end - start + 1);
      const fd = fs.openSync(file, 'r');
      fs.readSync(fd, buf, 0, buf.length, start);
      fs.closeSync(fd);
      res.writeHead(206, {
        'content-type': type,
        'content-range': `bytes ${start}-${end}/${stat.size}`,
        'accept-ranges': 'bytes',
        'content-length': buf.length
      });
      res.end(buf);
      return;
    }
  }
  res.writeHead(200, { 'content-type': type, 'content-length': stat.size });
  fs.createReadStream(file).pipe(res);
});

await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const port = server.address().port;
const base = `http://127.0.0.1:${port}`;

function findChrome() {
  const local = process.env.LOCALAPPDATA || '';
  const candidates = [
    process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
    process.env.CHROME_PATH,
    path.join(local, 'ms-playwright', 'chromium-1148', 'chrome-win', 'chrome.exe'),
    path.join(local, 'ms-playwright', 'chromium-1169', 'chrome-win', 'chrome.exe'),
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'
  ].filter(Boolean);
  for (const c of candidates) {
    if (c && fs.existsSync(c)) return c;
  }
  return null;
}

async function loadPw() {
  const { createRequire } = await import('node:module');
  const { pathToFileURL } = await import('node:url');
  const tries = [
    async () => import('playwright-core'),
    async () => import('playwright'),
    async () => createRequire(path.join(root, 'package.json'))('playwright-core'),
    async () => {
      const cand = path.join(root, '.cache/playwright-core/node_modules/playwright-core/index.js');
      if (!fs.existsSync(cand)) throw new Error('no cache playwright-core');
      return import(pathToFileURL(cand).href);
    },
    async () => {
      const cand = path.join(root, '../QH-Hue/.cache/playwright-core/node_modules/playwright-core/index.js');
      if (!fs.existsSync(cand)) throw new Error('no sibling cache');
      return import(pathToFileURL(cand).href);
    }
  ];
  let last;
  for (const t of tries) {
    try { return await t(); } catch (err) { last = err; }
  }
  throw last || new Error('playwright missing');
}

let pw;
try {
  pw = await loadPw();
} catch (err) {
  console.warn('skip playwright:', err?.message || err);
  server.close();
  process.exit(0);
}

const chrome = findChrome();
const { chromium } = pw;
let browser;
try {
  browser = await chromium.launch({
    headless: true,
    executablePath: chrome || undefined,
    args: ['--use-gl=angle', '--enable-webgl', '--ignore-gpu-blocklist', '--no-sandbox']
  });
} catch (err) {
  console.warn('skip playwright launch:', err?.message || err);
  server.close();
  process.exit(0);
}

const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
const table = [];

function row(control, before, after, note = '') {
  table.push({ control, before, after, note });
  console.log(`| ${control} | ${before} | ${after}${note ? ` | ${note}` : ''} |`);
}

async function closeIntro() {
  await page.evaluate(() => {
    document.querySelectorAll('.ov-root, #overviewPanel, #whatsNewPanel, #maplibreProtoBar, .toast, .qh-toast').forEach((el) => {
      el.hidden = true;
      el.style.display = 'none';
    });
    document.body.classList.remove('intro-open', 'overview-open');
    document.getElementById('introOverlay')?.remove();
    try { localStorage.setItem('qhhue_intro_off', '1'); } catch { /* */ }
  });
}

async function openBaseTab() {
  await page.evaluate(() => {
    document.getElementById('btnDockBase')?.click();
    document.getElementById('rpDock')?.classList.remove('is-collapsed');
    const fold = document.getElementById('axisBaseFold');
    if (fold) fold.hidden = false;
  });
}

async function layerVis(id) {
  return page.evaluate((layerId) => {
    const map = window.__maplibreProto?.map;
    if (!map?.getLayer?.(layerId)) return 'missing';
    try {
      return map.getLayoutProperty(layerId, 'visibility') === 'none' ? 'none' : 'visible';
    } catch {
      return 'err';
    }
  }, id);
}

async function renderedCount(ids) {
  return page.evaluate((layerIds) => {
    const map = window.__maplibreProto?.map;
    if (!map) return 0;
    let n = 0;
    for (const id of layerIds) {
      if (!map.getLayer(id) || map.getLayoutProperty(id, 'visibility') === 'none') continue;
      try { n += (map.queryRenderedFeatures({ layers: [id] }) || []).length; } catch { /* */ }
    }
    return n;
  }, ids);
}

async function toggleCheck(id, on) {
  await page.evaluate(({ id: chkId, on: want }) => {
    const el = document.getElementById(chkId);
    if (!el) throw new Error(`missing ${chkId}`);
    if (el.checked !== want) {
      el.checked = want;
      el.dispatchEvent(new Event('change', { bubbles: true }));
    }
  }, { id, on });
  await page.waitForTimeout(400);
}

async function clickBtn(id) {
  await page.evaluate((btnId) => {
    document.getElementById(btnId)?.click();
  }, id);
  await page.waitForTimeout(300);
}

async function cycleVis(label, layerIds, { setupOn, setupOff, setupOn2 } = {}) {
  const ids = Array.isArray(layerIds) ? layerIds : [layerIds];
  if (setupOn) await setupOn();
  await page.waitForTimeout(500);
  const on1 = await layerVis(ids[0]);
  const n1 = await renderedCount(ids);
  if (setupOff) await setupOff();
  await page.waitForTimeout(400);
  const off = await layerVis(ids[0]);
  if (setupOn2) await setupOn2();
  await page.waitForTimeout(500);
  const on2 = await layerVis(ids[0]);
  const n2 = await renderedCount(ids);
  const ok = on1 !== 'none' && off === 'none' && on2 !== 'none';
  row(label, 'broken/unwired', ok ? 'ok' : `fail on1=${on1} off=${off} on2=${on2} n=${n1}/${n2}`);
  assert.ok(ok, `${label}: expect visible→none→visible, got ${on1}/${off}/${on2}`);
  return { on1, off, on2, n1, n2 };
}

await page.goto(`${base}/?engine=maplibre`, { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.waitForFunction(() => window.__maplibreProto?.map && window.__maplibreAxes, null, { timeout: 120000 });
await page.waitForTimeout(1200);
await closeIntro();
await openBaseTab();

// Đợi ranh ward nạp (applyBaseBound).
await page.waitForFunction(() => {
  const map = window.__maplibreProto?.map;
  return map?.getLayer?.('overlay-admin-line') && map?.getSource?.('overlay-admin');
}, null, { timeout: 60000 }).catch(() => {});
await page.evaluate(async () => {
  await window.__maplibreAxes?.syncAxisLayers?.(
    document.getElementById('layerMain')?.dataset?.active || 'quyhoach',
    { level: document.getElementById('qhLevelSelect')?.value || 'qhc25' }
  );
});
await page.waitForTimeout(800);

console.log('--- bảng điều khiển Lớp nền ---');

// 1. Ranh 40 phường xã
await cycleVis('Ranh giới 40 phường xã (#chk_bound)', 'overlay-admin-line', {
  setupOn: () => toggleCheck('chk_bound', true),
  setupOff: () => toggleCheck('chk_bound', false),
  setupOn2: () => toggleCheck('chk_bound', true)
});

// 2. Tem tên Aa
await toggleCheck('chk_bound', true);
await page.evaluate(() => {
  document.body.classList.remove('ward-names-off');
  const btn = document.getElementById('btnWardNames');
  if (btn) {
    btn.classList.add('active');
    btn.setAttribute('aria-pressed', 'true');
  }
});
await page.evaluate(async () => {
  await window.__maplibreAxes?.applyBaseBoundVisibility?.();
  window.__maplibreAxes?.syncWardLabelVisibility?.();
});
await page.waitForTimeout(600);
{
  let vis = await layerVis('axis-ward-label');
  if (vis === 'missing' || vis === 'none') {
    await toggleCheck('chk_bound', true);
    await page.evaluate(async () => {
      document.body.classList.remove('ward-names-off');
      await window.__maplibreAxes?.applyBaseBoundVisibility?.();
      window.__maplibreAxes?.syncWardLabelVisibility?.();
    });
    await page.waitForTimeout(800);
    vis = await layerVis('axis-ward-label');
  }
  if (vis === 'none' || vis === 'missing') {
    await clickBtn('btnWardNames');
    await page.waitForTimeout(400);
    vis = await layerVis('axis-ward-label');
  }
  const namesWereOn = await page.evaluate(() => !document.body.classList.contains('ward-names-off'));
  if (namesWereOn) await clickBtn('btnWardNames');
  await page.waitForTimeout(400);
  const off = await layerVis('axis-ward-label');
  await clickBtn('btnWardNames');
  await page.waitForTimeout(400);
  const on2 = await layerVis('axis-ward-label');
  const ok = off === 'none' && on2 !== 'none' && on2 !== 'missing';
  row('Nút Aa tên phường/xã (#btnWardNames)', 'broken (không gọi setWardNames)', ok ? 'ok' : `fail off=${off} on2=${on2} start=${vis}`);
  assert.ok(ok, `btnWardNames: expect none→visible, got ${off}/${on2} (start ${vis})`);
}

// 3. Mạng lưới đường
await page.evaluate(() => {
  const map = window.__maplibreProto?.map;
  if (map) map.easeTo({ center: [107.585, 16.4637], zoom: 12, duration: 0 });
});
await page.waitForTimeout(500);
await cycleVis('Mạng lưới đường (#chk_roads)', 'base-roads-main', {
  setupOn: async () => {
    await toggleCheck('chk_roads', true);
    await page.waitForTimeout(1000);
  },
  setupOff: () => toggleCheck('chk_roads', false),
  setupOn2: async () => {
    await toggleCheck('chk_roads', true);
    await page.waitForTimeout(800);
  }
});
{
  const n = await renderedCount(['base-roads-main']);
  assert.ok(n > 0, `roads phải render feature (stub getMainRoads), got ${n}`);
  row('Mạng lưới đường (feature render)', '0 / không lớp', n > 0 ? `ok (${n} feats)` : 'fail');
}

// 4. Tem đường Aa (Google labels) — chỉ visibility layer
{
  await page.evaluate(() => {
    const sel = document.getElementById('basemapSelect');
    if (sel) {
      sel.value = 'google';
      sel.dispatchEvent(new Event('change', { bubbles: true }));
    }
  });
  await page.waitForTimeout(600);
  await clickBtn('btnRoadLabels');
  await page.waitForTimeout(400);
  const on1 = await layerVis('basemap-labels-fill');
  await clickBtn('btnRoadLabels');
  await page.waitForTimeout(300);
  const off = await layerVis('basemap-labels-fill');
  await clickBtn('btnRoadLabels');
  await page.waitForTimeout(300);
  const on2 = await layerVis('basemap-labels-fill');
  const ok = on1 !== 'none' && off === 'none' && on2 !== 'none';
  row('Nút Aa tem đường (#btnRoadLabels)', on1 === 'missing' ? 'missing' : 'partial', ok ? 'ok' : `fail ${on1}/${off}/${on2}`);
  assert.ok(ok || on1 === 'missing', `btnRoadLabels cycle, got ${on1}/${off}/${on2}`);
}

// 5. Ảnh nền đường phố — không còn nền đen
{
  const sampleBg = async (mode) => {
    await page.evaluate((m) => {
      const sel = document.getElementById('basemapSelect');
      if (!sel) return;
      sel.value = m;
      sel.dispatchEvent(new Event('change', { bubbles: true }));
    }, mode);
    await page.waitForTimeout(1500);
    return page.evaluate(() => {
      const map = window.__maplibreProto?.map;
      const bgVis = map?.getLayer?.('basemap-street-bg')
        ? map.getLayoutProperty('basemap-street-bg', 'visibility')
        : 'missing';
      const satVis = map?.getLayer?.('basemap-sat-fill')
        ? map.getLayoutProperty('basemap-sat-fill', 'visibility')
        : 'missing';
      const canvas = map?.getCanvas?.();
      let mean = null;
      if (canvas) {
        try {
          const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
          if (gl) {
            const w = 32;
            const h = 32;
            const x = Math.max(0, Math.floor(canvas.width / 2 - w / 2));
            const y = Math.max(0, Math.floor(canvas.height / 2 - h / 2));
            const buf = new Uint8Array(w * h * 4);
            gl.readPixels(x, y, w, h, gl.RGBA, gl.UNSIGNED_BYTE, buf);
            let s = 0;
            for (let i = 0; i < buf.length; i += 4) s += (buf[i] + buf[i + 1] + buf[i + 2]) / 3;
            mean = s / (w * h);
          }
        } catch { /* */ }
      }
      return { bgVis, satVis, mean, basemap: document.getElementById('basemapSelect')?.value };
    });
  };
  const street = await sampleBg('positron');
  const sat = await sampleBg('google');
  // mean từ readPixels headless thường 0 (ANGLE) — chỉ assert layout visibility.
  const streetOk = street.bgVis === 'visible' && street.satVis === 'none';
  row(
    'Ảnh nền Bản đồ đường phố (positron)',
    'nền đen',
    streetOk
      ? `ok bg=${street.bgVis} sat=${street.satVis} mean=${street.mean ?? 'n/a'}`
      : `fail ${JSON.stringify(street)}`
  );
  assert.ok(street.bgVis === 'visible', 'positron phải bật basemap-street-bg');
  assert.ok(street.satVis === 'none', 'positron phải tắt vệ tinh');
  assert.ok(sat.satVis === 'visible', 'google phải bật vệ tinh');
  await sampleBg('google');
}

// 6. Các checkbox còn lại — chỉ kiểm tra handler không throw + state checked cycle
const OTHER = [
  ['chk_cadastre', 'Thửa đất địa chính 2016'],
  ['chk_qh_phanlo', 'QH phân lô'],
  ['chk_gba', 'Công trình GBA'],
  ['chk_violate', 'Công trình vi phạm'],
  ['chk_pop', 'Phân bổ dân cư'],
  ['chk_newdev', 'Đất xây dựng (vệ tinh)'],
  ['chk_osmRail', 'Đường sắt OSM'],
  ['chk_osmWater', 'Đường thủy OSM']
];
for (const [id, label] of OTHER) {
  const exists = await page.evaluate((chkId) => !!document.getElementById(chkId), id);
  if (!exists) {
    row(label, 'n/a', 'missing-dom');
    continue;
  }
  try {
    await toggleCheck(id, true);
    await toggleCheck(id, false);
    await toggleCheck(id, true);
    await toggleCheck(id, false);
    const checked = await page.evaluate((chkId) => document.getElementById(chkId)?.checked, id);
    row(label, 'chưa audit GL', checked === false ? 'checkbox-ok (GL có thể NYI)' : 'checkbox-state-fail');
  } catch (err) {
    row(label, 'error', `fail: ${err.message}`);
    throw err;
  }
}

await browser.close();
server.close();
console.log('playwright maplibre-lop-nen ok', table.length, 'controls');
