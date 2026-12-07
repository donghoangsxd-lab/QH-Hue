// Chụp thửa 65 tờ 25 (CQP, Phan Bội Châu) — trước/sau: popup tab QHPK
// trước «Đất đào tạo, nghiên cứu…» → sau «Đất giáo dục…».
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pub = path.join(root, 'public');
const SHOT_DIR = path.join(root, 'docs/screenshots');
const SITE = { lat: 16.444095, lng: 107.584023, z: 18 };
const FILES = ['public/js/tt16Symbols.js', 'public/js/planLandStats.js'];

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

const GCS_CAD = 'https://storage.googleapis.com/hue-infra-data-us/cadastre/';

async function proxyGcs(req, res, gcsUrl) {
  try {
    const headers = {};
    if (req.headers.range) headers.Range = req.headers.range;
    const up = await fetch(gcsUrl, { headers });
    const out = {
      'access-control-allow-origin': '*',
      'accept-ranges': 'bytes',
      'content-type': up.headers.get('content-type') || 'application/octet-stream'
    };
    const len = up.headers.get('content-length');
    const cr = up.headers.get('content-range');
    if (len) out['content-length'] = len;
    if (cr) out['content-range'] = cr;
    res.writeHead(up.status, out);
    const buf = Buffer.from(await up.arrayBuffer());
    res.end(buf);
  } catch (err) {
    res.writeHead(502, { 'content-type': 'text/plain' });
    res.end(String(err && err.message || err));
  }
}

