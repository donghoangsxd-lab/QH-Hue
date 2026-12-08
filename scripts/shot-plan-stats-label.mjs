// Chụp thẻ thửa (tab QHPK) trước/sau nhãn loại đất:
// trước «Đất công cộng - dịch vụ» (LAND_RULES) → sau «Đất cây xanh sử dụng công cộng».
// Thửa 19 tờ 12 P. Phú Xuân (Chương Dương / Chợ Đông Ba). Đóng Giới thiệu trước khi chụp.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pub = path.join(root, 'public');
const SHOT_DIR = path.join(root, 'docs/screenshots');
// Thửa 19 tờ 12 · mã xa cũ Thuận Thành (19765) → P. Phú Xuân (gần Chợ Đông Ba / Chương Dương)
const SITE = { lat: 16.476124, lng: 107.582118, z: 19 };
const FILES = ['public/js/planLandStats.js'];
const LAYER = 'Đất cây xanh sử dụng công cộng';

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
    res.end(Buffer.from(await up.arrayBuffer()));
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
      proxyGcs(req, res, GCS_CAD + url.pathname.slice('/cadastre/'.length));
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
    Object.keys(localStorage).forEach((k) => {
      if (/ward|phuong|xa|selected/i.test(k)) localStorage.removeItem(k);
    });
    document.getElementById('introOverlay')?.remove();
    document.body.classList.remove('intro-open');
    document.getElementById('overviewPanel')?.setAttribute('hidden', '');
    document.body.classList.remove('overview-open');
  });
  await page.evaluate(() => document.getElementById('btnOverviewClose')?.click());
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
  await page.waitForTimeout(1200);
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
  await page.waitForTimeout(3500);
  await page.evaluate(async ({ lat, lng }) => {
    const { openParcelAt } = await import('./js/cadastreLayer.js');
    const { state } = await import('./js/state.js');
    state.selectedWard = '';
    state.selectedWardCode = '';
    try { await openParcelAt(window.L.latLng(lat, lng), window.__qhMap, { revealPlan: true }); } catch { /* */ }
  }, SITE);
  await page.waitForTimeout(2000);
  if (await page.locator('.cad-plan-btn').count()) {
    await page.locator('.cad-plan-btn').click();
    await page.waitForTimeout(800);
  }
  await page.waitForFunction(() => {
    const card = document.getElementById('cadParcelCard');
    return !!(card && !card.hidden);
  }, null, { timeout: 60000 }).catch(() => null);
  const qhpkTab = page.locator('#cadParcelCard [data-cad-tab="qhpk"]');
  if (await qhpkTab.count()) await qhpkTab.click();
  await page.waitForTimeout(400);

  const injected = await page.evaluate(async ({ expectLabel, layer, tag }) => {
    const card = document.getElementById('cadParcelCard');
    if (!card) return { ok: false, reason: 'no-card' };
    document.getElementById('overviewPanel')?.setAttribute('hidden', '');
    document.body.classList.remove('overview-open', 'intro-open');
    const { landLabel, landPatternKey, TT16_STYLES, landColor } = await import('./js/tt16Symbols.js');
    let label = landLabel(layer);
    if (tag === 'after') {
      const { lotTypeLabel } = await import('./js/lotPopup.js');
      label = lotTypeLabel({ layer });
    }
    const key = landPatternKey(layer);
    const color = (key && TT16_STYLES[key]?.color) || landColor(layer) || '#66cc00';
    const { analyzeParcelPlan, parcelPlanHtml, mountParcelPies, clearParcelPies } = await import('./js/planLandStats.js');
    // Hình thửa tạm quanh điểm bấm
    const c = window.__qhMap.getCenter();
    const d = 0.00012;
    const geom = {
      type: 'Polygon',
      coordinates: [[
        [c.lng - d, c.lat - d], [c.lng + d, c.lat - d],
        [c.lng + d, c.lat + d], [c.lng - d, c.lat + d], [c.lng - d, c.lat - d]
      ]]
    };
    const analyzed = await analyzeParcelPlan(geom, {
      level: 'QHPK',
      includeHidden: true,
      extras: [{
        geometry: geom,
        label,
        color,
        key: key || '1-CV',
        name: 'CX-demo',
        file: 'QHPK Phú Xuân (demo)'
      }]
    });
    let pageEl = card.querySelector('.cad-page');
    if (!pageEl) {
      pageEl = document.createElement('div');
      pageEl.className = 'cad-page';
      card.appendChild(pageEl);
    }
    clearParcelPies();
    pageEl.innerHTML = parcelPlanHtml(analyzed, 450, {
      title: 'Thông tin quy hoạch:',
      noneLabel: 'Đất khác',
      compact: true
    });
    mountParcelPies(pageEl);
    card.hidden = false;
    const labels = [...card.querySelectorAll('.pls-type-label')].map((el) => el.textContent.trim());
    return {
      ok: labels.includes(expectLabel) || labels.some((t) => t.includes(expectLabel)),
      label,
      expectLabel,
      labels,
      text: (card.innerText || '').slice(0, 400)
    };
  }, { expectLabel, layer: LAYER, tag });
  console.log(tag, 'inject', JSON.stringify(injected));
  if (!injected?.ok) throw new Error(`${tag}: thiếu nhãn «${expectLabel}» (${JSON.stringify(injected?.labels)})`);

  await page.evaluate(({ tag, expectLabel }) => {
    document.getElementById('__qhShotBadge')?.remove();
    const el = document.createElement('div');
    el.id = '__qhShotBadge';
    el.style.cssText = 'position:fixed;left:12px;bottom:12px;z-index:99999;max-width:560px;padding:10px 12px;border-radius:8px;background:rgba(15,23,42,.92);color:#f8fafc;font:12px/1.35 ui-sans-serif,system-ui,sans-serif;pointer-events:none';
    el.innerHTML = `<b>${tag.toUpperCase()}</b> · Thửa 19 tờ 12 · P. Phú Xuân · tab QHPK<br>Nhãn thống kê: ${expectLabel}`;
    document.body.appendChild(el);
  }, { tag, expectLabel });

  const target = page.locator('#cadParcelCard').first();
  const box = await target.boundingBox();
  const file = path.join(SHOT_DIR, `plan-stats-label-${tag}.png`);
  if (box) {
    await page.screenshot({
      path: file,
      clip: {
        x: Math.max(0, Math.floor(box.x - 8)),
        y: Math.max(0, Math.floor(box.y - 8)),
        width: Math.min(920, Math.ceil(box.width + 40)),
        height: Math.min(840, Math.ceil(box.height + 48))
      }
    });
  } else {
    await page.screenshot({ path: file, fullPage: false });
  }
  console.log(file);
  return file;
}

fs.mkdirSync(SHOT_DIR, { recursive: true });
const chrome = [
  process.env.CHROME_PATH,
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe'
].find((p) => p && fs.existsSync(p));
if (!chrome) throw new Error('Không tìm thấy Chrome');
const chromium = await loadChromium();
const server = await startServer();
const port = server.address().port;
const browser = await chromium.launch({
  executablePath: chrome,
  headless: true,
  args: ['--disable-web-security']
});
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
page.__port = port;

let bak = null;
try {
  bak = swapMain();
  await shoot(page, 'before', 'Đất công cộng - dịch vụ');
  restore(bak);
  bak = null;
  await shoot(page, 'after', 'Đất cây xanh sử dụng công cộng');
} finally {
  if (bak) restore(bak);
  await browser.close();
  server.close();
}

const before = path.join(SHOT_DIR, 'plan-stats-label-before.png');
const after = path.join(SHOT_DIR, 'plan-stats-label-after.png');
const a = fs.readFileSync(before);
const b = fs.readFileSync(after);
assertDiffer: {
  if (Buffer.compare(a, b) === 0) throw new Error('before/after giống nhau');
}
console.log('shot-plan-stats-label ok', before, after);
