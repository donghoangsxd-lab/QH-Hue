#!/usr/bin/env node
/**
 * CB-130: chụp thẻ «Thông tin đồ án» phía trên thẻ lô (MapLibre + Leaflet), cùng lô đã click.
 * Chỉ lưu crop (≤3 MB tổng); không ảnh full.
 *
 *   node scripts/maplibre-project-info/shot-project-info-card.mjs --base=http://127.0.0.1:8814
 */
import { createRequire } from 'node:module';
import { mkdir, writeFile, readdir, unlink } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '../..');
const require = createRequire(import.meta.url);

function arg(name, fallback = '') {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : fallback;
}

const BASE = (arg('base') || process.env.PARITY_BASE_URL || 'http://127.0.0.1:8814').replace(/\/$/, '');
const OUT = arg('out') || path.join(root, 'docs/screenshots/project-info-card');
const CHROME = process.env.CHROME_PATH
  || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';

const QHPK = {
  level: 'qhpk',
  name: 'QHPK TT phía Nam',
  slug: 'qhpk-tt-phia-nam-0f29aa49',
  code: 'OHT.B-10',
  bbox: { west: 107.5845, south: 16.4585, east: 107.5920, north: 16.4660 },
  padding: 48
};

const QHCT = {
  level: 'qhct',
  name: 'QHCT (1/2000) Đàn Nam Giao',
  slug: 'qhct-dan-nam-giao-va-vung-phu-can-a07164ce',
  code: '',
  bbox: { west: 107.5755, south: 16.4450, east: 107.5815, north: 16.4500 },
  padding: 48
};

async function loadPw() {
  for (const c of [
    path.join(root, 'node_modules/playwright-core'),
    'D:\\QH-Hue-maplibre-step1\\node_modules\\playwright-core',
    'playwright-core'
  ]) {
    try { return require(c); } catch { /* */ }
  }
  throw new Error('playwright-core missing');
}

async function closeIntro(page) {
  await page.evaluate(async () => {
    try {
      const regs = await navigator.serviceWorker?.getRegistrations?.() || [];
      await Promise.all(regs.map((r) => r.unregister()));
    } catch { /* */ }
    try {
      const keys = await caches.keys();
      await Promise.all(keys.map((k) => caches.delete(k)));
    } catch { /* */ }
    document.getElementById('overviewPanel')?.setAttribute('hidden', '');
    try { localStorage.setItem('qhhue_intro_off', '1'); } catch { /* */ }
    document.getElementById('introOverlay')?.remove();
    document.body.classList.remove('intro-open', 'overview-open');
  });
}

