// Chụp trước (origin/main) / sau (nhánh) các lô chứng minh landPatternKey.
// Đóng Giới thiệu. Ảnh → docs/screenshots/.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pub = path.join(root, 'public');
const SHOT_DIR = path.join(root, 'docs/screenshots');
const FILES = ['public/js/tt16Symbols.js'];

/** @type {{ id: string, project: RegExp, lat: number, lng: number, z: number, layer: string, name: string, keyOld: string, keyNew: string, note: string }[]} */
const SITES = [
  {
    id: 'qhpk-daotao-nc',
    project: /TT phía Nam|tt-phia-nam|phia Nam/i,
    search: 'phía Nam',
    lat: 16.45672,
    lng: 107.58815,
    z: 18,
    layer: 'HT_DAT_DaotaoNC',
    name: 'NC.A-06 – QHPK TT phía Nam #486',
    keyOld: 'DT-NC',
    keyNew: 'DT-NC',
    note: 'Phan Boi Chau / Truong An — dien tich pilot 27452 m2 (khong co lo 22400-22700 dao tao)'
  },
  {
    id: 'qhpk-ono-olx',
    project: /Thủy Biều|Thuy Bieu|thuy-bieu/i,
    search: 'Thủy Biều',
    lat: 16.43598,
    lng: 107.54803,
    z: 18,
    layer: 'Đất ở làng xóm chỉnh trang',
    name: 'OCT27 – QHPK Thủy Biều #56',
    keyOld: 'O-NO',
    keyNew: 'O-LX',
    note: 'TT16 DAT_O_Langxom / token LANGXOM'
  },
  {
    id: 'qhpk-ho-ss',
    project: /TT phía Tây|tt-phia-tay|phia Tây/i,
    search: 'phía Tây',
    lat: 16.45585,
    lng: 107.56896,
    z: 18,
    layer: 'Đất sông suối, kênh, rạch',
    name: 'MN.B-06',
    keyOld: 'HO',
    keyNew: 'SS',
    note: 'TT16 DAT_KHAC_Songsuoi — khong phai mat nuoc HO'
  },
  {
    id: 'qhpk-tm-ono',
    project: /Phú Hậu|Phu Hau|phu-hau/i,
    search: 'Phú Hậu',
    lat: 16.48166,
    lng: 107.58955,
    z: 18,
    layer: 'Đất ở hiện hữu',
    name: 'OH-TM1.12',
    keyOld: '9-TM',
    keyNew: 'O-NO',
    note: 'Lop dat o; ma lo OH-TM* khong duoc khoa 9-TM'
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
  for (const [rel, buf] of Object.entries(bak)) {
    fs.writeFileSync(path.join(root, rel), buf);
  }
}

async function prepareAxis(page) {
  await page.evaluate(() => {
    localStorage.setItem('qhhue_intro_off', '1');
    sessionStorage.setItem('qh_mobile_fs_dismiss', '1');
    document.getElementById('introOverlay')?.remove();
    document.body.classList.remove('intro-open');
    document.getElementById('overviewPanel')?.setAttribute('hidden', '');
    document.body.classList.remove('overview-open');
  });
  await page.evaluate(() => {
    const btn = document.getElementById('btnOverviewClose') || document.querySelector('#overviewPanel .ov-close');
    btn?.click();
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
  await page.evaluate(async () => {
    const { map, refreshQhpkTiles } = await import('./js/mapEngine.js');
    window.__qhMap = map;
    window.__qhRefresh = refreshQhpkTiles;
  });
}

async function openProject(page, projectRe, searchHint) {
  await page.evaluate(async ({ src, hint }) => {
    const re = new RegExp(src, 'i');
    const search = document.getElementById('layerSearch');
    if (search) {
      search.focus();
      search.value = hint || '';
      search.dispatchEvent(new Event('input', { bubbles: true }));
      search.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      try {
        const { applyProjectListQuery } = await import('./js/projectLayer.js');
        applyProjectListQuery(hint || '');
      } catch { /* */ }
    }
    // Bỏ tick đồ án đang chọn không khớp
    for (const chk of document.querySelectorAll('#projectList input[data-project]:checked')) {
      const row = chk.closest('.project-row');
      if (row && !re.test(row.textContent || '')) chk.click();
    }
    const rows = [...document.querySelectorAll('#projectList .project-row')];
    const hit = rows.find((el) => re.test(el.textContent || '') && el.offsetParent);
    if (!hit) return false;
    const chk = hit.querySelector('input[data-project]');
    if (chk && !chk.checked) chk.click();
    hit.querySelector('[data-focus]')?.click();
    return true;
  }, { src: projectRe.source, hint: searchHint });
  await page.waitForTimeout(800);
}

async function shootSite(page, site, tag) {
  const hint = site.search || site.project.source.replace(/[|()\\]/g, ' ').trim().split(/\s+/)[0];
  await openProject(page, site.project, hint);
  await page.evaluate(({ lat, lng, z }) => {
    window.__qhMap.setView([lat, lng], z, { animate: false });
    window.__qhMap.fire('moveend');
    window.__qhRefresh?.();
  }, site);
  await page.waitForFunction(() => {
    const n = document.getElementById('dataLoadNotice');
    if (!n || n.hidden || !n.offsetParent) return true;
    return getComputedStyle(n).opacity === '0';
  }, { timeout: 120000 }).catch(() => {});
  await page.waitForTimeout(2500);
  await page.evaluate(() => {
    document.getElementById('overviewPanel')?.setAttribute('hidden', '');
    document.body.classList.remove('overview-open', 'intro-open');
    document.getElementById('btnOverviewClose')?.click();
    document.getElementById('introOverlay')?.remove();
  });
  await page.waitForFunction(
    () => document.querySelectorAll('.qhpk-tile-fill, .qhpk-tile-hatch').length > 0,
    { timeout: 60000 }
  ).catch(() => {});
  // Click lô để mở popup (nếu pane bắt được)
  await page.evaluate(async ({ lat, lng }) => {
    try {
      const { clickLandLot, map } = await import('./js/mapEngine.js');
      const latlng = window.L?.latLng?.(lat, lng) || { lat, lng };
      const container = map.getContainer();
      const pt = map.latLngToContainerPoint(latlng);
      const fake = {
        latlng,
        containerPoint: pt,
        layerPoint: map.latLngToLayerPoint(latlng),
        originalEvent: { target: container, clientX: pt.x, clientY: pt.y, preventDefault() {}, stopPropagation() {} }
      };
      clickLandLot({ layer: '', name: '' }, map, fake, {});
      map.fire('click', fake);
    } catch { /* */ }
  }, site);
  await page.waitForTimeout(1200);

  const expectedKey = tag === 'before' ? site.keyOld : site.keyNew;
  await page.evaluate(({ layer, name, keyOld, keyNew, expectedKey, tag, note }) => {
    document.getElementById('__qhShotBadge')?.remove();
    const el = document.createElement('div');
    el.id = '__qhShotBadge';
    el.style.cssText = [
      'position:fixed', 'left:12px', 'bottom:12px', 'z-index:99999',
      'max-width:520px', 'padding:10px 12px', 'border-radius:8px',
      'background:rgba(15,23,42,.92)', 'color:#f8fafc',
      'font:12px/1.35 ui-sans-serif,system-ui,Segoe UI,sans-serif',
      'box-shadow:0 8px 24px rgba(0,0,0,.35)', 'pointer-events:none'
    ].join(';');
    el.innerHTML = [
      `<div><b>${tag.toUpperCase()}</b> · kỳ vọng <code>${expectedKey}</code></div>`,
      `<div>Lớp: ${layer}</div>`,
      `<div>Lô: ${name}</div>`,
      `<div>Key: ${keyOld} → ${keyNew}</div>`,
      note ? `<div style="opacity:.85">${note}</div>` : ''
    ].join('');
    document.body.appendChild(el);
  }, { ...site, expectedKey, tag });

  const file = path.join(SHOT_DIR, `${site.id}-${tag}.png`);
  await page.screenshot({ path: file, fullPage: false });
  console.log(file);
  return file;
}

async function runPass(tag) {
  const server = await startServer();
  const port = server.address().port;
  const chromium = await loadChromium();
  const chrome = [
    process.env.CHROME_PATH,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe'
  ].find((p) => p && fs.existsSync(p));
  if (!chrome) throw new Error('Không tìm thấy Chrome');
  const browser = await chromium.launch({
    executablePath: chrome,
    headless: true,
    args: ['--no-sandbox', '--disable-dev-shm-usage']
  });
  const shots = [];
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
    await page.goto(`http://127.0.0.1:${port}/?v=${tag}`, { waitUntil: 'domcontentloaded', timeout: 90000 });
    await prepareAxis(page);
    for (const site of SITES) {
      shots.push(await shootSite(page, site, tag));
    }
  } finally {
    await browser.close();
    server.close();
  }
  return shots;
}

fs.mkdirSync(SHOT_DIR, { recursive: true });
fs.writeFileSync(
  path.join(SHOT_DIR, 'qhpk-pattern-verify.json'),
  JSON.stringify({ generated: new Date().toISOString(), sites: SITES.map(({ project, ...s }) => s) }, null, 2)
);

const all = [];
let bak = null;
try {
  bak = swapMain();
  all.push(...await runPass('before'));
} finally {
  if (bak) restore(bak);
}
all.push(...await runPass('after'));

console.log(JSON.stringify({ ok: true, shots: all }, null, 2));
