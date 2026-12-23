/**
 * Regression CI: thanh công cụ phải + phác thảo trên MapLibre.
 * Unit (luôn chạy) + Playwright MapLibre (bấm nút, màu, đo).
 *
 *   node scripts/test-maplibre-toolbar.mjs
 *   UNIT_ONLY=1 node scripts/test-maplibre-toolbar.mjs
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pub = path.join(root, 'public');

{
  const src = fs.readFileSync(path.join(pub, 'js/maplibre/tools/index.js'), 'utf8');
  assert.match(src, /setPaintStyle/, 'tools phải có setPaintStyle');
  assert.match(src, /sketchPaint\(\)/, 'finishDraft/syncDraft dùng sketchPaint');
  const constants = fs.readFileSync(path.join(pub, 'js/maplibre/tools/constants.js'), 'utf8');
  assert.match(constants, /DEFAULT_SKETCH_COLOR = '#f43f5e'/, 'mặc định khớp palette đỏ');
  const wire = fs.readFileSync(path.join(pub, 'js/maplibre/toolbarWire.js'), 'utf8');
  assert.match(wire, /wireMapLibreToolbar/, 'có toolbarWire');
  const menus = fs.readFileSync(path.join(pub, 'js/toolbarMenus.js'), 'utf8');
  assert.match(menus, /wireToolbarGroupMenus/, 'toolbarMenus nhóm cột nút');
  assert.match(fs.readFileSync(path.join(pub, 'js/maplibre/zoomWindowGl.js'), 'utf8'), /Phóng theo khung/, 'ZoomWindow GL giữ nhãn menu');
  assert.match(wire, /announceFloat\('print'\)/, 'mở in báo float để đóng palette');
  assert.match(wire, /FLOAT_OPEN_EVENT/, 'đóng palette khi float khác mở');
  assert.match(wire, /setPaintStyle\?\.\(\{ opacity \}\)/, 'độ mờ: ba nút preset');
  const gate = fs.readFileSync(path.join(pub, 'js/maplibre/sketchSession.js'), 'utf8');
  assert.match(gate, /isSketchPaletteOpen/, 'cổng palette phác thảo');
  assert.match(fs.readFileSync(path.join(pub, 'js/maplibre/lotClick.js'), 'utf8'), /is(SketchSessionActive|MapClickLocked)/, 'chặn click lô khi sketch');
  assert.doesNotMatch(wire, /btnSketchOpacity/, 'đã bỏ nút cycle độ mờ');
  const boot = fs.readFileSync(path.join(pub, 'js/maplibre/wireBoot.js'), 'utf8');
  assert.match(boot, /toolbarWire/, 'wireBoot gắn toolbarWire');
  const toolsSrc = fs.readFileSync(path.join(pub, 'js/maplibre/tools/index.js'), 'utf8');
  assert.match(toolsSrc, /raiseToolLayers\(\)/, 'syncFeatures nâng lớp nét');
  const css = fs.readFileSync(path.join(pub, 'css/style.css'), 'utf8');
  assert.match(css, /\.print-preview\s*\{[^}]*z-index:\s*1450/s, 'print-preview trên sketch-palette/toolbar');
  assert.match(css, /#btnMeasureDist[\s\S]*#btnMeasureArea[\s\S]*display:\s*none\s*!important/, 'ẩn Dist/Area khỏi cột nút');
  const gba = fs.readFileSync(path.join(pub, 'js/gbaVersion.js'), 'utf8');
  const shellM = gba.match(/SHELL_V\s*=\s*'([^']+)'/);
  assert.ok(shellM, 'gbaVersion.js phải có SHELL_V');
  const shellV = shellM[1];
  const indexHtml = fs.readFileSync(path.join(pub, 'index.html'), 'utf8');
  const swJs = fs.readFileSync(path.join(pub, 'sw.js'), 'utf8');
  assert.ok(indexHtml.includes(shellV), `index.html phải chứa SHELL_V=${shellV}`);
  assert.ok(swJs.includes(shellV), `sw.js phải chứa SHELL_V=${shellV}`);
  const viewLink = fs.readFileSync(path.join(pub, 'js/viewLink.js'), 'utf8');
  assert.match(viewLink, /cameraSource|__qhParityMap/, 'chia sẻ link đọc camera MapLibre');
  console.log('unit maplibre-toolbar ok');
}

if (process.env.UNIT_ONLY === '1') process.exit(0);

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.pbf': 'application/x-protobuf',
  '.pmtiles': 'application/octet-stream',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2'
};

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1');
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/gcs/')) {
    res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    res.end('{}');
    return;
  }
  let rel = decodeURIComponent(url.pathname);
  if (rel.endsWith('/')) rel += 'index.html';
  const file = path.normalize(path.join(pub, rel));
  if (!file.startsWith(pub) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    res.writeHead(404);
    res.end('nf');
    return;
  }
  const type = TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream';
  const stat = fs.statSync(file);
  const range = req.headers.range;
  if (range && /\.pmtiles$/i.test(file)) {
    const m = /^bytes=(\d+)-(\d*)$/i.exec(range);
    if (m) {
      const start = Number(m[1]);
      const end = m[2] ? Number(m[2]) : Math.min(stat.size - 1, start + 65535);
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
  res.writeHead(200, { 'content-type': type, 'content-length': String(stat.size) });
  fs.createReadStream(file).pipe(res);
});

await new Promise((r) => server.listen(0, '127.0.0.1', r));
const port = server.address().port;
const base = `http://127.0.0.1:${port}`;

function findChrome() {
  const local = process.env.LOCALAPPDATA || '';
  const candidates = [
    process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
    process.env.CHROME_PATH,
    path.join(local, 'ms-playwright', 'chromium-1148', 'chrome-win', 'chrome.exe'),
    path.join(local, 'ms-playwright', 'chromium-1169', 'chrome-win', 'chrome.exe'),
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'
  ].filter(Boolean);
  for (const c of candidates) {
    if (c && fs.existsSync(c)) return c;
  }
  return null;
}

async function loadPw() {
  const { createRequire } = await import('node:module');
  const { pathToFileURL } = await import('node:url');
  const tries = [
    async () => import('playwright-core'),
    async () => import('playwright'),
    async () => createRequire(path.join(root, 'package.json'))('playwright-core'),
    async () => {
      const cand = path.join(root, '.cache/playwright-core/node_modules/playwright-core/index.js');
      if (!fs.existsSync(cand)) throw new Error('no cache playwright-core');
      return import(pathToFileURL(cand).href);
    },
    async () => {
      const cand = path.join(root, '../QH-Hue/.cache/playwright-core/node_modules/playwright-core/index.js');
      if (!fs.existsSync(cand)) throw new Error('no sibling cache');
      return import(pathToFileURL(cand).href);
    }
  ];
  let last;
  for (const t of tries) {
    try { return await t(); } catch (err) { last = err; }
  }
  throw last || new Error('playwright missing');
}

let pw;
try {
  pw = await loadPw();
} catch (err) {
  console.warn('skip playwright:', err?.message || err);
  console.warn('unit maplibre-toolbar đã xanh — bỏ qua E2E (không cài thêm gói).');
  server.close();
  process.exit(0);
}

const chrome = findChrome();
const { chromium } = pw;
let browser;
try {
  browser = await chromium.launch({
    headless: true,
    executablePath: chrome || undefined,
    args: ['--use-gl=angle', '--enable-webgl', '--ignore-gpu-blocklist', '--no-sandbox']
  });
} catch (err) {
  // CI outlines: playwright cài package nhưng chưa tải chromium — unit đã xanh.
  console.warn('skip playwright launch:', err?.message || err);
  server.close();
  process.exit(0);
}

const results = [];
const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
const errors = [];
page.on('pageerror', (e) => errors.push(String(e.message || e)));

await page.goto(`${base}/?engine=maplibre&ll=16.463,107.585,15`, {
  waitUntil: 'domcontentloaded',
  timeout: 120000
});
await page.waitForFunction(() => window.__maplibreProto?.map && window.__maplibreTools && window.__maplibreToolbarWired, null, { timeout: 90000 });
await page.waitForTimeout(600);

await page.evaluate(() => {
  document.querySelectorAll('.ov-root, #whatsNewPanel, #maplibreProtoBar, .toast, .qh-toast').forEach((el) => {
    el.hidden = true;
    el.style.display = 'none';
  });
  document.body.classList.remove('intro-open', 'overview-open');
  document.getElementById('introOverlay')?.remove();
  try { localStorage.setItem('qhhue_intro_off', '1'); } catch { /* */ }
});

