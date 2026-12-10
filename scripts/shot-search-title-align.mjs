/**
 * Chụp trước/sau căn ô tìm với hộp tiêu đề (MapLibre + Leaflet).
 * Đóng Giới thiệu, ẩn toast. Desktop 1440×900 + mobile 390×844.
 * Lưu docs/screenshots/search-title-align/
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pub = path.join(root, 'public');
const outDir = path.join(root, 'docs', 'screenshots', 'search-title-align');
const LIVE = 'https://qh-hue.donghoangsxd.workers.dev';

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
    if (rel === '/' || rel.endsWith('/')) rel = '/index.html';
    const file = path.normalize(path.join(pub, rel.replace(/^\//, '')));
    if (!file.startsWith(pub) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      res.writeHead(404);
      res.end('not found');
      return;
    }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
    res.end(fs.readFileSync(file));
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}

async function closeIntro(page) {
  await page.evaluate(() => {
    document.getElementById('btnOverviewClose')?.click();
    document.getElementById('overview')?.classList.remove('is-open');
    document.body.classList.remove('overview-open');
    document.getElementById('whatsNewPanel')?.setAttribute('hidden', '');
    document.querySelectorAll('.sw-update, .app-toast, [class*="toast"], .install-app, #installApp').forEach((el) => {
      el.style.display = 'none';
      el.setAttribute('hidden', '');
    });
  });
  await page.waitForTimeout(200);
}

/** Chờ khung tải biến hoặc ẩn hẳn — tránh --title-h bị cộng chiều cao notice. */
async function clearDataLoadNotice(page) {
  try {
    await page.waitForFunction(() => {
      const el = document.getElementById('dataLoadNotice');
      if (!el) return true;
      return el.hidden || el.getAttribute('aria-hidden') === 'true' || el.classList.contains('is-fading');
    }, { timeout: 12000 });
  } catch { /* hết hạn → ẩn tay */ }
  await page.evaluate(() => {
    const el = document.getElementById('dataLoadNotice');
    if (!el) return;
    el.hidden = true;
    el.classList.remove('is-docked', 'is-solo', 'is-fading');
    el.setAttribute('aria-hidden', 'true');
    el.style.display = 'none';
  });
  await page.waitForTimeout(100);
}

async function setTitleVisible(page, on) {
  await clearDataLoadNotice(page);
  const vp = page.viewportSize() || { width: 1440 };
  const phone = vp.width <= 500;
  await page.evaluate(({ show, phone: isPhone }) => {
    try { localStorage.setItem('qhhue_title_off', show ? '0' : '1'); } catch { /* ignore */ }
    document.body.className = 'right-collapsed bottom-collapsed';
    document.documentElement.classList.toggle('is-phone', isPhone);
    document.documentElement.classList.toggle('title-dismissed', !show);
    const title = document.getElementById('mapTitle');
    if (!show) {
      document.documentElement.style.setProperty('--title-h', '0px');
      document.documentElement.style.setProperty('--quick-gap', '0px');
      return;
    }
    document.documentElement.style.removeProperty('--quick-gap');
    if (title) {
      const sync = () => {
        const box = title.getBoundingClientRect();
        const h = Math.round(box.height || 58);
        const w = Math.round(box.width || 0);
        if (h > 8) document.documentElement.style.setProperty('--title-h', `${h}px`);
        if (w > 8) {
          document.documentElement.style.setProperty('--map-title-w', `${w}px`);
          document.documentElement.style.setProperty('--map-title-left', `${Math.round(box.left)}px`);
        }
      };
      sync();
      requestAnimationFrame(sync);
    }
  }, { show: on, phone });
  await page.waitForTimeout(350);
}

async function measure(page) {
  return page.evaluate(() => {
    const t = document.getElementById('mapTitle')?.getBoundingClientRect();
    const q = document.getElementById('quickLaunch')?.getBoundingClientRect();
    const dismissed = document.documentElement.classList.contains('title-dismissed');
    return {
      dismissed,
      title: t ? { left: t.left, right: t.right, top: t.top, bottom: t.bottom, width: t.width, height: t.height } : null,
      search: q ? { left: q.left, right: q.right, top: q.top, bottom: q.bottom, width: q.width, height: q.height } : null,
      gap: t && q ? +(q.top - t.bottom).toFixed(1) : null,
      leftDelta: t && q ? +(q.left - t.left).toFixed(1) : null,
      rightDelta: t && q ? +(q.right - t.right).toFixed(1) : null
    };
  });
}

