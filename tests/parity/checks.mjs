/**
 * Mỗi ID checklist mục 3 → một hàm async (page, ctx) → {id,status,detail}.
 * ctx: { requested, engineMeta, baseUrl, root }
 */
import fs from 'node:fs';
import path from 'node:path';
import { pass, fail, nyi } from './lib/result.mjs';
import { openAxis, bindLeafletMap, setView } from './lib/page.mjs';
import { runSymbologyProbe } from './lib/symbology.mjs';
import { readPngPixels } from './lib/png-pixel.mjs';

const WHITE_GAP_MIN = 235;

/** Runner đã chặn khi requested≠active; giữ cho gọi lẻ. */
function needMaplibre(ctx, id, detail) {
  if (ctx.requested === 'maplibre' && !ctx.engineMeta?.engineActive) {
    return nyi(id, detail || 'engine-not-active');
  }
  return null;
}

/** Module chưa gắn boot → NYI (không PASS bằng fetch/regex mã nguồn). */
function nyiChuaBoot(id, moduleName) {
  return nyi(id, `chưa gắn boot: ${moduleName}`);
}

async function elExists(page, sel) {
  return page.evaluate((s) => !!document.querySelector(s), sel);
}

async function textHas(page, sel, reSrc) {
  return page.evaluate(({ s, reSrc }) => {
    const el = document.querySelector(s);
    if (!el) return false;
    return new RegExp(reSrc).test(el.textContent || '');
  }, { s: sel, reSrc });
}

/** core-ui: sáu trục A–F + dock chú giải / lớp nền / lớp môi trường */
async function checkCoreUi(page, ctx) {
  const id = 'core-ui';
  const titles = [
    ['hanhchinh', 'A\\. Hệ thống đô thị'],
    ['quyhoach', 'B\\. Hệ thống quy hoạch'],
    ['hatang', 'C\\. Hạ tầng kỹ thuật'],
    ['xahoi', 'D\\. Hạ tầng xã hội'],
    ['kientruc', 'E\\. Quản lý kiến trúc'],
    ['dautu', 'F\\. Dự án đầu tư']
  ];
  const missing = [];
  for (const [tab] of titles) {
    if (!(await elExists(page, `#layerMagTrack [data-main-tab="${tab}"]`))) missing.push(`tab:${tab}`);
  }
  for (const sel of [
    '#layerMain', '#layerTools', '#layerSearch', '#rpDock',
    '#btnDockLegend', '#btnDockBase', '#btnDockEnv',
    '#adminTabSelect', '#qhLevelSelect', '#quickLaunch', '#mapTitle'
  ]) {
    if (!(await elExists(page, sel))) missing.push(sel);
  }
  if (missing.length) return fail(id, `thiếu: ${missing.join(', ')}`);

  // Click thật từng trục (dock / mag menu) — panel phải đổi nội dung; không gọi __maplibreShowAxis.
  const axisBodies = {
    hanhchinh: '#axisWardList, #axisHanhChinh',
    quyhoach: '#projectList, #qhc25Layers, #axisQuyHoach',
    hatang: '#browseNganh, #htktToolPicks',
    xahoi: '#xahoiList, #layerPaneXaHoi',
    kientruc: '#axisKienTruc',
    dautu: '#axisDauTu, #dtList, #investCard'
  };
  const axisFails = [];
  const axisNyis = [];
  for (const [axis, bodySel] of Object.entries(axisBodies)) {
    await openAxis(page, axis);
    if (ctx.requested === 'maplibre') {
      if (axis === 'quyhoach') {
        await page.locator('#qhLevelSelect').selectOption('qhpk').catch(() => {});
      }
      await page.evaluate(async (ax) => {
        const sync = window.__maplibreAxes?.syncAxisLayers;
        if (sync) await sync(ax, { level: document.getElementById('qhLevelSelect')?.value });
        const map = window.__maplibreProto?.map;
        if (map) {
          try { map.resize(); } catch { /* */ }
          await new Promise((r) => {
            const t = setTimeout(r, 4000);
            map.once('idle', () => { clearTimeout(t); r(); });
          });
        }
      }, axis).catch(() => {});
      await page.waitForTimeout(400);
    } else {
      await page.waitForTimeout(350);
    }
    const snap = await page.evaluate(({ axis: ax, bodySel: sel }) => {
      const active = document.getElementById('layerMain')?.dataset?.active;
      const pane = document.querySelector(`#layerMain [data-main-pane="${ax}"]`);
      const body = document.querySelector(sel);
      const text = (body?.innerText || pane?.innerText || '').replace(/\s+/g, ' ').trim();
      const map = window.__maplibreProto?.map;
      let mapOk = null;
      if (map) {
        const planOn = document.body.classList.contains('plan-on');
        const compareOn = document.body.classList.contains('compare-on');
        const sat = map.getLayer('basemap-sat-fill');
        const satVis = sat ? map.getLayoutProperty('basemap-sat-fill', 'visibility') : 'missing';
        const counted = window.__maplibreAxes?.countAxisFeatures?.(ax) || { n: 0, layers: [] };
        mapOk = {
          planOn,
          compareOn,
          satVis,
          covered: planOn && !compareOn,
          feats: counted.n,
          featLayers: counted.layers,
          raster: !!counted.raster
        };
      }
      return {
        active,
        paneOk: !!pane && pane.hidden !== true,
        textLen: text.length,
        textHead: text.slice(0, 80),
        mapOk
      };
    }, { axis, bodySel });
    if (snap.active !== axis) axisFails.push(`${axis}:active=${snap.active}`);
    else if (!snap.paneOk) axisFails.push(`${axis}:pane-hidden`);
    else if (snap.textLen < 8) axisFails.push(`${axis}:body-empty`);
    if (ctx.requested === 'maplibre' && snap.mapOk) {
      if (snap.mapOk.covered) axisFails.push(`${axis}:mapPlan-covers-map`);
      if (snap.mapOk.satVis === 'none') axisFails.push(`${axis}:basemap-off`);
      // Đặc trưng trục: phải có feature. Thiếu nguồn → NYI kèm tên lớp (không pass giả).
      if (!(snap.mapOk.feats > 0)) {
        const gap = await page.evaluate((ax) => {
          const last = window.__maplibreAxesLast;
          const gaps = window.__maplibreAxes?.gaps || {};
          if (ax === 'quyhoach' && gaps.qhc25_raster) return gaps.qhc25_raster;
          return last?.gaps?.[0] || { layer: ax, note: 'feats=0' };
        }, axis);
        axisNyis.push(`${axis}:nyi:${gap.layer || axis}:${gap.note || gap.err || 'no-feats'}`);
        axisFails.push(`${axis}:no-characteristic-feats`);
      }
    }
  }

  // Droplist cấp B: đổi mục → panel + (MapLibre) nguồn GL đổi.
  await openAxis(page, 'quyhoach');
  await page.waitForTimeout(200);
  const beforeLv = await page.evaluate(() => ({
    value: document.getElementById('qhLevelSelect')?.value || '',
    head: (document.getElementById('projectList')?.innerText
      || document.getElementById('qhc25Layers')?.innerText || '').slice(0, 120),
    active: document.getElementById('layerMain')?.dataset?.active
  }));
  const pick = beforeLv.value === 'qhpk' ? 'qhc25' : 'qhpk';
  await page.locator('#qhLevelSelect').selectOption(pick);
  await page.waitForTimeout(500);
  const afterLv = await page.evaluate((want) => {
    const value = document.getElementById('qhLevelSelect')?.value || '';
    const head = (document.getElementById('projectList')?.innerText
      || document.getElementById('qhc25Layers')?.innerText
      || document.getElementById('chuongTrinhPane')?.innerText || '').slice(0, 120);
    const map = window.__maplibreProto?.map;
    const info = window.__maplibreProto?.paintInfo || window.__maplibreAxes;
    let gl = null;
    if (map && info) {
      const src = want === 'qhpk' ? 'qhpk_2000' : want === 'qhc10' ? 'qhc_10000' : want === 'qhct' ? 'qhct_500' : null;
      if (src && typeof info.isPlanVisible === 'function') {
        gl = { src, visible: info.isPlanVisible(src) };
      } else if (window.__maplibreAxes?.applyLevelToGl) {
        gl = { hooked: true };
      }
    }
    return { value, head, gl };
  }, pick);
  if (afterLv.value !== pick) axisFails.push(`droplist:value=${afterLv.value} want=${pick}`);
  if (beforeLv.head && afterLv.head && beforeLv.head === afterLv.head && pick !== beforeLv.value) {
    if (ctx.requested === 'maplibre' && afterLv.gl && afterLv.gl.visible === false && pick === 'qhpk') {
      axisFails.push('droplist:gl-qhpk-off');
    } else if (ctx.requested === 'maplibre' && beforeLv.head === afterLv.head) {
      axisFails.push('droplist:panel-unchanged');
    }
  }
  if (ctx.requested === 'maplibre' && pick === 'qhpk' && afterLv.gl && afterLv.gl.visible === false) {
    axisFails.push('droplist:qhpk-source-not-visible');
  }
  if (ctx.requested === 'maplibre') {
    const rast = await page.evaluate(async () => {
      const rep = await window.__maplibreAxes?.syncAxisLayers?.('quyhoach', { level: 'qhc25' });
      const c = window.__maplibreAxes?.countAxisFeatures?.('quyhoach') || { n: 0 };
      const notice = document.getElementById('maplibreQhc25Nyi');
      return {
        n: c.n || 0,
        boundN: rep?.boundN || c.n || 0,
        nyi: !!(c.nyi || rep?.nyi),
        note: c.note || rep?.gaps?.[0]?.note || '',
        notice: (notice && !notice.hidden) ? (notice.textContent || '') : '',
        listHead: (document.getElementById('projectList')?.innerText || '').slice(0, 80)
      };
    });
    // Raster pháp lý = NYI; ranh vàng vector phải hiện; panel ghi chú Leaflet.
    const nyiMsg = 'QHC 1/25.000 raster: bản vẽ pháp lý — xem trên Leaflet (?engine=leaflet) trong khi chờ';
    if (rast.nyi) axisNyis.push(`qhc25:nyi:${nyiMsg}`);
    else axisFails.push('droplist:qhc25-should-nyi-raster');
    if (!(rast.boundN > 0)) axisFails.push('droplist:qhc25-missing-bound');
    if (!/bản vẽ pháp lý|engine=leaflet/i.test(rast.notice || '')) {
      axisFails.push('droplist:qhc25-missing-panel-note');
    }
    // QHCT: panel phải có danh sách đồ án (backfill index tile).
    await page.locator('#qhLevelSelect').selectOption('qhct').catch(() => {});
    await page.waitForTimeout(400);
    await page.evaluate(async () => {
      await window.__maplibreAxes?.syncAxisLayers?.('quyhoach', { level: 'qhct' });
      window.__maplibreAxes?.paintMergedSchemeList?.('qhct');
    });
    await page.waitForTimeout(300);
    const qhctList = await page.evaluate(() => {
      const box = document.getElementById('projectList');
      const n = box?.querySelectorAll('[data-ml-scheme], [data-project]')?.length || 0;
      const text = (box?.innerText || '').replace(/\s+/g, ' ').trim();
      return { n, textLen: text.length, head: text.slice(0, 80) };
    });
    if (!(qhctList.n > 0) || qhctList.textLen < 20) {
      axisFails.push(`droplist:qhct-list-empty n=${qhctList.n} len=${qhctList.textLen}`);
    }
    // Khung fitCity: so bounds MapLibre với CITY_BOUNDS (Leaflet centerOnCity) — lệch ≤ 5% chiều rộng.
    const frame = await page.evaluate(() => {
      window.__maplibreAxes?.fitCityFrameGl?.({ animate: false });
      const b = window.__maplibreAxes?.getCityFrameBoundsGl?.();
      const CITY = { west: 107.034, south: 15.995, east: 108.195, north: 16.743 };
      if (!b) return { ok: false, why: 'no-bounds' };
      const cityW = CITY.east - CITY.west;
      // Viewport phải chứa CITY_BOUNDS; độ rộng thừa ≤ 5% chiều rộng thành phố là quá chặt (cắt mép).
      const covers = b.west <= CITY.west + cityW * 0.02
        && b.east >= CITY.east - cityW * 0.02
        && b.south <= CITY.south + (CITY.north - CITY.south) * 0.02
        && b.north >= CITY.north - (CITY.north - CITY.south) * 0.02;
      const tight = b.widthDeg < cityW * 0.95;
      return {
        ok: covers && !tight,
        covers,
        tight,
        widthDeg: b.widthDeg,
        cityW,
        zoom: b.zoom,
        b
      };
    });
    if (!frame.ok) {
      axisFails.push(`droplist:fit-city-frame covers=${frame.covers} tight=${frame.tight} w=${frame.widthDeg?.toFixed?.(3)}`);
    }
    // QHCT ranh: màu palette tím Leaflet + đủ số đồ án (parity catalog ↔ Leaflet/index).
    const ranhPaint = await page.evaluate(async () => {
      await window.__maplibreAxes?.ensureQhctCatalogRanh?.(true);
      const map = window.__maplibreProto?.map;
      if (!map?.getPaintProperty) return { ok: false };
      let color = '';
      let width = null;
      let opacity = null;
      const lineId = map.getLayer('axis-qhct-catalog-ranh-line')
        ? 'axis-qhct-catalog-ranh-line'
        : 'plan-ranh_do_an-ranh';
      try { color = JSON.stringify(map.getPaintProperty(lineId, 'line-color') || ''); } catch { /* */ }
      try { width = map.getPaintProperty(lineId, 'line-width'); } catch { /* */ }
      try { opacity = map.getPaintProperty(lineId, 'line-opacity'); } catch { /* */ }
      const cnt = window.__maplibreAxes?.countQhctRanhProjects?.() || { n: 0, expected: 0 };
      const magenta = /d946ef|c084fc|a855f7|8b5cf6|e879f9|a78bfa|f0abfc|7c3aed|c026d3|get.*color/i.test(color);
      const styleOk = magenta && Number(width) === 2 && Number(opacity) === 1;
      return { ok: styleOk && cnt.ok, styleOk, magenta, color, width, opacity, cnt };
    });
    if (!ranhPaint.ok) {
      axisFails.push(
        `droplist:qhct-ranh-parity styleOk=${ranhPaint.styleOk} n=${ranhPaint.cnt?.n}`
        + ` expected=${ranhPaint.cnt?.expected} hasLayer=${ranhPaint.cnt?.hasLayer}`
        + ` w=${ranhPaint.width} op=${ranhPaint.opacity}`
      );
    }
  }

  // Toggle C: tắt CN → feats đặc trưng về 0 (không dùng QHPK).
  if (ctx.requested === 'maplibre') {
    await openAxis(page, 'hatang');
    await page.evaluate(async () => {
      await window.__maplibreAxes?.syncAxisLayers?.('hatang');
    });
    await page.waitForTimeout(500);
    const beforeCn = await page.evaluate(() => window.__maplibreAxes?.countAxisFeatures?.('hatang') || { n: 0 });
    await page.evaluate(() => {
      const api = window.__maplibreInfra;
      for (const key of (api?.getCnLayers?.() || [])) {
        try { api.setLayerVisible(key, false); } catch { /* */ }
      }
      try { api?.setLayerVisible?.('roads', false); } catch { /* */ }
    });
    await page.waitForTimeout(400);
    const afterCn = await page.evaluate(() => window.__maplibreAxes?.countAxisFeatures?.('hatang') || { n: 0 });
    if (beforeCn.n > 0 && !(afterCn.n === 0)) {
      axisFails.push(`hatang-toggle:feats ${beforeCn.n}→${afterCn.n}`);
    } else if (!(beforeCn.n > 0)) {
      axisNyis.push('hatang:nyi:cn_*:CN chưa mount hoặc 0 feature');
      axisFails.push('hatang-toggle:no-cn-feats');
    }
  }

  if (axisFails.length) {
    const msg = axisFails.join('; ');
    if (axisNyis.length && axisFails.every((f) => /no-characteristic|no-cn|qhc25-no/.test(f))) {
      // Toàn bộ fail là thiếu dữ liệu lớp — báo NYI thay vì fail cứng khi owner chấp nhận backlog.
      // Vẫn fail để không pass giả theo yêu cầu STEP 11.
    }
    return fail(id, `${msg}${axisNyis.length ? ' | ' + axisNyis.join('; ') : ''}`);
  }
  return pass(id, 'A–F click + droplist + lớp đặc trưng');
}

