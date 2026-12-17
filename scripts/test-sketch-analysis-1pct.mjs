#!/usr/bin/env node
/**
 * Regression: bảng «Xem quy hoạch vùng phác thảo» / vùng đo.
 * - Nhóm loại đất (kể cả «Đất khác» ngoài lô) dưới 1% diện tích vùng đo được bỏ và cộng vào loại đất lớn nhất.
 * - Tab «Hiện trạng»: thửa địa chính cắt hình đo, gộp theo loại đất hiện trạng, đếm số thửa.
 * - Ẩn tab không có dữ liệu trong hình đo; tab mặc định còn hiện thì giữ.
 *
 *   node scripts/test-sketch-analysis-1pct.mjs
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as turfApi from '@turf/turf';
import { parcelMixSlices, absorbSmallIntoLargest, shownNoneArea } from '../public/js/planMix.js';

// ---- 1. Quy tắc gộp dưới 1% (số liệu ví dụ của anh Đồng) ----
const total = 11051;
const ex = parcelMixSlices(
  [{ label: 'An ninh', area: 11049.4, color: '#ff5046', key: 'AN' }],
  total, 1.6, 'Đất khác', '#475569', { absorbSmall: true }
);
assert.equal(ex.length, 1, 'chỉ còn An ninh');
assert.equal(ex[0].label, 'An ninh');
assert.equal(Math.round(ex[0].area), 11051, 'An ninh nhận 2 m² sai số → 11.051 m²');
assert.ok(Math.abs(ex[0].pct - 100) < 1e-9, '100%');
assert.equal(shownNoneArea(ex), 0, 'phần ngoài lô đã cộng vào loại lớn nhất → «Có lô quy hoạch» = vùng đo');

// Nhóm loại đất nhỏ < 1% cũng cộng vào loại lớn nhất; «Đất khác» ≥ 1% vẫn giữ.
const mixed = absorbSmallIntoLargest([
  { key: 'A', label: 'A', area: 7000 },
  { key: 'B', label: 'B', area: 2500 },
  { key: 'C', label: 'C', area: 60, lots: [{ id: 'c1' }] },
  { key: '__none', label: 'Đất khác', area: 440 }
], 10000);
assert.deepEqual(mixed.map(s => s.label), ['A', 'B', 'Đất khác']);
assert.equal(mixed[0].area, 7060);
assert.equal(mixed[0].lots.length, 1, 'lô của nhóm bị bỏ chuyển sang nhóm lớn nhất');
assert.equal(shownNoneArea(mixed), 440);
assert.ok(Math.abs(mixed.reduce((n, s) => n + s.area, 0) - 10000) < 1e-9);
assert.ok(Math.abs(mixed.reduce((n, s) => n + s.pct, 0) - 100) < 1e-9);

// Đúng 1% thì giữ.
const one = absorbSmallIntoLargest([{ key: 'A', label: 'A', area: 990 }, { key: 'B', label: 'B', area: 10 }], 1000);
assert.equal(one.length, 2);

// Mọi nhóm đều < 1% → giữ nguyên.
const allSmall = absorbSmallIntoLargest([
  { key: 'A', label: 'A', area: 5 }, { key: 'B', label: 'B', area: 4 }, { key: '__none', label: 'Đất khác', area: 3 }
], 10000);
assert.equal(allSmall.length, 3);

// Loại đất lớn nhất là «Đất khác» ≥ 1% và còn loại đất thật ≥ 1%: cộng vào loại đất thật lớn nhất.
const noneBig = absorbSmallIntoLargest([
  { key: '__none', label: 'Đất khác', area: 6000 }, { key: 'A', label: 'A', area: 3950 }, { key: 'B', label: 'B', area: 50 }
], 10000);
assert.equal(noneBig.find(s => s.key === 'A').area, 4000);
assert.equal(noneBig.find(s => s.key === '__none').area, 6000);

// Thửa đất (không phải vùng đo) giữ cách cũ: lát nhỏ gộp vào phần ngoài.
const parcel = parcelMixSlices([{ label: 'A', area: 996 }, { label: 'B', area: 4 }], 1000, 0, 'Ngoài');
assert.equal(parcel.find(s => s.label === 'B'), undefined);
assert.equal(parcel.find(s => s.key === '__none').area, 4);

const stats = fs.readFileSync(new URL('../public/js/planLandStats.js', import.meta.url), 'utf8');
assert.equal((stats.match(/absorbSmall: true/g) || []).length, 2, 'vùng đo dùng quy tắc gộp ở cả parcelPlanHtml và parcelZonesHtml');
assert.doesNotMatch(stats, /keepSmall: true/);

// ---- 2. Tab Hiện trạng ----
// analyzeParcelZones cần turf 6 (API như CDN của web); dùng polygon-clipping qua bản cài nếu tương thích.
globalThis.turf = turfApi;

const browserBlock = "const sq = (x0, y0, x1, y1) => ({ type: 'Polygon', coordinates: [[[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]]] });\nconst sketch = sq(107.5900, 16.4600, 107.5910, 16.4610);\nconst pieces = [\n  // thửa 1 (ODT) vắt 2 mảnh, có chồng mép\n  { id: '1|1|1', code: 'ODT', geometry: sq(107.5895, 16.4595, 107.5906, 16.4615) },\n  { id: '1|1|1', code: 'ODT', geometry: sq(107.5905, 16.4595, 107.5908, 16.4615) },\n  { id: '1|1|2', code: 'CLN', geometry: sq(107.5908, 16.4595, 107.5915, 16.4602) },\n  { id: '1|1|3', code: 'ODT', geometry: sq(107.5920, 16.4595, 107.5930, 16.4615) } // ngoài hình đo\n];\nconst { res, parcels } = await ht.hienTrangResult(sketch, pieces, (code) => ({ label: code === 'ODT' ? 'Đất ở tại đô thị' : code, color: '#ffa0ff' }));\nassert.equal(parcels, 2, 'đếm thửa, mảnh cùng thửa chỉ tính một');\nconst odt = res.rows.find(r => r.label === 'Đất ở tại đô thị');\nassert.ok(odt, 'có nhóm ODT');\nconst aSketch = turfApi.area(sketch);\nassert.ok(Math.abs(res.area - aSketch) / aSketch < 1e-6);\nconst sum = res.parts.reduce((n, p) => n + p.area, 0) + res.none.area;\nassert.ok(Math.abs(sum - res.area) / res.area < 1e-3, 'diện tích cộng đủ vùng đo');\n// ODT phủ từ 107.5900 tới 107.5908 (không tính trùng phần chồng 107.5905–107.5906)\nassert.ok(odt.area / res.area > 0.79 && odt.area / res.area < 0.81, 'ODT ≈ 80%: ' + (odt.area / res.area));\nconst html = ht.hienTrangHtml(res, parcels, 'measure');\nassert.match(html, /Có thửa địa chính<\\/span><b>[^<]*· 2 thửa/);\nassert.match(html, /pls-pie/);\nassert.doesNotMatch(html, /pls-mark-hatch/, 'HT SDĐ màu trơn, không hatch');\n\nconst tiles = ht.tilesForBox([107.5900, 16.4600, 107.5910, 16.4610], 16);\nassert.ok(tiles.length >= 1 && tiles.length <= 4, 'khung bao nhỏ chỉ vài tile z16');\n\n// Dòng «Có lô quy hoạch» của ví dụ: 11.051 m² (100%)\nconst planRes = {\n  area: total, exact: true, lotCount: 1, projects: [], skipped: 0,\n  rows: [{ label: 'An ninh', area: 11049.4, pct: 11049 / total * 100, color: '#a0a000', key: '' }],\n  none: { area: 1.6, pct: 1.6 / total * 100 },\n  parts: [{ label: 'An ninh', name: 'An ninh', area: 11049.4, pct: 11049 / total * 100, color: '#a0a000', key: '', lot: { file: '' } }],\n  shapes: { byLabel: { 'An ninh': [] }, none: [] }\n};\nconst pageHtml = statsMod.parcelPlanHtml(planRes, 0, { place: 'measure', noneLabel: 'Đất khác' });\nassert.match(pageHtml, /Có lô quy hoạch<\\/span><b>11\\.051 m² \\(100%\\) · 1 lô/);\nassert.doesNotMatch(pageHtml, /Đất khác/);\nconst parcelHtml = statsMod.parcelPlanHtml(planRes, 0, { place: 'parcel', noneLabel: 'Đất khác' });\nassert.match(parcelHtml, /Đất khác/, 'bảng thửa không đổi');\n\n";

// ---- 3. Ẩn tab không có dữ liệu ----
const cad = fs.readFileSync(new URL('../public/js/cadastreLayer.js', import.meta.url), 'utf8');
const fnSrc = cad.replace(/\r\n/g, '\n').match(/export function measureTabChoice[\s\S]*?\n}\n/)[0].replace('export ', '');
const measureTabChoice = new Function(fnSrc + '; return measureTabChoice;')();
const ids = ['qh756', 'qhc25', 'qhc10', 'qhpk', 'qhct', 'hientrang'];
let c = measureTabChoice(new Map([['qhct', false], ['hientrang', false]]), 'qhpk', ids);
assert.deepEqual(c.visible, ['qh756', 'qhc25', 'qhc10', 'qhpk']);
assert.equal(c.tab, 'qhpk', 'mặc định còn hiện thì giữ');
c = measureTabChoice(new Map([['qhpk', false]]), 'qhpk', ids);
assert.equal(c.tab, 'qh756', 'mặc định bị ẩn thì lấy tab hiện đầu tiên');
c = measureTabChoice(new Map(ids.map(i => [i, true])), 'qhct', ids);
assert.equal(c.visible.length, 6);
assert.match(cad, /\{ id: 'hientrang', name: 'Hiện trạng'/);
assert.match(cad, /b\.hidden = !visible\.includes\(b\.dataset\.cadTab\)/);

// ---- 4. Chữ trên 6 nút tab không bị cắt (desktop + điện thoại) ----
if (process.env.UNIT_ONLY !== '1') {
  const http = await import('node:http');
  const path = await import('node:path');
  const { fileURLToPath } = await import('node:url');
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const pub = path.join(root, 'public');
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    let rel = decodeURIComponent(url.pathname);
    if (rel === '/') rel = '/index.html';
    const file = path.join(pub, rel);
    if (!file.startsWith(pub) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); res.end(''); return; }
    const ext = path.extname(file);
    res.writeHead(200, { 'content-type': ext === '.css' ? 'text/css' : ext === '.js' || ext === '.mjs' ? 'text/javascript; charset=utf-8' : ext === '.html' ? 'text/html; charset=utf-8' : ext === '.json' ? 'application/json' : 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const base = 'http://127.0.0.1:' + server.address().port;
  const local = process.env.LOCALAPPDATA || '';
  const exe = [process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH, process.env.CHROME_PATH, 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser'].filter(Boolean).find(p => fs.existsSync(p));
  let pw = null;
  try { pw = await import('playwright-core'); } catch { try { pw = await import('playwright'); } catch { pw = null; } }
  if (!pw) { console.warn('skip layout: không có playwright'); server.close(); }
  else {
    let browser = null;
    try { browser = await (pw.chromium || pw.default.chromium).launch({ headless: true, executablePath: exe }); } catch (err) { console.warn('skip browser checks: khong mo duoc trinh duyet'); }
    if (browser) {
    {
      const page = await browser.newPage();
      const errs = [];
      page.on('pageerror', e => errs.push(String(e)));
      await page.route('**/__sketch_test', r => r.fulfill({ contentType: 'text/html', body: '<!doctype html><script src="https://cdn.jsdelivr.net/npm/@turf/turf@6.5.0/turf.min.js"></script><script src="https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/leaflet.js"></script>' }));
      await page.goto(base + '/__sketch_test');
      page.on('response', rr => { if (rr.status() >= 400) console.log('HTTP', rr.status(), rr.url()); });
      page.on('requestfailed', rr => console.log('FAIL', rr.url(), rr.failure()?.errorText));
      page.on('console', m => console.log('console', m.type(), m.text()));
      await page.waitForFunction(() => !!window.turf, null, { timeout: 60000 });
      const result = await page.evaluate(async ({ block, base }) => {
        const ht = await import(base + '/js/cadastreHienTrang.js');
        const statsMod = await import(base + '/js/planLandStats.js');
        const turfApi = window.turf;
        const assert = { equal(a, b, m) { if (a !== b) throw new Error((m || '') + ' ' + a + ' !== ' + b); }, ok(v, m) { if (!v) throw new Error(m || 'not ok'); }, match(v, re, m) { if (!re.test(v)) throw new Error((m || '') + ' no match ' + re + ' :: ' + v); }, doesNotMatch(v, re, m) { if (re.test(v)) throw new Error((m || '') + ' matched ' + re); } };
        const total = 11051;
        try { await (async () => { eval(''); })(); } catch {}
        const fn = new (Object.getPrototypeOf(async function () {}).constructor)('ht', 'statsMod', 'turfApi', 'assert', 'total', block);
        await fn(ht, statsMod, turfApi, assert, total);
        return 'browser checks ok';
      }, { block: browserBlock, base });
      console.log(result);
      await page.close();
    }
    const tabs = [['QHTP', '756/QĐ'], ['QHC', '1/25.000'], ['QHC', '1/10.000'], ['QHPK', '1/2.000'], ['QHCT', '1/500'], ['Hiện trạng', 'thửa đất']];
    const markup = '<div id="mapArea"><div class="cad-card pp-located land-popup" style="display:block;visibility:visible" ><div class="cad-qh"><div class="cad-tabs" role="tablist">'
      + tabs.map(([n, s]) => '<button type="button" class="cad-tab"><b>' + n + '</b><small>' + s + '</small></button>').join('')
      + '</div></div></div></div>';
    for (const vp of [{ width: 1400, height: 900, name: 'desktop' }, { width: 390, height: 844, name: 'phone' }, { width: 844, height: 390, name: 'phone ngang' }]) {
      const page = await browser.newPage({ viewport: { width: vp.width, height: vp.height } });
      await page.goto(base + '/css/style.css');
      await page.setContent('<link rel="stylesheet" href="' + base + '/css/style.css"><body class="' + (vp.name === 'desktop' ? '' : 'is-phone') + '">' + markup + '</body>');
      await page.waitForTimeout(200);
      const out = await page.evaluate(() => {
        const card = document.querySelector('.cad-card'); card.hidden = false; card.style.setProperty('display', 'block', 'important');
        return { cardW: card.getBoundingClientRect().width, tabs: [...document.querySelectorAll('.cad-tab')].map(b => {
          const kids = [...b.children].map(k => ({ t: k.textContent, sw: k.scrollWidth, cw: k.clientWidth }));
          return { sw: b.scrollWidth, cw: b.clientWidth, w: b.getBoundingClientRect().width, kids };
        }) };
      });
      console.log(vp.name, 'card', out.cardW.toFixed(1), out.tabs.map(t => t.w.toFixed(1) + ':' + t.kids.map(k => k.t + ' ' + k.sw + '/' + k.cw).join(',')).join(' | '));
      for (const t of out.tabs) {
        assert.ok(t.sw <= t.cw + 1, vp.name + ': nút tab tràn ngang ' + t.sw + '>' + t.cw);
        for (const k of t.kids) assert.ok(k.sw <= k.cw + 0.5, vp.name + ': chữ «' + k.t + '» bị cắt ' + k.sw + '>' + k.cw);
      }
      await page.close();
    }
      await browser.close();
      server.close();
    }
  }
}
console.log('test-sketch-analysis-1pct ok');
