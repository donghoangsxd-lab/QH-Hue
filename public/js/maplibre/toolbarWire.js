/**
 * Gắn thanh công cụ phải khi boot MapLibre (app.js return sớm — không chạy init Leaflet).
 * Phạm vi: cột nút phải + palette phác thảo; không đụng trục A–F.
 */

import { showToast, announceFloat, announceTool, FLOAT_OPEN_EVENT, ico } from '../utils.js';
import { wireToolbarGroupMenus, closeToolbarMenus } from '../toolbarMenus.js';
import { isSplitGlOn, setSplitGl, setSplitKindGl, getSplitKindGl } from './planMapGl.js';
import { kmlTextFromFile, sketchShapesFromKml, KML_MAX_BYTES } from '../kmlLoad.js';
import { sketchShapesFromDxf } from '../sketchExport.js';
import { attachTelex } from '../telex.js';
import { canAdminAxis } from '../authRole.js';
import { createInvestFromSketch } from '../investLayer.js';
import { cloneSelectionToSketchGl } from './adminHostGl.js';
import { suggestedFilenames } from './tools/exportCad.js';
import { inspectAccessGlAt, clearInspectGl } from './inspectAccessGl.js';
import { wirePrintLayoutGl } from './printLayoutGl.js';
import { wireSketchCoordImport } from '../sketchCoordImportUi.js';
import {
  wireSketchPaletteUi, placeSketchPalette, paintSketchPalette, closeSketchFlyouts, toggleSketchFlyout,
  sketchColorTarget, setSketchSelect
} from '../sketchPalette.js';

const MEASURE_BTN = {
  'measure-distance': ['btnMeasureDist', 'ruler'],
  'measure-area': ['btnMeasureArea', 'area'],
  'measure-profile': ['btnMeasureProfile', 'profile']
};

function syncMeasureButtons(tool) {
  for (const [name, [id, icon]] of Object.entries(MEASURE_BTN)) {
    const btn = $(id);
    if (!btn) continue;
    const on = tool === name;
    btn.classList.toggle('active', on);
    btn.setAttribute('aria-pressed', String(on));
    if (id === 'btnMeasureProfile') {
      const label = on ? 'Lát cắt địa hình (đang bật — bấm để tắt)' : 'Lát cắt địa hình';
      btn.title = label;
      btn.setAttribute('aria-label', on ? 'Tắt lát cắt địa hình' : 'Lát cắt địa hình');
      const use = btn.querySelector('use');
      if (use) use.setAttribute('href', on ? '#i-close' : '#i-profile');
      else btn.innerHTML = `${ico(on ? 'close' : 'profile')}Lát cắt địa hình`;
    } else {
      btn.innerHTML = ico(on ? 'close' : icon);
    }
  }
  const pick = $('btnMeasurePick');
  if (pick) {
    const on = tool === 'measure-distance' || tool === 'measure-area' || tool === 'measure-profile';
    pick.classList.toggle('active', on);
    pick.setAttribute('aria-pressed', String(on));
    pick.innerHTML = ico(on ? 'close' : 'ruler');
  }
}

/** Khớp CITY_BOUNDS Leaflet / axesUi — tránh import axesUi (boot nặng). */
const CITY_BOUNDS_GL = [[107.034, 15.995], [108.195, 16.743]];

function fitCityFrameGl({ animate = false } = {}) {
  const map = mapGl();
  if (!map?.fitBounds) return;
  const padding = window.__maplibreAxes?.cityFramePaddingGl?.()
    || { top: 48, bottom: 48, left: 98, right: 72 };
  try {
    map.fitBounds(CITY_BOUNDS_GL, {
      padding,
      animate: !!animate,
      duration: animate ? 600 : 0
    });
  } catch { /* */ }
}

const TOOL_MAP = Object.freeze({
  spline: 'sketch-line',
  polyline: 'sketch-line',
  polygon: 'sketch-polygon',
  arrow: 'sketch-line',
  circle: 'sketch-circle',
  text: 'sketch-text'
});

const $ = (id) => document.getElementById(id);

function tools() {
  return window.__maplibreTools || null;
}

function mapGl() {
  return window.__maplibreProto?.map || null;
}

function closeIntro() {
  document.getElementById('introOverlay')?.remove();
  document.body.classList.remove('intro-open');
}