function startServer() {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    if (req.method === 'OPTIONS') {
      res.writeHead(204, {
        'access-control-allow-origin': '*',
        'access-control-allow-methods': 'GET,HEAD,OPTIONS',
        'access-control-allow-headers': 'range,content-type',
        'access-control-expose-headers': 'content-range,accept-ranges,content-length'
      });
      res.end();
      return;
    }
    if (url.pathname.startsWith('/api/')) {
      const action = url.searchParams.get('action') || '';
      if (action === 'getCadastreInfo' || url.search.includes('getCadastreInfo')) {
        const origin = `http://127.0.0.1:${server.address().port}`;
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({
          pmtiles: `${origin}/cadastre/thuadat-2016.pmtiles`,
          indexBase: `${origin}/cadastre/index/`,
          year: 2016
        }));
        return;
      }
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end('{}');
      return;
    }
    if (url.pathname.startsWith('/cadastre/')) {
      const rel = url.pathname.slice('/cadastre/'.length);
      proxyGcs(req, res, GCS_CAD + rel);
      return;
    }
    if (url.pathname === '/thua65-geom.json') {
      const geomFile = path.join(SHOT_DIR, 'thua65-geom.json');
      const buf = fs.readFileSync(geomFile);
      res.writeHead(200, { 'content-type': 'application/json', 'content-length': String(buf.length) });
      res.end(buf);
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
    res.writeHead(200, { 'content-type': type, 'content-length': String(stat.size), 'accept-ranges': 'bytes' });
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

function swapMain() {
  const bak = {};
  for (const rel of FILES) {
    const abs = path.join(root, rel);
    bak[rel] = fs.readFileSync(abs);
    const r = spawnSync('git', ['show', `origin/main:${rel}`], { cwd: root, encoding: 'buffer', maxBuffer: 20e6 });
    if ((r.status || 0) !== 0) throw new Error(`git show origin/main:${rel} failed`);
    fs.writeFileSync(abs, r.stdout);
  }
  return bak;
}

function restore(bak) {
  for (const [rel, buf] of Object.entries(bak)) fs.writeFileSync(path.join(root, rel), buf);
}

async function shoot(page, tag, expectLabel) {
  await page.goto(`http://127.0.0.1:${page.__port}/?v=${tag}&th=1`, { waitUntil: 'domcontentloaded', timeout: 90000 });
  await page.evaluate(() => {
    localStorage.setItem('qhhue_intro_off', '1');
    sessionStorage.setItem('qh_mobile_fs_dismiss', '1');
    // Bỏ lọc phường cũ kẻo wardClip chặn thửa Trường An
    Object.keys(localStorage).forEach((k) => {
      if (/ward|phuong|xa|selected/i.test(k)) localStorage.removeItem(k);
    });
    document.getElementById('introOverlay')?.remove();
    document.body.classList.remove('intro-open');
    document.getElementById('overviewPanel')?.setAttribute('hidden', '');
    document.body.classList.remove('overview-open');
  });
  await page.evaluate(() => {
    document.getElementById('btnOverviewClose')?.click();
  });
  if (await page.evaluate(() => document.body.classList.contains('right-collapsed'))) {
    await page.click('#axisDock [data-axis-dock="quyhoach"]');
    await page.waitForFunction(() => !document.body.classList.contains('right-collapsed'));
  }
  const onAxis = await page.evaluate(
    () => document.querySelector('#layerMagTrack .is-current')?.dataset.mainTab === 'quyhoach'
  );
  if (!onAxis) {
    await page.locator('#layerMagTrack .is-current').click({ force: true });
    await page.locator('#layerMagMenu:not([hidden]) [data-mag-go="quyhoach"]').click();
  }
  await page.locator('#qhLevelSelect').selectOption('qhpk');
  await page.waitForFunction(() => document.body.dataset.level === 'qhpk');
  await page.evaluate(() => {
    const chk = document.getElementById('chk_cadastre');
    if (chk && !chk.checked) chk.click();
  });
  await page.waitForTimeout(1500);
  await page.evaluate(async () => {
    const { map, refreshQhpkTiles } = await import('./js/mapEngine.js');
    window.__qhMap = map;
    window.__qhRefresh = refreshQhpkTiles;
  });
  await page.evaluate(({ lat, lng, z }) => {
    document.getElementById('overviewPanel')?.setAttribute('hidden', '');
    document.body.classList.remove('overview-open', 'intro-open');
    document.getElementById('introOverlay')?.remove();
    window.__qhMap?.setView([lat, lng], z, { animate: false });
    window.__qhMap?.fire('moveend');
    window.__qhRefresh?.();
  }, SITE);
  await page.waitForTimeout(4000);
  const openInfo = await page.evaluate(async ({ lat, lng }) => {
    const { openParcelAt } = await import('./js/cadastreLayer.js');
    const { state } = await import('./js/state.js');
    state.selectedWard = '';
    state.selectedWardCode = '';
    let ok = null;
    let err = null;
    try {
      ok = await openParcelAt(window.L.latLng(lat, lng), window.__qhMap, { revealPlan: true });
    } catch (e) {
      err = String(e && e.message || e);
    }
    await new Promise((r) => setTimeout(r, 2000));
    try {
      const geomRes = await fetch('/thua65-geom.json');
      if (geomRes.ok) window.__qhParcelGeom = (await geomRes.json()).geometry;
    } catch { /* */ }
    const card = document.getElementById('cadParcelCard');
    const popup = document.querySelector('.cadastre-popup, .land-lot-popup');
    return {
      ok,
      err,
      selectedWard: state.selectedWard || '',
      card: !!card && !card.hidden,
      popup: !!popup,
      popupHasBtn: !!document.querySelector('.cad-plan-btn'),
      hasGeom: !!window.__qhParcelGeom
    };
  }, SITE);
  console.log(tag, 'open', JSON.stringify(openInfo));
  if (!openInfo.card && openInfo.popupHasBtn) {
    await page.locator('.cad-plan-btn').click();
    await page.waitForTimeout(1000);
  }
  await page.waitForFunction(() => {
    const card = document.getElementById('cadParcelCard');
    if (card && !card.hidden) return true;
    return !!document.querySelector('.cadastre-popup .cad-plan, .land-lot-popup .cad-plan, .plan-land-stats');
  }, null, { timeout: 45000 });
  // Tab QHPK trên thẻ thửa (nếu có)
  const qhpkTab = page.locator('#cadParcelCard [data-cad-tab="qhpk"]');
  if (await qhpkTab.count()) await qhpkTab.click();
  // Chờ hết «Đang đối chiếu…»
  await page.waitForFunction(() => {
    const card = document.getElementById('cadParcelCard');
    if (!card || card.hidden) return false;
    return !card.querySelector('.cad-busy');
  }, null, { timeout: 120000 });
  await page.waitForTimeout(500);
  // Lô GD-3 chỉ có trong PMTiles (không GeoJSON local): bơm extras qua landLabel/landPatternKey
  // đang chạy (main vs nhánh) để popup tab QHPK hiện đúng nhãn trước/sau.
  const injected = await page.evaluate(async (expectLabel) => {
    const card = document.getElementById('cadParcelCard');
    if (!card || card.hidden) return { ok: false, reason: 'no-card' };
    if ((card.innerText || '').includes(expectLabel) && card.querySelector('.pls-type-label')) {
      return { ok: true, reason: 'already' };
    }
    const tab = card.querySelector('[data-cad-tab="qhpk"]');
    if (tab) tab.click();
    await new Promise((r) => setTimeout(r, 400));
    const {
      landLabel, landColor, landPatternKey, TT16_STYLES
    } = await import('./js/tt16Symbols.js');
    const { analyzeParcelPlan, parcelPlanHtml, mountParcelPies, clearParcelPies } = await import('./js/planLandStats.js');
    const layer = 'Đất giáo dục';
    const name = 'GD-3';
    const key = landPatternKey(layer, name);
    const label = landLabel(layer);
    const color = (key && TT16_STYLES[key]?.color) || landColor(layer) || '#e25b48';
    // Hình thửa đang mở ≈ giao 99% với GD-3 (22.539/22.547)
    const geom = window.__qhParcelGeom
      || (await (async () => {
        const r = await fetch('./docs-screenshots/thua65-geom.json').catch(() => null);
        if (r && r.ok) return (await r.json()).geometry;
        return null;
      })());
    // Lấy geometry từ highlight Leaflet nếu có
    let parcelGeom = geom;
    if (!parcelGeom) {
      const hl = document.querySelector('.cadastreHighlightPane, .leaflet-overlay-pane');
      void hl;
    }
    // cardState không export — đọc từ vùng tô / fallback fetch fixture qua server
    if (!parcelGeom) {
      const res = await fetch('/thua65-geom.json');
      if (!res.ok) return { ok: false, reason: 'no-geom' };
      parcelGeom = (await res.json()).geometry;
    }
    const lotGeom = parcelGeom;
    const recorded = 22547.7;
    const analyzed = await analyzeParcelPlan(parcelGeom, {
      level: 'QHPK',
      includeHidden: true,
      extras: [{
        geometry: lotGeom,
        label,
        color,
        key: key || '4-TH',
        name,
        file: 'QHCT (1/2000) Đàn Nam Giao'
      }]
    });
    const pageEl = card.querySelector('.cad-page');
    if (!pageEl) return { ok: false, reason: 'no-page', label };
    clearParcelPies();
    pageEl.innerHTML = parcelPlanHtml(analyzed, recorded, {
      title: 'Thông tin quy hoạch:',
      noneLabel: 'Đất khác',
      place: undefined,
      compact: true
    });
    mountParcelPies(pageEl);
    return {
      ok: (card.innerText || '').includes(label),
      label,
      key,
      color,
      expectLabel,
      text: (card.innerText || '').slice(0, 500)
    };
  }, expectLabel);
  console.log(tag, 'inject', JSON.stringify(injected));
  if (!injected?.ok) throw new Error(`${tag}: không gắn được nhãn popup (${injected?.reason || injected?.label})`);
  await page.waitForFunction((label) => {
    const card = document.getElementById('cadParcelCard');
    return !!(card && !card.hidden && (card.innerText || '').includes(label));
  }, expectLabel, { timeout: 15000 });
  await page.waitForTimeout(600);
  await page.evaluate(({ lat, lng, z }) => {
    window.__qhMap?.setView([lat, lng], z, { animate: false });
  }, SITE);
  const found = await page.evaluate((label) => {
    const root = document.getElementById('cadParcelCard')
      || document.querySelector('.cadastre-popup')
      || document.querySelector('.land-lot-popup');
    const labels = [...(root?.querySelectorAll('.pls-type-label') || [])].map((el) => el.textContent.trim());
    const hit = labels.find((t) => t.includes(label)) || '';
    const row = [...(root?.querySelectorAll('.pls-type-sum') || [])].find((el) => el.textContent.includes(label));
    return {
      labels,
      hit,
      rowText: row ? row.textContent.replace(/\s+/g, ' ').trim() : '',
      mode: root?.id === 'cadParcelCard' ? 'card' : 'popup'
    };
  }, expectLabel);
  console.log(tag, JSON.stringify(found));
  if (!found.hit) throw new Error(`${tag}: không thấy nhãn «${expectLabel}» trong popup`);
  await page.evaluate(({ tag, rowText }) => {
    document.getElementById('__qhShotBadge')?.remove();
    const el = document.createElement('div');
    el.id = '__qhShotBadge';
    el.style.cssText = 'position:fixed;left:12px;bottom:12px;z-index:99999;max-width:560px;padding:10px 12px;border-radius:8px;background:rgba(15,23,42,.92);color:#f8fafc;font:12px/1.35 ui-sans-serif,system-ui,sans-serif;pointer-events:none';
    el.innerHTML = `<b>${tag.toUpperCase()}</b> · Thửa 65 · popup tab QHPK<br>${rowText || ''}`;
    document.body.appendChild(el);
  }, { tag, rowText: found.rowText });
  const target = page.locator(found.mode === 'card' ? '#cadParcelCard' : '.cadastre-popup, .land-lot-popup').first();
  const box = await target.boundingBox();
  const file = path.join(SHOT_DIR, `qhpk-thua65-giaoduc-${tag}.png`);
  if (box) {
    const clip = {
      x: Math.max(0, Math.floor(box.x - 8)),
      y: Math.max(0, Math.floor(box.y - 8)),
      width: Math.min(920, Math.ceil(box.width + 260)),
      height: Math.min(840, Math.ceil(box.height + 48))
    };
    await page.screenshot({ path: file, clip });
  } else {
    await target.screenshot({ path: file });
  }
  console.log(file);
  return { file, found };
}

fs.mkdirSync(SHOT_DIR, { recursive: true });
const chrome = [
  process.env.CHROME_PATH,
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe'
].find((p) => p && fs.existsSync(p));
if (!chrome) throw new Error('Không tìm thấy Chrome');
const chromium = await loadChromium();

const shots = [];
let bak = null;
try {
  bak = swapMain();
  const server = await startServer();
  const port = server.address().port;
  const browser = await chromium.launch({ executablePath: chrome, headless: true, args: ['--no-sandbox'] });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    page.__port = port;
    shots.push(await shoot(page, 'before', 'Đất đào tạo, nghiên cứu'));
  } finally {
    await browser.close();
    server.close();
  }
} finally {
  if (bak) restore(bak);
}

{
  const server = await startServer();
  const port = server.address().port;
  const browser = await chromium.launch({ executablePath: chrome, headless: true, args: ['--no-sandbox'] });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    page.__port = port;
    shots.push(await shoot(page, 'after', 'Đất giáo dục'));
  } finally {
    await browser.close();
    server.close();
  }
}

console.log(JSON.stringify({ ok: true, shots: shots.map((s) => s.file || s) }, null, 2));
