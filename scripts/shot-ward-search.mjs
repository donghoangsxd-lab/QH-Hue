/**
 * Chụp tô ranh ô tìm nhanh (MapLibre): giữ trục B/D, đổi phường, xóa tìm, zoom ±2.
 * Viewport 1440×900 → docs/screenshots/ward-search/
 *
 *   node scripts/shot-ward-search.mjs
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pub = path.join(root, 'public');
const outDir = path.join(root, 'docs/screenshots/ward-search');
fs.mkdirSync(outDir, { recursive: true });

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.pbf': 'application/x-protobuf',
  '.pmtiles': 'application/octet-stream',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2'
};

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1');
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/gcs/')) {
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
  const type = TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream';
  res.writeHead(200, { 'content-type': type });
  fs.createReadStream(file).pipe(res);
});

await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;

async function loadPw() {
  const { createRequire } = await import('node:module');
  const { pathToFileURL } = await import('node:url');
  const tries = [
    () => import('playwright-core'),
    () => import('playwright'),
    () => createRequire(path.join(root, 'package.json'))('playwright-core'),
    async () => {
      const cand = path.join(root, '../QH-Hue/.cache/playwright-core/node_modules/playwright-core/index.js');
      return import(pathToFileURL(cand).href);
    }
  ];
  for (const t of tries) {
    try { return await t(); } catch { /* */ }
  }
  throw new Error('playwright missing');
}

function findChrome() {
  const local = process.env.LOCALAPPDATA || '';
  for (const c of [
    process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
    path.join(local, 'ms-playwright', 'chromium-1169', 'chrome-win', 'chrome.exe'),
    path.join(local, 'ms-playwright', 'chromium-1148', 'chrome-win', 'chrome.exe'),
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'
  ].filter(Boolean)) {
    if (fs.existsSync(c)) return c;
  }
  return undefined;
}

const LARGE = 'Phường Thuận Hóa';
const SMALL = 'Phường Vỹ Dạ';
const SECOND = 'Phường Phú Xuân';

async function prep(page) {
  await page.evaluate(() => {
    document.querySelectorAll('.ov-root, #overviewPanel, #whatsNewPanel, #maplibreProtoBar, .toast, #introOverlay')
      .forEach((el) => { el.hidden = true; el.style.display = 'none'; });
    document.body.classList.remove('intro-open', 'overview-open');
    try { localStorage.setItem('qhhue_intro_off', '1'); } catch { /* */ }
  });
}

async function waitMap(page) {
  await page.waitForFunction(() => {
    const m = window.__maplibreProto?.map;
    const axes = window.__maplibreAxes;
    return !!(m && (m.loaded?.() || m.isStyleLoaded?.())
      && axes?.syncAxisLayers && axes.bootSyncPending === false);
  }, null, { timeout: 120000 }).catch(() => {});
  await page.waitForTimeout(1000);
}

async function setAxis(page, id, level) {
  await page.locator(`#layerMagTrack [data-main-tab="${id}"]`).click({ force: true }).catch(() => {});
  await page.evaluate((axis) => {
    document.dispatchEvent(new CustomEvent('qh:axis-tab', {
      detail: { id: axis, openPanel: true, keepCamera: true }
    }));
    try { window.__maplibreShowAxis?.(axis); } catch { /* */ }
    try { window.showAxis?.(axis); } catch { /* */ }
  }, id);
  await page.waitForTimeout(700);
  if (level) {
    // selectOption giữ UI đúng cấp (gán .value thuần dễ bị boot sync đè về qhc25).
    await page.locator('#qhLevelSelect').selectOption(level).catch(() => {});
    await page.waitForTimeout(400);
    await page.evaluate(async (lv) => {
      try {
        const { setLevel } = await import('./js/mapLevel.js');
        setLevel(lv, { keepView: true });
      } catch {
        try { window.setLevel?.(lv, { keepView: true }); } catch { /* */ }
      }
      try { await window.__maplibreAxes?.syncAxisLayers?.('quyhoach', { level: lv }); } catch { /* */ }
    }, level);
    await page.waitForTimeout(1200);
    await page.waitForFunction((lv) => {
      const sel = document.getElementById('qhLevelSelect');
      return !sel || sel.value === lv;
    }, level, { timeout: 8000 }).catch(() => {});
  }
}

async function axisState(page) {
  return page.evaluate(() => {
    const main = document.getElementById('layerMain');
    const mag = document.querySelector('#layerMagTrack .is-current')?.dataset?.mainTab;
    return {
      active: main?.dataset?.active || mag || '',
      level: document.getElementById('qhLevelSelect')?.value || '',
      adminTab: document.getElementById('adminTabSelect')?.value || '',
      focusLayer: !!window.__maplibreProto?.map?.getLayer?.('ward-focus-line'),
      focusFeats: (() => {
        try {
          const src = window.__maplibreProto?.map?.getSource?.('ward-focus');
          return src?._data?.features?.length || 0;
        } catch { return -1; }
      })()
    };
  });
}

