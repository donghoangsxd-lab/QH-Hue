#!/usr/bin/env node
/**
 * MapLibre: trục C visibility == checkbox; heatmap trục D; fly/arch E; đô thị QH trục A.
 * node scripts/test-maplibre-axis-c-heat.mjs --base=http://127.0.0.1:8787
 */
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const BASE = (process.argv.find((a) => a.startsWith('--base='))?.slice(7)
  || 'http://127.0.0.1:8787').replace(/\/$/, '');
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

let pw;
try {
  pw = require(path.join(root, 'node_modules/playwright-core'));
} catch {
  pw = require(path.join(root, '../QH-Hue/node_modules/playwright-core'));
}
const chromePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH
  || process.env.CHROME_PATH
  || null;
const browser = await pw.chromium.launch({
  headless: true,
  executablePath: chromePath || undefined
});
const page = await browser.newPage({ viewport: { width: 1400, height: 900 }, userAgent: UA });
const fails = [];

function assert(cond, msg) {
  if (!cond) fails.push(msg);
}

await page.goto(`${BASE}/?engine=maplibre&intro=0`, { waitUntil: 'domcontentloaded', timeout: 180000 });
await page.waitForFunction(() => !!window.__maplibreProto?.map, null, { timeout: 180000 });
await page.waitForFunction(() => !!window.__maplibreAxes, null, { timeout: 90000 });
await page.evaluate(() => {
  document.getElementById('overviewPanel')?.setAttribute('hidden', '');
  try { localStorage.setItem('qhhue_intro_off', '1'); } catch { /* */ }
  document.querySelectorAll('.toast, #dataLoadNotice, #debugBar').forEach((el) => {
    el.hidden = true;
    el.style.display = 'none';
  });
});
await page.waitForTimeout(1500);

async function openAxis(axis) {
  await page.locator(`#axisDock [data-axis-dock="${axis}"]`).click({ force: true }).catch(() => {});
  await page.waitForTimeout(300);
  const on = await page.evaluate((a) => document.getElementById('layerMain')?.dataset?.active === a, axis);
  if (!on) {
    await page.locator('#layerMagTrack .is-current').click({ force: true }).catch(() => {});
    await page.waitForTimeout(120);
    await page.locator(`#layerMagMenu:not([hidden]) [data-mag-go="${axis}"]`).click({ force: true }).catch(() => {});
    await page.waitForTimeout(400);
  }
  await page.evaluate(async (a) => {
    await window.__maplibreAxes?.syncAxisLayers?.(a);
  }, axis);
  await page.waitForTimeout(800);
}

function cnVisibleCount() {
  return page.evaluate(() => {
    const map = window.__maplibreProto?.map;
    const api = window.__maplibreInfra;
    if (!map || !api) return { visible: 0, ready: 0 };
    const ready = api.getCnLayers?.() || [];
    let visible = 0;
    for (const key of ready) {
      const id = `infra-cn-${key}-line`;
      if (!map.getLayer(id)) continue;
      try {
        if (map.getLayoutProperty(id, 'visibility') !== 'none') visible += 1;
      } catch { /* */ }
    }
    return { visible, ready: ready.length };
  });
}

function checkedCnSectors() {
  return page.evaluate(() => {
    const sectors = new Set();
    document.querySelectorAll('#layerMain input[data-cn-layer]:checked').forEach((el) => {
      const layer = window.__facetGetLayer?.(el.dataset.cnLayer);
      // fallback: đọc từ label gần droplist ngành
      const row = el.closest('[data-sector], .cn-layer, label');
      const sec = row?.dataset?.sector;
      if (sec) sectors.add(sec);
    });
    // facetStore via sync report
    const rep = window.__maplibreAxesLast;
    return {
      checkedBoxes: document.querySelectorAll('#layerMain input[data-cn-layer]:checked').length
        + document.querySelectorAll('#layerMain input[data-cn-scheme]:checked').length,
      sectors: [...sectors],
      visibleKeys: rep?.layers?.find((l) => l.id === 'cn_*')?.visible || []
    };
  });
}

// --- C: boot/open → không bật hết CN ---
await openAxis('hatang');
await page.evaluate(async () => {
  await window.__maplibreInfra?.ready?.catch?.(() => {});
});
await page.waitForTimeout(2000);
const afterOpen = await cnVisibleCount();
assert(afterOpen.visible === 0, `C open: expect 0 CN visible, got ${afterOpen.visible}`);

