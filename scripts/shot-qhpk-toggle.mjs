// Chụp docs/screenshots/qhpk-toggle-before.png / after.png (Hương Hồ + Hương Thọ).
// Local static + stub /api. Đóng Giới thiệu trước khi chụp.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pub = path.join(root, 'public');
const outDir = path.join(root, 'docs', 'screenshots');
const TARGETS = ['QHPK Hương Hồ', 'QHPK Hương Thọ'];
// Tâm vùng hai đồ án giao nhau (không lấy khung toàn thành phố).
const VIEW = { lat: 16.412, lng: 107.540, z: 13 };
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.pmtiles': 'application/octet-stream',
  '.webmanifest': 'application/manifest+json'
};

function startServer() {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/gcs/')) {
      res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
      res.end('{}');
      return;
    }
    let rel = decodeURIComponent(url.pathname);
    if (rel.endsWith('/')) rel += 'index.html';
    const file = path.normalize(path.join(pub, rel));
    if (!file.startsWith(pub) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      res.writeHead(404); res.end('not found'); return;
    }
    const range = req.headers.range;
    const stat = fs.statSync(file);
    const type = TYPES[path.extname(file)] || 'application/octet-stream';
    if (range && /\.pmtiles$/i.test(file)) {
      const m = /^bytes=(\d+)-(\d*)$/i.exec(range);
      if (m) {
        const start = Number(m[1]);
        const end = m[2] ? Number(m[2]) : Math.min(stat.size - 1, start + 16383);
        res.writeHead(206, {
          'content-type': type,
          'content-length': String(end - start + 1),
          'content-range': `bytes ${start}-${end}/${stat.size}`,
          'accept-ranges': 'bytes'
        });
        fs.createReadStream(file, { start, end }).pipe(res);
        return;
      }
    }
    res.writeHead(200, { 'content-type': type, 'content-length': String(stat.size), 'accept-ranges': 'bytes' });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}

function pathToFileUrl(p) {
  const abs = path.resolve(p);
  return process.platform === 'win32' ? `file:///${abs.replace(/\\/g, '/')}` : `file://${abs}`;
}

async function loadChromium() {
  try {
    const mod = await import('playwright-core');
    return mod.chromium || mod.default.chromium;
  } catch { /* cài */ }
  const prefix = process.platform === 'win32'
    ? path.join(process.env.TEMP || 'C:\\Temp', 'qh-pw-core')
    : '/tmp';
  const candidate = path.join(prefix, 'node_modules', 'playwright-core', 'index.js');
  if (!fs.existsSync(candidate)) {
    fs.mkdirSync(prefix, { recursive: true });
    spawnSync(process.platform === 'win32' ? 'npm.cmd' : 'npm',
      ['install', '--prefix', prefix, 'playwright-core@1.49.1', '--no-save', '--silent'],
      { stdio: 'inherit' });
  }
  const mod = await import(pathToFileUrl(candidate));
  return mod.chromium || mod.default.chromium;
}

function chromePath() {
  if (process.env.CHROME_PATH && fs.existsSync(process.env.CHROME_PATH)) return process.env.CHROME_PATH;
  const candidates = process.platform === 'win32'
    ? ['C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', 'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe']
    : ['/usr/bin/google-chrome-stable', '/usr/bin/google-chrome', '/usr/bin/chromium'];
  return candidates.find((p) => fs.existsSync(p)) || null;
}

function md5(file) {
  return crypto.createHash('md5').update(fs.readFileSync(file)).digest('hex');
}

async function inkCount(page) {
  return page.evaluate(() => {
    let n = 0;
    document.querySelectorAll('.qhpk-tile-fill').forEach((cv) => {
      if (cv.parentElement?.dataset?.qhInk === '1') n += 1;
    });
    return n;
  });
}

async function schemeSlugsOnMap(page) {
  return page.evaluate(() => {
    const m = window.__qhShotMap;
    if (!m?._layers) return [];
    for (const ly of Object.values(m._layers)) {
      if (ly?.options?.pane === 'qhpkTilePane' && Array.isArray(ly.options.schemes)) {
        return ly.options.schemes.map((s) => s.slug);
      }
    }
    return [];
  });
}

async function setLots(page, names, on) {
  return page.evaluate(async ({ names: list, on: wantOn }) => {
    const { setQhpkTileLots } = await import('./js/qhpkTiles.js');
    const { refreshQhpkTiles } = await import('./js/mapEngine.js');
    list.forEach((name) => setQhpkTileLots(name, wantOn));
    // Đồng bộ ô tick trên list nếu có.
    const boxes = [...document.querySelectorAll('#projectList [data-project]')];
    for (const box of boxes) {
      const row = box.closest('.project-row');
      const label = (row?.textContent || '').replace(/\s+/g, ' ');
      if (!list.some((n) => label.includes('Hương Hồ') || label.includes('Hương Thọ')
        || label.includes(n) || label.includes(n.replace(/^QHPK\s+/, '')))) continue;
      if (/Hương Hồ|Hương Thọ/.test(label) && box.checked !== wantOn) box.click();
    }
    refreshQhpkTiles();
    return true;
  }, { names, on });
}

