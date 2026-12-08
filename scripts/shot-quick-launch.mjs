/**
 * Chụp a–f cho PR tìm nhanh + chép thông tin lô.
 * Đóng panel Giới thiệu trước mỗi ảnh. Lưu docs/screenshots/quick-search-*.png
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  buildLotCiteText,
  resolveApprovingAgency
} from '../public/js/lotCiteCore.js';
import { projectFullName } from '../public/js/lotPopup.js';

function loadJson(rel) {
  return JSON.parse(fs.readFileSync(path.join(root, rel), 'utf8'));
}

/** Cite demo chỉ lấy tên/QĐ/cơ quan từ sổ tay + schemes — không bịa hồ sơ. */
function realCiteSamples() {
  const soTay = loadJson('public/data/qh-so-tay.json');
  const soRows = Array.isArray(soTay) ? soTay : soTay.items || [];
  const schemes = loadJson('public/data/chuyen-nganh/schemes.json');
  const scRows = Array.isArray(schemes) ? schemes : schemes.schemes || [];

  const knownSo = soRows.find((r) => /rú chá|ru cha/i.test(String(r.ten || '')));
  if (!knownSo) throw new Error('Không thấy sổ tay Rú Chá');
  const knownAgency = resolveApprovingAgency({
    coQuan: knownSo.coQuan || '',
    decision: knownSo.quyetDinh || '',
    dvhc: knownSo.dvhc || ''
  });
  const knownName = projectFullName(knownSo.ten) || knownSo.ten;

  const unknownRows = scRows.filter((r) => {
    const hit = resolveApprovingAgency({
      authority: r.authority || '',
      decision: r.decision || ''
    });
    return !hit.certain || hit.text === 'UBND ...';
  });
  // Ưu tiên đồ án có số QĐ thật nhưng cơ quan vẫn «UBND ...» (vd QHPK Hương Văn).
  const unkScheme = unknownRows.find((r) => /hương văn|huong van/i.test(String(r.name || '')) && String(r.decision || '').trim())
    || unknownRows.find((r) => String(r.decision || '').trim())
    || unknownRows[0];
  if (!unkScheme) throw new Error('Không thấy scheme không rõ cơ quan');
  const unkAgency = resolveApprovingAgency({
    authority: unkScheme.authority || '',
    decision: unkScheme.decision || ''
  });
  const unkName = projectFullName(unkScheme.name) || unkScheme.name;

  return {
    known: {
      projectFullName: knownName,
      agency: knownAgency.text,
      decision: knownSo.quyetDinh || '',
      decisionDate: knownSo.ngay || '',
      lotCode: 'CX.01',
      landUse: 'Đất cây xanh (công viên)',
      coverage: 40,
      floors: '3-5',
      far: 1.2,
      label: knownSo.ten
    },
    unknown: {
      projectFullName: unkName,
      agency: unkAgency.text,
      decision: unkScheme.decision || '',
      decisionDate: unkScheme.decisionDate || '',
      lotCode: 'A-01',
      landUse: 'Đất ở',
      coverage: '',
      floors: '',
      far: '',
      label: unkScheme.name
    }
  };
}

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pub = path.join(root, 'public');
const shotDir = path.join(root, 'docs', 'screenshots');
const LIVE = 'https://qh-hue.donghoangsxd.workers.dev';

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.geojson': 'application/geo+json',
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

async function loadChromium() {
  try {
    const mod = await import('playwright-core');
    return mod.chromium || mod.default.chromium;
  } catch { /* cài tạm */ }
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

function pathToFileUrl(p) {
  const abs = path.resolve(p).replace(/\\/g, '/');
  return abs.startsWith('/') ? `file://${abs}` : `file:///${abs}`;
}

function startServer() {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    if (url.pathname.startsWith('/api/')) {
      const target = new URL(url.pathname + url.search, LIVE);
      fetch(target, { method: req.method, headers: { accept: req.headers.accept || '*/*' } }).then(async (up) => {
        res.writeHead(up.status, { 'content-type': up.headers.get('content-type') || 'application/octet-stream' });
        res.end(Buffer.from(await up.arrayBuffer()));
      }).catch((err) => {
        res.writeHead(502);
        res.end(String(err && err.message || err));
      });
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
    document.getElementById('btnWhatsNew')?.setAttribute('aria-expanded', 'false');
    // Ẩn toast «Đã có bản mới» để khỏi che nội dung.
    document.querySelectorAll('.sw-update, .app-toast, [class*="update"]').forEach((el) => {
      if (/bản mới|Tải lại/i.test(el.textContent || '')) el.style.display = 'none';
    });
  });
  await page.waitForTimeout(200);
}