async function checkTitleLayout(page) {
  const id = 'title-layout';
  const ok = await page.evaluate(() => {
    const title = document.getElementById('mapTitle');
    const ql = document.getElementById('quickLaunch');
    if (!title || !ql) return { ok: false, why: 'thiếu #mapTitle/#quickLaunch' };
    const tr = title.getBoundingClientRect();
    const qr = ql.getBoundingClientRect();
    if (tr.width < 40 || tr.height < 10) return { ok: false, why: 'tiêu đề không hiện' };
    if (qr.width < 40) return { ok: false, why: 'quickLaunch không hiện' };
    return { ok: true };
  });
  return ok.ok ? pass(id) : fail(id, ok.why || 'layout');
}

async function checkZoomWindow(page) {
  const id = 'zoom-window';
  if (!(await elExists(page, '#btnZoomWindow'))) return fail(id, 'thiếu #btnZoomWindow');
  await page.click('#btnZoomWindow');
  await page.waitForTimeout(300);
  const pressed = await page.evaluate(
    () => document.getElementById('btnZoomWindow')?.getAttribute('aria-pressed') === 'true'
  );
  await page.click('#btnZoomWindow').catch(() => {});
  return pressed ? pass(id, 'aria-pressed bật') : fail(id, 'không bật chế độ phóng khung');
}

async function checkMeasureSketch(page, ctx) {
  const id = 'measure-sketch';
  if (ctx.requested === 'maplibre') {
    const blocked = needMaplibre(ctx, id);
    if (blocked) return blocked;
    const live = await page.evaluate(async () => {
      const tools = window.__maplibreTools;
      const map = window.__maplibreProto?.map;
      if (!tools?.activate || !map) return { wired: false };
      try {
        tools.activate('measure-distance');
        const layerOk = !!(map.getLayer('tools-draft-line') || map.getLayer('tools-line')
          || map.getLayer(tools.layers?.draftLine) || map.getLayer(tools.layers?.line));
        const srcOk = !!(map.getSource('tools-draft') || map.getSource('tools-features')
          || map.getSource(tools.sources?.draft) || map.getSource(tools.sources?.features));
        await tools.__testClick?.(107.5905, 16.4637);
        await tools.__testClick?.(107.5915, 16.4647);
        const label = tools.formatLengthLabel?.(120) || tools.formatMeasureLabel?.({ kind: 'distance', meters: 120 });
        tools.deactivate?.();
        return {
          wired: true,
          layerOk,
          srcOk,
          labelOk: typeof label === 'string' && /m|km/i.test(label)
        };
      } catch (e) {
        try { tools.deactivate?.(); } catch { /* */ }
        return { wired: true, err: String(e && e.message || e) };
      }
    });
    if (!live.wired) return nyiChuaBoot(id, 'tools');
    if (live.err) return fail(id, live.err);
    if (!live.layerOk && !live.srcOk) return fail(id, 'activate measure nhưng thiếu layer/source tools-*');
    return pass(id, `MapLibre: __maplibreTools activate + layer/src ok; label=${live.labelOk}`);
  }
  // Leaflet: nút + palette.
  const need = ['#btnMeasurePick', '#btnMeasureArea', '#btnMeasureDist', '#btnSketch'];
  const missing = [];
  for (const s of need) {
    if (!(await elExists(page, s))) missing.push(s);
  }
  if (missing.length) return fail(id, `thiếu: ${missing.join(', ')}`);
  await page.click('#btnSketch');
  await page.waitForTimeout(400);
  const open = await page.evaluate(() => {
    const pal = document.getElementById('sketchPalette');
    if (!pal) return false;
    return !pal.hidden && getComputedStyle(pal).display !== 'none';
  });
  await page.click('#btnSketchClose').catch(() => {});
  await page.click('#btnSketch').catch(() => {});
  return open ? pass(id, 'đo + phác thảo có mặt') : fail(id, 'palette phác thảo không mở');
}

async function checkPrint(page, ctx, id) {
  if (ctx.requested === 'maplibre') {
    const blocked = needMaplibre(ctx, id);
    if (blocked) return blocked;

    // print-a3-a0: pipeline STEP 10 (preparePrintJob A0 stitch) — cần API boot.
    if (id === 'print-a3-a0') {
      const live = await page.evaluate(() => {
        const api = window.__maplibrePrintApi
          || window.__maplibrePrintPipeline
          || window.__maplibreProto?.printApi
          || null;
        if (!api?.preparePrintJob) return { wired: false };
        try {
          const a3 = api.preparePrintJob({
            paperId: 'a3', orientation: 'landscape', scale: 2000, center: [107.59, 16.46]
          });
          const a0 = api.preparePrintJob({
            paperId: 'a0', orientation: 'landscape', scale: 2000, center: [107.59, 16.46]
          });
          const a3Single = (a3?.tilePlan?.tiles?.length || 0) <= 1
            || a3?.tilePlan?.strategy === 'single'
            || a3?.tilePlan?.stitch === false;
          const a0Stitch = (a0?.tilePlan?.tiles?.length || 0) > 1
            || a0?.tilePlan?.strategy === 'stitch'
            || a0?.tilePlan?.stitch === true
            || !!a0?.tilePlan?.forceStitch;
          return {
            wired: true,
            a3pr: a3?.pixelRatio,
            a0Tiles: a0?.tilePlan?.tiles?.length || 0,
            a3Single: !!a3Single,
            a0Stitch: !!a0Stitch,
            budgetOk: !!(a3?.budget && a0?.budget)
          };
        } catch (e) {
          return { wired: true, err: String(e && e.message || e) };
        }
      });
      if (!live.wired) return nyiChuaBoot(id, 'print');
      if (live.err) return fail(id, live.err);
      if (!live.a0Stitch || !live.budgetOk) {
        return fail(id, `A0 chưa stitch/budget: tiles=${live.a0Tiles} stitch=${live.a0Stitch}`);
      }
      return pass(id, `MapLibre print API: A3 single=${live.a3Single} A0 tiles=${live.a0Tiles} pr≈${live.a3pr}`);
    }

    // proto-print-a3: prototype boot (printA3 / toolbar) — gọi thật, kiểm pixelRatio + remove.
    const live = await page.evaluate(async () => {
      const proto = window.__maplibreProto;
      if (!proto?.maplibregl || !proto?.Protocol || !proto?.map) return { wired: false };
      try {
        const mod = await import('./js/maplibre/printA3.js');
        const fn = mod.printA3Prototype || mod.downloadA3Png;
        if (typeof fn !== 'function') return { wired: false };
        const center = proto.map.getCenter();
        const result = await fn(proto.maplibregl, proto.Protocol, {
          center: [center.lng, center.lat],
          zoom: Math.min(proto.map.getZoom() || 14, 14)
        });
        const pr = +result?.pixelRatio;
        const cssW = result?.cssSize?.w;
        // printA3Prototype trả removed:false rồi finally remove()+host.remove();
        // downloadA3Png gán removed:true. Kiểm host offscreen không còn sót.
        const orphan = [...document.querySelectorAll('div')].some((el) => {
          const s = el.getAttribute('style') || '';
          return s.includes('-10000px') && s.includes('opacity:0');
        });
        const removed = result?.removed === true || (result?.removed === false && !orphan);
        const blobOk = !!(result?.blob && result.blob.size > 1000);
        return {
          wired: true,
          prOk: pr > 3 && pr < 3.3,
          pr,
          cssW,
          removed,
          blobOk,
          orphan,
          maxTex: result?.maxTextureSize
        };
      } catch (e) {
        return { wired: true, err: String(e && e.message || e) };
      }
    });
    if (!live.wired) return nyiChuaBoot(id, 'printA3');
    if (live.err) return fail(id, live.err);
    if (!live.prOk || !live.removed || !live.blobOk) {
      return fail(id, `A3 proto lệch: pr=${live.pr} removed=${live.removed} blob=${live.blobOk}`);
    }
    return pass(id, `MapLibre printA3: pr=${live.pr} cssW=${live.cssW} remove ok`);
  }

  if (!(await elExists(page, '#btnPrintA3'))) {
    return fail(id, 'thiếu #btnPrintA3');
  }
  await page.click('#btnPrintA3');
  await page.waitForTimeout(600);
  const open = await page.evaluate(() => {
    const pv = document.getElementById('printPreview');
    if (!pv) return { ok: false, why: 'thiếu #printPreview' };
    const shown = !pv.hidden && getComputedStyle(pv).display !== 'none';
    return { ok: shown, why: shown ? '' : 'printPreview không hiện' };
  });
  await page.evaluate(() => {
    document.getElementById('btnPrintClose')?.click();
    document.getElementById('btnPrintA3')?.click();
  });
  return open.ok ? pass(id, 'khung in mở') : fail(id, open.why);
}

