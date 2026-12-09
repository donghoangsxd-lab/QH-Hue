// Đếm ranh đã vẽ sau khi đổi cấp: QHC 1/10.000, QHPK, QHCT.
// Chạy: node scripts/test-qhc-outlines.mjs
// Cần Chrome (CHROME_PATH hoặc /usr/bin/google-chrome-stable) và playwright-core.
import http from 'http';
import fs from 'fs';
import path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const root = path.join(REPO_ROOT, 'public');
const shotDir = process.env.QHC_SHOT_DIR || '/opt/cursor/artifacts';
const LIVE_ORIGIN = 'https://qh-hue.donghoangsxd.workers.dev';
// Test đếm ranh Leaflet (projectLayer / mapEngine) — ép engine=leaflet (mặc định bước 13 = MapLibre).
const LEAFLET_ENGINE = 'leaflet';
function withLeafletEngine(url) {
  const u = new URL(url, 'http://127.0.0.1');
  u.searchParams.set('engine', LEAFLET_ENGINE);
  return u.toString();
}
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
  '.woff2': 'font/woff2'
};

function proxyLive(req, res, url) {
  const target = new URL(url.pathname + url.search, LIVE_ORIGIN);
  fetch(target, { method: req.method, headers: { accept: req.headers.accept || '*/*' } }).then(async (up) => {
    const headers = { 'content-type': up.headers.get('content-type') || 'application/octet-stream' };
    const cc = up.headers.get('cache-control');
    if (cc) headers['cache-control'] = cc;
    res.writeHead(up.status, headers);
    res.end(Buffer.from(await up.arrayBuffer()));
  }).catch((err) => {
    res.writeHead(502, { 'content-type': 'text/plain; charset=utf-8' });
    res.end(String(err && err.message || err));
  });
}

function startServer() {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    if (url.pathname.startsWith('/api/')) {
      proxyLive(req, res, url);
      return;
    }
    let rel = decodeURIComponent(url.pathname);
    if (rel.endsWith('/')) rel += 'index.html';
    const file = path.normalize(path.join(root, rel));
    if (!file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      res.writeHead(404); res.end('not found'); return;
    }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  // 8792 ngoài STATIC_DEV_PORTS (api.js): trang gọi /api/gee cùng nguồn, máy tĩnh chuyển sang Worker.
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(8792, '127.0.0.1', () => resolve(server));
  });
}

async function loadPlaywright() {
  try {
    return (await import('playwright-core')).default;
  } catch {
    try {
      return (await import(pathToFileURL(path.join(REPO_ROOT, 'node_modules/playwright-core/index.js')).href)).default;
    } catch {
      return (await import('/tmp/node_modules/playwright-core/index.js')).default;
    }
  }
}

function chromePath() {
  const fromEnv = process.env.CHROME_PATH;
  if (fromEnv && fs.existsSync(fromEnv)) return fromEnv;
  const candidates = process.platform === 'win32'
    ? [
      'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
      'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
      path.join(process.env.LOCALAPPDATA || '', 'Google', 'Chrome', 'Application', 'chrome.exe')
    ]
    : ['/usr/bin/google-chrome-stable', '/usr/bin/google-chrome', '/usr/bin/chromium'];
  return candidates.find(p => p && fs.existsSync(p)) || null;
}

async function waitCatalog(page) {
  for (let i = 0; i < 50; i++) {
    const n = await page.evaluate(async () => {
      try { return (await import('./js/state.js')).state.projectCatalog?.length || 0; } catch { return 0; }
    });
    if (n > 20) return;
    await page.waitForTimeout(400);
  }
  throw new Error('Danh mục đồ án không tải');
}

