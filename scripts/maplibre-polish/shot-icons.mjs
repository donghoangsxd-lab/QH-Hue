#!/usr/bin/env node
/**
 * Chụp cặp Leaflet ↔ MapLibre (cùng khung; ML zoom = Leaflet − 1) cho icon điểm C/D/F.
 * Đóng Giới thiệu. Bật lớp điểm cần thiết trên panel.
 *
 *   node scripts/maplibre-polish/shot-icons.mjs --base=http://127.0.0.1:8787
 */
import { createRequire } from 'node:module';
import { mkdir, writeFile, copyFile, access } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { constants as fsConstants } from 'node:fs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '../..');
const require = createRequire(import.meta.url);

function arg(name, fallback = '') {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : fallback;
}

const BASE = (arg('base') || process.env.PARITY_BASE_URL || 'http://127.0.0.1:8787').replace(/\/$/, '');
const OUT = arg('out') || path.join(root, 'docs/screenshots/maplibre-polish');
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const FRAME_CITY = { lat: 16.4637, lng: 107.5905, leafletZ: 13, maplibreZ: 12 };
const FRAME_CLOSE = { lat: 16.4637, lng: 107.5905, leafletZ: 17, maplibreZ: 16 };

const SHOTS = [
  { axis: 'hatang', file: 'c-htkt', frame: FRAME_CITY, enableCn: true },
  { axis: 'xahoi', file: 'd-htxh', frame: FRAME_CITY, enableHt: true },
  { axis: 'xahoi', file: 'd-htxh-close', frame: FRAME_CLOSE, enableHt: true },
  { axis: 'dautu', file: 'f-dau-tu', frame: FRAME_CITY, enableInvestPins: true },
  { axis: 'kientruc', file: 'e-kien-truc', frame: FRAME_CITY }
];

async function loadPw() {
  try { return require(path.join(root, 'node_modules/playwright-core')); }
  catch { return require('playwright-core'); }
}

async function closeIntro(page) {
  await page.evaluate(() => {
    document.getElementById('overviewPanel')?.setAttribute('hidden', '');
    try { localStorage.setItem('qhhue_intro_off', '1'); } catch { /* */ }
    document.getElementById('introOverlay')?.remove();
    document.body.classList.remove('intro-open', 'overview-open');
  });
}

async function setFrame(page, engine, frame) {
  const z = engine === 'maplibre' ? frame.maplibreZ : frame.leafletZ;
  await page.evaluate(({ lat, lng, z, engine }) => {
    if (engine === 'maplibre') {
      const map = window.__maplibreProto?.map;
      try { map?.jumpTo?.({ center: [lng, lat], zoom: z }); } catch { /* */ }
      if (!document.body.classList.contains('compare-on')) document.body.classList.remove('plan-on');
      return;
    }
    try { (window.__qhParityMap || window.map)?.setView?.([lat, lng], z, { animate: false }); } catch { /* */ }
  }, { ...frame, z, engine });
}

async function waitIdle(page, engine, ms = 10000) {
  if (engine !== 'maplibre') {
    await page.waitForTimeout(1200);
    return;
  }
  await page.evaluate(async (timeout) => {
    const map = window.__maplibreProto?.map;
    if (!map) return;
    try { map.resize(); } catch { /* */ }
    await new Promise((r) => {
      const t = setTimeout(r, timeout);
      map.once('idle', () => { clearTimeout(t); r(); });
    });
  }, ms).catch(() => {});
}

async function openAxis(page, axis) {
  await page.evaluate(() => {
    document.body.classList.remove('right-collapsed');
    const panel = document.getElementById('layerPanel') || document.getElementById('leftPanel');
    if (panel) {
      panel.hidden = false;
      panel.classList.remove('is-collapsed', 'collapsed');
    }
  });
  for (let i = 0; i < 4; i++) {
    const on = await page.evaluate(
      (want) => document.getElementById('layerMain')?.dataset?.active === want,
      axis
    );
    if (on) break;
    await page.locator('#layerMagTrack .is-current').click({ force: true }).catch(() => {});
    await page.waitForTimeout(200);
    await page.locator(`#layerMagMenu [data-mag-go="${axis}"]`).click({ force: true }).catch(() => {});
    await page.waitForTimeout(350);
    const still = await page.evaluate((want) => document.getElementById('layerMain')?.dataset?.active === want, axis);
    if (!still) {
      await page.evaluate((want) => {
        document.dispatchEvent(new CustomEvent('qh:axis-tab', {
          detail: { id: want, openPanel: true, keepCamera: true }
        }));
      }, axis);
      await page.waitForTimeout(500);
    }
  }
  const final = await page.evaluate((want) => document.getElementById('layerMain')?.dataset?.active, axis);
  if (final !== axis) {
    await page.evaluate((want) => {
      const root = document.getElementById('layerMain');
      if (root) root.dataset.active = want;
      root?.querySelectorAll('[data-main-pane]').forEach((el) => {
        el.hidden = el.getAttribute('data-main-pane') !== want;
      });
      const names = {
        hanhchinh: 'A. Hệ thống đô thị, nông thôn',
        quyhoach: 'B. Hệ thống quy hoạch',
        hatang: 'C. Hạ tầng kỹ thuật',
        xahoi: 'D. Hạ tầng xã hội',
        kientruc: 'E. Quản lý kiến trúc',
        dautu: 'F. Dự án đầu tư'
      };
      const title = document.querySelector('#layerMagTrack .is-current');
      if (title && names[want]) title.textContent = names[want];
    }, axis);
  }
  if (page.url().includes('engine=maplibre')) {
    await page.evaluate(async (ax) => {
      try { await window.__maplibreAxes?.syncAxisLayers?.(ax); } catch { /* */ }
    }, axis);
    await page.waitForTimeout(800);
  }
}

