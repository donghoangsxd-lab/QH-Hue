/**
 * Ảnh bảng Quy chế (trục E – L01): desktop + phone + PDF trang 174 sau bấm tr.172.
 *   node scripts/shot-quyche-table.mjs
 *   SHOT_QC_BEFORE=1 — chụp trước khi sửa (main UI)
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pub = path.join(root, 'public');
const outDir = path.join(root, 'docs/screenshots/quyche-table');
const before = process.env.SHOT_QC_BEFORE === '1';
const quickOnly = process.env.SHOT_QC_QUICK_ONLY === '1';
const suffix = before ? 'before' : 'after';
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

async function openL01(page) {
  await page.evaluate(async () => {
    document.body.classList.remove('right-collapsed');
    const cn = await import('./js/chuyenNganh.js');
    cn.showAxis?.('kientruc', { openPanel: true, url: false, keepCamera: true });
  });
  await page.waitForFunction(() => document.getElementById('archTabSelect') && document.querySelector('#axisKienTruc .project-row, #axisKienTruc .qc-header-card'), { timeout: 120000 });
  await page.evaluate(() => {
    const sel = document.getElementById('archTabSelect');
    sel.value = 'quyche';
    sel.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await page.waitForSelector('.qc-header-card', { timeout: 120000 });
  await page.locator('[data-qc-tab="loaict"]').click();
  await page.locator('[data-qc-sel-loai="L01"]').click();
  await page.waitForSelector('.qc-chi-tieu-table', { timeout: 60000 });
  await page.waitForTimeout(400);
}

async function shotPanel(page, name) {
  const file = path.join(outDir, `${name}.png`);
  await page.locator('#layerMain').screenshot({ path: file, type: 'png' });
  console.log('shot', name, Math.round(fs.statSync(file).size / 1024), 'KB');
}

async function boot(page, vw, vh) {
  await page.setViewportSize({ width: vw, height: vh });
  page.on('pageerror', (err) => console.error('pageerror:', err.message));
  await page.goto(`${base}/?truc=kientruc&engine=leaflet`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.waitForFunction(() => !!document.getElementById('layerMain'), { timeout: 60000 });
  await page.waitForTimeout(4000);
  await closeIntro(page);
  await page.waitForFunction(() => !!document.querySelector('#layerMagTrack [data-main-tab]'), { timeout: 60000 });
}

try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await boot(page, 1440, 900);
  await openL01(page);

  await page.locator('.qc-chi-tieu-table').first().scrollIntoViewIfNeeded();
  await shotPanel(page, `desktop-quick-table-${suffix}`);

  if (!quickOnly) {
    await page.locator('.qc-chi-tieu-table').nth(1).scrollIntoViewIfNeeded();
    await shotPanel(page, `desktop-chitieu-table-${suffix}`);
  }

  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(300);
  await page.locator('.qc-chi-tieu-table').first().scrollIntoViewIfNeeded();
  await shotPanel(page, `phone-quick-table-${suffix}`);
  if (!quickOnly) {
    await page.locator('.qc-chi-tieu-table').nth(1).scrollIntoViewIfNeeded();
    await shotPanel(page, `phone-chitieu-table-${suffix}`);
  }

  if (!before && !quickOnly) {
    const linkSel = '.qc-chi-tieu-table [data-qc-printed-page="172"], .qc-chi-tieu-table [data-qc-page="172"]';
    await page.locator(linkSel).first().click();
    const frame = page.locator('#decisionView:not([hidden]) [data-decision-frame]');
    await frame.waitFor({ state: 'visible', timeout: 60000 });
    await page.waitForFunction(() => {
      const f = document.querySelector('#decisionView [data-decision-frame]');
      const src = f && (f.getAttribute('src') || '');
      return !!(f && !f.hidden && /^blob:/i.test(src) && /#page=174/i.test(src));
    }, { timeout: 90000 });
    await page.waitForTimeout(1500);
    const pdfFile = path.join(outDir, 'pdf-page-174-after-tr172.png');
    await page.locator('#decisionView').screenshot({ path: pdfFile, type: 'png' });
    console.log('shot pdf-page-174-after-tr172', Math.round(fs.statSync(pdfFile).size / 1024), 'KB');
  }

  await page.close();
} finally {
  await browser.close();
  server.close();
}

console.log('done', outDir);