function setSketchPalette(open) {
  const pal = $('sketchPalette');
  if (!pal) return false;
  pal.hidden = !open;
  if (open) {
    pal.style.display = '';
    pal.removeAttribute('hidden');
    placeSketchPalette();
    announceFloat('sketch');
  } else {
    closeSketchFlyouts();
    pal.setAttribute('hidden', '');
  }
  $('btnSketch')?.setAttribute('aria-pressed', open ? 'true' : 'false');
  $('btnSketch')?.classList.toggle('active', !!open);
  return true;
}

/** Đóng palette khi mở bảng nổi / công cụ khác (khớp Leaflet tuckSketchBar). */
function wireSketchFloatExclusive() {
  if (document.documentElement.dataset.mlSketchFloat === '1') return;
  document.documentElement.dataset.mlSketchFloat = '1';
  document.addEventListener(FLOAT_OPEN_EVENT, (e) => {
    if (e.detail === 'sketch') return;
    const pal = $('sketchPalette');
    if (!pal || pal.hidden) return;
    setSketchPalette(false);
    tools()?.deactivate?.();
  });
}

function syncSketchInvestBtn() {
  const btn = $('btnSketchToInvest');
  if (btn) btn.hidden = !canAdminAxis('dautu');
}

function syncToolUi(toolKey) {
  document.querySelectorAll('#sketchPalette [data-tool]').forEach((b) => {
    const on = !!toolKey && b.dataset.tool === toolKey;
    b.classList.toggle('active', on);
    b.setAttribute('aria-pressed', String(on));
  });
}

let paletteKey = '';

/** onChange của tools chạy cả khi rê chuột: chỉ vẽ lại panel khi kiểu, công cụ hoặc hình chọn đổi. */
function syncSketchPalette(api, force = false) {
  const t = tools() || api;
  const pal = $('sketchPalette');
  if (!t?.getPaintStyle || !pal || (pal.hidden && !force)) return;
  const s = t.getPaintStyle();
  const selectedId = t.getSelectedId?.() || null;
  const key = JSON.stringify([s, selectedId, t.getTool?.()]);
  if (!force && key === paletteKey) return;
  paletteKey = key;
  const selected = selectedId ? t.getItems().find((it) => it.id === selectedId) : null;
  setSketchSelect('sketchTextSize', s.sizePx);
  setSketchSelect('sketchTextBoxStyle', s.boxStyle);
  const lock = $('sketchTextMapLock');
  if (lock) lock.checked = !!s.scaleWithMap;
  paintSketchPalette({ ...s, textActive: t.getTool?.() === 'sketch-text' || selected?.tool === 'text' });
}

