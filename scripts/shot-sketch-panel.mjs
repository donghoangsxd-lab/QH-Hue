#!/usr/bin/env node
/**
 * Đo và chụp panel phác thảo trên hai engine (chỉ local, chỉ cho CDN thư viện, chặn API, GCS, ảnh nền).
 *   node scripts/shot-sketch-panel.mjs [thư-mục-ảnh]
 */
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const pub = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../public');
const OUT = process.argv[2] || path.join(os.tmpdir(), 'sketch-panel');
fs.mkdirSync(OUT, { recursive: true });
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml' };
const server = http.createServer((req, res) => {
  const rel = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  const file = path.join(pub, rel === '/' ? 'index.html' : rel);
  if (/^\/(api|gcs)\//.test(rel) || !file.startsWith(pub) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    res.writeHead(/^\/(api|gcs)\//.test(rel) ? 200 : 404, { 'content-type': 'application/json' });
    res.end('{}');
    return;
  }
  const m = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range || '');
  if (m) {
    const size = fs.statSync(file).size;
    const end = Math.min(m[2] ? +m[2] : size - 1, size - 1);
    res.writeHead(206, { 'content-type': 'application/octet-stream', 'content-length': end - m[1] + 1, 'content-range': `bytes ${m[1]}-${end}/${size}`, 'accept-ranges': 'bytes' });
    fs.createReadStream(file, { start: +m[1], end }).pipe(res);
    return;
  }
  res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;
const chrome = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const browser = await chromium.launch({
  executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || (fs.existsSync(chrome) ? chrome : undefined),
  args: ['--use-gl=angle', '--enable-webgl', '--ignore-gpu-blocklist']
});

const VIEWS = [
  { name: 'desktop', width: 1366, height: 768 },
  { name: 'desktop-fhd', width: 1920, height: 1080 },
  { name: 'desktop-2k', width: 2560, height: 1440 },
  { name: 'phone', width: 390, height: 844, phone: true },
  { name: 'phone-ngang', width: 844, height: 390, phone: true }
];

const measure = (page) => page.evaluate(() => {
  const r = (id) => document.getElementById(id).getBoundingClientRect();
  const pal = r('sketchPalette');
  const body = document.querySelector('#sketchPalette .sketch-body');
  const btns = [...body.querySelectorAll('.sketch-btn')].map((b) => b.getBoundingClientRect());
  return {
    k: getComputedStyle(document.documentElement).getPropertyValue('--k').trim(),
    w: pal.width, h: pal.height, x: pal.left, y: pal.top, right: pal.right, bottom: pal.bottom,
    top: pal.top - r('btnOverview').top, low: pal.bottom - r('btnSketch').bottom,
    overflow: Math.max(...btns.map((b) => b.bottom)) - pal.bottom,
    scroll: body.scrollHeight - body.clientHeight,
    btn: `${btns[0].width.toFixed(1)}x${btns[0].height.toFixed(1)}`, n: btns.length
  };
});

const CDN = /(^|\.)(unpkg\.com|jsdelivr\.net|cdnjs\.cloudflare\.com)$/;
const errors = [];
for (const engine of process.env.SHOT_ENGINE ? [process.env.SHOT_ENGINE] : ['maplibre', 'leaflet']) {
  for (const v of VIEWS) {
    const ctx = await browser.newContext({ viewport: { width: v.width, height: v.height }, hasTouch: !!v.phone, isMobile: !!v.phone, serviceWorkers: 'block' });
    await ctx.route((u) => u.origin !== base && !CDN.test(u.hostname), (r) => r.abort());
    await ctx.addInitScript(() => { try { localStorage.setItem('qhhue_intro_off', '1'); } catch { /* */ } });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(`${engine}/${v.name}: ${e.message}`));
    if (process.env.DEBUG_PANEL) page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) console.log('  [trang]', m.text().slice(0, 300)); });
    await page.goto(`${base}/?engine=${engine}&ll=16.463,107.585,16`, { waitUntil: 'domcontentloaded', timeout: 120000 });
    await page.waitForFunction(() => document.getElementById('sketchPalette')?.dataset.uiWired === '1', null, { timeout: 60000 })
      .catch(async (e) => {
        console.log(engine, v.name, 'lỗi trang:', errors, await page.evaluate(() => [window.__maplibreToolbarWired, !!window.__maplibreTools, !!window.__maplibreProto?.map, document.documentElement.dataset.engine]));
        throw e;
      });
    // Chrome headless đôi khi mất WebGL nên trang tự lùi về Leaflet: tải lại, không đo nhầm engine.
    for (let n = 1; engine === 'maplibre' && !(await page.evaluate(() => !!window.__maplibreTools)); n += 1) {
      const why = await page.evaluate(() => {
        const gl = document.createElement('canvas').getContext('webgl2');
        return { url: location.search, engine: document.documentElement.dataset.engine, webgl: !!gl };
      });
      console.log(engine, v.name, `lùi về Leaflet lần ${n}`, JSON.stringify(why));
      assert.ok(n < 4, 'không mở được MapLibre');
      await page.goto(`${base}/?engine=${engine}&ll=16.463,107.585,16`, { waitUntil: 'domcontentloaded', timeout: 120000 });
      await page.waitForFunction(() => document.getElementById('sketchPalette')?.dataset.uiWired === '1', null, { timeout: 60000 });
    }
    await page.waitForTimeout(1500);
    await page.evaluate(() => {
      const o = document.getElementById('overviewPanel');
      if (o) o.hidden = true;
      document.getElementById('introOverlay')?.remove();
      // Thông báo tạm (cài ứng dụng, nhắc dữ liệu) che panel trong ảnh
      document.querySelectorAll('[id*=nstall], [class*=nstall], [class*=toast], [id*=toast], [class*=nudge], [id*=nudge], [class*=notice], [id*=notice]').forEach((n) => { if (!n.contains(document.getElementById('sketchPalette'))) n.style.setProperty('display', 'none', 'important'); });
    });
    const click = (sel) => page.evaluate((s) => {
      const el = document.querySelector(s);
      el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
      el.click();
    }, sel);
    const hidden = (id) => page.evaluate((i) => document.getElementById(i).hidden, id);

    await click('#btnSketch');
    assert.equal(await hidden('sketchPalette'), false, 'nút Phác thảo mở panel');
    const m = await measure(page);
    console.log(engine, v.name, JSON.stringify(m));
    assert.equal(m.n, 30);
    if (!v.phone) {
      assert.ok(Math.abs(m.top) <= 1 && Math.abs(m.low) <= 1, 'mép panel lệch dãy nút');

    }
    assert.ok(m.overflow <= 0 && m.scroll <= 0, 'panel tràn hoặc cuộn');
    assert.ok(m.x >= 0 && m.y >= 0 && m.right <= v.width && m.bottom <= v.height, 'panel ra ngoài màn hình');
    const shot = (n) => page.screenshot({
      path: path.join(OUT, `${engine}-${v.name}-${n}.png`),
      ...(v.phone ? {} : { clip: { x: Math.max(0, m.x - 380), y: 0, width: v.width - Math.max(0, m.x - 380), height: Math.min(v.height, m.bottom + 60) } })
    });
    await shot('panel');

    for (const [btn, pop] of [['#btnSketchColor', 'sketchColorPop'], ['#btnSketchTextColor', 'sketchColorPop']]) {
      await click(btn);
      assert.equal(await hidden(pop), false, `${btn} mở khung phụ`);
      const f = await page.evaluate((id) => { const r = document.getElementById(id).getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom]; }, pop);
      assert.ok(f[0] >= 0 && f[1] >= 0 && f[2] <= v.width && f[3] <= v.height, `khung phụ ra ngoài màn hình: ${f}`);
      assert.equal((await measure(page)).h, m.h, 'mở khung phụ không đổi chiều cao');
    }
    await shot('mau-chu');
    await click('#sketchColorPop [data-color="#3b82f6"]');
    await click('#btnSketchColor');
    await click('#sketchColorPop [data-color="#22c55e"]');
    const sw = await page.evaluate(() => ['sketchColorSwatch', 'sketchTextColorSwatch'].map((i) => document.getElementById(i).style.getPropertyValue('--c')));
    assert.deepEqual(sw, ['#22c55e', '#3b82f6'], 'màu hình và màu chữ tách riêng');
    assert.equal(await hidden('sketchColorPop'), true, 'chọn màu xong thì đóng khung');

    await click('#btnSketchTextSize');
    await click('#btnSketchTextLock');
    await click('[data-weight="5"]');
    const st = await page.evaluate(() => ({
      size: document.getElementById('sketchTextSize').value,
      sizeLabel: document.querySelector('#btnSketchTextSize .sketch-btn-val').textContent,
      lock: document.getElementById('btnSketchTextLock').getAttribute('aria-pressed'),
      weight: document.querySelector('[data-weight="5"]').getAttribute('aria-pressed')
    }));
    assert.deepEqual(st, { size: '22', sizeLabel: '22', lock: 'true', weight: 'true' });

    if (engine === 'maplibre' && v.name === 'desktop') {
      const r = await page.evaluate(async () => {
        const t = window.__maplibreTools;
        const c = window.__maplibreProto.map.getCenter();
        const click = (s) => document.querySelector(s).click();
        const get = (id) => ({ ...t.getItems().find((i) => i.id === id) });
        const poly = t.addItem({ tool: 'polygon', color: '#f43f5e', weight: 8, opacity: 1, pts: [[0, 0], [0.01, 0], [0.01, 0.01]].map(([x, y]) => ({ lng: c.lng + x, lat: c.lat + y })) });
        const text = t.addItem({ tool: 'text', text: 'Thử', color: '#facc15', sizePx: 16, pts: [{ lng: c.lng, lat: c.lat }] });
        t.startEdit(text.id);
        click('#btnSketchColor'); click('#sketchColorPop [data-color="#a78bfa"]');
        const textAfterShapeColor = get(text.id).color;
        click('#btnSketchTextColor'); click('#sketchColorPop [data-color="#ec4899"]');
        click('#btnSketchBold');
        const textAfter = get(text.id);
        t.startEdit(poly.id);
        click('#btnSketchTextColor'); click('#sketchColorPop [data-color="#ffffff"]');
        const polyKeep = get(poly.id);
        click('[data-opacity="0.3"]');
        const polyAfter = get(poly.id);
        t.undo();
        const undone = get(poly.id).opacity;
        // Gõ chữ rồi đổi kiểu giữa chừng
        t.clearSelection?.();
        t.activate('sketch-text');
        await t.__testClick(c.lng + 0.005, c.lat);
        const ta = document.querySelector('.maplibre-sketch-text-editor');
        ta.value = 'Đang gõ';
        click('#btnSketchTextColor'); click('#sketchColorPop [data-color="#14b8a6"]');
        ta.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
        const typed = { ...t.getItems().at(-1) };
        return { textAfterShapeColor, textAfter: [textAfter.color, textAfter.bold], polyKeep: [polyKeep.color, polyKeep.weight], polyAfter: [polyAfter.color, polyAfter.weight, polyAfter.opacity], undone, typed: [typed.text, typed.color] };
      });
      console.log('maplibre kiểu', JSON.stringify(r));
      assert.deepEqual(r, {
        textAfterShapeColor: '#facc15', textAfter: ['#ec4899', true], polyKeep: ['#f43f5e', 8],
        polyAfter: ['#f43f5e', 8, 0.3], undone: 1, typed: ['Đang gõ', '#14b8a6']
      });
      await click('#btnSketchSave');
      assert.equal(await hidden('sketchSaveRow'), false);
      await shot('luu');
    }

    await click('#btnSketchCoords');
    await page.fill('#sketchCoordText', 'M1\t1800541.00\t586837.00\nM2\t1800203.00\t587313.00\nM3\t1800003.00\t587013.00\nM4\t1800103.00\t586713.00');
    const c = await page.evaluate(() => {
      const q = (i) => document.getElementById(i).getBoundingClientRect();
      const d = q('sketchCoordDialog');
      const p = q('sketchPalette');
      return {
        x: d.left, y: d.top, right: d.right, bottom: d.bottom, h: d.height, dTop: d.top - p.top, dLow: d.bottom - p.bottom, gap: p.left - d.right,
        text: q('sketchCoordText').height, list: q('sketchCoordPreview').height, foot: d.bottom - q('btnSketchCoordCreate').bottom,
        headFree: !!document.elementFromPoint(d.left + 12, d.top + 12)?.closest('#sketchCoordDialog'),
        ready: !document.getElementById('btnSketchCoordCreate').disabled,
        mapFree: !document.elementFromPoint(innerWidth * 0.45, innerHeight * 0.35)?.closest('#sketchCoordDialog')
      };
    });
    console.log(engine, v.name, 'tọa độ', JSON.stringify(c));
    await shot('toa-do');
    assert.ok(c.x >= 0 && c.y >= 0 && c.right <= v.width && c.bottom <= v.height, 'khung tọa độ ra ngoài màn hình');
    assert.ok(c.headFree, 'thẻ tiêu đề hoặc ô tìm che khung tọa độ');
    assert.ok(c.ready && c.foot > 0 && c.text > 30 && c.list > 30, 'khung tọa độ thiếu chỗ');
    if (!v.phone) assert.ok(Math.abs(c.dTop) <= 1 && Math.abs(c.dLow) <= 1 && c.gap >= 0 && c.gap <= 12 && c.mapFree, 'khung tọa độ phải cao bằng và sát trái panel phác thảo');
    const count = () => page.evaluate(() => window.__maplibreTools?.getItems?.().length ?? null);
    const before = await count();
    await page.focus('#sketchCoordText');
    await page.keyboard.press('Delete');
    await page.keyboard.press('Enter');
    assert.equal(await count(), before, 'phím trong ô dán không đụng hình trên bản đồ');
    await page.evaluate(() => document.getElementById('btnSketchCoordCreate').click());
    await page.waitForFunction(() => document.getElementById('sketchCoordDialog').hidden, null, { timeout: 5000 });
    if (engine === 'maplibre') assert.equal(await count(), before + 1, 'tạo ranh giới từ tọa độ');
    await click('#btnSketchCoords');
    await click('#btnSketch');
    assert.equal(await hidden('sketchCoordDialog'), true, 'tắt panel thì đóng khung tọa độ');
    await click('#btnSketch');

    await click('#sketchPalette [data-tool="polygon"]');
    assert.equal(await hidden('sketchPalette'), false, 'chọn công cụ vẽ, panel vẫn mở');
    await click('#btnSketch');
    assert.equal(await hidden('sketchPalette'), true, 'nút Phác thảo tắt panel');
    await click('#btnSketch');
    assert.equal(await hidden('sketchPalette'), false, 'bấm lại thì mở');
    await ctx.close();
  }
}
await browser.close();
server.close();
console.log('lỗi trang:', [...new Set(errors)]);
console.log('ok shot-sketch-panel →', OUT);
