#!/usr/bin/env node
/**
 * Chụp LF|ML 1440×900 cho bug trục A → docs/screenshots/axis-a-bugs/
 * Serve qua Wrangler /gcs để PMTiles render.
 *   node scripts/maplibre-axis-a/shot-axis-a-bugs.mjs --base=http://127.0.0.1:8787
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

const BASE = (arg('base') || 'http://127.0.0.1:8787').replace(/\/$/, '');
const OUT = arg('out') || path.join(root, 'docs/screenshots/axis-a-bugs');
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const HUE_BOUNDS = [[16.35, 107.45], [16.55, 107.70]];
/** Lõi loại I (Kinh thành + nội thị) — zoom đủ lớn để thấy ranh trắng. */
const HUE_CORE = [[16.445, 107.545], [16.490, 107.605]];
/** Toàn vùng đô thị quanh Huế — tô III nhẹ + badge nhiều đô thị. */
const III_NEAR = [[16.38, 107.42], [16.60, 107.72]];
const PAD = { top: 48, bottom: 48, left: 300, right: 56 };

async function loadPw() {
  try { return require(path.join(root, 'node_modules/playwright-core')); }
  catch { return require('playwright-core'); }
}

async function prep(page) {
  await page.evaluate(() => {
    try { localStorage.setItem('qhhue_intro_off', '1'); } catch { /* */ }
    document.getElementById('overviewPanel')?.setAttribute('hidden', '');
    document.getElementById('introOverlay')?.remove();
    document.body.classList.remove('intro-open', 'overview-open', 'right-collapsed', 'bottom-collapsed');
    document.getElementById('btnCloseOverview')?.click();
    document.getElementById('dataLoadNotice')?.remove();
  });
}

async function waitEngine(page, engine) {
  await page.waitForFunction((eng) => {
    if (eng === 'maplibre') {
      return !!window.__maplibreProto?.map && window.__qhMapEngine === 'maplibre';
    }
    return window.__qhMapEngine === 'leaflet' && typeof window.L !== 'undefined';
  }, engine, { timeout: 180000 });
  if (engine === 'maplibre') {
    await page.waitForFunction(() => !!window.__maplibreAxes?.paintUrbanOnMap, null, {
      timeout: 120000
    }).catch(() => {});
    await page.waitForTimeout(2000);
  } else {
    const deadline = Date.now() + 120000;
    while (Date.now() < deadline) {
      const ok = await page.evaluate(async () => {
        try {
          const { map } = await import('/js/mapEngine.js');
          return !!(map && typeof map.fitBounds === 'function');
        } catch { return false; }
      }).catch(() => false);
      if (ok) break;
      await page.waitForTimeout(500);
    }
    await page.waitForTimeout(1500);
  }
}

async function openAxisA(page, engine, tab = 'dothi') {
  await page.evaluate(async ({ eng, tab }) => {
    document.body.classList.remove('right-collapsed', 'bottom-collapsed');
    document.dispatchEvent(new CustomEvent('qh:axis-tab', {
      detail: { id: 'hanhchinh', openPanel: true, keepCamera: true }
    }));
    await new Promise((r) => setTimeout(r, 700));
    const sel = document.getElementById('adminTabSelect');
    if (sel) {
      sel.value = tab;
      sel.dispatchEvent(new Event('change', { bubbles: true }));
    }
    document.querySelector(`[data-admin-tab="${tab}"]`)?.click();
    document.body.classList.toggle('dothi-browse', tab === 'dothi');
    document.body.classList.toggle('dvhc-browse', tab === 'dvhc');
    if (eng === 'maplibre' && window.__maplibreAxes?.paintUrbanOnMap) {
      const map = window.__maplibreProto?.map;
      const side = document.body.classList.contains('urban-plan-on-base') ? 'qh' : 'ht';
      await window.__maplibreAxes.paintUrbanOnMap(map, side);
      await window.__maplibreAxes.applyBaseBoundVisibility?.();
    }
  }, { eng: engine, tab });
  await page.waitForTimeout(1000);
}

async function setColumn(page, mode) {
  await page.evaluate((mode) => {
    const btn = document.getElementById(mode === 'QH' ? 'btnViewQH' : 'btnViewHT')
      || document.querySelector(`[data-view-column="${mode}"]`)
      || [...document.querySelectorAll('button, [role="button"]')]
        .find((el) => (mode === 'QH' ? /Quy hoạch|^QH$/i : /Hiện trạng|^HT$/i).test(el.textContent || ''));
    btn?.click();
    if (mode === 'QH') document.body.classList.add('urban-plan-on-base');
    else document.body.classList.remove('urban-plan-on-base');
  }, mode);
  await page.waitForTimeout(800);
  await page.evaluate(async (mode) => {
    if (window.__maplibreAxes?.setAdminUrbanSide) {
      await window.__maplibreAxes.setAdminUrbanSide(mode);
      await window.__maplibreAxes.applyBaseBoundVisibility?.();
    }
  }, mode);
}