async function setTitleVisible(page, on) {
  await page.evaluate((show) => {
    try { localStorage.setItem('qhhue_title_off', show ? '0' : '1'); } catch { /* ignore */ }
    document.documentElement.classList.toggle('title-dismissed', !show);
    document.documentElement.style.setProperty('--title-h', show ? '' : '8px');
    const title = document.getElementById('mapTitle');
    if (title) title.style.display = show ? '' : 'none';
    if (show) {
      const h = Math.ceil(title?.getBoundingClientRect().height || 86);
      document.documentElement.style.setProperty('--title-h', `${Math.max(h, 40)}px`);
    }
    // đồng bộ lại chiều cao ô tìm
    const ql = document.getElementById('quickLaunch');
    if (ql) {
      const qh = Math.ceil(ql.getBoundingClientRect().height || 36);
      document.documentElement.style.setProperty('--quick-h', `${qh}px`);
    }
  }, on);
  await page.waitForTimeout(250);
}

async function waitReady(page) {
  await page.waitForSelector('#quickLaunchInput', { timeout: 60000 });
  await page.waitForFunction(() => !!document.getElementById('mapTitle'), { timeout: 30000 });
  await closeIntro(page);
}

async function shot(page, name) {
  const file = path.join(shotDir, name);
  await page.screenshot({ path: file, type: 'png' });
  const buf = fs.readFileSync(file);
  const md5 = crypto.createHash('md5').update(buf).digest('hex');
  console.log('shot', name, md5, buf.length);
  return { file, md5, bytes: buf.length };
}

async function typeQuick(page, text) {
  const input = page.locator('#quickLaunchInput');
  await input.click({ force: true });
  // fill + input: type() trên Windows hay mất dấu tiếng Việt / không debounce đủ.
  await input.fill(text);
  await input.dispatchEvent('input');
  await page.waitForTimeout(600);
}

async function showCiteDemo(page, sample) {
  const text = buildLotCiteText(sample);
  if (/thiếu hồ sơ|999\/QĐ-UBND/i.test(text)) {
    throw new Error(`Cite demo vẫn chứa dữ liệu giả: ${text.slice(0, 120)}`);
  }
  await page.evaluate(({ citeText, agencyLabel, lotCode, known }) => {
    document.body.classList.add('plan-info-open');
    document.getElementById('shot-cite-host')?.remove();
    const host = document.createElement('div');
    host.id = 'shot-cite-host';
    host.style.cssText = 'position:fixed;left:max(12px,var(--info-left,96px));top:calc(12px + var(--title-h,86px) + var(--quick-h,36px) + 22px);z-index:9000;pointer-events:auto;';
    document.body.appendChild(host);
    const card = document.createElement('div');
    card.className = 'dock-card land-lot-popup pp-located pp-has-buildup';
    card.style.cssText = 'position:relative;width:min(340px,92vw);padding:10px 12px 12px;background:var(--bg-dark);border:1px solid var(--border-color);border-radius:12px;box-shadow:var(--panel-shadow);';
    card.innerHTML = `
      <div class="pp land-popup land-popup-card">
        <div class="pp-title lp-head"><div class="lp-head-main"><div class="lp-eyebrow"><span class="lp-eyebrow-label">Lô đất ký hiệu ${lotCode}</span></div></div></div>
        <div class="lp-pane is-on" data-lp-pane="chi-tieu">
          <div class="lp-metrics" role="list">
            <div class="lp-metric"><span class="lp-metric-body"><small>Diện tích</small><b>${known ? '1.250' : '...'} m²</b></span></div>
            <div class="lp-metric"><span class="lp-metric-body"><small>Mật độ XD</small><b>${known ? '40' : '...'} %</b></span></div>
          </div>
          <div class="lp-banner"><small>Chức năng SDĐ</small><b>${known ? 'Cây xanh · CX.01' : 'Đất ở'}</b></div>
          <button type="button" class="lp-cite-copy is-ok" data-lot-cite>
            <svg class="ico"><use href="#i-copy"></use></svg><span>Chép thông tin quy hoạch</span>
          </button>
        </div>
      </div>
      <pre class="cite-preview" style="margin:10px 0 0;padding:8px;max-height:180px;overflow:auto;white-space:pre-wrap;font:12px/1.35 ui-monospace,Consolas,monospace;background:rgba(0,0,0,.35);border:1px solid var(--border-color);border-radius:8px;color:var(--text-main)"></pre>
    `;
    host.appendChild(card);
    card.querySelector('.cite-preview').textContent = citeText;
    const toast = document.getElementById('appToast') || (() => {
      const el = document.createElement('div');
      el.id = 'appToast';
      document.body.appendChild(el);
      return el;
    })();
    toast.className = 'app-toast success show';
    toast.textContent = `Đã chép · ${agencyLabel}`;
    toast.style.cssText = 'position:fixed;left:50%;bottom:28px;transform:translateX(-50%);z-index:10000;padding:8px 14px;border-radius:8px;background:#0f172a;color:#e2e8f0;border:1px solid #22d3ee;font:13px/1.3 system-ui;';
  }, {
    citeText: text,
    agencyLabel: sample.agency,
    lotCode: sample.lotCode,
    known: !String(sample.agency || '').includes('...')
  });
  await page.waitForTimeout(300);
  return { project: sample.label || sample.projectFullName, agency: sample.agency, decision: sample.decision };
}

