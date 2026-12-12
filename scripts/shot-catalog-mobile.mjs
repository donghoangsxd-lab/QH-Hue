#!/usr/bin/env node
/**
 * Ảnh panel danh mục đồ án — responsive điện thoại (Workers preview nhánh).
 * node scripts/shot-catalog-mobile.mjs
 *   --base=https://cursor-catalog-mobile-responsive-719e-qh-hue.donghoangsxd.workers.dev
 */
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(path.join(root, 'package.json'));

function arg(name, fb = '') {
  const h = process.argv.find((a) => a.startsWith(`--${name}=`));
  return h ? h.slice(name.length + 3) : fb;
}

const USE_LOCAL = process.argv.includes('--local');
const BASE = (USE_LOCAL ? '' : (arg('base') || process.env.SHOT_BASE
  || 'https://cursor-catalog-mobile-responsive-719e-qh-hue.donghoangsxd.workers.dev')).replace(/\/$/, '');
const OUT = path.join(root, 'docs/screenshots/catalog-mobile');
const SHELL_EXPECT = '20261213e';

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2'
};

async function startLocalServer() {
  const pub = path.join(root, 'public');
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    if (url.pathname.startsWith('/api/')) {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end('{}');
      return;
    }
    if (url.pathname.startsWith('/gcs/')) {
      res.writeHead(200, { 'content-type': 'application/json' });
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
  return { server, base: `http://127.0.0.1:${server.address().port}` };
}

function loadPw() {
  const cands = [
    path.join(root, 'node_modules/playwright-core'),
    'playwright-core'
  ];
  let last;
  for (const c of cands) {
    try { return require(c); } catch (e) { last = e; }
  }
  throw last || new Error('playwright-core missing');
}

function chromePath() {
  const local = process.env.LOCALAPPDATA || '';
  return [
    process.env.CHROME_PATH,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/chromium',
    path.join(local, 'ms-playwright', 'chromium-1259', 'chrome-win', 'chrome.exe'),
    path.join(local, 'ms-playwright', 'chromium-1169', 'chrome-win', 'chrome.exe')
  ].filter(Boolean).find((p) => fs.existsSync(p));
}

async function waitShell(base) {
  const url = `${base}/js/gbaVersion.js`;
  const deadline = Date.now() + 600_000;
  while (Date.now() < deadline) {
    try {
      const t = await fetch(url, { cache: 'no-store' }).then((r) => r.text());
      const m = /SHELL_V\s*=\s*'([^']+)'/.exec(t);
      if (m?.[1] === SHELL_EXPECT) return m[1];
      console.log('[waitShell]', m?.[1] || 'no-match', '≠', SHELL_EXPECT);
    } catch (e) {
      console.log('[waitShell] fetch err', e.message);
    }
    await new Promise((r) => setTimeout(r, 12_000));
  }
  throw new Error(`preview chưa có SHELL_V=${SHELL_EXPECT}`);
}

async function closeIntro(page) {
  await page.evaluate(() => {
    document.getElementById('btnCloseOverview')?.click();
    document.getElementById('whatsNewClose')?.click();
    document.body.classList.remove('overview-open');
  });
  await page.waitForTimeout(300);
}

async function openBottom(page) {
  await page.evaluate(() => {
    document.body.classList.remove('bottom-collapsed', 'bottom-max');
    document.getElementById('btnExpandBottomPanel')?.click();
  });
  await page.waitForTimeout(500);
}

async function prepCatalog(page, mobile) {
  await page.evaluate(async (asPhone) => {
    document.documentElement.classList.toggle('is-phone', !!asPhone);
    document.body.classList.remove('right-collapsed');
    const cn = await import('./js/chuyenNganh.js');
    cn.showAxis?.('quyhoach', { openPanel: true, url: false, keepCamera: true });
    const dock = await import('./js/bottomDockAxis.js');
    await dock.applyBottomDockAxis('quyhoach', { closeCatalog: true });
    const sel = document.getElementById('qhLevelSelect');
    if (sel) {
      sel.value = 'qhpk';
      sel.dispatchEvent(new Event('change', { bubbles: true }));
    }
  }, mobile);
  await page.waitForTimeout(1200);
  await page.evaluate(() => document.getElementById('btnOpenCatalogPlan')?.click());
  await page.waitForFunction(
    () => document.body.classList.contains('catalog-table-on')
      && !document.getElementById('catalogTableHost')?.hidden,
    { timeout: 45_000 }
  );
  await page.waitForFunction(
    () => (document.querySelectorAll('#catalogTable tbody tr').length || 0) >= 3,
    { timeout: 60_000 }
  );
  await page.waitForTimeout(1500);
  await page.evaluate(() => window.dispatchEvent(new Event('resize')));
  await page.waitForTimeout(200);
}

async function assertCompactFold(page, expectFolded = true) {
  const st = await page.evaluate(() => ({
    w: window.innerWidth,
    h: window.innerHeight,
    catalogOn: document.body.classList.contains('catalog-table-on'),
    bottomMax: document.body.classList.contains('bottom-max'),
    chartsHidden: document.getElementById('catalogCharts')?.hidden,
    compact: document.body.classList.contains('catalog-compact-view'),
    folded: document.body.classList.contains('catalog-charts-folded'),
    btnHidden: document.getElementById('btnCatalogToggleCharts')?.hidden,
    chartsDisplay: document.getElementById('catalogCharts')
      ? getComputedStyle(document.getElementById('catalogCharts')).display
      : null
  }));
  console.log('  compact fold', st);
  if (!st.compact) throw new Error('thiếu class catalog-compact-view trên màn compact');
  if (expectFolded && (!st.folded || st.chartsDisplay !== 'none')) {
    throw new Error(`biểu đồ phải gập (folded=${st.folded}, display=${st.chartsDisplay})`);
  }
  if (expectFolded && st.btnHidden) throw new Error('nút mở biểu đồ phải hiện');
}