async function typeQuick(page, text) {
  const input = page.locator('#quickLaunchInput');
  await input.click({ clickCount: 3 });
  await input.fill('');
  await input.type(text, { delay: 25 });
  await page.waitForTimeout(450);
}

async function pickWard(page, name) {
  await typeQuick(page, name);
  await page.waitForTimeout(500);
  const picked = await page.evaluate((want) => {
    const list = document.getElementById('quickLaunchList');
    const items = [...(list?.querySelectorAll('.quick-launch-item') || [])];
    if (items.length) {
      const hit = items.find((el) => (el.textContent || '').includes(want)) || items[0];
      hit.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
      return true;
    }
    // Một kết quả: runSearch đã openResult.
    return !!(document.getElementById('quickLaunchInput')?.value);
  }, name);
  await page.waitForTimeout(1800);
  await page.waitForFunction(() => {
    const map = window.__maplibreProto?.map;
    return map && !map.isMoving?.();
  }, null, { timeout: 10000 }).catch(() => {});
  await page.waitForTimeout(400);
  return picked;
}

async function clearQuick(page) {
  await page.evaluate(() => {
    const input = document.getElementById('quickLaunchInput');
    if (!input) return;
    input.value = '';
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await page.waitForTimeout(500);
}

async function zoomBy(page, delta) {
  await page.evaluate((d) => {
    const map = window.__maplibreProto?.map;
    if (!map) return;
    map.easeTo({ zoom: map.getZoom() + d, duration: 0 });
  }, delta);
  await page.waitForTimeout(600);
}

async function shot(page, name) {
  const file = path.join(outDir, name);
  await page.screenshot({ path: file, fullPage: false });
  console.log('wrote', path.relative(root, file));
  return file;
}

const report = [];
const pw = await loadPw();
const browser = await pw.chromium.launch({
  headless: true,
  executablePath: findChrome(),
  args: ['--use-gl=angle', '--enable-webgl', '--ignore-gpu-blocklist', '--no-sandbox']
});

try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await page.addInitScript(() => {
    localStorage.setItem('qhhue_intro_off', '1');
    localStorage.setItem('qhhue_whats_new_seen', String(Date.now() + 86400000));
    sessionStorage.setItem('qh_mobile_fs_dismiss', '1');
  });
  await page.goto(`${base}/?engine=maplibre`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await waitMap(page);
  await prep(page);

  // --- Trục B · QHC 1/10.000 · phường lớn ---
  await setAxis(page, 'quyhoach', 'qhc10');
  await pickWard(page, LARGE);
  let st = await axisState(page);
  report.push({ shot: '01-axis-b-qhc10-thuan-hoa.png', ...st });
  if (st.active !== 'quyhoach') throw new Error(`axis B đổi thành ${st.active}`);
  if (st.level && st.level !== 'qhc10') throw new Error(`level đổi thành ${st.level}`);
  await shot(page, '01-axis-b-qhc10-thuan-hoa.png');

  await zoomBy(page, 2);
  st = await axisState(page);
  report.push({ shot: '02-axis-b-thuan-hoa-zoom-in2.png', ...st });
  await shot(page, '02-axis-b-thuan-hoa-zoom-in2.png');

  await zoomBy(page, -4);
  st = await axisState(page);
  report.push({ shot: '03-axis-b-thuan-hoa-zoom-out2.png', ...st });
  await shot(page, '03-axis-b-thuan-hoa-zoom-out2.png');

  // Đổi phường thứ hai
  await pickWard(page, SECOND);
  st = await axisState(page);
  report.push({ shot: '04-axis-b-phu-xuan.png', ...st });
  if (st.active !== 'quyhoach') throw new Error('đổi phường làm mất trục B');
  await shot(page, '04-axis-b-phu-xuan.png');

  // Xóa tìm → hết tô
  await clearQuick(page);
  st = await axisState(page);
  report.push({ shot: '05-axis-b-cleared.png', ...st });
  await shot(page, '05-axis-b-cleared.png');

  // --- Trục D · phường nhỏ ---
  await setAxis(page, 'xahoi', null);
  await pickWard(page, SMALL);
  st = await axisState(page);
  report.push({ shot: '06-axis-d-vy-da.png', ...st });
  if (st.active !== 'xahoi') throw new Error(`axis D đổi thành ${st.active}`);
  await shot(page, '06-axis-d-vy-da.png');

  await zoomBy(page, 2);
  await shot(page, '07-axis-d-vy-da-zoom-in2.png');
  await zoomBy(page, -4);
  await shot(page, '08-axis-d-vy-da-zoom-out2.png');

  await clearQuick(page);
  st = await axisState(page);
  report.push({ shot: '09-axis-d-cleared.png', ...st });
  await shot(page, '09-axis-d-cleared.png');

  fs.writeFileSync(path.join(outDir, 'shot-report.json'), JSON.stringify(report, null, 2));
  console.log('shot-ward-search ok', report.length, 'meta');
} finally {
  await browser.close();
  server.close();
}
