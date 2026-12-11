/**
 * Ảnh chứng minh dock dưới theo trục A–F.
 * Lưu docs/screenshots/bottom-dock-axis/
 *
 *   node scripts/shot-bottom-dock-axis.mjs
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pub = path.join(root, 'public');
const outDir = path.join(root, 'docs/screenshots/bottom-dock-axis');
fs.mkdirSync(outDir, { recursive: true });

const AXES = [
  { id: 'hanhchinh', letter: 'A', title: 'ĐÔ THỊ THEO LOẠI' },
  { id: 'quyhoach', letter: 'B', title: 'ĐỒ ÁN THEO CẤP' },
  { id: 'hatang', letter: 'C', title: 'LỚP THEO NGÀNH' },
  { id: 'xahoi', letter: 'D', title: 'CƠ CẤU ĐẤT HẠ TẦNG' },
  { id: 'kientruc', letter: 'E', title: 'CÔNG TRÌNH THEO NHÓM' },
  { id: 'dautu', letter: 'F', title: 'DỰ ÁN THEO NHÓM' }
];

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.pbf': 'application/x-protobuf',
  '.pmtiles': 'application/octet-stream',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2'
};

const sampleWard = {
  data: [{
    Ten_Phuong: 'Phường Thuận Hóa',
    Dan_So_Vector: 12000,
    Dan_So_QH: 15000,
    Dien_Tich_Km2: 2.4,
    Cov_HT: { '1-CV': 42, '3-MN': 55 },
    Cov_QH: { '1-CV': 60, '3-MN': 70 },
    Scale_HT: { '1-CV': 80, '3-MN': 90 },
    Scale_QH: { '1-CV': 95, '3-MN': 100 }
  }],
  network: null
};

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1');
  if (url.pathname.startsWith('/api/')) {
    res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    if (url.searchParams.get('action') === 'getWardStats') {
      res.end(JSON.stringify(sampleWard));
      return;
    }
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
const base = `http://127.0.0.1:${server.address().port}`;

async function loadChromium() {
  try {
    const mod = await import('playwright-core');
    return mod.chromium || mod.default.chromium;
  } catch { /* */ }
  const prefix = process.env.TEMP || process.env.TMP || '/tmp';
  const candidate = path.join(prefix, 'node_modules', 'playwright-core', 'index.js');
  if (!fs.existsSync(candidate)) {
    const inst = spawnSync('npm', ['install', '--prefix', prefix, 'playwright-core@1.49.1', '--no-save', '--silent'], {
      stdio: 'inherit',
      shell: true
    });
    if (inst.status) throw new Error('không cài được playwright-core');
  }
  const mod = await import(pathToFileUrl(candidate));
  return mod.chromium || mod.default.chromium;
}

function pathToFileUrl(p) {
  const u = path.resolve(p).replace(/\\/g, '/');
  return u.startsWith('/') ? `file://${u}` : `file:///${u}`;
}

function chromePath() {
  if (process.env.CHROME_PATH && fs.existsSync(process.env.CHROME_PATH)) return process.env.CHROME_PATH;
  const pwRoot = path.join(process.env.LOCALAPPDATA || '', 'ms-playwright');
  if (fs.existsSync(pwRoot)) {
    const chromeDirs = fs.readdirSync(pwRoot).filter((d) => /^chromium-\d+/.test(d)).sort();
    const last = chromeDirs.at(-1);
    if (last) {
      const hits = [
        path.join(pwRoot, last, 'chrome-win64', 'chrome.exe'),
        path.join(pwRoot, last, 'chrome-win', 'chrome.exe')
      ];
      const hit = hits.find((p) => fs.existsSync(p));
      if (hit) return hit;
    }
  }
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
    document.querySelector('#overviewPanel button.ov-close, #overviewPanel [data-ov-close]')?.click();
    document.getElementById('whatsNewClose')?.click();
    document.body.classList.remove('overview-open');
  });
  await page.waitForTimeout(200);
}

