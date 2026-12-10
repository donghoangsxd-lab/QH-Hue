#!/usr/bin/env node
/**
 * Chụp ảnh kiểm chứng phác thảo MapLibre (text, chọn+tay nắm, sửa đỉnh).
 *   node scripts/maplibre-tools/shot-sketch.mjs
 * Đóng panel Giới thiệu; chờ map idle; crop ≤3 MB trong docs/screenshots/sketch-maplibre/.
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '../..');
const pub = path.join(root, 'public');
const OUT = path.join(root, 'docs', 'screenshots', 'sketch-maplibre');

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.geojson': 'application/geo+json',
  '.pmtiles': 'application/octet-stream',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.pbf': 'application/x-protobuf'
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
    server.listen(0, '127.0.0.1', () => resolve({ server, port: server.address().port }));
  });
}

async function loadChromium() {
  try {
    const mod = await import('playwright-core');
    return mod.chromium || mod.default.chromium;
  } catch {
    const mod = await import('playwright');
    return mod.chromium;
  }
}

function closeIntro(page) {
  return page.evaluate(() => {
    const ov = document.getElementById('overviewPanel');
    if (ov) {
      ov.hidden = true;
      ov.classList.remove('is-open');
    }
    document.getElementById('btnOverview')?.setAttribute('aria-expanded', 'false');
    document.body.classList.remove('intro-open', 'overview-open');
    document.getElementById('introOverlay')?.remove();
  });
}

async function ensureTools(page) {
  return page.evaluate(async () => {
    let t = window.__maplibreTools;
    if (!t) {
      const map = window.__maplibreProto?.map;
      const mod = await import('/js/maplibre/tools/index.js');
      t = mod.initTools(map, { forceInline: true });
      window.__maplibreTools = t;
    }
    t.setSessionActive?.(true);
    return !!t;
  });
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
  await page.goto(`${base}/?engine=maplibre&ll=16.4635,107.5865,17`, {
    waitUntil: 'load',
    timeout: 120000
  });
  await page.waitForFunction(() => window.__maplibreProto?.map, null, { timeout: 90000 });
  await closeIntro(page);
  await page.evaluate(async () => {
    const map = window.__maplibreProto.map;
    map.jumpTo({ center: [107.5865, 16.4635], zoom: 17, pitch: 0, bearing: 0 });
    await new Promise((r) => map.once('idle', r));
    await new Promise((r) => setTimeout(r, 1500));
    // Một số boot fit city — khóa lại khung gần trước khi chụp.
    map.jumpTo({ center: [107.5865, 16.4635], zoom: 17, pitch: 0, bearing: 0 });
    await new Promise((r) => map.once('idle', r));
  });
  await ensureTools(page);

  // 1) Text trên bản đồ
  await page.evaluate(() => {
    const t = window.__maplibreTools;
    t.clearItems();
    t.setSessionActive(true);
    t.addItem({
      tool: 'text',
      text: 'Phường Thuận Hóa',
      pts: [{ lng: 107.5865, lat: 16.4635 }],
      color: '#f43f5e',
      sizePx: 22,
      bold: true
    });
    t.startEdit(t.getItems()[0].id);
  });
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(OUT, '01-text.png'), clip: { x: 420, y: 220, width: 440, height: 320 } });

  // 2) Đa giác đang chọn + tay nắm
  await page.evaluate(async () => {
    const t = window.__maplibreTools;
    t.clearItems();
    t.setSessionActive(true);
    t.activate('sketch-polygon');
    await t.__testClick(107.5858, 16.4628);
    await t.__testClick(107.5878, 16.4628);
    await t.__testClick(107.5878, 16.4644);
    await t.__testClick(107.5858, 16.4644);
    await t.__testFinish();
    const id = t.getItems()[0]?.id;
    if (id) t.startEdit(id);
  });
  await page.waitForTimeout(400);
  await page.screenshot({ path: path.join(OUT, '02-select-handles.png'), clip: { x: 400, y: 200, width: 480, height: 360 } });

  // 3) Sau khi sửa đỉnh — hình lệch rõ so với 02
  await page.evaluate(() => {
    const t = window.__maplibreTools;
    t.clearItems();
    t.setSessionActive(true);
    t.addItem({
      tool: 'polygon',
      color: '#f43f5e',
      weight: 3,
      pts: [
        { lng: 107.5855, lat: 16.4626 },
        { lng: 107.5888, lat: 16.4650 },
        { lng: 107.5880, lat: 16.4624 },
        { lng: 107.5855, lat: 16.4638 }
      ]
    });
    t.startEdit(t.getItems()[0].id);
  });
  await page.waitForTimeout(400);
  await page.screenshot({ path: path.join(OUT, '03-vertex-edited.png'), clip: { x: 380, y: 180, width: 520, height: 400 } });

  const sizes = fs.readdirSync(OUT).map((n) => {
    const p = path.join(OUT, n);
    return { n, kb: Math.round(fs.statSync(p).size / 1024) };
  });
  console.log('shots', sizes);

  await browser.close();
  server.close();
  console.log('ok shot-sketch →', OUT);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
