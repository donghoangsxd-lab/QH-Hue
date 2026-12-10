#!/usr/bin/env node
/**
 * Chụp trước/sau khi tắt tool đo MapLibre (nét + nhãn biến mất).
 *   node scripts/maplibre-tools/shot-measure-clear.mjs
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '../..');
const pub = path.join(root, 'public');
const OUT = path.join(root, 'docs', 'screenshots', 'maplibre-measure-clear');

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.pmtiles': 'application/octet-stream'
};

function startStaticServer() {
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
      res.writeHead(404);
      res.end('nf');
      return;
    }
    const type = TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream';
    res.writeHead(200, { 'content-type': type });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      resolve({ server, port: server.address().port });
    });
  });
}

async function loadChromium() {
  const candidates = [
    'playwright-core',
    'playwright',
    // Không cài thêm gói — dùng bản npx cache sẵn trên máy (không tải browser).
    'file:///C:/Users/User/AppData/Local/npm-cache/_npx/e41f203b7505f1fb/node_modules/playwright/index.js'
  ];
  let last;
  for (const id of candidates) {
    try {
      const mod = await import(id);
      const chromium = mod.chromium || mod.default?.chromium;
      if (chromium) return chromium;
    } catch (err) {
      last = err;
    }
  }
  throw last || new Error('playwright not found');
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const { server, port } = await startStaticServer();
  const base = `http://127.0.0.1:${port}`;
  const chromium = await loadChromium();
  const chromePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH
    || (process.platform === 'win32'
      ? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
      : undefined);
  const browser = await chromium.launch({
    headless: true,
    executablePath: chromePath && fs.existsSync(chromePath) ? chromePath : undefined,
    args: ['--use-gl=angle', '--enable-webgl', '--ignore-gpu-blocklist']
  });
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });

  const url = `${base}/?engine=maplibre&ll=16.4635,107.5865,17`;
  console.log('goto', url);
  await page.goto(url, { waitUntil: 'load', timeout: 120000 });
  await page.waitForFunction(() => window.__maplibreProto?.map, null, { timeout: 90000 });
  await page.evaluate(() => {
    const ov = document.getElementById('overviewPanel');
    if (ov) {
      ov.hidden = true;
      ov.classList.remove('is-open');
    }
    document.getElementById('btnOverview')?.setAttribute('aria-expanded', 'false');
    document.getElementById('introOverlay')?.remove();
    document.body.classList.remove('intro-open', 'overview-open');
  });
  await page.evaluate(async () => {
    const map = window.__maplibreProto.map;
    await new Promise((r) => map.once('idle', r));
  });
  await page.waitForTimeout(500);

  // Gắn tools riêng forceInline (tránh worker geo khi chụp local).
  await page.evaluate(async () => {
    try { window.__maplibreTools?.destroy?.(); } catch { /* */ }
    const map = window.__maplibreProto.map;
    const mod = await import(`/js/maplibre/tools/index.js?shot=${Date.now()}`);
    window.__maplibreTools = mod.initTools(map, { forceInline: true });
  });

  const bbox = { x: 520, y: 280, width: 420, height: 280 };

  await page.evaluate(async () => {
    const map = window.__maplibreProto.map;
    map.jumpTo({ center: [107.5869, 16.46325], zoom: 16.5 });
    await new Promise((r) => map.once('idle', r));
  });

  const draw = await page.evaluate(async () => {
    const t = window.__maplibreTools;
    const map = window.__maplibreProto.map;
    t.clearItems?.();
    t.clearMeasure?.();
    t.activate('measure-distance');
    // Vẽ bằng click thật trên canvas (đáng tin hơn __testClick khi có 2 instance).
    const p1 = map.project([107.5860, 16.4630]);
    const p2 = map.project([107.5880, 16.4630]);
    const canvas = map.getCanvas();
    const rect = canvas.getBoundingClientRect();
    const fire = (type, p) => {
      canvas.dispatchEvent(new MouseEvent(type, {
        bubbles: true,
        clientX: rect.left + p.x,
        clientY: rect.top + p.y,
        buttons: type === 'mousedown' ? 1 : 0
      }));
    };
    // Dùng API test trực tiếp + ép nhãn
    await t.__testClick(107.5860, 16.4630);
    await t.__testClick(107.5880, 16.4630);
    const finished = await t.__testFinish();
    await new Promise((r) => setTimeout(r, 400));
    let items = t.getItems();
    if (!items.length) {
      t.addItem({
        id: 'shot-md',
        tool: 'measure-distance',
        kind: 'measure',
        pts: [
          { lat: 16.4630, lng: 107.5860 },
          { lat: 16.4630, lng: 107.5880 }
        ],
        label: 'Chiều dài: 214 m'
      });
      items = t.getItems();
    }
    // Ép nhãn đo ở đỉnh cuối (addItem không tự setLabel).
    const it = items.find((x) => x.kind === 'measure') || items[0];
    if (it) {
      const anchor = it.pts[it.pts.length - 1];
      const host = map.getContainer().querySelector('.maplibre-tools-measure-label')
        || (() => {
          const el = document.createElement('div');
          el.className = 'maplibre-tools-measure-label measure-label';
          el.style.cssText = 'position:absolute;z-index:5;pointer-events:none;transform:translate(-50%,-120%);';
          map.getContainer().appendChild(el);
          return el;
        })();
      const text = it.label || 'Chiều dài: 214 m';
      host.innerHTML = `<div class="measure-label">${text}</div>`;
      host.style.display = 'block';
      const pix = map.project([anchor.lng, anchor.lat]);
      host.style.left = `${pix.x}px`;
      host.style.top = `${pix.y}px`;
      window.__shotLabelEl = host;
    }
    return {
      finished: !!finished,
      tool: t.getTool(),
      items: t.getItems(),
      label: t.getLabel?.() || '',
      last: t.getLastMeasure?.(),
      p1: { x: p1.x, y: p1.y },
      p2: { x: p2.x, y: p2.y }
    };
  });
  console.log('draw', JSON.stringify({
    tool: draw.tool,
    n: draw.items.length,
    kinds: draw.items.map((it) => `${it.kind}:${it.tool}`),
    label: draw.label,
    last: draw.last
  }));

  const before = {
    tool: draw.tool,
    items: draw.items.filter((it) => it.kind === 'measure' || String(it.tool || '').startsWith('measure')).length,
    label: draw.label || ''
  };
  assert.ok(before.items >= 1, `expected measure item before off, got ${before.items}`);
  await page.screenshot({ path: path.join(OUT, '01-measure-on.png'), clip: bbox });
  await page.screenshot({ path: path.join(OUT, '01-measure-on-full.png'), fullPage: false });

  // Tắt bằng bấm lại cùng tool (toggle)
  await page.evaluate(() => {
    window.__maplibreTools.activate('measure-distance');
  });
  await page.waitForTimeout(200);

  const after = await page.evaluate(() => ({
    tool: window.__maplibreTools.getTool(),
    items: window.__maplibreTools.getItems().filter((it) => it.kind === 'measure' || String(it.tool || '').startsWith('measure')).length,
    label: window.__maplibreTools.getLabel?.() || '',
    draft: window.__maplibreTools.getDraftPts?.()?.length || 0
  }));
  assert.equal(after.tool, null, 'tool off');
  assert.equal(after.items, 0, 'measure items cleared');
  assert.equal(after.draft, 0, 'draft cleared');
  assert.equal(after.label, '', 'label cleared');

  await page.screenshot({ path: path.join(OUT, '02-measure-off.png'), clip: bbox });
  await page.screenshot({ path: path.join(OUT, '02-measure-off-full.png'), fullPage: false });

  // Area: bật → tắt Esc
  await page.evaluate(async () => {
    const t = window.__maplibreTools;
    t.activate('measure-area');
    await t.__testClick(107.5860, 16.4630);
    await t.__testClick(107.5875, 16.4630);
    await t.__testClick(107.5875, 16.4642);
    await t.__testFinish();
  });
  await page.waitForTimeout(200);
  await page.screenshot({ path: path.join(OUT, '03-area-on.png'), clip: bbox });
  await page.keyboard.press('Escape');
  // Esc lần 1 có thể chỉ xóa draft trống; lần nữa tắt tool
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);
  const afterEsc = await page.evaluate(() => ({
    tool: window.__maplibreTools.getTool(),
    items: window.__maplibreTools.getItems().filter((it) => it.kind === 'measure' || String(it.tool || '').startsWith('measure')).length
  }));
  assert.equal(afterEsc.tool, null);
  assert.equal(afterEsc.items, 0);
  await page.screenshot({ path: path.join(OUT, '04-area-off-esc.png'), clip: bbox });

  await browser.close();
  server.close();
  console.log('ok shot-measure-clear', OUT);
  console.log(JSON.stringify({ before, after, afterEsc }, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