function wireSketchPalette(api) {
  const pal = $('sketchPalette');
  if (!pal || pal.dataset.mlWired === '1') return;
  pal.dataset.mlWired = '1';

  wireSketchCoordImport(async (pack) => {
    const t = api;
    if (!t?.importItems) throw new Error('Phác thảo chưa sẵn sàng.');
    try {
      const { count } = await t.importItems(pack.shapes);
      const pts = pack.shapes.flatMap((s) => s.pts || []);
      const map = mapGl();
      if (map?.fitBounds && pts.length) {
        const lngs = pts.map((p) => +p.lng);
        const lats = pts.map((p) => +p.lat);
        map.fitBounds(
          [[Math.min(...lngs), Math.min(...lats)], [Math.max(...lngs), Math.max(...lats)]],
          { padding: 28, maxZoom: 16 }
        );
      }
      t.setSessionActive?.(true);
      const kind = pack.shape === 'polyline' ? 'đường gấp khúc' : 'đa giác';
      showToast(`✓ Đã tạo ${kind} từ ${pack.points.length} điểm`, 'success');
      return count;
    } catch (err) {
      showToast(`❌ ${err.message || 'Không tạo được ranh giới từ tọa độ.'}`, 'error');
      throw err;
    }
  });

  wireSketchPaletteUi();
  let telexOn = true;
  const telexBtn = $('btnSketchTelex');
  if (telexBtn) {
    telexBtn.classList.toggle('active', telexOn);
    telexBtn.setAttribute('aria-pressed', String(telexOn));
  }
  document.addEventListener('focusin', (e) => {
    const ta = e.target;
    if (!ta?.classList?.contains('maplibre-sketch-text-editor') || ta.dataset.telexWired === '1') return;
    ta.dataset.telexWired = '1';
    attachTelex(ta, () => telexOn);
  });
  const initial = document.querySelector('#sketchColorPop [aria-checked="true"]')?.dataset?.color || '#f43f5e';
  api.setPaintStyle?.({ color: initial, textColor: initial, weight: 3, dash: false, opacity: 1 });
  window.__maplibreSyncSketchPalette = () => syncSketchPalette(api);
  syncSketchPalette(api, true);

  let activeToolKey = null;

  pal.addEventListener('click', async (e) => {
    const t = tools() || api;
    if (!t) return;

    const toolBtn = e.target.closest('[data-tool]');
    if (toolBtn) {
      const key = toolBtn.dataset.tool;
      const mapped = TOOL_MAP[key];
      if (!mapped) return;
      if (activeToolKey === key && t.getTool?.()) {
        activeToolKey = null;
        syncToolUi(null);
        t.setSessionActive?.(true);
        t.activate?.('select');
        return;
      }
      activeToolKey = key;
      syncToolUi(key);
      t.setSessionActive?.(true);
      t.activate?.(mapped);
      const hostEl = mapGl()?.getContainer?.();
      if (hostEl) hostEl.dataset.sketchKind = key;
      return;
    }

    const styleBtn = e.target.closest('[data-text-style]');
    if (styleBtn) {
      const kind = styleBtn.dataset.textStyle;
      const cur = t.getPaintStyle?.() || {};
      const next = { [kind]: !cur[kind] };
      t.setPaintStyle?.(next);
      return;
    }

    const flyBtn = e.target.closest('[data-flyout]');
    if (flyBtn) {
      toggleSketchFlyout(flyBtn);
      return;
    }

    const colorBtn = e.target.closest('[data-color]');
    if (colorBtn) {
      const key = sketchColorTarget() === 'text' ? 'textColor' : 'color';
      t.setPaintStyle?.({ [key]: colorBtn.dataset.color });
      closeSketchFlyouts();
      return;
    }

    const weightBtn = e.target.closest('[data-weight]');
    if (weightBtn) {
      t.setPaintStyle?.({ weight: Number(weightBtn.dataset.weight) || 3 });
      return;
    }

    if (e.target.closest('#btnSketchDash')) {
      const next = !t.getPaintStyle?.()?.dash;
      t.setPaintStyle?.({ dash: next });
      return;
    }

    const opacityBtn = e.target.closest('#sketchOpacityRow [data-opacity]');
    if (opacityBtn) {
      const opacity = Number(opacityBtn.dataset.opacity);
      if (Number.isNaN(opacity)) return;
      t.setPaintStyle?.({ opacity });
      return;
    }

    if (e.target.closest('#btnSketchUndo')) {
      if (!t.undo?.()) showToast('Không còn bước để hoàn tác', 'info');
      return;
    }
    if (e.target.closest('#btnSketchRedo')) {
      if (!t.redo?.()) showToast('Không còn bước để làm lại', 'info');
      return;
    }
    if (e.target.closest('#btnSketchClear')) {
      if (t.getSelectedId?.()) {
        t.deleteSelected?.();
        showToast('Đã xóa hình đang chọn', 'info');
      } else {
        t.clearItems?.();
        showToast('Đã xóa toàn bộ hình phác thảo', 'info');
      }
      return;
    }
    if (e.target.closest('#btnSketchClone')) {
      const cloned = await cloneSelectionToSketchGl();
      if (!cloned) showToast('Hãy chọn thửa đất, lô quy hoạch, đồ án hoặc phường/xã trước khi nhân bản.', 'info');
      else showToast(`Đã nhân bản ${cloned.count} ranh thành phác thảo`, 'success');
      return;
    }
    if (e.target.closest('#btnSketchTelex')) {
      telexOn = !telexOn;
      const btn = $('btnSketchTelex');
      btn?.classList.toggle('active', telexOn);
      btn?.setAttribute('aria-pressed', String(telexOn));
      return;
    }
    if (e.target.closest('#btnSketchToInvest')) {
      if (!canAdminAxis('dautu')) {
        showToast('Cần quyền quản trị trục Dự án đầu tư để ghi dự án', 'error');
        return;
      }
      const items = (tools() || api)?.getItems?.() || [];
      if (!items.length) return;
      const row = $('sketchInvestRow');
      if (row) {
        row.hidden = !row.hidden;
        if (!row.hidden) $('sketchInvestName')?.focus();
      }
      return;
    }
    if (e.target.closest('#btnSketchInvestSave')) {
      void (async () => {
        if (!canAdminAxis('dautu')) {
          showToast('Cần quyền quản trị trục Dự án đầu tư để ghi dự án', 'error');
          return;
        }
        const name = String($('sketchInvestName')?.value || '').replace(/\s+/g, ' ').trim();
        if (!name) {
          showToast('Bắt buộc nhập tên dự án', 'error');
          $('sketchInvestName')?.focus();
          return;
        }
        const items = (tools() || api)?.getItems?.() || [];
        const polys = [];
        items.forEach((it) => {
          if (it.tool === 'polygon' && it.pts?.length >= 3) {
            const ring = it.pts.map((p) => [p.lng, p.lat]);
            const a = ring[0];
            const b = ring[ring.length - 1];
            if (a[0] !== b[0] || a[1] !== b[1]) ring.push([a[0], a[1]]);
            polys.push([ring]);
          } else if (it.ring?.length >= 4) {
            polys.push([it.ring]);
          }
        });
        if (!polys.length) {
          showToast('Cần ít nhất một đa giác hoặc vòng tròn để làm ranh dự án', 'error');
          return;
        }
        const geometry = polys.length === 1
          ? { type: 'Polygon', coordinates: polys[0] }
          : { type: 'MultiPolygon', coordinates: polys };
        try {
          await createInvestFromSketch({ name, geometry });
          (tools() || api)?.clearItems?.();
          const nameEl = $('sketchInvestName');
          if (nameEl) nameEl.value = '';
          const row = $('sketchInvestRow');
          if (row) row.hidden = true;
          showToast('Đã ghi dự án vào Đang nghiên cứu');
        } catch (err) {
          showToast(err.message || 'Không ghi được dự án', 'error');
        }
      })();
      return;
    }
    if (e.target.closest('#btnSketchImport')) {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = '.kml,.kmz,.dxf,application/vnd.google-earth.kml+xml,application/vnd.google-earth.kmz,application/dxf,image/vnd.dxf';
      input.addEventListener('change', async () => {
        const file = input.files?.[0];
        if (!file || !t.importItems) return;
        const name = String(file.name || '');
        let pack;
        let kind = 'KML/KMZ';
        try {
          if (/\.dxf$/i.test(name)) {
            kind = 'DXF';
            if (file.size > KML_MAX_BYTES) throw new Error('File lớn hơn 8 MB. Rút gọn hình rồi nhập lại.');
            pack = sketchShapesFromDxf(await file.text());
          } else {
            pack = sketchShapesFromKml(await kmlTextFromFile(file));
          }
        } catch (err) {
          showToast(`❌ ${err.message || `Không nhập được file ${kind}.`}`, 'error');
          return;
        }
        try {
          const { count } = await t.importItems(pack.shapes);
          const pts = pack.shapes.flatMap((s) => s.pts || []);
          const map = mapGl();
          if (map?.fitBounds && pts.length) {
            const lngs = pts.map((p) => +p.lng);
            const lats = pts.map((p) => +p.lat);
            map.fitBounds(
              [[Math.min(...lngs), Math.min(...lats)], [Math.max(...lngs), Math.max(...lats)]],
              { padding: 28, maxZoom: 16 }
            );
          }
          t.setSessionActive?.(true);
          const extra = pack.dropped ? ` · bỏ qua ${pack.dropped}` : '';
          showToast(`✓ Đã nhập ${count} hình${extra}`, 'success');
        } catch (err) {
          showToast(`❌ ${err.message || 'Nhập file thất bại.'}`, 'error');
        }
      });
      input.click();
      return;
    }
    const exp = e.target.closest('[data-export]');
    if (exp) {
      closeSketchFlyouts();
      try {
        const names = suggestedFilenames();
        if (exp.dataset.export === 'kml' && t.exportKml) {
          const text = await t.exportKml();
          downloadText(text, names.kml, 'application/vnd.google-earth.kml+xml');
          showToast('Đã tải KML', 'success');
        } else if (exp.dataset.export === 'kmz' && t.exportKmz) {
          const bytes = await t.exportKmz();
          downloadBlob(bytes, names.kmz, 'application/vnd.google-earth.kmz');
          showToast('Đã tải KMZ', 'success');
        } else if (exp.dataset.export === 'dxf' && t.exportDxf) {
          const out = await t.exportDxf();
          downloadText(out.text, out.filenames?.dxf || names.dxf, 'application/dxf');
          showToast('Đã tải DXF', 'success');
        } else {
          showToast('Xuất định dạng này trên MapLibre đang bổ sung', 'info');
        }
      } catch (err) {
        console.warn('[toolbarWire] export', err);
        showToast(`❌ ${err.message || 'Xuất file thất bại.'}`, 'error');
      }
    }
  });

  $('sketchTextSize')?.addEventListener('change', () => {
    const t = tools() || api;
    const sizePx = Number($('sketchTextSize')?.value) || 16;
    t.setPaintStyle?.({ sizePx });
  });
  $('sketchTextBoxStyle')?.addEventListener('change', () => {
    const t = tools() || api;
    const boxStyle = $('sketchTextBoxStyle')?.value || 'none';
    t.setPaintStyle?.({ boxStyle });
  });
  $('sketchTextMapLock')?.addEventListener('change', () => {
    const t = tools() || api;
    const on = !!$('sketchTextMapLock')?.checked;
    t.setPaintStyle?.({ mapLock: on, scaleWithMap: on });
  });
}