async function rendered(page, levelKey) {
  return page.evaluate(async (levelKey) => {
    const { visibleOutlineNames, drawnOutlineNames } = await import('./js/projectLayer.js');
    const { planMap, getViewMode } = await import('./js/planMap.js');
    const { map } = await import('./js/mapEngine.js');
    const m = getViewMode() === 'QH' && planMap ? planMap : map;
    const expected = visibleOutlineNames(levelKey);
    const found = new Set([map, planMap].filter(Boolean).flatMap(drawnOutlineNames));
    const missing = expected.filter(p => !found.has(p.name)).map(p => p.name);
    return {
      zoom: m.getZoom(),
      expected: expected.length,
      rendered: expected.length - missing.length,
      missing,
      names: expected.map(p => p.name)
    };
  }, levelKey);
}

function assertCount(label, info) {
  if (!info.expected) throw new Error(`${label}: không có đồ án có ranh`);
  if (info.missing.length) {
    throw new Error(`${label}: vẽ ${info.rendered}/${info.expected}, thiếu ${info.missing.slice(0, 8).join(' | ')}`);
  }
  console.log(`${label}: ${info.rendered} ranh`);
}

async function liveQhcNames() {
  const res = await fetch(`${LIVE_ORIGIN}/api/gee?action=getProjectIndex`);
  if (!res.ok) throw new Error(`getProjectIndex HTTP ${res.status}`);
  const data = await res.json();
  const names = (data.projects || [])
    .map(p => p && p.tenQH)
    .filter(n => typeof n === 'string' && /^\s*QHC(?![A-Z])/i.test(n));
  if (!names.some(n => /Chân Mây/.test(n))) throw new Error('Danh mục không có QHC Chân Mây');
  return names;
}

function seedScript(payload) {
  const qhpk = 'QHPK Thanh Toàn';
  const names = [...payload.qhc, qhpk];
  const layers = [
    ...payload.qhc.map(n => `${n}|ranh-gioi`),
    `${qhpk}|ranh-gioi`
  ];
  localStorage.setItem('qhhue_intro_off', '1');
  sessionStorage.setItem('qh_mobile_fs_dismiss', '1');
  if (sessionStorage.getItem('qh_seed_done') === '1') return;
  sessionStorage.setItem('qh_seed_done', '1');
  if (payload.invalid) {
    localStorage.setItem('qh_hidden_projects', '{"not":"array"}');
    localStorage.setItem('qh_hidden_layers', '[');
  } else {
    localStorage.setItem('qh_hidden_projects', JSON.stringify(names));
    localStorage.setItem('qh_hidden_layers', JSON.stringify(layers));
  }
  localStorage.removeItem('qh_storage_version');
  if (payload.kindFix) localStorage.setItem('qh_hidden_kind_fix', '1');
  else localStorage.removeItem('qh_hidden_kind_fix');
}

async function labelsOnScreen(page) {
  return page.evaluate(async () => {
    const { planMap, getViewMode } = await import('./js/planMap.js');
    const { map } = await import('./js/mapEngine.js');
    const m = getViewMode() === 'QH' && planMap ? planMap : map;
    const host = m.getContainer();
    const box = host.getBoundingClientRect();
    const hits = [...host.querySelectorAll('.project-label span')].map(el => {
      const r = el.getBoundingClientRect();
      const text = el.innerText.replace(/\s+/g, ' ').trim();
      const on = r.width > 0 && r.height > 0
        && r.left < box.right - 2 && r.right > box.left + 2
        && r.top < box.bottom - 2 && r.bottom > box.top + 2;
      return { text, on };
    });
    // QHC 1/10.000 đang mở lô thì không gắn tem «TT Huế 2045»; coi vùng lõi vào khung khi ranh tiểu vùng cắt khung nhìn.
    let core = hits.some(h => /TT Huế 2045/.test(h.text) && h.on);
    if (!core) {
      try {
        const { coreFrame } = await import('./js/qhc2045Layer.js');
        const tv = await coreFrame();
        const b = m.getBounds();
        core = (tv || []).some(f => {
          try { return b.intersects(L.geoJSON(f).getBounds()); } catch { return false; }
        });
      } catch { core = false; }
    }
    return {
      chan: hits.some(h => /Chân Mây/.test(h.text) && h.on),
      core,
      on: hits.filter(h => h.on).map(h => h.text)
    };
  });
}