async function waitIdle(page, engine, ms = 20000) {
  if (engine !== 'maplibre') {
    await page.waitForTimeout(1800);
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

async function openLevel(page, level) {
  await page.evaluate(() => {
    document.body.classList.remove('right-collapsed', 'panel-collapsed');
    document.dispatchEvent(new CustomEvent('qh:axis-tab', {
      detail: { id: 'quyhoach', openPanel: true, keepCamera: true }
    }));
  });
  await page.waitForSelector('#qhLevelSelect', { state: 'attached', timeout: 30000 });
  await page.evaluate((lv) => {
    const sel = document.getElementById('qhLevelSelect');
    if (!sel) return;
    sel.value = lv;
    sel.dispatchEvent(new Event('change', { bubbles: true }));
  }, level);
  await page.waitForTimeout(1500);
}

async function fitBbox(page, engine, caseDef) {
  const { bbox, padding } = caseDef;
  if (engine === 'maplibre') {
    await page.evaluate(({ bbox, padding }) => {
      const map = window.__maplibreProto?.map;
      if (!map) return;
      map.fitBounds(
        [[bbox.west, bbox.south], [bbox.east, bbox.north]],
        { padding, duration: 0, essential: true }
      );
    }, { bbox, padding });
    await waitIdle(page, engine, 15000);
    return;
  }
  await page.evaluate(async ({ bbox, padding }) => {
    const mod = await import('/js/mapEngine.js');
    const map = mod.map;
    if (!map || !window.L) return;
    const b = window.L.latLngBounds(
      [bbox.south, bbox.west],
      [bbox.north, bbox.east]
    );
    map.fitBounds(b, { padding: [padding, padding], animate: false });
  }, { bbox, padding });
  await page.waitForTimeout(1500);
}

function geomCentroid(g) {
  try {
    if (!g) return null;
    if (g.type === 'Point') return { lng: g.coordinates[0], lat: g.coordinates[1] };
    // Polygon: coordinates[0]; MultiPolygon: coordinates[0][0]
    const ring = g.type === 'MultiPolygon' ? g.coordinates?.[0]?.[0] : g.coordinates?.[0];
    if (!Array.isArray(ring?.[0]) || typeof ring[0][0] !== 'number') return null;
    let sx = 0; let sy = 0; let n = 0;
    for (const p of ring) { sx += p[0]; sy += p[1]; n += 1; }
    return n ? { lng: sx / n, lat: sy / n } : null;
  } catch {
    return null;
  }
}

async function selectLotMl(page, caseDef) {
  return page.evaluate(async (c) => {
    const map = window.__maplibreProto?.map;
    const api = window.__maplibreLots?.api;
    if (!map || !api) return { ok: false, why: 'no-api' };

    try {
      window.__maplibreSchemeBridge?.setSchemeLotsGl?.(c.slug, true, {
        exclusive: true,
        zoom: false,
        level: c.level
      });
    } catch { /* */ }
    await new Promise((r) => setTimeout(r, 2800));

    const layers = (map.getStyle()?.layers || [])
      .map((l) => l.id)
      .filter((id) => /fill|qhpk|qhct|lots/i.test(id) && map.getLayer(id));
    let feats = [];
    try {
      feats = map.queryRenderedFeatures(undefined, { layers }).filter(Boolean);
    } catch { feats = []; }

    const want = String(c.code || '').toUpperCase();
    let hit = null;
    if (want) {
      hit = feats.find((f) => {
        const p = f.properties || {};
        const n = String(p.ten_lo || p.n || p.ky_hieu || p.lotCode || '').toUpperCase();
        return n === want || n.includes(want);
      });
    }
    if (!hit && c.slug) {
      hit = feats.find((f) => {
        const p = f.properties || {};
        const src = String(f.source || '');
        return String(p.ma_do_an || p.s || '').includes(c.slug) || src.includes(c.slug);
      });
    }
    if (!hit && feats.length) hit = feats[0];
    if (!hit) return { ok: false, why: 'no-feat', featN: feats.length };

    api.selectFeature(hit);
    await new Promise((r) => setTimeout(r, 900));

    const brief = document.getElementById('projectBrief');
    const host = document.getElementById('maplibreLotsPanel');
    const props = hit.properties || {};
    // Polygon: coordinates[0] = ring; MultiPolygon: coordinates[0][0] = ring.
    const g = hit.geometry;
    let ring = null;
    if (g?.type === 'MultiPolygon') ring = g.coordinates?.[0]?.[0];
    else ring = g?.coordinates?.[0];
    let lng = null; let lat = null;
    if (Array.isArray(ring?.[0]) && typeof ring[0][0] === 'number') {
      let sx = 0; let sy = 0; let n = 0;
      for (const p of ring) { sx += p[0]; sy += p[1]; n += 1; }
      if (n) { lng = sx / n; lat = sy / n; }
    }
    const rawId = String(props.id || props.i || '');
    const ma = String(props.ma_do_an || props.s || '');
    const shortId = ma && rawId.startsWith(`${ma}_`) ? rawId.slice(ma.length + 1) : rawId;
    const tenLo = String(props.ten_lo || props.n || props.ky_hieu || c.code || '').trim();

    return {
      ok: !!(host && host.classList.contains('is-open')),
      briefOn: !!(brief && !brief.hidden),
      briefInSlot: brief?.parentElement?.id === 'planBriefSlot',
      lotInSlot: host?.parentElement?.id === 'planInfoSlot',
      briefLabel: brief?.getAttribute('aria-label') || '',
      eyebrow: host?.querySelector('.lp-eyebrow-label')?.textContent?.trim() || '',
      briefText: (brief?.innerText || '').replace(/\s+/g, ' ').slice(0, 160),
      metricsText: host?.querySelector('.lp-metrics')?.innerText?.replace(/\s+/g, ' ').slice(0, 200) || '',
      via: tenLo || shortId,
      featN: feats.length,
      lng,
      lat,
      rawId: shortId || rawId,
      projectName: c.name,
      layer: String(props.loai_dat || props.l || props.layer || ''),
      area: Number(props.dien_tich_m2 || props.area || 0) || 0,
      geometry: hit.geometry || null,
      tenLo
    };
  }, caseDef);
}

async function selectLotLf(page, caseDef, fromMl) {
  return page.evaluate(async ({ c, fromMl }) => {
    const pf = await import('/js/projectFiles.js');
    const mapMod = await import('/js/mapEngine.js');
    const stateMod = await import('/js/state.js');
    const state = stateMod.state;

    // Chỉ khớp đúng tên hoặc slug — không fuzzy «phía Nam» (dễ trúng nghĩa trang / đồ án khác).
    const cat = state.projectCatalog || [];
    const catHit = cat.find((p) => String(p?.tenQH || p?.name || '') === c.name)
      || (c.slug ? cat.find((p) => String(p?.slug || '') === c.slug) : null)
      || (c.slug ? cat.find((p) => String(p?.slug || '').includes(c.slug)) : null);
    const projectName = catHit?.tenQH || c.name;

    state.lotProjects.add(projectName);
    try { await pf.focusProject?.(projectName); } catch { /* */ }
    await new Promise((r) => setTimeout(r, 2000));

    // Brief trước (parity MapLibre openBriefAboveLot), rồi mới mở thẻ lô.
    document.dispatchEvent(new CustomEvent(pf.PROJECT_INFO_EVENT, { detail: projectName }));
    await new Promise((r) => setTimeout(r, 600));

    const codeGuess = c.code
      || String(fromMl?.tenLo || '').split(/\s+/).find((t) => /\./.test(t))
      || fromMl?.tenLo
      || '';

    // Ưu tiên cùng geometry MapLibre (đúng lô đã click).
    let lot = fromMl?.geometry ? {
      id: fromMl.rawId || 'shot-lot',
      name: fromMl.tenLo || c.code || 'Lô',
      lotCode: codeGuess,
      file: projectName,
      layer: fromMl.layer || '',
      phase: 'QH',
      area: fromMl.area || 0,
      geometry: fromMl.geometry,
      pickLevel: c.level === 'qhct' ? 'qhct' : (c.level === 'qhpk' ? 'qhpk' : c.level)
    } : null;

    if (!lot) {
      const ids = [fromMl?.rawId, c.code].filter(Boolean);
      for (const id of ids) {
        try {
          lot = await pf.ensureCachedLot(projectName, id);
          if (lot) break;
        } catch { /* */ }
      }
    }

    const map = mapMod.map;
    let lng = fromMl?.lng;
    let lat = fromMl?.lat;
    if (!(Number.isFinite(lng) && Number.isFinite(lat)) && fromMl?.geometry) {
      const g = fromMl.geometry;
      const ring = g.type === 'MultiPolygon' ? g.coordinates?.[0]?.[0] : g.coordinates?.[0];
      if (Array.isArray(ring?.[0]) && typeof ring[0][0] === 'number') {
        let sx = 0; let sy = 0; let n = 0;
        for (const p of ring) { sx += p[0]; sy += p[1]; n += 1; }
        if (n) { lng = sx / n; lat = sy / n; }
      }
    }
    if (!(Number.isFinite(lng) && Number.isFinite(lat))) {
      lng = (c.bbox.west + c.bbox.east) / 2;
      lat = (c.bbox.south + c.bbox.north) / 2;
    }

    let openErr = '';
    if (lot && map) {
      try {
        // e=null: tránh passToolClick/allowLotOpen/trySwitchProjectAt nuốt click giả.
        mapMod.clickLandLot(lot, map, null);
      } catch (err) {
        openErr = String(err?.message || err);
        console.warn('leaflet open lot', err);
      }
    }
    await new Promise((r) => setTimeout(r, 1200));

    const brief = document.getElementById('projectBrief');
    const slot = document.getElementById('planInfoSlot');
    const popup = slot?.querySelector('.land-lot-popup, .land-popup, .leaflet-popup, .pp')
      || document.querySelector('#planInfoSlot .land-lot-popup, .leaflet-popup.dock-card.land-lot-popup');
    return {
      ok: !!popup,
      briefOn: !!(brief && !brief.hidden),
      briefInSlot: brief?.parentElement?.id === 'planBriefSlot',
      lotInSlot: !!popup && (popup.parentElement?.id === 'planInfoSlot' || !!slot?.contains(popup)),
      briefLabel: brief?.getAttribute('aria-label') || '',
      eyebrow: popup?.querySelector('.lp-eyebrow-label')?.textContent?.trim() || '',
      briefText: (brief?.innerText || '').replace(/\s+/g, ' ').slice(0, 160),
      metricsText: popup?.querySelector('.lp-metrics')?.innerText?.replace(/\s+/g, ' ').slice(0, 200) || '',
      via: lot?.id || lot?.lotCode || fromMl?.rawId || 'miss',
      featN: lot ? 1 : 0,
      lng,
      lat,
      openErr,
      projectName
    };
  }, { c: caseDef, fromMl });
}

async function cropPanel(page, file) {
  const box = await page.evaluate(() => {
    const brief = document.getElementById('projectBrief');
    const info = document.getElementById('planInfoSlot');
    const els = [brief, info].filter((el) => el && !el.hidden);
    if (!els.length) return null;
    let left = Infinity; let top = Infinity; let right = 0; let bottom = 0;
    for (const el of els) {
      const r = el.getBoundingClientRect();
      if (r.width < 2 || r.height < 2) continue;
      left = Math.min(left, r.left);
      top = Math.min(top, r.top);
      right = Math.max(right, r.right);
      bottom = Math.max(bottom, Math.min(r.bottom, top + 520));
    }
    if (!Number.isFinite(left)) return null;
    return {
      x: Math.max(0, Math.floor(left) - 6),
      y: Math.max(0, Math.floor(top) - 6),
      width: Math.min(440, Math.ceil(right - left) + 12),
      height: Math.min(560, Math.ceil(bottom - top) + 12)
    };
  });
  if (box && box.width > 40 && box.height > 40) {
    await page.screenshot({ path: file, clip: box });
    return true;
  }
  return false;
}

async function boot(page, engine) {
  const q = engine === 'leaflet' ? 'engine=leaflet' : 'engine=maplibre';
  await page.addInitScript(() => {
    try { localStorage.setItem('qhhue_intro_off', '1'); } catch { /* */ }
  });
  await page.goto(`${BASE}/?${q}&v=${Date.now()}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await closeIntro(page);
  if (engine === 'maplibre') {
    await page.waitForFunction(
      () => !!window.__maplibreProto?.map && !!document.getElementById('projectBrief'),
      { timeout: 90000 }
    );
  } else {
    await page.waitForFunction(() => !!document.getElementById('projectBrief'), { timeout: 90000 });
    await page.waitForTimeout(2500);
  }
}

async function runPair(browser, caseDef, tag) {
  // 1) MapLibre — chọn lô, lấy toạ độ
  const pageMl = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await boot(pageMl, 'maplibre');
  await openLevel(pageMl, caseDef.level);
  await fitBbox(pageMl, 'maplibre', caseDef);
  const ml = await selectLotMl(pageMl, caseDef);
  // Đợi sổ tay (tên đầy đủ + dân số QH) — cùng nguồn Leaflet.
  await pageMl.waitForFunction(() => {
    const brief = document.getElementById('projectBrief');
    if (!brief || brief.hidden) return false;
    const pops = [...brief.querySelectorAll('.project-brief-pop')];
    const qh = pops.find((el) => /Dân số quy hoạch/i.test(el.textContent || ''));
    return !!(qh && /\d/.test(qh.textContent || ''));
  }, { timeout: 20000 }).catch(() => {});
  await pageMl.evaluate(() => {
    document.body.classList.remove('right-collapsed');
    const btn = document.querySelector('#projectBrief [data-brief-help]');
    if (btn && !document.querySelector('#projectBrief.is-detail-open')) btn.click();
  });
  await pageMl.waitForTimeout(600);
  await cropPanel(pageMl, path.join(OUT, `${tag}-maplibre-panel-crop.png`));
  await pageMl.close();

  // 2) Leaflet — cùng bbox + cùng lô
  const pageLf = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await boot(pageLf, 'leaflet');
  await openLevel(pageLf, caseDef.level);
  await fitBbox(pageLf, 'leaflet', caseDef);
  const lf = await selectLotLf(pageLf, caseDef, ml);
  await pageLf.waitForFunction(() => {
    const brief = document.getElementById('projectBrief');
    if (!brief || brief.hidden) return false;
    const pops = [...brief.querySelectorAll('.project-brief-pop')];
    const qh = pops.find((el) => /Dân số quy hoạch/i.test(el.textContent || ''));
    return !!(qh && /\d/.test(qh.textContent || ''));
  }, { timeout: 20000 }).catch(() => {});
  await pageLf.evaluate(() => {
    document.body.classList.remove('right-collapsed');
    const btn = document.querySelector('#projectBrief [data-brief-help]');
    if (btn && !document.querySelector('#projectBrief.is-detail-open')) btn.click();
  });
  await pageLf.waitForTimeout(600);
  await cropPanel(pageLf, path.join(OUT, `${tag}-leaflet-panel-crop.png`));
  await pageLf.close();

  return {
    tag,
    maplibre: ml,
    leaflet: lf
  };
}

const pw = await loadPw();
await mkdir(OUT, { recursive: true });
// Xoá ảnh cũ (kể cả full 2MB)
for (const name of await readdir(OUT).catch(() => [])) {
  if (/\.(png|jpg|jpeg|webp)$/i.test(name)) {
    await unlink(path.join(OUT, name)).catch(() => {});
  }
}

const browser = await pw.chromium.launch({ executablePath: CHROME, headless: true });
const report = { base: BASE, at: new Date().toISOString(), cases: [] };
try {
  report.cases.push(await runPair(browser, QHPK, 'qhpk-oht'));
  report.cases.push(await runPair(browser, QHCT, 'qhct'));
} finally {
  await browser.close();
}

await writeFile(path.join(OUT, 'shot-report.json'), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));

for (const tag of ['qhpk-oht', 'qhct']) {
  const row = report.cases.find((c) => c.tag === tag);
  if (!row?.maplibre?.briefOn || !row?.maplibre?.ok) {
    console.error(`FAIL: MapLibre ${tag} thiếu brief/thẻ lô`);
    process.exit(1);
  }
  if (!row?.leaflet?.briefOn || !row?.leaflet?.ok) {
    console.error(`FAIL: Leaflet ${tag} thiếu brief/thẻ lô đã click`);
    process.exit(1);
  }
}
console.log('shot-project-info-card: OK');
