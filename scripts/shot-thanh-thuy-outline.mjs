// Chụp lớp tổng quan QHCT quanh KĐT sinh thái Thanh Thủy (1440×900).
// BEFORE=1: không sanitize (patch tắt). Mặc định: bản đã sửa.
import http from 'http';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../public');
const shotDir = process.env.SHOT_DIR || path.join(process.env.USERPROFILE || '', 'cb57-shots');
const LIVE = 'https://qh-hue.donghoangsxd.workers.dev';
const BEFORE = process.env.BEFORE === '1';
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
  '.woff2': 'font/woff2'
};

function chromePath() {
  const fromEnv = process.env.CHROME_PATH;
  if (fromEnv && fs.existsSync(fromEnv)) return fromEnv;
  const candidates = [
    'C:\\\\Program Files\\\\Google\\\\Chrome\\\\Application\\\\chrome.exe',
    'C:\\\\Program Files (x86)\\\\Google\\\\Chrome\\\\Application\\\\chrome.exe',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium'
  ];
  return candidates.find((p) => fs.existsSync(p)) || null;
}

async function loadPlaywright() {
  try { return (await import('playwright-core')).default; }
  catch { return (await import('/tmp/node_modules/playwright-core/index.js')).default; }
}

function startServer() {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    if (url.pathname.startsWith('/api/')) {
      const target = new URL(url.pathname + url.search, LIVE);
      fetch(target, { method: req.method, headers: { accept: req.headers.accept || '*/*' } }).then(async (up) => {
        const headers = { 'content-type': up.headers.get('content-type') || 'application/octet-stream' };
        res.writeHead(up.status, headers);
        res.end(Buffer.from(await up.arrayBuffer()));
      }).catch((err) => {
        res.writeHead(502); res.end(String(err && err.message || err));
      });
      return;
    }
    let rel = decodeURIComponent(url.pathname);
    if (rel.endsWith('/')) rel += 'index.html';
    let file = path.normalize(path.join(root, rel));
    if (!file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      res.writeHead(404); res.end('not found'); return;
    }
    let body = fs.readFileSync(file);
    if (BEFORE && /projectFiles\.js$/i.test(file)) {
      let text = body.toString('utf8');
      text = text.replace(
        /state\.projectCatalog = sanitizeProjectCatalog\(merged\)\.projects;/,
        'state.projectCatalog = merged;'
      );
      body = Buffer.from(text, 'utf8');
    }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
    res.end(body);
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}

async function waitCatalog(page) {
  for (let i = 0; i < 60; i++) {
    const n = await page.evaluate(async () => {
      try { return (await import('./js/state.js')).state.projectCatalog?.length || 0; } catch { return 0; }
    });
    if (n > 20) return;
    await page.waitForTimeout(400);
  }
  throw new Error('Danh mục đồ án không tải');
}

async function closeIntro(page) {
  await page.evaluate(() => {
    document.getElementById('btnOverviewClose')?.click();
    document.getElementById('overview')?.classList.remove('is-open');
    document.body.classList.remove('overview-open');
  });
}

async function openQhct(page) {
  if (await page.evaluate(() => document.body.classList.contains('right-collapsed'))) {
    await page.click('#axisDock [data-axis-dock="quyhoach"]');
    await page.waitForFunction(() => !document.body.classList.contains('right-collapsed'));
  }
  const onAxis = await page.evaluate(() => document.querySelector('#layerMagTrack .is-current')?.dataset.mainTab === 'quyhoach');
  if (!onAxis) {
    await page.locator('#layerMagTrack .is-current').click({ force: true });
    await page.locator('#layerMagMenu:not([hidden]) [data-mag-go="quyhoach"]').click();
  }
  await page.locator('#qhLevelSelect').selectOption('qhct');
  await page.waitForFunction(() => document.body.dataset.level === 'qhct');
}

async function focusArea(page) {
  await page.evaluate(async () => {
    const { planMap, getViewMode } = await import('./js/planMap.js');
    const { map } = await import('./js/mapEngine.js');
    const { state } = await import('./js/state.js');
    const m = getViewMode() === 'QH' && planMap ? planMap : map;
    const hits = (state.projectCatalog || []).filter((p) => /sinh thái Thanh Thủy|sinh thái Thủy Thanh/i.test(String(p.tenQH || '')));
    const boxes = hits.map((p) => p.bbox).filter((b) => Array.isArray(b) && b.length === 4);
    if (!boxes.length) {
      m.setView([16.467, 107.6337], 15, { animate: false });
      return { n: hits.length, labels: [] };
    }
    const minx = Math.min(...boxes.map((b) => b[0]));
    const miny = Math.min(...boxes.map((b) => b[1]));
    const maxx = Math.max(...boxes.map((b) => b[2]));
    const maxy = Math.max(...boxes.map((b) => b[3]));
    m.fitBounds([[miny, minx], [maxy, maxx]], { padding: [60, 60], animate: false, maxZoom: 16 });
    const labels = [...m.getContainer().querySelectorAll('.project-label span')]
      .map((el) => el.innerText.replace(/\s+/g, ' ').trim())
      .filter((t) => /Thanh Thủy|Thủy Thanh|Thanh Thuy|Thuy Thanh/i.test(t));
    return { n: hits.length, labels, names: hits.map((p) => p.tenQH) };
  });
}

async function main() {
  const chrome = chromePath();
  if (!chrome) throw new Error('Không thấy Chrome');
  const pw = await loadPlaywright();
  const server = await startServer();
  const port = server.address().port;
  const browser = await pw.chromium.launch({ executablePath: chrome, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  try {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await ctx.newPage();
    await page.addInitScript(() => {
      localStorage.setItem('qhhue_intro_off', '1');
      sessionStorage.setItem('qh_mobile_fs_dismiss', '1');
    });
    await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.evaluate(async () => {
      if (navigator.serviceWorker) {
        const regs = await navigator.serviceWorker.getRegistrations();
        await Promise.all(regs.map((r) => r.unregister()));
      }
      if (window.caches) {
        const keys = await caches.keys();
        await Promise.all(keys.map((k) => caches.delete(k)));
      }
    });
    await page.reload({ waitUntil: 'domcontentloaded', timeout: 60000 });
    await waitCatalog(page);
    await closeIntro(page);
    await openQhct(page);
    await page.waitForTimeout(1200);
    const info = await focusArea(page);
    await page.waitForTimeout(800);
    fs.mkdirSync(shotDir, { recursive: true });
    const name = BEFORE ? 'thanh-thuy-before.png' : 'thanh-thuy-after.png';
    const file = path.join(shotDir, name);
    await page.screenshot({ path: file });
    console.log(JSON.stringify({ file, before: BEFORE, info }, null, 2));
    await ctx.close();
  } finally {
    await browser.close();
    await new Promise((r) => server.close(r));
  }
}

main().catch((err) => { console.error(err); process.exit(1); });
