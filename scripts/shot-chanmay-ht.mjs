// Chụp 2 ảnh Chân Mây: QH-only vs HT. Cần server tĩnh phục vụ public/.
import { chromium } from 'playwright';
import fs from 'fs';
import path from 'path';

const BASE = process.env.SHOT_BASE || 'http://localhost:53744';
const OUT = process.env.SHOT_OUT || path.resolve('artifacts');
fs.mkdirSync(OUT, { recursive: true });

const NAME = 'QHC Chân Mây - Lăng Cô';
const url = `${BASE}/?ll=16.26,108.05,13&lv=qhc10&ly=10&da=${encodeURIComponent(NAME)}`;

async function closeIntro(page) {
  // Không Escape — app bind Esc → leaveProject(), mất focus đồ án.
  await page.evaluate(() => {
    document.querySelectorAll(
      '#overviewPanel, #ovPanel, .ov-panel, .overview-panel, #whatsNewPanel, .wn-panel'
    ).forEach((n) => {
      n.hidden = true;
      n.style.display = 'none';
      n.classList.remove('is-open', 'open');
    });
    document.body.classList.remove('overview-open', 'ov-open', 'whats-new-open');
    const btn = document.getElementById('btnOverview');
    if (btn) btn.setAttribute('aria-expanded', 'false');
  });
}

async function waitLots(page) {
  await page.waitForFunction(() => {
    const note = document.getElementById('dataLoadNotice');
    if (note && note.offsetParent && /đang|tải/i.test(note.textContent || '')) return false;
    const fills = document.querySelectorAll('.qhpk-tile-fill');
    if (fills.length > 0) return true;
    const canvases = [...document.querySelectorAll('canvas')];
    return canvases.some((c) => c.width > 100 && c.height > 100);
  }, { timeout: 90000 }).catch(() => {});
  await page.waitForTimeout(3500);
}

const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' });
const page = await context.newPage();
page.setDefaultTimeout(90000);

await page.addInitScript((name) => {
  try {
    localStorage.setItem('qh_hidden_layers', JSON.stringify([`${name}|hien-trang`]));
    localStorage.setItem('qhhue_whats_new_seen', String(Date.now()));
  } catch { /* */ }
}, NAME);

await page.goto(url, { waitUntil: 'networkidle' }).catch(() => page.goto(url));
await closeIntro(page);
await waitLots(page);
await closeIntro(page);

const qhPath = path.join(OUT, 'chan-may-qh-only.png');
await page.screenshot({ path: qhPath, fullPage: false });

const htCount = await page.evaluate(async (name) => {
  const src = await (await fetch('/js/mapEngine.js')).text();
  const hasKeep = src.includes('keepGeo');

  const pf = await import('/js/projectFiles.js');
  const { noteQhpkTileMap } = await import('/js/qhpkTiles.js');
  const { state } = await import('/js/state.js');
  const me = await import('/js/mapEngine.js');
  const { ensureQhcHtLots, cachedLots, composeNow, layerKey } = pf;
  const { refreshProjectLots, map } = me;

  if (!state.focusedProject) state.focusedProject = name;
  state.hiddenProjectLayers.delete(layerKey(name, 'hien-trang'));
  try {
    localStorage.setItem(
      'qh_hidden_layers',
      JSON.stringify([...state.hiddenProjectLayers].filter((k) => !String(k).endsWith('|ranh-gioi')))
    );
  } catch { /* */ }

  await ensureQhcHtLots(name);
  composeNow();
  refreshProjectLots();

  // Gỡ hoàn toàn lưới tile QH (pane + canvas) để ảnh HT chỉ còn GeoJSON.
  if (map) {
    noteQhpkTileMap(map, []);
    map.eachLayer((layer) => {
      try {
        if (layer && layer.options && layer.options.pane === 'qhpkTilePane') map.removeLayer(layer);
      } catch { /* */ }
    });
  }
  document.querySelectorAll('.qhpk-tile-fill').forEach((c) => c.remove());
  const pane = map && map.getPane && map.getPane('qhpkTilePane');
  if (pane) {
    pane.innerHTML = '';
    pane.style.display = 'none';
    pane.style.visibility = 'hidden';
  }

  await new Promise((r) => setTimeout(r, 500));
  // Vẽ lại lands sau khi gỡ tile (drawLandsOn sẽ cố gắn tile lại → gỡ tiếp).
  refreshProjectLots();
  if (map) noteQhpkTileMap(map, []);
  document.querySelectorAll('.qhpk-tile-fill').forEach((c) => c.remove());
  if (pane) {
    pane.innerHTML = '';
    pane.style.display = 'none';
  }

  const fillsLeft = document.querySelectorAll('.qhpk-tile-fill').length;
  const landGroups = Object.values(map && map._layers || {})
    .filter((l) => l && typeof l.getLayers === 'function')
    .map((l) => l.getLayers().length);

  return {
    hasKeep,
    ht: cachedLots(name).filter((p) => p && p.phase === 'HT').length,
    lands: (state.landParcels || []).filter((p) => p.phase === 'HT' && p.file === name).length,
    fillsLeft,
    landGroups,
    focus: state.focusedProject
  };
}, NAME);
console.log('htInfo', htCount);

await page.waitForTimeout(3500);
await closeIntro(page);

const htPath = path.join(OUT, 'chan-may-ht.png');
await page.screenshot({ path: htPath, fullPage: false });

await browser.close();
console.log(JSON.stringify({ qhPath, htPath, htCount }));
if (!htCount || !htCount.hasKeep || !(htCount.ht > 0) || !(htCount.lands > 0)) process.exitCode = 2;