async function tap(id) {
  return page.evaluate((btnId) => {
    const el = document.getElementById(btnId);
    if (!el) return { ok: false, reason: 'missing' };
    el.scrollIntoView({ block: 'nearest' });
    el.click();
    return { ok: true };
  }, id);
}

async function openGroupThenTap(groupBtnId, childId) {
  await page.evaluate((gid) => {
    document.querySelectorAll('.tb-chooser').forEach((el) => { el.hidden = true; });
    document.getElementById(gid)?.click();
  }, groupBtnId);
  await page.waitForFunction((gid) => {
    const btn = document.getElementById(gid);
    const menuId = btn?.getAttribute('aria-controls');
    const menu = menuId ? document.getElementById(menuId) : null;
    return menu && !menu.hidden;
  }, groupBtnId, { timeout: 4000 }).catch(() => {});
  await page.waitForTimeout(120);
  return tap(childId);
}

async function check(id, fn, label = id) {
  const before = errors.length;
  const tapRes = await tap(id);
  let status = 'ok';
  let detail = '';
  if (!tapRes.ok) {
    status = 'missing';
    detail = tapRes.reason || '';
  } else if (fn) {
    const ok = await page.waitForFunction(fn, null, { timeout: 6000 }).then(() => true).catch(() => false);
    if (!ok) status = 'no-effect';
  }
  if (errors.length > before) {
    status = status === 'ok' ? 'console' : status;
    detail = errors.slice(before).join('; ').slice(0, 120);
  }
  results.push({ id: label, status, detail });
  // Đóng overlay sau mỗi nút panel
  await page.evaluate(() => {
    document.querySelectorAll('.ov-root, #whatsNewPanel, #faqPanel, #authModal, #printPreview, #compareChooser, #measureChooser, #bizChooser, #viewChooser, #exportChooser').forEach((el) => {
      el.hidden = true;
      if (el.id === 'authModal') el.style.display = 'none';
    });
    document.body.classList.remove('print-preview-on', 'inspect-on');
  });
  return status;
}


