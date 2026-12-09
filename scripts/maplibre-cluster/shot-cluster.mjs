#!/usr/bin/env node
/**
 * Chụp cặp Leaflet ↔ MapLibre pie cụm trục D.
 * MapLibre zoom = Leaflet − 1; đóng Giới thiệu; crop phóng to.
 * Ẩn #mapPlan (pie ghost QH); cùng checkbox; log bảng đếm theo nhóm.
 *
 *   node scripts/maplibre-cluster/shot-cluster.mjs --base=http://127.0.0.1:8795
 */
import { createRequire } from 'node:module';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '../..');
const require = createRequire(import.meta.url);

function arg(name, fallback = '') {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : fallback;
}

const BASE = (arg('base') || process.env.PARITY_BASE_URL || 'http://127.0.0.1:8795').replace(/\/$/, '');
const OUT = arg('out') || path.join(root, 'docs/screenshots/maplibre-cluster');
const ONLY_ENGINE = (arg('engine') || '').toLowerCase(); // leaflet | maplibre | ''
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const SAMPLE_WARDS = ['Phường Phú Xuân', 'Phường Kim Long', 'Phường An Cựu'];

const FRAMES = [
  { name: 'city-pie', lat: 16.4637, lng: 107.5905, leafletZ: 10, maplibreZ: 9, expectMode: 'pie' },
  { name: 'ward-pie', lat: 16.4637, lng: 107.5905, leafletZ: 12, maplibreZ: 11, expectMode: 'pie' },
  { name: 'icons', lat: 16.4637, lng: 107.5905, leafletZ: 16, maplibreZ: 15, expectMode: 'icon' }
];

async function loadPw() {
  const candidates = [
    path.join(root, 'node_modules/playwright-core'),
    path.join(root, '../QH-Hue/node_modules/playwright-core'),
    path.join(root, '../QH-Hue-wt-labels-b-1c25/node_modules/playwright-core'),
    'D:/QH-Hue-maplibre-step1/node_modules/playwright-core',
    'playwright-core'
  ];
  let last;
  for (const c of candidates) {
    try { return require(c); } catch (err) { last = err; }
  }
  throw last || new Error('playwright-core missing');
}

async function closeIntro(page) {
  await page.evaluate(() => {
    document.getElementById('overviewPanel')?.setAttribute('hidden', '');
    try { localStorage.setItem('qhhue_intro_off', '1'); } catch { /* */ }
    document.getElementById('introOverlay')?.remove();
    document.body.classList.remove('intro-open', 'overview-open');
  });
}

/** Pie ghost trên #mapPlan từng làm crop page.screenshot hiện 5992 trong khi #map là 2149. */
async function hideMapPlan(page) {
  await page.evaluate(() => {
    const pm = document.getElementById('mapPlan');
    if (!pm) return;
    pm.style.opacity = '0';
    pm.style.pointerEvents = 'none';
    pm.setAttribute('aria-hidden', 'true');
    // Gỡ pie trên mapPlan nếu còn.
    pm.querySelectorAll('.ward-pie-icon, .city-pie-icon').forEach((el) => el.remove());
  });
}

async function enableHtGroups(page) {
  await page.evaluate(() => {
    for (const k of ['c1', 'c2', 'c3', 'c4', 'c5', 'c6', 'c7', 'c8', 'c9']) {
      const el = document.getElementById(`chk_${k}`);
      if (el && !el.checked) {
        el.checked = true;
        el.dispatchEvent(new Event('change', { bubbles: true }));
      }
    }
    // Tắt nhóm ngoài bộ 9 để hai engine cùng trạng thái.
    for (const k of ['c10', 'c11', 'c12', 'c13', 'c14']) {
      const el = document.getElementById(`chk_${k}`);
      if (el?.checked) {
        el.checked = false;
        el.dispatchEvent(new Event('change', { bubbles: true }));
      }
    }
  });
}

async function syncSharedLayers(page, engine) {
  await page.evaluate(async (engine) => {
    const bound = document.getElementById('chk_bound');
    if (bound && !bound.checked) {
      bound.checked = true;
      bound.dispatchEvent(new Event('change', { bubbles: true }));
    }
    // Trục D: không bật lô QH — Leaflet không tô QHPK khi đang HTXH; MapLibre từng lệch.
    document.body.classList.remove('plan-on');
    if (engine === 'maplibre') {
      try {
        const info = window.__maplibreProto?.paintInfo;
        info?.setPlanVisible?.('qhpk_2000', false);
        info?.setPlanVisible?.('qhc_10000', false);
        info?.setPlanVisible?.('qhct_500', false);
      } catch { /* */ }
      try {
        if (window.__maplibreProto?.map?.getLayer?.('overlay-admin-line')) {
          window.__maplibreProto.map.setLayoutProperty('overlay-admin-line', 'visibility', 'visible');
        }
      } catch { /* */ }
    }
  }, engine);
}