function downloadText(text, name, type) {
  const blob = new Blob([text], { type: type || 'text/plain' });
  const a = document.createElement('a');
  const href = URL.createObjectURL(blob);
  a.href = href;
  a.download = name;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(href), 2000);
}

function downloadBlob(data, name, type) {
  const blob = data instanceof Blob ? data : new Blob([data], { type: type || 'application/octet-stream' });
  const a = document.createElement('a');
  const href = URL.createObjectURL(blob);
  a.href = href;
  a.download = name;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(href), 2000);
}

function wireCompareChooser() {
  const btn = $('btnToggleCompare');
  const menu = $('compareChooser');
  if (!btn || !menu || btn.dataset.mlCompare === '1') return;

  // Gỡ listener toggle thẳng của planMapGl — thay bằng droplist giống Leaflet.
  const fresh = btn.cloneNode(true);
  btn.parentNode?.replaceChild(fresh, btn);
  fresh.dataset.mlCompare = '1';

  const paintKind = (kind = 'same') => {
    menu.querySelectorAll('[data-split-kind]').forEach((el) => {
      el.setAttribute('aria-checked', String(el.dataset.splitKind === kind));
    });
  };
  const close = () => {
    menu.hidden = true;
    fresh.setAttribute('aria-expanded', 'false');
  };
  const open = () => {
    paintKind(getSplitKindGl());
    menu.hidden = false;
    const r = fresh.getBoundingClientRect();
    const top = Math.max(4, Math.min(r.top, window.innerHeight - menu.offsetHeight - 4));
    menu.style.left = `${Math.round(r.left - menu.offsetWidth - 6)}px`;
    menu.style.top = `${Math.round(top)}px`;
    fresh.setAttribute('aria-expanded', 'true');
  };

  fresh.addEventListener('click', async (e) => {
    e.stopPropagation();
    if (isSplitGlOn()) {
      await setSplitGl(false);
      close();
      return;
    }
    if (menu.hidden) open();
    else close();
  });
  menu.addEventListener('click', async (e) => {
    const item = e.target.closest('[data-split-kind]');
    if (!item) return;
    e.stopPropagation();
    const kind = item.dataset.splitKind === 'offset' ? 'offset' : 'same';
    await setSplitKindGl(kind);
    paintKind(kind);
    if (!isSplitGlOn()) await setSplitGl(true);
    close();
  });
  document.addEventListener('pointerdown', (e) => {
    if (e.target.closest('#btnToggleCompare, #compareChooser, #tbViewPick')) return;
    close();
  });
}