async function fitSame(page, engine, bounds) {
  await page.evaluate(async ({ eng, bounds, PAD }) => {
    const sw = bounds[0];
    const ne = bounds[1];
    if (eng === 'maplibre') {
      window.__maplibreProto?.map?.fitBounds(
        [[sw[1], sw[0]], [ne[1], ne[0]]],
        { padding: PAD, duration: 0, essential: true }
      );
      return;
    }
    const { map } = await import('/js/mapEngine.js');
    if (map?.fitBounds && typeof L !== 'undefined') {
      map.fitBounds(L.latLngBounds(bounds), {
        animate: false,
        paddingTopLeft: [PAD.left, PAD.top],
        paddingBottomRight: [PAD.right, PAD.bottom]
      });
    }
  }, { eng: engine, bounds, PAD });
}

async function waitIdle(page, engine) {
  if (engine !== 'maplibre') {
    await page.waitForTimeout(1500);
    return;
  }
  await page.evaluate(async () => {
    const map = window.__maplibreProto?.map;
    if (!map) return;
    await new Promise((resolve) => {
      const t = setTimeout(resolve, 12000);
      const done = () => { clearTimeout(t); resolve(); };
      if (map.loaded() && !map.isMoving()) return done();
      map.once('idle', done);
    });
  });
  await page.waitForTimeout(400);
}

async function probeBigLot(page) {
  return page.evaluate(async () => {
    const map = window.__maplibreProto?.map;
    if (!map) return { ok: false, reason: 'no-map' };
    const zooms = [];
    for (const z of [9, 11, 13, 15, 16]) {
      map.jumpTo({ center: [107.58, 16.46], zoom: z });
      await new Promise((r) => {
        const t = setTimeout(r, 2500);
        map.once('idle', () => { clearTimeout(t); r(); });
      });
      const feats = map.queryRenderedFeatures(undefined, { layers: ['axis-urban-outline-line'] }) || [];
      const hue = feats.filter((f) => f.properties?.id === 'hue');
      zooms.push({
        z,
        hueOutline: hue.length,
        geomTypes: [...new Set(hue.map((f) => f.geometry?.type))]
      });
    }
    return { ok: true, zooms };
  });
}

async function withEngine(browser, engine, fn) {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    userAgent: UA,
    deviceScaleFactor: 1
  });
  const page = await context.newPage();
  await page.goto(`${BASE}/?engine=${engine}&intro=0`, {
    waitUntil: 'domcontentloaded',
    timeout: 180000
  });
  await prep(page);
  await waitEngine(page, engine);
  const out = await fn(page);
  await context.close();
  return out;
}

