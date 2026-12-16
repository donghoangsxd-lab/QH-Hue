// Khung chú giải nổi trên bản đồ: Phân loại đô thị (ký hiệu + quyết định phê duyệt, phần tĩnh trong index.html), ký hiệu theo cấp đồ án
// và ký hiệu ngành hạ tầng khi bật lớp. Tự mở khi đổi cấp, khi chọn tab Đô thị, khi bật ngành hoặc nhóm điểm.
// (QHC 1/25.000, QHC 1/10.000, QHPK 1/2.000, QHCT 1/500), mỗi bộ chia nhóm (tìm theo tên loại đất / tên layer CAD,
// thu gọn từng nhóm; tìm và thu gọn chỉ áp lên bộ đang xem). Chỉ hiện bộ của lớp đang bật. Mọi phần tử [data-legend-pane] hiện theo bộ đang xem.
// Chọn lớp ở panel phải (mapLevel.js) thì chuyển sang bộ của cấp đó. Bộ QHC 1/25.000 và 1/10.000 kèm nhóm mạng lưới giao thông
// (qhcRoads.js); 1/10.000 thêm nhóm mặt cắt ngang đường (roadSections.js).
// + Viền lô theo giai đoạn; thanh Độ trong suốt ở cuối khung Chú giải
//   (trục A: nền phân loại đô thị / phường·xã; trục khác: tô lô đất).
import { renderTt16Legend, setLotOpacity, LEGEND_SETS, LOT_SLIDER_DEFAULT, QH756_SLIDER_DEFAULT } from './tt16Symbols.js';
import { LEVEL_EVENT, getLevel } from './mapLevel.js';
import { LOT_WHITE_SLIDER_DEFAULT, QHC25_SLIDER_DEFAULT } from './maplibre/legendGl.js';
import { renderRoadSections } from './roadSections.js';
import { renderTrafficLegend } from './qhcRoads.js';
import { BUFFER_COLORS, BUFFER_KEYS } from './state.js';
import { investLegendHtml, syncInvestPinLegend } from './investLayer.js';
import { paintAptLegendMarks } from './apartmentLayer.js';
import { setUrbanClassFillOpacity } from './urbanAreaLayer.js';
import { setDvhcClassFillOpacity } from './dvhcClassLayer.js';
import { qh756LegendHtml } from './qh756SddLayer.js';
import { setQhcExtOn, isQhcExtOn, QHC_EXT_TITLE } from './qhc2045Layer.js';

const LEVEL_SET = { qh756: 'QH756', qhc25: 'QHC25', qhc10: 'QHC', qhpk: 'QHPK', qhct: 'QHCT' };

// Kéo thanh: số % đổi ngay; áp opacity một lần mỗi khung hình (lô PMTiles chỉ đổi CSS, không vẽ lại tile).
const LOT_OPACITY_TIP = 'Độ trong suốt phần tô nền lô quy hoạch. 100% = alpha nền 0,80; 50% = 0,40; 0% chỉ còn viền. Hoa văn nằm trên nền, màu đúng TT16, không nhạt theo thanh này. QH 756: 100% = tô đặc (alpha 1).';
const ADMIN_OPACITY_TIP = 'Độ trong suốt nền tô phân loại trên trục A (đô thị hoặc phường/xã). Viền ranh và ký hiệu giữ nguyên.';

const fold = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').toLowerCase().trim();

// [chkId, icon, label, bufferType|null] — ● vùng phủ theo BUFFER_KEYS; nhà tang lễ không có bán kính
const SOCIAL_LEGEND = [
  ['chk_c1', 'Park.png', 'Công viên', '1-CV'],
  ['chk_c3', 'Mamnon.png', 'Mầm non', '3-MN'],
  ['chk_c4', 'Tieuhoc.png', 'Tiểu học', '4-TH'],
  ['chk_c5', 'THCS.png', 'THCS', '5-THCS'],
  ['chk_c10', 'THPT.png', 'THPT', '6-THPT'],
  ['chk_c6', 'Yte.png', 'Y tế', '7-YT'],
  ['chk_c7', 'Vanhoa.png', 'Văn hóa', '8-VH'],
  ['chk_c8', 'Cho.png', 'Chợ', '9-TM'],
  ['chk_nt_funeral', 'Nghiatrang.svg', 'Nhà tang lễ', null],
  ['chk_c2', 'Parking.png', 'Bãi đỗ xe', '2-BDX'],
  ['chk_c11', 'Bus.svg', 'Trạm xe buýt', '13-BUS'],
  ['chk_c12', 'Pccc.svg', 'Trụ sở PCCC', '10-PCCC'],
  ['chk_nt_grave', 'Nghiatrang.svg', 'Nghĩa trang', '11-NT'],
  ['chk_c9', 'Unused.png', 'Cơ sở chưa sử dụng', '12-CSD']
];

