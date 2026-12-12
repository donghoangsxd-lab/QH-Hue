/**
 * Chụp ảnh dòng thời tiết — docs/screenshots/weather-line/
 * desktop: 1600x900, mobile: 390x844
 * Run: node scripts/shot-weather-line.mjs
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pub = path.join(root, 'public');
const OUT = path.join(root, 'docs', 'screenshots', 'weather-line');
fs.mkdirSync(OUT, { recursive: true });

// ── Local HTTP server ──────────────────────────────────────────────────────────
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript',
  '.mjs': 'application/javascript',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.geojson': 'application/json',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.webmanifest': 'application/manifest+json',
};

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1');
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/gcs/')) {
    res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store',
      'access-control-allow-origin': '*' });
    res.end('{}');
    return;
  }
  let rel = decodeURIComponent(url.pathname);
  if (rel === '/' || rel.endsWith('/')) rel = rel.replace(/\/$/, '') + '/index.html';
  const file = path.normalize(path.join(pub, rel));
  if (!file.startsWith(pub) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    res.writeHead(404); res.end('nf'); return;
  }
  const type = TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream';
  const stat = fs.statSync(file);
  res.writeHead(200, { 'content-type': type, 'content-length': String(stat.size),
    'access-control-allow-origin': '*' });
  fs.createReadStream(file).pipe(res);
});

await new Promise((r) => server.listen(0, '127.0.0.1', r));
const port = server.address().port;
const BASE = `http://127.0.0.1:${port}`;
console.log(`Server: ${BASE}`);

// ── Playwright ────────────────────────────────────────────────────────────────
function findChrome() {
  const local = process.env.LOCALAPPDATA || '';
  const candidates = [
    process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
    process.env.CHROME_PATH,
    path.join(local, 'ms-playwright', 'chromium-1259', 'chrome-win', 'chrome.exe'),
    path.join(local, 'ms-playwright', 'chromium-1255', 'chrome-win', 'chrome.exe'),
    path.join(local, 'ms-playwright', 'chromium-1148', 'chrome-win', 'chrome.exe'),
    path.join(local, 'ms-playwright', 'chromium-1169', 'chrome-win', 'chrome.exe'),
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  ].filter(Boolean);
  for (const c of candidates) if (c && fs.existsSync(c)) return c;
  return null;
}

async function loadPw() {
  const { createRequire } = await import('node:module');
  const { pathToFileURL } = await import('node:url');
  const tries = [
    async () => import('playwright-core'), async () => import('playwright'),
    async () => createRequire(path.join(root, 'package.json'))('playwright-core'),
    async () => {
      const c = path.join(root, '.cache/playwright-core/node_modules/playwright-core/index.js');
      if (!fs.existsSync(c)) throw new Error('no cache');
      return import(pathToFileURL(c).href);
    }
  ];
  let last;
  for (const t of tries) { try { return await t(); } catch (e) { last = e; } }
  throw last || new Error('playwright missing');
}

const pw = await loadPw().catch((e) => { console.error('Playwright:', e.message); server.close(); process.exit(1); });
const chrome = findChrome();
if (!chrome) { console.error('No Chromium found'); server.close(); process.exit(1); }
console.log(`Chrome: ${chrome}`);

const { chromium } = pw;
const browser = await chromium.launch({
  headless: true, executablePath: chrome,
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu']
});

// Dữ liệu thời tiết mock
const MOCK_WEATHER = JSON.stringify({
  current: { temperature_2m: 27.3 },
  daily: {
    relative_humidity_2m_min: [85],
    relative_humidity_2m_max: [90],
    precipitation_probability_max: [0],
  },
});

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

async function shot(name, width, height) {
  const ctx = await browser.newContext({ viewport: { width, height } });
  const page = await ctx.newPage();

  // Mock open-meteo fetch tại trình duyệt bằng Service Worker bypass (inject script)
  // Inject mock trước khi page load
  await page.addInitScript(`
    const _origFetch = window.fetch;
    window.fetch = function(url, opts) {
      if (typeof url === 'string' && url.includes('open-meteo.com')) {
        return Promise.resolve(new Response(${JSON.stringify(MOCK_WEATHER)}, {
          status: 200, headers: { 'content-type': 'application/json' }
        }));
      }
      return _origFetch.apply(this, arguments);
    };
    // Suppress loud errors from modules not loaded
    window.__qhShotMode = true;
    try { localStorage.setItem('qhhue_intro_off','1'); } catch {}
    try { localStorage.setItem('qhhue_whats_new_seen', String(Date.now()+86400000)); } catch {}
  `);

  const url = `${BASE}/?engine=maplibre`;
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });

  // Ẩn intro/overview overlay ngay sau DOMContentLoaded
  await page.evaluate(() => {
    document.querySelectorAll('#introOverlay,.ov-root,[id$="Overlay"],[id^="intro"]').forEach((el) => {
      el.hidden = true; el.style.display = 'none';
    });
    document.body.classList.remove('intro-open','overview-open');
  }).catch(() => {});

  // Chờ MapLibre map object sẵn sàng và idle (tiles đã load)
  try {
    await page.waitForFunction(
      () => {
        const proto = window.__maplibreProto;
        if (!proto?.map) return false;
        try { return proto.map.loaded(); } catch { return false; }
      },
      null, { timeout: 15000 }
    );
    console.log(`[${name}] map loaded`);
  } catch {
    console.warn(`[${name}] map not idle yet – continuing`);
  }

  // Chờ dòng thời tiết hiện
  try {
    await page.waitForFunction(
      () => { const el = document.getElementById('weatherLine'); return el && !el.hidden; },
      null, { timeout: 8000 }
    );
    console.log(`[${name}] weatherLine visible`);
  } catch {
    console.warn(`[${name}] weatherLine not yet visible – capturing anyway`);
  }

  // Ẩn intro overlay lần hai (một số module render muộn)
  await page.evaluate(() => {
    document.querySelectorAll('#introOverlay,.ov-root,[id$="Overlay"],[id^="intro"],#mapTitleOverlay').forEach((el) => {
      el.hidden = true; el.style.display = 'none';
    });
    document.body.classList.remove('intro-open','overview-open');
  }).catch(() => {});

  await sleep(1200);
  const outPath = path.join(OUT, `${name}.png`);
  await page.screenshot({ path: outPath });
  console.log(`Saved ${outPath}`);
  await ctx.close();
}

await shot('desktop', 1600, 900);
await shot('mobile', 390, 844);

await browser.close();
server.close();
console.log('Done.');