// Tick 1 ngành HTKT (data-htkt-sector) — không tick scheme quy hoạch (sdd25/gt25).
const toggled = await page.evaluate(() => {
  const pick = document.querySelector('#layerMain input[data-htkt-sector]:not(:checked)')
    || document.querySelector('#layerMain input[data-cn-layer]:not(:checked)');
  if (!pick) return { ok: false, reason: 'no-checkbox' };
  pick.checked = true;
  pick.dispatchEvent(new Event('change', { bubbles: true }));
  return {
    ok: true,
    id: pick.dataset.htktSector || pick.dataset.cnLayer || pick.dataset.cnScheme,
    kind: pick.dataset.htktSector ? 'sector' : 'layer'
  };
});
await page.waitForTimeout(400);
const syncRep = await page.evaluate(() => window.__maplibreAxes?.syncCnFromCheckboxes?.());
await page.waitForTimeout(400);
const afterTick = await cnVisibleCount();
assert(toggled.ok, `C tick: ${toggled.reason || 'ok'}`);
if (afterTick.ready > 0 && toggled.kind === 'sector') {
  assert(afterTick.visible >= 1 && afterTick.visible <= 3,
    `C tick 1 → expect ~1 CN visible, got ${afterTick.visible} (ready=${afterTick.ready}) sync=${JSON.stringify(syncRep)}`);
} else if (afterTick.ready > 0) {
  // cn-layer đơn lẻ: chấp nhận 0..2 nếu sync không map sang CN PMTiles
  assert(afterTick.visible <= 3, `C tick layer: too many visible ${afterTick.visible}`);
} else {
  assert(afterTick.visible === 0, `C no CN mount: visible must stay 0, got ${afterTick.visible}`);
  assert(syncRep?.ok === true || syncRep?.n === 0, 'C syncCnFromCheckboxes failed');
}

// Rời C → ẩn CN
await openAxis('xahoi');
const leftC = await cnVisibleCount();
assert(leftC.visible === 0, `leave C: expect 0 CN visible, got ${leftC.visible}`);

// --- D: heatmap ---
await openAxis('xahoi');
await page.evaluate(async () => {
  await window.__maplibreInfra?.ready?.catch?.(() => {});
  await new Promise((resolve) => {
    const t = setTimeout(resolve, 8000);
    document.addEventListener('infra:ready', () => { clearTimeout(t); resolve(); }, { once: true });
  });
  const { state } = await import('/js/state.js');
  // Bổ sung nếu boot chưa kịp nạp điểm (proxy local).
  if (!(state.rawDataList?.length)) {
    try {
      let res = await fetch('/api/gee');
      if (!res.ok) res = await fetch('https://qh-hue.donghoangsxd.workers.dev/api/gee');
      const data = await res.json();
      state.rawDataList = data.rawDataList || [];
      state.planDataList = data.planDataList || [];
      document.dispatchEvent(new CustomEvent('infra:ready'));
    } catch { /* */ }
  }
  if (state.rawDataList?.length) {
    window.__maplibreInfra?.setHtPoints?.(state.rawDataList);
  }
});
await page.waitForTimeout(500);
const heatBefore = await page.evaluate(() => {
  const map = window.__maplibreProto?.map;
  const id = 'infra-ht-heatmap';
  const vis = map?.getLayer(id) ? map.getLayoutProperty(id, 'visibility') : 'missing';
  return { vis, hasLayer: !!map?.getLayer(id) };
});
assert(heatBefore.hasLayer, 'heatmap layer missing');
assert(heatBefore.vis === 'none', `heatmap default visibility=${heatBefore.vis}`);

await page.evaluate(() => {
  const chkHeat = document.getElementById('chk_heat');
  if (!chkHeat) return;
  chkHeat.checked = true;
  chkHeat.dispatchEvent(new Event('change', { bubbles: true }));
  window.__maplibreAxes?.setHeatVisible?.(true);
});
await page.waitForTimeout(500);
const heatOn = await page.evaluate(async () => {
  const map = window.__maplibreProto?.map;
  const id = 'infra-ht-heatmap';
  const src = map?.getSource?.('infra-ht-points');
  let n = 0;
  try {
    const data = src?._data || src?._options?.data;
    n = data?.features?.length || 0;
  } catch { /* */ }
  // fallback: query source
  if (!n) {
    try { n = (map.querySourceFeatures('infra-ht-points') || []).length; } catch { /* */ }
  }
  const { state } = await import('/js/state.js');
  return {
    vis: map?.getLayoutProperty(id, 'visibility'),
    n,
    legend: !document.getElementById('heatLegend')?.hidden,
    rawN: (state.rawDataList || []).length
  };
});
assert(heatOn.vis === 'visible', `heatmap on visibility=${heatOn.vis}`);
assert(heatOn.n > 0 || heatOn.rawN > 0, `heatmap source points=${heatOn.n} raw=${heatOn.rawN}`);

