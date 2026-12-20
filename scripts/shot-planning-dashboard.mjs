/**
 * Chụp Dashboard sáu trục (đóng panel Giới thiệu trước).
 * Lưu docs/screenshots/dashboard-simple/*.png
 * Dùng Chrome hệ thống + playwright-core (không tải browser Playwright).
 * API local trả 503 — không gọi production.
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pub = path.join(root, 'public');
const shotDir = path.join(root, 'docs', 'screenshots', 'dashboard-simple');

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.webmanifest': 'application/manifest+json'
};

function chromePath() {
  const fromEnv = process.env.CHROME_PATH;
  if (fromEnv && fs.existsSync(fromEnv)) return fromEnv;
  return [
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'Google\\Chrome\\Application\\chrome.exe') : '',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/google-chrome'
  ].find((p) => p && fs.existsSync(p)) || null;
}

function pathToFileUrl(p) {
  const abs = path.resolve(p).replace(/\\/g, '/');
  return abs.startsWith('/') ? `file://${abs}` : `file:///${abs}`;
}

async function loadChromium() {
  try {
    const mod = await import('playwright-core');
    return mod.chromium || mod.default.chromium;
  } catch { /* cài tạm package, không tải browser */ }
  const prefix = process.platform === 'win32'
    ? path.join(process.env.TEMP || 'C:\\Temp', 'pw-core-shot')
    : '/tmp/pw-core-shot';
  const candidate = path.join(prefix, 'node_modules', 'playwright-core', 'index.js');
  if (!fs.existsSync(candidate)) {
    fs.mkdirSync(prefix, { recursive: true });
    const inst = spawnSync('npm', ['install', '--prefix', prefix, 'playwright-core@1.49.1', '--no-save', '--silent'], {
      stdio: 'inherit',
      shell: process.platform === 'win32'
    });
    if (inst.status) throw new Error('không cài được playwright-core');
  }
  const mod = await import(pathToFileUrl(candidate));
  return mod.chromium || mod.default.chromium;
}

function startServer() {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/gcs/')) {
      res.writeHead(503, { 'content-type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ error: 'local-shot', message: 'API stub' }));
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
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
    res.end(fs.readFileSync(file));
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}

async function closeIntro(page) {
  await page.evaluate(() => {
    document.getElementById('btnOverviewClose')?.click();
    document.getElementById('overview')?.classList.remove('is-open');
    document.body.classList.remove('overview-open');
    document.getElementById('whatsNewPanel')?.setAttribute('hidden', '');
    document.getElementById('decisionNoticeClose')?.click();
    document.getElementById('decisionNotice')?.remove();
  });
  await page.waitForTimeout(200);
}

const SHOTS = [
  { tab: 'overview', file: 'dashboard.png' },
  { tab: 'A', file: 'axis-a.png' },
  { tab: 'B', file: 'axis-b.png' },
  { tab: 'C', file: 'axis-c.png' },
  { tab: 'D', file: 'axis-d.png' },
  { tab: 'E', file: 'axis-e.png' },
  { tab: 'F', file: 'axis-f.png' }
];

async function main() {
  const chrome = chromePath();
  if (!chrome) throw new Error('Không thấy Chrome');
  const chromium = await loadChromium();
  const shotUrl = String(process.env.SHOT_URL || '').trim();
  const server = shotUrl ? null : await startServer();
  const origin = shotUrl || `http://127.0.0.1:${server.address().port}`;
  fs.mkdirSync(shotDir, { recursive: true });

  const browser = await chromium.launch({
    executablePath: chrome,
    headless: true,
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu']
  });

  try {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
    const page = await ctx.newPage();
    await page.addInitScript(() => {
      localStorage.setItem('qhhue_intro_off', '1');
      localStorage.setItem('qhhue_whats_new_seen', String(Date.now() + 86400000));
      sessionStorage.setItem('qh_mobile_fs_dismiss', '1');
    });
    await page.goto(`${origin.replace(/\/$/, '')}/`, { waitUntil: 'domcontentloaded', timeout: 90000 });
    await page.evaluate(async () => {
      if (navigator.serviceWorker) {
        const regs = await navigator.serviceWorker.getRegistrations();
        await Promise.all(regs.map((r) => r.unregister()));
      }
    });
    await page.reload({ waitUntil: 'domcontentloaded', timeout: 90000 });
    await page.waitForFunction(() => !!document.getElementById('planDashModal'), { timeout: 60000 });
    await page.waitForFunction(() => document.getElementById('layerMain')?.dataset?.active, { timeout: 60000 });
    await closeIntro(page);
    await page.waitForTimeout(800);

    const opened = await page.evaluate(async () => {
      const [soTay, dash, core] = await Promise.all([
        fetch('./data/qh-so-tay.json').then((r) => r.json()),
        import('./js/planningDashboard.js'),
        import('./js/catalogTableCore.js')
      ]);
      const rows = core.planRowsFromSoTay(soTay.items || soTay || [], []);
      await dash.openPlanningDashboard({ tab: 'overview', planRows: rows });
      return rows.length;
    });
    if (!opened) throw new Error('Không mở được dashboard (thiếu sổ tay)');

    await page.waitForFunction(() => {
      const m = document.getElementById('planDashModal');
      return m && !m.hidden;
    }, { timeout: 60000 });
    await closeIntro(page);
    await page.waitForFunction(() => {
      const card = [...document.querySelectorAll('#pdOverviewGrid .pd-ov-card')]
        .find((el) => el.textContent.includes('D. HTXH'));
      const val = card?.querySelector('.pd-ov-val')?.textContent?.trim();
      return !!val && val !== '—';
    }, { timeout: 90000 }).catch(() => {});
    await page.waitForTimeout(800);

    for (const shot of SHOTS) {
      await page.evaluate((tab) => {
        document.querySelector(`[data-pd-tab="${tab}"]`)?.click();
      }, shot.tab);
      await page.waitForTimeout(700);
      const out = path.join(shotDir, shot.file);
      await page.screenshot({ path: out, type: 'png', fullPage: false });
      console.log(`shot-planning-dashboard ${shot.tab} → ${out}`);
    }
  } finally {
    await browser.close();
    if (server) await new Promise((r) => server.close(r));
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