async function waitMapIdle(page) {
  await page.waitForSelector('#quickLaunchInput', { timeout: 90000 });
  await page.waitForFunction(() => !!document.getElementById('mapTitle'), { timeout: 30000 });
  await closeIntro(page);
  await page.waitForTimeout(1500);
  // Chờ tile MapLibre/Leaflet — tránh chụp nền đen trên mobile.
  await page.evaluate(async () => {
    const ml = window.__maplibreMap || window.__qhMapLibre?.map;
    if (ml && typeof ml.once === 'function') {
      const waitIdle = () => new Promise((resolve) => {
        const done = () => resolve();
        if (ml.loaded && ml.loaded()) {
          ml.once('idle', done);
          setTimeout(done, 2500);
          return;
        }
        ml.once('idle', done);
        setTimeout(done, 8000);
      });
      await waitIdle();
      // Thêm một nhịp idle sau khi canvas đã vẽ.
      await new Promise((r) => setTimeout(r, 800));
      if (!ml.loaded || !ml.loaded()) await waitIdle();
      return;
    }
    const Lmap = window.__leafletMap || window.map;
    if (Lmap && typeof Lmap.whenReady === 'function') {
      await new Promise((resolve) => Lmap.whenReady(resolve));
      await new Promise((r) => setTimeout(r, 2000));
    }
  }).catch(() => {});
  await page.waitForTimeout(600);
}

async function shotCrop(page, fullPath, cropPath) {
  await page.screenshot({ path: fullPath, type: 'png' });
  const box = await page.evaluate(() => {
    const t = document.getElementById('mapTitle');
    const q = document.getElementById('quickLaunch');
    const els = [t, q].filter(Boolean);
    if (!els.length) return { x: 0, y: 0, width: 520, height: 200 };
    let left = Infinity; let top = Infinity; let right = 0; let bottom = 0;
    for (const el of els) {
      const r = el.getBoundingClientRect();
      left = Math.min(left, r.left);
      top = Math.min(top, r.top);
      right = Math.max(right, r.right);
      bottom = Math.max(bottom, r.bottom);
    }
    const pad = 24;
    return {
      x: Math.max(0, Math.floor(left - pad)),
      y: Math.max(0, Math.floor(top - pad)),
      width: Math.ceil(right - left + pad * 2),
      height: Math.ceil(bottom - top + pad * 2)
    };
  });
  await page.screenshot({ path: cropPath, type: 'png', clip: box });
}

async function runBase(page, baseUrl, engine, tag, viewport) {
  const q = engine === 'leaflet' ? 'engine=leaflet' : 'engine=maplibre';
  await page.setViewportSize(viewport);
  await page.goto(`${baseUrl}/?${q}&ll=16.4637,107.5909,12`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await waitMapIdle(page);

  const prefix = `${tag}-${engine}-${viewport.width}x${viewport.height}`;
  const metrics = {};

  await setTitleVisible(page, true);
  metrics.titleOn = await measure(page);
  await shotCrop(
    page,
    path.join(outDir, `${prefix}-title-on.png`),
    path.join(outDir, `${prefix}-title-on-crop.png`)
  );

  await setTitleVisible(page, false);
  metrics.titleOff = await measure(page);
  await shotCrop(
    page,
    path.join(outDir, `${prefix}-title-off.png`),
    path.join(outDir, `${prefix}-title-off-crop.png`)
  );

  console.log(JSON.stringify({ prefix, metrics }, null, 2));
  return metrics;
}

fs.mkdirSync(outDir, { recursive: true });
const chromium = await loadChromium();
const exe = chromePath();
const browser = await chromium.launch({
  executablePath: exe || undefined,
  args: ['--no-sandbox', '--disable-gpu']
});

const server = await startServer();
const port = server.address().port;
const local = `http://127.0.0.1:${port}`;

try {
  const page = await browser.newPage();
  // After local: desktop + mobile 360/390/414 (MapLibre). Leaflet chỉ 1440 + 390 để đối chiếu.
  const afterViews = [
    { width: 1440, height: 900 },
    { width: 360, height: 844 },
    { width: 390, height: 844 },
    { width: 414, height: 844 }
  ];
  for (const engine of ['maplibre', 'leaflet']) {
    const views = engine === 'maplibre' ? afterViews : [{ width: 1440, height: 900 }, { width: 390, height: 844 }];
    for (const viewport of views) {
      try {
        await runBase(page, local, engine, 'after', viewport);
      } catch (err) {
        console.warn('shot fail', 'after', engine, viewport.width, err && err.message || err);
      }
    }
  }
} finally {
  await browser.close();
  server.close();
}

console.log('shots →', outDir);