function dauTuLegendHtml() {
  // Ký hiệu nhóm + checkbox ghim. Lớp ranh invest vẫn ở panel F / nút mắt, không mirror chk_invest.
  const invest = investLegendHtml();
  const aptOn = !!document.getElementById('chk_c14')?.checked;
  const aptRow = `<label class="htkt-legend-row"><img class="layer-type-icon" src="./icons/Noxh.svg" alt="" width="14" height="16"><span>Chung cư (điểm)</span><input type="checkbox" data-xh-mirror="chk_c14"${aptOn ? ' checked' : ''} aria-label="Chung cư"></label>`;
  const aptKinds = document.querySelector('#aptBox .apt-legend')?.outerHTML || '';
  return `${invest}<div class="invest-legend-block"><b class="invest-legend-h">Chung cư</b>${aptRow}${aptKinds}</div>`;
}

function bufferPressed(bufKey) {
  const src = document.querySelector(`#xahoiLayerSource .btn-dot-buffer[data-buffer="${bufKey}"]`);
  return src?.classList.contains('active') || src?.getAttribute('aria-pressed') === 'true';
}

function socialLegendHtml() {
  const rows = SOCIAL_LEGEND.map(([id, file, label, type]) => {
    const on = !!document.getElementById(id)?.checked;
    const mark = file
      ? `<img class="layer-type-icon" src="./icons/${file}" alt="" width="14" height="16">`
      : `<svg class="ico" aria-hidden="true"><use href="#i-coverage"/></svg>`;
    const bufKey = type ? BUFFER_KEYS[type] : '';
    const bufOn = bufKey && bufferPressed(bufKey);
    const buf = bufKey
      ? `<button type="button" class="btn-dot-buffer${bufOn ? ' active' : ''}" data-buffer="${bufKey}" style="--buf:${BUFFER_COLORS[type]}" title="Bật/tắt vùng phủ" aria-label="Bật/tắt vùng phủ ${label}" aria-pressed="${bufOn ? 'true' : 'false'}">●</button>`
      : '<span class="htkt-legend-buf-slot" aria-hidden="true"></span>';
    return `<div class="htkt-legend-row">${mark}<span>${label}</span>${buf}<input type="checkbox" data-xh-mirror="${id}"${on ? ' checked' : ''} aria-label="${label}"></div>`;
  }).join('');
  const status = `<div class="legend-status"><span class="legend-status-label">Trạng thái điểm:</span><span><img class="layer-type-icon" src="./icons/Park.png" alt="" width="14" height="16">Đã phê duyệt</span><span><img class="layer-type-icon" src="./icons/Park2.png" alt="" width="14" height="16">Chưa phê duyệt</span></div>`;
  return rows + status;
}

const isMapLibreEngine = () => document.documentElement?.dataset?.engine === 'maplibre'
  || (typeof window !== 'undefined' && window.__qhMapEngine === 'maplibre');

