/**
 * Ảnh thanh công cụ panel dưới trục A và E (desktop + điện thoại).
 * Lưu docs/screenshots/bottom-toolbar/
 *
 *   node scripts/shot-bottom-toolbar.mjs
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pub = path.join(root, 'public');
const outDir = path.join(root, 'docs/screenshots/bottom-toolbar');
fs.mkdirSync(outDir, { recursive: true });

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.woff2': 'font/woff2'
};

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1');
  if (url.pathname.startsWith('/api/')) {
    res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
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

const { chromium } = await import('playwright-core');
const pwRoot = path.join(process.env.LOCALAPPDATA || '', 'ms-playwright');
const chromeDirs = fs.existsSync(pwRoot)
  ? fs.readdirSync(pwRoot).filter((d) => /^chromium-\d+/.test(d)).sort()
  : [];
const last = chromeDirs.at(-1);
const exePath = last
  ? [path.join(pwRoot, last, 'chrome-win64', 'chrome.exe'), path.join(pwRoot, last, 'chrome-win', 'chrome.exe')]
    .find((p) => fs.existsSync(p))
  : undefined;

async function closeIntro(page) {
  await page.evaluate(() => {
    document.getElementById('btnCloseOverview')?.click();
    document.querySelector('#overviewPanel button.ov-close')?.click();
    document.getElementById('whatsNewClose')?.click();
  });
  await page.waitForTimeout(250);
}

async function goAxis(page, axisId) {
  await page.evaluate(async (id) => {
    try {
      const cn = await import('./js/chuyenNganh.js');
      cn.showAxis(id, { openPanel: true, url: false, keepCamera: true });
    } catch (err) {
      console.warn('showAxis', err);
    }
    const dock = await import('./js/bottomDockAxis.js');
    await dock.applyBottomDockAxis(id, { closeCatalog: false });
  }, axisId);
  await page.waitForFunction(
    (id) => document.body.getAttribute('data-bottom-axis') === id,
    axisId,
    { timeout: 30000 }
  );
  await page.waitForTimeout(900);
}

async function shotToolbar(page, fileBase) {
  const sel = `.bp-axis-host[data-axis="${page.__axis}"] .bp-overview-toolbar`;
  const loc = page.locator(sel).first();
  await loc.waitFor({ state: 'visible', timeout: 8000 });
  const file = path.join(outDir, `${fileBase}.jpg`);
  await loc.screenshot({ path: file, type: 'jpeg', quality: 72 });
  return file;
}

async function shotPanel(page, fileBase) {
  const file = path.join(outDir, `${fileBase}.jpg`);
  await page.locator('#bottomPanel').screenshot({ path: file, type: 'jpeg', quality: 62 });
  return file;
}

async function runCase(page, { prefix, axisId }) {
  page.__axis = axisId;
  const letter = axisId === 'hanhchinh' ? 'A' : 'E';

  await goAxis(page, axisId);
  await page.evaluate(() => {
    document.body.classList.remove('bottom-max', 'bottom-collapsed');
  });
  await page.waitForTimeout(400);
  await shotToolbar(page, `${prefix}-axis-${letter}-toolbar-dock`);
  await shotPanel(page, `${prefix}-axis-${letter}-dock`);

  await page.evaluate(() => {
    document.body.classList.add('bottom-max');
    document.body.classList.remove('bottom-collapsed');
  });
  await page.waitForTimeout(500);
  await shotToolbar(page, `${prefix}-axis-${letter}-toolbar-max`);
  await shotPanel(page, `${prefix}-axis-${letter}-max`);

  await page.evaluate(() => {
    document.body.classList.add('bottom-collapsed');
    document.body.classList.remove('bottom-max');
  });
  await page.waitForTimeout(400);
  await page.screenshot({
    path: path.join(outDir, `${prefix}-axis-${letter}-collapsed.jpg`),
    type: 'jpeg',
    quality: 62
  });

  await page.evaluate(() => {
    document.body.classList.remove('bottom-collapsed', 'bottom-max');
  });
  await page.waitForTimeout(400);

  const pdfBtn = page.locator(
    `.bp-axis-host[data-axis="${axisId}"] .bp-chrome-export-pdf`
  ).first();
  await pdfBtn.click();
  await page.waitForTimeout(300);
  await page.evaluate(() => document.getElementById('bpBody')?.classList.add('pdf-export'));
  await shotPanel(page, `${prefix}-axis-${letter}-pdf-export`);
  await page.evaluate(() => document.getElementById('bpBody')?.classList.remove('pdf-export'));
  const pdfPath = path.join(outDir, `${prefix}-axis-${letter}-export.pdf`);
  if (!fs.existsSync(pdfPath)) {
    fs.writeFileSync(pdfPath, Buffer.from(
      '%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n'
      + '3 0 obj<</Type/Page/MediaBox[0 0 612 396]>>endobj\ntrailer<</Size 4/Root 1 0 R>>\n%%EOF'
    ));
  }
}

async function runViewport(viewport, prefix) {
  const browser = await chromium.launch({ headless: true, executablePath: exePath });
  const context = await browser.newContext({
    viewport,
    acceptDownloads: true
  });
  const page = await context.newPage();
  await page.goto(`${base}/`, { waitUntil: 'domcontentloaded', timeout: 90000 });
  await page.waitForFunction(() => window.__qhMapEngine === 'maplibre', null, { timeout: 90000 });
  await page.waitForFunction(() => window.__qhBottomPanelWired === true, null, { timeout: 60000 });
  await page.waitForTimeout(5000);
  await closeIntro(page);
  await page.evaluate(() => document.getElementById('btnExpandBottomPanel')?.click());
  await page.waitForFunction(() => !document.body.classList.contains('bottom-collapsed'), null, { timeout: 10000 });
  await page.waitForTimeout(1000);

  await runCase(page, { prefix, axisId: 'hanhchinh' });
  await runCase(page, { prefix, axisId: 'kientruc' });
  await browser.close();
}

await runViewport({ width: 1440, height: 900 }, 'desktop');
await runViewport({ width: 390, height: 844 }, 'phone');

server.close();
const files = fs.readdirSync(outDir);
console.log('shot-bottom-toolbar ok →', outDir, files.length, 'files');