async function enableLayers(page, shot) {
  await page.evaluate((shot) => {
    if (shot.enableHt) {
      for (const k of ['c1', 'c2', 'c3', 'c4', 'c5', 'c6', 'c7', 'c8', 'c9']) {
        const el = document.getElementById(`chk_${k}`);
        if (el && !el.checked) {
          el.checked = true;
          el.dispatchEvent(new Event('change', { bubbles: true }));
        }
      }
      try { window.__maplibreAxes?.applyHtPointFilter?.(); } catch { /* */ }
    }
    if (shot.enableInvestPins) {
      const box = document.getElementById('chk_invest');
      if (box && !box.checked) {
        box.checked = true;
        box.dispatchEvent(new Event('change', { bubbles: true }));
      }
      // Chú giải F có thể mount muộn — tick mọi data-invest-pin.
      document.querySelectorAll('input[data-invest-pin]').forEach((el) => {
        if (!el.checked) {
          el.checked = true;
          el.dispatchEvent(new Event('change', { bubbles: true }));
        }
      });
      const lyr = 'axis-invest-circle';
      const map = window.__maplibreProto?.map;
      if (map?.getLayer(lyr)) {
        try {
          map.setLayoutProperty(lyr, 'visibility', 'visible');
          map.setFilter(lyr, null);
        } catch { /* */ }
      }
    }
  }, shot);
}

async function openPage(browser, engine) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, userAgent: UA });
  const bust = Date.now();
  const url = engine === 'maplibre'
    ? `${BASE}/?engine=maplibre&_=${bust}`
    : `${BASE}/?_=${bust}`;
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await closeIntro(page);
  if (engine === 'maplibre') {
    await page.waitForFunction(() => !!window.__maplibreProto?.map, { timeout: 120000 }).catch(() => {});
    try { await page.waitForFunction(() => !!window.__maplibreInfra, { timeout: 60000 }); } catch { /* */ }
    try {
      await page.evaluate(async () => {
        await window.__maplibreInfra?.iconsReady;
        await window.__maplibreInfra?.ready;
      });
    } catch { /* */ }
  } else {
    await page.waitForTimeout(2500);
  }
  await closeIntro(page);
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
  const report = { base: BASE, at: new Date().toISOString(), shots: [] };

  for (const engine of ['leaflet', 'maplibre']) {
    const page = await openPage(browser, engine);
    for (const shot of SHOTS) {
      await openAxis(page, shot.axis);
      await enableLayers(page, shot);
      if (engine === 'maplibre') {
        try {
          await page.evaluate(async (axis) => {
            await window.__maplibreAxes?.syncAxisLayers?.(axis);
          }, shot.axis);
        } catch { /* */ }
      }
      await setFrame(page, engine, shot.frame);
      await waitIdle(page, engine);
      await enableLayers(page, shot);
      await page.waitForTimeout(800);
      const name = `${engine}-${shot.file}.png`;
      const file = path.join(OUT, name);
      await page.locator('#map').screenshot({ path: file });
      const meta = await page.evaluate((engine) => {
        if (engine === 'maplibre') {
          const map = window.__maplibreProto?.map;
          const layers = (map?.getStyle?.()?.layers || [])
            .filter((l) => l.type === 'symbol' && /infra-ht|infra-apartment|axis-invest|axis-arch|infra-cn-.*-circle/.test(l.id))
            .map((l) => l.id);
          let icons = 0;
          try {
            for (const id of layers) icons += (map.queryRenderedFeatures({ layers: [id] }) || []).length;
          } catch { /* */ }
          return {
            engine: 'maplibre',
            zoom: map?.getZoom?.(),
            symbolLayers: layers,
            renderedIcons: icons,
            iconsMeta: window.__maplibreInfraIcons || null
          };
        }
        return { engine: 'leaflet', zoom: (window.__qhParityMap || window.map)?.getZoom?.() };
      }, engine);
      report.shots.push({ file: name, axis: shot.axis, ...meta });
      console.log('shot', name, meta.renderedIcons ?? '', meta.zoom);
    }
    await page.close();
  }

  // Sao chép «before» từ axes cũ nếu chưa có before- riêng (lần đầu).
  for (const shot of SHOTS) {
    const before = path.join(OUT, `before-maplibre-${shot.file}.png`);
    const after = path.join(OUT, `maplibre-${shot.file}.png`);
    try {
      await access(before, fsConstants.F_OK);
    } catch {
      const legacy = path.join(root, 'docs/screenshots/maplibre-axes', `maplibre-${shot.file.replace(/-close$/, '')}.png`);
      try {
        await copyFile(legacy, before);
      } catch { /* không có ảnh cũ */ }
    }
    try { await copyFile(after, path.join(OUT, `after-maplibre-${shot.file}.png`)); } catch { /* */ }
  }

  await writeFile(path.join(OUT, 'shot-icons-report.json'), JSON.stringify(report, null, 2));
  await browser.close();
  console.log('done', OUT);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
