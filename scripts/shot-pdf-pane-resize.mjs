/**
 * Ảnh khung PDF nội bộ: desktop mặc định, desktop mở rộng (tr.172 → tr.174), điện thoại full.
 *   node scripts/shot-pdf-pane-resize.mjs
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pub = path.join(root, 'public');
const outDir = path.join(root, 'docs/screenshots/pdf-pane-resize');
fs.mkdirSync(outDir, { recursive: true });

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.pdf': 'application/pdf'
};

const GCS = 'https://storage.googleapis.com/hue-infra-data-us/';
let quyChePdfBuf = null;

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1');
  if (url.pathname.startsWith('/api/')) {
    res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    res.end('{}');
    return;
  }
  if (url.pathname === '/gcs/kien-truc/tp-tp/quy-che.pdf') {
    try {
      if (!quyChePdfBuf) {
        const r = await fetch(GCS + 'kien-truc/tp-tp/quy-che.pdf');
        if (!r.ok) throw new Error(String(r.status));
        quyChePdfBuf = Buffer.from(await r.arrayBuffer());
      }
      res.writeHead(200, { 'content-type': 'application/pdf', 'cache-control': 'no-store' });
      res.end(quyChePdfBuf);
      return;
    } catch (e) {
      res.writeHead(502);
      res.end(String(e));
      return;
    }
  }
  if (url.pathname.startsWith('/gcs/')) {
    res.writeHead(404);
    res.end('nf');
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

async function openL01QuyChe(page) {
  await page.evaluate(async () => {
    document.body.classList.remove('right-collapsed');
    const cn = await import('./js/chuyenNganh.js');
    cn.showAxis?.('kientruc', { openPanel: true, url: false, keepCamera: true });
  });
  await page.waitForFunction(() => document.getElementById('archTabSelect'), { timeout: 120000 });
  await page.evaluate(() => {
    const sel = document.getElementById('archTabSelect');
    sel.value = 'quyche';
    sel.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await page.waitForSelector('.qc-header-card', { timeout: 120000 });
  await page.locator('[data-qc-tab="loaict"]').click();
  await page.locator('[data-qc-sel-loai="L01"]').click();
  await page.waitForSelector('.qc-chi-tieu-table', { timeout: 60000 });
}

async function clickTr172(page) {
  const linkSel = '.qc-chi-tieu-table [data-qc-printed-page="172"], .qc-chi-tieu-table [data-qc-page="172"]';
  await page.locator(linkSel).first().scrollIntoViewIfNeeded();
  await page.locator(linkSel).first().click();
  await page.waitForFunction(() => {
    const f = document.querySelector('#decisionView [data-decision-frame]');
    const src = f && (f.getAttribute('src') || '');
    return !!(f && !f.hidden && /^blob:/i.test(src) && /#page=174/i.test(src));
  }, { timeout: 120000 });
  await page.waitForTimeout(1500);
}

async function shotPane(page, name) {
  const file = path.join(outDir, `${name}.png`);
  await page.locator('#decisionView:not([hidden])').screenshot({ path: file, type: 'png' });
  console.log('shot', name, Math.round(fs.statSync(file).size / 1024), 'KB');
}

async function boot(page, vw, vh) {
  await page.setViewportSize({ width: vw, height: vh });
  await page.goto(`${base}/?truc=kientruc&engine=leaflet`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.waitForFunction(() => !!document.getElementById('layerMain'), { timeout: 60000 });
  await page.waitForTimeout(3500);
  await closeIntro(page);
}

try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await boot(page, 1440, 900);
  await openL01QuyChe(page);
  await clickTr172(page);
  await page.evaluate(() => {
    try { localStorage.removeItem('qhhue_decision_pane_w'); } catch { /* */ }
    const el = document.getElementById('decisionView');
    el?.classList.remove('is-expanded', 'has-custom-width');
    if (el) el.style.width = '';
  });
  await page.waitForTimeout(400);
  await shotPane(page, 'desktop-default-width');

  await page.evaluate(() => {
    const el = document.getElementById('decisionView');
    if (!el) return;
    el.classList.remove('is-expanded');
    el.classList.add('has-custom-width');
    const w = Math.min(Math.floor(window.innerWidth * 0.72), Math.floor(window.innerWidth * 0.9));
    el.style.width = `${Math.max(360, w)}px`;
    try { el.dispatchEvent(new Event('qh:pdf-pane-resize')); } catch { /* */ }
    const f = el.querySelector('[data-decision-frame]');
    if (f?.src) {
      const s = f.src;
      f.removeAttribute('src');
      requestAnimationFrame(() => { f.src = s; });
    }
  });
  await page.waitForTimeout(1000);
  await shotPane(page, 'desktop-widened-tr172-pdf');

  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(500);
  await page.evaluate(() => {
    const el = document.getElementById('decisionView');
    if (!el) return;
    el.hidden = false;
    el.classList.add('is-expanded');
    el.classList.remove('has-custom-width');
    el.style.width = '';
  });
  await page.waitForFunction(() => {
    const el = document.getElementById('decisionView');
    const f = el?.querySelector('[data-decision-frame]');
    return !!(el && !el.hidden && el.classList.contains('is-expanded') && f && !f.hidden && f.src);
  }, { timeout: 30000 });
  await page.waitForTimeout(800);
  await shotPane(page, 'phone-expanded');

  await page.close();
} finally {
  await browser.close();
  server.close();
}

console.log('done', outDir);