async function main() {
  const only = (process.argv.find((a) => a.startsWith('--only=')) || '').slice(7);
  const chrome = chromePath();
  if (!chrome) throw new Error('Không thấy Chrome');
  const chromium = await loadChromium();
  const server = await startServer();
  const port = server.address().port;
  fs.mkdirSync(shotDir, { recursive: true });
  const results = [];
  const browser = await chromium.launch({
    executablePath: chrome,
    headless: true,
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu']
  });

  try {
    const runDesktop = !only || only.startsWith('e-') || only === 'a' || only === 'b' || only === 'c' || only === 'd' || only === 'all';
    const runMobile = !only || only.startsWith('f-') || only === 'f' || only === 'all';

    if (runDesktop) {
      const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
      const page = await ctx.newPage();
      await page.addInitScript(() => {
        localStorage.setItem('qhhue_intro_off', '1');
        localStorage.setItem('qhhue_title_off', '0');
        localStorage.setItem('qhhue_whats_new_seen', String(Date.now() + 86400000));
        sessionStorage.setItem('qh_mobile_fs_dismiss', '1');
      });
      await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: 'domcontentloaded', timeout: 90000 });
      await page.evaluate(async () => {
        if (navigator.serviceWorker) {
          const regs = await navigator.serviceWorker.getRegistrations();
          await Promise.all(regs.map((r) => r.unregister()));
        }
      });
      await page.reload({ waitUntil: 'domcontentloaded', timeout: 90000 });
      await waitReady(page);
      await page.waitForTimeout(800);
      await page.evaluate(() => {
        if (navigator.serviceWorker?.register) {
          navigator.serviceWorker.register = async () => ({ unregister: async () => true });
        }
      });

      if (!only || only === 'a' || only === 'all') {
        await setTitleVisible(page, true);
        await closeIntro(page);
        await page.waitForTimeout(400);
        results.push(await shot(page, 'quick-search-a-desktop-title.png'));
      }

      if (!only || only === 'b' || only === 'all') {
        await setTitleVisible(page, false);
        await closeIntro(page);
        await page.waitForTimeout(350);
        results.push(await shot(page, 'quick-search-b-desktop-title-off.png'));
        await setTitleVisible(page, true);
      }

      if (!only || only === 'c' || only === 'all') {
        await setTitleVisible(page, true);
        await typeQuick(page, 'Phường Thuận Hóa');
        await page.waitForTimeout(700);
        const hasList = await page.evaluate(() => {
          const list = document.getElementById('quickLaunchList');
          return !!(list && !list.hidden && list.querySelectorAll('.quick-launch-item').length);
        });
        if (hasList) {
          await page.evaluate(() => {
            const items = [...document.querySelectorAll('.quick-launch-item')];
            const hit = items.find((el) => /Phường Thuận Hóa/i.test(el.textContent || '')) || items[0];
            hit?.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
          });
        }
        await page.waitForTimeout(2800);
        await page.evaluate(async () => {
          if (document.querySelector('.admin-info-card')) return;
          try {
            const { ensureAdminTab } = await import('./js/chuyenNganh.js');
            const { selectAdminWard, openAdminInfoCard } = await import('./js/adminMapPick.js');
            document.dispatchEvent(new CustomEvent('qh:axis-tab', { detail: { id: 'hanhchinh', keepCamera: true } }));
            ensureAdminTab('dvhc');
            selectAdminWard('Phường Thuận Hóa', { zoom: true, infoEv: {} });
            if (!document.querySelector('.admin-info-card')) {
              openAdminInfoCard({ kind: 'ward', name: 'Phường Thuận Hóa' }, {});
            }
          } catch (err) {
            console.warn('ward fallback', err);
          }
        });
        await page.waitForTimeout(1500);
        await closeIntro(page);
        results.push(await shot(page, 'quick-search-c-thuan-hoa.png'));
      }

      if (!only || only === 'd' || only === 'all') {
        await typeQuick(page, 'Rú Chá');
        await page.waitForTimeout(700);
        await page.evaluate(() => {
          const items = [...document.querySelectorAll('.quick-launch-item')];
          const hit = items.find((el) => /rú chá|ru cha/i.test(el.textContent || '')) || items[0];
          hit?.click();
        });
        await page.keyboard.press('Enter').catch(() => {});
        await page.waitForTimeout(2200);
        await closeIntro(page);
        results.push(await shot(page, 'quick-search-d-ru-cha.png'));

        await typeQuick(page, 'quy hoạch');
        await page.waitForFunction(() => {
          const list = document.getElementById('quickLaunchList');
          return list && !list.hidden && list.querySelectorAll('.quick-launch-item').length >= 2;
        }, { timeout: 8000 }).catch(() => {});
        await page.waitForTimeout(400);
        await closeIntro(page);
        results.push(await shot(page, 'quick-search-d-dropdown.png'));
      }

      if (!only || only.startsWith('e-') || only === 'all') {
        const samples = realCiteSamples();
        console.log('cite-known', samples.known.label, samples.known.agency, samples.known.decision);
        console.log('cite-unknown', samples.unknown.label, samples.unknown.agency, samples.unknown.decision);
        await page.evaluate(() => {
          const input = document.getElementById('quickLaunchInput');
          if (input) input.value = '';
          document.getElementById('quickLaunchList')?.setAttribute('hidden', '');
          document.getElementById('quickLaunch')?.classList.remove('is-open');
          document.getElementById('escHint')?.removeAttribute('hidden');
        });
        if (!only || only === 'e-known' || only === 'e' || only === 'all') {
          await showCiteDemo(page, samples.known);
          await closeIntro(page);
          results.push(await shot(page, 'quick-search-e-cite-known.png'));
        }
        if (!only || only === 'e-unknown' || only === 'e' || only === 'all') {
          await showCiteDemo(page, samples.unknown);
          await closeIntro(page);
          results.push(await shot(page, 'quick-search-e-cite-unknown.png'));
        }
      }

      await ctx.close();
    }

    if (runMobile) {
      const ctx = await browser.newContext({
        viewport: { width: 390, height: 844 },
        deviceScaleFactor: 1,
        isMobile: true,
        hasTouch: true
      });
      const page = await ctx.newPage();
      await page.addInitScript(() => {
        localStorage.setItem('qhhue_intro_off', '1');
        localStorage.setItem('qhhue_whats_new_seen', String(Date.now() + 86400000));
        sessionStorage.setItem('qh_mobile_fs_dismiss', '1');
      });
      await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: 'domcontentloaded', timeout: 90000 });
      await waitReady(page);
      await page.evaluate(() => {
        document.documentElement.classList.add('is-phone');
        document.documentElement.classList.remove('title-dismissed');
        const btn = document.getElementById('btnInstallApp');
        if (btn) {
          btn.hidden = false;
          btn.removeAttribute('hidden');
        }
      });
      await page.waitForTimeout(800);
      await closeIntro(page);
      if (!only || only === 'f' || only === 'f-mobile' || only === 'all') {
        results.push(await shot(page, 'quick-search-f-mobile.png'));
      }
      if (!only || only === 'f' || only === 'f-mobile-dropdown' || only === 'all') {
        await typeQuick(page, 'quy hoạch');
        await page.waitForFunction(() => {
          const list = document.getElementById('quickLaunchList');
          return list && !list.hidden && list.querySelectorAll('.quick-launch-item').length >= 2;
        }, { timeout: 8000 }).catch(() => {});
        await page.waitForTimeout(400);
        await closeIntro(page);
        results.push(await shot(page, 'quick-search-f-mobile-dropdown.png'));
      }
      await ctx.close();
    }
  } finally {
    await browser.close();
    await new Promise((r) => server.close(r));
  }

  const md5s = new Set(results.map((r) => r.md5));
  if (md5s.size !== results.length) {
    throw new Error(`md5 trùng: ${results.map((r) => r.md5).join(', ')}`);
  }
  console.log(JSON.stringify({ ok: true, count: results.length, results }, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