async function waitMapReady(page) {
  await page.waitForFunction(() => {
    const c = document.querySelector('.maplibregl-canvas, .leaflet-tile-loaded');
    return !!c;
  }, { timeout: 90_000 }).catch(() => {});
  await page.waitForTimeout(2500);
}

async function assertRows(page, minVisible = 3) {
  const info = await page.evaluate(() => {
    const host = document.getElementById('catalogTableScroll');
    if (!host) return { visible: 0, total: 0, scrollH: 0 };
    const rows = host.querySelectorAll('tbody tr:not(.catalog-group-row)');
    let visible = 0;
    const vr = host.getBoundingClientRect();
    rows.forEach((tr) => {
      const r = tr.getBoundingClientRect();
      if (r.height > 2 && r.bottom > vr.top + 2 && r.top < vr.bottom - 2) visible += 1;
    });
    return { visible, total: rows.length, scrollH: vr.height, scrollTop: host.scrollTop };
  });
  console.log('  catalog rows', info);
  if (info.total < minVisible) throw new Error(`cần ≥${minVisible} dòng trong tbody, có ${info.total}`);
  if (info.scrollH < 72) throw new Error(`vùng cuộn bảng quá thấp (${info.scrollH}px)`);
  if (info.visible < minVisible) {
    await page.evaluate(() => {
      const host = document.getElementById('catalogTableScroll');
      host?.scrollTo(0, 0);
    });
    await page.waitForTimeout(200);
    const n2 = await page.evaluate(() => {
      const host = document.getElementById('catalogTableScroll');
      const vr = host.getBoundingClientRect();
      let visible = 0;
      host.querySelectorAll('tbody tr:not(.catalog-group-row)').forEach((tr) => {
        const r = tr.getBoundingClientRect();
        if (r.height > 2 && r.bottom > vr.top + 2 && r.top < vr.bottom - 2) visible += 1;
      });
      return visible;
    });
    if (n2 < minVisible) throw new Error(`cần ≥${minVisible} dòng trong vùng cuộn, có ${n2} (scrollH ${info.scrollH})`);
  }
}

async function shot(page, name) {
  fs.mkdirSync(OUT, { recursive: true });
  const file = path.join(OUT, `${name}.png`);
  await page.screenshot({ path: file, type: 'png', fullPage: false });
  console.log('shot', name, Math.round(fs.statSync(file).size / 1024), 'KB');
}

const pw = loadPw();
let base = BASE;
let localServer;
if (USE_LOCAL) {
  localServer = await startLocalServer();
  base = localServer.base;
  const localShell = /SHELL_V\s*=\s*'([^']+)'/.exec(
    fs.readFileSync(path.join(root, 'public/js/gbaVersion.js'), 'utf8')
  )?.[1];
  if (localShell !== SHELL_EXPECT) throw new Error(`local SHELL_V ${localShell} ≠ ${SHELL_EXPECT}`);
  console.log('local shell', localShell);
} else {
  console.log('preview shell', await waitShell(base));
}

const browser = await pw.chromium.launch({
  executablePath: chromePath(),
  headless: true,
  args: ['--no-sandbox', '--disable-gpu', '--use-gl=swiftshader']
});
try {
  const cases = [
    { w: 390, h: 844, tag: '390x844-portrait', mobile: true, minRows: 3, checkFold: true },
    { w: 844, h: 390, tag: '844x390-landscape', mobile: true, minRows: 5, checkFold: true },
    { w: 1024, h: 473, tag: '1024x473-landscape', mobile: true, minRows: 3, checkFold: true },
    { w: 1440, h: 900, tag: '1440x900-desktop', mobile: false, minRows: 3, checkFold: false }
  ];

  for (const { w, h, tag, mobile, minRows, checkFold } of cases) {
    const context = await browser.newContext({
      serviceWorkers: 'block',
      viewport: { width: w, height: h },
      hasTouch: mobile,
      isMobile: mobile,
      deviceScaleFactor: 1
    });
    const page = await context.newPage();
    await page.goto(`${base}/?truc=quyhoach`, { waitUntil: 'domcontentloaded', timeout: 120_000 });
    await page.waitForFunction(() => !!document.getElementById('bottomPanel'), { timeout: 90_000 });
    await page.waitForTimeout(2500);
    if (!mobile) await waitMapReady(page);
    await closeIntro(page);
    await openBottom(page);
    await prepCatalog(page, mobile);
    if (checkFold) await assertCompactFold(page, true);
    await assertRows(page, minRows);
    await shot(page, `catalog-plan-${tag}`);
    await context.close();
  }

  {
    const context = await browser.newContext({
      serviceWorkers: 'block',
      viewport: { width: 844, height: 390 },
      hasTouch: true,
      isMobile: true,
      deviceScaleFactor: 1
    });
    const page = await context.newPage();
    await page.goto(`${base}/?truc=quyhoach`, { waitUntil: 'domcontentloaded', timeout: 120_000 });
    await page.waitForTimeout(2500);
    await closeIntro(page);
    await openBottom(page);
    await prepCatalog(page, true);
    await page.click('#btnCatalogToggleCharts');
    await page.waitForFunction(
      () => document.body.classList.contains('catalog-charts-user-open'),
      { timeout: 5000 }
    );
    await page.waitForTimeout(800);
    await shot(page, 'catalog-plan-844x390-charts-expanded');
    await context.close();
  }
} finally {
  await browser.close();
  localServer?.server?.close();
}

console.log('done', OUT);