/** Thu panel trục (body.right-collapsed) + đóng Giới thiệu — crop ward-pie không bị che. */
async function collapseSidePanels(page) {
  await page.evaluate(() => {
    document.body.classList.add('right-collapsed');
    document.getElementById('overviewPanel')?.setAttribute('hidden', '');
    document.getElementById('introOverlay')?.remove();
    document.body.classList.remove('intro-open', 'overview-open');
    try { localStorage.setItem('qhhue_intro_off', '1'); } catch { /* */ }
    // Cột sáu nút trục khi panel thu vẫn che mép trái crop — ẩn khi chụp.
    const dock = document.getElementById('axisDock');
    if (dock) {
      dock.style.visibility = 'hidden';
      dock.style.pointerEvents = 'none';
    }
    const mag = document.getElementById('layerMag');
    if (mag) mag.style.visibility = 'hidden';
  });
}

async function openXahoi(page, engine) {
  await page.evaluate(() => {
    document.body.classList.remove('right-collapsed');
    const panel = document.getElementById('layerPanel') || document.getElementById('leftPanel');
    if (panel) {
      panel.hidden = false;
      panel.classList.remove('is-collapsed', 'collapsed');
    }
  });
  for (let i = 0; i < 5; i++) {
    const on = await page.evaluate(() => document.getElementById('layerMain')?.dataset?.active === 'xahoi');
    if (on) break;
    await page.locator('#layerMagTrack .is-current').click({ force: true }).catch(() => {});
    await page.waitForTimeout(200);
    await page.locator('#layerMagMenu [data-mag-go="xahoi"]').click({ force: true }).catch(() => {});
    await page.waitForTimeout(350);
    await page.evaluate(() => {
      document.dispatchEvent(new CustomEvent('qh:axis-tab', {
        detail: { id: 'xahoi', openPanel: true, keepCamera: true }
      }));
    });
    await page.waitForTimeout(400);
  }

  await enableHtGroups(page);
  await hideMapPlan(page);

  if (engine === 'maplibre') {
    await page.evaluate(async () => {
      try { await window.__maplibreAxes?.syncAxisLayers?.('xahoi'); } catch { /* */ }
    });
    for (let i = 0; i < 45; i++) {
      const n = await page.evaluate(async () => {
        try {
          const { state } = await import('./js/state.js');
          return (state.rawDataList || []).length;
        } catch { return 0; }
      });
      if (n > 100) break;
      await page.waitForTimeout(1000);
    }
    await page.evaluate(async () => {
      const { state } = await import('./js/state.js');
      const list = state.rawDataList || [];
      if (list.length) {
        window.__maplibreInfra?.setHtPoints?.(list);
        window.__maplibreHtPie?.setPoints?.(list);
      }
      window.__maplibreAxes?.applyHtPointFilter?.();
      window.__maplibreHtPie?.refresh?.();
    }).catch(() => {});
    await page.waitForTimeout(800);
  } else {
    await page.evaluate(async () => {
      try {
        const { state, bumpDataVersion, layerType, ICON_GROUP_KEYS } = await import('./js/state.js');
        const me = await import('./js/mapEngine.js');
        const { applyTouchGroups, setTouchAlias } = await import('./js/touchGroups.js');
        let res = await fetch('/api/gee').catch(() => null);
        if (!res?.ok) res = await fetch('https://qh-hue.donghoangsxd.workers.dev/api/gee');
        if (!res?.ok) throw new Error(`gee ${res?.status}`);
        const data = await res.json();
        let groups = [];
        try {
          const gRes = await fetch('data/infra-touch-groups.json');
          if (gRes.ok) {
            const gData = await gRes.json();
            groups = Array.isArray(gData.groups) ? gData.groups : [];
          }
        } catch { /* */ }
        setTouchAlias(groups);
        state.rawDataList = applyTouchGroups(data.rawDataList || [], groups);
        state.planDataList = applyTouchGroups(data.planDataList || [], groups);
        bumpDataVersion();
        if (!(state.wardLabelsList || []).some((w) => w.geometry)) {
          await me.loadBoundaryLayer?.();
        }
        me.renderGroupedPoints?.();
        // Log đối chiếu theo nhóm (cùng checkbox).
        const active = new Set();
        for (const [type, key] of Object.entries(ICON_GROUP_KEYS)) {
          if (document.getElementById(`chk_${key}`)?.checked) active.add(type);
        }
        const byType = {};
        let total = 0;
        for (const p of state.rawDataList || []) {
          const t = layerType(p) || p.type || '';
          if (!active.has(t)) continue;
          const name = me.wardNameAt(+p.lat, +p.lng);
          if (!name) continue;
          byType[t] = (byType[t] || 0) + 1;
          total += 1;
        }
        console.log('[shot-cluster leaflet census]', JSON.stringify({ total, byType }));
      } catch (err) {
        console.warn('leaflet infra', err);
      }
    });
    await page.waitForTimeout(2500);
  }

  await syncSharedLayers(page, engine);
  await enableHtGroups(page);
  await hideMapPlan(page);
  await collapseSidePanels(page);
  await page.waitForTimeout(400);
}