async function main() {
  await mkdir(OUT, { recursive: true });
  const pw = await loadPw();
  const browser = await pw.chromium.launch({
    headless: true,
    channel: process.env.PW_CHANNEL || 'chrome'
  });
  const report = { base: BASE, files: [], probe: null };

  try {
    // 1) Click → popup + phủ tím QHC/QHPK/QHCT (thu dock dưới để hiện thanh focus)
    for (const engine of ['maplibre', 'leaflet']) {
      await withEngine(browser, engine, async (page) => {
        await openAxisA(page, engine, 'dothi');
        await page.evaluate(() => {
          document.body.classList.add('bottom-collapsed');
          document.getElementById('btnToggleBottom')?.click?.();
          document.body.classList.add('bottom-collapsed');
        });
        await fitSame(page, engine, HUE_BOUNDS);
        await waitIdle(page, engine);
        await page.evaluate(async () => {
          const { selectAdminUrban } = await import('/js/adminMapPick.js');
          const { urbanStatusFeature } = await import('/js/urbanAreaLayer.js');
          const u = await urbanStatusFeature('sia');
          if (u) selectAdminUrban(u);
        });
        await page.waitForTimeout(2800);
        await waitIdle(page, engine);
        if (engine === 'maplibre') {
          const focusProbe = await page.evaluate(() => {
            const map = window.__maplibreProto?.map;
            if (!map) return { ok: false };
            const id = 'axis-urban-focus-areas-fill';
            const vis = map.getLayer(id)
              ? map.getLayoutProperty(id, 'visibility')
              : 'missing';
            const feats = map.getLayer(id)
              ? (map.querySourceFeatures('axis-urban-focus-areas') || [])
              : [];
            const fillOp = map.getLayer('overlay-admin-fill')
              ? map.getPaintProperty('overlay-admin-fill', 'fill-opacity')
              : null;
            return {
              ok: true,
              vis,
              n: feats.length,
              kinds: [...new Set(feats.map((f) => f.properties?.kind).filter(Boolean))],
              adminFillOp: fillOp,
              focused: map.getContainer()?.classList.contains('urban-focused')
            };
          });
          report.clickCoverageProbe = focusProbe;
        }
        const file = path.join(OUT, `click-coverage-${engine}.png`);
        await page.screenshot({ path: file, fullPage: false });
        report.files.push(file);
      });
    }

    // 2) Type I core HT + QH — zoom lõi đủ đầy khung
    for (const mode of ['HT', 'QH']) {
      for (const engine of ['maplibre', 'leaflet']) {
        await withEngine(browser, engine, async (page) => {
          await openAxisA(page, engine, 'dothi');
          await setColumn(page, mode);
          await openAxisA(page, engine, 'dothi');
          await fitSame(page, engine, HUE_CORE);
          await waitIdle(page, engine);
          // Bỏ chọn để thấy ranh trắng loại I (không cyan scope)
          await page.evaluate(async () => {
            try {
              const gp = await import('/js/generalPlanUi.js');
              gp.clearUrbanMapPick?.();
            } catch { /* */ }
            try {
              const { clearUrbanFocus } = await import('/js/urbanFocus.js');
              clearUrbanFocus?.();
            } catch { /* */ }
            try { window.__maplibreAxes?.clearUrbanScope?.(); } catch { /* */ }
          });
          await page.waitForTimeout(800);
          await waitIdle(page, engine);
          const file = path.join(OUT, `typeI-core-${mode.toLowerCase()}-${engine}.png`);
          await page.screenshot({ path: file, fullPage: false });
          report.files.push(file);
        });
      }
    }

    // 3) Type III next to other type III wards
    for (const engine of ['maplibre', 'leaflet']) {
      await withEngine(browser, engine, async (page) => {
        await openAxisA(page, engine, 'dothi');
        await fitSame(page, engine, III_NEAR);
        await waitIdle(page, engine);
        await page.evaluate(async () => {
          try {
            const gp = await import('/js/generalPlanUi.js');
            gp.clearUrbanMapPick?.();
          } catch { /* */ }
          try { window.__maplibreAxes?.clearUrbanScope?.(); } catch { /* */ }
        });
        const file = path.join(OUT, `typeIII-fill-${engine}.png`);
        await page.screenshot({ path: file, fullPage: false });
        report.files.push(file);
      });
    }

    // 4) ĐVHC tab vs Hệ thống đô thị tab
    for (const tab of ['dvhc', 'dothi']) {
      for (const engine of ['maplibre', 'leaflet']) {
        await withEngine(browser, engine, async (page) => {
          await openAxisA(page, engine, tab);
          await fitSame(page, engine, HUE_BOUNDS);
          await waitIdle(page, engine);
          const file = path.join(OUT, `tab-${tab}-${engine}.png`);
          await page.screenshot({ path: file, fullPage: false });
          report.files.push(file);
          if (engine === 'maplibre') {
            const vis = await page.evaluate(() => {
              const map = window.__maplibreProto?.map;
              const visOf = (id) => {
                try { return map?.getLayer(id) ? map.getLayoutProperty(id, 'visibility') : 'missing'; }
                catch { return 'err'; }
              };
              return {
                tab: document.getElementById('adminTabSelect')?.value,
                urbanChk: !!document.getElementById('chk_urban')?.checked,
                dvhcChk: !!document.getElementById('chk_dvhc')?.checked,
                adminFill: visOf('overlay-admin-fill'),
                urbanOutline: visOf('axis-urban-outline-line'),
                urbanCircle: visOf('axis-urban-circle'),
                urbanFill: visOf('axis-urban-areas-fill'),
                bottomPanel: !!document.getElementById('bottomPanel'),
                chart: !!document.getElementById('infraChart')
              };
            });
            report[`tabProbe-${tab}`] = vis;
          }
        });
      }
    }

    // Big-lot type I outline z9–16
    await withEngine(browser, 'maplibre', async (page) => {
      await openAxisA(page, 'maplibre', 'dothi');
      report.probe = await probeBigLot(page);
      for (const z of [9, 12, 16]) {
        await page.evaluate((z) => {
          window.__maplibreProto?.map?.jumpTo({ center: [107.58, 16.46], zoom: z });
        }, z);
        await waitIdle(page, 'maplibre');
        const file = path.join(OUT, `typeI-biglot-z${z}-maplibre.png`);
        await page.screenshot({ path: file, fullPage: false });
        report.files.push(file);
      }
    });

    await writeFile(path.join(OUT, 'report.json'), JSON.stringify(report, null, 2));
    console.log(JSON.stringify(report, null, 2));
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
