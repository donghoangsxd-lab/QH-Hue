// Shell UI tối thiểu sau boot MapLibre: trục droplist, HT/QH mắt, lọc đồ án, parity hooks.
// STEP 11 mới nối đủ A–F; STEP 5 đủ để map-gesture / split-pair / qhpk-toggle / zoom-window / chú giải.

import { setAllPlansVisible } from './planning.js';

function wireAxisTabs() {
  const root = document.getElementById('layerMain');
  if (!root || root.dataset.mlShell) return;
  root.dataset.mlShell = '1';
  const tabs = [...root.querySelectorAll('[data-main-tab]')];
  const show = (id) => {
    tabs.forEach((btn) => {
      const on = btn.dataset.mainTab === id;
      btn.classList.toggle('active', on);
      btn.classList.toggle('is-current', on);
      btn.setAttribute('aria-selected', String(on));
    });
    root.querySelectorAll('[data-main-pane]').forEach((pane) => {
      pane.hidden = pane.dataset.mainPane !== id;
    });
    root.dataset.active = id;
    // Mag track (droplist sáu trục)
    document.querySelectorAll('#layerMagTrack [data-main-tab]').forEach((el) => {
      el.classList.toggle('is-current', el.dataset.mainTab === id);
    });
  };
  tabs.forEach((btn) => {
    btn.addEventListener('click', () => show(btn.dataset.mainTab));
  });
  document.querySelectorAll('#layerMagMenu [data-mag-go]').forEach((el) => {
    el.addEventListener('click', () => show(el.dataset.magGo));
  });
  document.querySelectorAll('#axisDock [data-axis-dock]').forEach((el) => {
    el.addEventListener('click', () => {
      document.body.classList.remove('right-collapsed');
      show(el.dataset.axisDock);
    });
  });
  show('quyhoach');
}

function wireQhLevel() {
  const sel = document.getElementById('qhLevelSelect');
  if (!sel || sel.dataset.mlShell) return;
  sel.dataset.mlShell = '1';
  if (![...sel.options].some((o) => o.value === 'qhpk')) return;
  if (!sel.value) sel.value = 'qhpk';
}

function wireAxisAll(paintInfo) {
  const btn = document.getElementById('btnAxisAll');
  if (!btn || btn.dataset.mlShell) return;
  btn.dataset.mlShell = '1';
  let allOn = true;
  btn.addEventListener('click', () => {
    allOn = !allOn;
    btn.setAttribute('aria-pressed', String(allOn));
    btn.classList.toggle('active', allOn);
    setAllPlansVisible(null, paintInfo, allOn);
  });
}