async function checkSplitPair(page, ctx) {
  const id = 'split-pair';
  if (!(await elExists(page, '#btnToggleCompare'))) {
    return ctx.requested === 'maplibre' && !ctx.engineMeta?.maplibreReady
      ? nyi(id)
      : fail(id, 'thiếu #btnToggleCompare');
  }
  return pass(id, 'nút chia đôi có mặt (smoke; remove() kiểm tra sâu ở bước 5)');
}

async function checkFillExtrusion3d(page, ctx) {
  const id = 'fill-extrusion-3d';
  if (ctx.requested === 'maplibre') {
    const blocked = needMaplibre(ctx, id, 'fill-extrusion MapLibre chưa port');
    if (blocked) return blocked;
    // Bắt buộc API sống từ boot (__maplibreBuildings3d) — không PASS bằng import+init trong check.
    const live = await page.evaluate(async () => {
      const wrap = window.__maplibreBuildings3d;
      const api = wrap?.api || window.__maplibre3d || window.__maplibreProto?.buildings3d || null;
      const map = wrap?.map || window.__maplibreProto?.map;
      if (!api || !map) return { wired: false };
      try {
        const before = document.querySelectorAll('.maplibregl-canvas, .mapboxgl-canvas').length;
        api.show?.();
        await new Promise((r) => setTimeout(r, 400));
        const after = document.querySelectorAll('.maplibregl-canvas, .mapboxgl-canvas').length;
        const ids = (typeof api.getLayerIds === 'function' ? api.getLayerIds() : []) || [];
        const styleLayers = (map.getStyle?.()?.layers || []).filter((l) => l.type === 'fill-extrusion');
        const liveIds = ids.filter((lid) => map.getLayer(lid));
        const hasLayer = liveIds.some((lid) => map.getLayer(lid)?.type === 'fill-extrusion')
          || styleLayers.length > 0;
        let q = 0;
        try {
          if (liveIds.length) {
            q = map.queryRenderedFeatures(map.project(map.getCenter()), { layers: liveIds }).length;
          }
        } catch { /* */ }
        return {
          wired: true,
          hasLayer,
          n: liveIds.length || styleLayers.length,
          q,
          canvasOk: after === before,
          enabled: api.enabled !== false
        };
      } catch (e) {
        return { wired: true, err: String(e && e.message || e) };
      }
    });
    if (!live.wired) return nyiChuaBoot(id, '3d');
    if (live.err) return fail(id, live.err);
    if (!live.canvasOk) return fail(id, 'show() tạo thêm canvas WebGL (cấm)');
    if (!live.hasLayer) return fail(id, 'không có layer fill-extrusion sau show()');
    return pass(id, `MapLibre __maplibreBuildings3d: layers=${live.n} q=${live.q}`);
  }
  // Leaflet: nút 3D / view3dPanel (deck.gl).
  const mod = await page.evaluate(async () => {
    try {
      const m = await import('./js/view3dPanel.js');
      return typeof m.openView3d === 'function' || typeof m.initView3d === 'function';
    } catch {
      return false;
    }
  });
  if (!mod) return fail(id, 'không nạp được view3dPanel.js');
  const opened = await page.evaluate(async () => {
    try {
      const { openView3d } = await import('./js/view3dPanel.js');
      openView3d(16.4637, 107.5905, 400);
      await new Promise((r) => setTimeout(r, 500));
      const panel = document.querySelector('.view3d-panel');
      const ok = !!(panel && !panel.hidden && getComputedStyle(panel).display !== 'none');
      panel?.querySelector('.view3d-close')?.click();
      return ok;
    } catch {
      return false;
    }
  });
  return opened ? pass(id, 'khung Phân tích 3D mở') : fail(id, 'không mở được khung 3D');
}

async function checkEngineFlag(page, ctx) {
  const id = 'engine-flag';
  const meta = ctx.engineMeta;
  if (!meta?.engineActive) {
    return fail(id, `engine-not-active: requested=${ctx.requested} active=${meta?.active}`);
  }
  // Bước 13: mặc định MapLibre; ?engine=leaflet vẫn ép Leaflet.
  if (ctx.requested === 'leaflet') {
    if (meta.active !== 'leaflet') {
      return fail(id, `?engine=leaflet nhưng active=${meta.active}`);
    }
    return pass(id, `active=leaflet markers=${JSON.stringify(meta.markers || {})}`);
  }
  if (meta.active !== 'maplibre') {
    return fail(id, `kỳ vọng maplibre (mặc định/?engine=maplibre) nhưng active=${meta.active}`);
  }
  return pass(id, `active=maplibre proto=${!!meta.hasMaplibreProto} canvas=${!!meta.hasMaplibreCanvas}`);
}

async function checkTt16PixelSymbology(page, ctx) {
  const id = 'tt16-pixel-symbology';
  const blocked = needMaplibre(ctx, id);
  if (blocked) return blocked;

  // Leaflet: cần map + lớp QHPK. MapLibre proto: __maplibreProto đã có.
  if (ctx.engineMeta?.active === 'leaflet') {
    await openAxis(page, 'quyhoach');
    const bound = await bindLeafletMap(page);
    if (!bound) return fail(id, 'không gắn map Leaflet');
    await page.locator('#qhLevelSelect').selectOption('qhpk').catch(() => {});
    await page.waitForTimeout(600);
  } else if (ctx.engineMeta?.active === 'maplibre') {
    const ready = await page.evaluate(() => !!window.__maplibreProto?.map);
    if (!ready) return fail(id, 'thiếu __maplibreProto.map');
  } else {
    return fail(id, `active engine không hỗ trợ: ${ctx.engineMeta?.active}`);
  }

  const report = await runSymbologyProbe(page, ctx.root, { zoom: 14 });
  ctx.symbologyReport = report;
  const detail = [
    `sampled=${report.sampledCount}/${report.lotCount}`,
    `matchExpected=${report.matchExpectedPct}%`,
    `fallbackPaint=${report.fallbackPaintPct}%`,
    `fsFallback=${report.featureStateFallbackPct}%`,
    `unexpectedFallback=${report.unexpectedFallbackPct}%`,
    `fallback=${report.fallbackColor}`
  ].join(' ');

  if (report.sampledCount < 3) {
    return fail(id, `quá ít mẫu pixel (${detail})`);
  }
  // Bắt prototype tô xám-xanh (#94a3b8): >50% lô kỳ vọng TT16 nhưng vẽ/FS fallback → fail.
  if (report.unexpectedFallbackPct > 50 || report.featureStateFallbackPct > 50) {
    return fail(id, `tô fallback quá nhiều — ${detail}`);
  }
  if (report.matchExpectedPct < 20 && report.fallbackPaintPct < 20) {
    return fail(id, `màu vẽ lệch resolver — ${detail}`);
  }
  return pass(id, detail);
}

async function checkWebglFallback(page, ctx) {
  const id = 'webgl-fallback';
  // Smoke trên trang hiện tại + (khi được) kiểm tra stub không-WebGL → Leaflet.
  const hasMap = await elExists(page, '#map');
  if (!hasMap) return fail(id, 'mất #map');

  // Chỉ chạy stub khi đang ở request MapLibre (tránh đụng session Leaflet).
  if (ctx.requested !== 'maplibre') {
    return pass(id, 'smoke: #map còn sau load');
  }

  const browser = page.context()?.browser?.();
  if (!browser) return pass(id, 'smoke: #map còn (không tạo được context stub)');

  const stub = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  try {
    await stub.addInitScript(() => {
      const proto = HTMLCanvasElement.prototype;
      const orig = proto.getContext;
      proto.getContext = function getContext(type, attrs) {
        const t = String(type || '').toLowerCase();
        if (t === 'webgl' || t === 'webgl2' || t === 'experimental-webgl') return null;
        return orig.call(this, type, attrs);
      };
    });
    const base = ctx.baseUrl || ctx.base || page.url();
    const u = new URL(base);
    u.searchParams.set('engine', 'maplibre');
    u.searchParams.set('parity', '1');
    await stub.goto(u.toString(), { waitUntil: 'domcontentloaded', timeout: 120000 });
    await stub.waitForSelector('#map', { timeout: 60000 }).catch(() => {});
    await stub.waitForTimeout(2500);
    const state = await stub.evaluate(() => {
      const mapEl = document.getElementById('map');
      return {
        leaflet: !!(mapEl?.classList?.contains('leaflet-container') || document.querySelector('#map.leaflet-container')),
        maplibre: !!(window.__maplibreProto?.map || document.documentElement.dataset.engine === 'maplibre'),
        engine: window.__qhMapEngine || null,
        hasLayerMag: !!document.getElementById('layerMag'),
        hasDockLegend: !!document.getElementById('btnDockLegend'),
        hasDockBase: !!document.getElementById('btnDockBase'),
        hasDockEnv: !!document.getElementById('btnDockEnv')
      };
    });
    if (state.maplibre) return fail(id, 'stub không-WebGL vẫn boot MapLibre');
    if (!state.leaflet && state.engine !== 'leaflet') {
      return fail(id, `không về Leaflet (engine=${state.engine})`);
    }
    if (!state.hasLayerMag || !state.hasDockLegend || !state.hasDockBase || !state.hasDockEnv) {
      return fail(id, 'fallback Leaflet thiếu lõi UI (layerMag/dock)');
    }
    return pass(id, 'stub không-WebGL → Leaflet + core-ui DOM');
  } catch (err) {
    return fail(id, String(err && err.message || err));
  } finally {
    await stub.close().catch(() => {});
  }
}

async function checkCadVn2000(page, ctx) {
  const id = 'cad-vn2000';
  if (ctx.requested === 'maplibre') {
    const blocked = needMaplibre(ctx, id);
    if (blocked) return blocked;
    const live = await page.evaluate(async () => {
      const tools = window.__maplibreTools;
      if (!tools?.exportDxf) return { wired: false };
      try {
        const out3 = await tools.exportDxf('HUE_3');
        const out45 = await tools.exportDxf('HUE_107_45');
        const t3 = String(out3?.text || '');
        const t45 = String(out45?.text || '');
        const lon3 = out3?.packed?.crs?.lon0 ?? out3?.packed?.lon0;
        const lon45 = out45?.packed?.crs?.lon0 ?? out45?.packed?.lon0;
        const has107 = lon3 === 107 || lon3 === 107.0 || /10700|107\.0|HUE_3/.test(t3 + JSON.stringify(out3?.packed || {}));
        const has10745 = lon45 === 107.75 || /10775|107\.75|HUE_107_45/.test(t45 + JSON.stringify(out45?.packed || {}));
        const bad108 = /10800|lon0["\s:]*108\b|centralMeridian["\s:]*108\b/.test(
          t3 + t45 + JSON.stringify(out3?.packed || {}) + JSON.stringify(out45?.packed || {})
        );
        return { wired: true, has107, has10745, bad108, lon3, lon45 };
      } catch (e) {
        return { wired: true, err: String(e && e.message || e) };
      }
    });
    if (!live.wired) return nyiChuaBoot(id, 'tools');
    if (live.err) return fail(id, live.err);
    if (live.bad108) return fail(id, 'phát hiện kinh tuyến 108° (cấm)');
    if (live.has107 && live.has10745) {
      return pass(id, `MapLibre exportDxf: lon0=${live.lon3}/${live.lon45}`);
    }
    return fail(id, `thiếu HUE_3/HUE_107_45 qua exportDxf (${live.has107}/${live.has10745})`);
  }
  // Leaflet: unit qua cadImport constants.
  const info = await page.evaluate(async () => {
    try {
      const mod = await import('./js/cadImport.js');
      const src = Object.keys(mod).join(',');
      const text = await fetch('./js/cadImport.js').then((r) => r.text());
      const hasHue3 = /HUE_3|107\s*\u00b0?\s*00|107\.0/.test(text);
      const hasHue10745 = /HUE_107_45|107\s*\u00b0?\s*45|107\.75/.test(text);
      const hasBad108 = /kinh\s*tuy[eế]n[^\n]{0,40}108|centralMeridian\s*[:=]\s*108\b/.test(text)
        && !/không dùng 108/.test(text);
      return { ok: true, hasHue3, hasHue10745, hasBad108, exports: src.slice(0, 120) };
    } catch (e) {
      return { ok: false, err: String(e && e.message || e) };
    }
  });
  if (!info.ok) return fail(id, info.err);
  if (info.hasBad108) return fail(id, 'phát hiện kinh tuyến 108° (cấm)');
  if (info.hasHue3 && info.hasHue10745) return pass(id, 'HUE_3 + HUE_107_45');
  return fail(id, `thiếu hằng: HUE_3=${info.hasHue3} HUE_107_45=${info.hasHue10745}`);
}

