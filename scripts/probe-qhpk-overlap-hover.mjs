// Đo hover vùng chồng QHPK: số fullRedraw / inPlace / request .pmtiles; chụp 3 vùng.
// Chạy: node scripts/probe-qhpk-overlap-hover.mjs
// PROBE_TAG=after|before (nhãn file ảnh), SHOT_DIR=...
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pub = path.join(root, 'public');
const TAG = String(process.env.PROBE_TAG || 'after').replace(/[^\w-]+/g, '');
const SHOT_DIR = process.env.SHOT_DIR
  || (fs.existsSync('C:\\opt\\cursor\\artifacts') ? 'C:\\opt\\cursor\\artifacts'
    : fs.existsSync('/opt/cursor/artifacts') ? '/opt/cursor/artifacts'
      : path.join(root, 'artifacts'));
fs.mkdirSync(SHOT_DIR, { recursive: true });

const ZONES = [
  {
    id: 'thuy-xuan-phia-tay',
    lat: 16.4459,
    lng: 107.5680,
    z: 15,
    hoverLat: 16.4459,
    hoverLng: 107.5680
  },
  {
    id: 'huong-long-kim-long',
    // lệch vào giữa bbox chồng 30,67 ha (Kim Long × Bắc Hương Long)
    lat: 16.4715,
    lng: 107.55435,
    z: 15,
    hoverLat: 16.4715,
    hoverLng: 107.55435
  },
  {
    id: 'thuy-bieu-vong-canh',
    lat: 16.4351,
    lng: 107.5575,
    z: 15,
    hoverLat: 16.4351,
    hoverLng: 107.5575
  },
  {
    // Zoom Kim Long / Kinh thành — chứng minh không mất lô, không mảng ô vuông
    id: 'kim-long-kinh-thanh',
    lat: 16.4695,
    lng: 107.5775,
    z: 15,
    hoverLat: 16.4695,
    hoverLng: 107.5775
  }
];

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
  '.woff2': 'font/woff2',
  '.pmtiles': 'application/octet-stream'
};

function stubApi(res, url) {
  const empty = JSON.stringify({});
  const list = JSON.stringify({ projects: [], wards: [], items: [], features: [] });
  const body = /getProjectIndex|getWardStats|getAdjustments|getNoxh|getLayerDecisions/.test(url.search)
    ? list
    : empty;
  res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(body);
}

function startServer() {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/gcs/')) {
      stubApi(res, url);
      return;
    }
    let rel = decodeURIComponent(url.pathname);
    if (rel.endsWith('/')) rel += 'index.html';
    const file = path.normalize(path.join(pub, rel));
    if (!file.startsWith(pub) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      res.writeHead(404);
      res.end('not found');
      return;
    }
    const range = req.headers.range;
    const stat = fs.statSync(file);
    const type = TYPES[path.extname(file)] || 'application/octet-stream';
    if (range && /\.pmtiles$/i.test(file)) {
      const m = /^bytes=(\d+)-(\d*)$/i.exec(range);
      if (m) {
        const start = Number(m[1]);
        const end = m[2] ? Number(m[2]) : Math.min(stat.size - 1, start + 16383);
        const len = end - start + 1;
        res.writeHead(206, {
          'content-type': type,
          'content-length': String(len),
          'content-range': `bytes ${start}-${end}/${stat.size}`,
          'accept-ranges': 'bytes'
        });
        fs.createReadStream(file, { start, end }).pipe(res);
        return;
      }
    }
    res.writeHead(200, {
      'content-type': type,
      'content-length': String(stat.size),
      'accept-ranges': 'bytes'
    });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}

function pathToFileUrl(p) {
  const abs = path.resolve(p);
  if (process.platform === 'win32') return `file:///${abs.replace(/\\/g, '/')}`;
  return `file://${abs}`;
}

async function loadChromium() {
  try {
    const mod = await import('playwright-core');
    return mod.chromium || mod.default.chromium;
  } catch { /* cài tạm */ }
  const prefix = process.platform === 'win32'
    ? path.join(process.env.TEMP || 'C:\\Temp', 'qh-pw-core')
    : '/tmp';
  const candidate = path.join(prefix, 'node_modules', 'playwright-core', 'index.js');
  if (!fs.existsSync(candidate)) {
    fs.mkdirSync(prefix, { recursive: true });
    const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';
    const inst = spawnSync(
      npmCmd,
      ['install', '--prefix', prefix, 'playwright-core@1.49.1', '--no-save', '--silent'],
      { stdio: 'inherit' }
    );
    if (inst.status) throw new Error('không cài được playwright-core');
  }
  const mod = await import(pathToFileUrl(candidate));
  return mod.chromium || mod.default.chromium;
}

function chromePath() {
  if (process.env.CHROME_PATH && fs.existsSync(process.env.CHROME_PATH)) return process.env.CHROME_PATH;
  const candidates = process.platform === 'win32'
    ? [
      'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
      'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe'
    ]
    : ['/usr/bin/google-chrome-stable', '/usr/bin/google-chrome', '/usr/bin/chromium'];
  return candidates.find((p) => fs.existsSync(p)) || null;
}

