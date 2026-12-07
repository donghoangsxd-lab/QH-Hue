// Chụp NOXH Phong Hiền: z15 chỉ SĐĐ, z17 bật QH phân lô. Đóng Giới thiệu.
//   node scripts/shot-qhct-phanlo.mjs
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pub = path.join(root, 'public');
const SHOT_DIR = fs.existsSync('C:/opt/cursor/artifacts')
  ? 'C:/opt/cursor/artifacts'
  : (fs.existsSync('/opt/cursor/artifacts') ? '/opt/cursor/artifacts' : path.join(root, 'artifacts'));
fs.mkdirSync(SHOT_DIR, { recursive: true });

const SLUG = 'qhct-khu-nha-o-xa-hoi-xa-phong-hien-52254bb4';
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.pmtiles': 'application/octet-stream',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
  '.svg': 'image/svg+xml',
  '.webmanifest': 'application/manifest+json'
};

function startServer() {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/gcs/')) {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ projects: [] }));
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
    const stat = fs.statSync(file);
    const type = TYPES[path.extname(file)] || 'application/octet-stream';
    const range = req.headers.range;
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

function chromePath() {
  if (process.env.CHROME_PATH && fs.existsSync(process.env.CHROME_PATH)) return process.env.CHROME_PATH;
  return [
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/google-chrome'
  ].find((p) => fs.existsSync(p)) || null;
}

function pathToFileUrl(p) {
  const abs = path.resolve(p);
  if (process.platform === 'win32') return `file:///${abs.replace(/\\/g, '/')}`;
  return `file://${abs}`;
}

async function loadChromium() {
  const candidate = path.join(root, 'node_modules', 'playwright-core', 'index.js');
  if (!fs.existsSync(candidate)) {
    spawnSync('npm', ['i', '--no-save', 'playwright-core@1.49.1'], { cwd: root, stdio: 'inherit', shell: true });
  }
  const mod = await import(pathToFileUrl(path.join(root, 'node_modules', 'playwright-core', 'index.js')));
  return mod.chromium || mod.default.chromium;
}

function readIndex() {
  const text = fs.readFileSync(path.join(root, 'public/js/qhctTileIndex.js'), 'utf8');
  const m = text.match(/export const QHCT_TILE_INDEX = (\[[\s\S]*?\n\]);/);
  return m ? JSON.parse(m[1]) : [];
}

async function waitTiles(page, label, timeoutMs = 90000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const pct = await page.evaluate((name) => {
      const notice = document.getElementById('dataLoadNotice');
      const rows = [...document.querySelectorAll('.layer-load-pct')];
      const hit = rows.find((el) => (el.closest('.layer-row')?.textContent || '').includes(name));
      const text = (hit && hit.textContent) || (notice && notice.textContent) || '';
      const m = /(\d+)\s*%/.exec(text);
      return m ? Number(m[1]) : null;
    }, label);
    if (pct === 100) return true;
    const painted = await page.evaluate(() => {
      try {
        const stats = window.__qhpkTileStats || null;
        return stats;
      } catch {
        return null;
      }
    });
    await page.waitForTimeout(500);
    if (painted && painted.ink > 0 && Date.now() - start > 4000) {
      // fallback: ink đã có sau vài giây
      const stillLoading = await page.evaluate(() => {
        const notice = document.getElementById('dataLoadNotice');
        return !!(notice && /đang|tải/i.test(notice.textContent || '') && !/100\s*%/.test(notice.textContent || ''));
      });
      if (!stillLoading) return true;
    }
  }
  return false;
}

const server = await startServer();
const port = server.address().port;
const base = `http://127.0.0.1:${port}/`;
const chrome = chromePath();
const chromium = await loadChromium();
const browser = await chromium.launch({
  headless: true,
  executablePath: chrome || undefined,
  args: ['--hide-scrollbars']
});
const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
const index = readIndex();
const row = index.find((s) => s.slug === SLUG);
const shots = [];

try {
  if (!row) throw new Error(`Thiếu ${SLUG} trong qhctTileIndex`);
  await page.addInitScript(() => {
    localStorage.setItem('qhhue_intro_off', '1');
    sessionStorage.setItem('qh_mobile_fs_dismiss', '1');
  });
  await page.goto(base, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.evaluate(() => {
    document.getElementById('introOverlay')?.remove();
    document.body.classList.remove('intro-open');
    const btn = document.getElementById('btnIntro');
    if (btn && btn.getAttribute('aria-pressed') === 'true') btn.click();
    const overview = document.getElementById('overviewPanel');
    if (overview) overview.hidden = true;
    document.body.classList.remove('overview-open');
  });
  await page.waitForTimeout(800);
  if (await page.evaluate(() => document.body.classList.contains('right-collapsed'))) {
    await page.click('#axisDock [data-axis-dock="quyhoach"]');
  }
  await page.locator('#qhLevelSelect').selectOption('qhct');
  await page.waitForFunction(() => document.body.dataset.level === 'qhct');
  await page.evaluate(() => {
    const box = document.getElementById('chk_qhct');
    if (box && !box.checked) box.click();
  });

  await page.evaluate(async ({ name, bbox, z }) => {
    const { state } = await import('./js/state.js');
    state.lotProjects.clear();
    state.lotProjects.add(name);
    const { map, refreshQhpkTiles } = await import('./js/mapEngine.js');
    const [w, s, e, n] = bbox;
    map.fitBounds([[s, w], [n, e]], { animate: false, padding: [48, 48] });
    map.setZoom(z, { animate: false });
    refreshQhpkTiles();
  }, { name: row.name, bbox: row.bbox, z: 15 });

  await page.waitForTimeout(4500);
  await waitTiles(page, 'QHCT');
  await page.evaluate(() => {
    document.getElementById('introOverlay')?.remove();
    document.body.classList.remove('intro-open', 'overview-open');
    const overview = document.getElementById('overviewPanel');
    if (overview) overview.hidden = true;
  });
  const z15 = path.join(SHOT_DIR, 'qhct-phanlo-noxh-z15-sdd.png');
  await page.screenshot({ path: z15, fullPage: false });
  shots.push(z15);
  console.log(JSON.stringify({ shot: z15, z: 15, phanlo: false }));

  await page.evaluate(async ({ name, bbox }) => {
    const { map, refreshQhpkTiles } = await import('./js/mapEngine.js');
    const { state } = await import('./js/state.js');
    state.lotProjects.clear();
    state.lotProjects.add(name);
    const [w, s, e, n] = bbox;
    map.fitBounds([[s, w], [n, e]], { animate: false, padding: [48, 48] });
    map.setZoom(17, { animate: false });
    refreshQhpkTiles();
    const chk = document.getElementById('chk_qh_phanlo');
    if (chk && !chk.checked) chk.click();
  }, { name: row.name, bbox: row.bbox });

  await page.waitForTimeout(5000);
  await waitTiles(page, 'QH phân lô');
  await page.evaluate(() => {
    document.getElementById('introOverlay')?.remove();
    document.body.classList.remove('intro-open', 'overview-open');
  });
  const z17 = path.join(SHOT_DIR, 'qhct-phanlo-noxh-z17.png');
  await page.screenshot({ path: z17, fullPage: false });
  shots.push(z17);
  console.log(JSON.stringify({ shot: z17, z: 17, phanlo: true }));

  for (const out of shots) {
    const local = path.join(root, 'artifacts', path.basename(out));
    try { fs.copyFileSync(out, local); } catch { /* ignore */ }
  }
} finally {
  await browser.close();
  server.close();
}
console.log(JSON.stringify({ ok: true, shots, shotDir: SHOT_DIR }));