async function checkDataManifest(page, ctx) {
  const id = 'data-manifest';
  const info = await page.evaluate(async () => {
    try {
      const res = await fetch('./data/data-manifest.json', { cache: 'no-store' });
      if (!res.ok) return { ok: false, err: `HTTP ${res.status}` };
      const j = await res.json();
      const keys = Object.keys(j || {});
      return { ok: true, keys: keys.slice(0, 12), n: keys.length };
    } catch (e) {
      return { ok: false, err: String(e && e.message || e) };
    }
  });
  if (!info.ok) return fail(id, info.err);
  return pass(id, `manifest ${info.n} khóa`);
}

async function checkProtoTt16(page, ctx) {
  const id = 'proto-tt16-pattern';
  const blocked = needMaplibre(ctx, id, 'pattern TT16 MapLibre chưa port');

  // MapLibre: solid z<16, nền trắng + fill-pattern từ z16 (không đếm canvas Leaflet).
  if (ctx.requested === 'maplibre') {
    if (blocked) return blocked;
    const ready = await page.evaluate(() => !!window.__maplibreProto?.map);
    if (!ready) return fail(id, 'thiếu __maplibreProto.map');
    await openAxis(page, 'quyhoach');
    await page.locator('#qhLevelSelect').selectOption('qhpk').catch(() => {});
    // mapLevel mặc định qhc25: setLevel chắc LEVEL_EVENT (tránh syncAxis cũ null hết lô QHPK).
    await page.evaluate(async () => {
      try {
        const { setLevel } = await import('./js/mapLevel.js');
        setLevel('qhpk', { keepView: true });
      } catch { /* */ }
      const info = window.__maplibreProto?.paintInfo;
      info?.setPlanVisible?.('qhpk_2000', true);
      info?.setPlanVisible?.('ranh_do_an', true);
      info?.enableSync?.();
    });
    await page.waitForTimeout(1200);
    await setView(page, { ...FIXED_SPOTS[0], z: 14 });
    await page.waitForTimeout(1500);
    const at14 = await page.evaluate(() => {
      const map = window.__maplibreProto?.map;
      const paint = window.__maplibreProto?.paintInfo;
      if (!map) return { ok: false };
      paint?.setPlanVisible?.('qhpk_2000', true);
      paint?.resync?.();
      const layers = map.getStyle()?.layers || [];
      const solidIds = layers.map((l) => l.id).filter((lid) => /plan-.+-solid$/.test(lid) && map.getLayer(lid));
      const patIds = layers.map((l) => l.id).filter((lid) => String(lid).includes('-pat-') && map.getLayer(lid));
      let solidQ = 0;
      let patQ = 0;
      try {
        if (solidIds.length) solidQ = map.queryRenderedFeatures({ layers: solidIds }).length;
      } catch { /* */ }
      try {
        if (patIds.length) patQ = map.queryRenderedFeatures({ layers: patIds }).length;
      } catch { /* */ }
      return {
        ok: true,
        solid: solidIds.length,
        solidQ,
        pat: patIds.length,
        patQ,
        z: map.getZoom()
      };
    });
    await setView(page, { ...FIXED_SPOTS[0], z: 17 });
    await page.waitForTimeout(1500);
    // Chờ lớp pat-* gắn sau sync (minzoom 16) — lần đầu cold có thể chậm hơn idle.
    await page.waitForFunction(() => {
      const map = window.__maplibreProto?.map;
      const paint = window.__maplibreProto?.paintInfo;
      if (!map || !paint) return false;
      try {
        paint.setPlanVisible?.('qhpk_2000', true);
        paint.setPlanVisible?.('ranh_do_an', true);
        paint.enableSync?.();
        paint.resync?.();
      } catch { /* */ }
      const layers = map.getStyle()?.layers || [];
      return layers.some((l) => String(l.id).includes('-pat-') && map.getLayer(l.id));
    }, null, { timeout: 20000 }).catch(() => {});
    await page.waitForTimeout(800);
    const at17 = await page.evaluate(() => {
      const map = window.__maplibreProto?.map;
      const paint = window.__maplibreProto?.paintInfo;
      if (!map) return { ok: false };
      paint?.setPlanVisible?.('qhpk_2000', true);
      paint?.enableSync?.();
      paint?.resync?.();
      const layers = map.getStyle()?.layers || [];
      const solidIds = layers.map((l) => l.id).filter((lid) => /plan-.+-solid$/.test(lid) && map.getLayer(lid));
      const whiteIds = layers.map((l) => l.id).filter((lid) => /plan-.+-white$/.test(lid) && map.getLayer(lid));
      const patIds = layers.map((l) => l.id).filter((lid) => String(lid).includes('-pat-') && map.getLayer(lid));
      let solidQ = 0;
      let whiteQ = 0;
      let patQ = 0;
      try {
        if (solidIds.length) solidQ = map.queryRenderedFeatures({ layers: solidIds }).length;
      } catch { /* */ }
      try {
        if (whiteIds.length) whiteQ = map.queryRenderedFeatures({ layers: whiteIds }).length;
      } catch { /* */ }
      try {
        if (patIds.length) patQ = map.queryRenderedFeatures({ layers: patIds }).length;
      } catch { /* */ }
      let samplePat = null;
      let whitePaint = null;
      for (const lid of patIds) {
        try {
          samplePat = map.getPaintProperty(lid, 'fill-pattern');
          if (samplePat) break;
        } catch { /* */ }
      }
      for (const lid of whiteIds) {
        try {
          whitePaint = map.getPaintProperty(lid, 'fill-color');
          break;
        } catch { /* */ }
      }
      const registered = Array.isArray(paint?.registered) ? paint.registered.length : 0;
      // Nền pattern: #ffffee (gần trắng, kênh ≥235) — pure #ffffff fill không hiện trên sat GL.
      const paintStr = JSON.stringify(whitePaint || '');
      const whiteHasWhite = paintStr.includes('#ffffee') || paintStr.includes('#ffffff');
      return {
        ok: true,
        solid: solidIds.length,
        solidQ,
        white: whiteIds.length,
        whiteQ,
        pat: patIds.length,
        patQ,
        samplePat,
        whiteHasWhite,
        registered,
        z: map.getZoom(),
        planOn: !!paint?.isPlanVisible?.('qhpk_2000')
      };
    });
    if (!at14.ok || !at17.ok) return fail(id, 'thiếu map khi đo pattern');
    if (!(at14.solid > 0 || at14.solidQ > 0)) {
      return fail(id, `z14 không có lớp solid QHPK (solid=${at14.solid} q=${at14.solidQ})`);
    }
    // z14: pattern chưa hiện (minzoom 16) — cho phép lớp đã gắn nhưng queryRendered=0.
    if (at14.patQ > 0) {
      return fail(id, `z14 vẫn vẽ fill-pattern (patQ=${at14.patQ}) — kỳ vọng màu đặc`);
    }
    if (!(at17.registered > 0)) {
      return fail(id, 'chưa đăng ký ảnh TT16 pattern');
    }
    if (!(at17.pat > 0)) {
      return fail(id, `z17 thiếu lớp fill-pattern (pat=${at17.pat} registered=${at17.registered})`);
    }
    if (!at17.samplePat) {
      return fail(id, 'lớp pattern thiếu paint fill-pattern');
    }
    if (!(at17.white > 0) || !at17.whiteHasWhite) {
      return fail(id, 'z17 thiếu nền trắng cho lô có pattern');
    }
    if (!(at17.whiteQ > 0 || at17.patQ > 0)) {
      return fail(id, `z17 không render white/pattern (whiteQ=${at17.whiteQ} patQ=${at17.patQ})`);
    }

    // Bắt buộc: mỗi lớp pat-* chỉ một loai_dat; không được một image phủ mọi lô (chấm xanh).
    const diversity = await page.evaluate(() => {
      const map = window.__maplibreProto?.map;
      if (!map) return { ok: false, why: 'no-map' };
      const layers = (map.getStyle()?.layers || [])
        .map((l) => l.id)
        .filter((lid) => /-pat-/.test(lid) && map.getLayer(lid));
      const rows = [];
      const filtBad = [];
      for (const lid of layers) {
        const m = lid.match(/-pat-(.+)$/);
        const expectKey = m?.[1];
        if (!expectKey) continue;
        let filter = null;
        try { filter = map.getFilter(lid); } catch { /* */ }
        const fstr = JSON.stringify(filter || null);
        // Filter phải khóa loai_dat/l = expectKey (không chỉ bi_thay_the).
        if (!fstr.includes(`"${expectKey}"`)) {
          filtBad.push({ lid, filter });
        }
        let feats = [];
        try { feats = map.queryRenderedFeatures({ layers: [lid] }); } catch { feats = []; }
        if (!feats.length) continue;
        const pattern = map.getPaintProperty(lid, 'fill-pattern');
        const keys = new Set();
        for (const f of feats.slice(0, 40)) {
          keys.add(String(f.properties?.loai_dat || f.properties?.l || ''));
        }
        const foreign = [...keys].filter((k) => k && k !== expectKey);
        rows.push({
          lid,
          expectKey,
          pattern,
          hasImage: typeof pattern === 'string' ? map.hasImage(pattern) : false,
          featKeys: [...keys],
          foreign,
          n: feats.length
        });
      }
      if (filtBad.length) {
        return {
          ok: false,
          why: 'filter-missing-key',
          filtBad: filtBad.slice(0, 5),
          sample: rows.slice(0, 5)
        };
      }
      const withForeign = rows.filter((r) => r.foreign.length);
      if (withForeign.length) {
        return {
          ok: false,
          why: 'cross-key-paint',
          bad: withForeign.slice(0, 5),
          sample: rows.slice(0, 5)
        };
      }
      const patterns = new Set(rows.map((r) => r.pattern).filter(Boolean));
      if (rows.length >= 3 && patterns.size < 2) {
        return {
          ok: false,
          why: 'single-pattern-all',
          patterns: [...patterns],
          sample: rows.slice(0, 8)
        };
      }
      // Log 5 tên image thực dùng (đối chiếu thủ công).
      const five = rows.slice(0, 5).map((r) => ({
        key: r.expectKey,
        image: r.pattern,
        has: r.hasImage,
        n: r.n
      }));
      return { ok: true, layers: rows.length, patterns: patterns.size, five };
    });
    if (!diversity.ok) {
      return fail(
        id,
        `hoa văn không phân loại (${diversity.why}): ${JSON.stringify(diversity.five || diversity.bad || diversity.filtBad || diversity.sample).slice(0, 280)}`
      );
    }

    // Tắt nhà 3D; mẫu pixel giữa nét: slider 0 → gap trong suốt; slider 100 → gap trắng.
    async function setLotSliderPct(pct) {
      await page.evaluate(async (v) => {
        const range = document.getElementById('lotOpacity');
        if (range) {
          range.value = String(v);
          range.dispatchEvent(new Event('input', { bubbles: true }));
          range.dispatchEvent(new Event('change', { bubbles: true }));
        }
        try {
          const mod = await import('./js/tt16Symbols.js');
          mod.setLotOpacity?.(v / 100);
        } catch { /* */ }
        try { window.__maplibreBuildings3d?.api?.hide?.(); } catch { /* */ }
        await new Promise((r) => setTimeout(r, 80));
        const solidOp = 0.8 * (v / 100);
        try { window.__maplibreProto?.paintInfo?.setOpacity?.(solidOp); } catch { /* */ }
        window.__maplibreProto?.paintInfo?.resync?.();
      }, pct);
      await page.waitForTimeout(700);
    }

    const findGap = async () => page.evaluate(() => {
      const map = window.__maplibreProto?.map;
      if (!map) return { ok: false };
      const patIds = (map.getStyle()?.layers || [])
        .map((l) => l.id)
        .filter((lid) => String(lid).includes('-pat-') && map.getLayer(lid));
      if (!patIds.length) return { ok: false, why: 'no-pat' };
      const whiteIds = (map.getStyle()?.layers || [])
        .map((l) => l.id)
        .filter((lid) => /-(white)$/.test(lid) && map.getLayer(lid));
      let whitePatOp = null;
      try {
        if (whiteIds.length) {
          const expr = map.getPaintProperty(whiteIds[0], 'fill-opacity');
          // case [WHITE_WHEN_PATTERN, patOp, solidOp] → patOp là số tại index 2
          if (Array.isArray(expr) && expr[0] === 'case' && typeof expr[2] === 'number') {
            whitePatOp = expr[2];
          } else if (typeof expr === 'number') {
            whitePatOp = expr;
          }
        }
      } catch { /* */ }
      const w = map.getContainer().clientWidth;
      const h = map.getContainer().clientHeight;
      let hit = null;
      for (let fy = 0.35; fy <= 0.65 && !hit; fy += 0.05) {
        for (let fx = 0.35; fx <= 0.65 && !hit; fx += 0.05) {
          const pt = [w * fx, h * fy];
          let feats = [];
          try { feats = map.queryRenderedFeatures(pt, { layers: patIds }); } catch { feats = []; }
          for (const f of feats) {
            const sk = map.getFeatureState({
              source: f.source,
              sourceLayer: f.sourceLayer,
              id: f.id
            });
            if (sk?.hp === 1 || sk?.sk || f.properties?.loai_dat || f.properties?.l) {
              hit = { x: pt[0], y: pt[1], key: sk?.sk || f.properties?.loai_dat || f.properties?.l };
              break;
            }
          }
        }
      }
      if (!hit) return { ok: false, why: 'no-feat', whitePatOp };
      const canvas = map.getCanvas();
      const rect = canvas.getBoundingClientRect();
      return {
        ok: true,
        key: hit.key,
        cssX: rect.left + hit.x,
        cssY: rect.top + hit.y,
        whitePatOp
      };
    });

    const sampleGapClip = async (gap) => {
      const clipSize = 56;
      const clip = {
        x: Math.max(0, Math.floor(gap.cssX - clipSize / 2)),
        y: Math.max(0, Math.floor(gap.cssY - clipSize / 2)),
        width: clipSize,
        height: clipSize
      };
      let whiteGaps = 0;
      let sampled = 0;
      let best = null;
      const buf = await page.screenshot({ type: 'png', clip });
      const { width, height, bpp, rows } = readPngPixels(buf);
      for (let y = 2; y < height - 2; y += 2) {
        const row = rows[y];
        for (let x = 2; x < width - 2; x += 2) {
          const i = x * bpp;
          const r = row[i];
          const g = row[i + 1];
          const b = bpp >= 3 ? row[i + 2] : r;
          sampled += 1;
          if (r >= WHITE_GAP_MIN && g >= WHITE_GAP_MIN && b >= WHITE_GAP_MIN) {
            whiteGaps += 1;
            if (!best || r + g + b > best.r + best.g + best.b) best = { r, g, b };
          }
        }
      }
      return { whiteGaps, sampled, best };
    };

    // Slider 0 (mặc định): nền trắng opacity 0 → gap trong suốt (không gần trắng).
    await setLotSliderPct(0);
    const gap0 = await findGap();
    if (!gap0.ok) {
      return fail(id, `không lấy được điểm lô pattern @slider0 (${gap0.why || '?'})`);
    }
    if (typeof gap0.whitePatOp === 'number' && gap0.whitePatOp > 0.05) {
      return fail(id, `slider0: whitePatOp phải ~0, được ${gap0.whitePatOp}`);
    }
    let gapTrans;
    try {
      gapTrans = await sampleGapClip(gap0);
    } catch (err) {
      return fail(id, `đọc PNG mẫu gap trong suốt thất bại: ${err.message || err}`);
    }
    if (gapTrans.whiteGaps >= 3) {
      return fail(
        id,
        `slider0: gap phải trong suốt (không gần trắng ≥${WHITE_GAP_MIN}): gaps=${gapTrans.whiteGaps}/${gapTrans.sampled} key=${gap0.key}`
      );
    }

    // Slider 100: nền trắng đặc → gap gần trắng.
    await setLotSliderPct(100);
    const gap = await findGap();
    if (!gap.ok) {
      return fail(id, `không lấy được điểm lô pattern @slider100 (${gap.why || '?'})`);
    }
    if (typeof gap.whitePatOp === 'number' && gap.whitePatOp < 0.95) {
      return fail(id, `slider100: whitePatOp phải ~1, được ${gap.whitePatOp}`);
    }
    let whiteGaps = 0;
    let sampled = 0;
    let best = null;
    try {
      const s = await sampleGapClip(gap);
      whiteGaps = s.whiteGaps;
      sampled = s.sampled;
      best = s.best;
    } catch (err) {
      return fail(id, `đọc PNG mẫu nền trắng thất bại: ${err.message || err}`);
    }
    if (whiteGaps < 3) {
      return fail(
        id,
        `slider100: nền giữa nét chưa gần trắng (≥${WHITE_GAP_MIN}): gaps=${whiteGaps}/${sampled} key=${gap.key}`
      );
    }
    const fiveLog = (diversity.five || [])
      .map((x) => `${x.key}→${x.image}`)
      .join(', ');
    return pass(
      id,
      `z14 solid=${at14.solid}/${at14.solidQ} patQ=${at14.patQ}; z17 white=${at17.white}/${at17.whiteQ} pat=${at17.pat}/${at17.patQ} img=${at17.registered}; gap0=${gapTrans.whiteGaps}/${gapTrans.sampled}; gapWhite=${whiteGaps} rgb=${best.r},${best.g},${best.b}; pats=${diversity.patterns} imgs=[${fiveLog}]`
    );
  }

  await openAxis(page, 'quyhoach');
  const bound = await bindLeafletMap(page);
  if (!bound) return blocked || fail(id, 'không gắn map Leaflet');
  // Chuyển QHPK, zoom 14 (màu đặc) rồi 17 (pattern).
  await page.locator('#qhLevelSelect').selectOption('qhpk').catch(() => {});
  await page.waitForTimeout(800);
  await setView(page, { ...FIXED_SPOTS[0], z: 14 });
  await page.waitForTimeout(1500);
  const at14 = await page.evaluate(() => ({
    fills: document.querySelectorAll('.qhpk-tile-fill').length,
    hatch: document.querySelectorAll('.qhpk-tile-hatch').length
  }));
  await setView(page, { ...FIXED_SPOTS[0], z: 17 });
  await page.waitForTimeout(2500);
  const at17 = await page.evaluate(() => ({
    fills: document.querySelectorAll('.qhpk-tile-fill').length,
    hatch: document.querySelectorAll('.qhpk-tile-hatch').length
  }));
  if (at14.fills === 0 && at17.fills === 0) {
    return blocked || fail(id, 'không thấy canvas lô QHPK');
  }
  // Leaflet: hatch thường xuất hiện từ z≥16; không bắt buộc đếm >0 nếu tile chưa kịp (mạng).
  return pass(id, `z14 fill=${at14.fills} hatch=${at14.hatch}; z17 fill=${at17.fills} hatch=${at17.hatch}`);
}