async function closeIntro(page) {
  await page.evaluate(() => {
    localStorage.setItem('qhhue_intro_off', '1');
    sessionStorage.setItem('qh_mobile_fs_dismiss', '1');
    document.getElementById('introOverlay')?.remove();
    document.body.classList.remove('intro-open');
    const btn = document.getElementById('btnIntro');
    if (btn && btn.getAttribute('aria-pressed') === 'true') btn.click();
    document.getElementById('btnOverviewClose')?.click();
    document.getElementById('overviewPanel')?.classList.remove('is-open');
  });
}

async function openAxisPanel(page) {
  if (!(await page.evaluate(() => document.body.classList.contains('right-collapsed')))) return;
  await page.click('#axisDock [data-axis-dock="quyhoach"]');
  await page.waitForFunction(() => !document.body.classList.contains('right-collapsed'));
}

async function openQhpk(page) {
  const id = 'qhpk';
  const current = await page.evaluate(() => document.body.dataset.level || '');
  if (current === id) return;
  await openAxisPanel(page);
  const onAxis = await page.evaluate(
    (want) => document.querySelector('#layerMagTrack .is-current')?.dataset.mainTab === want,
    'quyhoach'
  );
  if (!onAxis) {
    await page.locator('#layerMagTrack .is-current').click({ force: true });
    await page.locator('#layerMagMenu:not([hidden]) [data-mag-go="quyhoach"]').click();
    await page.waitForFunction(
      (want) => document.querySelector('#layerMagTrack .is-current')?.dataset.mainTab === want,
      'quyhoach'
    );
  }
  await page.evaluate(() => {
    const menu = document.getElementById('layerMagMenu');
    if (menu) menu.hidden = true;
  });
  const sel = page.locator('#qhLevelSelect');
  await sel.waitFor({ state: 'visible' });
  await sel.selectOption(id);
  await page.waitForFunction((want) => document.body.dataset.level === want, id, { timeout: 90000 });
}

async function waitTiles(page) {
  const t0 = Date.now();
  let last = null;
  while (Date.now() - t0 < 90000) {
    last = await page.evaluate(async () => {
      try {
        const mod = await import('./js/qhpkTileLayer.js');
        const s = mod.qhpkTileStats();
        const notice = document.getElementById('dataLoadNotice');
        const busy = notice && !notice.hidden && getComputedStyle(notice).display !== 'none'
          && (notice.textContent || '').includes('%')
          && !(notice.textContent || '').includes('100%');
        return { ...s, loadBusy: !!busy };
      } catch {
        return { ink: 0, painted: 0, slotActive: 1, jobs: 1, loadBusy: true };
      }
    });
    if ((last.ink || 0) >= 4 && (last.slotActive || 0) === 0 && (last.jobs || 0) === 0 && !last.loadBusy) {
      await page.waitForTimeout(800);
      return last;
    }
    await page.waitForTimeout(500);
  }
  return last;
}

async function sampleInkAt(page, lat, lng) {
  return page.evaluate(({ lat, lng }) => {
    const m = window.__qhMap;
    if (!m) return { hit: false };
    const pt = m.latLngToContainerPoint([lat, lng]);
    const el = document.elementFromPoint(pt.x, pt.y);
    const fills = [...document.querySelectorAll('.qhpk-tile-fill')];
    let alpha = 0;
    let withFeats = 0;
    fills.forEach((cv) => {
      const wrap = cv.parentElement;
      if (wrap && Array.isArray(wrap._qhpkFeats) && wrap._qhpkFeats.length) withFeats += 1;
      try {
        const rect = cv.getBoundingClientRect();
        const x = Math.floor((pt.x - rect.left) * (cv.width / Math.max(1, rect.width)));
        const y = Math.floor((pt.y - rect.top) * (cv.height / Math.max(1, rect.height)));
        if (x < 0 || y < 0 || x >= cv.width || y >= cv.height) return;
        const ctx = cv.getContext('2d', { willReadFrequently: true });
        const { data } = ctx.getImageData(x, y, 1, 1);
        alpha = Math.max(alpha, data[3] || 0);
      } catch { /* bỏ */ }
    });
    return { hit: alpha > 8, alpha, withFeats, el: el && el.className };
  }, { lat, lng });
}