async function readCensus(page, engine) {
  return page.evaluate(async (engine) => {
    const { state, layerType, ICON_GROUP_KEYS } = await import('./js/state.js');
    const { wardNameAt } = await import('./js/mapEngine.js');
    const active = new Set();
    for (const [type, key] of Object.entries(ICON_GROUP_KEYS)) {
      if (document.getElementById(`chk_${key}`)?.checked) active.add(type);
    }
    const byType = {};
    const byWard = {};
    let total = 0;
    for (const p of state.rawDataList || []) {
      const t = layerType(p) || p.type || '';
      if (!active.has(t)) continue;
      const lat = +p.lat || +p.Latitude;
      const lng = +p.lng || +p.Longitude;
      const name = wardNameAt(lat, lng);
      if (!name) continue;
      byType[t] = (byType[t] || 0) + 1;
      byWard[name] = (byWard[name] || 0) + 1;
      total += 1;
    }
    let renderedCity = null;
    let renderedWards = {};
    if (engine === 'maplibre') {
      const census = window.__maplibreHtPie?.getCensus?.() || window.__maplibreHtPie?.computeCensus?.();
      renderedCity = census?.total ?? null;
      renderedWards = Object.fromEntries(
        Object.entries(census?.byWard || {}).map(([k, v]) => [k, v.total])
      );
    } else {
      const cityEl = document.querySelector('#map .city-pie-icon .ward-pie span, #map .ward-pie-icon.city-pie-icon .ward-pie span');
      renderedCity = cityEl ? Number(cityEl.textContent.trim()) : null;
      document.querySelectorAll('#map .ward-pie-icon:not(.city-pie-icon)').forEach((el) => {
        const name = el.querySelector('.ward-pie-name')?.textContent?.trim();
        const n = Number(el.querySelector('.ward-pie span')?.textContent?.trim());
        if (name && Number.isFinite(n)) renderedWards[name] = n;
      });
    }
    return {
      engine,
      listLen: (state.rawDataList || []).length,
      active: [...active].sort(),
      expected: { total, byType, byWard },
      rendered: { city: renderedCity, wards: renderedWards },
      mode: engine === 'maplibre'
        ? (window.__maplibreHtPie?.getMode?.() || null)
        : (document.getElementById('map')?.classList.contains('ward-pie-mode') ? 'pie' : 'icon')
    };
  }, engine);
}