function wireMeasureButtons(api) {
  const activate = (name) => {
    const cur = api?.getTool?.();
    // Bấm lại nút đang bật → activate tự xóa nét đo + tắt (ui-spec).
    if (cur !== name) {
      announceTool('measure');
      setSketchPalette(false);
    }
    api?.activate?.(name);
    syncMeasureButtons(api?.getTool?.() || null);
    syncTerrainProfileFromTools(api);
  };
  $('btnMeasureDist')?.addEventListener('click', () => activate('measure-distance'));
  $('btnMeasureArea')?.addEventListener('click', () => activate('measure-area'));
  const profile = $('btnMeasureProfile');
  if (profile && profile.dataset.mlWired !== '1') {
    profile.dataset.mlWired = '1';
    profile.addEventListener('click', () => activate('measure-profile'));
  }

  // Menu Đo do toolbarMenus mở/đóng; Dist/Area/Profile nhận click từ menu.
}

function syncTerrainProfileFromTools(api) {
  const sync = window.__qhSyncTerrainProfile;
  if (typeof sync !== 'function') return;
  const tool = api?.getTool?.() || null;
  if (tool !== 'measure-profile') {
    sync(null, []);
    return;
  }
  const draft = api?.getDraftPts?.() || [];
  const pts = draft.map((p) => [p.lng, p.lat]);
  sync('profile', pts);
}

