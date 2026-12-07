// Chụp thửa 65 tờ 25 (CQP, Phan Bội Châu) — trước/sau: popup QHPK không còn nhãn DT-NC khi lô là «Đất giáo dục».
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pub = path.join(root, 'public');
const SHOT_DIR = path.join(root, 'docs/screenshots');
const SITE = { lat: 16.444095, lng: 107.584023, z: 18 };
const FILES = ['public/js/tt16Symbols.js', 'public/js/planLandStats.js'];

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

function startServer() {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    if (url.pathname.startsWith('/api/')) {
      const action = url.searchParams.get('action') || '';
      if (action === 'getCadastreInfo' || url.search.includes('getCadastreInfo')) {
        const base = 'https://storage.googleapis.com/hue-infra-data-us/cadastre/';
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ pmtiles: base + 'thuadat-2016.pmtiles', indexBase: base + 'index/', year: 2016 }));
        return;
      }
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end('{}');
      return;
    }
    let rel = decodeURIComponent(url.pathname);
    if (rel.endsWith('/')) rel += 'index.html';
    const file = path.normalize(path.join(pub, rel));
    if (!file.startsWith(pub) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      res.writeHead(404); res.end('nf'); return;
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
  } catch { /* */ }
  const prefix = path.join(process.env.TEMP || 'C:\\Temp', 'qh-pw-core');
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

function swapMain() {
  const bak = {};
  for (const rel of FILES) {
    const abs = path.join(root, rel);
    bak[rel] = fs.readFileSync(abs);
    const r = spawnSync('git', ['show', `origin/main:${rel}`], { cwd: root, encoding: 'buffer', maxBuffer: 20e6 });
    if ((r.status || 0) !== 0) throw new Error(`git show origin/main:${rel} failed`);
    fs.writeFileSync(abs, r.stdout);
  }
  return bak;
}

function restore(bak) {
  for (const [rel, buf] of Object.entries(bak)) fs.writeFileSync(path.join(root, rel), buf);
}

async function shoot(page, tag) {
  await page.goto(`http://127.0.0.1:${page.__port}/?v=${tag}&th=1`, { waitUntil: 'domcontentloaded', timeout: 90000 });
  await page.evaluate(() => {
    localStorage.setItem('qhhue_intro_off', '1');
    sessionStorage.setItem('qh_mobile_fs_dismiss', '1');
    document.getElementById('introOverlay')?.remove();
    document.body.classList.remove('intro-open');
    document.getElementById('overviewPanel')?.setAttribute('hidden', '');
    document.body.classList.remove('overview-open');
  });
  await page.evaluate(() => {
    document.getElementById('btnOverviewClose')?.click();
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
  // Bật thửa + tìm tờ 25 / thửa 65 phường Trường An
  await page.evaluate(() => {
    const chk = document.getElementById('chk_cadastre');
    if (chk && !chk.checked) chk.click();
  });
  await page.waitForTimeout(1500);
  await page.evaluate(async () => {
    const { map, refreshQhpkTiles } = await import('./js/mapEngine.js');
    window.__qhMap = map;
    window.__qhRefresh = refreshQhpkTiles;
  });
  await page.evaluate(({ lat, lng, z }) => {
    document.getElementById('overviewPanel')?.setAttribute('hidden', '');
    document.body.classList.remove('overview-open', 'intro-open');
    document.getElementById('introOverlay')?.remove();
    window.__qhMap?.setView([lat, lng], z, { animate: false });
    window.__qhMap?.fire('moveend');
    window.__qhRefresh?.();
  }, SITE);
  await page.waitForTimeout(3500);
  // Mở đúng thửa tại tâm (tờ 25 / thửa 65)
  await page.evaluate(async ({ lat, lng }) => {
    const { openParcelAt } = await import('./js/cadastreLayer.js');
    await openParcelAt(window.L.latLng(lat, lng), window.__qhMap, {});
  }, SITE);
  await page.waitForTimeout(3000);
  await page.evaluate(() => {
    document.querySelector('.cad-plan-btn')?.click();
  });
  await page.waitForTimeout(8000);
  // Khóa khung đúng thửa
  await page.evaluate(({ lat, lng, z }) => {
    window.__qhMap?.setView([lat, lng], z, { animate: false });
  }, SITE);
  await page.waitForTimeout(1500);
  await page.evaluate(({ tag }) => {
    document.getElementById('__qhShotBadge')?.remove();
    const el = document.createElement('div');
    el.id = '__qhShotBadge';
    el.style.cssText = 'position:fixed;left:12px;bottom:12px;z-index:99999;max-width:540px;padding:10px 12px;border-radius:8px;background:rgba(15,23,42,.92);color:#f8fafc;font:12px/1.35 ui-sans-serif,system-ui,sans-serif;pointer-events:none';
    el.innerHTML = `<b>${tag.toUpperCase()}</b> · Thửa 65 tờ 25 · CQP · Phan Bội Châu<br>QHCT Đàn Nam Giao · Đất giáo dục GD-3 · key 4-TH`;
    document.body.appendChild(el);
  }, { tag });
  const file = path.join(SHOT_DIR, `qhpk-thua65-giaoduc-${tag}.png`);
  await page.screenshot({ path: file, fullPage: false });
  console.log(file);
  return file;
}

fs.mkdirSync(SHOT_DIR, { recursive: true });
const chrome = [
  process.env.CHROME_PATH,
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe'
].find((p) => p && fs.existsSync(p));
if (!chrome) throw new Error('Không tìm thấy Chrome');
const chromium = await loadChromium();

const shots = [];
let bak = null;
try {
  bak = swapMain();
  const server = await startServer();
  const port = server.address().port;
  const browser = await chromium.launch({ executablePath: chrome, headless: true, args: ['--no-sandbox'] });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    page.__port = port;
    shots.push(await shoot(page, 'before'));
  } finally {
    await browser.close();
    server.close();
  }
} finally {
  if (bak) restore(bak);
}

{
  const server = await startServer();
  const port = server.address().port;
  const browser = await chromium.launch({ executablePath: chrome, headless: true, args: ['--no-sandbox'] });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    page.__port = port;
    shots.push(await shoot(page, 'after'));
  } finally {
    await browser.close();
    server.close();
  }
}

console.log(JSON.stringify({ ok: true, shots }, null, 2));
