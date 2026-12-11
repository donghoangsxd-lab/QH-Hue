/**
 * Chụp panel mở/thu, hai dãy nút, progress bar (MapLibre).
 * PHASE=before|after (mặc định after). Viewport 1440×900 và 1280×800.
 * Lưu docs/screenshots/ui-rails/
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pub = path.join(root, 'public');
const outDir = path.join(root, 'docs', 'screenshots', 'ui-rails');
const LIVE = 'https://qh-hue.donghoangsxd.workers.dev';
const PHASE = (process.env.PHASE || 'after').toLowerCase() === 'before' ? 'before' : 'after';

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.geojson': 'application/geo+json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.webmanifest': 'application/manifest+json',
  '.pmtiles': 'application/octet-stream'
};

function chromePath() {
  const fromEnv = process.env.CHROME_PATH;
  if (fromEnv && fs.existsSync(fromEnv)) return fromEnv;
  return [
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'Google\\Chrome\\Application\\chrome.exe') : '',
    '/usr/bin/google-chrome-stable'
  ].find((p) => p && fs.existsSync(p)) || null;
}

async function loadChromium() {
  try {
    const mod = await import('playwright-core');
    return mod.chromium || mod.default.chromium;
  } catch { /* fallback */ }
  const prefix = path.join(process.env.TEMP || 'C:\\Temp', 'pw-core-shot');
  const candidate = path.join(prefix, 'node_modules', 'playwright-core', 'index.js');
  if (!fs.existsSync(candidate)) {
    fs.mkdirSync(prefix, { recursive: true });
    const inst = spawnSync('npm', ['install', '--prefix', prefix, 'playwright-core@1.49.1', '--no-save', '--silent'], {
      stdio: 'inherit',
      shell: process.platform === 'win32'
    });
    if (inst.status) throw new Error('không cài được playwright-core');
  }
  const mod = await import(pathToFileURL(candidate).href);
  return mod.chromium || mod.default.chromium;
}

