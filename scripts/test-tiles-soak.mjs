// Soak PMTiles QHC 1/10.000 + QHPK: pan/zoom vài phút, assert ô vẫn tô.
// Local static + stub /api (không gọi production). Playwright headless.
// Chạy: node scripts/test-tiles-soak.mjs
// SOAK_MS (mặc định 180000), CHROME_PATH, SHOT_DIR.
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pub = path.join(root, 'public');
const SOAK_MS = Math.max(30_000, Number(process.env.SOAK_MS) || 180_000);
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

function stubApi(res, url) {
  const empty = JSON.stringify({});
  const list = JSON.stringify({ projects: [], wards: [], items: [], features: [] });
  const body = /getProjectIndex|getWardStats|getAdjustments|getNoxh|getLayerDecisions/.test(url.search)
    ? list
    : empty;
  res.writeHead(200, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store'
  });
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
    // Range PMTiles (Wrangler/local cũng cần).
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

function pathToFileUrl(p) {
  const abs = path.resolve(p);
  if (process.platform === 'win32') {
    return `file:///${abs.replace(/\\/g, '/')}`;
  }
  return `file://${abs}`;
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

async function openAxisPanel(page) {
  if (!(await page.evaluate(() => document.body.classList.contains('right-collapsed')))) return;
  await page.click('#axisDock [data-axis-dock="quyhoach"]');
  await page.waitForFunction(() => !document.body.classList.contains('right-collapsed'));
}

async function openLevel(page, id) {
  const current = await page.evaluate(() => document.body.dataset.level || '');
  if (current === id) return;
  await openAxisPanel(page);
  const onAxis = await page.evaluate(
    (want) => document.querySelector('#layerMagTrack .is-current')?.dataset.mainTab === want,
    'quyhoach'
  );
  if (!onAxis) {
    await page.locator('#layerMagTrack .is-current').click({ force: true });
    await page.locator('#layerMagMenu:not([hidden]) [data-mag-go="quyhoach"]').click();
    await page.waitForFunction(
      (want) => document.querySelector('#layerMagTrack .is-current')?.dataset.mainTab === want,
      'quyhoach'
    );
  }
  await page.evaluate(() => {
    const menu = document.getElementById('layerMagMenu');
    if (menu) menu.hidden = true;
  });
  const sel = page.locator('#qhLevelSelect');
  await sel.waitFor({ state: 'visible' });
  await sel.selectOption(id);
  await page.waitForFunction((want) => document.body.dataset.level === want, id);
}

async function closeIntro(page) {
  await page.evaluate(() => {
    localStorage.setItem('qhhue_intro_off', '1');
    sessionStorage.setItem('qh_mobile_fs_dismiss', '1');
    document.getElementById('introOverlay')?.remove();
    document.body.classList.remove('intro-open');
    document.querySelectorAll('#introPanel, .intro-panel, [data-intro]').forEach((el) => {
      if (el && el.style) el.style.display = 'none';
    });
    const btn = document.getElementById('btnIntro');
    if (btn && btn.getAttribute('aria-pressed') === 'true') btn.click();
  });
}

async function waitTiles(page, minInk = 1) {
  for (let i = 0; i < 60; i += 1) {
    const st = await page.evaluate(async () => {
      try {
        const { qhpkTileStats } = await import('./js/qhpkTileLayer.js');
        return qhpkTileStats();
      } catch {
        return null;
      }
    });
    if (st && st.ink >= minInk && st.painted >= minInk) return st;
    await page.waitForTimeout(500);
  }
  throw new Error('không thấy ô PMTiles đã tô');
}

async function readStats(page) {
  return page.evaluate(async () => {
    const { qhpkTileStats } = await import('./js/qhpkTileLayer.js');
    const st = qhpkTileStats();
    let heap = 0;
    if (performance.memory) heap = performance.memory.usedJSHeapSize;
    return { ...st, heap };
  });
}

async function panZoomBurst(page, ms) {
  const t0 = Date.now();
  let step = 0;
  while (Date.now() - t0 < ms) {
    await page.evaluate((n) => {
      const m = window.__qhSoakMap;
      if (!m) return;
      const c = m.getCenter();
      const z = m.getZoom();
      const dx = ((n % 5) - 2) * 0.012;
      const dy = (((n * 3) % 5) - 2) * 0.01;
      const nz = 12 + (n % 4);
      m.setView([c.lat + dy, c.lng + dx], Math.min(16, Math.max(11, nz === z ? z + (n % 2 ? 1 : -1) : nz)), {
        animate: false
      });
    }, step);
    step += 1;
    await page.waitForTimeout(350);
  }
}

async function bindMap(page) {
  await page.evaluate(async () => {
    const { map } = await import('./js/mapEngine.js');
    const { planMap, getViewMode } = await import('./js/planMap.js');
    window.__qhSoakMap = getViewMode() === 'QH' && planMap ? planMap : map;
  });
}

async function settleSlots(page) {
  for (let i = 0; i < 40; i += 1) {
    const st = await readStats(page);
    if (st.slotActive === 0 && st.slotWait === 0 && st.jobs === 0) return st;
    await page.waitForTimeout(250);
  }
  return readStats(page);
}

const server = await startServer();
const port = server.address().port;
const base = `http://127.0.0.1:${port}/`;
const chrome = chromePath();
if (!chrome) {
  server.close();
  throw new Error('Không tìm thấy Chrome (CHROME_PATH)');
}
const chromium = await loadChromium();
fs.mkdirSync(SHOT_DIR, { recursive: true });

const browser = await chromium.launch({
  executablePath: chrome,
  headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage']
});

const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const reloads = [];
page.on('framenavigated', (frame) => {
  if (frame === page.mainFrame()) reloads.push(frame.url());
});

try {
  await page.addInitScript(() => {
    localStorage.setItem('qhhue_intro_off', '1');
    sessionStorage.setItem('qh_mobile_fs_dismiss', '1');
  });
  await page.goto(base, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await closeIntro(page);
  await page.waitForTimeout(800);
  await openLevel(page, 'qhc10');
  await page.evaluate(async () => {
    const box = document.getElementById('chk_qhc10');
    if (box && !box.checked) box.click();
    const { centerOnCity } = await import('./js/mapEngine.js');
    centerOnCity({ animate: false });
  });
  await bindMap(page);
  await page.evaluate(() => {
    const m = window.__qhSoakMap;
    if (m) m.setView([16.4637, 107.5905], 13, { animate: false });
  });
  const before = await waitTiles(page, 8);
  const heapBefore = (await readStats(page)).heap;
  const beforeShot = path.join(SHOT_DIR, 'tiles-soak-before.png');
  await page.screenshot({ path: beforeShot, fullPage: false });

  const half = Math.floor(SOAK_MS / 2);
  await panZoomBurst(page, half);

  await openLevel(page, 'qhpk');
  await bindMap(page);
  await page.evaluate(() => {
    const m = window.__qhSoakMap;
    if (m) m.setView([16.4637, 107.5905], 13, { animate: false });
  });
  await waitTiles(page, 8);
  await panZoomBurst(page, SOAK_MS - half);

  await openLevel(page, 'qhc10');
  await bindMap(page);
  await page.evaluate(() => {
    const m = window.__qhSoakMap;
    if (m) m.setView([16.4637, 107.5905], 13, { animate: false });
  });
  await waitTiles(page, 8);
  const settled = await settleSlots(page);
  const afterShot = path.join(SHOT_DIR, 'tiles-soak-after.png');
  await page.screenshot({ path: afterShot, fullPage: false });

  assert.ok(settled.ink > 0, `ink cuối = ${settled.ink}`);
  assert.ok(settled.painted > 0, `painted cuối = ${settled.painted}`);
  assert.equal(settled.slotActive, 0, `slotActive còn ${settled.slotActive}`);
  assert.equal(settled.slotWait, 0, `slotWait còn ${settled.slotWait}`);
  assert.ok(settled.cacheEntries <= settled.cacheCap, `cache ${settled.cacheEntries} > ${settled.cacheCap}`);
  assert.ok(reloads.length <= 1, `trang bị reload (${reloads.length})`);

  // Heap không tăng liên tục: sau soak cho phép lệch nhưng không nhân đôi vô hạn.
  const heapAfter = settled.heap || 0;
  if (heapBefore > 0 && heapAfter > 0) {
    assert.ok(heapAfter < heapBefore * 3 + 80 * 1024 * 1024, `heap ${heapBefore} → ${heapAfter}`);
  }

  const report = {
    ok: true,
    soakMs: SOAK_MS,
    before: { ink: before.ink, painted: before.painted, cacheEntries: before.cacheEntries, heap: heapBefore },
    after: {
      ink: settled.ink,
      painted: settled.painted,
      slotActive: settled.slotActive,
      cacheEntries: settled.cacheEntries,
      cacheCap: settled.cacheCap,
      heap: heapAfter
    },
    shots: [beforeShot, afterShot]
  };
  console.log(JSON.stringify(report));
} finally {
  await browser.close();
  server.close();
}
