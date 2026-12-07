#!/usr/bin/env node
/**
 * Chụp trước/sau từng lô bị cắt (qhpk-supersede-clip).
 * Chờ khung tải ẩn + tile idle; đóng Giới thiệu và banner cập nhật; khung đỏ quanh tâm lô.
 * Tên file: qhpk-supersede-{site}-{id}-{lat}-{lng}-{before|after}.png
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pub = path.join(root, 'public');
const SHOT_DIR = process.env.SHOT_DIR || path.join(root, 'docs', 'screenshots');

/**
 * Lô thua midpoint-hide trên tile main (trước = trống), còn partial sau clip,
 * điểm trên phần giữ không bị lô còn hiện che. Chọn keepHa lớn nhất (không mặt nước).
 * Tọa độ = điểm trên remnant (không dùng centroid — dễ rơi lỗ/sông).
 */
const HL = 'qhct-xay-dung-khu-vuc-huong-long-af939c14';
const KIM = 'qhpk-kim-long-b479902d';
// Đã chọn theo ink delta (before trống → after tô): mid-hide trên main + remnant sau clip.
const SITES = [
  { site: 'hl', schemeSlug: HL, schemeName: 'QHCT (1/2000) Hương Long', id: 'QH-74', keepHa: 0.32, lat: 16.466126, lng: 107.53985, z: 18 },
  { site: 'hl', schemeSlug: HL, schemeName: 'QHCT (1/2000) Hương Long', id: 'QH-23', keepHa: 0.06, lat: 16.465118, lng: 107.538208, z: 18 },
  { site: 'hl', schemeSlug: HL, schemeName: 'QHCT (1/2000) Hương Long', id: 'QH-149', keepHa: 3.68, lat: 16.460577, lng: 107.554502, z: 18 },
  { site: 'kim-long', schemeSlug: KIM, schemeName: 'QHPK Kim Long', id: 'QH-260', keepHa: 0.04, lat: 16.472303, lng: 107.55619, z: 18 }
];