async function main() {
  const exe = chromePath();
  if (!exe) throw new Error('không tìm thấy Chrome');
  const chromium = await loadChromium();
  const server = await startServer();
  const port = server.address().port;
  const browser = await chromium.launch({
    executablePath: exe,
    headless: true,
    args: ['--disable-dev-shm-usage']
  });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  let pmtilesDuringHover = 0;
  page.on('request', (req) => {
    if (/\.pmtiles(\?|$)/i.test(req.url()) && page.__counting) pmtilesDuringHover += 1;
  });

  await page.addInitScript(() => {
    localStorage.setItem('qhhue_intro_off', '1');
    sessionStorage.setItem('qh_mobile_fs_dismiss', '1');
  });
  await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await closeIntro(page);
  await page.waitForTimeout(800);
  await openQhpk(page);
  await page.evaluate(async () => {
    const { map } = await import('./js/mapEngine.js');
    const { planMap, getViewMode } = await import('./js/planMap.js');
    const { refreshQhpkTiles } = await import('./js/mapEngine.js');
    window.__qhMap = getViewMode() === 'QH' && planMap ? planMap : map;
    if (typeof refreshQhpkTiles === 'function') refreshQhpkTiles();
  });
  await page.waitForTimeout(1500);
  await waitTiles(page);

  const shots = [];
  for (const z of ZONES) {
    await page.evaluate(({ lat, lng, zoom }) => {
      window.__qhMap.setView([lat, lng], zoom, { animate: false });
    }, { lat: z.lat, lng: z.lng, zoom: z.z });
    await page.waitForTimeout(1200);
    await waitTiles(page);
    await closeIntro(page);
    const sample = await sampleInkAt(page, z.lat, z.lng);
    const file = path.join(SHOT_DIR, `overlap-${TAG}-${z.id}.png`);
    await page.screenshot({ path: file, fullPage: false });
    shots.push({ id: z.id, file, sample });
  }

  // Hover 20 lần qua lại tâm vùng Thủy Xuân × phía Tây
  const zone = ZONES[0];
  await page.evaluate(({ lat, lng, zoom }) => {
    window.__qhMap.setView([lat, lng], zoom, { animate: false });
  }, { lat: zone.lat, lng: zone.lng, zoom: zone.z });
  await waitTiles(page);
  await page.waitForTimeout(800);

  const before = await page.evaluate(async () => {
    const mod = await import('./js/qhpkTileLayer.js');
    return {
      stats: mod.qhpkTileStats(),
      overlap: typeof mod.overlapPaintStats === 'function' ? mod.overlapPaintStats() : null
    };
  });

  await page.evaluate(() => {
    window.__qhRedraws = 0;
    const m = window.__qhMap;
    if (!m || !m._layers) return;
    Object.values(m._layers).forEach((ly) => {
      if (!ly || !ly.options || ly.options.pane !== 'qhpkTilePane' || ly.__qhRedrawWrapped) return;
      ly.__qhRedrawWrapped = true;
      const inner = ly.redraw.bind(ly);
      ly.redraw = function qhCountedRedraw() {
        window.__qhRedraws += 1;
        return inner();
      };
    });
  });

  page.__counting = true;
  pmtilesDuringHover = 0;
  const redrawBefore = await page.evaluate(() => window.__qhRedraws || 0);
  for (let i = 0; i < 20; i += 1) {
    const inside = i % 2 === 0;
    await page.evaluate(async ({ lat, lng, inside }) => {
      const m = window.__qhMap;
      const target = inside
        ? L.latLng(lat, lng)
        : L.latLng(lat + 0.025, lng + 0.025);
      m.fire('mousemove', { latlng: target, originalEvent: { clientX: 0, clientY: 0 } });
      // Đồng bộ setOverlapHover như hookHover (projectLayer)
      try {
        const { setOverlapHover } = await import('./js/qhpkOverlapIndex.js');
        const { QHPK_TILE_SCHEMES } = await import('./js/qhpkTiles.js');
        if (!inside) {
          setOverlapHover(null);
          return;
        }
        // Ưu tiên đồ án cũ (loser) Thủy Xuân để kích reveal
        const loser = QHPK_TILE_SCHEMES.find((s) => s.slug === 'qhpk-thuy-xuan-38831d2c')
          || QHPK_TILE_SCHEMES[0];
        setOverlapHover({ slug: loser.slug, name: loser.name });
      } catch { /* bỏ */ }
    }, { lat: zone.hoverLat, lng: zone.hoverLng, inside });
    await page.waitForTimeout(150);
  }
  page.__counting = false;
  await page.waitForTimeout(500);
  const redrawAfter = await page.evaluate(() => window.__qhRedraws || 0);

  const after = await page.evaluate(async () => {
    const mod = await import('./js/qhpkTileLayer.js');
    return {
      stats: mod.qhpkTileStats(),
      overlap: typeof mod.overlapPaintStats === 'function' ? mod.overlapPaintStats() : null
    };
  });

  const report = {
    tag: TAG,
    shots,
    hover20: {
      pmtilesRequests: pmtilesDuringHover,
      leafletRedraws: redrawAfter - redrawBefore,
      before,
      after,
      deltaFullRedraws: (after.overlap?.fullRedraws || 0) - (before.overlap?.fullRedraws || 0),
      deltaInPlace: (after.overlap?.inPlace || 0) - (before.overlap?.inPlace || 0),
      deltaHoverRepaints: (after.overlap?.hoverRepaints || 0) - (before.overlap?.hoverRepaints || 0)
    }
  };
  const out = path.join(SHOT_DIR, `overlap-hover-${TAG}.json`);
  fs.writeFileSync(out, `${JSON.stringify(report, null, 2)}\n`);
  process.stdout.write(`${JSON.stringify(report)}\n`);

  await browser.close();
  server.close();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