async function openAxisPanel(page) {
  if (!(await page.evaluate(() => document.body.classList.contains('right-collapsed')))) return;
  await page.click('#axisDock [data-axis-dock="quyhoach"]');
  await page.waitForFunction(() => !document.body.classList.contains('right-collapsed'));
}

async function staleDesktop(page, base, { qhc, panel, shot }) {
  await page.goto(withLeafletEngine(base), { waitUntil: 'domcontentloaded', timeout: 45000 });
  await waitCatalog(page);
  if (panel) {
    await openAxisPanel(page);
    await page.waitForTimeout(400);
  }
  await openLevel(page, 'qhc10');
  let seen = null;
  for (let i = 0; i < 30; i++) {
    seen = await labelsOnScreen(page);
    if (seen.chan && seen.core) break;
    await page.waitForTimeout(400);
  }
  if (!seen?.chan || !seen?.core) {
    throw new Error(`${shot}: nhãn không nằm trong khung ${JSON.stringify(seen)}`);
  }
  const stored = await page.evaluate((qhc) => ({
    version: localStorage.getItem('qh_storage_version'),
    kind: localStorage.getItem('qh_hidden_kind_fix'),
    hiddenRaw: localStorage.getItem('qh_hidden_projects'),
    layers: JSON.parse(localStorage.getItem('qh_hidden_layers') || '[]'),
    qhc
  }), qhc);
  if (stored.version !== '3') throw new Error(`${shot}: phiên lưu trữ ${stored.version}`);
  if (stored.kind) throw new Error(`${shot}: còn cờ qh_hidden_kind_fix`);
  if (stored.hiddenRaw != null) throw new Error(`${shot}: còn khóa qh_hidden_projects`);
  if (stored.layers.some(k => /\|ranh-gioi$/.test(k))) {
    throw new Error(`${shot}: còn khóa ranh-gioi trong qh_hidden_layers`);
  }
  fs.mkdirSync(shotDir, { recursive: true });
  const file = path.join(shotDir, shot);
  await page.screenshot({ path: file });
  console.log('shot', file, seen.on.join(' | '));
  const chan = qhc.find(n => /Chân Mây/.test(n));
  await page.evaluate((name) => {
    localStorage.setItem('qh_hidden_projects', JSON.stringify([name]));
  }, chan);
  await page.reload({ waitUntil: 'domcontentloaded', timeout: 45000 });
  await waitCatalog(page);
  await openLevel(page, 'qhc10');
  const after = await page.evaluate((name) => ({
    version: localStorage.getItem('qh_storage_version'),
    hiddenRaw: localStorage.getItem('qh_hidden_projects'),
    inMemory: null
  }), chan);
  const memory = await page.evaluate(async (name) => {
    const { state } = await import('./js/state.js');
    const { visibleOutlineNames } = await import('./js/projectLayer.js');
    return {
      hidden: state.hiddenProjects.has(name),
      outlined: visibleOutlineNames('QHC').some(p => p.name === name)
    };
  }, chan);
  if (after.version !== '3' || after.hiddenRaw != null || memory.hidden || !memory.outlined) {
    throw new Error(`${shot}: phiên 3 vẫn khôi phục ẩn ranh ${JSON.stringify({ after, memory })}`);
  }
}

