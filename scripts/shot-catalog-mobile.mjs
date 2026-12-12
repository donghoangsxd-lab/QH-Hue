#!/usr/bin/env node
/**
 * Ảnh panel danh mục đồ án — responsive điện thoại (Workers preview nhánh).
 * node scripts/shot-catalog-mobile.mjs
 *   --base=https://cursor-catalog-mobile-responsive-719e-qh-hue.donghoangsxd.workers.dev
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(path.join(root, 'package.json'));

function arg(name, fb = '') {
  const h = process.argv.find((a) => a.startsWith(`--${name}=`));
  return h ? h.slice(name.length + 3) : fb;
}

const BASE = (arg('base') || process.env.SHOT_BASE
  || 'https://cursor-catalog-mobile-responsive-719e-qh-hue.donghoangsxd.workers.dev').replace(/\/$/, '');
const OUT = path.join(root, 'docs/screenshots/catalog-mobile');
const SHELL_EXPECT = '20261213e';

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

async function prepCatalog(page) {
  await page.evaluate(async () => {
    document.documentElement.classList.add('is-phone');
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
  });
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
  await page.waitForTimeout(800);
}

async function assertRows(page) {
  const n = await page.evaluate(() => {
    const host = document.getElementById('catalogTableScroll');
    if (!host) return 0;
    const rows = host.querySelectorAll('tbody tr:not(.catalog-group-row)');
    let visible = 0;
    const vr = host.getBoundingClientRect();
    rows.forEach((tr) => {
      const r = tr.getBoundingClientRect();
      if (r.height > 2 && r.bottom > vr.top + 2 && r.top < vr.bottom - 2) visible += 1;
    });
    return visible;
  });
  console.log('  visible catalog rows in scroll box:', n);
  if (n < 3) throw new Error(`cần ≥3 dòng đồ án trong vùng cuộn, có ${n}`);
}

async function shot(page, name) {
  fs.mkdirSync(OUT, { recursive: true });
  const file = path.join(OUT, `${name}.png`);
  await page.screenshot({ path: file, type: 'png', fullPage: false });
  console.log('shot', name, Math.round(fs.statSync(file).size / 1024), 'KB');
}

const pw = loadPw();
const shell = await waitShell(BASE);
console.log('preview shell', shell);

const browser = await pw.chromium.launch({
  executablePath: chromePath(),
  headless: true,
  args: ['--no-sandbox', '--disable-gpu', '--use-gl=swiftshader']
});

try {
  const cases = [
    { w: 390, h: 844, tag: '390x844-portrait', mobile: true },
    { w: 1024, h: 473, tag: '1024x473-landscape', mobile: true },
    { w: 1440, h: 900, tag: '1440x900-desktop', mobile: false }
  ];

  for (const { w, h, tag, mobile } of cases) {
    const page = await browser.newPage({
      viewport: { width: w, height: h },
      hasTouch: mobile,
      isMobile: mobile,
      deviceScaleFactor: 1
    });
    await page.goto(`${BASE}/?truc=quyhoach`, { waitUntil: 'domcontentloaded', timeout: 120_000 });
    await page.waitForFunction(() => !!document.getElementById('bottomPanel'), { timeout: 90_000 });
    await page.waitForTimeout(2500);
    await closeIntro(page);
    await openBottom(page);
    await prepCatalog(page);
    if (mobile) await assertRows(page);
    await shot(page, `catalog-plan-${tag}`);
    await page.close();
  }
} finally {
  await browser.close();
}

console.log('done', OUT);