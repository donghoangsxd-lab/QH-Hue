// Chụp QHC: QH-only, HT tô màu, chip Hiện trạng; thêm Phú Lộc + Hương Hữu.
import { chromium } from 'playwright';
import fs from 'fs';
import path from 'path';

const BASE = process.env.SHOT_BASE || 'http://localhost:53744';
const OUT = process.env.SHOT_OUT || path.resolve('artifacts');
fs.mkdirSync(OUT, { recursive: true });

const JOBS = [
  {
    key: 'chan-may',
    name: 'QHC Chân Mây - Lăng Cô',
    // Zoom ~14, tâm vùng đất màu rõ (không chỉ mặt nước).
    ll: '16.255,108.04,14',
    chip: true
  },
  {
    key: 'phu-loc',
    name: 'QHC TT Phú Lộc',
    ll: '16.27,107.876,14',
    chip: false
  },
  {
    key: 'huong-huu',
    name: 'QHC xã Hương Hữu',
    ll: '16.133,107.66,14',
    chip: false
  }
];

async function closeIntro(page) {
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

async function waitTiles(page) {
  await page.waitForFunction(() => {
    const fills = document.querySelectorAll('.qhpk-tile-fill');
    return fills.length > 0;
  }, { timeout: 90000 }).catch(() => {});
  await page.waitForTimeout(2500);
}

async function enableHt(page, name) {
  return page.evaluate(async (tenQH) => {
    const pf = await import('/js/projectFiles.js');
    const { state } = await import('/js/state.js');
    const me = await import('/js/mapEngine.js');
    const { noteQhpkTileMap } = await import('/js/qhpkTiles.js');

    if (!state.focusedProject) state.focusedProject = tenQH;
    state.hiddenProjectLayers.delete(pf.layerKey(tenQH, 'hien-trang'));
    try {
      localStorage.setItem(
        'qh_hidden_layers',
        JSON.stringify([...state.hiddenProjectLayers].filter((k) => !String(k).endsWith('|ranh-gioi')))
      );
    } catch { /* */ }

    await pf.ensureQhcHtLots(tenQH);
    pf.composeNow();
    me.refreshProjectLots();

    // Ảnh HT: ẩn tile QH để chỉ còn tô GeoJSON hiện trạng trên #mapPlan.
    const targets = [me.map, me.planMap].filter(Boolean);
    targets.forEach((m) => {
      noteQhpkTileMap(m, []);
      const pane = m.getPane && m.getPane('qhpkTilePane');
      if (pane) {
        pane.innerHTML = '';
        pane.style.display = 'none';
      }
    });
    document.querySelectorAll('.qhpk-tile-fill').forEach((c) => c.remove());

    await new Promise((r) => setTimeout(r, 400));
    me.refreshProjectLots();
    targets.forEach((m) => {
      noteQhpkTileMap(m, []);
      const pane = m.getPane && m.getPane('qhpkTilePane');
      if (pane) {
        pane.innerHTML = '';
        pane.style.display = 'none';
      }
    });
    document.querySelectorAll('.qhpk-tile-fill').forEach((c) => c.remove());

    const ht = pf.cachedLots(tenQH).filter((p) => p && p.phase === 'HT').length;
    const lands = (state.landParcels || []).filter((p) => p.phase === 'HT' && p.file === tenQH).length;
    const planOn = document.body.classList.contains('plan-on');
    return { ht, lands, planOn, focus: state.focusedProject };
  }, name);
}

async function clickHtChip(page, name) {
  return page.evaluate(async (tenQH) => {
    const { state } = await import('/js/state.js');
    const { showProjectLot } = await import('/js/mapEngine.js');
    const { planMap } = await import('/js/planMap.js');
    // Ưu tiên lô màu sáng (nông nghiệp) để ảnh chip thấy rõ tô màu + nhãn loại đất.
    const lots = (state.landParcels || []).filter(
      (p) => p.phase === 'HT' && p.file === tenQH && p.geometry && p.layer && !/giao thông|rừng/i.test(p.layer)
    );
    const lot = lots.find((p) => /nông nghiệp|dân cư|dịch vụ/i.test(p.layer)) || lots[0];
    if (!lot) return { ok: false, reason: 'no-lot', total: (state.landParcels || []).length };
    showProjectLot(lot);
    await new Promise((r) => setTimeout(r, 900));
    const chip = document.querySelector('.lp-phase-ht, .lp-phase');
    const text = chip ? chip.textContent.trim() : '';
    const body = document.querySelector('.leaflet-popup-content, .lp-body, .lp-card, #planInfoSlot');
    return {
      ok: /Hiện trạng/i.test(text) || /Hiện trạng/i.test(body?.textContent || ''),
      text,
      layer: lot.layer || '',
      hasPlanMap: !!planMap
    };
  }, name);
}

const browser = await chromium.launch({ headless: true });
const results = [];

for (const job of JOBS) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' });
  const page = await context.newPage();
  page.setDefaultTimeout(90000);

  await page.addInitScript((name) => {
    try {
      localStorage.setItem('qh_hidden_layers', JSON.stringify([`${name}|hien-trang`]));
      localStorage.setItem('qhhue_whats_new_seen', String(Date.now()));
    } catch { /* */ }
  }, job.name);

  const url = `${BASE}/?ll=${job.ll}&lv=qhc10&ly=10&da=${encodeURIComponent(job.name)}`;
  await page.goto(url, { waitUntil: 'networkidle' }).catch(() => page.goto(url));
  await closeIntro(page);
  await waitTiles(page);
  await closeIntro(page);

  const qhPath = path.join(OUT, `${job.key}-qh-only.png`);
  await page.screenshot({ path: qhPath, fullPage: false });

  const htInfo = await enableHt(page, job.name);
  console.log(job.key, 'htInfo', htInfo);
  await page.waitForTimeout(3500);
  await closeIntro(page);

  const htPath = path.join(OUT, `${job.key}-ht.png`);
  await page.screenshot({ path: htPath, fullPage: false });

  let chipInfo = null;
  let chipPath = null;
  if (job.chip) {
    chipInfo = await clickHtChip(page, job.name);
    console.log(job.key, 'chip', chipInfo);
    await page.waitForTimeout(1000);
    await closeIntro(page);
    chipPath = path.join(OUT, `${job.key}-ht-chip.png`);
    await page.screenshot({ path: chipPath, fullPage: false });
  }

  results.push({
    key: job.key,
    qhPath,
    htPath,
    chipPath,
    htInfo,
    chipInfo
  });
  await context.close();

  if (!htInfo || !(htInfo.ht > 0) || !(htInfo.lands > 0)) {
    console.error('FAIL HT lands', job.key, htInfo);
    process.exitCode = 2;
  }
  if (job.chip && chipInfo && !chipInfo.ok) {
    console.error('FAIL chip', job.key, chipInfo);
    process.exitCode = 2;
  }
}

await browser.close();
console.log(JSON.stringify(results, null, 2));