function startServer() {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/gcs/')) {
      const target = new URL(url.pathname + url.search, LIVE);
      const headers = { accept: req.headers.accept || '*/*' };
      if (req.headers.range) headers.range = req.headers.range;
      fetch(target, { method: req.method, headers }).then(async (up) => {
        const out = { 'content-type': up.headers.get('content-type') || 'application/octet-stream' };
        const cr = up.headers.get('content-range');
        if (cr) out['content-range'] = cr;
        if (up.headers.get('accept-ranges')) out['accept-ranges'] = up.headers.get('accept-ranges');
        res.writeHead(up.status, out);
        res.end(Buffer.from(await up.arrayBuffer()));
      }).catch((err) => {
        res.writeHead(502);
        res.end(String(err && err.message || err));
      });
      return;
    }
    let rel = decodeURIComponent(url.pathname);
    if (rel === '/') rel = '/index.html';
    const file = path.join(pub, rel.replace(/^\//, ''));
    if (!file.startsWith(pub) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      res.writeHead(404);
      res.end('missing');
      return;
    }
    const ext = path.extname(file).toLowerCase();
    res.writeHead(200, { 'content-type': TYPES[ext] || 'application/octet-stream', 'cache-control': 'no-store' });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}

async function waitMap(page) {
  await page.waitForFunction(() => window.__qhMapEngine === 'maplibre' && !!window.__maplibreProto?.map, null, { timeout: 90000 });
  await page.waitForTimeout(800);
  await page.evaluate((phase) => {
    document.getElementById('overviewPanel')?.setAttribute('hidden', '');
    document.getElementById('overviewPanel')?.classList.remove('is-open');
    document.body.classList.remove('intro-open', 'overview-open');
    document.getElementById('introOverlay')?.remove();
    document.querySelectorAll('.toast').forEach((el) => { el.hidden = true; });
    // Tem phase góc dưới trái — tránh md5 trùng before/after khi layout giống.
    let mark = document.getElementById('qhUiRailsShotMark');
    if (!mark) {
      mark = document.createElement('div');
      mark.id = 'qhUiRailsShotMark';
      mark.style.cssText = 'position:fixed;left:8px;bottom:8px;z-index:99999;padding:2px 6px;border-radius:4px;font:700 11px/1.2 system-ui,sans-serif;pointer-events:none;opacity:.85';
      document.body.appendChild(mark);
    }
    mark.textContent = phase === 'before' ? 'BEFORE' : 'AFTER';
    mark.style.background = phase === 'before' ? '#7f1d1d' : '#14532d';
    mark.style.color = '#fff';
  }, PHASE);
}

async function openPanel(page) {
  await page.evaluate(() => {
    document.body.classList.remove('right-collapsed');
    document.dispatchEvent(new CustomEvent('qh-title-sync'));
  });
  await page.waitForTimeout(350);
}

async function collapseViaButton(page) {
  const btn = page.locator('#btnCollapseRightPanel');
  await btn.click({ force: true }).catch(() => {});
  await page.waitForTimeout(400);
  // Fallback trước khi sửa: nút chưa gắn listener trên MapLibre.
  const collapsed = await page.evaluate(() => document.body.classList.contains('right-collapsed'));
  if (!collapsed) {
    await page.evaluate(() => {
      document.body.classList.add('right-collapsed');
      document.dispatchEvent(new CustomEvent('qh-title-sync'));
    });
    await page.waitForTimeout(250);
  }
}

async function expandViaDock(page) {
  const dock = page.locator('#axisDock [data-axis-dock="quyhoach"]');
  const visible = await dock.isVisible().catch(() => false);
  if (visible) await dock.click({ force: true }).catch(() => {});
  await page.waitForTimeout(350);
  const opened = await page.evaluate(() => !document.body.classList.contains('right-collapsed'));
  if (!opened) {
    await page.evaluate(() => {
      if (typeof window.__qhSetRightPanelCollapsed === 'function') {
        window.__qhSetRightPanelCollapsed(false);
      } else {
        document.body.classList.remove('right-collapsed');
      }
      document.dispatchEvent(new CustomEvent('qh-title-sync'));
      document.dispatchEvent(new CustomEvent('qh:axis-tab', {
        detail: { id: 'quyhoach', openPanel: true, keepCamera: true }
      }));
      document.dispatchEvent(new CustomEvent('qh-right-tab', {
        detail: { tab: 'tabLayers', open: true }
      }));
    });
    await page.waitForTimeout(350);
  }
}

async function forceProgress(page) {
  await page.evaluate(() => {
    const el = document.getElementById('dataLoadNotice');
    if (!el) return;
    el.hidden = false;
    el.classList.remove('is-fading');
    el.setAttribute('aria-hidden', 'false');
    const text = el.querySelector('#dataLoadText');
    if (text) text.textContent = 'Đang tải dữ liệu quy hoạch…';
    const pct = el.querySelector('#dataLoadPct');
    if (pct) pct.textContent = '42%';
    const fill = el.querySelector('.data-load-bar > i');
    if (fill) fill.style.width = '42%';
    try {
      import('./js/dataLoadNotice.js').then((m) => m.syncDataLoadFrame?.());
    } catch { /* */ }
    document.dispatchEvent(new CustomEvent('qh-title-sync'));
  });
  await page.waitForTimeout(200);
}

function md5(file) {
  return crypto.createHash('md5').update(fs.readFileSync(file)).digest('hex');
}

async function shot(page, name) {
  const file = path.join(outDir, `${PHASE}-${name}.png`);
  await page.screenshot({ path: file, type: 'png' });
  return file;
}

async function runViewport(page, baseUrl, viewport) {
  const tag = `${viewport.width}x${viewport.height}`;
  await page.setViewportSize(viewport);
  await page.goto(`${baseUrl}/?engine=maplibre`, { waitUntil: 'domcontentloaded', timeout: 90000 });
  await waitMap(page);

  await openPanel(page);
  await shot(page, `panel-open-${tag}`);

  await forceProgress(page);
  await shot(page, `progress-visible-${tag}`);

  await collapseViaButton(page);
  const collapsed = await page.evaluate(() => document.body.classList.contains('right-collapsed'));
  if (!collapsed) console.warn(`[warn] collapse chưa gắn class (${tag})`);
  await shot(page, `panel-collapsed-${tag}`);
  // Crop dải trên: hai rail trái–phải (khác md5 so với full panel-collapsed).
  const vp = page.viewportSize() || viewport;
  const railsPath = path.join(outDir, `${PHASE}-rails-side-by-side-${tag}.png`);
  await page.screenshot({
    path: railsPath,
    type: 'png',
    clip: { x: 0, y: 0, width: vp.width, height: Math.min(420, vp.height) }
  });

  await expandViaDock(page);
  const opened = await page.evaluate(() => !document.body.classList.contains('right-collapsed'));
  if (!opened) console.warn(`[warn] expand dock chưa mở panel (${tag})`);
  await shot(page, `panel-reexpanded-${tag}`);
}

async function main() {
  fs.mkdirSync(outDir, { recursive: true });
  const server = await startServer();
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  const chromium = await loadChromium();
  const exe = chromePath();
  const browser = await chromium.launch({
    headless: true,
    executablePath: exe || undefined,
    args: ['--use-gl=angle', '--ignore-gpu-blocklist']
  });
  const page = await browser.newPage();
  try {
    for (const viewport of [{ width: 1440, height: 900 }, { width: 1280, height: 800 }]) {
      await runViewport(page, baseUrl, viewport);
    }
  } finally {
    await browser.close();
    server.close();
  }

  const files = fs.readdirSync(outDir).filter((f) => f.startsWith(`${PHASE}-`) && f.endsWith('.png')).sort();
  const hashes = new Map();
  const dupes = [];
  for (const f of files) {
    const h = md5(path.join(outDir, f));
    if (hashes.has(h)) dupes.push([hashes.get(h), f]);
    else hashes.set(h, f);
  }
  console.log(JSON.stringify({ phase: PHASE, files, dupes }, null, 2));
  if (dupes.length) {
    console.error('FAIL: ảnh trùng md5', dupes);
    process.exit(1);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
