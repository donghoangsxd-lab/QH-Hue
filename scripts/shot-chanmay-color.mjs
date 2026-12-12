#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(path.join(root, 'package.json'));
const BASE = 'https://cursor-qhct-pilot-color-fix-2119-qh-hue.donghoangsxd.workers.dev';
const OUT = path.join(root, 'docs/screenshots/chanmay-color');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const pw = require('playwright-core');
const chrome = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
fs.mkdirSync(OUT, { recursive: true });

const browser = await pw.chromium.launch({
  headless: true,
  executablePath: fs.existsSync(chrome) ? chrome : undefined,
  args: ['--use-gl=angle', '--enable-webgl', '--no-sandbox']
});
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
await page.goto(`${BASE}/?engine=maplibre&intro=0`, { waitUntil: 'domcontentloaded', timeout: 180000 });
await page.evaluate(() => { try { localStorage.setItem('qhhue_intro_off', '1'); } catch {} });
await page.waitForFunction(() => !!window.__maplibreProto?.map && !!window.__maplibreAxes, { timeout: 180000 });
await sleep(3000);

const report = {
  preview: BASE,
  shell: '20261213d',
  branch: 'cursor/qhct-pilot-color-fix-2119',
  capturedAt: new Date().toISOString(),
  shots: [],
  colors: []
};

async function prepLevel(level) {
  await page.evaluate(async (lv) => {
    document.body.classList.remove('right-collapsed');
    window.__maplibreShowAxis?.('quyhoach');
    const sel = document.getElementById('qhLevelSelect');
    if (sel) { sel.value = lv; sel.dispatchEvent(new Event('change', { bubbles: true })); }
    await window.__maplibreAxes?.applyLevelToGl?.(lv);
  }, level);
  await sleep(2500);
}

async function enableSlug(slug, search) {
  await page.evaluate(async ({ s, q }) => {
    const input = document.getElementById('projectSearch');
    if (input) { input.value = q; input.dispatchEvent(new Event('input', { bubbles: true })); }
    const info = window.__maplibreProto?.paintInfo;
    const lv = document.getElementById('qhLevelSelect')?.value || 'qhpk';
    info?.setPlanVisible?.(lv === 'qhct' ? 'qhct_500' : 'qhpk_2000', true);
    window.__maplibreSchemeBridge?.setSchemeLotsGl?.(s, true, { exclusive: true, zoom: false, level: lv });
    info?.setPlanVisible?.(s, true);
    await info?.resync?.();
  }, { s: slug, q: search });
  await sleep(2500);
}

async function jumpZoom(center, z, bbox) {
  await page.evaluate(async ({ center: c, z: zz, bbox: b }) => {
    const map = window.__maplibreProto?.map;
    map.stop();
    map.jumpTo({ center: c, zoom: zz, bearing: 0, pitch: 0 });
    map.setZoom(zz);
    await new Promise((r) => { map.once('idle', r); setTimeout(r, 14000); });
    if (map.getZoom() < zz - 0.1) map.setZoom(zz);
  }, { center, z, bbox });
  await sleep(2000);
}

async function capture(slug, search, level, center, z, file, bbox) {
  await prepLevel(level);
  await enableSlug(slug, search);
  await jumpZoom(center, z, bbox);
  const meta = await page.evaluate((s) => {
    const map = window.__maplibreProto?.map;
    const layers = (map.getStyle()?.layers || []).map((l) => l.id).filter((id) => id.startsWith('plan-'));
    const feats = map.queryRenderedFeatures({ layers }) || [];
    let g = 0; let r = 0; let rendered = 0;
    for (const f of feats) {
      const ma = f.properties?.s || f.properties?.ma_do_an || '';
      if (ma && ma !== s) continue;
      rendered += 1;
      const n = String(f.properties?.n || '');
      if (!/CX/i.test(n)) continue;
      const fill = String(map.getFeatureState?.({ source: f.source, sourceLayer: f.sourceLayer, id: f.id })?.fill || '');
      if (/009900|66cc00|007f5f|51cf66/i.test(fill)) g += 1;
      if (/ff0000|ef4444/i.test(fill)) r += 1;
    }
    return { zoom: map.getZoom(), rendered, g, r };
  }, slug);
  const out = path.join(OUT, file);
  await page.screenshot({ path: out });
  report.colors.push({ file, ...meta });
  report.shots.push(out);
  console.log(JSON.stringify({ file, meta }));
}

const CM_BBOX = [107.9147, 16.24403, 107.99104, 16.31885];
const CM_CTR = [107.952, 16.281];
await capture('qhct-khu-do-thi-chan-may-cfa632bd', 'Chân Mây', 'qhpk', CM_CTR, 11, 'chan-may-z11.png', CM_BBOX);
await capture('qhct-khu-do-thi-chan-may-cfa632bd', 'Chân Mây', 'qhpk', CM_CTR, 12, 'chan-may-z12.png', CM_BBOX);
await capture('qhct-khu-do-thi-chan-may-cfa632bd', 'Chân Mây', 'qhpk', CM_CTR, 13, 'chan-may-z13.png', CM_BBOX);
await capture('qhct-khu-do-thi-chan-may-cfa632bd', 'Chân Mây', 'qhpk', CM_CTR, 14, 'chan-may-z14.png', CM_BBOX);
await capture('qhct-khu-do-thi-chan-may-cfa632bd', 'Chân Mây', 'qhpk', CM_CTR, 16, 'chan-may-z16.png', CM_BBOX);
await capture('qhct-dan-nam-giao-va-vung-phu-can-a07164ce', 'Nam Giao', 'qhpk', [107.548, 16.446], 12, 'dan-nam-giao-z12.png');

await browser.close();
fs.writeFileSync(path.join(OUT, 'report.json'), `${JSON.stringify(report, null, 2)}\n`);
console.log('ok', report.shots.length);