#!/usr/bin/env node
/**
 * Chụp cặp Leaflet vs MapLibre cho các lỗ hổng parity (audit docs-only).
 * Local: node docs/screenshots/parity-audit/_shot-parity-gaps.mjs --base=http://127.0.0.1:8790
 * Không commit file này nếu không cần — ảnh PNG mới là deliverable.
 */
import { createRequire } from 'node:module';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '../../..');
const require = createRequire(import.meta.url);
const OUT = path.join(__dirname);
const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

function arg(name, fallback = '') {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : fallback;
}

const BASE = (arg('base') || 'http://127.0.0.1:8790').replace(/\/$/, '');

/** Cùng khung trung tâm Huế; ML zoom = Leaflet − 1. */
const FRAME = { lat: 16.4637, lng: 107.5905, leafletZ: 13, maplibreZ: 12 };

const SCENES = [
  {
    id: 'ward-search-highlight',
    label: 'Ward search highlight (in progress)',
    status: 'in-progress',
    async run(page, engine) {
      await openAxis(page, 'hanhchinh');
      await page.evaluate(() => {
        const sel = document.getElementById('layerSearch');
        if (sel) {
          sel.value = 'Thuận Hóa';
          sel.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
        }
      });
      await page.waitForTimeout(1200);
      // Fallback: click first DVHC row if search no-op
      await page.evaluate(() => {
        const row = document.querySelector('#axisWardList .project-row, #axisWardList [data-ward], #adminPaneDvhc .project-row');
        row?.click?.();
      });
      await page.waitForTimeout(800);
    }
  },
  {
    id: 'axis-a-urban-type3',
    label: 'Axis A urban type III / HT',
    status: 'in-progress',
    async run(page) {
      await openAxis(page, 'hanhchinh');
      await page.evaluate(() => {
        const tab = document.getElementById('adminTabSelect');
        if (tab) {
          tab.value = 'dothi';
          tab.dispatchEvent(new Event('change', { bubbles: true }));
        }
        document.querySelector('#layerTools [data-view-mode="HT"]')?.click();
      });
      await page.waitForTimeout(1500);
    }
  },
  {
    id: 'axis-d-buffer-legend',
    label: 'D HTXH buffer buttons in legend',
    status: 'MISSING',
    async run(page) {
      await openAxis(page, 'xahoi');
      await page.evaluate(() => {
        document.getElementById('btnDockLegend')?.click();
        document.querySelector('.btn-dot-buffer[data-buffer]')?.click();
      });
      await page.waitForTimeout(1500);
    }
  },
  {
    id: 'axis-d-heatmap',
    label: 'D heatmap chk_heat',
    status: 'WRONG',
    async run(page) {
      await openAxis(page, 'xahoi');
      await page.evaluate(() => {
        const heat = document.getElementById('chk_heat');
        if (heat && !heat.checked) {
          heat.checked = true;
          heat.dispatchEvent(new Event('change', { bubbles: true }));
        }
      });
      await page.waitForTimeout(2500);
    }
  },
  {
    id: 'axis-f-invest-card',
    label: 'F invest list / card dock',
    status: 'MISSING',
    async run(page) {
      await openAxis(page, 'dautu');
      await page.waitForTimeout(2500);
      await page.evaluate(() => {
        document.querySelector('#dtList .project-row, #dtList tr, #investList-all .project-row')?.click();
      });
      await page.waitForTimeout(1000);
    }
  },
  {
    id: 'axis-b-qhpk-level',
    label: 'B QHPK level stay (in progress)',
    status: 'in-progress',
    leafletZ: 14,
    maplibreZ: 13,
    async run(page) {
      await openAxis(page, 'quyhoach');
      await page.evaluate(() => {
        const sel = document.getElementById('qhLevelSelect');
        if (sel) {
          sel.value = 'qhpk';
          sel.dispatchEvent(new Event('change', { bubbles: true }));
        }
      });
      await page.waitForTimeout(3500);
    }
  },
  {
    id: 'axis-c-htkt-panel',
    label: 'C HTKT panel + map points',
    status: 'MISSING',
    async run(page) {
      await openAxis(page, 'hatang');
      await page.waitForTimeout(2000);
    }
  },
  {
    id: 'toolbar-print-a3',
    label: 'Print A3 dock',
    status: 'WRONG',
    async run(page) {
      await page.evaluate(() => {
        document.getElementById('btnExportMenu')?.click();
      });
      await page.waitForTimeout(300);
      await page.evaluate(() => document.getElementById('btnPrintA3')?.click());
      await page.waitForTimeout(1500);
    }
  },
  {
    id: 'cham-diem-map',
    label: 'A Cham diem map paint',
    status: 'MISSING',
    async run(page) {
      await openAxis(page, 'hanhchinh');
      await page.evaluate(() => document.getElementById('btnAdminChamDiem')?.click());
      await page.waitForTimeout(2000);
    }
  },
  {
    id: 'split-offset',
    label: 'Split compare offset mode',
    status: 'WRONG',
    async run(page) {
      await page.evaluate(() => document.getElementById('btnViewMenu')?.click());
      await page.waitForTimeout(200);
      await page.evaluate(() => document.getElementById('btnToggleCompare')?.click());
      await page.waitForTimeout(1500);
    }
  }
];

async function loadPw() {
  try {
    return require(path.join(root, 'node_modules/playwright-core'));
  } catch {
    return require('playwright-core');
  }
}