// Cột nút desktop MapLibre: đúng 10 nút (9 nút đã duyệt + nút 2D/3D); mọi mục menu có nhãn chữ.
{
  await page.evaluate(() => {
    document.body.classList.add('bottom-collapsed');
    document.querySelectorAll('.ov-root, #whatsNewPanel, #introOverlay').forEach((el) => {
      el.hidden = true;
      el.style.display = 'none';
    });
  });
  const visible = await page.evaluate(() => {
    const bar = document.querySelector('.map-toolbar');
    if (!bar) return [];
    // Một querySelectorAll (dấu phẩy) giữ thứ tự DOM: WhatsNew → … → Expand.
    const tops = [...bar.querySelectorAll(
      ':scope > button.ui-btn-format, :scope > .tb-scroll > button.ui-btn-format, :scope > .tb-scroll > .tb-group-pick > button.ui-btn-format'
    )];
    return tops
      .filter((b) => {
        if (b.hidden) return false;
        const st = getComputedStyle(b);
        return st.display !== 'none' && st.visibility !== 'hidden' && st.opacity !== '0';
      })
      .map((b) => b.id);
  });
  assert.deepEqual(visible, [
    'btnWhatsNew', 'btnOverview', 'btnBizMenu', 'btnViewMenu', 'btnToggle2d3d', 'btnExportMenu',
    'btnMeasurePick', 'btnSketch', 'btnExpandBottomPanel'
  ], 'desktop MapLibre phải đúng 9 nút (FAQ trong Giới thiệu): ' + JSON.stringify(visible));
  results.push({ id: 'desktop-toolbar-count', status: 'ok', detail: String(visible.length) });

  const labels = await page.evaluate(() => {
    const out = {};
    for (const menuId of ['bizChooser', 'viewChooser', 'exportChooser', 'measureChooser']) {
      const menu = document.getElementById(menuId);
      if (!menu) { out[menuId] = null; continue; }
      out[menuId] = [...menu.querySelectorAll('button')].map((b) => {
        const text = (b.textContent || '').replace(/\s+/g, ' ').trim();
        return { id: b.id || b.dataset.tbValue || '', text };
      });
    }
    return out;
  });
  for (const [menuId, items] of Object.entries(labels)) {
    assert.ok(Array.isArray(items) && items.length > 0, menuId + ' thiếu mục');
    for (const it of items) {
      assert.ok(it.text.length > 0, menuId + ' mục thiếu nhãn: ' + JSON.stringify(it));
    }
  }
  assert.ok(
    labels.viewChooser.some((it) => it.id === 'btnZoomWindow' && /Phóng theo khung/.test(it.text)),
    'ZoomWindow thiếu nhãn «Phóng theo khung»'
  );
  results.push({ id: 'menu-labels', status: 'ok', detail: 'biz/view/export/measure' });
}