const server = await startServer();
const chrome = chromePath();
if (!chrome) { server.close(); throw new Error('Không tìm thấy Chrome'); }
const chromium = await loadChromium();
fs.mkdirSync(outDir, { recursive: true });
const browser = await chromium.launch({
  executablePath: chrome,
  headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage']
});
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });

try {
  await page.addInitScript(() => {
    localStorage.setItem('qhhue_intro_off', '1');
    sessionStorage.setItem('qh_mobile_fs_dismiss', '1');
  });
  await page.goto(`http://127.0.0.1:${server.address().port}/`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.evaluate(() => {
    document.getElementById('introOverlay')?.remove();
    document.body.classList.remove('intro-open');
    const btn = document.getElementById('btnIntro');
    if (btn?.getAttribute('aria-pressed') === 'true') btn.click();
    document.getElementById('btnOverviewClose')?.click();
    document.getElementById('overviewPanel')?.remove();
    document.getElementById('dataLoadNotice')?.remove();
  });
  await page.evaluate(() => {
    if (document.body.classList.contains('right-collapsed')) {
      document.querySelector('#axisDock [data-axis-dock="quyhoach"]')?.click();
    }
  });
  await page.waitForTimeout(500);
  await page.selectOption('#qhLevelSelect', 'qhpk');
  await page.waitForFunction(() => document.body.dataset.level === 'qhpk', null, { timeout: 20000 });
  await page.evaluate(async (v) => {
    const { map } = await import('./js/mapEngine.js');
    const { planMap, getViewMode } = await import('./js/planMap.js');
    const { QHPK_TILE_SCHEMES, setQhpkTileLots } = await import('./js/qhpkTiles.js');
    const { refreshQhpkTiles } = await import('./js/mapEngine.js');
    const m = getViewMode() === 'QH' && planMap ? planMap : map;
    window.__qhShotMap = m;
    // Tắt mọi đồ án tile rồi chỉ bật Hương Hồ + Hương Thọ — before/after rõ màu.
    (QHPK_TILE_SCHEMES || []).forEach((s) => setQhpkTileLots(s.name, false));
    ['QHPK Hương Hồ', 'QHPK Hương Thọ'].forEach((n) => setQhpkTileLots(n, true));
    m.setView([v.lat, v.lng], v.z, { animate: false });
    m.fire('moveend');
    m.fire('zoomend');
    refreshQhpkTiles();
  }, VIEW);

  await setLots(page, TARGETS, true);
  for (let i = 0; i < 50; i += 1) {
    const slugs = await schemeSlugsOnMap(page);
    const ink = await inkCount(page);
    const hasTargets = TARGETS.every((n) => {
      const slugPart = n.includes('Hồ') ? 'huong-ho' : 'huong-tho';
      return slugs.some((s) => String(s).includes(slugPart));
    });
    if (hasTargets && ink >= 2) break;
    await page.waitForTimeout(400);
  }
  // Ẩn khung tải để before/after không lệch chỉ vì %
  await page.evaluate(() => document.getElementById('dataLoadNotice')?.remove());
  await page.waitForTimeout(300);

  const beforePath = path.join(outDir, 'qhpk-toggle-before.png');
  await page.screenshot({ path: beforePath, fullPage: false });
  const slugsBefore = await schemeSlugsOnMap(page);
  const inkBefore = await inkCount(page);

  await setLots(page, TARGETS, false);
  // Debounce tô lại ~200ms + vẽ
  await page.waitForTimeout(700);
  for (let i = 0; i < 20; i += 1) {
    const slugs = await schemeSlugsOnMap(page);
    const gone = !slugs.some((s) => /huong-ho|huong-tho/.test(String(s)));
    if (gone) break;
    await page.waitForTimeout(200);
  }
  await page.evaluate(() => document.getElementById('dataLoadNotice')?.remove());
  const afterPath = path.join(outDir, 'qhpk-toggle-after.png');
  await page.screenshot({ path: afterPath, fullPage: false });
  const slugsAfter = await schemeSlugsOnMap(page);
  const inkAfter = await inkCount(page);

  const h1 = md5(beforePath);
  const h2 = md5(afterPath);
  assert.ok(slugsBefore.some((s) => /huong-ho/.test(s)), `before thiếu Hương Hồ: ${slugsBefore.join(',')}`);
  assert.ok(slugsBefore.some((s) => /huong-tho/.test(s)), `before thiếu Hương Thọ: ${slugsBefore.join(',')}`);
  assert.ok(!slugsAfter.some((s) => /huong-ho|huong-tho/.test(s)), `after còn slug: ${slugsAfter.join(',')}`);
  assert.ok(inkBefore >= 2, `before ink=${inkBefore}`);
  assert.notEqual(h1, h2, 'before/after phải khác md5');
  console.log(JSON.stringify({
    before: beforePath,
    after: afterPath,
    md5Before: h1,
    md5After: h2,
    inkBefore,
    inkAfter,
    slugsBefore: slugsBefore.filter((s) => /huong/.test(s)),
    slugsAfterSample: slugsAfter.slice(0, 8)
  }));
} finally {
  await browser.close().catch(() => {});
  server.close();
}
