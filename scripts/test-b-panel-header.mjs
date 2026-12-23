
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const rd = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const html = rd('public/index.html');
const css = rd('public/css/style.css').split('\r').join('');
const js = rd('public/js/catalogTable.js');

assert.ok(html.includes('id="catalogBLeftHead"') && html.includes('PHÂN LOẠI QUY HOẠCH'), 'header trai PHAN LOAI QUY HOACH');
assert.ok(html.includes('id="catalogBRightHead"') && html.includes('THỐNG KÊ QUY HOẠCH'), 'header phai THONG KE QUY HOACH');
assert.ok(html.includes('id="btnCatalogValidityFlip"'), 'nut lat hieu luc');
assert.ok(html.includes('catalog-ward-leg-dccb'), 'chu giai Luot DCCB tren header');
assert.match(html, /data-chart-series="QHC"/, 'legend QHC toggle');
assert.match(html, /data-chart-series="QHPK"/, 'legend QHPK toggle');
assert.match(html, /data-chart-series="QHCT"/, 'legend QHCT toggle');
assert.match(html, /data-chart-series="DCCB"/, 'legend DCCB toggle');
assert.match(js, /function wireChartLegendToggle/, 'wire bat/tat chuoi bieu do');
assert.match(js, /function toggleChartSeries/, 'toggle series');
assert.match(js, /hiddenChartSeries/, 'trang thai an chuoi');
assert.match(js, /setDatasetVisibility|datasets\[i\]\.hidden/, 'an/hien dataset Chart.js');
assert.match(css, /\.catalog-ward-leg\.is-off/, 'CSS trang thai tat legend');
assert.match(js, /function syncBDockHeader/, 'JS chuyen header');
assert.match(js, /bDockRestore\('validity'\)/, 'tra DOM ve cho cu khi thoat');
assert.match(js, /if \(bDockLayoutOn\) \{/, 'nut lat o header lat trang bieu do');
assert.match(css, /grid-template-columns: 20% minmax\(0, 1fr\);/, 'bien cung 20%');
assert.match(css, /catalog-b-dock-head\) > #catalogTopStrip \.catalog-top-flip,[\s\S]*?display: none !important;/, 'bo mui ten 2 ben va cham trang');
assert.match(css, /data-b-top='year'\] > \.catalog-chart-title \{ display: none; \}/, 'bo tieu de chart nam');
assert.match(css, /catalog-b-dock-head\) > #catalogTopStrip \.catalog-top-card > \.catalog-chart-title,[\s\S]*?> #catalogTopStrip \.catalog-ward-note \{ display: none !important; \}/, 'bo tieu de + ghi chu ca 2 trang (nam, phuong/xa)');
assert.match(css, /\.catalog-b-lefthead, \.catalog-b-righthead \{ display: none; \}/, 'header moi an mac dinh (dien thoai)');
assert.doesNotMatch(css, /catalog-b-righthead \{ flex-wrap: wrap/, 'header B khong xuong 2 dong tren desktop hep');
assert.match(css, /max-width: 1919px\)[\s\S]*catalog-b-righthead \{[\s\S]*flex-wrap: nowrap;/, 'desktop hep giu header phai 1 hang');
assert.ok(html.includes('catalog-validity-short'), 'nhan hieu luc rut gon cho cot trai hep');

for (const k of ['status', 'authority', 'docs']) {
  assert.ok(css.includes("#catalogCharts [data-b-chart='" + k + "']"), 'phong to hien lai bieu do ' + k);
}

assert.ok(js.includes("'A. Quy hoạch chung'") && js.includes("'B. Quy hoạch phân khu'") && js.includes("'C. Quy hoạch chi tiết'"), 'nhom ghi day du');
assert.ok(js.includes(" đồ án)</td>"), 'nhom co chu do an');
assert.ok(js.includes("sortHeaderHtml('Diện tích (ha)', 'area')"), 'tieu de Dien tich (ha)');
assert.ok(js.includes("statusDotHtml(row) : ''}<span class=\"catalog-name-text\">"), 'cham trang thai dung truoc ten');
assert.ok(js.includes('!isJunkPlanRow(r) && (r.hieuLuc !== false) === validityOn'), 'an dong rac tren web');

const core = await import(pathToFileURL(path.join(root, 'public/js/catalogTableCore.js')).href);
const data = JSON.parse(rd('public/data/qh-so-tay.json'));
const rows = core.planRowsFromSoTay(data.items, [], {});
const isJunk = (r) => {
  const ma = String(r.maDoAn || '').trim();
  const name = String(r.fullName || r.name || '').trim();
  const qd = String(r.quyetDinh || '').trim();
  const ngay = String(r.ngay || '').trim();
  return (!name || name === '—' || name === ma) && (!qd || qd === '—') && (!ngay || ngay === '—');
};
const junk = rows.filter(isJunk);
assert.deepEqual(junk.map((r) => r.maDoAn), ['PV.A.015'], 'chi PV.A.015 la dong rac');
const grouped = core.groupPlanRowsByLevel(rows.filter((r) => r.hieuLuc !== false && !isJunk(r)));
const gi = grouped.findIndex((g) => g.type === 'group' && g.id === 'QHC');
assert.equal(grouped[gi + 1].row.maDoAn, 'TH.A.012', 'QHC 1/25.000 dung dau nhom Quy hoach chung');

const fmtSrc = js.slice(js.indexOf('function formatAreaHaVn'), js.indexOf('function areaCellHtml'));
const formatAreaHaVn = new Function(fmtSrc + '; return formatAreaHaVn;')();
assert.equal(formatAreaHaVn('2.976,2'), '2.976,20');
assert.equal(formatAreaHaVn('1.386'), '1.386,00');
assert.equal(formatAreaHaVn('26.347'), '26.347,00');
assert.equal(formatAreaHaVn('30,2'), '30,20');
assert.equal(formatAreaHaVn(''), '');
let badUnits = 0;
for (const r of rows) {
  const t = String(r.areaText || '').trim();
  if (!t || /[a-zA-ZÀ-ỹ]/.test(t)) continue;
  if (!/^\d{1,3}(\.\d{3})*,\d{2}$/.test(formatAreaHaVn(t))) badUnits++;
}
assert.equal(badUnits, 0, 'moi dien tich hien thi dang ha 2 so le');

let pw = null;
try { pw = await import('playwright'); } catch { pw = null; }
if (pw && process.env.QH_SKIP_BROWSER !== '1') {
  const http = await import('node:http');
  const mime = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png' };
  const server = http.createServer((req, res) => {
    let p = decodeURIComponent(req.url.split('?')[0]);
    if (p === '/') p = '/index.html';
    const f = path.join(root, 'public', p);
    fs.readFile(f, (err, buf) => {
      if (err) { res.writeHead(404); res.end(); return; }
      res.writeHead(200, { 'content-type': mime[path.extname(f)] || 'application/octet-stream' });
      res.end(buf);
    });
  });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  const port = server.address().port;
  let browser = null;
  try {
    browser = await pw.chromium.launch({ channel: 'chrome', headless: true }).catch(() => pw.chromium.launch({ headless: true }));
  } catch { browser = null; }
  if (browser) {
    for (const W of [1280, 1366, 1536, 1920]) {
      const ctx = await browser.newContext({ serviceWorkers: 'block', viewport: { width: W, height: 800 } });
      const page = await ctx.newPage();
      await page.goto('http://127.0.0.1:' + port + '/index.html', { waitUntil: 'load' });
      await page.waitForTimeout(5000);
      await page.evaluate(() => document.getElementById('btnOpenCatalogPlan')?.click());
      await page.waitForTimeout(3000);
      await page.evaluate(() => document.getElementById('btnCatalogMax')?.click());
      await page.waitForTimeout(2500);
      const bad = await page.evaluate(() => {
        const out = [];
        for (const th of document.querySelectorAll('#catalogTable thead th')) {
          const lab = th.querySelector('.catalog-sort-label') || th;
          const rg = document.createRange();
          rg.selectNodeContents(lab);
          const box = th.getBoundingClientRect();
          const cs = getComputedStyle(th);
          const spill = [...rg.getClientRects()].some((rc) => rc.right > box.right - parseFloat(cs.paddingRight) + 0.5 || rc.left < box.left + parseFloat(cs.paddingLeft) - 0.5);
          if (spill || th.scrollWidth > th.clientWidth + 1 || (lab !== th && lab.scrollWidth > lab.clientWidth + 1)) out.push(th.textContent.trim().replace(/\s+/g, ' '));
        }
        return out;
      });
      assert.deepEqual(bad, [], 'tieu de cot bi cat o ' + W + 'px');
      const headFit = await page.evaluate(() => {
        const vis = (el) => { if (!el) return false; const cs = getComputedStyle(el); const r = el.getBoundingClientRect(); return cs.display !== 'none' && cs.visibility !== 'hidden' && r.width > 1 && r.height > 1; };
        const head = document.querySelector('#catalogTableHost > .catalog-toolbar');
        const left = document.getElementById('catalogBLeftHead');
        const right = document.getElementById('catalogBRightHead');
        const items = [
          ...left.querySelectorAll(':scope > .catalog-b-head-title, .catalog-validity-tab.is-on, #btnCatalogValidityFlip'),
          ...right.querySelectorAll(':scope > .catalog-b-head-title, .catalog-filter, .catalog-search, .catalog-ward-leg, .catalog-toolbar-actions .bp-btn')
        ].filter(vis);
        const mid = items.map((el) => { const r = el.getBoundingClientRect(); return (r.top + r.bottom) / 2; });
        const spread = mid.length ? Math.max(...mid) - Math.min(...mid) : 99;
        const overlaps = [];
        for (let i = 0; i < items.length; i++) for (let j = i + 1; j < items.length; j++) {
          const a = items[i].getBoundingClientRect(), b = items[j].getBoundingClientRect();
          if (a.left < b.right - 0.5 && a.right > b.left + 0.5 && a.top < b.bottom - 0.5 && a.bottom > b.top + 0.5) overlaps.push((items[i].id || items[i].textContent || '').trim().slice(0, 18));
        }
        const title = left.querySelector('.catalog-b-head-title');
        return { h: Math.round(head.getBoundingClientRect().height), spread: Math.round(spread * 10) / 10, overlaps, titleCut: title.scrollWidth > title.clientWidth + 1 };
      });
      assert.ok(headFit.h <= 40, 'header B cao ' + headFit.h + 'px, van xuong hang o ' + W);
      assert.ok(headFit.spread <= 8, 'header B lech hang o ' + W + ': ' + headFit.spread);
      assert.deepEqual(headFit.overlaps, [], 'header B chong dieu khien o ' + W);
      assert.equal(headFit.titleCut, false, 'tieu de PHAN LOAI bi cat o ' + W);
      // Hai trang cua dai bieu do 4/5 (nam, phuong/xa), dock va phong to: khong con tieu de chart, khong con ghi chu.
      const inspectStrip = () => page.evaluate(() => {
        const vis = (el) => { if (!el) return false; const cs = getComputedStyle(el); const rc = el.getBoundingClientRect(); return cs.display !== 'none' && cs.visibility !== 'hidden' && rc.height > 0 && rc.width > 0; };
        const strip = document.getElementById('catalogTopStrip');
        const shown = [...strip.querySelectorAll('.catalog-chart-title, .catalog-ward-note')].filter(vis).map((el) => el.textContent.trim());
        const card = [...strip.querySelectorAll('.catalog-top-card')].find(vis);
        const wrap = card && card.querySelector('.catalog-chart-wrap');
        return { split: !!document.querySelector('.catalog-b-dock-head'), page: strip.dataset.topPage, shown, cardH: card ? Math.round(card.getBoundingClientRect().height) : 0, wrapH: wrap ? Math.round(wrap.getBoundingClientRect().height) : 0 };
      });
      const flip = async () => { await page.evaluate(() => document.getElementById('btnCatalogFlipChart')?.click()); await page.waitForTimeout(1200); };
      for (const mode of ['fs', 'dock']) {
        if (mode === 'dock') { await page.evaluate(() => document.getElementById('btnCatalogMax')?.click()); await page.waitForTimeout(2000); }
        let s = await inspectStrip();
        if (s.page !== 'year') { await flip(); s = await inspectStrip(); }
        assert.ok(s.split, 'bo cuc header tach o ' + mode);
        assert.equal(s.page, 'year');
        assert.deepEqual(s.shown, [], mode + ' trang nam con tieu de/ghi chu o ' + W + 'px');
        assert.ok(s.wrapH >= s.cardH - 2, mode + ' trang nam: bieu do chua lap day');
        await flip();
        const w = await inspectStrip();
        assert.equal(w.page, 'ward', mode + ' lat sang trang phuong/xa');
        assert.deepEqual(w.shown, [], mode + ' trang phuong/xa con tieu de/ghi chu o ' + W + 'px');
        assert.ok(w.wrapH >= w.cardH - 2, mode + ' trang phuong/xa: bieu do chua lap day');
        await flip();
      }
      await ctx.close();
    }
    await browser.close();
    console.log('browser header check: ok');
  } else {
    console.log('browser header check: bo qua (khong co Chromium)');
  }
  server.close();
} else {
  console.log('browser header check: bo qua (khong co playwright)');
}
console.log('test-b-panel-header: ok');