async function openLevel(page, id) {
  const current = await page.evaluate(() => document.body.dataset.level || '');
  if (current === id) return;
  await openAxisPanel(page);
  const axis = id === 'urban' ? 'hanhchinh' : 'quyhoach';
  const onAxis = await page.evaluate((want) => document.querySelector('#layerMagTrack .is-current')?.dataset.mainTab === want, axis);
  if (!onAxis) {
    await page.locator('#layerMagTrack .is-current').click({ force: true });
    await page.locator(`#layerMagMenu:not([hidden]) [data-mag-go="${axis}"]`).click();
    await page.waitForFunction((want) => document.querySelector('#layerMagTrack .is-current')?.dataset.mainTab === want, axis);
  }
  await page.evaluate(() => {
    const menu = document.getElementById('layerMagMenu');
    if (menu) menu.hidden = true;
  });
  if (id === 'urban') {
    await page.evaluate(async () => {
      const { setLevel } = await import('./js/mapLevel.js');
      setLevel('urban', { keepView: true });
    });
  } else {
    const sel = page.locator('#qhLevelSelect');
    await sel.waitFor({ state: 'visible' });
    await sel.selectOption(id);
  }
  await page.waitForFunction((want) => document.body.dataset.level === want, id);
}

async function scene(page, name) {
  const origin = new URL(page.url());
  await page.goto(withLeafletEngine(`${origin.origin}/`), { waitUntil: 'domcontentloaded', timeout: 45000 });
  await waitCatalog(page);
  // Khung mở trang là ranh thành phố (gồm Chân Mây). Zoom 13 tại tâm cũ không phủ đông nam.
  await page.evaluate(async () => {
    const { centerOnCity } = await import('./js/mapEngine.js');
    centerOnCity({ animate: false });
  });
  await openLevel(page, 'qhc10');
  let last = null;
  for (let i = 0; i < 24; i++) {
    last = await page.evaluate(async () => {
      const { planMap, getViewMode } = await import('./js/planMap.js');
      const { map } = await import('./js/mapEngine.js');
      const { state } = await import('./js/state.js');
      const m = getViewMode() === 'QH' && planMap ? planMap : map;
      const entry = (state.projectCatalog || []).find(p => /Chân Mây/.test(String(p.tenQH || '')));
      const spans = [...m.getContainer().querySelectorAll('.project-label span')].map(el => el.innerText.replace(/\s+/g, ' ').trim());
      let hit = false;
      if (entry?.boundary && window.L) {
        try { hit = m.getBounds().intersects(L.geoJSON(entry.boundary).getBounds()); } catch { hit = false; }
      }
      let core = spans.some(t => /TT Huế 2045/.test(t));
      if (!core) {
        try {
          const { coreFrame } = await import('./js/qhc2045Layer.js');
          const tv = await coreFrame();
          const b = m.getBounds();
          core = (tv || []).some(f => {
            try { return b.intersects(L.geoJSON(f).getBounds()); } catch { return false; }
          });
        } catch { core = false; }
      }
      return { hit, spans, zoom: m.getZoom(), core, chan: spans.some(t => /Chân Mây/.test(t)) };
    });
    if (last.hit && last.core && last.chan) break;
    await page.waitForTimeout(400);
  }
  if (!last?.hit || !last.chan || !last.core) {
    throw new Error(`${name}: Chân Mây hoặc vùng trung tâm không vào khung ${JSON.stringify(last)}`);
  }
  for (const level of ['qhc10', 'qhpk', 'qhc10', 'qhct', 'qhc10']) {
    await openLevel(page, level);
    const key = level === 'qhc10' ? 'QHC' : level === 'qhpk' ? 'QHPK' : 'QHCT';
    let info = null;
    for (let i = 0; i < 16; i++) {
      info = await rendered(page, key);
      if (!info.missing.length && info.expected > 0) break;
      await page.waitForTimeout(400);
    }
    assertCount(`${name} ${level}`, info);
  }
  await page.evaluate(() => document.body.classList.add('right-collapsed'));
  await page.waitForTimeout(200);
  fs.mkdirSync(shotDir, { recursive: true });
  const file = path.join(shotDir, name);
  await page.screenshot({ path: file });
  console.log('shot', file);
  const hidden = await page.evaluate(async () => {
    const row = [...document.querySelectorAll('#projectList .project-row')].find(el => /Chân Mây/.test(el.textContent || ''));
    const box = row?.querySelector('input[data-project]');
    if (!box) return { ok: false, reason: 'không thấy ô Chân Mây' };
    box.checked = false;
    box.dispatchEvent(new Event('change', { bubbles: true }));
    const { state } = await import('./js/state.js');
    const { projectLotsDrawn } = await import('./js/projectFiles.js');
    const { visibleOutlineNames } = await import('./js/projectLayer.js');
    const name = (state.projectCatalog || []).map(p => p.tenQH).find(n => /Chân Mây/.test(String(n || '')));
    const still = visibleOutlineNames('QHC').some(p => /Chân Mây/.test(p.name));
    const lots = name ? projectLotsDrawn(name) : null;
    return { ok: !!name && still && lots === false && box.checked === false, name, still, lots, checked: box.checked };
  });
  if (!hidden.ok) throw new Error(`${name}: bỏ chọn QHC 1/10.000 phải giữ ranh và tắt lô ${JSON.stringify(hidden)}`);
  const after = await rendered(page, 'QHC');
  assertCount(`${name} sau bỏ chọn`, after);
  if (!after.names.some(n => /Chân Mây/.test(n))) throw new Error(`${name}: Chân Mây mất khỏi danh sách ranh`);
}