export function initLegendPanel() {
  const list = document.getElementById('parcelLegend');
  if (!list) return;
  renderTt16Legend(list);
  const emptySlot = list.querySelector('.tt16-empty');
  if (emptySlot) emptySlot.insertAdjacentHTML('beforebegin', qh756LegendHtml());
  else list.insertAdjacentHTML('beforeend', qh756LegendHtml());
  renderRoadSections(document.getElementById('roadSections'));
  renderTrafficLegend(document.getElementById('roadNet10'), '10');
  renderTrafficLegend(document.getElementById('roadNet25'), '25');
  const tabs = [...document.querySelectorAll('[data-legend-set]')];
  tabs.forEach(t => {
    const n = LEGEND_SETS[t.dataset.legendSet]?.count || 0;
    if (n) t.title += ` · ${n} ký hiệu`;
  });
  let active = (tabs.find(t => t.classList.contains('active')) || tabs[0])?.dataset.legendSet || 'QHC25';
  const search = document.getElementById('legendSearch');
  const toggle = document.getElementById('btnLegendFold');
  const host = document.getElementById('tabLegend') || list;
  const searchable = () => !!LEGEND_SETS[active] || active === 'QH756';
  const showPane = () => {
    host.querySelectorAll('[data-legend-pane]').forEach(p => { p.hidden = p.dataset.legendPane !== active; });
    const symbols = searchable();
    if (search) search.hidden = !symbols;
    if (toggle) toggle.style.visibility = LEGEND_SETS[active] ? '' : 'hidden';
  };
  showPane();
  const groupsOf = () => [...list.querySelectorAll(`[data-legend-pane="${active}"] .tt16-group`)];
  const flatRowsOf = () => [...list.querySelectorAll(`[data-legend-pane="${active}"] > .tt16-row`)];

  const empty = list.querySelector('.tt16-empty');
  // Đang lọc thì mở mọi nhóm có kết quả; xóa từ khóa thì trả lại trạng thái thu / mở người dùng đã chọn
  let savedOpen = null;
  const applySearch = () => {
    const q = searchable() ? fold(search?.value) : '';
    const groups = groupsOf();
    const flat = flatRowsOf();
    if (q && !savedOpen && groups.length) savedOpen = groups.map(g => g.open);
    let shown = 0;
    groups.forEach((g, i) => {
      let n = 0;
      g.querySelectorAll('.tt16-row').forEach(row => {
        const hit = !q || row.dataset.search.includes(q);
        row.hidden = !hit;
        if (hit) n++;
      });
      g.hidden = n === 0;
      if (q) g.open = n > 0;
      else if (savedOpen) g.open = savedOpen[i];
      shown += n;
    });
    flat.forEach((row) => {
      const hit = !q || (row.dataset.search || '').includes(q);
      row.hidden = !hit;
      if (hit) shown++;
    });
    if (!q) savedOpen = null;
    if (empty) empty.hidden = !q || shown > 0;
  };
  search?.addEventListener('input', applySearch);

  const syncToggle = () => {
    const allOpen = groupsOf().every(g => g.open || g.hidden);
    toggle?.setAttribute('aria-pressed', String(!allOpen));
    if (toggle) toggle.title = allOpen ? 'Thu gọn mọi nhóm' : 'Mở mọi nhóm';
  };
  toggle?.addEventListener('click', () => {
    const groups = groupsOf();
    const open = !groups.every(g => g.open || g.hidden);
    groups.forEach(g => { if (!g.hidden) g.open = open; });
    syncToggle();
  });
  list.querySelectorAll('.tt16-group').forEach(g => g.addEventListener('toggle', syncToggle));

  // Đổi bộ: trả trạng thái thu / mở của bộ cũ trước khi từ khóa đang gõ lọc bộ mới
  tabs.forEach(t => t.addEventListener('click', () => {
    const set = t.dataset.legendSet;
    if (set === active) return;
    if (savedOpen) groupsOf().forEach((g, i) => { g.open = savedOpen[i]; });
    savedOpen = null;
    active = set;
    tabs.forEach(x => {
      const on = x === t;
      x.classList.toggle('active', on);
      x.setAttribute('aria-selected', String(on));
    });
    showPane();
    applySearch();
    syncToggle();
  }));
  syncToggle();
  const frame = document.getElementById('tabLegend');
  const legendFoldEl = document.getElementById('legendFold');
  const baseFold = document.getElementById('axisBaseFold');
  const envFold = document.getElementById('axisEnvFold');
  const legendTab = document.getElementById('btnDockLegend');
  const baseTab = document.getElementById('btnDockBase');
  const envTab = document.getElementById('btnDockEnv');
  // Kiến trúc không có ký hiệu lớp: ẩn tab Chú giải. Trục A hiện Chú giải (DVHC / đô thị).
  const LEGEND_OFF = new Set(['kientruc']);
  const legendOff = () => LEGEND_OFF.has(document.getElementById('layerMain')?.dataset.active || '');
  const applyDock = () => {
    const off = legendOff();
    if (legendTab) legendTab.hidden = off;
    let mode = frame?.dataset.dock || 'legend';
    if (off && mode === 'legend') mode = 'base';
    if (frame) frame.dataset.dock = mode;
    const showLegend = mode === 'legend' && !off;
    if (legendFoldEl) legendFoldEl.hidden = !showLegend;
    if (baseFold) baseFold.hidden = mode !== 'base';
    if (envFold) envFold.hidden = mode !== 'env';
    const mark = (btn, on) => {
      if (!btn) return;
      btn.classList.toggle('active', on);
      btn.setAttribute('aria-selected', String(on));
    };
    mark(legendTab, showLegend);
    mark(baseTab, mode === 'base');
    mark(envTab, mode === 'env');
  };
  const dock = document.getElementById('rpDock');
  const collapseBtn = document.getElementById('btnDockCollapse');
  // E/F: mỗi lần vào trục thì thu dock; mở lại bằng nút mũi tên hoặc bằng chính tab.
  const DOCK_COLLAPSE_DEFAULT = new Set(['kientruc', 'dautu']);
  let lastDockAxis = '';
  const setDockCollapsed = (collapsed) => {
    if (!dock || !collapseBtn) return;
    dock.classList.toggle('is-collapsed', collapsed);
    collapseBtn.setAttribute('aria-expanded', String(!collapsed));
    const label = collapsed ? 'Mở chú giải, lớp nền và lớp môi trường' : 'Thu gọn chú giải, lớp nền và lớp môi trường';
    collapseBtn.title = collapsed ? 'Mở lại' : 'Thu gọn xuống cuối panel';
    collapseBtn.setAttribute('aria-label', label);
    collapseBtn.querySelector('use')?.setAttribute('href', collapsed ? '#i-chev-up' : '#i-chev-down');
  };
  collapseBtn?.addEventListener('click', () => setDockCollapsed(!dock.classList.contains('is-collapsed')));
  // Thu gọn: bấm Chú giải / Lớp nền / Lớp môi trường vừa mở dock vừa hiện đúng khung.
  const openDockIfCollapsed = () => {
    if (dock?.classList.contains('is-collapsed')) setDockCollapsed(false);
  };
  const syncDockCollapseForAxis = (axisNow) => {
    if (DOCK_COLLAPSE_DEFAULT.has(axisNow) && lastDockAxis !== axisNow) setDockCollapsed(true);
    lastDockAxis = axisNow;
  };
  const chip = document.getElementById('legendChip');
  const checked = (id) => !!document.getElementById(id)?.checked;
  const anyOn = (ids) => ids.some(checked);
  const SET_ON = {
    DVHC: ['chk_dvhc'],
    URBAN: ['chk_urban'],
    QH756: ['chk_qh756'],
    QHC25: ['chk_qhc25', 'chk_gt25', 'chk_qhc25head'],
    QHC: ['chk_qhc10', 'chk_gt10', 'chk_qhc10head'],
    QHPK: ['chk_projects'],
    QHCT: ['chk_qhct']
  };
  // Viền lô theo giai đoạn (HT/QHDD/QHDH) — QHC10/QHPK/QHCT; không áp QHC25 (ranh không gian L=r) hay QH756.
  const PHASE_BORDER = ['chk_qhc10', 'chk_qhc10head', 'chk_projects', 'chk_qhct'];
  let sectorOn = false;
  let prefer = null;
  const selectSet = (set) => {
    const t = tabs.find(x => x.dataset.legendSet === set && !x.hidden);
    if (!t) return false;
    if (set !== active) {
      if (savedOpen) groupsOf().forEach((g, i) => { g.open = savedOpen[i]; });
      savedOpen = null;
      active = set;
      tabs.forEach(x => {
        const on = x === t;
        x.classList.toggle('active', on);
        x.setAttribute('aria-selected', String(on));
      });
      showPane();
      applySearch();
      syncToggle();
    }
    return true;
  };
  const reveal = (set) => {
    if (!frame) return;
    if (legendOff()) {
      applyDock();
      return;
    }
    if (frame.dataset.userHide === '1') {
      if (set) prefer = set;
      syncLegend();
      return;
    }
    if (set) prefer = set;
    syncLegend();
  };
  const syncLegend = () => {
    if (!frame) return;
    applyDock();
    const axisNow = document.getElementById('layerMain')?.dataset.active || '';
    syncDockCollapseForAxis(axisNow);
    const adminTab = document.querySelector('[data-admin-tab].active')?.dataset.adminTab
      || document.querySelector('[data-admin-tab][aria-selected="true"]')?.dataset.adminTab
      || 'dvhc';
    const hanhchinh = axisNow === 'hanhchinh';
    // Trục A: ưu tiên bộ chú giải theo tab Hành chính / Đô thị.
    // Rời A: bỏ prefer URBAN/DVHC — #chk_urban mặc định checked dễ kéo chú giải đô thị sang QH756.
    if (hanhchinh) {
      if (adminTab === 'dothi') prefer = 'URBAN';
      else if (adminTab === 'dvhc') prefer = 'DVHC';
    } else if (prefer === 'URBAN' || prefer === 'DVHC') {
      prefer = null;
    }
    const visible = new Set();
    tabs.forEach(t => {
      const set = t.dataset.legendSet;
      let show = set === 'SECTOR' ? sectorOn : (anyOn(SET_ON[set] || []) || prefer === set);
      if (hanhchinh) {
        if (set === 'DVHC') show = adminTab === 'dvhc';
        else if (set === 'URBAN') show = adminTab === 'dothi';
        else if (set !== 'SECTOR') show = false;
      } else if (set === 'DVHC' || set === 'URBAN') {
        // Phân loại đô thị / phường·xã chỉ ở trục A — không để chk_urban lộ vào QH756.
        show = false;
      }
      t.hidden = !show;
      if (show) visible.add(set);
    });
    // Pane URBAN/DVHC không luôn có chip [data-legend-set]: vẫn hiện qua data-legend-pane.
    host.querySelectorAll('[data-legend-pane="DVHC"], [data-legend-pane="URBAN"]').forEach((p) => {
      const set = p.dataset.legendPane;
      const show = hanhchinh && (visible.has(set) || prefer === set);
      p.hidden = !show;
      if (show) visible.add(set);
    });
    if (prefer && visible.has(prefer)) selectSet(prefer);
    else if (!visible.has(active) || ((active === 'URBAN' || active === 'DVHC') && !hanhchinh)) {
      selectSet([...visible][0]);
    }
    const symbols = visible.size > 0;
    const hatang = axisNow === 'hatang';
    const xahoi = axisNow === 'xahoi';
    const dautu = axisNow === 'dautu';
    const quyhoach = axisNow === 'quyhoach';
    frame.classList.toggle('is-htkt', hatang);
    frame.classList.toggle('is-xh', xahoi);
    frame.classList.toggle('is-dt', dautu);
    frame.classList.toggle('is-admin', hanhchinh);
    // Trục B: ngành HTKT đang bật (cấp nước…) thì hiện ký hiệu ngành, không kèm điểm trục D.
    frame.classList.toggle('is-plan-sector', quyhoach && sectorOn);
    const htktLegend = document.getElementById('legendHtkt');
    if (htktLegend) htktLegend.hidden = !hatang;
    const xhLegend = document.getElementById('legendXh');
    if (xhLegend) {
      xhLegend.hidden = !xahoi;
      const rows = document.getElementById('legendXhRows');
      if (xahoi && rows) rows.innerHTML = socialLegendHtml();
    }
    const dtLegend = document.getElementById('legendDauTu');
    if (dtLegend) {
      dtLegend.hidden = !dautu;
      if (dautu) {
        dtLegend.innerHTML = dauTuLegendHtml();
        paintAptLegendMarks(dtLegend);
        syncInvestPinLegend(dtLegend);
      }
    }
    const main = frame.querySelector('.legend-main');
    if (main) main.hidden = (xahoi || dautu) ? true : (hatang || hanhchinh ? false : !symbols);
    const display = document.querySelector('#tabLegend .legend-display');
    const phaseBorderOn = anyOn(PHASE_BORDER);
    // Khối «Viền lô theo giai đoạn» — không hiện khi chỉ QH756 / thửa / không lớp có giai đoạn.
    if (display) display.hidden = hatang || xahoi || dautu || hanhchinh || !phaseBorderOn;
    const phaseBox = document.getElementById('legendPhase');
    if (phaseBox) phaseBox.hidden = hatang || xahoi || dautu || hanhchinh || !phaseBorderOn;
    const extRow = document.getElementById('legendQhcExtRow');
    const extChk = document.getElementById('chk_qhcExt');
    const qhcOn = quyhoach && (checked('chk_qhc10') || checked('chk_qhc10head'));
    if (extRow) {
      extRow.hidden = !qhcOn || display?.hidden;
      if (QHC_EXT_TITLE) extRow.title = QHC_EXT_TITLE;
    }
    if (extChk && extChk.checked !== isQhcExtOn()) extChk.checked = isQhcExtOn();
    // Trục A: ẩn ô tìm ký hiệu đất (không dùng bộ TT16).
    if (search) search.hidden = hanhchinh || !searchable();
    if (toggle) toggle.style.visibility = hanhchinh || !LEGEND_SETS[active] ? 'hidden' : '';
    const opLabel = document.querySelector('.lot-opacity-row label[for="lotOpacity"]');
    if (opLabel) opLabel.title = hanhchinh ? ADMIN_OPACITY_TIP : LOT_OPACITY_TIP;
    const pointHost = document.getElementById('legendPoints');
    const pointList = document.getElementById('legendPointList');
    const pointRows = [...document.querySelectorAll('.infra-point input[type="checkbox"]:checked')]
      .filter(inp => inp.id !== 'chk_c13' && inp.id !== 'chk_c14' && inp.id !== 'chk_invest');
    // Điểm hạ tầng xã hội (Chợ…) chỉ thuộc chú giải trục D. Trục B/C/A không kéo checkbox đó vào.
    const suppressPoints = quyhoach || hatang || hanhchinh;
    if (pointHost && pointList) {
      pointList.replaceChildren();
      if (!suppressPoints) pointRows.forEach(inp => {
        const row = document.createElement('div');
        row.className = 'legend-point';
        const img = inp.closest('.layer-row')?.querySelector('img.layer-type-icon, img');
        if (img) row.append(img.cloneNode(true));
        const name = (inp.closest('.layer-row')?.querySelector('label')?.textContent || '').replace(/\s+/g, ' ').trim();
        row.append(document.createTextNode(name));
        pointList.append(row);
      });
      pointHost.hidden = xahoi || dautu || suppressPoints || pointRows.length === 0;
    }
    const roads = document.getElementById('legendRoads');
    if (roads) roads.hidden = suppressPoints || !checked('chk_roads');
    const extra = document.getElementById('legendExtra');
    const extraOn = !xahoi && !dautu && !suppressPoints && (pointRows.length > 0 || checked('chk_roads'));
    if (extra) extra.hidden = !extraOn;
    if (chip) chip.hidden = true;
  };
  legendTab?.addEventListener('click', () => {
    delete frame?.dataset.userHide;
    if (frame) frame.dataset.dock = 'legend';
    openDockIfCollapsed();
    syncLegend();
  });
  baseTab?.addEventListener('click', () => {
    if (frame && !legendOff()) frame.dataset.userHide = '1';
    if (frame) frame.dataset.dock = 'base';
    openDockIfCollapsed();
    syncLegend();
  });
  envTab?.addEventListener('click', () => {
    if (frame && !legendOff()) frame.dataset.userHide = '1';
    if (frame) frame.dataset.dock = 'env';
    openDockIfCollapsed();
    syncLegend();
  });
  chip?.addEventListener('click', () => {
    delete frame.dataset.userHide;
    frame.dataset.dock = 'legend';
    syncLegend();
  });
  tabs.forEach(t => t.addEventListener('click', () => { prefer = t.dataset.legendSet; }));
  document.addEventListener('change', (e) => {
    // File input kiến trúc không đổi chú giải; sync lúc này dễ kéo lệch cuộn panel/dock.
    if (e.target?.type === 'file' || e.target?.closest?.('.arch-file, [data-arch-photo], [data-arch-pdf-file]')) return;
    // Ghim trục F tự vẽ lại; dựng lại cả chú giải sẽ kéo lệch cuộn dock.
    if (e.target?.dataset?.investPin) return;
    if (e.target?.id === 'chk_qhcExt') {
      setQhcExtOn(!!e.target.checked);
      return;
    }
    const mirror = e.target?.dataset?.xhMirror;
    if (mirror) {
      const src = document.getElementById(mirror);
      if (src && src.checked !== e.target.checked) {
        src.checked = e.target.checked;
        src.dispatchEvent(new Event('change', { bubbles: true }));
      }
      return;
    }
    const id = e.target?.id || '';
    if (e.target?.checked && (/^chk_c\d+$/.test(id) || id === 'chk_invest' || id === 'chk_nt_funeral' || id === 'chk_nt_grave')) delete frame?.dataset.userHide;
    syncLegend();
  });
  document.addEventListener('qh:legend-sync', syncLegend);
  document.addEventListener('qh:legend-open', (e) => reveal(e.detail?.set));
  document.addEventListener('qh:sector-legend', (e) => {
    const d = e.detail || {};
    sectorOn = !!d.on;
    const name = document.getElementById('legendSectorName');
    if (name && d.label) name.textContent = d.label;
    const host = document.getElementById('legendSector');
    if (host && d.html != null) host.innerHTML = d.html;
    if (d.open) reveal('SECTOR');
    else syncLegend();
  });
  document.addEventListener(LEVEL_EVENT, (e) => {
    const set = LEVEL_SET[e.detail?.level];
    if (set) reveal(set);
    else syncLegend();
  });
  syncLegend();

  const slider = document.getElementById('lotOpacity');
  const out = document.getElementById('lotOpacityValue');
  if (!slider) return;
  const show = (v) => { if (out) out.textContent = `${v}%`; };
  const axisNow = (id) => id || document.getElementById('layerMain')?.dataset.active || '';
  const sliderDefaultRatio = (axisId) => {
    if (axisNow(axisId) === 'hanhchinh') return 1;
    if (getLevel() === 'qh756') return QH756_SLIDER_DEFAULT;
    // MapLibre: QHC 1/25.000 mặc định 60%; các cấp khác nền hoa văn trong suốt (0). Leaflet giữ 50%.
    if (isMapLibreEngine()) return getLevel() === 'qhc25' ? QHC25_SLIDER_DEFAULT : LOT_WHITE_SLIDER_DEFAULT;
    return LOT_SLIDER_DEFAULT;
  };
  const applyOpacity = (ratio) => {
    if (axisNow() === 'hanhchinh') {
      setUrbanClassFillOpacity(ratio);
      setDvhcClassFillOpacity(ratio);
      // Tab Đô thị: 0% = tắt lớp (#chk_urban), >0% = bật (thay cho checkbox đã bỏ khỏi chú giải).
      const adminTab = document.querySelector('[data-admin-tab].active')?.dataset.adminTab
        || document.querySelector('[data-admin-tab][aria-selected="true"]')?.dataset.adminTab;
      if (adminTab === 'dothi') {
        const urban = document.getElementById('chk_urban');
        const on = ratio > 0;
        if (urban && urban.checked !== on) {
          urban.checked = on;
          urban.dispatchEvent(new Event('change', { bubbles: true }));
        }
      }
      return;
    }
    setLotOpacity(ratio);
  };
  let opacityRaf = 0;
  const applySliderDefault = (axisId) => {
    const pct = Math.round(sliderDefaultRatio(axisId) * 100);
    slider.value = String(pct);
    show(pct);
    if (opacityRaf) cancelAnimationFrame(opacityRaf);
    opacityRaf = 0;
    applyOpacity(pct / 100);
  };
  slider.addEventListener('input', () => {
    show(Number(slider.value));
    if (opacityRaf) return;
    opacityRaf = requestAnimationFrame(() => {
      opacityRaf = 0;
      applyOpacity(Number(slider.value) / 100);
    });
  });
  // Bấm số % để trả về mặc định của lớp / trục đang mở
  out?.addEventListener('click', () => applySliderDefault());
  document.addEventListener(LEVEL_EVENT, (e) => {
    if (axisNow() === 'hanhchinh') return;
    if (e.detail?.level === e.detail?.prev) return;
    applySliderDefault();
  });
  document.addEventListener('qh:axis-shown', (e) => applySliderDefault(e.detail?.id));
  applySliderDefault();
}