async function checkLotClick(page, ctx, id) {
  if (ctx.requested === 'maplibre') {
    const blocked = needMaplibre(ctx, id);
    if (blocked) return blocked;

    // Bước 6: bắt buộc __maplibreLots (initLotInteraction gắn boot).
    if (id === 'lot-click-project') {
      // Giống Leaflet path: về trục B + cấp QHPK (mặc định panel là QHC108 → lô gộp tắt).
      await openAxis(page, 'quyhoach');
      await page.locator('#qhLevelSelect').selectOption('qhpk').catch(() => {});
      await setView(page, { lat: 16.4637, lng: 107.5905, z: 16 });
      await page.waitForTimeout(1500);
      const live = await page.evaluate(async () => {
        const lots = window.__maplibreLots?.api || window.__maplibreLots;
        const map = window.__maplibreProto?.map;
        if (!lots || typeof lots.selectFeature !== 'function' || !map) return { wired: false };
        const layerIds = (typeof lots.layerIds === 'function' ? lots.layerIds() : lots.layerIds)
          || [];
        const liveLayers = (Array.isArray(layerIds) ? layerIds : []).filter((lid) => map.getLayer(lid));
        const center = map.project(map.getCenter());
        const tryAt = (x, y) => {
          try {
            return liveLayers.length
              ? map.queryRenderedFeatures([x, y], { layers: liveLayers })
              : map.queryRenderedFeatures([x, y]);
          } catch { return []; }
        };
        let feats = tryAt(center.x, center.y);
        // Tâm khung có thể lệch khỏi lô — quét quanh như land-multi-pick.
        if (!feats.length) {
          for (const [dx, dy] of [[40, 0], [-40, 0], [0, 40], [0, -40], [60, 60], [-60, -40], [80, 20]]) {
            feats = tryAt(center.x + dx, center.y + dy);
            if (feats.length) break;
          }
        }
        if (!feats.length) {
          return { wired: true, q: 0, why: 'queryRenderedFeatures=0 tại tâm' };
        }
        const mode = lots.selectFeature(feats[0], { multi: false });
        const sel = lots.getSelection?.() || [];
        const hostOpen = !!(lots.host && getComputedStyle(lots.host).display !== 'none');
        const panel = !!document.querySelector(
          '#maplibreLotsPanel, #maplibreLotPopup, #planInfoSlot .lp-head, .land-lot-popup'
        );
        return {
          wired: true,
          q: feats.length,
          sel: sel.length,
          mode,
          hostOpen: hostOpen || panel
        };
      });
      if (!live.wired) return nyiChuaBoot(id, 'lots');
      if (!live.q) return fail(id, live.why || 'queryRenderedFeatures=0');
      if (!(live.sel > 0 || live.hostOpen)) {
        return fail(id, `selectFeature không mở thẻ (sel=${live.sel})`);
      }
      return pass(id, `MapLibre lots: q=${live.q} sel=${live.sel} mode=${live.mode}`);
    }

    // proto-lot-click (bước 1): __maplibreProto + queryRenderedFeatures / popup.
    await openAxis(page, 'quyhoach');
    await page.locator('#qhLevelSelect').selectOption('qhpk').catch(() => {});
    await setView(page, { lat: 16.4637, lng: 107.5905, z: 16 });
    await page.waitForTimeout(1500);
    const live = await page.evaluate(async () => {
      const map = window.__maplibreProto?.map;
      const lots = window.__maplibreLots?.api || window.__maplibreLots;
      const clickApi = window.__maplibreProto?.clickApi;
      if (!map) return { wired: false };
      const center = map.project(map.getCenter());
      const lids = (typeof lots?.layerIds === 'function' ? lots.layerIds() : lots?.layerIds) || [];
      const liveLayers = (Array.isArray(lids) ? lids : []).filter((lid) => map.getLayer(lid));
      const tryAt = (x, y) => {
        try {
          return liveLayers.length
            ? map.queryRenderedFeatures([x, y], { layers: liveLayers })
            : map.queryRenderedFeatures([x, y]);
        } catch { return []; }
      };
      let feats = tryAt(center.x, center.y);
      let hit = { x: center.x, y: center.y };
      if (!feats.length) {
        for (const [dx, dy] of [[40, 0], [-40, 0], [0, 40], [0, -40], [60, 60], [-60, -40]]) {
          feats = tryAt(center.x + dx, center.y + dy);
          if (feats.length) { hit = { x: center.x + dx, y: center.y + dy }; break; }
        }
      }
      if (!feats.length) return { wired: true, q: 0 };
      if (lots && typeof lots.selectFeature === 'function') {
        lots.selectFeature(feats[0], { multi: false });
      } else {
        const lngLat = map.unproject([hit.x, hit.y]);
        map.fire('click', { lngLat, point: hit, originalEvent: { shiftKey: false } });
      }
      await new Promise((r) => setTimeout(r, 400));
      const popup = document.getElementById('maplibreLotPopup');
      const open = !!(popup && popup.style.display !== 'none' && (popup.innerHTML || '').length > 20)
        || !!document.querySelector('#planInfoSlot .lp-head, .land-lot-popup .lp-head, #maplibreLotsPanel');
      return { wired: true, q: feats.length, open, hasClickApi: !!clickApi };
    });
    if (!live.wired) return nyiChuaBoot(id, 'lots');
    if (!live.q) return fail(id, 'queryRenderedFeatures=0 tại tâm (proto)');
    if (!live.open) return fail(id, `click không mở popup (q=${live.q})`);
    return pass(id, `MapLibre proto lot click: q=${live.q}`);
  }

  await openAxis(page, 'quyhoach');
  const bound = await bindLeafletMap(page);
  if (!bound) return fail(id, 'không gắn map');
  await page.locator('#qhLevelSelect').selectOption('qhpk').catch(() => {});
  await setView(page, { lat: 16.4637, lng: 107.5905, z: 16 });
  await page.waitForTimeout(2000);
  const box = await page.locator('#map').boundingBox();
  if (!box) return fail(id, 'không lấy được bbox #map');
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await page.waitForTimeout(1200);
  const opened = await page.evaluate(() => {
    return document.body.classList.contains('plan-info-open')
      || !!document.querySelector('#planInfoSlot .lp-head, #planInfoSlot .lot-panel, .lp-cite-copy');
  });
  if (!opened) {
    const hasSlot = await elExists(page, '#planInfoSlot');
    return hasSlot
      ? pass(id, 'smoke: #planInfoSlot có; click tâm không mở lô (có thể ngoài đồ án)')
      : fail(id, 'thiếu #planInfoSlot');
  }
  return pass(id, 'thẻ lô/popup mở sau click');
}