async function main() {
  const chrome = chromePath();
  if (!chrome) throw new Error('Không thấy Chrome. Đặt CHROME_PATH.');
  const pw = await loadPlaywright();
  const server = await startServer();
  const port = server.address().port;
  const base = `http://127.0.0.1:${port}/`;
  const browser = await pw.chromium.launch({
    executablePath: chrome,
    args: ['--no-sandbox', '--disable-dev-shm-usage']
  });
  const qhc = await liveQhcNames();
  console.log('QHC trong danh mục:', qhc.join(' | '));
  try {
    const desk = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const deskPage = await desk.newPage();
    deskPage.on('pageerror', (e) => console.log('ERR', e.message));
    await deskPage.addInitScript(() => {
      localStorage.setItem('qhhue_intro_off', '1');
      sessionStorage.setItem('qh_mobile_fs_dismiss', '1');
    });
    await deskPage.goto(withLeafletEngine(base), { waitUntil: 'domcontentloaded', timeout: 45000 });
    await scene(deskPage, 'qhc-desktop.png');
    await desk.close();

    const seeds = [
      { width: 1920, height: 1080, kindFix: true, invalid: false, panel: true, shot: 'qhc-desk-1920-stuck.png' },
      { width: 1536, height: 864, kindFix: false, invalid: false, panel: false, shot: 'qhc-desk-1536-legacy.png' },
      { width: 1366, height: 768, kindFix: true, invalid: true, panel: false, shot: 'qhc-desk-1366-invalid.png' }
    ];
    for (const seed of seeds) {
      const ctx = await browser.newContext({ viewport: { width: seed.width, height: seed.height } });
      const page = await ctx.newPage();
      page.on('pageerror', (e) => console.log('ERR', seed.shot, e.message));
      await page.addInitScript(seedScript, { qhc, kindFix: seed.kindFix, invalid: seed.invalid });
      await staleDesktop(page, base, { qhc, panel: seed.panel, shot: seed.shot });
      await ctx.close();
    }

    const phone = await browser.newContext({
      viewport: { width: 915, height: 412 },
      isMobile: true,
      hasTouch: true
    });
    const phonePage = await phone.newPage();
    phonePage.on('pageerror', (e) => console.log('ERR', e.message));
    await phonePage.addInitScript(() => {
      localStorage.setItem('qhhue_intro_off', '1');
      sessionStorage.setItem('qh_mobile_fs_dismiss', '1');
    });
    await phonePage.goto(withLeafletEngine(base), { waitUntil: 'domcontentloaded', timeout: 45000 });
    await scene(phonePage, 'qhc-phone-land.png');
    await phone.close();
  } finally {
    await browser.close();
    await new Promise((resolve) => server.close(resolve));
  }
  console.log('qhc outlines: ok');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