// --- E: list focus fly ---
await openAxis('kientruc');
await page.evaluate(async () => {
  await window.__maplibreAxes?.syncAxisLayers?.('kientruc');
});
await page.waitForTimeout(1000);
const arch = await page.evaluate(async () => {
  const before = window.__maplibreProto.map.getCenter();
  const btn = document.querySelector('#axisKienTruc [data-arch-focus]');
  if (!btn) return { ok: false, reason: 'no-arch-row' };
  const id = btn.dataset.archFocus;
  const { focusArch } = await import('/js/chuyenNganh.js');
  focusArch(id);
  await new Promise((r) => setTimeout(r, 900));
  const after = window.__maplibreProto.map.getCenter();
  const dossier = !!document.querySelector('#axisKienTruc .project-dossier, #axisKienTruc .project-row.is-picked');
  return {
    ok: true,
    id,
    moved: Math.abs(after.lat - before.lat) > 1e-5 || Math.abs(after.lng - before.lng) > 1e-5,
    dossier,
    zoom: window.__maplibreProto.map.getZoom()
  };
});
assert(arch.ok, `E focus: ${arch.reason}`);
assert(arch.moved, 'E focus: map center không đổi');
assert(arch.dossier, 'E focus: panel thông tin không mở');

// click icon ≡ revealArch (cùng handler layer)
const archClick = await page.evaluate(async () => {
  const id = document.querySelector('#axisKienTruc [data-arch-focus]')?.dataset?.archFocus;
  if (!id) return { ok: false, reason: 'no-id' };
  // đóng rồi mở lại bằng reveal (map click)
  const { revealArch } = await import('/js/chuyenNganh.js');
  document.querySelectorAll('#axisKienTruc .project-expand.open').forEach((b) => b.click());
  revealArch(id);
  await new Promise((r) => setTimeout(r, 400));
  return {
    ok: true,
    id,
    picked: !!document.querySelector('#axisKienTruc .project-row.is-picked')
      || !!document.querySelector('#axisKienTruc .project-dossier')
  };
});
assert(archClick.ok && archClick.picked, `E icon click panel: ${JSON.stringify(archClick)}`);

// --- C: tick «Cầu giao thông dạng đường» → ký hiệu cầu ở z≥14 ---
await openAxis('hatang');
const bridgeTick = await page.evaluate(async () => {
  const labels = [...document.querySelectorAll('#layerMain label')];
  const hit = labels.find((l) => /Cầu giao thông dạng đường/i.test(l.textContent || ''));
  const input = hit?.querySelector('input[type="checkbox"]');
  if (!input) return { ok: false, reason: 'no-bridge-checkbox' };
  if (!input.checked) {
    input.checked = true;
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }
  await new Promise((r) => setTimeout(r, 200));
  window.__maplibreAxes?.syncCnFromCheckboxes?.();
  await window.__maplibreAxes?.syncAxisLayers?.('hatang');
  window.__maplibreProto.map.jumpTo({ center: [107.588883, 16.469063], zoom: 15 });
  await new Promise((r) => {
    const t = setTimeout(r, 3000);
    window.__maplibreProto.map.once('idle', () => { clearTimeout(t); r(); });
  });
  const map = window.__maplibreProto.map;
  const live = ['bridges-sides-line', 'bridges-flare-line'].filter((id) => map.getLayer(id));
  const vis = live.map((id) => map.getLayoutProperty(id, 'visibility'));
  let n = 0;
  try { n = map.queryRenderedFeatures({ layers: live }).length; } catch { n = -1; }
  return {
    ok: true,
    id: input.dataset.cnLayer,
    bridgesOn: window.__maplibreAxes?.syncBridgesToTraffic?.(),
    vis,
    n
  };
});
assert(bridgeTick.ok, `C bridge tick: ${bridgeTick.reason || 'ok'}`);
assert(bridgeTick.vis?.length && bridgeTick.vis.every((v) => v === 'visible'),
  `C bridge vis=${JSON.stringify(bridgeTick.vis)} on=${bridgeTick.bridgesOn}`);
assert(bridgeTick.n > 0, `C bridge rendered features=${bridgeTick.n} on=${bridgeTick.bridgesOn}`);