function wireLocateGps() {
  const btn = $('btnLocateGPS');
  if (!btn || btn.dataset.mlWired === '1') return;
  btn.dataset.mlWired = '1';
  btn.addEventListener('click', () => {
    const map = mapGl();
    if (!map) return;
    if (!navigator.geolocation) {
      showToast('Trình duyệt không hỗ trợ định vị.', 'error');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = pos.coords.latitude;
        const lng = pos.coords.longitude;
        try {
          map.easeTo({ center: [lng, lat], zoom: Math.max(map.getZoom() || 0, 16), duration: 600 });
        } catch { /* */ }
        showToast(`Vị trí: ${lat.toFixed(5)}, ${lng.toFixed(5)}`, 'success');
      },
      () => showToast('Không lấy được vị trí hiện tại.', 'error'),
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
    );
  });
}

function wirePrint(apiCtx) {
  wirePrintLayoutGl({
    onOpen: () => {
      // Palette phác thảo và hộp in cùng góc phải — đóng palette (Leaflet tuck) + báo float.
      setSketchPalette(false);
      tools()?.deactivate?.();
      announceFloat('print');
    }
  });
  void apiCtx;
}

function resizeMapGl() {
  const map = mapGl();
  try { map?.resize?.(); } catch { /* */ }
  try { window.__qhParityMap?.invalidateSize?.({ pan: false }); } catch { /* */ }
}

/** Thu/mở panel trục — app.js MapLibre return sớm nên không gắn listener Leaflet. */
function setRightPanelCollapsed(collapsed) {
  const next = !!collapsed;
  const was = document.body.classList.contains('right-collapsed');
  document.body.classList.toggle('right-collapsed', next);
  document.dispatchEvent(new CustomEvent('qh-title-sync'));
  requestAnimationFrame(() => {
    document.dispatchEvent(new CustomEvent('qh-title-sync'));
    if (was !== next) {
      resizeMapGl();
      requestAnimationFrame(resizeMapGl);
    }
  });
}