function wirePlanFilterUi(paintInfo, plans) {
  // #projectList flex:1 — nhét filter vào đây, lấp đầy chiều cao (ui-spec), không để khoảng trống phía trên.
  const projectList = document.getElementById('projectList');
  if (!projectList) return;
  Object.assign(projectList.style, {
    display: 'flex',
    flexDirection: 'column',
    minHeight: '0',
    overflow: 'hidden'
  });

  let host = document.getElementById('maplibrePlanFilter');
  if (!host) {
    host = document.createElement('div');
    host.id = 'maplibrePlanFilter';
    host.className = 'maplibre-plan-filter';
    host.style.cssText = [
      'display:flex',
      'flex-direction:column',
      'flex:1 1 auto',
      'min-height:0',
      'width:100%',
      'padding:2px 2px 8px',
      'font:12px/1.45 var(--font-ui,system-ui,sans-serif)',
      'color:var(--text-main,#e2e8f0)',
      'box-sizing:border-box'
    ].join(';');
    host.innerHTML = `<div class="legend-sub" style="margin:0 0 6px;flex:0 0 auto">Lọc đồ án (MapLibre)</div>`;
    const list = document.createElement('div');
    list.id = 'maplibrePlanFilterList';
    list.className = 'project-list';
    list.style.cssText = 'flex:1 1 auto;min-height:0;overflow-y:auto;margin:0;padding:0';
    host.appendChild(list);
    const supersede = document.createElement('label');
    supersede.style.cssText = 'display:flex;gap:8px;align-items:center;margin-top:8px;cursor:pointer;flex:0 0 auto';
    supersede.innerHTML = `<input type="checkbox" id="chk_hide_superseded" checked><span>Ẩn phần bị thay thế (bi_thay_the)</span>`;
    host.appendChild(supersede);
    projectList.innerHTML = '';
    projectList.appendChild(host);
    const search = document.getElementById('projectSearch');
    if (search) {
      search.hidden = false;
      search.placeholder = 'Tìm đồ án…';
      search.addEventListener('input', () => {
        const q = String(search.value || '').trim().toLowerCase();
        list.querySelectorAll('.project-row').forEach((row) => {
          const t = (row.textContent || '').toLowerCase();
          row.style.display = !q || t.includes(q) ? '' : 'none';
        });
      });
    }
  }
  const list = document.getElementById('maplibrePlanFilterList');
  if (!list) return;
  list.innerHTML = '';
  for (const plan of plans || []) {
    if (plan.kind === 'boundary' || plan.level === 'ranh') continue;
    const row = document.createElement('label');
    row.className = 'project-row';
    row.style.cssText = 'display:flex;gap:8px;align-items:flex-start;margin:4px 0;cursor:pointer';
    const chk = document.createElement('input');
    chk.type = 'checkbox';
    chk.checked = paintInfo?.isPlanVisible?.(plan.slug) !== false;
    chk.addEventListener('change', () => {
      paintInfo?.setPlanVisible?.(plan.slug, chk.checked);
      window.__maplibreProto?.planPaintInfo?.setPlanVisible?.(plan.slug, chk.checked);
    });
    const span = document.createElement('span');
    span.textContent = plan.name || plan.slug;
    row.appendChild(chk);
    row.appendChild(span);
    list.appendChild(row);
  }
  const hideChk = document.getElementById('chk_hide_superseded');
  if (hideChk && !hideChk.dataset.mlBound) {
    hideChk.dataset.mlBound = '1';
    hideChk.addEventListener('change', (e) => {
      paintInfo?.setHideSuperseded?.(e.target.checked);
    });
  }
}

/** Facade Leaflet-like cho parity harness (__qhParityMap). */
export function installParityFacade(map) {
  const facade = {
    getCenter() {
      const c = map.getCenter();
      return { lat: c.lat, lng: c.lng };
    },
    getZoom() {
      return map.getZoom();
    },
    setView(latlng, z) {
      const lat = Array.isArray(latlng) ? latlng[0] : latlng.lat;
      const lng = Array.isArray(latlng) ? latlng[1] : latlng.lng;
      map.jumpTo({ center: [lng, lat], zoom: z ?? map.getZoom() });
      return facade;
    },
    panBy() { /* no-op */ },
    on() { return facade; },
    off() { return facade; },
    fire() { return facade; },
    invalidateSize() {
      try { map.resize(); } catch { /* */ }
    },
    getContainer() {
      return map.getContainer();
    },
    latLngToContainerPoint(latlng) {
      const lat = Array.isArray(latlng) ? latlng[0] : latlng.lat;
      const lng = Array.isArray(latlng) ? latlng[1] : latlng.lng;
      const p = map.project([lng, lat]);
      return { x: p.x, y: p.y };
    },
    _maplibre: map
  };
  window.__qhParityMap = facade;
  window.__qhParityBindMap = () => {
    window.__qhParityMap = facade;
    return facade;
  };
  return facade;
}

export function initMapLibreShell({ map, paintInfo, plans }) {
  wireAxisTabs();
  wireQhLevel();
  wireAxisAll(paintInfo);
  wirePlanFilterUi(paintInfo, plans);
  installParityFacade(map);

  // Mở panel phải nếu đang thu (parity openAxis)
  document.body.classList.remove('right-collapsed');
  const layerMain = document.getElementById('layerMain');
  if (layerMain) layerMain.hidden = false;
}