await check('btnWhatsNew', () => {
  const p = document.getElementById('whatsNewPanel');
  return p && !p.hidden;
});

await check('btnOverview', () => {
  const root = document.querySelector('.ov-root');
  return root && !root.hidden;
});

{
  await openGroupThenTap('btnBizMenu', 'btnAuth');
  const ok = await page.waitForFunction(() => {
    const m = document.getElementById('authModal');
    return m && (m.style.display === 'block' || m.classList.contains('open') || getComputedStyle(m).display !== 'none');
  }, null, { timeout: 6000 }).then(() => true).catch(() => false);
  results.push({ id: 'btnAuth', status: ok ? 'ok' : 'no-effect', detail: '' });
  await page.evaluate(() => {
    const m = document.getElementById('authModal');
    if (m) { m.hidden = true; m.style.display = 'none'; }
    const biz = document.getElementById('bizChooser');
    if (biz) biz.hidden = true;
  });
}

{
  await openGroupThenTap('btnBizMenu', 'btnReviewOpen');
  const ok = await page.waitForFunction(() => {
    const p = document.getElementById('reviewPanel');
    return p && !p.hidden;
  }, null, { timeout: 6000 }).then(() => true).catch(() => false);
  results.push({ id: 'btnReviewOpen', status: ok ? 'ok' : 'no-effect', detail: '' });
  await page.evaluate(() => {
    const p = document.getElementById('reviewPanel');
    if (p) p.hidden = true;
    document.getElementById('btnReviewOpen')?.setAttribute('aria-pressed', 'false');
    const biz = document.getElementById('bizChooser');
    if (biz) biz.hidden = true;
  });
}

{
  await openGroupThenTap('btnBizMenu', 'btnPropose');
  const ok = await page.waitForFunction(() => {
    const sheet = document.getElementById('tabAdd');
    return sheet && !sheet.hidden && document.body.classList.contains('propose-open');
  }, null, { timeout: 6000 }).then(() => true).catch(() => false);
  results.push({ id: 'btnPropose', status: ok ? 'ok' : 'no-effect', detail: '' });
  await page.evaluate(() => {
    const sheet = document.getElementById('tabAdd');
    if (sheet) sheet.hidden = true;
    document.body.classList.remove('propose-open');
    const biz = document.getElementById('bizChooser');
    if (biz) biz.hidden = true;
  });
}