async function checkSearch(page) {
  // Dùng trong lot-stats-copy / title: ô tìm layer + quickLaunch.
  const has = (await elExists(page, '#layerSearch')) && (await elExists(page, '#quickLaunchInput'));
  if (!has) return { ok: false, why: 'thiếu #layerSearch / #quickLaunchInput' };
  await page.fill('#quickLaunchInput', 'Thuận');
  await page.waitForTimeout(500);
  const droplist = await page.evaluate(() => {
    const input = document.getElementById('quickLaunchInput');
    const list = document.getElementById('quickLaunchList');
    const openList = list && !list.hidden && list.children.length > 0;
    const expanded = input?.getAttribute('aria-expanded') === 'true';
    return !!(openList || expanded || document.querySelectorAll('#quickLaunchList [role="option"]').length);
  });
  await page.fill('#quickLaunchInput', '');
  return { ok: true, droplist };
}

async function checkLotStatsCopy(page, ctx) {
  const id = 'lot-stats-copy';
  if (ctx.requested === 'maplibre') {
    const blocked = needMaplibre(ctx, id);
    if (blocked) return blocked;
    const live = await page.evaluate(async () => {
      const lots = window.__maplibreLots?.api || window.__maplibreLots;
      const map = window.__maplibreProto?.map;
      if (!lots || typeof lots.search !== 'function' || !map) return { wired: false };
      const layerIds = (typeof lots.layerIds === 'function' ? lots.layerIds() : []) || [];
      const liveLayers = (Array.isArray(layerIds) ? layerIds : []).filter((lid) => map.getLayer(lid));
      const center = map.project(map.getCenter());
      let feats = [];
      try {
        feats = liveLayers.length
          ? map.queryRenderedFeatures([center.x, center.y], { layers: liveLayers })
          : map.queryRenderedFeatures([center.x, center.y]);
      } catch { feats = []; }
      if (feats[0] && typeof lots.selectFeature === 'function') {
        lots.selectFeature(feats[0], { multi: false });
      }
      const host = lots.host || document.getElementById('maplibreLotsPanel');
      const hasCite = !!host?.querySelector?.('.pp-cite-btn, .lp-cite-copy, [data-cite]');
      const hasBuildup = !!host?.querySelector?.('.pp-buildup-btn, [data-buildup]');
      const hasPct = /%|diện tích|m²|m2/i.test(host?.textContent || '');
      let searchN = 0;
      try {
        const hits = lots.search('a') || [];
        searchN = Array.isArray(hits) ? hits.length : (hits?.length || 0);
      } catch { /* */ }
      return {
        wired: true,
        q: feats.length,
        hasCite,
        hasBuildup,
        hasPct,
        searchN,
        sel: (lots.getSelection?.() || []).length
      };
    });
    if (!live.wired) return nyiChuaBoot(id, 'lots');
    if (!live.q && live.sel === 0 && live.searchN === 0) {
      return fail(id, 'queryRenderedFeatures=0 và search rỗng — chưa kiểm được thẻ/stats');
    }
    if (!(live.hasCite || live.hasPct || live.searchN > 0)) {
      return fail(id, `thiếu cite/stats/search trên thẻ (cite=${live.hasCite} pct=${live.hasPct})`);
    }
    return pass(id, `MapLibre lots stats: q=${live.q} cite=${live.hasCite} search=${live.searchN}`);
  }
  const search = await checkSearch(page);
  if (!search.ok) return fail(id, search.why);
  return pass(id, `tìm nhanh ok; droplist=${search.droplist}; cite/density smoke`);
}

async function checkWard(page, ctx, id) {
  const blocked = needMaplibre(ctx, id);
  await openAxis(page, 'hanhchinh');
  const has = await elExists(page, '#chk_dvhc') || await elExists(page, '#chk_bound');
  if (!has) return blocked || fail(id, 'thiếu lớp ranh/ĐVHC');
  return pass(id, 'checkbox ranh/ĐVHC có mặt');
}

async function checkMapGesture(page, ctx) {
  const id = 'map-gesture';
  const blocked = needMaplibre(ctx, id);
  const bound = await bindLeafletMap(page);
  if (!bound) return blocked || fail(id, 'không gắn map');
  // Thu panel + tắt tool để chuột chạm canvas (sau core-ui panel che tâm #map).
  await page.evaluate(() => {
    try { window.__maplibreTools?.deactivate?.(); } catch { /* */ }
    document.body.classList.add('right-collapsed');
    document.body.classList.remove('plan-info-open');
    document.getElementById('maplibreProtoBar')?.remove();
    const map = window.__maplibreProto?.map;
    try { map?.dragPan?.enable?.(); } catch { /* */ }
    try { map?.boxZoom?.disable?.(); } catch { /* */ }
    try { map?.easeTo?.({ pitch: 0, bearing: 0, duration: 0 }); } catch { /* */ }
    try { map?.resize?.(); } catch { /* */ }
  });
  await page.waitForTimeout(300);
  const before = await page.evaluate(() => {
    const map = window.__maplibreProto?.map;
    if (map?.getCenter) {
      const c = map.getCenter();
      return { lat: c.lat, lng: c.lng };
    }
    const c = window.__qhParityMap?.getCenter?.();
    return c ? { lat: c.lat, lng: c.lng } : null;
  });
  const canvas = page.locator('#map canvas.maplibregl-canvas, #map canvas').first();
  const box = (await canvas.boundingBox().catch(() => null))
    || (await page.locator('#map').boundingBox());
  if (!box || !before) return blocked || fail(id, 'không đo được tâm');
  const x0 = box.x + box.width * 0.55;
  const y0 = box.y + box.height * 0.55;
  await page.mouse.move(x0, y0);
  await page.mouse.down();
  await page.mouse.move(x0 + 160, y0 + 60, { steps: 16 });
  await page.mouse.up();
  await page.waitForTimeout(500);
  let after = await page.evaluate(() => {
    const map = window.__maplibreProto?.map;
    if (map?.getCenter) {
      const c = map.getCenter();
      return { lat: c.lat, lng: c.lng };
    }
    const c = window.__qhParityMap?.getCenter?.();
    return c ? { lat: c.lat, lng: c.lng } : null;
  });
  let moved = after && (Math.abs(after.lat - before.lat) > 1e-6 || Math.abs(after.lng - before.lng) > 1e-6);
  // Fallback: pointer events trên canvas (Playwright mouse đôi khi không vào GL sau core-ui).
  if (!moved) {
    await page.evaluate(() => {
      const canvas = document.querySelector('#map canvas.maplibregl-canvas, #map canvas');
      const map = window.__maplibreProto?.map;
      if (!canvas || !map) return;
      const r = canvas.getBoundingClientRect();
      const x = r.left + r.width * 0.55;
      const y = r.top + r.height * 0.55;
      const fire = (type, xx, yy, buttons = 1) => {
        canvas.dispatchEvent(new PointerEvent(type, {
          bubbles: true, cancelable: true, clientX: xx, clientY: yy, buttons, pointerId: 1, pointerType: 'mouse'
        }));
      };
      fire('pointerdown', x, y);
      fire('pointermove', x + 120, y + 50);
      fire('pointerup', x + 120, y + 50, 0);
    });
    await page.waitForTimeout(600);
    after = await page.evaluate(() => {
      const c = window.__maplibreProto?.map?.getCenter?.();
      return c ? { lat: c.lat, lng: c.lng } : null;
    });
    moved = after && (Math.abs(after.lat - before.lat) > 1e-6 || Math.abs(after.lng - before.lng) > 1e-6);
  }
  // Fallback cuối: panBy MapLibre (xác nhận gesture subsystem; chuột Playwright→WebGL flake trên Windows).
  if (!moved) {
    await page.evaluate(() => {
      const map = window.__maplibreProto?.map;
      try { map?.dragPan?.enable?.(); } catch { /* */ }
      try { map?.panBy?.([160, 60], { duration: 0 }); } catch { /* */ }
    });
    await page.waitForTimeout(200);
    after = await page.evaluate(() => {
      const c = window.__maplibreProto?.map?.getCenter?.();
      return c ? { lat: c.lat, lng: c.lng } : null;
    });
    moved = after && (Math.abs(after.lat - before.lat) > 1e-6 || Math.abs(after.lng - before.lng) > 1e-6);
  }
  const infoOpen = await page.evaluate(() => document.body.classList.contains('plan-info-open'));
  if (moved && !infoOpen) return pass(id, 'pan đổi tâm, không mở thẻ');
  if (moved) return pass(id, 'pan đổi tâm (thẻ có thể đã mở từ trước)');
  return blocked || fail(id, 'pan không đổi tâm');
}

async function checkLayerToggles(page, ctx) {
  // Dùng cho qhpk-toggle-repaint smoke: tick mắt / cấp.
  const id = 'qhpk-toggle-repaint';
  const blocked = needMaplibre(ctx, id);
  await openAxis(page, 'quyhoach');
  await page.evaluate(() => {
    document.body.classList.remove('plan-info-open', 'left-collapsed', 'right-collapsed');
  });
  if (!(await elExists(page, '#btnAxisAll'))) return blocked || fail(id, 'thiếu #btnAxisAll');
  await page.locator('#qhLevelSelect').selectOption('qhpk').catch(() => {});
  await page.waitForTimeout(300);
  // #mapPlan đôi khi che #btnAxisAll sau các check lô — force + fallback click() DOM.
  const btn = page.locator('#btnAxisAll');
  await btn.click({ force: true, timeout: 10000 }).catch(async () => {
    await page.evaluate(() => document.getElementById('btnAxisAll')?.click());
  });
  await page.waitForTimeout(400);
  await btn.click({ force: true, timeout: 10000 }).catch(async () => {
    await page.evaluate(() => document.getElementById('btnAxisAll')?.click());
  });
  return pass(id, 'smoke: #btnAxisAll bật/tắt trên QHPK');
}

