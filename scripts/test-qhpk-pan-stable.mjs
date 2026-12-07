// Nghiệm thu pan cùng zoom QHPK: ô đã hiện giữ nguyên; chỉ tạo/vẽ ô mép mới;
// không fullRedraw; cache miss chỉ cho dữ liệu chưa có.
// Chạy: node scripts/test-qhpk-pan-stable.mjs
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pub = path.join(root, 'public');
const SHOT_DIR = process.env.SHOT_DIR
  || (fs.existsSync('/opt/cursor/artifacts') ? '/opt/cursor/artifacts' : path.join(root, 'artifacts'));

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

function stubApi(res) {
  res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
  res.end('{}');
}

function startServer() {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/gcs/')) {
      stubApi(res);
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
        const len = end - start + 1;
        res.writeHead(206, {
          'content-type': type,
          'content-length': String(len),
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

function pathToFileUrl(p) {
  const abs = path.resolve(p);
  if (process.platform === 'win32') return `file:///${abs.replace(/\\/g, '/')}`;
  return `file://${abs}`;
}

async function loadChromium() {
  try {
    const mod = await import('playwright-core');
    return mod.chromium || mod.default.chromium;
  } catch { /* cài tạm */ }
  const prefix = process.platform === 'win32'
    ? path.join(process.env.TEMP || 'C:\\Temp', 'qh-pw-core')
    : '/tmp';
  const candidate = path.join(prefix, 'node_modules', 'playwright-core', 'index.js');
  if (!fs.existsSync(candidate)) {
    fs.mkdirSync(prefix, { recursive: true });
    const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';
    const inst = spawnSync(
      npmCmd,
      ['install', '--prefix', prefix, 'playwright-core@1.49.1', '--no-save', '--silent'],
      { stdio: 'inherit' }
    );
    if (inst.status) throw new Error('không cài được playwright-core');
  }
  const mod = await import(pathToFileUrl(candidate));
  return mod.chromium || mod.default.chromium;
}

function chromePath() {
  if (process.env.CHROME_PATH && fs.existsSync(process.env.CHROME_PATH)) return process.env.CHROME_PATH;
  const candidates = process.platform === 'win32'
    ? [
      'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
      'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe'
    ]
    : ['/usr/bin/google-chrome-stable', '/usr/bin/google-chrome', '/usr/bin/chromium'];
  return candidates.find((p) => fs.existsSync(p)) || null;
}

async function openQhpk(page) {
  await page.evaluate(() => {
    localStorage.setItem('qhhue_intro_off', '1');
    sessionStorage.setItem('qh_mobile_fs_dismiss', '1');
    document.getElementById('introOverlay')?.remove();
    document.body.classList.remove('intro-open');
  });
  if (await page.evaluate(() => document.body.classList.contains('right-collapsed'))) {
    await page.click('#axisDock [data-axis-dock="quyhoach"]');
    await page.waitForFunction(() => !document.body.classList.contains('right-collapsed'));
  }
  const onAxis = await page.evaluate(
    () => document.querySelector('#layerMagTrack .is-current')?.dataset.mainTab === 'quyhoach'
  );
  if (!onAxis) {
    await page.locator('#layerMagTrack .is-current').click({ force: true });
    await page.locator('#layerMagMenu:not([hidden]) [data-mag-go="quyhoach"]').click();
  }
  await page.locator('#qhLevelSelect').selectOption('qhpk');
  await page.waitForFunction(() => document.body.dataset.level === 'qhpk');
}

function tileKeysOf(layer) {
  return Object.keys(layer._tiles || {}).map((k) => {
    const t = layer._tiles[k];
    const c = t && t.coords;
    return c ? `${c.z}/${c.x}/${c.y}` : k;
  });
}

async function waitInk(page, minInk = 4) {
  let last = null;
  for (let i = 0; i < 60; i += 1) {
    last = await page.evaluate(async () => {
      const mod = await import('./js/qhpkTileLayer.js');
      return mod.qhpkTileStats();
    });
    if ((last.ink || 0) >= minInk) return last;
    await page.waitForTimeout(400);
  }
  throw new Error(`không thấy ô tô (ink=${last?.ink})`);
}

const layerJs = fs.readFileSync(path.join(root, 'public/js/qhpkTileLayer.js'), 'utf8');
assert.match(layerJs, /cancelSchemeRedraw/);
assert.doesNotMatch(layerJs, /scheduleSchemeRedraw/);
assert.match(layerJs, /không _removeAllTiles/);

const server = await startServer();
const port = server.address().port;
const base = `http://127.0.0.1:${port}/`;
const chrome = chromePath();
if (!chrome) {
  server.close();
  throw new Error('Không tìm thấy Chrome');
}
const chromium = await loadChromium();
fs.mkdirSync(SHOT_DIR, { recursive: true });

const browser = await chromium.launch({
  executablePath: chrome,
  headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage']
});
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });

let pmtilesReqs = 0;
page.on('response', (res) => {
  if (/\.pmtiles(\?|$)/i.test(res.url())) pmtilesReqs += 1;
});

let report = null;
try {
  await page.goto(base, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await openQhpk(page);
  await page.waitForTimeout(600);

  // Khu trung tâm phía Nam — nhiều đồ án mép, dễ đổi schemeSig khi pan.
  await page.evaluate(async () => {
    const { map, refreshQhpkTiles } = await import('./js/mapEngine.js');
    const { liveQhpkLayer } = await import('./js/qhpkTileLayer.js');
    // Ưu tiên map thật đang gắn layer (tránh lệch instance khi circular import).
    const live = liveQhpkLayer(map);
    window.__qhMap = (live && live._map) || map;
    window.__qhMap.setView([16.4505, 107.5955], 16, { animate: false });
    window.__qhMap.fire('moveend');
    refreshQhpkTiles();
  });
  await waitInk(page, 4);
  await page.waitForTimeout(1000);

  await page.evaluate(async () => {
    const { resetTileFetchStats, overlapPaintStats, liveQhpkLayer } = await import('./js/qhpkTileLayer.js');
    let layer = liveQhpkLayer(window.__qhMap) || liveQhpkLayer();
    if (!layer) throw new Error('no qhpk layer');
    window.__qhLayer = layer;
    if (layer._map) window.__qhMap = layer._map;
    window.__qhProbe = { createTile: 0, createByKey: Object.create(null), fullRedraw: 0 };
    const origCreate = layer.createTile.bind(layer);
    layer.createTile = function probedCreate(coords, done) {
      window.__qhProbe.createTile += 1;
      const key = `${coords.z}/${coords.x}/${coords.y}`;
      window.__qhProbe.createByKey[key] = (window.__qhProbe.createByKey[key] || 0) + 1;
      return origCreate(coords, done);
    };
    const origRedraw = layer.redraw.bind(layer);
    layer.redraw = function probedRedraw() {
      window.__qhProbe.fullRedraw += 1;
      return origRedraw();
    };
    resetTileFetchStats();
    window.__qhBeforeOverlap = overlapPaintStats();
  });

  const before = await page.evaluate((keysFn) => {
    const layer = window.__qhLayer;
    const keys = Object.keys(layer._tiles || {}).map((k) => {
      const t = layer._tiles[k];
      const c = t && t.coords;
      return c ? `${c.z}/${c.x}/${c.y}` : k;
    });
    window.__qhBeforeKeys = keys;
    return {
      zoom: window.__qhMap.getZoom(),
      paintGen: layer._paintGen || 0,
      schemeN: (layer.options.schemes || []).length,
      tileKeys: keys,
      tileN: keys.length
    };
  });
  assert.ok(before.tileN >= 4, `cần vài ô trước pan, nhận ${before.tileN}`);

  await page.evaluate(async () => {
    window.__qhProbe.createTile = 0;
    window.__qhProbe.createByKey = Object.create(null);
    window.__qhProbe.fullRedraw = 0;
    const { resetTileFetchStats } = await import('./js/qhpkTileLayer.js');
    resetTileFetchStats();
  });
  const reqs0 = pmtilesReqs;

  await page.evaluate(() => {
    const m = window.__qhMap;
    const z0 = m.getZoom();
    m.panBy([320, -60], { animate: false });
    if (m.getZoom() !== z0) m.setZoom(z0, { animate: false });
    m.fire('moveend');
  });

  // Chờ ô mép + cửa sổ debounce cũ 1,2s (không còn fullRedraw).
  await page.waitForTimeout(2000);
  await page.waitForFunction(async () => {
    const mod = await import('./js/qhpkTileLayer.js');
    const st = mod.qhpkTileStats();
    return (st.slotActive || 0) === 0 && (st.jobs || 0) === 0;
  }, null, { timeout: 20000 }).catch(() => null);

  const after = await page.evaluate(async () => {
    const { qhpkTileStats, overlapPaintStats } = await import('./js/qhpkTileLayer.js');
    const layer = window.__qhLayer;
    const keysNow = Object.keys(layer._tiles || {}).map((k) => {
      const t = layer._tiles[k];
      const c = t && t.coords;
      return c ? `${c.z}/${c.x}/${c.y}` : k;
    });
    const beforeSet = new Set(window.__qhBeforeKeys || []);
    const created = window.__qhProbe.createByKey;
    const createdKeys = Object.keys(created);
    const newKeys = keysNow.filter((k) => !beforeSet.has(k));
    const stillOld = keysNow.filter((k) => beforeSet.has(k));
    const recreatedOld = createdKeys.filter((k) => beforeSet.has(k));
    const dup = createdKeys.filter((k) => created[k] > 1);
    return {
      zoom: window.__qhMap.getZoom(),
      paintGen: layer._paintGen || 0,
      schemeN: (layer.options.schemes || []).length,
      tileN: keysNow.length,
      newKeys,
      stillOldN: stillOld.length,
      createTile: window.__qhProbe.createTile,
      createdKeys,
      recreatedOld,
      dupKeys: dup,
      maxPerKey: createdKeys.reduce((a, k) => Math.max(a, created[k] || 0), 0),
      fullRedraw: window.__qhProbe.fullRedraw,
      stats: qhpkTileStats(),
      overlap: overlapPaintStats(),
      beforeOverlap: window.__qhBeforeOverlap
    };
  });

  const shot = path.join(SHOT_DIR, 'test-qhpk-pan-stable.png');
  await page.screenshot({ path: shot, fullPage: false });

  const paintGenDelta = after.paintGen - before.paintGen;
  const fullRedrawDelta = after.fullRedraw;
  const overlapFullDelta = (after.overlap.fullRedraws || 0) - (after.beforeOverlap.fullRedraws || 0);
  const pmtilesDuring = pmtilesReqs - reqs0;

  report = {
    ok: false,
    causeWas: 'scheduleSchemeRedraw + _removeAllTiles sau đổi schemeSig khi pan',
    before: { zoom: before.zoom, tileN: before.tileN, schemeN: before.schemeN, paintGen: before.paintGen },
    after: {
      zoom: after.zoom,
      tileN: after.tileN,
      schemeN: after.schemeN,
      paintGen: after.paintGen,
      stillOldN: after.stillOldN,
      newKeysN: after.newKeys.length,
      createTile: after.createTile,
      createdUnique: after.createdKeys.length,
      recreatedOld: after.recreatedOld,
      dupKeys: after.dupKeys,
      fullRedraw: fullRedrawDelta,
      overlapFullDelta,
      paintGenDelta,
      tileCacheHits: after.stats.tileCacheHits,
      tileCacheMisses: after.stats.tileCacheMisses,
      pmtilesReqsDuringPan: pmtilesDuring
    },
    shot
  };

  assert.equal(after.zoom, before.zoom, 'phải cùng mức zoom');
  assert.equal(fullRedrawDelta, 0, `không được fullRedraw khi pan cùng zoom (nhận ${fullRedrawDelta})`);
  assert.equal(overlapFullDelta, 0, `overlapPaintStats.fullRedraws không tăng (Δ=${overlapFullDelta})`);
  assert.equal(paintGenDelta, 0, `không bump paintGen (Δ=${paintGenDelta})`);
  assert.equal(after.recreatedOld.length, 0,
    `ô cũ bị createTile lại: ${after.recreatedOld.slice(0, 8).join(',')}`);
  assert.equal(after.dupKeys.length, 0, `ô vẽ >1 lần: ${after.dupKeys.join(',')}`);
  assert.equal(after.createTile, after.createdKeys.length,
    `createTile=${after.createTile} ≠ unique=${after.createdKeys.length}`);

  const createdSet = new Set(after.createdKeys);
  const newSet = new Set(after.newKeys);
  for (const k of after.createdKeys) {
    assert.ok(newSet.has(k), `createTile ${k} không nằm trong ô mới của viewport`);
  }
  for (const k of after.newKeys) {
    assert.ok(createdSet.has(k), `ô mới ${k} không qua createTile`);
  }
  assert.equal(after.createTile, after.newKeys.length,
    `số ô vẽ (${after.createTile}) phải = số ô mới (${after.newKeys.length})`);
  assert.ok(after.stillOldN >= 1, `phải giữ ô cũ (stillOld=${after.stillOldN})`);
  // Không tạo ô mới → không miss; có ô mới → miss chỉ phục vụ ô đó (không miss hàng loạt tái tải).
  if (after.createTile === 0) {
    assert.equal(after.stats.tileCacheMisses, 0, 'không ô mới thì không miss cache');
  } else {
    assert.ok(after.stats.tileCacheMisses > 0, 'ô mới cần ít nhất một miss nguồn');
  }

  report.ok = true;
  void tileKeysOf;
  console.log(JSON.stringify(report));
} catch (err) {
  if (report) console.log(JSON.stringify({ ...report, ok: false, error: String(err && err.message || err) }));
  else console.log(JSON.stringify({ ok: false, error: String(err && err.message || err) }));
  throw err;
} finally {
  try { await browser.close(); } catch { /* đã đóng */ }
  server.close();
}
