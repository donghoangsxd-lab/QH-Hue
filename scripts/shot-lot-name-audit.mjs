#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(path.join(root, 'package.json'));

const BASE = 'https://cursor-lot-name-alias-fix-1539-qh-hue.donghoangsxd.workers.dev';
const OUT = path.join(root, 'docs/screenshots/lot-name-audit');
const SHELL_EXPECT = '20261213c';

const CASES = [
  {
    id: '1-cq-10-phong-dien',
    slug: 'qhpk-tt-phong-dien-phong-thu-dinh-huong-thanh-lap-phuong-f058bfe9',
    search: 'Phong Điền – Phong Thu',
    bbox: [107.30315, 16.53138, 107.39578, 16.61834],
    center: [107.345, 16.565],
    zoom: 18,
    match: 'CQ-10'
  },
  {
    id: '6-cn-3-phong-hoa',
    slug: 'qhpk-quy-hoach-phan-khu-khu-vuc-phong-hoa-dinh-huong-thanh-l-2c3fe249',
    search: 'Phong Hòa',
    bbox: [107.30645, 16.57973, 107.39621, 16.66896],
    center: [107.352, 16.615],
    zoom: 18,
    match: '6-CN-3'
  },
  {
    id: 'cxd-a-21-phong-an',
    slug: 'qhpk-phong-an-dinh-huong-thanh-lap-phuong-cc7a72ac',
    search: 'Phong An',
    bbox: [107.35736, 16.51311, 107.46013, 16.58144],
    center: [107.405, 16.538],
    zoom: 18,
    match: 'CXD\\.A-21',
    copyExpect: /đã được UBND tỉnh Thừa Thiên Huế phê duyệt tại Quyết định số 139\/QĐ-UBND/i
  }
];

const { chromium } = require(path.join(root, 'node_modules/playwright-core'));

async function waitShell() {
  const deadline = Date.now() + 600_000;
  while (Date.now() < deadline) {
    const t = await fetch(`${BASE}/js/gbaVersion.js`, { cache: 'no-store' }).then((r) => r.text()).catch(() => '');
    const m = /SHELL_V\s*=\s*'([^']+)'/.exec(t);
    if (m?.[1] === SHELL_EXPECT) return;
    await new Promise((r) => setTimeout(r, 15_000));
  }
  throw new Error('timeout shell');
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function prep(page) {
  await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded', timeout: 180_000 });
  await page.evaluate(() => {
    try { localStorage.setItem('qhhue_intro_off', '1'); } catch { /* */ }
    document.querySelectorAll('#overviewPanel, #introOverlay, #whatsNewPanel').forEach((el) => { el.hidden = true; });
    document.body.classList.remove('right-collapsed', 'panel-collapsed');
  });
  await page.waitForFunction(() => !!window.__maplibreProto?.map, null, { timeout: 180_000 });
}

async function enableScheme(page, { slug, search }) {
  await page.evaluate(() => window.__maplibreShowAxis?.('quyhoach'));
  await page.locator('#qhLevelSelect').selectOption('qhpk');
  await sleep(1500);
  await page.evaluate((q) => {
    const input = document.getElementById('projectSearch');
    if (input) {
      input.value = q;
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }
  }, search);
  await sleep(500);
  await page.evaluate(async (wantSlug) => {
    window.__maplibreProto?.paintInfo?.setPlanVisible?.('qhpk_2000', true);
    await window.__maplibreSchemeBridge?.setSchemeLotsGl?.(wantSlug, true, { exclusive: true, zoom: true, level: 'qhpk' });
    window.__maplibreProto?.paintInfo?.resync?.();
    const map = window.__maplibreProto?.map;
    await new Promise((r) => { map?.once('idle', r); setTimeout(r, 8000); });
  }, slug);
  await sleep(2000);
}