async function setFrame(page, engine, frame) {
  const z = engine === 'maplibre' ? frame.maplibreZ : frame.leafletZ;
  for (let attempt = 0; attempt < 4; attempt++) {
    await hideMapPlan(page);
    const got = await page.evaluate(({ lat, lng, z, engine }) => {
      if (engine === 'maplibre') {
        const map = window.__maplibreProto?.map;
        try { map?.jumpTo?.({ center: [lng, lat], zoom: z, pitch: 0 }); } catch { /* */ }
        try { window.__maplibreHtPie?.refresh?.(); } catch { /* */ }
        const c = map?.getCenter?.();
        return {
          zoom: map?.getZoom?.(),
          lat: c?.lat,
          lng: c?.lng,
          mode: window.__maplibreHtPie?.getMode?.() || null,
          axis: document.getElementById('layerMain')?.dataset?.active || null
        };
      }
      const m = window.__qhParityMap;
      try { m?.setView?.([lat, lng], z, { animate: false }); } catch { /* */ }
      try { m?.fire?.('zoomend'); m?.fire?.('moveend'); } catch { /* */ }
      const c = m?.getCenter?.();
      return {
        zoom: m?.getZoom?.(),
        lat: c?.lat,
        lng: c?.lng,
        mode: document.getElementById('map')?.classList.contains('ward-pie-mode') ? 'pie' : 'icon',
        axis: document.getElementById('layerMain')?.dataset?.active || null
      };
    }, { ...frame, z, engine });
    await page.waitForTimeout(700);
    if (engine === 'maplibre') {
      await page.evaluate(async () => {
        const map = window.__maplibreProto?.map;
        if (!map) return;
        window.__maplibreHtPie?.refresh?.();
        await new Promise((r) => {
          const t = setTimeout(r, 2500);
          map.once('idle', () => { clearTimeout(t); r(); });
        });
      }).catch(() => {});
    }
    const check = await page.evaluate((engine) => {
      if (engine === 'maplibre') {
        const map = window.__maplibreProto?.map;
        return {
          zoom: map?.getZoom?.(),
          mode: window.__maplibreHtPie?.getMode?.() || null,
          axis: document.getElementById('layerMain')?.dataset?.active || null
        };
      }
      const m = window.__qhParityMap;
      return {
        zoom: m?.getZoom?.(),
        mode: document.getElementById('map')?.classList.contains('ward-pie-mode') ? 'pie' : 'icon',
        axis: document.getElementById('layerMain')?.dataset?.active || null
      };
    }, engine);
    const zoomOk = Math.abs((check.zoom || 0) - z) < 0.35;
    const modeOk = !frame.expectMode || check.mode === frame.expectMode;
    const axisOk = check.axis === 'xahoi';
    if (zoomOk && modeOk && axisOk) return { ...got, ...check, ok: true };
    if (!axisOk) await openXahoi(page, engine);
  }
  return { ok: false };
}

/** Crop quanh pie (MapLibre project / Leaflet DOM) — không crop tâm camera (pie TP lệch CITY_CENTER). */
async function cropAroundPie(page, engine, outPath, size = 420) {
  const box = await page.locator('#map').boundingBox();
  if (!box) return false;
  const w = Math.min(size, box.width);
  const h = Math.min(size, box.height);
  let cx = box.x + box.width / 2;
  let cy = box.y + box.height / 2;
  const pt = await page.evaluate((engine) => {
    if (engine === 'maplibre') {
      const map = window.__maplibreProto?.map;
      if (!map) return null;
      let feats = [];
      try { feats = map.queryRenderedFeatures({ layers: ['infra-ht-pie'] }) || []; } catch { /* */ }
      const f = feats.find((x) => x.properties?.city === true || x.properties?.city === 'true') || feats[0];
      if (!f?.geometry?.coordinates) return null;
      const [lng, lat] = f.geometry.coordinates;
      const p = map.project([lng, lat]);
      return { x: p.x, y: p.y };
    }
    const el = document.querySelector('#map .city-pie-icon, #map .ward-pie-icon');
    if (!el) return null;
    const r = el.getBoundingClientRect();
    const mapBox = document.getElementById('map')?.getBoundingClientRect();
    if (!mapBox) return null;
    return { x: r.left + r.width / 2 - mapBox.left, y: r.top + r.height / 2 - mapBox.top };
  }, engine);
  if (pt && Number.isFinite(pt.x) && Number.isFinite(pt.y)) {
    cx = box.x + pt.x;
    cy = box.y + pt.y;
  }
  const left = Math.max(box.x, Math.min(box.x + box.width - w, cx - w / 2));
  const top = Math.max(box.y, Math.min(box.y + box.height - h, cy - h / 2));
  await page.screenshot({
    path: outPath,
    type: 'png',
    clip: { x: left, y: top, width: w, height: h }
  });
  return true;
}

