// Truc B phong to: 4 the bo goc, vach doc hang tren/duoi thang hang (<=1px), duong ngang hai ben cung cao;
// tieu de cot 1 dong (nhan + tam giac ▼ cung tam doc), dong nhom can trai; donut Tham quyen co ve; khong con «TTCP».
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import net from 'node:net';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
assert.ok(pkg.scripts.test.includes('scripts/test-b-fullscreen-grid.mjs'), 'test chua co trong npm test');

// Tinh: chuan hoa co quan phe duyet dung chung
const core = await import(new URL('../public/js/planningDashboardCore.js', import.meta.url).href);
for (const v of ['TTCP', 'TT-CP', 'TT CP', 'TTg', 'T.Tg', 'Thủ tướng', 'Thủ tướng Chính phủ', 'Thủ tướng CP']) assert.equal(core.normalizeAuthority(v), 'Thủ tướng CP', v);
assert.equal(core.normalizeAuthority('UBND thị xã'), 'UBND thị xã', 'NFC thi xa');
assert.equal(core.normalizeAuthority('UBND huyện'), 'UBND huyện');
const catJs = fs.readFileSync(path.join(root, 'public/js/catalogTable.js'), 'utf8');
assert.ok(catJs.includes('function agencyCell('), 'o Cap phe duyet di qua chuan hoa');

const port = await new Promise((resolve) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => resolve(p)); }); });
const proxy = spawn(process.execPath, [path.join(root, 'scripts/dev-static-proxy.mjs')], { cwd: root, env: { ...process.env, PORT: String(port) }, stdio: 'ignore' });
const base = 'http://127.0.0.1:' + port + '/';
for (let i = 0; i < 60; i++) { try { await fetch(base); break; } catch { await new Promise((r) => setTimeout(r, 250)); } }

async function loadChromium() {
  try { const mod = await import('playwright'); return mod.chromium || mod.default.chromium; } catch { /* */ }
  const mod = await import('playwright-core'); return mod.chromium || mod.default.chromium;
}
function chromePath() {
  if (process.env.CHROME_PATH) return process.env.CHROME_PATH;
  const guesses = ['C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', 'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe', '/usr/bin/google-chrome-stable', '/usr/bin/chromium'];
  return guesses.find((p) => fs.existsSync(p));
}