async function pickLot(page, { center, zoom, bbox, match, slug }) {
  await page.evaluate(async ({ center, zoom, bbox }) => {
    const map = window.__maplibreProto?.map;
    if (bbox) {
      const [w, s, e, n] = bbox;
      map?.fitBounds([[w, s], [e, n]], { padding: 48, maxZoom: zoom, animate: false, duration: 0 });
    } else {
      map?.jumpTo({ center, zoom, animate: false });
    }
    window.__maplibreProto?.paintInfo?.resync?.();
    await new Promise((r) => { map?.once('idle', r); setTimeout(r, 14_000); });
  }, { center, zoom, bbox });
  await sleep(1500);
  return page.evaluate(async ({ matchRe, wantSlug }) => {
    const map = window.__maplibreProto?.map;
    const api = window.__maplibreLots?.api;
    if (!map || !api?.selectFeature) return { ok: false, reason: 'api' };
    const re = new RegExp(matchRe, 'i');
    const layers = (map.getStyle()?.layers || [])
      .map((l) => l.id)
      .filter((id) => /^plan-qhpk_2000-(solid|white|pat)/.test(id));
    const idle = () => new Promise((r) => { map.once('idle', r); setTimeout(r, 3000); });
    for (let i = 0; i < 28; i += 1) {
      const feats = map.queryRenderedFeatures(undefined, { layers });
      const hit = feats.find((f) => {
        const s = String(f.properties?.ma_do_an || f.properties?.s || '');
        if (wantSlug && s !== wantSlug) return false;
        const n = String(f.properties?.ten_lo || f.properties?.n || '');
        return re.test(n);
      });
      if (hit) {
        api.clear?.();
        api.selectFeature(hit);
        await new Promise((r) => setTimeout(r, 800));
        const panel = document.getElementById('planInfoSlot')?.innerText || '';
        return { ok: true, tenLo: hit.properties?.ten_lo, panelSnippet: panel.slice(0, 420) };
      }
      map.panBy([(i % 5 - 2) * 55, (Math.floor(i / 5) % 4 - 1) * 42]);
      await idle();
    }
    return { ok: false, reason: 'pan-scan', layers: layers.length };
  }, { matchRe: match, wantSlug: slug });
}

await waitShell();
fs.mkdirSync(OUT, { recursive: true });

const chrome = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  path.join(process.env.LOCALAPPDATA || '', 'ms-playwright/chromium-1259/chrome-win/chrome.exe')
].find((p) => p && fs.existsSync(p));

const browser = await chromium.launch({ headless: true, executablePath: chrome });
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: BASE });
const page = await context.newPage();
const report = { base: BASE, shots: [] };

try {
  await prep(page);
  for (const c of CASES) {
    await enableScheme(page, c);
    const picked = await pickLot(page, {
      center: c.center, zoom: c.zoom, bbox: c.bbox, match: c.match, slug: c.slug
    });
    console.log(c.id, picked);
    if (!picked.ok) throw new Error(`${c.id}: ${JSON.stringify(picked)}`);
    await page.locator('#planInfoSlot').waitFor({ state: 'visible', timeout: 30_000 });
    await page.locator('#planInfoSlot').screenshot({ path: path.join(OUT, `${c.id}.png`) });
    const entry = { id: c.id, picked };
    if (c.copyExpect) {
      const btn = page.locator('[data-lot-cite]').first();
      await btn.waitFor({ timeout: 15_000 });
      await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
      await page.evaluate(() => document.querySelector('[data-lot-cite]')?.click());
      await sleep(600);
      entry.copyText = await page.evaluate(() => navigator.clipboard.readText()).catch(() => '');
      if (!entry.copyText) {
        entry.copyText = await page.evaluate(async () => {
          const tip = document.getElementById('ppCiteCopyTip');
          const btn = document.querySelector('[data-lot-cite]');
          if (btn && !btn.classList.contains('is-ok')) btn.click();
          await new Promise((r) => setTimeout(r, 400));
          try { return await navigator.clipboard.readText(); } catch { return ''; }
        });
      }
      fs.writeFileSync(path.join(OUT, 'cxd-a-21-phong-an-copy.txt'), `${entry.copyText}\n`);
      if (!c.copyExpect.test(entry.copyText)) throw new Error(`copy: ${entry.copyText.slice(0, 200)}`);
    }
    report.shots.push(entry);
  }
} finally {
  await browser.close();
}

fs.writeFileSync(path.join(OUT, 'shot-report.json'), `${JSON.stringify(report, null, 2)}\n`);
console.log('shot-lot-name-audit ok');