function wireRightPanelCollapse() {
  const btn = $('btnCollapseRightPanel');
  if (btn && btn.dataset.mlWired !== '1') {
    btn.dataset.mlWired = '1';
    btn.addEventListener('click', () => setRightPanelCollapsed(true));
  }
  const sheetHandle = $('btnSheetHandle');
  if (sheetHandle && sheetHandle.dataset.mlWired !== '1') {
    sheetHandle.dataset.mlWired = '1';
    let sheetDrag = 0;
    sheetHandle.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      sheetDrag = 0;
      const y0 = e.clientY;
      const panel = $('rightPanel');
      const move = (ev) => {
        const dy = Math.max(0, ev.clientY - y0);
        sheetDrag = dy;
        if (panel) panel.style.transform = dy ? `translateY(${dy}px)` : '';
      };
      const up = () => {
        if (panel) panel.style.transform = '';
        if (sheetDrag > 48) setRightPanelCollapsed(true);
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', up);
        window.removeEventListener('pointercancel', cancel);
      };
      // pointercancel (trinh duyet gianh cu chi, mat focus...) khong phai nguoi dung keo xuong:
      // chi tra panel ve cho, khong thu panel.
      const cancel = () => {
        if (panel) panel.style.transform = '';
        sheetDrag = 0;
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', up);
        window.removeEventListener('pointercancel', cancel);
      };
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', up);
      window.addEventListener('pointercancel', cancel);
    });
    sheetHandle.addEventListener('click', () => {
      if (sheetDrag > 8) { sheetDrag = 0; return; }
      setRightPanelCollapsed(true);
    });
  }
  // Mở lại từ dải trục / RIGHT_TAB_EVENT / showAxis — gọi resize khi class đổi.
  if (!document.documentElement.dataset.mlPanelResizeWatch) {
    document.documentElement.dataset.mlPanelResizeWatch = '1';
    let prev = document.body.classList.contains('right-collapsed');
    new MutationObserver(() => {
      const now = document.body.classList.contains('right-collapsed');
      if (now === prev) return;
      prev = now;
      requestAnimationFrame(() => {
        resizeMapGl();
        requestAnimationFrame(resizeMapGl);
      });
    }).observe(document.body, { attributes: true, attributeFilter: ['class'] });
  }
  window.__qhSetRightPanelCollapsed = setRightPanelCollapsed;
}

function wireExpandBottom() {
  const btn = $('btnExpandBottomPanel');
  if (!btn || btn.dataset.mlWired === '1') return;
  btn.dataset.mlWired = '1';
  btn.addEventListener('click', async () => {
    try {
      const { setBottomPanelCollapsed } = await import('../uiComponents.js');
      setBottomPanelCollapsed(false);
    } catch {
      document.body.classList.remove('bottom-collapsed');
    }
  });
  $('btnCollapseBottomPanel')?.addEventListener('click', async () => {
    try {
      const { setBottomPanelCollapsed } = await import('../uiComponents.js');
      setBottomPanelCollapsed(true);
    } catch {
      document.body.classList.add('bottom-collapsed');
    }
  });
}

async function wireAuth() {
  const btn = $('btnAuth');
  if (!btn || btn.dataset.mlWired === '1') return;
  let toggleAuthModal;
  try {
    ({ toggleAuthModal } = await import('../uiComponents.js'));
  } catch (err) {
    console.warn('[toolbarWire] auth import', err);
    return;
  }
  btn.dataset.mlWired = '1';
  btn.addEventListener('click', () => {
    try { toggleAuthModal(); }
    catch (err) { console.warn('[toolbarWire] auth', err); }
  });
  $('btnCloseAuthModal')?.addEventListener('click', () => {
    try { toggleAuthModal(); } catch { /* */ }
  });
}

function wireFitCity() {
  // NavigationControl không có nút nhà — dblclick logo / Esc đo xong: fit city qua sự kiện tùy chọn.
  // Gắn phím tắt Alt+H (toàn cảnh) — không thêm nút mới vào cột.
  if (document.documentElement.dataset.mlFitCity === '1') return;
  document.documentElement.dataset.mlFitCity = '1';
  window.addEventListener('keydown', (e) => {
    if (!(e.altKey && (e.key === 'h' || e.key === 'H'))) return;
    const tag = e.target?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || e.target?.isContentEditable) return;
    fitCityFrameGl({ animate: true });
  });
}

/**
 * @param {object} ctx
 * @param {object} ctx.map
 * @param {object} ctx.toolsApi
 */