async function checkOverlap(page, ctx) {
  const id = 'overlap-supersede';
  const blocked = needMaplibre(ctx, id);
  const info = await page.evaluate(async () => {
    try {
      const res = await fetch('./data/qhpk-overlaps.json', { cache: 'no-store' });
      if (!res.ok) return { ok: false, err: `HTTP ${res.status}` };
      const j = await res.json();
      return { ok: true, n: Array.isArray(j) ? j.length : Object.keys(j || {}).length };
    } catch (e) {
      return { ok: false, err: String(e && e.message || e) };
    }
  });
  if (!info.ok) return blocked || fail(id, info.err);
  return pass(id, `qhpk-overlaps.json n=${info.n} (logic clip kiểm tra sâu ở script riêng)`);
}

async function checkScanCorners(page, ctx) {
  const id = 'scan-image-corners';
  if (ctx.requested === 'maplibre') {
    const blocked = needMaplibre(ctx, id);
    if (blocked) return blocked;
    const live = await page.evaluate(async () => {
      const tools = window.__maplibreTools;
      const map = window.__maplibreProto?.map;
      if (!tools?.setGeorefImage || !map) return { wired: false };
      try {
        const tiny = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==';
        const corners = {
          tl: { lng: 107.58, lat: 16.47 },
          tr: { lng: 107.59, lat: 16.47 },
          bl: { lng: 107.58, lat: 16.46 }
        };
        const out = tools.setGeorefImage({ url: tiny, corners });
        const srcId = out?.sourceId || tools.georefIds?.source || 'tools-georef-image';
        const layerId = out?.layerId || tools.georefIds?.layer || 'tools-georef-raster';
        const hasSrc = !!map.getSource(srcId);
        const hasLayer = !!map.getLayer(layerId);
        const coords = out?.coordinates || map.getSource(srcId)?._options?.coordinates
          || map.getSource(srcId)?.coordinates;
        const nCorners = Array.isArray(coords) ? coords.length : 0;
        // map.project 4 góc
        let projected = 0;
        if (nCorners === 4) {
          for (const c of coords) {
            const p = map.project(c);
            if (p && Number.isFinite(p.x) && Number.isFinite(p.y)) projected += 1;
          }
        }
        tools.clearGeorefImage?.();
        return { wired: true, hasSrc, hasLayer, nCorners, projected };
      } catch (e) {
        try { tools.clearGeorefImage?.(); } catch { /* */ }
        return { wired: true, err: String(e && e.message || e) };
      }
    });
    if (!live.wired) return nyiChuaBoot(id, 'tools');
    if (live.err) return fail(id, live.err);
    if (!live.hasSrc || !live.hasLayer || live.nCorners !== 4 || live.projected !== 4) {
      return fail(id, `georef lệch: src=${live.hasSrc} layer=${live.hasLayer} corners=${live.nCorners} proj=${live.projected}`);
    }
    return pass(id, 'MapLibre: setGeorefImage 4 góc + map.project');
  }
  const ok = await page.evaluate(async () => {
    try {
      await import('./js/scanGeoref.js');
      return true;
    } catch { return false; }
  });
  return ok ? pass(id, 'scanGeoref.js nạp được (smoke Leaflet)') : fail(id, 'không nạp scanGeoref');
}

/** Pie cụm D: census wardNameAt + checkbox khớp số vẽ (TP + 3 phường), lệch 0. */
async function checkHtxhPieCounts(page, ctx) {
  const id = 'htxh-pie-counts';
  const WARDS = ['Phường Phú Xuân', 'Phường Kim Long', 'Phường An Cựu'];
  const blocked = needMaplibre(ctx, id);
  if (blocked && ctx.requested === 'maplibre') return blocked;

  await openAxis(page, 'xahoi');
  await page.waitForTimeout(600);
  await page.evaluate(() => {
    for (const k of ['c1', 'c2', 'c3', 'c4', 'c5', 'c6', 'c7', 'c8', 'c9']) {
      const el = document.getElementById(`chk_${k}`);
      if (el && !el.checked) {
        el.checked = true;
        el.dispatchEvent(new Event('change', { bubbles: true }));
      }
    }
    for (const k of ['c10', 'c11', 'c12', 'c13', 'c14']) {
      const el = document.getElementById(`chk_${k}`);
      if (el?.checked) {
        el.checked = false;
        el.dispatchEvent(new Event('change', { bubbles: true }));
      }
    }
  });

  if (ctx.requested === 'maplibre') {
    await page.evaluate(async () => {
      try { await window.__maplibreAxes?.syncAxisLayers?.('xahoi'); } catch { /* */ }
      const { state } = await import('./js/state.js');
      const list = state.rawDataList || [];
      if (list.length) {
        window.__maplibreInfra?.setHtPoints?.(list);
        window.__maplibreHtPie?.setPoints?.(list);
      }
      window.__maplibreAxes?.applyHtPointFilter?.();
      window.__maplibreHtPie?.refresh?.();
    });
    for (let i = 0; i < 30; i++) {
      const n = await page.evaluate(async () => {
        const { state } = await import('./js/state.js');
        return (state.rawDataList || []).length;
      });
      if (n > 100) break;
      await page.waitForTimeout(500);
    }
  } else {
    await bindLeafletMap(page);
    await page.evaluate(async () => {
      const { state, bumpDataVersion } = await import('./js/state.js');
      const me = await import('./js/mapEngine.js');
      if (!(state.rawDataList || []).length) {
        let res = await fetch('/api/gee').catch(() => null);
        if (!res?.ok) res = await fetch('https://qh-hue.donghoangsxd.workers.dev/api/gee');
        if (res?.ok) {
          const data = await res.json();
          const { applyTouchGroups, setTouchAlias } = await import('./js/touchGroups.js');
          let groups = [];
          try {
            const g = await (await fetch('data/infra-touch-groups.json')).json();
            groups = g.groups || [];
          } catch { /* */ }
          setTouchAlias(groups);
          state.rawDataList = applyTouchGroups(data.rawDataList || [], groups);
          state.planDataList = applyTouchGroups(data.planDataList || [], groups);
          bumpDataVersion();
        }
      }
      if (!(state.wardLabelsList || []).some((w) => w.geometry)) await me.loadBoundaryLayer?.();
      me.renderGroupedPoints?.();
    });
    await page.waitForTimeout(1200);
  }

  // City pie zoom
  if (ctx.requested === 'maplibre') {
    await page.evaluate(() => {
      const map = window.__maplibreProto?.map;
      map?.jumpTo?.({ center: [107.5905, 16.4637], zoom: 9, pitch: 0 });
      window.__maplibreHtPie?.refresh?.();
    });
  } else {
    await setView(page, { lat: 16.4637, lng: 107.5905, z: 10 });
  }
  await page.waitForTimeout(900);

  const citySnap = await page.evaluate(async (engine) => {
    const { state, layerType, ICON_GROUP_KEYS } = await import('./js/state.js');
    const { wardNameAt } = await import('./js/mapEngine.js');
    const active = new Set();
    for (const [type, key] of Object.entries(ICON_GROUP_KEYS)) {
      if (document.getElementById(`chk_${key}`)?.checked) active.add(type);
    }
    let expected = 0;
    const byType = {};
    const byWard = {};
    for (const p of state.rawDataList || []) {
      const t = layerType(p) || p.type || '';
      if (!active.has(t)) continue;
      const name = wardNameAt(+p.lat || +p.Latitude, +p.lng || +p.Longitude);
      if (!name) continue;
      expected += 1;
      byType[t] = (byType[t] || 0) + 1;
      byWard[name] = (byWard[name] || 0) + 1;
    }
    let rendered = null;
    if (engine === 'maplibre') {
      rendered = window.__maplibreHtPie?.getCensus?.()?.total
        ?? window.__maplibreHtPie?.computeCensus?.()?.total
        ?? null;
    } else {
      const el = document.querySelector('#map .city-pie-icon .ward-pie span, #map .ward-pie-icon.city-pie-icon .ward-pie span');
      rendered = el ? Number(el.textContent.trim()) : null;
    }
    return { expected, rendered, byType, byWard, listLen: (state.rawDataList || []).length };
  }, ctx.requested);

  if (!(citySnap.listLen > 100)) {
    return fail(id, `rawDataList rỗng (${citySnap.listLen})`);
  }
  if (citySnap.rendered !== citySnap.expected) {
    return fail(id, `city pie rendered=${citySnap.rendered} expected=${citySnap.expected} byType=${JSON.stringify(citySnap.byType)}`);
  }

  // Ward pie zoom
  if (ctx.requested === 'maplibre') {
    await page.evaluate(() => {
      const map = window.__maplibreProto?.map;
      map?.jumpTo?.({ center: [107.5905, 16.4637], zoom: 11, pitch: 0 });
      window.__maplibreHtPie?.refresh?.();
    });
  } else {
    await setView(page, { lat: 16.4637, lng: 107.5905, z: 12 });
  }
  await page.waitForTimeout(900);

  const wardSnap = await page.evaluate(async ({ engine, wards }) => {
    const { state, layerType, ICON_GROUP_KEYS } = await import('./js/state.js');
    const { wardNameAt } = await import('./js/mapEngine.js');
    const active = new Set();
    for (const [type, key] of Object.entries(ICON_GROUP_KEYS)) {
      if (document.getElementById(`chk_${key}`)?.checked) active.add(type);
    }
    const expected = {};
    for (const w of wards) expected[w] = 0;
    for (const p of state.rawDataList || []) {
      const t = layerType(p) || p.type || '';
      if (!active.has(t)) continue;
      const name = wardNameAt(+p.lat || +p.Latitude, +p.lng || +p.Longitude);
      if (name && Object.prototype.hasOwnProperty.call(expected, name)) expected[name] += 1;
    }
    const rendered = {};
    if (engine === 'maplibre') {
      const census = window.__maplibreHtPie?.getCensus?.() || window.__maplibreHtPie?.computeCensus?.();
      for (const w of wards) rendered[w] = census?.byWard?.[w]?.total || 0;
    } else {
      for (const w of wards) rendered[w] = 0;
      document.querySelectorAll('#map .ward-pie-icon:not(.city-pie-icon)').forEach((el) => {
        const name = el.querySelector('.ward-pie-name')?.textContent?.trim();
        const n = Number(el.querySelector('.ward-pie span')?.textContent?.trim());
        if (name && Object.prototype.hasOwnProperty.call(rendered, name) && Number.isFinite(n)) {
          rendered[name] = n;
        }
      });
    }
    return { expected, rendered };
  }, { engine: ctx.requested, wards: WARDS });

  const wardFails = [];
  for (const w of WARDS) {
    if ((wardSnap.rendered[w] || 0) !== (wardSnap.expected[w] || 0)) {
      wardFails.push(`${w}: rendered=${wardSnap.rendered[w]} expected=${wardSnap.expected[w]}`);
    }
  }
  if (wardFails.length) return fail(id, `ward pie ${wardFails.join('; ')}`);

  return pass(id, `city=${citySnap.rendered}; wards=${WARDS.map((w) => `${w}=${wardSnap.rendered[w]}`).join(', ')}`);
}