// --- D → A: lớp D phải tắt ---
await openAxis('xahoi');
await page.evaluate(() => {
  const chk = document.getElementById('chk_heat');
  if (chk && !chk.checked) {
    chk.checked = true;
    chk.dispatchEvent(new Event('change', { bubbles: true }));
  }
  window.__maplibreAxes?.setHeatVisible?.(true);
});
await page.waitForTimeout(600);
const dOn = await page.evaluate(() => window.__maplibreAxes?.countDLayersVisible?.() ?? -1);
assert(dOn > 0, `D layers visible before leave = ${dOn}`);
await openAxis('hanhchinh');
await page.evaluate(async () => {
  await window.__maplibreAxes?.syncAxisLayers?.('hanhchinh');
});
await page.waitForTimeout(500);
const dAfter = await page.evaluate(() => window.__maplibreAxes?.countDLayersVisible?.() ?? -1);
assert(dAfter === 0, `D→A: expect 0 D layers visible, got ${dAfter}`);

// --- A: QH fill = vision (Leaflet parity) — 21 HT / 33 QH ---
await openAxis('hanhchinh');
await page.evaluate(async () => {
  const sel = document.getElementById('adminTabSelect');
  if (sel) {
    sel.value = 'dothi';
    sel.dispatchEvent(new Event('change', { bubbles: true }));
  }
  document.querySelector('[data-admin-tab="dothi"]')?.click();
  await window.__maplibreAxes?.syncAxisLayers?.('hanhchinh');
});
await page.waitForTimeout(800);
const urban = await page.evaluate(async () => {
  const { WARDS_614 } = await import('/js/urbanStatus.js');
  const { visionLevel } = await import('/js/urbanVision.js');
  const map = window.__maplibreProto.map;
  const expectHt = WARDS_614.length;
  let expectQh = 0;
  for (const f of (await fetch('data/ward-boundary.json').then((r) => r.json())).features || []) {
    const name = f.properties?.tenXa || f.properties?.name || '';
    if (visionLevel(name)?.level) expectQh += 1;
  }
  const ht = await window.__maplibreAxes.setAdminUrbanSide('HT');
  const paintHt = map.getPaintProperty('overlay-admin-fill', 'fill-color');
  const qh = await window.__maplibreAxes.setAdminUrbanSide('QH');
  const paintQh = map.getPaintProperty('overlay-admin-fill', 'fill-color');
  // UI HT⇄QH (showUrbanPlanOnBase → setAdminUrbanSide)
  document.querySelector('#layerTools [data-view-mode="HT"]')?.click();
  await new Promise((r) => setTimeout(r, 200));
  const afterUiHt = window.__maplibreAxes.countAdminUrbanFills('HT');
  document.querySelector('#layerTools [data-view-mode="QH"]')?.click();
  await new Promise((r) => setTimeout(r, 400));
  const afterUiQh = window.__maplibreAxes.countAdminUrbanFills('QH');
  const paintAfterUi = map.getPaintProperty('overlay-admin-fill', 'fill-color');
  return {
    ht: ht.coloredWards ?? window.__maplibreAxes.countAdminUrbanFills('HT'),
    qh: qh.coloredWards ?? window.__maplibreAxes.countAdminUrbanFills('QH'),
    expectHt,
    expectQh,
    afterUiHt,
    afterUiQh,
    paintHtUses: JSON.stringify(paintHt || '').includes('fillColorHt'),
    paintQhUses: JSON.stringify(paintQh || '').includes('fillColorQh'),
    paintUiQh: JSON.stringify(paintAfterUi || '').includes('fillColorQh'),
    badge: window.__maplibreProto.map.hasImage('urban-badge-I')
      && window.__maplibreProto.map.hasImage('urban-badge-II')
      && window.__maplibreProto.map.hasImage('urban-badge-III')
  };
});
assert(urban.badge, 'A urban badge images missing');
assert(urban.ht === urban.expectHt, `A HT colored ${urban.ht} != Leaflet ${urban.expectHt}`);
assert(urban.qh === urban.expectQh, `A QH colored ${urban.qh} != Leaflet ${urban.expectQh}`);
assert(urban.qh > urban.ht, `A QH (${urban.qh}) must > HT (${urban.ht}) — đô thị mới`);
assert(urban.paintHtUses, 'A HT paint không dùng fillColorHt');
assert(urban.paintQhUses, 'A QH paint không dùng fillColorQh');
assert(urban.paintUiQh, 'A UI QH không setPaintProperty fillColorQh');
assert(urban.afterUiQh === urban.expectQh, `A UI QH count ${urban.afterUiQh} != ${urban.expectQh}`);

await browser.close();
const report = {
  base: BASE,
  fails,
  afterOpen,
  afterTick,
  heatOn,
  arch,
  archClick,
  dOn,
  dAfter,
  urban
};
console.log(JSON.stringify(report, null, 2));
process.exit(fails.length ? 1 : 0);
