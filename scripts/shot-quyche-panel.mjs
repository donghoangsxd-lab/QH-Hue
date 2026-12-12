/**
 * Ảnh chứng minh tab Quy chế kiến trúc (trục E).
 * Lưu docs/screenshots/quyche-panel/
 *
 *   node scripts/shot-quyche-panel.mjs
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pub = path.join(root, 'public');
const outDir = path.join(root, 'docs/screenshots/quyche-panel');
fs.mkdirSync(outDir, { recursive: true });

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.webp': 'image/webp',
  '.png': 'image/png'
};

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1');
  if (url.pathname.startsWith('/api/')) {
    res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    res.end('{}');
    return;
  }
  if (url.pathname.startsWith('/gcs/')) {
    res.writeHead(404);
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
  res.writeHead(200, { 'content-type': TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
});

await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;

function pathToFileUrl(p) {
  const u = path.resolve(p).replace(/\\/g, '/');
  return u.startsWith('/') ? `file://${u}` : `file:///${u}`;
}

async function loadChromium() {
  try {
    const mod = await import('playwright-core');
    return mod.chromium || mod.default.chromium;
  } catch { /* */ }
  const prefix = process.env.TEMP || process.env.TMP || '/tmp';
  const candidate = path.join(prefix, 'node_modules', 'playwright-core', 'index.js');
  if (!fs.existsSync(candidate)) {
    spawnSync('npm', ['install', '--prefix', prefix, 'playwright-core@1.49.1', '--no-save', '--silent'], {
      stdio: 'inherit',
      shell: true
    });
  }
  const mod = await import(pathToFileUrl(candidate));
  return mod.chromium || mod.default.chromium;
}

function chromePath() {
  if (process.env.CHROME_PATH && fs.existsSync(process.env.CHROME_PATH)) return process.env.CHROME_PATH;
  const guesses = [
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/chromium'
  ];
  return guesses.find((p) => fs.existsSync(p));
}

const chromium = await loadChromium();
const browser = await chromium.launch({
  executablePath: chromePath(),
  headless: true,
  args: ['--no-sandbox', '--disable-gpu', '--use-gl=swiftshader']
});

async function closeIntro(page) {
  await page.evaluate(() => {
    document.getElementById('btnCloseOverview')?.click();
    document.getElementById('whatsNewClose')?.click();
    document.body.classList.remove('overview-open');
  });
  await page.waitForTimeout(200);
}

async function openQuyCheTab(page) {
  await page.evaluate(async () => {
    document.body.classList.remove('right-collapsed');
    const cn = await import('./js/chuyenNganh.js');
    cn.showAxis?.('kientruc', { openPanel: true, url: false, keepCamera: true });
  });
  await page.waitForFunction(() => {
    const sel = document.getElementById('archTabSelect');
    const pane = document.getElementById('layerPaneKienTruc');
    const ax = document.getElementById('axisKienTruc');
  const catalogReady = ax && /Danh mục|1152/.test(ax.textContent || '');
    return sel && !sel.hidden && pane && !pane.hidden && catalogReady;
  }, { timeout: 120000 });
  await page.evaluate(() => {
    const sel = document.getElementById('archTabSelect');
    if (!sel) return;
    sel.value = 'quyche';
    sel.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await page.waitForFunction(() => {
    const box = document.getElementById('axisKienTruc');
    return box && box.querySelector('.qc-header-card');
  }, { timeout: 120000 });
  await page.waitForTimeout(600);
}

async function shotPanel(page, name) {
  const loc = page.locator('#layerMain');
  const file = path.join(outDir, `${name}.png`);
  await loc.screenshot({ path: file, type: 'png' });
  console.log('shot', name, Math.round(fs.statSync(file).size / 1024), 'KB');
}

async function boot(page) {
  page.on('pageerror', (err) => console.error('pageerror:', err.message));
  await page.goto(`${base}/?truc=kientruc&engine=leaflet`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.waitForFunction(() => !!document.getElementById('layerMain'), { timeout: 60000 });
  await page.waitForTimeout(5000);
  await closeIntro(page);
  await page.waitForFunction(() => !!document.querySelector('#layerMagTrack [data-main-tab]'), { timeout: 60000 });
}

try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await boot(page);
  await openQuyCheTab(page);
  await shotPanel(page, 'desktop-header-mucluc');

  await page.locator('.qc-details').first().evaluate((el) => { el.open = true; });
  await page.waitForTimeout(200);
  await shotPanel(page, 'desktop-mucluc-open');

  await page.locator('[data-qc-tab="phamvi"]').click();
  await page.waitForTimeout(300);
  await shotPanel(page, 'desktop-theo-pham-vi');

  await page.locator('[data-qc-tab="loaict"]').click();
  await page.waitForTimeout(300);
  await page.locator('[data-qc-sel-loai="L01"]').click();
  await page.waitForTimeout(400);
  await shotPanel(page, 'desktop-loai-ct-l01-detail');

  await page.locator('[data-qc-sel-loai=""]').click();
  await page.waitForTimeout(200);
  await page.fill('[data-qc-search]', 'mái');
  await page.waitForTimeout(500);
  await shotPanel(page, 'desktop-search-mai');

  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(400);
  await shotPanel(page, 'mobile-quyche-tab');

  await page.close();
} finally {
  await browser.close();
  server.close();
}

console.log('done', outDir);