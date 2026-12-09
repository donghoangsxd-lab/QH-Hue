// Shell UI tối thiểu sau boot MapLibre: trục droplist, HT/QH mắt, lọc đồ án, parity hooks.
// STEP 11 mới nối đủ A–F; STEP 5 đủ để map-gesture / split-pair / qhpk-toggle / zoom-window / chú giải.

import { setAllPlansVisible } from './planning.js';
import {
  allSchemeCatalog,
  schemesForLevel,
  mergedSourceLevels,
  levelMeta
} from './planCatalog.js';

const MAG_ORDER = ['hanhchinh', 'quyhoach', 'hatang', 'xahoi', 'kientruc', 'dautu'];

function paintMagTrack(id) {
  const track = document.getElementById('layerMagTrack');
  if (!track) return;
  const cur = Math.max(0, MAG_ORDER.indexOf(id || 'quyhoach'));
  [...track.querySelectorAll('[data-main-tab]')].forEach((btn, i) => {
    const on = i === cur;
    btn.classList.toggle('is-current', on);
    btn.classList.toggle('is-before', i < cur);
    btn.classList.toggle('is-after', i > cur);
    btn.classList.toggle('active', on);
    btn.setAttribute('aria-selected', String(on));
    if (i !== cur) btn.dataset.dist = String(Math.abs(i - cur));
    else delete btn.dataset.dist;
  });
  document.querySelectorAll('#axisDock [data-axis-dock]').forEach((btn) => {
    const on = btn.dataset.axisDock === id;
    btn.classList.toggle('active', on);
    btn.setAttribute('aria-selected', String(on));
  });
}

function wireAxisTabs() {
  const root = document.getElementById('layerMain');
  if (!root || root.dataset.mlShell) return;
  root.dataset.mlShell = '1';
  const tabs = [...root.querySelectorAll('[data-main-tab]')];
  const show = (rawId) => {
    // Alias cũ trong script chụp / docs: htkt → hatang
    const id = rawId === 'htkt' ? 'hatang' : rawId;
    if (!id || !MAG_ORDER.includes(id)) return;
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
    paintMagTrack(id);
    document.body.classList.remove('right-collapsed');
    const panel = document.getElementById('layerPanel') || document.getElementById('leftPanel');
    if (panel) {
      panel.hidden = false;
      panel.classList.remove('is-collapsed', 'collapsed');
    }
  };
  tabs.forEach((btn) => {
    btn.addEventListener('click', () => show(btn.dataset.mainTab));
  });
  document.querySelectorAll('#layerMagMenu [data-mag-go]').forEach((el) => {
    el.addEventListener('click', () => show(el.dataset.magGo));
  });
  document.querySelectorAll('#axisDock [data-axis-dock]').forEach((el) => {
    el.addEventListener('click', () => show(el.dataset.axisDock));
  });
  document.querySelectorAll('#layerMagTrack [data-main-tab]').forEach((el) => {
    el.addEventListener('click', () => show(el.dataset.mainTab));
  });
  window.__maplibreShowAxis = show;
  show('quyhoach');
}

function currentQhLevel() {
  const sel = document.getElementById('qhLevelSelect');
  const v = String(sel?.value || 'qhpk').toLowerCase();
  if (v === 'qhc' || v === 'qhc10' || v === 'qhc10000') return 'qhc';
  if (v === 'qhct') return 'qhct';
  if (v === 'qhpk') return 'qhpk';
  // QH756 / QHC108 — MapLibre STEP 5 tạm dùng lớp QHPK gộp
  return 'qhpk';
}

function wireQhLevel(paintInfo, rebuildList) {
  const sel = document.getElementById('qhLevelSelect');
  if (!sel || sel.dataset.mlShell) return;
  sel.dataset.mlShell = '1';
  if (![...sel.options].some((o) => o.value === 'qhpk')) return;
  // STEP 5: mặc định cấp phân khu (khớp nguồn gộp đang bật)
  sel.value = 'qhpk';
  sel.hidden = false;
  const apply = () => {
    const level = currentQhLevel();
    for (const row of mergedSourceLevels()) {
      paintInfo?.setPlanVisible?.(row.sourceSlug, row.level === level);
    }
    paintInfo?.setPlanVisible?.('ranh_do_an', true);
    rebuildList?.(level);
  };
  sel.addEventListener('change', apply);
  apply();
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
    const level = currentQhLevel();
    const schemes = schemesForLevel(level);
    paintInfo?.setSchemesVisible?.(schemes.map((s) => s.slug), allOn);
    document.querySelectorAll('#maplibrePlanFilterList input[data-scheme]')
      .forEach((chk) => { chk.checked = allOn; });
  });
}