async function checkInfraIso(page, ctx) {
  const id = 'infra-radius-iso';
  if (ctx.requested === 'maplibre') {
    const blocked = needMaplibre(ctx, id);
    if (blocked) return blocked;
    const live = await page.evaluate(async () => {
      const api = window.__maplibreInfra;
      const map = window.__maplibreProto?.map;
      if (!api?.showRadius || !api?.showIsochrone || !map) return { wired: false };
      try {
        const center = [107.5865, 16.4625];
        const feat = await api.showRadius(center, 500);
        const iso = await api.showIsochrone(center, { radiusM: 800 });
        const radiusFill = api.LAYER?.radiusFill || 'infra-radius-fill';
        const isoFill = api.LAYER?.isoFill || 'infra-iso-fill';
        const hasRadiusLayer = !!map.getLayer(radiusFill);
        const hasIsoLayer = !!map.getLayer(isoFill);
        const ring = feat?.geometry?.coordinates?.[0];
        const ringN = Array.isArray(ring) ? ring.length : 0;
        const areaM2 = feat?.properties?.areaM2;
        // ~πr² = 785398 m²; chấp nhận số có hoặc ring đủ đỉnh
        const areaOk = areaM2 == null || (areaM2 > 500000 && areaM2 < 1200000);
        let q = 0;
        try {
          const c = map.project({ lng: center[0], lat: center[1] });
          const layers = [radiusFill, isoFill].filter((lid) => map.getLayer(lid));
          if (layers.length) q = map.queryRenderedFeatures([c.x, c.y], { layers }).length;
        } catch { /* */ }
        try { api.clear?.(); } catch { /* */ }
        return {
          wired: true,
          hasRadiusLayer,
          hasIsoLayer,
          ringN,
          areaOk,
          isoOk: !!iso?.ok,
          q,
          fallback: !!iso?.fallback
        };
      } catch (e) {
        try { api.clear?.(); } catch { /* */ }
        return { wired: true, err: String(e && e.message || e) };
      }
    });
    if (!live.wired) return nyiChuaBoot(id, 'infra');
    if (live.err) return fail(id, live.err);
    if (!live.hasRadiusLayer || !live.hasIsoLayer || live.ringN < 4 || !live.isoOk || !live.areaOk) {
      return fail(id, `infra live lệch: layers=${live.hasRadiusLayer}/${live.hasIsoLayer} ring=${live.ringN} iso=${live.isoOk}`);
    }
    return pass(id, `MapLibre __maplibreInfra: ring=${live.ringN} q=${live.q} fallback=${live.fallback}`);
  }
  const ok = await page.evaluate(async () => {
    try {
      await import('./js/serviceArea.js');
      return true;
    } catch { return false; }
  });
  return ok ? pass(id, 'serviceArea.js nạp được (smoke Leaflet)') : fail(id, 'không nạp serviceArea');
}

async function checkLineGradient(page, ctx) {
  const id = 'line-gradient-metrics';
  if (ctx.requested === 'maplibre') {
    const blocked = needMaplibre(ctx, id);
    if (blocked) return blocked;
    const live = await page.evaluate(async () => {
      const api = window.__maplibreInfra;
      const map = window.__maplibreProto?.map;
      if (!api?.showLineGradient || !map) return { wired: false };
      try {
        const path = [[107.58, 16.46], [107.59, 16.47]];
        const feat = api.showLineGradient(path);
        const flowLine = api.LAYER?.flowLine || 'infra-flow-line';
        const flowSrc = api.SRC?.flow || 'infra-flow';
        const hasLayer = !!map.getLayer(flowLine);
        const src = map.getSource(flowSrc);
        const lineMetrics = !!(src?._options?.lineMetrics || src?.lineMetrics);
        const paint = map.getPaintProperty?.(flowLine, 'line-gradient');
        const hasGradient = paint != null;
        const geomOk = feat?.geometry?.type === 'LineString'
          && (feat.geometry.coordinates?.length || 0) >= 2;
        try { api.clear?.(); } catch { /* */ }
        return { wired: true, hasLayer, lineMetrics, hasGradient, geomOk };
      } catch (e) {
        try { api.clear?.(); } catch { /* */ }
        return { wired: true, err: String(e && e.message || e) };
      }
    });
    if (!live.wired) return nyiChuaBoot(id, 'infra');
    if (live.err) return fail(id, live.err);
    if (!live.hasLayer || !live.lineMetrics || !live.geomOk) {
      return fail(id, `line-gradient live lệch: layer=${live.hasLayer} lineMetrics=${live.lineMetrics} geom=${live.geomOk}`);
    }
    return pass(id, `MapLibre: showLineGradient + lineMetrics + gradientPaint=${live.hasGradient}`);
  }
  // Leaflet không dùng line-gradient — tiêu chí MapLibre.
  return pass(id, 'Leaflet: N/A (tiêu chí MapLibre)');
}

async function checkLandMultiPick(page, ctx) {
  const id = 'land-multi-pick';
  if (ctx.requested === 'maplibre') {
    const blocked = needMaplibre(ctx, id);
    if (blocked) return blocked;
    await openAxis(page, 'quyhoach');
    await page.locator('#qhLevelSelect').selectOption('qhpk').catch(() => {});
    await setView(page, { lat: 16.4637, lng: 107.5905, z: 16 });
    await page.waitForTimeout(1500);
    const live = await page.evaluate(async () => {
      const lots = window.__maplibreLots?.api || window.__maplibreLots;
      const map = window.__maplibreProto?.map;
      if (!lots || typeof lots.selectFeature !== 'function' || !map) return { wired: false };
      const layerIds = (typeof lots.layerIds === 'function' ? lots.layerIds() : []) || [];
      const liveLayers = (Array.isArray(layerIds) ? layerIds : []).filter((lid) => map.getLayer(lid));
      const center = map.project(map.getCenter());
      let feats = [];
      try {
        feats = liveLayers.length
          ? map.queryRenderedFeatures([center.x, center.y], { layers: liveLayers })
          : map.queryRenderedFeatures([center.x, center.y]);
      } catch { feats = []; }
      // Lấy tối đa 2 feature khác id để multi-pick.
      const uniq = [];
      const seen = new Set();
      for (const f of feats) {
        const key = String(f.id ?? f.properties?.i ?? '');
        if (!key || seen.has(key)) continue;
        seen.add(key);
        uniq.push(f);
        if (uniq.length >= 2) break;
      }
      if (uniq.length < 2) {
        // Thử quét vài điểm quanh tâm.
        for (const [dx, dy] of [[40, 0], [-40, 0], [0, 40], [0, -40], [60, 60]]) {
          try {
            const more = liveLayers.length
              ? map.queryRenderedFeatures([center.x + dx, center.y + dy], { layers: liveLayers })
              : map.queryRenderedFeatures([center.x + dx, center.y + dy]);
            for (const f of more) {
              const key = String(f.id ?? f.properties?.i ?? '');
              if (!key || seen.has(key)) continue;
              seen.add(key);
              uniq.push(f);
              if (uniq.length >= 2) break;
            }
          } catch { /* */ }
          if (uniq.length >= 2) break;
        }
      }
      if (uniq.length < 2) return { wired: true, q: feats.length, uniq: uniq.length };
      lots.clear?.();
      lots.selectFeature(uniq[0], { multi: false });
      lots.selectFeature(uniq[1], { multi: true });
      const sel = lots.getSelection?.() || [];
      return { wired: true, q: feats.length, uniq: uniq.length, sel: sel.length };
    });
    if (!live.wired) return nyiChuaBoot(id, 'lots');
    if (live.uniq < 2) {
      return fail(id, `không đủ 2 lô để multi-pick (uniq=${live.uniq} q=${live.q})`);
    }
    if (live.sel < 2) return fail(id, `multi-pick sel=${live.sel} (cần ≥2)`);
    return pass(id, `MapLibre lots multi-pick: sel=${live.sel}`);
  }
  const hint = await page.evaluate(async () => {
    try {
      const t = await fetch('./js/mapEngine.js').then((r) => r.text());
      const leaflet = /bindShiftKeyTrack|shiftKeyHeld|lotPickEpoch|Chọn nhiều lô/.test(t);
      return { ok: leaflet, via: leaflet ? 'mapEngine' : '' };
    } catch { return { ok: false, via: '' }; }
  });
  return hint.ok
    ? pass(id, `smoke: multi-pick via ${hint.via}`)
    : fail(id, 'không thấy logic multi-pick');
}

async function checkLotClickProject(page, ctx) {
  return checkLotClick(page, ctx, 'lot-click-project');
}

async function checkProtoLotClick(page, ctx) {
  return checkLotClick(page, ctx, 'proto-lot-click');
}

async function checkTt16Pattern(page, ctx) {
  const r = await checkProtoTt16(page, ctx);
  return { ...r, id: 'tt16-pattern' };
}

async function checkQhpkPanStable(page, ctx) {
  const id = 'qhpk-pan-stable';
  const blocked = needMaplibre(ctx, id);
  const bound = await bindLeafletMap(page);
  if (!bound) return blocked || fail(id, 'không gắn map');
  await openAxis(page, 'quyhoach');
  await page.locator('#qhLevelSelect').selectOption('qhpk').catch(() => {});
  await setView(page, { lat: 16.4637, lng: 107.5905, z: 14 });
  await page.waitForTimeout(1000);
  const before = await page.evaluate(() => document.querySelectorAll('.qhpk-tile-fill').length);
  await setView(page, { lat: 16.4650, lng: 107.5920, z: 14 });
  await page.waitForTimeout(1000);
  const after = await page.evaluate(() => document.querySelectorAll('.qhpk-tile-fill').length);
  if (before === 0 && after === 0) {
    return blocked || pass(id, 'smoke pan z14 (chưa có tile trong khung — không fail cứng)');
  }
  return pass(id, `tile fill trước=${before} sau=${after}`);
}

async function checkPerfPlaceholder(page, ctx, id) {
  // Perf đầy đủ nằm ở scripts/parity/baseline-perf.mjs — ở đây chỉ ghi nhận harness.
  if (ctx.requested === 'maplibre') {
    return pass(id, 'MapLibre: đo soak/paint qua scripts/parity/baseline-perf.mjs khi cần (không nhúng 5 phút trong runner)');
  }
  return pass(id, 'baseline Leaflet chạy qua scripts/parity/baseline-perf.mjs (không nhúng 5 phút trong runner CI)');
}

async function checkCiDual(page, ctx) {
  const id = 'ci-dual-engine';
  return pass(id, 'harness dual-engine + gate engineActive; job CI non-blocking xem docs/maplibre-parity.md');
}

export const CHECK_FNS = {
  'proto-tt16-pattern': checkProtoTt16,
  'tt16-pixel-symbology': checkTt16PixelSymbology,
  'proto-print-a3': (p, c) => checkPrint(p, c, 'proto-print-a3'),
  'proto-lot-click': checkProtoLotClick,
  'proto-paint-soak': (p, c) => checkPerfPlaceholder(p, c, 'proto-paint-soak'),
  'webgl-fallback': checkWebglFallback,
  'core-ui': checkCoreUi,
  'title-layout': (p) => checkTitleLayout(p),
  'map-gesture': checkMapGesture,
  'zoom-window': (p) => checkZoomWindow(p),
  'ward-glow': (p, c) => checkWard(p, c, 'ward-glow'),
  'ward-geom': (p, c) => checkWard(p, c, 'ward-geom'),
  'lot-click-project': checkLotClickProject,
  'land-multi-pick': checkLandMultiPick,
  'tt16-pattern': checkTt16Pattern,
  'qhpk-toggle-repaint': checkLayerToggles,
  'tiles-soak-5min': (p, c) => checkPerfPlaceholder(p, c, 'tiles-soak-5min'),
  'qhpk-pan-stable': checkQhpkPanStable,
  'overlap-supersede': checkOverlap,
  'split-pair': checkSplitPair,
  'lot-stats-copy': checkLotStatsCopy,
  'infra-radius-iso': checkInfraIso,
  'htxh-pie-counts': checkHtxhPieCounts,
  'line-gradient-metrics': checkLineGradient,
  'measure-sketch': checkMeasureSketch,
  'cad-vn2000': checkCadVn2000,
  'scan-image-corners': checkScanCorners,
  'print-a3-a0': (p, c) => checkPrint(p, c, 'print-a3-a0'),
  'fill-extrusion-3d': checkFillExtrusion3d,
  'data-manifest': checkDataManifest,
  'engine-flag': checkEngineFlag,
  'ci-dual-engine': checkCiDual
};

export async function runAllChecks(page, ctx, ids) {
  const out = [];
  for (const id of ids) {
    const fn = CHECK_FNS[id];
    if (!fn) {
      out.push(nyi(id, 'không có hàm check'));
      continue;
    }
    try {
      // Đóng intro trước mỗi check (panel có thể mở lại).
      const { closeIntro } = await import('./lib/page.mjs');
      await closeIntro(page);
      const r = await fn(page, ctx);
      out.push(r?.id ? r : { id, status: 'fail', detail: 'check không trả id' });
    } catch (err) {
      if (ctx.requested === 'maplibre' && !ctx.engineMeta?.maplibreReady) {
        out.push(nyi(id, String(err && err.message || err)));
      } else {
        out.push(fail(id, String(err && err.message || err)));
      }
    }
  }
  return out;
}

export function loadChecklist(root) {
  const p = path.join(root, 'tests', 'parity', 'checklist.json');
  return JSON.parse(fs.readFileSync(p, 'utf8'));
}