async function closeIntro(page) {
  await page.evaluate(() => {
    try {
      localStorage.setItem('qhhue_intro_off', '1');
      localStorage.setItem('qhhue_whats_new_seen', String(Date.now()));
    } catch { /* */ }
    document.getElementById('overviewPanel')?.setAttribute('hidden', '');
    document.getElementById('introOverlay')?.remove();
    document.getElementById('whatsNewPanel')?.setAttribute('hidden', '');
    document.body.classList.remove('intro-open', 'overview-open');
    document.getElementById('dataLoadNotice')?.setAttribute('hidden', '');
  });
}

async function openAxis(page, axisId) {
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
      axisId
    );
    if (on) return;
    await page.locator('#layerMagTrack .is-current').click({ force: true }).catch(() => {});
    await page.waitForTimeout(200);
    await page.locator(`#layerMagMenu [data-mag-go="${axisId}"]`).click({ force: true }).catch(() => {});
    await page.waitForTimeout(350);
    const still = await page.evaluate(
      (want) => document.getElementById('layerMain')?.dataset?.active === want,
      axisId
    );
    if (!still) {
      await page.evaluate((want) => {
        document.dispatchEvent(new CustomEvent('qh:axis-tab', {
          detail: { id: want, openPanel: true, keepCamera: true }
        }));
      }, axisId);
      await page.waitForTimeout(400);
    }
  }
  const final = await page.evaluate(
    (want) => document.getElementById('layerMain')?.dataset?.active,
    axisId
  );
  if (final !== axisId) {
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
    }, axisId);
  }
  await page.waitForTimeout(500);
}

async function waitEngine(page, engine, ms = 45000) {
  const start = Date.now();
  while (Date.now() - start < ms) {
    const ok = await page.evaluate((eng) => {
      if (eng === 'maplibre') {
        return !!(window.__maplibreProto?.map || document.querySelector('canvas.maplibregl-canvas'));
      }
      return !!(document.querySelector('#map.leaflet-container') || window.__qhParityMap || window.map);
    }, engine);
    if (ok) return true;
    await page.waitForTimeout(400);
  }
  return false;
}

async function setFrame(page, engine, z) {
  await page.evaluate(
    ({ lat, lng, z, engine }) => {
      if (engine === 'maplibre') {
        try {
          window.__maplibreProto?.map?.jumpTo?.({ center: [lng, lat], zoom: z });
        } catch { /* */ }
        document.body.classList.remove('plan-on');
        return;
      }
      try {
        (window.__qhParityMap || window.map)?.setView?.([lat, lng], z, { animate: false });
      } catch { /* */ }
    },
    { ...FRAME, z, engine }
  );
}

async function shotEngine(browser, engine, scene) {
  const z =
    engine === 'maplibre'
      ? scene.maplibreZ ?? FRAME.maplibreZ
      : scene.leafletZ ?? FRAME.leafletZ;
  const url = `${BASE}/?engine=${engine}&intro=0&ll=${FRAME.lat},${FRAME.lng},${z}&_=${Date.now()}`;
  const page = await browser.newPage({
    viewport: { width: 1440, height: 900 },
    userAgent: UA
  });
  const note = { engine, scene: scene.id, url, ok: false, err: '' };
  try {
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 120000 });
    await closeIntro(page);
    const ready = await waitEngine(page, engine);
    if (!ready) throw new Error('engine not ready');
    if (engine === 'maplibre') {
      await page.waitForFunction(() => !!window.__maplibreAxes, null, { timeout: 60000 }).catch(() => {});
    }
    await page.waitForTimeout(engine === 'maplibre' ? 2500 : 1500);
    await setFrame(page, engine, z);
    await scene.run(page, engine);
    // Ghi active axis vào note để audit
    note.active = await page.evaluate(() => document.getElementById('layerMain')?.dataset?.active || '');
    await page.waitForTimeout(800);
    const file = path.join(OUT, `${scene.id}-${engine}.jpg`);
    await page.screenshot({ path: file, type: 'jpeg', quality: 72, fullPage: false });
    note.ok = true;
    note.file = path.basename(file);
  } catch (e) {
    note.err = String(e?.message || e);
    try {
      await page.screenshot({
        path: path.join(OUT, `${scene.id}-${engine}-ERR.jpg`),
        type: 'jpeg',
        quality: 60
      });
    } catch { /* */ }
  } finally {
    await page.close().catch(() => {});
  }
  return note;
}

async function main() {
  await mkdir(OUT, { recursive: true });
  const { chromium } = await loadPw();
  const browser = await chromium.launch({
    channel: 'chrome',
    headless: true,
    args: ['--disable-dev-shm-usage']
  });
  const report = { base: BASE, at: new Date().toISOString(), scenes: [] };
  try {
    for (const scene of SCENES) {
      console.log('scene', scene.id);
      const lf = await shotEngine(browser, 'leaflet', scene);
      const ml = await shotEngine(browser, 'maplibre', scene);
      report.scenes.push({ id: scene.id, label: scene.label, status: scene.status, leaflet: lf, maplibre: ml });
    }
  } finally {
    await browser.close();
  }
  await writeFile(path.join(OUT, 'shot-report.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  const failed = report.scenes.filter((s) => !s.leaflet.ok || !s.maplibre.ok);
  if (failed.length) process.exitCode = 2;
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
