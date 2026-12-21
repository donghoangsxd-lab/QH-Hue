
// P8 MapLibre parity Leaflet:
//  (1) Chồng lấn / thay thế QHPK: rê vào đồ án QHPK cũ → gạch chéo đỏ phần giao + tooltip «Vùng chồng … Đã được thay thế bởi …»;
//      canvas gạch + tooltip pointer-events:none (không nuốt click lô).
//  (2) Đang xem hồ sơ đồ án (brief mở) → bấm lô vẫn chọn lô, mở thẻ lô, viền chọn hiện.
//  node scripts/test-ml-p8-qhpk-overlap.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

// ---- Tĩnh ----
const ov = read('public/js/maplibre/qhpkOverlapGl.js');
assert.match(read('public/js/maplibre/axesUi.js'), /initQhpkOverlapGl\(mapGl\(\)\)/, 'khởi tạo overlap GL khi boot MapLibre');
assert.match(ov, /from '\.\.\/qhpkOverlapIndex\.js'/, 'dùng chung dữ liệu vùng chồng với Leaflet');
assert.match(ov, /revealRows\(\)/, 'gạch chỉ của đồ án cũ đang rê (revealRows như Leaflet)');
assert.match(ov, /revealTip\(/, 'tooltip dùng revealTip như Leaflet');
assert.match(ov, /qhpkOverlapTipAllowed\(/, 'chỉ hiện khi cấp QHPK + lớp QHPK bật');
assert.match(ov, /#ef4444/, 'gạch chéo đỏ như Leaflet');
assert.match(ov, /pointer-events:none/, 'canvas gạch / tooltip không bắt chuột');
assert.match(read('public/css/style.css'), /\.qhpk-overlap-tip-gl \{/, 'CSS tooltip GL');
const lots = read('public/js/maplibre/lots/index.js');
const clickBody = lots.slice(lots.indexOf('const onClick = (e) => {'), lots.indexOf("map.on('click', onClick);"));
assert.ok(clickBody.length > 100, 'tìm thấy handler click lô');
assert.doesNotMatch(clickBody, /focusedProject|plan-brief-open|projectBrief/, 'click lô không bị chặn khi đang xem hồ sơ đồ án');

if (process.env.P8_STATIC_ONLY === '1') { console.log('test-ml-p8-qhpk-overlap static ok'); process.exit(0); }

// ---- Trình duyệt ----
const pub = path.join(root, 'public');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.pbf': 'application/x-protobuf', '.pmtiles': 'application/octet-stream', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.geojson': 'application/json' };
const PROD = 'https://qh-hue.donghoangsxd.workers.dev';
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1');
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/gcs/') || url.pathname.startsWith('/hue-infra-data-us/')) {
    try {
      const h = {}; if (req.headers.range) h.range = req.headers.range;
      const up = await fetch(PROD + req.url, { headers: h });
      const buf = Buffer.from(await up.arrayBuffer());
      const out = {};
      for (const k of ['content-type', 'content-range', 'accept-ranges']) if (up.headers.get(k)) out[k] = up.headers.get(k);
      res.writeHead(up.status, out); res.end(buf);
    } catch { res.writeHead(502); res.end(); }
    return;
  }
  let rel = decodeURIComponent(url.pathname); if (rel.endsWith('/')) rel += 'index.html';
  const file = path.normalize(path.join(pub, rel));
  if (!file.startsWith(pub) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); res.end('nf'); return; }
  res.writeHead(200, { 'content-type': TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
});
await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
const base = 'http://127.0.0.1:' + server.address().port;
async function loadChromium() {
  try { const mod = await import('playwright-core'); return mod.chromium || mod.default.chromium; } catch { /* */ }
  const mod = await import('playwright');
  return mod.chromium || mod.default.chromium;
}
function chromePath() {
  if (process.env.CHROME_PATH) return process.env.CHROME_PATH;
  const guesses = [];
  const pwRoot = path.join(process.env.LOCALAPPDATA || '', 'ms-playwright');
  if (fs.existsSync(pwRoot)) {
    for (const d of fs.readdirSync(pwRoot).filter((x) => x.startsWith('chromium-')).sort().reverse()) {
      guesses.push(path.join(pwRoot, d, 'chrome-win64', 'chrome.exe'), path.join(pwRoot, d, 'chrome-win', 'chrome.exe'));
    }
  }
  guesses.push('C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', '/usr/bin/google-chrome-stable', '/usr/bin/google-chrome');
  return guesses.find((p) => fs.existsSync(p));
}

const setLevel = async (page, lv) => {
  await page.evaluate((lv) => { const s = document.getElementById('qhLevelSelect'); if (s.value !== lv) { s.value = lv; s.dispatchEvent(new Event('change', { bubbles: true })); } }, lv);
  await page.waitForTimeout(2500);
};
const toScreen = (page, lng, lat) => page.evaluate(([lng, lat]) => { const m = window.__maplibreProto.map; const r = m.getCanvas().getBoundingClientRect(); const p = m.project([lng, lat]); return [r.left + p.x, r.top + p.y]; }, [lng, lat]);
const hover = async (page, lng, lat) => {
  const [x, y] = await toScreen(page, lng, lat);
  await page.mouse.move(x - 4, y - 4); await page.mouse.move(x, y);
  await page.waitForTimeout(900);
  return page.evaluate(() => {
    const o = window.__maplibreQhpkOverlap;
    const c = document.querySelector('.qhpk-hatch-canvas-gl');
    let ink = 0;
    if (c && c.style.display !== 'none') { const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; for (let k = 3; k < d.length; k += 4) if (d[k] > 0) ink++; }
    return { rows: o?.rows() ?? -1, tip: o?.tipText() || '', ink, pe: c ? getComputedStyle(c).pointerEvents : null };
  });
};

let browser = null;
let attempt = 0;
for (;;) {
 attempt++;
 try {
  const chromium = await loadChromium();
  browser = await chromium.launch({ executablePath: chromePath(), args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const ctx = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 1600, height: 900 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('crash', () => console.log('PAGE CRASH'));
  page.on('close', () => console.log('PAGE CLOSE'));
  page.on('console', (m) => { const t = m.text(); if (/reload|webgl|context|lost|error|fail/i.test(t)) console.log('console', m.type(), t.slice(0, 200)); });
  page.on('request', (rq) => { if (rq.isNavigationRequest() && rq.frame() === page.mainFrame()) console.log('nav request', rq.url()); });
  let navs = 0;
  page.on('framenavigated', (fr) => { if (fr === page.mainFrame()) { navs++; console.log('navigated', navs, fr.url()); } });
  const recover = async () => {
    await page.waitForLoadState('domcontentloaded').catch(() => {});
    await page.waitForFunction(() => window.__maplibreAxes && window.__maplibreAxes.bootSyncPending === false, null, { timeout: 90000 }).catch(() => {});
    await page.waitForTimeout(3000);
    await page.evaluate(() => document.querySelector('#axisDock [data-axis-dock="quyhoach"]')?.click());
    await page.waitForTimeout(2000);
    await setLevel(page, 'qhpk');
    await page.waitForFunction(() => !!window.__maplibreQhpkOverlap, null, { timeout: 30000 });
  };
  const jumpOverlap = async () => {
    for (let k = 0; k < 3; k++) {
      const seen = navs;
      try {
        await page.evaluate(() => window.__maplibreProto.map.jumpTo({ center: [107.5660, 16.4459], zoom: 15 }));
        await page.waitForTimeout(8000);
        if (navs === seen) return;
      } catch (e) { console.log('jump error:', String(e && e.message).slice(0, 200), 'closed=', page.isClosed(), 'url=', page.url()); if (!/context was destroyed|navigation|crash/i.test(String(e && e.message))) throw e; }
      console.log('page reloaded before overlap check; recovering');
      await recover();
    }
    throw new Error('trang lien tuc tai lai truoc khi kiem tra vung chong');
  };
  await page.addInitScript(() => { localStorage.setItem('qhhue_intro_off', '1'); sessionStorage.setItem('qh_mobile_fs_dismiss', '1'); });
  await page.goto(base + '/', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__maplibreAxes && window.__maplibreAxes.bootSyncPending === false, null, { timeout: 90000 }).catch(() => {});
  await page.waitForTimeout(3000);
  await page.evaluate(() => document.querySelector('#axisDock [data-axis-dock="quyhoach"]')?.click());
  await page.waitForTimeout(2000);
  await setLevel(page, 'qhpk');
  await page.waitForFunction(() => !!window.__maplibreQhpkOverlap, null, { timeout: 30000 });

  // (1) Tooltip trong vùng chồng Thủy Xuân × TT phía Tây
  await jumpOverlap();
  const tipPairs = JSON.parse(read('public/data/qhpk-overlaps.json')).pairs;
  const pair = tipPairs.find((q) => q.loser.slug === 'qhpk-thuy-xuan-38831d2c' && q.winner.slug === 'qhpk-tt-phia-tay-8e910b7b');
  assert.ok(pair, 'có cặp chồng Thủy Xuân × TT phía Tây');
  let tipHit = null;
  const ring = pair.geom.type === 'Polygon' ? pair.geom.coordinates[0] : pair.geom.coordinates[0][0];
  for (const [lng, lat] of [[107.5660, 16.4459], ...ring]) {
    const h = await hover(page, lng, lat);
    if (/Vùng chồng/.test(h.tip)) { tipHit = h; break; }
  }
  assert.ok(tipHit, 'tooltip vùng chồng hiện trên MapLibre');
  assert.match(tipHit.tip, /Đã được thay thế bởi/, 'tooltip ghi đồ án thay thế như Leaflet');
  if (tipHit.pe) assert.equal(tipHit.pe, 'none', 'canvas gạch không bắt chuột');

  // Gạch chéo khi rê đồ án cũ (mép / lòng Thủy Xuân sát vùng chồng)
  let hatch = null;
  for (const [lng, lat] of [[107.57475, 16.44638], [107.57349, 16.44617], [107.5717, 16.4454], [107.56792, 16.44718], [107.57142, 16.44532]]) {
    const h = await hover(page, lng, lat);
    if (h.rows > 0 && h.ink > 0) { hatch = h; break; }
  }
  console.log('overlap tip ok; hatch', JSON.stringify(hatch));
  assert.ok(hatch, 'gạch chéo phần bị thay thế hiện khi rê đồ án QHPK cũ');

  // Rời cấp QHPK → không còn tooltip / gạch
  await page.mouse.move(10, 880);
  await setLevel(page, 'qhc10');
  const off = await page.evaluate(() => ({ rows: window.__maplibreQhpkOverlap.rows(), tip: window.__maplibreQhpkOverlap.tipText() }));
  assert.equal(off.rows, 0, 'sang QHC thì bỏ gạch chồng lấn');
  assert.equal(off.tip, '', 'sang QHC thì bỏ tooltip chồng lấn');

  // (2) Click lô khi đang xem hồ sơ đồ án
  await setLevel(page, 'qhpk');
  await page.evaluate(() => { const r = document.querySelectorAll('#projectList .project-row')[0]; (r.querySelector('[data-focus]') || r).click(); });
  await page.waitForTimeout(7000);
  const before = await page.evaluate(async () => { const { state } = await import('./js/state.js'); return { focused: state.focusedProject, brief: !document.getElementById('projectBrief')?.hidden }; });
  assert.ok(before.focused, 'đã mở hồ sơ đồ án');
  const hit = await page.evaluate(() => {
    const m = window.__maplibreProto.map;
    const layers = (window.__maplibreLots?.layerIds?.() || []).filter((id) => m.getLayer(id) && m.getLayoutProperty(id, 'visibility') !== 'none');
    const r = m.getCanvas().getBoundingClientRect();
    const cx = m.getCanvas().clientWidth / 2; const cy = m.getCanvas().clientHeight / 2;
    let best = null;
    for (let x = 420; x < 1560; x += 15) for (let y = 120; y < 800; y += 15) {
      const f = m.queryRenderedFeatures([x, y], { layers });
      if (!f.length) continue;
      const top = document.elementFromPoint(r.left + x, r.top + y);
      if (!top || !top.classList.contains('maplibregl-canvas')) continue;
      const d = Math.hypot(x - cx, y - cy);
      if (!best || d < best.d) best = { d, x: r.left + x, y: r.top + y };
    }
    return best;
  });
  assert.ok(hit, 'có lô trên canvas khi đang xem hồ sơ đồ án');
  await page.mouse.click(hit.x, hit.y);
  await page.waitForTimeout(3000);
  const after = await page.evaluate(() => ({
    sel: window.__maplibreLots.api.getSelection().length,
    lotCard: !!document.querySelector('.maplibre-lots-host.is-open'),
    outline: ['maplibre-lots-outline-line'].map((id) => { const m = window.__maplibreProto.map; return m.getLayer(id) ? (m.getLayoutProperty(id, 'visibility') || 'visible') : 'missing'; })[0],
    outlineN: (() => { try { return window.__maplibreProto.map.querySourceFeatures('maplibre-lots-outline').length; } catch { return -1; } })()
  }));
  console.log('scheme info', JSON.stringify(before), 'after lot click', JSON.stringify(after));
  assert.equal(after.sel, 1, 'bấm lô khi đang xem hồ sơ đồ án vẫn chọn lô');
  assert.equal(after.lotCard, true, 'thẻ lô mở khi đang xem hồ sơ đồ án');
  assert.equal(after.outline, 'visible', 'viền chọn lô hiện');
  assert.ok(after.outlineN > 0, 'viền chọn có hình học');
  assert.equal(errors.filter((e) => /qhpkOverlap|overlap/i.test(e)).length, 0, 'không lỗi JS overlap');
  await browser.close();
  browser = null;
  break;
} catch (err) {
  if (browser) { await browser.close().catch(() => {}); browser = null; }
  // CI: trang tu tai lai (mat WebGL) giua chung -> chay lai mot lan
  if (attempt < 2 && /context was destroyed|navigation/i.test(String(err && err.message))) { console.log('retry after navigation:', err.message); continue; }
  server.close();
  throw err;
}
}
server.close();
console.log('test-ml-p8-qhpk-overlap ok');
