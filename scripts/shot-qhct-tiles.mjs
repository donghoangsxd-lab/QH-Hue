// Chụp vài đồ án QHCT (PMTiles). Đóng Giới thiệu. Không in GeoJSON.
//   node scripts/shot-qhct-tiles.mjs
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pub = path.join(root, 'public');
const SHOT_DIR = fs.existsSync('/opt/cursor/artifacts')
  ? '/opt/cursor/artifacts'
  : path.join(root, 'artifacts');
fs.mkdirSync(SHOT_DIR, { recursive: true });

const TARGETS = [
  { slug: 'qhct-khu-nha-o-xa-hoi-xa-phong-hien-52254bb4', tag: 'new-noxh', z: 15 },
  { slug: 'qhct-dieu-chinh-cuc-bo-khu-nha-o-xa-hoi-xa-phong-hien-43940a53', tag: 'new-noxh-dc', z: 15 },
  { slug: 'qhct-khu-dan-cu-ha-cang-thi-tran-phong-dien-8383a718', tag: 'new-ha-cang', z: 15 }
];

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

async function loadChromium() {
  const candidate = path.join(root, 'node_modules', 'playwright-core', 'index.js');
  if (!fs.existsSync(candidate)) {
    spawnSync('npm', ['i', '--no-save', 'playwright-core@1.49.1'], { cwd: root, stdio: 'inherit', shell: true });
  }
  const mod = await import(pathToFileUrl(path.join(root, 'node_modules', 'playwright-core', 'index.js')));
  return mod.chromium || mod.default.chromium;
}

function pathToFileUrl(p) {
  const abs = path.resolve(p);
  if (process.platform === 'win32') return `file:///${abs.replace(/\\/g, '/')}`;
  return `file://${abs}`;
}

function readIndex() {
  const text = fs.readFileSync(path.join(root, 'public/js/qhctTileIndex.js'), 'utf8');
  const m = text.match(/export const QHCT_TILE_INDEX = (\[[\s\S]*?\n\]);/);
  return m ? JSON.parse(m[1]) : [];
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
const shots = [];

try {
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

  for (const t of TARGETS) {
    const row = index.find((s) => s.slug === t.slug);
    if (!row) {
      console.log(JSON.stringify({ skip: t.slug, reason: 'not in index' }));
      continue;
    }
    await page.evaluate(async ({ name, bbox, z }) => {
      const { QHCT_TILE_SCHEMES } = await import('./js/qhpkTiles.js');
      const { state } = await import('./js/state.js');
      state.lotProjects.clear();
      state.lotProjects.add(name);
      const { map, refreshQhpkTiles } = await import('./js/mapEngine.js');
      const [w, s, e, n] = bbox;
      map.fitBounds([[s, w], [n, e]], { animate: false, padding: [40, 40] });
      if (z) map.setZoom(z, { animate: false });
      refreshQhpkTiles();
    }, { name: row.name, bbox: row.bbox, z: t.z });
    await page.waitForTimeout(3500);
    const out = path.join(SHOT_DIR, `qhct-${t.tag}.png`);
    await page.screenshot({ path: out, fullPage: false });
    const local = path.join(root, 'artifacts', `qhct-${t.tag}.png`);
    try { fs.copyFileSync(out, local); } catch { /* ignore */ }
    shots.push(out);
    console.log(JSON.stringify({ shot: out, local, slug: t.slug, name: row.name }));
  }
} finally {
  await browser.close();
  server.close();
}
console.log(JSON.stringify({ ok: true, shots }));