const chromium = await loadChromium();
const browser = await chromium.launch({ executablePath: chromePath(), args: ['--no-sandbox', '--disable-gpu'] });
let failed = false;
try {
  for (const [w, h] of [[1280, 800], [1366, 768], [1920, 1080]]) {
    const tag = w + 'x' + h;
    const page = await browser.newPage({ viewport: { width: w, height: h } });
    await page.goto(base, { waitUntil: 'domcontentloaded', timeout: 90000 });
    await page.waitForTimeout(6000);
    await page.evaluate(() => { document.getElementById('btnCloseOverview')?.click(); document.getElementById('whatsNewClose')?.click(); document.body.classList.remove('overview-open'); });
    await page.evaluate(async () => {
      document.body.classList.remove('right-collapsed');
      const cn = await import('./js/chuyenNganh.js');
      cn.showAxis?.('quyhoach', { openPanel: true, url: false, keepCamera: true });
      const dock = await import('./js/bottomDockAxis.js');
      await dock.applyBottomDockAxis('quyhoach', { closeCatalog: true });
    });
    await page.waitForTimeout(1500);
    await page.evaluate(() => document.getElementById('btnOpenCatalogPlan')?.click());
    await page.waitForFunction(() => document.body.classList.contains('catalog-table-on'), { timeout: 45000 });
    await page.waitForFunction(() => (document.querySelectorAll('#catalogTable tbody tr').length || 0) >= 3, { timeout: 60000 });
    await page.evaluate(() => document.getElementById('btnCatalogMax')?.click());
    await page.waitForFunction(() => document.body.classList.contains('bottom-max'), { timeout: 15000 });
    await page.waitForTimeout(3000);
    await page.waitForFunction(() => (document.querySelectorAll('#catalogAuthLegend .catalog-auth-table tbody tr').length || 0) === 4, null, { timeout: 15000 });
    await page.waitForTimeout(800);
    const m = await page.evaluate(() => {
      const R = (e) => e.getBoundingClientRect();
      const lh = R(document.getElementById('catalogBLeftHead'));
      const ts = R(document.getElementById('catalogTopStrip'));
      const sc = R(document.getElementById('catalogTableScroll'));
      const lower = R(document.querySelector('.catalog-b-lower'));
      const age = R(document.querySelector("#catalogCharts [data-b-chart='age']"));
      const heads = [...document.querySelectorAll('#catalogTable thead th')].map((th) => {
        const lab = th.querySelector('.catalog-sort-label');
        const btn = th.querySelector('.catalog-sort-btn');
        const t = th.textContent.trim();
        if (!lab || !btn) return { t, sortable: false };
        const lr = R(lab), br = R(btn);
        return { t, sortable: true, dMid: Math.abs((lr.top + lr.bottom) / 2 - (br.top + br.bottom) / 2), lines: lab.getClientRects().length, clipped: th.scrollWidth > th.clientWidth + 1 || lab.scrollWidth > lab.clientWidth + 1, btnRight: br.right, thRight: R(th).right };
      });
      const groups = [...document.querySelectorAll('#catalogTable tbody tr.catalog-group-row td')].map((g) => ({ text: g.textContent.trim(), align: getComputedStyle(g).textAlign, pad: parseFloat(getComputedStyle(g).paddingLeft) }));
      const scn = document.getElementById('catalogStatusChart');
      const alg = document.getElementById('catalogAuthLegend');
      const authHeads = [...(alg?.querySelectorAll('thead th') || [])].map((th) => th.textContent.trim());
      const authRows = [...(alg?.querySelectorAll('tbody tr') || [])].map((tr) => tr.textContent.trim());
      const docsNote = [...document.querySelectorAll('#catalogDocsBars .catalog-b-total')].map((e) => e.textContent.trim());
      const ageNote = document.getElementById('catalogAgeSummary');
      const host = document.getElementById('catalogTableHost');
      const radius = parseFloat(getComputedStyle(document.querySelector('.catalog-b-lower')).borderTopLeftRadius) || 0;
      return {
        vTop: [lh.right, lower.right + (R(document.querySelector('.catalog-b-lower')).width - lower.width)],
        leftTop: lh.right, leftBottom: lower.right, rightTop: ts.left, rightBottom: sc.left,
        hTopAge: age.bottom, hTopStrip: ts.bottom, hLowLower: lower.top, hLowTable: sc.top,
        heads, groups, statusType: scn ? (window.Chart?.getChart?.(scn)?.config?.type || '') : '',
        authHeads, authRows, docsNote, ageNote: !!ageNote,
        authFit: [alg.scrollHeight, alg.clientHeight],
        details: document.querySelectorAll('.catalog-b-detail').length,
        docsCap: document.querySelectorAll('.catalog-b-docs-cap').length,
        ttcp: (host.innerText.match(/TTCP|Thủ tướng Chính phủ/g) || []).length,
        agencies: [...new Set([...document.querySelectorAll('#catalogTable td.catalog-agency')].map((td) => td.textContent.trim()))],
        radius,
      };
    });
    console.log(tag, JSON.stringify(m));
    // Vach doc: mep phai cot trai hang tren = hang duoi; mep trai cot phai hang tren = hang duoi
    assert.ok(Math.abs(m.leftTop - m.leftBottom) <= 1.5, tag + ' vach doc lech: ' + m.leftTop + ' vs ' + m.leftBottom);
    assert.ok(Math.abs(m.rightTop - m.rightBottom) <= 1, tag + ' vach doc phai lech: ' + m.rightTop + ' vs ' + m.rightBottom);
    assert.ok(m.rightTop - m.leftTop >= 3 && m.rightTop - m.leftTop <= 8, tag + ' khe giua 2 the ~5px: ' + (m.rightTop - m.leftTop));
    // Duong ngang hai ben cung cao
    assert.ok(Math.abs(m.hTopAge - m.hTopStrip) <= 1, tag + ' day hang tren lech');
    assert.ok(Math.abs(m.hLowLower - m.hLowTable) <= 1, tag + ' dinh hang duoi lech');
    assert.ok(m.radius >= 4, tag + ' the chua bo goc');
    const sortable = m.heads.filter((x) => x.sortable);
    assert.ok(sortable.length >= 8, tag + ' thieu tieu de sap xep');
    for (const hd of sortable) {
      assert.ok(hd.dMid <= 3, tag + ' tieu de «' + hd.t + '»: tam giac xuong dong (lech tam ' + hd.dMid.toFixed(1) + 'px)');
      assert.equal(hd.lines, 1, tag + ' tieu de «' + hd.t + '» xuong dong');
      assert.ok(!hd.clipped, tag + ' tieu de «' + hd.t + '» bi cat');
      assert.ok(hd.btnRight <= hd.thRight + 0.5, tag + ' tam giac «' + hd.t + '» tran o');
    }
    assert.ok(m.groups.length >= 1, tag + ' khong co dong nhom');
    for (const g of m.groups) { assert.equal(g.align, 'left', tag + ' dong nhom «' + g.text + '» chua can trai'); assert.ok(g.pad >= 6, tag + ' dong nhom thieu padding trai'); }
    assert.equal(m.statusType, 'bar', tag + ' trang thai doi soat chua phai cot');
    assert.deepEqual(m.authHeads, ['Cơ quan', 'Số', '%', 'QHC', 'QHPK', 'QHCT'], tag + ' thieu tieu de cot tham quyen');
    assert.equal(m.authRows.length, 4, tag + ' tham quyen chua gom 4 nhom');
    assert.ok(m.authRows[0].includes('UBND tỉnh/TPTW') && m.authRows[3].includes('BQL KKT, CN'), tag + ' nhom tham quyen sai');
    assert.equal(m.docsNote.length, 0, tag + ' con ghi chu duoi bang ho so');
    assert.equal(m.ageNote, false, tag + ' con ghi chu vang tuoi do an');
    assert.ok(m.authFit[0] <= m.authFit[1] + 1, tag + ' bang Tham quyen bi cat doc ' + m.authFit);
    assert.ok(m.details >= 4 && m.docsCap >= 1, tag + ' thieu chi tiet bieu do ' + m.details + '/' + m.docsCap);
    assert.equal(m.ttcp, 0, tag + ' con TTCP / Thủ tướng Chính phủ');
    assert.ok(!m.agencies.some((a) => /TTCP|TTg|Chính phủ/.test(a)), tag + ' cot Cap phe duyet con bien the: ' + m.agencies);
    await page.close();
  }
  console.log('test-b-fullscreen-grid OK');
} catch (e) {
  failed = true;
  console.error(e);
} finally {
  await browser.close();
  proxy.kill();
}
process.exit(failed ? 1 : 0);