export async function wireMapLibreToolbar(ctx = {}) {
  const api = ctx.toolsApi || tools();
  closeIntro();
  wireToolbarGroupMenus();

  try {
    const { initOverview } = await import('../overview.js');
    initOverview();
  } catch (err) {
    console.warn('[toolbarWire] overview', err);
  }

  try {
    const { initFaqPanel } = await import('../faqPanel.js');
    initFaqPanel();
  } catch (err) {
    console.warn('[toolbarWire] faq', err);
  }

  try {
    const { initViewLink } = await import('../viewLink.js');
    initViewLink();
  } catch (err) {
    console.warn('[toolbarWire] viewLink', err);
  }

  try {
    const { initView3d } = await import('../view3dPanel.js');
    initView3d([]);
  } catch (err) {
    console.warn('[toolbarWire] view3d', err);
  }

  try {
    const { initToggle2d3d } = await import('./toggle2d3d.js');
    initToggle2d3d();
  } catch (err) {
    console.warn('[toolbarWire] toggle2d3d', err);
  }

  try {
    const { initMobileShell } = await import('../mobileShell.js');
    initMobileShell();
  } catch (err) {
    console.warn('[toolbarWire] mobile', err);
  }

  wireSketchFloatExclusive();
  syncSketchInvestBtn();
  document.addEventListener('qh-admin-changed', syncSketchInvestBtn);

  window.__maplibreSyncMeasureButtons = syncMeasureButtons;
  syncMeasureButtons(api?.getTool?.() || null);

  if (api) {
    wireMeasureButtons(api);
    wireSketchPalette(api);

    const sketchBtn = $('btnSketch');
    if (sketchBtn && sketchBtn.dataset.mlWired !== '1') {
      sketchBtn.dataset.mlWired = '1';
      sketchBtn.addEventListener('click', () => {
        const pal = $('sketchPalette');
        const open = !pal || pal.hidden || getComputedStyle(pal).display === 'none';
        setSketchPalette(open);
        if (open) {
          syncToolUi(null);
          api.setSessionActive?.(true);
          api.setPaintStyle?.({ opacity: 1 });
          syncSketchPalette(api, true);
          syncMeasureButtons(api.getTool?.() || null);
        } else {
          api.setSessionActive?.(false);
          api.deactivate?.();
          syncMeasureButtons(null);
        }
      });
    }
  }

  wireLocateGps();
  wirePrint(ctx);
  wireRightPanelCollapse();
  wireExpandBottom();
  await wireAuth();
  wireCompareChooser();
  wireFitCity();

  // Lát cắt địa hình: init panel + đồng bộ draftPts → terrainProfile (cùng Leaflet).
  try {
    const { initTerrainProfile, syncTerrainProfile } = await import('../terrainProfile.js');
    initTerrainProfile([]);
    window.__qhSyncTerrainProfile = syncTerrainProfile;
    if (!window.__qhTerrainProfileCloseWired) {
      window.__qhTerrainProfileCloseWired = true;
      $('btnCloseProfile')?.addEventListener('click', () => {
        const api = tools();
        if (api?.getTool?.() === 'measure-profile') {
          api.activate?.('measure-profile'); // bấm lại → tắt
        } else {
          syncTerrainProfile(null, []);
        }
        syncMeasureButtons(api?.getTool?.() || null);
      });
    }
  } catch (err) {
    console.warn('[toolbarWire] terrainProfile', err);
  }

  // Inspect: bật cờ UI + gắn GL map click khi inspect-on.
  const inspect = $('btnInspectMode');
  if (inspect && inspect.dataset.mlWired !== '1') {
    inspect.dataset.mlWired = '1';
    inspect.addEventListener('click', () => {
      const on = !inspect.classList.contains('active');
      inspect.classList.toggle('active', on);
      inspect.setAttribute('aria-pressed', String(on));
      document.body.classList.toggle('inspect-on', on);
      showToast(on ? 'Tra cứu: bấm lên bản đồ để xem thông tin tiếp cận hạ tầng' : 'Đã tắt chế độ tra cứu', 'info');
      if (!on) clearInspectGl();
    });
  }

  // Gắn GL map click cho inspect mode (một lần).
  const glMap = mapGl();
  if (glMap && !glMap.__inspectGlClickBound) {
    glMap.__inspectGlClickBound = true;
    glMap.on('click', (e) => {
      if (!document.body.classList.contains('inspect-on')) return;
      // Không xử lý khi bấm vào panel/UI
      const target = e.originalEvent?.target;
      if (target?.closest?.('#maplibreInspectPanel, #planInfoSlot, .leaflet-popup, .maplibre-lots-host, #rightPanel, #layerMain')) return;
      inspectAccessGlAt(e.lngLat.lat, e.lngLat.lng).catch(err => {
        console.warn('[inspect-gl] toolbar click', err);
        showToast('Chưa tra được khả năng tiếp cận tại điểm này.', 'info');
      });
    });
  }

  window.__maplibreToolbarWired = true;
  return { ok: true };
}