const TILE_FILES = [
  `${HL}.pmtiles`,
  `${KIM}.pmtiles`,
  'qhpk-khu-do-thi-phia-bac-phuong-huong-long-phuong-an-hoa-phu-e3db3e41.pmtiles',
  'qhpk-huong-an-a1028a1f.pmtiles',
  'qhpk-kinh-thanh-hue-ed57054e.pmtiles'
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

function startServer() {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/gcs/')) {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end('{}');
      return;
    }
    let rel = decodeURIComponent(url.pathname);
    if (rel.endsWith('/')) rel += 'index.html';
    const file = path.normalize(path.join(pub, rel));
    if (!file.startsWith(pub) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      res.writeHead(404); res.end('nf'); return;
    }
    const range = req.headers.range;
    const stat = fs.statSync(file);
    const type = TYPES[path.extname(file)] || 'application/octet-stream';
    if (range && /\.pmtiles$/i.test(file)) {
      const m = /^bytes=(\d+)-(\d*)$/i.exec(range);
      if (m) {
        const start = Number(m[1]);
        const end = m[2] ? Number(m[2]) : Math.min(stat.size - 1, start + 16383);
        res.writeHead(206, {
          'content-type': type,
          'content-length': String(end - start + 1),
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
      'accept-ranges': 'bytes',
      'cache-control': 'no-store'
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
  return process.platform === 'win32' ? `file:///${abs.replace(/\\/g, '/')}` : `file://${abs}`;
}

async function loadChromium() {
  try {
    const mod = await import('playwright-core');
    return mod.chromium || mod.default.chromium;
  } catch { /* */ }
  const prefix = path.join(process.env.TEMP || 'C:\\Temp', 'qh-pw-core');
  const candidate = path.join(prefix, 'node_modules', 'playwright-core', 'index.js');
  if (!fs.existsSync(candidate)) {
    fs.mkdirSync(prefix, { recursive: true });
    spawnSync(process.platform === 'win32' ? 'npm.cmd' : 'npm',
      ['install', '--prefix', prefix, 'playwright-core@1.49.1', '--no-save', '--silent'],
      { stdio: 'inherit' });
  }
  const mod = await import(pathToFileUrl(candidate));
  return mod.chromium || mod.default.chromium;
}

function swapTilesFromMain() {
  const bak = {};
  for (const name of TILE_FILES) {
    const abs = path.join(pub, 'data/qhpk-pilot', name);
    if (!fs.existsSync(abs)) continue;
    bak[name] = fs.readFileSync(abs);
    const r = spawnSync('git', ['show', `origin/main:public/data/qhpk-pilot/${name}`], {
      cwd: root, encoding: 'buffer', maxBuffer: 40e6
    });
    if ((r.status || 0) !== 0 || !r.stdout?.length) {
      console.warn('skip restore', name);
      continue;
    }
    fs.writeFileSync(abs, r.stdout);
  }
  return bak;
}

function restoreTiles(bak) {
  for (const [name, buf] of Object.entries(bak)) {
    fs.writeFileSync(path.join(pub, 'data/qhpk-pilot', name), buf);
  }
}

function fileName(site, tag) {
  const id = String(site.id).replace(/[^\w.-]+/g, '_');
  return `qhpk-supersede-${site.site}-${id}-${site.lat}-${site.lng}-${tag}.png`;
}

async function dismissChrome(page) {
  await page.evaluate(() => {
    localStorage.setItem('qhhue_intro_off', '1');
    sessionStorage.setItem('qh_mobile_fs_dismiss', '1');
    document.getElementById('introOverlay')?.remove();
    document.body.classList.remove('intro-open', 'overview-open');
    document.getElementById('overviewPanel')?.setAttribute('hidden', '');
    document.getElementById('btnOverviewClose')?.click();
    document.querySelector('#overviewPanel .ov-close')?.click();
    // Banner «Đã có bản mới»
    document.querySelectorAll('button, a, [role="button"]').forEach((el) => {
      const t = (el.textContent || '').trim();
      if (/^(Đóng|Bỏ qua|Để sau|Không|×)$/i.test(t)) el.click();
    });
    document.querySelectorAll('[class*="update"], [class*="reload"], [id*="update"], [id*="reload"]')
      .forEach((el) => { el.style.display = 'none'; el.setAttribute('hidden', ''); });
    [...document.body.querySelectorAll('div,aside,section')].forEach((el) => {
      const t = el.textContent || '';
      if (/Đã có bản mới/.test(t) && el.children.length < 8) {
        el.style.display = 'none';
        el.setAttribute('hidden', '');
      }
    });
  });
}

async function waitLoadIdle(page) {
  await page.waitForFunction(() => {
    const n = document.getElementById('dataLoadNotice');
    if (!n) return true;
    if (n.hasAttribute('hidden') || n.hidden) return true;
    const st = getComputedStyle(n);
    if (st.display === 'none' || st.visibility === 'hidden' || Number(st.opacity) < 0.05) return true;
    const pct = document.getElementById('dataLoadPct');
    return /100\s*%/.test((pct && pct.textContent) || '');
  }, { timeout: 120000 }).catch(() => {});
  // Tile idle: slotActive/jobs = 0
  await page.waitForFunction(() => {
    const m = window.__qhSoakStats || window.__qhTileStats;
    if (m && typeof m === 'function') {
      const s = m();
      if (s && (s.slotActive > 0 || s.jobs > 0)) return false;
    }
    // Fallback: có canvas tô và notice ẩn
    const n = document.getElementById('dataLoadNotice');
    const noticeGone = !n || n.hidden || n.hasAttribute('hidden')
      || getComputedStyle(n).display === 'none';
    const fills = document.querySelectorAll('.qhpk-tile-fill');
    return noticeGone && fills.length > 0;
  }, { timeout: 90000 }).catch(() => {});
  await page.waitForTimeout(1500);
  await dismissChrome(page);
}

async function ensureSchemeOn(page, site) {
  // Chỉ bật đúng đồ án thua đang chứng minh — tránh đồ án thắng tô kín vùng trống.
  await page.evaluate(async (site) => {
    const tiles = await import('./js/qhpkTiles.js');
    const { state } = await import('./js/state.js');
    const {
      setQhpkTileLots, setQhctTileLots, QHPK_TILE_SCHEMES, QHCT_TILE_SCHEMES
    } = tiles;
    const all = [...(QHPK_TILE_SCHEMES || []), ...(QHCT_TILE_SCHEMES || [])];
    state.hiddenProjects?.clear?.();
    for (const s of all) {
      const on = s.slug === site.schemeSlug || s.name === site.schemeName;
      setQhpkTileLots(s.name, on);
      setQhctTileLots?.(s.name, on);
      if (!on && s.name) state.hiddenProjects?.add?.(s.name);
    }
    window.__qhRefresh?.();
  }, site);
  await page.evaluate((site) => {
    document.querySelectorAll(
      '#planListPane [data-slug], #planListPane .scheme-row, #planListPane li, #planListPane label'
    ).forEach((row) => {
      const slug = row.getAttribute('data-slug') || '';
      const text = row.textContent || '';
      const match = slug === site.schemeSlug
        || text.includes(site.schemeName)
        || text.includes(site.schemeSlug);
      const eye = row.querySelector(
        'button[aria-pressed], .eye, [data-lots], input[type=checkbox]'
      );
      if (!eye) return;
      const pressed = eye.getAttribute('aria-pressed');
      const on = pressed === 'true' || eye.checked === true
        || (eye.classList.contains('is-on'));
      if (match && !on) eye.click();
      if (!match && on) eye.click();
    });
  }, site);
}

async function drawRedBox(page, site) {
  await page.evaluate((site) => {
    document.getElementById('qh-shot-box')?.remove();
    const map = window.__qhMap;
    if (!map) return;
    const pt = map.latLngToContainerPoint([site.lat, site.lng]);
    const rect = map.getContainer().getBoundingClientRect();
    const size = 160;
    const box = document.createElement('div');
    box.id = 'qh-shot-box';
    box.style.cssText = [
      'position:fixed', 'z-index:2147483647', 'pointer-events:none',
      `left:${rect.left + pt.x - size / 2}px`,
      `top:${rect.top + pt.y - size / 2}px`,
      `width:${size}px`, `height:${size}px`,
      'border:4px solid #ef4444', 'box-shadow:0 0 0 2px #fff, 0 0 0 4px #ef4444',
      'border-radius:2px', 'background:transparent'
    ].join(';');
    const label = document.createElement('div');
    label.textContent = `${site.id} · ${site.keepHa.toFixed(2)} ha · ${site.lat}, ${site.lng}`;
    label.style.cssText = 'position:absolute;left:0;top:-28px;background:#ef4444;color:#fff;font:bold 13px/22px sans-serif;padding:0 8px;white-space:nowrap;border-radius:2px';
    box.appendChild(label);
    document.body.appendChild(box);
  }, site);
}

async function shootAll(page, tag) {
  const out = []; // { file, ink, site, tag }
  await page.goto(`http://127.0.0.1:${page.__port}/?lotTiles=lazy&v=${tag}-${Date.now()}`, {
    waitUntil: 'domcontentloaded',
    timeout: 90000
  });
  await dismissChrome(page);
  await page.waitForTimeout(1500);
  await dismissChrome(page);
  try {
    if (await page.evaluate(() => document.body.classList.contains('right-collapsed'))) {
      await page.click('#axisDock [data-axis-dock="quyhoach"]', { timeout: 5000 });
      await page.waitForFunction(() => !document.body.classList.contains('right-collapsed'), { timeout: 15000 });
    }
  } catch { /* panel đã mở */ }
  try {
    const onAxis = await page.evaluate(
      () => document.querySelector('#layerMagTrack .is-current')?.dataset.mainTab === 'quyhoach'
    );
    if (!onAxis) {
      await page.locator('#layerMagTrack .is-current').click({ force: true, timeout: 5000 });
      await page.locator('#layerMagMenu:not([hidden]) [data-mag-go="quyhoach"]').click({ timeout: 5000 });
    }
  } catch { /* */ }
  await page.waitForSelector('#qhLevelSelect', { timeout: 60000 });
  for (let attempt = 0; attempt < 4; attempt += 1) {
    await page.locator('#qhLevelSelect').selectOption('qhpk').catch(() => {});
    await page.evaluate(() => {
      const sel = document.getElementById('qhLevelSelect');
      if (!sel) return;
      sel.value = 'qhpk';
      sel.dispatchEvent(new Event('change', { bubbles: true }));
      sel.dispatchEvent(new Event('input', { bubbles: true }));
    });
    const ok = await page.waitForFunction(
      () => document.body.dataset.level === 'qhpk',
      { timeout: 20000 }
    ).then(() => true).catch(() => false);
    if (ok) break;
    await dismissChrome(page);
    await page.waitForTimeout(1000);
    if (attempt === 3) throw new Error('Không chuyển được cấp qhpk');
  }
  await page.evaluate(async () => {
    const { map, refreshQhpkTiles } = await import('./js/mapEngine.js');
    const { loadQhpkOverlaps } = await import('./js/qhpkOverlapIndex.js');
    await loadQhpkOverlaps();
    window.__qhMap = map;
    window.__qhRefresh = refreshQhpkTiles;
  });

  for (const site of SITES) {
    await ensureSchemeOn(page, site);
    await page.evaluate(({ lat, lng, z }) => {
      const m = window.__qhMap;
      m.setView([lat, lng], z, { animate: false });
      if (m.getZoom() < z) m.setZoom(z, { animate: false });
      m.fire('moveend');
      window.__qhRefresh?.();
    }, site);
    await waitLoadIdle(page);
    await ensureSchemeOn(page, site);
    await page.evaluate(({ lat, lng, z }) => {
      const m = window.__qhMap;
      m.setView([lat, lng], z, { animate: false });
      m.setZoom(z, { animate: false });
      m.fire('moveend');
      window.__qhRefresh?.();
    }, site);
    await page.waitForTimeout(3000);
    await waitLoadIdle(page);
    await dismissChrome(page);
    const zNow = await page.evaluate(() => window.__qhMap?.getZoom?.() ?? 0);
    if (zNow < 17) {
      await page.evaluate((z) => {
        window.__qhMap.setZoom(z, { animate: false });
        window.__qhMap.fire('moveend');
        window.__qhRefresh?.();
      }, site.z);
      await page.waitForTimeout(2000);
      await waitLoadIdle(page);
    }
    await drawRedBox(page, site);
    await page.waitForTimeout(500);
    const dirty = await page.evaluate(() => {
      const body = document.body.innerText || '';
      return /Tải lô QHPK|Tải dữ liệu quy hoạch|Đã có bản mới/.test(body);
    });
    if (dirty) {
      await dismissChrome(page);
      await page.waitForTimeout(800);
      await dismissChrome(page);
    }
    const ink = await page.evaluate((site) => {
      const map = window.__qhMap;
      if (!map) return 0;
      const pt = map.latLngToContainerPoint([site.lat, site.lng]);
      const mapEl = map.getContainer();
      const rect = mapEl.getBoundingClientRect();
      const canvases = [...document.querySelectorAll('.qhpk-tile-fill, .leaflet-overlay-pane canvas, #map canvas')];
      let hit = 0;
      let samples = 0;
      for (const c of canvases) {
        if (!c.getContext) continue;
        const cr = c.getBoundingClientRect();
        const x = Math.round(pt.x + rect.left - cr.left);
        const y = Math.round(pt.y + rect.top - cr.top);
        if (x < 2 || y < 2 || x >= c.width - 2 || y >= c.height - 2) continue;
        const ctx = c.getContext('2d', { willReadFrequently: true });
        if (!ctx) continue;
        for (let dx = -8; dx <= 8; dx += 4) {
          for (let dy = -8; dy <= 8; dy += 4) {
            const d = ctx.getImageData(x + dx, y + dy, 1, 1).data;
            samples += 1;
            if (d[3] > 30 && (d[0] + d[1] + d[2]) > 40) hit += 1;
          }
        }
      }
      return samples ? hit / samples : 0;
    }, site);
    const name = fileName(site, tag);
    const file = path.join(SHOT_DIR, name);
    await page.screenshot({ path: file, fullPage: false });
    out.push({ file, ink, site, tag, name });
    console.log(JSON.stringify({
      tag, file: name, id: site.id, lat: site.lat, lng: site.lng,
      keepHa: +site.keepHa.toFixed(4), ink: +ink.toFixed(3)
    }));
  }
  return out;
}

function md5(file) {
  return crypto.createHash('md5').update(fs.readFileSync(file)).digest('hex');
}

// Xóa ảnh cũ mơ hồ / trùng
fs.mkdirSync(SHOT_DIR, { recursive: true });
for (const name of fs.readdirSync(SHOT_DIR)) {
  if (/^qhpk-supersede-(huong-long|vy-da|phu-hau|hl|kim-long)/i.test(name)) {
    fs.unlinkSync(path.join(SHOT_DIR, name));
  }
}

const chrome = [
  process.env.CHROME_PATH,
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe'
].find((p) => p && fs.existsSync(p));
if (!chrome) throw new Error('Không tìm thấy Chrome');

console.log('sites', SITES.map((s) => `${s.site}:${s.id}@${s.lat},${s.lng} ${s.keepHa.toFixed(2)}ha`));

const chromium = await loadChromium();
const shots = [];
let bak = null;
try {
  bak = swapTilesFromMain();
  const server = await startServer();
  const port = server.address().port;
  const browser = await chromium.launch({
    executablePath: chrome,
    headless: true,
    args: ['--no-sandbox', '--disable-dev-shm-usage']
  });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
    page.__port = port;
    shots.push(...await shootAll(page, 'before'));
  } finally {
    await browser.close();
    server.close();
  }
} finally {
  if (bak) restoreTiles(bak);
}

{
  const server = await startServer();
  const port = server.address().port;
  const browser = await chromium.launch({
    executablePath: chrome,
    headless: true,
    args: ['--no-sandbox', '--disable-dev-shm-usage']
  });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
    page.__port = port;
    shots.push(...await shootAll(page, 'after'));
  } finally {
    await browser.close();
    server.close();
  }
}

const byKey = new Map();
for (const s of shots) {
  const key = s.name.replace(/-(before|after)\.png$/, '');
  if (!byKey.has(key)) byKey.set(key, { site: s.site });
  byKey.get(key)[s.tag] = s;
}
const ranked = [...byKey.entries()].map(([key, pair]) => {
  const beforeInk = pair.before?.ink ?? 0;
  const afterInk = pair.after?.ink ?? 0;
  return {
    key,
    site: pair.site.site,
    id: pair.site.id,
    keepHa: pair.site.keepHa,
    beforeInk,
    afterInk,
    delta: afterInk - beforeInk,
    before: pair.before,
    after: pair.after
  };
}).filter((r) => r.before && r.after);

for (const r of ranked) {
  r.beforeMd5 = md5(r.before.file);
  r.afterMd5 = md5(r.after.file);
  r.sameMd5 = r.beforeMd5 === r.afterMd5;
}

ranked.sort((a, b) => {
  // Ưu tiên delta ink lớn (after tô rõ, before trống), rồi keepHa
  if (b.delta !== a.delta) return b.delta - a.delta;
  return b.keepHa - a.keepHa;
});

const pickHl = ranked.filter((r) => r.site === 'hl' && !r.sameMd5 && r.delta >= 0.05).slice(0, 3);
const pickKim = ranked.filter((r) => r.site === 'kim-long' && !r.sameMd5 && r.delta >= 0.05).slice(0, 1);
let keep = [...pickHl, ...pickKim];
if (pickHl.length < 3) {
  const more = ranked.filter((r) => r.site === 'hl' && !r.sameMd5 && !keep.includes(r)).slice(0, 3 - pickHl.length);
  keep = [...pickHl, ...more, ...pickKim];
}
if (pickKim.length < 1) {
  const more = ranked.filter((r) => r.site === 'kim-long' && !r.sameMd5).slice(0, 1);
  keep = [...keep.filter((r) => r.site === 'hl'), ...more];
}
const keepKeys = new Set(keep.map((r) => r.key));

for (const r of ranked) {
  if (keepKeys.has(r.key)) continue;
  try { fs.unlinkSync(r.before.file); } catch { /* */ }
  try { fs.unlinkSync(r.after.file); } catch { /* */ }
}

const hashes = keep.flatMap((r) => ([
  { file: r.before.name, md5: r.beforeMd5, bytes: fs.statSync(r.before.file).size, ink: r.beforeInk },
  { file: r.after.name, md5: r.afterMd5, bytes: fs.statSync(r.after.file).size, ink: r.afterInk }
]));
const bad = keep.filter((r) => r.sameMd5).map((r) => ({ key: r.key, err: 'same_md5' }));
if (!keep.length || bad.length || keep.filter((r) => r.site === 'hl').length < 1) {
  console.error(JSON.stringify({
    ok: false, bad, ranked: ranked.map((r) => ({
      key: r.key, delta: +r.delta.toFixed(3), beforeInk: +r.beforeInk.toFixed(3),
      afterInk: +r.afterInk.toFixed(3), sameMd5: r.sameMd5, keepHa: r.keepHa
    })), hashes
  }, null, 2));
  process.exit(1);
}
console.log(JSON.stringify({
  ok: true,
  kept: keep.map((r) => ({
    id: r.id, site: r.site, keepHa: r.keepHa,
    delta: +r.delta.toFixed(3), beforeInk: +r.beforeInk.toFixed(3), afterInk: +r.afterInk.toFixed(3)
  })),
  hashes
}, null, 2));