async function openBottom(page) {
  await page.evaluate(() => {
    document.body.classList.remove('bottom-collapsed', 'bottom-max');
    document.getElementById('btnExpandBottomPanel')?.click();
    document.body.classList.remove('bottom-collapsed');
  });
  await page.waitForTimeout(400);
}

async function showAxis(page, id) {
  const letter = ({ hanhchinh: 'A', quyhoach: 'B', hatang: 'C', xahoi: 'D', kientruc: 'E', dautu: 'F' })[id];
  for (let attempt = 0; attempt < 4; attempt++) {
    await page.evaluate(async (axisId) => {
      document.body.classList.remove('right-collapsed');
      const cn = await import('./js/chuyenNganh.js');
      cn.showAxis?.(axisId, { openPanel: true, url: false, keepCamera: true });
      const dock = await import('./js/bottomDockAxis.js');
      await dock.applyBottomDockAxis(axisId, { closeCatalog: true });
    }, id);
    const ok = await page.waitForFunction((want, lettr) => {
      if (document.body.dataset.bottomAxis !== want) return false;
      const mag = document.querySelector('#layerMagTrack .is-current, #layerMag .is-current');
      const t = (mag?.textContent || '').trim();
      return !lettr || t.startsWith(`${lettr}.`) || t.includes(want);
    }, id, letter, { timeout: 6000 }).then(() => true).catch(() => false);
    if (ok) break;
    await page.waitForTimeout(700);
  }
  await page.waitForTimeout(500);
  // Khóa lại sau các listener async (tránh race E→A).
  await page.evaluate(async (axisId) => {
    const dock = await import('./js/bottomDockAxis.js');
    await dock.applyBottomDockAxis(axisId, { closeCatalog: false });
  }, id);
  const title = await page.evaluate(() => {
    const mag = document.querySelector('#layerMagTrack .is-current, #layerMag .is-current');
    return (mag?.textContent || '').trim() || document.body.dataset.bottomAxis;
  });
  console.log('  panel', title, 'dock', await page.evaluate(() => document.body.dataset.bottomAxis));
}

async function shot(page, name) {
  const file = path.join(outDir, `${name}.png`);
  await page.screenshot({ path: file, type: 'png' });
  console.log('shot', name, Math.round(fs.statSync(file).size / 1024), 'KB');
  return file;
}