function wirePlanFilterUi(paintInfo) {
  const projectList = document.getElementById('projectList');
  if (!projectList) return;
  Object.assign(projectList.style, {
    display: 'flex',
    flexDirection: 'column',
    minHeight: '0',
    flex: '1 1 auto',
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
      'padding:2px 2px 6px',
      'font:12px/1.45 var(--font-ui,system-ui,sans-serif)',
      'color:var(--text-main,#e2e8f0)',
      'box-sizing:border-box'
    ].join(';');

    const head = document.createElement('div');
    head.className = 'legend-sub';
    head.style.cssText = 'margin:0 0 4px;flex:0 0 auto';
    head.textContent = 'Lọc đồ án (MapLibre)';
    host.appendChild(head);

    const levelRow = document.createElement('div');
    levelRow.id = 'maplibreLevelToggles';
    levelRow.style.cssText = 'display:flex;flex-wrap:wrap;gap:6px 10px;margin:0 0 6px;flex:0 0 auto';
    host.appendChild(levelRow);

    const list = document.createElement('div');
    list.id = 'maplibrePlanFilterList';
    list.className = 'project-list';
    list.style.cssText = 'flex:1 1 auto;min-height:0;overflow-y:auto;margin:0;padding:0';
    host.appendChild(list);

    const supersede = document.createElement('label');
    supersede.style.cssText = 'display:flex;gap:8px;align-items:center;margin-top:6px;cursor:pointer;flex:0 0 auto';
    supersede.innerHTML = `<input type="checkbox" id="chk_hide_superseded" checked><span>Ẩn phần bị thay thế (bi_thay_the)</span>`;
    host.appendChild(supersede);

    projectList.innerHTML = '';
    projectList.appendChild(host);

    const search = document.getElementById('projectSearch');
    if (search) {
      search.hidden = false;
      search.placeholder = 'Tìm đồ án…';
      // Đưa ô tìm vào đầu host (dưới tiêu đề) để không tạo khoảng trống giữa list và supersede
      if (search.parentElement !== host) {
        head.after(search);
        search.style.cssText = [
          search.style.cssText,
          'flex:0 0 auto',
          'width:100%',
          'margin:0 0 6px',
          'box-sizing:border-box'
        ].filter(Boolean).join(';');
      }
      search.addEventListener('input', () => {
        const q = String(search.value || '').trim().toLowerCase();
        list.querySelectorAll('.project-row').forEach((row) => {
          const t = (row.textContent || '').toLowerCase();
          row.style.display = !q || t.includes(q) ? '' : 'none';
        });
      });
    }
  }

  const levelRow = document.getElementById('maplibreLevelToggles');
  const list = document.getElementById('maplibrePlanFilterList');
  if (!list || !levelRow) return;

  const rebuildLevels = () => {
    levelRow.innerHTML = '';
    const active = currentQhLevel();
    for (const row of mergedSourceLevels()) {
      const lab = document.createElement('label');
      lab.style.cssText = 'display:inline-flex;gap:4px;align-items:center;cursor:pointer;white-space:nowrap';
      const chk = document.createElement('input');
      chk.type = 'checkbox';
      chk.dataset.level = row.level;
      chk.checked = paintInfo?.isPlanVisible?.(row.sourceSlug) !== false
        && (row.level === active || paintInfo?.isPlanVisible?.(row.sourceSlug));
      // Đồng bộ theo cấp droplist: chỉ cấp đang chọn bật nguồn
      chk.checked = row.level === active;
      chk.addEventListener('change', () => {
        paintInfo?.setPlanVisible?.(row.sourceSlug, chk.checked);
        window.__maplibreProto?.planPaintInfo?.setPlanVisible?.(row.sourceSlug, chk.checked);
        if (chk.checked) {
          const sel = document.getElementById('qhLevelSelect');
          if (sel) {
            const opt = [...sel.options].find((o) => {
              const v = o.value.toLowerCase();
              return row.level === 'qhc'
                ? v.includes('qhc') && !v.includes('qhct')
                : v === row.level;
            });
            if (opt) {
              sel.value = opt.value;
              sel.dispatchEvent(new Event('change'));
            }
          }
        }
      });
      const span = document.createElement('span');
      span.textContent = row.label;
      lab.appendChild(chk);
      lab.appendChild(span);
      levelRow.appendChild(lab);
    }
  };

  const rebuildList = (level) => {
    const lv = level || currentQhLevel();
    rebuildLevels();
    list.innerHTML = '';
    const schemes = schemesForLevel(lv);
    const meta = levelMeta(lv);
    const count = document.createElement('div');
    count.style.cssText = 'opacity:0.75;margin:0 0 4px;flex:0 0 auto;font-size:11px';
    count.textContent = `${meta?.label || lv}: ${schemes.length} đồ án`;
    list.appendChild(count);

    for (const scheme of schemes) {
      const row = document.createElement('label');
      row.className = 'project-row';
      row.style.cssText = 'display:flex;gap:8px;align-items:flex-start;margin:3px 0;cursor:pointer';
      const chk = document.createElement('input');
      chk.type = 'checkbox';
      chk.dataset.scheme = scheme.slug;
      chk.checked = paintInfo?.isSchemeVisible?.(scheme.slug) !== false;
      chk.addEventListener('change', () => {
        paintInfo?.setSchemeVisible?.(scheme.slug, chk.checked);
        window.__maplibreProto?.planPaintInfo?.setSchemeVisible?.(scheme.slug, chk.checked);
      });
      const span = document.createElement('span');
      span.textContent = scheme.name;
      row.appendChild(chk);
      row.appendChild(span);
      list.appendChild(row);
    }
  };

  const hideChk = document.getElementById('chk_hide_superseded');
  if (hideChk && !hideChk.dataset.mlBound) {
    hideChk.dataset.mlBound = '1';
    hideChk.addEventListener('change', (e) => {
      paintInfo?.setHideSuperseded?.(e.target.checked);
      window.__maplibreProto?.planPaintInfo?.setHideSuperseded?.(e.target.checked);
    });
  }

  wireQhLevel(paintInfo, rebuildList);
  rebuildList(currentQhLevel());
  return { rebuildList };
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
  wireAxisAll(paintInfo);
  wirePlanFilterUi(paintInfo, plans);
  installParityFacade(map);

  document.body.classList.remove('right-collapsed');
  const layerMain = document.getElementById('layerMain');
  if (layerMain) layerMain.hidden = false;
}

export { allSchemeCatalog };