async function openPage(browser, engine) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, userAgent: UA });
  const q = engine === 'maplibre' ? 'engine=maplibre' : '';
  await page.goto(`${BASE}/?${q}${q ? '&' : ''}_=${Date.now()}`, {
    waitUntil: 'domcontentloaded',
    timeout: 120000
  });
  await closeIntro(page);
  if (engine === 'maplibre') {
    await page.waitForFunction(() => !!window.__maplibreProto?.map, { timeout: 120000 });
    try {
      await page.evaluate(async () => {
        await window.__maplibreInfra?.iconsReady;
        await window.__maplibreInfra?.ready;
      });
    } catch { /* */ }
  } else {
    await page.waitForTimeout(2800);
    await page.evaluate(async () => {
      try {
        const { map } = await import('./js/mapEngine.js');
        window.__qhParityMap = map;
      } catch { /* */ }
    });
  }
  await closeIntro(page);
  await hideMapPlan(page);
  return page;
}

async function main() {
  await mkdir(OUT, { recursive: true });
  const pw = await loadPw();
  const browser = await pw.chromium.launch({
    headless: true,
    executablePath: process.env.CHROME_PATH || undefined,
    args: ['--use-gl=angle', '--ignore-gpu-blocklist']
  });
  const report = { base: BASE, frames: [], census: {}, at: new Date().toISOString() };

  for (const engine of ['leaflet', 'maplibre']) {
    if (ONLY_ENGINE && ONLY_ENGINE !== engine) continue;
    const page = await browser.newPage ? null : null;
    void page;
    const p = await openPage(browser, engine);
    await openXahoi(p, engine);
    for (const frame of FRAMES) {
      await openXahoi(p, engine);
      const got = await setFrame(p, engine, frame);
      await hideMapPlan(p);
      await p.waitForTimeout(500);
      if (frame.name === 'city-pie' || frame.name === 'ward-pie') {
        const census = await readCensus(p, engine);
        report.census[`${engine}-${frame.name}`] = census;
        console.log('census', engine, frame.name, {
          expected: census.expected.total,
          rendered: census.rendered.city,
          byType: census.expected.byType,
          wards: Object.fromEntries(SAMPLE_WARDS.map((w) => [w, {
            expected: census.expected.byWard[w] || 0,
            rendered: census.rendered.wards[w] || 0
          }]))
        });
      }
      // Chốt pie/icon trước khi chụp (tránh syncAxisLayers ép lại icon).
      if (engine === 'maplibre') {
        await p.evaluate(() => {
          window.__maplibreHtPie?.refresh?.();
        }).catch(() => {});
        await p.waitForTimeout(400);
      }
      await collapseSidePanels(p);
      await hideMapPlan(p);
      await p.waitForTimeout(300);
      const file = path.join(OUT, `${engine}-${frame.name}.png`);
      await p.locator('#map').screenshot({ path: file, type: 'png' });
      const crop = path.join(OUT, `${engine}-${frame.name}-crop.png`);
      await cropAroundPie(p, engine, crop).catch(() => {});
      report.frames.push({
        engine,
        name: frame.name,
        targetZ: engine === 'maplibre' ? frame.maplibreZ : frame.leafletZ,
        got
      });
      console.log(engine, frame.name, got);
    }
    try { await p.close(); } catch { /* playwright-core unlink race */ }
  }

  // Khớp số giữa hai engine (city + 3 phường) — lệch 0.
  const leaf = report.census['leaflet-city-pie'];
  const ml = report.census['maplibre-city-pie'];
  const diffs = [];
  if (leaf && ml) {
    if (leaf.expected.total !== ml.expected.total) {
      diffs.push(`city expected L=${leaf.expected.total} ML=${ml.expected.total}`);
    }
    if (leaf.rendered.city !== ml.rendered.city) {
      diffs.push(`city rendered L=${leaf.rendered.city} ML=${ml.rendered.city}`);
    }
    for (const t of new Set([...Object.keys(leaf.expected.byType), ...Object.keys(ml.expected.byType)])) {
      const a = leaf.expected.byType[t] || 0;
      const b = ml.expected.byType[t] || 0;
      if (a !== b) diffs.push(`type ${t}: L=${a} ML=${b}`);
    }
    for (const w of SAMPLE_WARDS) {
      const a = leaf.expected.byWard[w] || 0;
      const b = ml.expected.byWard[w] || 0;
      if (a !== b) diffs.push(`ward ${w}: L=${a} ML=${b}`);
    }
  } else {
    diffs.push('thiếu census city-pie');
  }
  report.countParity = { ok: diffs.length === 0, diffs };
  console.log('countParity', report.countParity);

  await writeFile(path.join(OUT, 'shot-report.json'), JSON.stringify(report, null, 2));
  await browser.close();
  console.log('wrote', path.join(OUT, 'shot-report.json'));
  if (diffs.length) process.exitCode = 1;
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