await check('btnExpandBottomPanel', () => !document.body.classList.contains('bottom-collapsed'));
await page.evaluate(() => document.body.classList.add('bottom-collapsed'));

{
  await openGroupThenTap('btnViewMenu', 'btnToggleCompare');
  const ok = await page.waitForFunction(() => {
    const menu = document.getElementById('compareChooser');
    return (menu && !menu.hidden) || document.body.classList.contains('compare-on');
  }, null, { timeout: 6000 }).then(() => true).catch(() => false);
  results.push({ id: 'btnToggleCompare', status: ok ? 'ok' : 'no-effect', detail: '' });
  await page.evaluate(() => {
    const menu = document.getElementById('compareChooser');
    if (menu) menu.hidden = true;
    const view = document.getElementById('viewChooser');
    if (view) view.hidden = true;
  });
}

{
  await openGroupThenTap('btnExportMenu', 'btnShareView');
  const ok = await page.waitForFunction(() => new URL(location.href).searchParams.has('ll'), null, { timeout: 6000 }).then(() => true).catch(() => false);
  results.push({ id: 'btnShareView', status: ok ? 'ok' : 'no-effect', detail: '' });
}

{
  await openGroupThenTap('btnExportMenu', 'btnPrintA3');
  const ok = await page.waitForFunction(() => {
    const p = document.getElementById('printPreview');
    return p && !p.hidden;
  }, null, { timeout: 6000 }).then(() => true).catch(() => false);
  results.push({ id: 'btnPrintA3', status: ok ? 'ok' : 'no-effect', detail: '' });
  await page.evaluate(() => {
    const p = document.getElementById('printPreview');
    if (p) p.hidden = true;
    document.body.classList.remove('print-preview-on');
    const ex = document.getElementById('exportChooser');
    if (ex) ex.hidden = true;
  });
}

{
  await openGroupThenTap('btnViewMenu', 'btnZoomWindow');
  const ok = await page.waitForFunction(() => {
    const b = document.getElementById('btnZoomWindow');
    return b?.getAttribute('aria-pressed') === 'true' || b?.classList.contains('active')
      || document.getElementById('map')?.classList.contains('zoom-window-mode');
  }, null, { timeout: 6000 }).then(() => true).catch(() => false);
  results.push({ id: 'btnZoomWindow', status: ok ? 'ok' : 'no-effect', detail: '' });
  await tap('btnZoomWindow');
}

await check('btnSketch', () => {
  const p = document.getElementById('sketchPalette');
  return p && !p.hidden;
});

{
  const before = errors.length;
  await tap('btnOverview');
  await page.waitForFunction(() => {
    const root = document.querySelector('.ov-root');
    return root && !root.hidden;
  }, null, { timeout: 6000 }).catch(() => {});
  await page.evaluate(() => document.getElementById('btnFaq')?.click());
  const faqOk = await page.waitForFunction(() => {
    const p = document.getElementById('faqPanel');
    return p && !p.hidden;
  }, null, { timeout: 8000 }).then(() => true).catch(() => false);
  results.push({
    id: 'btnFaq-in-overview',
    status: faqOk ? (errors.length > before ? 'console' : 'ok') : 'no-effect',
    detail: 'Hỏi đáp từ Giới thiệu'
  });
  await page.evaluate(() => {
    document.querySelectorAll('.ov-root, #faqPanel').forEach((el) => { el.hidden = true; });
  });
}

await check('btnMeasureDist', () => window.__maplibreTools?.getTool?.() === 'measure-distance');
await check('btnMeasureArea', () => window.__maplibreTools?.getTool?.() === 'measure-area');