async function boot(page, query = '') {
  await page.goto(`${base}/${query}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.waitForFunction(() => !!document.getElementById('bottomPanel'), { timeout: 60000 });
  await page.waitForTimeout(2500);
  await closeIntro(page);
  await openBottom(page);
  await page.waitForFunction(() => !!window.__qhBottomPanelWired || !!document.body.dataset.bottomAxis, { timeout: 30000 }).catch(() => {});
  // Đợi panel trục (initChuyenNganh) trước khi qh:axis-tab.
  await page.waitForFunction(() => !!document.querySelector('#layerMagTrack [data-main-tab], #axisDock [data-axis-dock]'), { timeout: 60000 }).catch(() => {});
  await page.waitForTimeout(800);
}

try {
  // 1) Sáu trục A–F @1440×900
  {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await boot(page);
    for (const ax of AXES) {
      await showAxis(page, ax.id);
      await page.waitForTimeout(500);
      const axisAttr = await page.evaluate(() => document.body.dataset.bottomAxis);
      console.log('axis', ax.id, '→', axisAttr);
      await shot(page, `01-axis-${ax.letter.toLowerCase()}-${ax.id}`);
    }
    // 2) F→A ngược
    for (const ax of [...AXES].reverse()) {
      await showAxis(page, ax.id);
      await shot(page, `02-back-${ax.letter.toLowerCase()}-${ax.id}`);
    }
    // 3) B levels
    await showAxis(page, 'quyhoach');
    for (const lv of ['qhc10', 'qhpk', 'qhct']) {
      await page.evaluate((level) => {
        const sel = document.getElementById('qhLevelSelect');
        if (sel) {
          sel.value = level;
          sel.dispatchEvent(new Event('change', { bubbles: true }));
        }
        document.dispatchEvent(new CustomEvent('qh:level', { detail: { level } }));
      }, lv);
      await page.waitForTimeout(600);
      await shot(page, `03-b-level-${lv}`);
    }
    // 4) B lot card (best-effort)
    await page.evaluate(() => {
      document.body.classList.add('plan-info-open');
      const slot = document.getElementById('planInfoSlot');
      if (slot) {
        slot.hidden = false;
        slot.innerHTML = '<div class="project-brief" style="padding:8px"><b>Thẻ lô (minh họa)</b><div>QHC đô thị TT Huế 2045</div></div>';
      }
    });
    await shot(page, '04-b-lot-card-open');
    await page.evaluate(() => {
      document.body.classList.remove('plan-info-open');
      const slot = document.getElementById('planInfoSlot');
      if (slot) { slot.hidden = true; slot.innerHTML = ''; }
    });
    // 5) D before/after unchanged titles
    await showAxis(page, 'xahoi');
    await shot(page, '05-d-before');
    await showAxis(page, 'quyhoach');
    await showAxis(page, 'xahoi');
    await shot(page, '05-d-after');
    // 6) Catalog B open/close
    await showAxis(page, 'quyhoach');
    await shot(page, '06-b-overview');
    await page.evaluate(() => document.getElementById('btnOpenCatalogPlan')?.click());
    await page.waitForTimeout(1200);
    await shot(page, '06-b-catalog-open');
    await page.evaluate(async () => {
      const mod = await import('./js/catalogTable.js');
      mod.closeCatalogTable();
    });
    await page.waitForTimeout(600);
    await shot(page, '06-b-catalog-closed-overview');
    // 7) Switch axis while catalog open → overview of new axis
    await page.evaluate(() => document.getElementById('btnOpenCatalogPlan')?.click());
    await page.waitForTimeout(800);
    await shot(page, '07-catalog-open-on-b');
    await showAxis(page, 'hanhchinh');
    await page.waitForTimeout(600);
    const stillCatalog = await page.evaluate(() => document.body.classList.contains('catalog-table-on'));
    console.log('catalog after axis switch', stillCatalog);
    await shot(page, '07-switch-to-a-closes-catalog');
    // 8) Collapsed on B
    await showAxis(page, 'quyhoach');
    await page.evaluate(() => {
      document.body.classList.add('bottom-collapsed');
    });
    await shot(page, '08-b-collapsed');
    await page.evaluate(() => {
      document.body.classList.remove('bottom-collapsed');
      document.getElementById('btnExpandBottomPanel')?.click();
    });
    await page.waitForTimeout(400);
    await shot(page, '08-b-expanded-again');
    await page.close();
  }

  // 9) Deep links
  for (const ax of AXES) {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await boot(page, `?truc=${ax.id}`);
    await page.waitForTimeout(2500);
    await openBottom(page);
    await page.waitForFunction((want) => document.body.dataset.bottomAxis === want, ax.id, { timeout: 20000 }).catch(() => {});
    const got = await page.evaluate(() => document.body.dataset.bottomAxis);
    console.log('deeplink', ax.id, '→', got);
    await shot(page, `09-deeplink-${ax.letter.toLowerCase()}-${ax.id}`);
    await page.close();
  }

  // 10) Responsive B + D
  for (const [w, h, tag] of [[1280, 800, '1280x800'], [390, 844, 'phone']]) {
    for (const ax of ['quyhoach', 'xahoi']) {
      const page = await browser.newPage({
        viewport: { width: w, height: h },
        hasTouch: w < 800,
        isMobile: w < 800
      });
      await boot(page, `?truc=${ax}`);
      await openBottom(page);
      await showAxis(page, ax);
      await shot(page, `10-${tag}-${ax}`);
      await page.close();
    }
  }

  console.log('done →', outDir);
} finally {
  await browser.close();
  server.close();
}