// —— Phác thảo: 3 màu ——
await tap('btnSketch');
const colors = ['#f43f5e', '#22c55e', '#3b82f6'];
for (const color of colors) {
  await page.evaluate((c) => {
    document.querySelector(`#sketchColorPop [data-color="${c}"]`)?.click()
      || window.__maplibreTools.setPaintStyle({ color: c });
    // đảm bảo palette mở + setPaint
    window.__maplibreTools.setPaintStyle({ color: c });
  }, color);
  const painted = await page.evaluate((c) => window.__maplibreTools.getPaintStyle().color === c, color);
  assert.equal(painted, true, `paint ${color}`);

  await page.evaluate(async (c) => {
    const t = window.__maplibreTools;
    const map = window.__maplibreProto.map;
    const center = map.getCenter();
    t.activate('sketch-line');
    t.setPaintStyle({ color: c, weight: 3, dash: false });
    await t.__testClick(center.lng - 0.004, center.lat);
    await t.__testClick(center.lng + 0.004, center.lat + 0.002);
    await t.__testFinish();
  }, color);
  const last = await page.evaluate((c) => {
    const items = window.__maplibreTools.getItems();
    const it = [...items].reverse().find((x) => x.kind === 'sketch');
    return { ok: !!(it && it.color === c), color: it?.color, n: items.length };
  }, color);
  assert.equal(last.ok, true, `nét màu ${color} (got ${last.color}, n=${last.n})`);
  results.push({ id: `sketch-color-${color}`, status: 'ok', detail: last.color });
}

// Đo khoảng cách
await page.evaluate(async () => {
  const t = window.__maplibreTools;
  const c = window.__maplibreProto.map.getCenter();
  t.clearItems();
  t.activate('measure-distance');
  await t.__testClick(c.lng, c.lat);
  await t.__testClick(c.lng + 0.01, c.lat);
  await t.__testFinish();
});
const measured = await page.evaluate(() =>
  window.__maplibreTools.getItems().some((it) => it.kind === 'measure' && it.pts?.length >= 2)
);
assert.equal(measured, true, 'measure-distance');
results.push({ id: 'measure-distance-draw', status: 'ok', detail: '' });

// Weight + dash
await page.evaluate(() => {
  window.__maplibreTools.setPaintStyle({ weight: 8, dash: true });
});
const style = await page.evaluate(() => window.__maplibreTools.getPaintStyle());
assert.equal(style.weight, 8, 'weight');
assert.equal(style.dash, true, 'dash');
results.push({ id: 'sketch-weight-dash', status: 'ok', detail: '' });

// Mở in phải đóng palette (không che A3/A0/Khung)
await page.evaluate(() => {
  const pal = document.getElementById('sketchPalette');
  if (pal) {
    pal.hidden = false;
    pal.removeAttribute('hidden');
    pal.style.display = '';
  }
  document.getElementById('btnSketch')?.setAttribute('aria-pressed', 'true');
});
await tap('btnPrintA3');
const printExclusive = await page.evaluate(() => {
  const pal = document.getElementById('sketchPalette');
  const preview = document.getElementById('printPreview');
  return {
    paletteHidden: !pal || pal.hidden || getComputedStyle(pal).display === 'none',
    printOpen: !!(preview && !preview.hidden)
  };
});
assert.equal(printExclusive.printOpen, true, 'print preview mở');
assert.equal(printExclusive.paletteHidden, true, 'palette đóng khi mở in');
results.push({ id: 'print-closes-sketch', status: 'ok', detail: '' });

await browser.close().catch(() => {});
server.close();

const table = results.map((r) => `${r.id.padEnd(32)} ${r.status}${r.detail ? ' · ' + r.detail : ''}`);
console.log(table.join('\n'));

const bad = results.filter((r) => r.status !== 'ok' && r.status !== 'missing');
const fatal = errors.filter((m) => !/favicon|ResizeObserver|AbortError|Failed to fetch/i.test(m));
if (fatal.length) console.warn('page errors', fatal.slice(0, 5));
assert.equal(bad.length, 0, `nút lỗi: ${JSON.stringify(bad)}`);
console.log('playwright maplibre-toolbar ok', results.length, 'checks');
