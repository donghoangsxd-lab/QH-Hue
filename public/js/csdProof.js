/**
 * Minh chứng trực quan cho đề xuất chuyển đổi khu đất chưa sử dụng (CSD) theo kịch bản quy hoạch:
 * vùng phục vụ của khu đất, công trình cùng loại theo quy hoạch đã trừ, vùng giao còn trống và đúng các pixel dân cư đã đếm.
 * Mọi hình và số liệu lấy từ server (action=explainCSD) — cùng phép tính với % độ phủ trong popup / bảng phường.
 * Khi mở, app.js (nghe PROOF_FOCUS_EVENT) tắt các lớp khác, chỉ giữ công trình cùng loại kèm ranh lô; đóng thì khôi phục.
 */
import { state, BUFFER_COLORS } from './state.js';
import { geeApi } from './api.js';
import { popQuery } from './popMethod.js';
import { escapeHtml, fmtNum, ico, showToast, startTaskProgress, detailDisclosure } from './utils.js';
import { geeTileOpts } from './basemap.js';
import { watchTiles } from './loadProgress.js';
import { geeTileLayer } from './geeTiles.js';

export const PROOF_FOCUS_EVENT = 'csd-proof-focus';

const CANDIDATE_COLOR = '#facc15';
const NET_COLOR = '#22d3ee';
const MAX_LISTED_EXISTING = 6;
const PER_PIXEL_FORMAT = new Intl.NumberFormat('vi-VN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const QUOTA_FORMAT = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 2 });
const COUNT_MS = 900;
const CSD_MIN_COVERAGE_PCT = 0.5;   // khớp api/gee.js: dưới ngưỡng này xếp hạng theo thiếu quy mô
const SPOTLIGHT_OPACITY = 0.5;   // làm tối bản đồ ngoài phạm vi khu đất
// Lớp tối nằm trên icon công trình (markerPane 600), vòng khu đất và chấm minh chứng nằm trên lớp tối, dưới tooltip (650).
// Cả 2 pane xuyên chuột để không che tem; chấm minh chứng là marker interactive nên vẫn tự bắt hover
const MASK_PANE = 'proofMask';
const TOP_PANE = 'proofTop';

function ensurePanes(m) {
  if (!m.getPane(MASK_PANE)) {
    const p = m.createPane(MASK_PANE);
    p.style.zIndex = 610;
    p.style.pointerEvents = 'none';
  }
  if (!m.getPane(TOP_PANE)) {
    const p = m.createPane(TOP_PANE);
    p.style.zIndex = 620;
    p.style.pointerEvents = 'none';
  }
}

// Mỗi lúc chỉ 1 lớp minh chứng; requestSeq bỏ qua kết quả trả về muộn của lần bấm trước
let active = null;
let requestSeq = 0;
let task = null;
let focused = false;

// Tiến độ: GEE đếm pixel dân cư (theo thời gian, tới SERVER_PCT) → dựng lớp → tải ô ảnh minh chứng
const SERVER_PCT = 80;
const SERVER_TAU_MS = 3500;
const DRAW_PCT = 85;

function setLayerFocus(type) {
  focused = !!type;
  window.dispatchEvent(new CustomEvent(PROOF_FOCUS_EVENT, { detail: { type } }));
}

function clearProofLayers() {
  requestSeq++;
  task?.cancel();
  task = null;
  if (!active) return;
  try { active.group.remove(); } catch { /* */ }
  try { active.panel.remove(); } catch { /* */ }
  try { window.__maplibreClearCsdProof?.(); } catch { /* */ }
  active = null;
}

export function clearCsdProof() {
  clearProofLayers();
  if (focused) setLayerFocus(null);
}

function pulseMarker(lat, lng, color, tooltip, permanent = false) {
  const icon = L.divIcon({
    className: 'proof-pulse-icon',
    html: `<span style="--pulse-color:${color}"></span>`,
    iconSize: [22, 22],
    iconAnchor: [11, 11]
  });
  return L.marker([lat, lng], { icon, keyboard: false, pane: TOP_PANE })
    .bindTooltip(tooltip, { permanent, direction: 'top', offset: [0, -10], className: 'proof-tooltip' });
}

// Bề rộng thanh công cụ dọc bên trái đang đè lên bản đồ (px)
function leftToolbarWidth(targetMap) {
  const tb = document.querySelector('.map-toolbar');
  if (!tb || !tb.offsetParent) return 0;
  return Math.max(0, tb.getBoundingClientRect().right - targetMap.getContainer().getBoundingClientRect().left);
}

// Ngang hàng thanh công cụ; nếu nhãn so sánh (HIỆN TRẠNG / QUY HOẠCH) nằm trên cùng dải ngang thì xuống dưới nhãn
function panelTopOffset(targetMap, leftClear, panelWidth) {
  const box = targetMap.getContainer().getBoundingClientRect();
  const tb = document.querySelector('.map-toolbar');
  let top = tb && tb.offsetParent ? Math.max(0, tb.getBoundingClientRect().top - box.top) : 12;
  const x0 = box.left + leftClear, x1 = x0 + panelWidth;
  document.querySelectorAll('.swipe-label').forEach(label => {
    if (!label.offsetParent) return;
    const r = label.getBoundingClientRect();
    if (r.right > x0 && r.left < x1 && r.top - box.top <= top + 4) top = Math.max(top, r.bottom - box.top + 6);
  });
  return top;
}

function legendItem(swatchStyle, text) {
  return `<span class="proof-legend-item"><i class="proof-swatch" style="${swatchStyle}"></i>${text}</span>`;
}

const pctOf = (part, whole) => (whole > 0 ? Math.max(0, Math.min(100, (part / whole) * 100)) : 0);

// Số đếm dần từ 0 khi mở bảng (data-count = giá trị, data-dec = số chữ số thập phân)
function countUp(root) {
  root.querySelectorAll('[data-count]').forEach(el => {
    const target = Number(el.dataset.count) || 0;
    const dec = Number(el.dataset.dec) || 0;
    const fmt = new Intl.NumberFormat('vi-VN', { minimumFractionDigits: dec, maximumFractionDigits: dec });
    const t0 = performance.now();
    const step = (t) => {
      const k = Math.min(1, (t - t0) / COUNT_MS);
      el.textContent = fmt.format(target * (1 - Math.pow(1 - k, 3)));
      if (k < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  });
  // Thanh biểu đồ chạy từ 0 tới độ dài thật
  requestAnimationFrame(() => root.querySelectorAll('[data-w]').forEach(el => { el.style.width = `${el.dataset.w}%`; }));
}

const bar = (w, cls) => `<span class="proof-bar-seg ${cls}" data-w="${w.toFixed(2)}"></span>`;

// ① Dân cư trong phạm vi phục vụ của khu đất: đã có công trình cùng loại phục vụ / sẽ được phục vụ thêm
function coverageBlockHtml(data, label) {
  const px = data.pixels;
  const coveredPct = pctOf(px.covered, px.buffer), netPct = pctOf(px.net, px.buffer);
  return `<section class="proof-block">
    <div class="proof-block-title"><span>Dân cư trong bán kính ${fmtNum(data.candidate.radius)} m</span><b>${fmtNum(px.buffer)} ô</b></div>
    <div class="proof-bar">${bar(coveredPct, 'seg-covered')}${bar(netPct, 'seg-net')}</div>
    <div class="proof-bar-legend">
      <span><i class="seg-covered"></i>Đã có ${label} phục vụ <b>${fmtNum(Math.round(coveredPct))}%</b></span>
      <span><i class="seg-net"></i>Phục vụ thêm <b>${fmtNum(Math.round(netPct))}%</b></span>
    </div>
  </section>`;
}

// Sức chứa khu đất theo chỉ tiêu m²/người so với số dân chưa được phục vụ trong bán kính
function capacityBlockHtml(data) {
  const pop = data.population;
  const reach = pop.reach ?? pop.added;
  if (pop.capacity == null || !(reach > 0)) return '';
  const lack = Math.max(0, reach - pop.added);
  const siteArea = data.scale ? data.scale.siteArea : Math.round(pop.capacity * pop.quota);
  return `<section class="proof-block">
    <div class="proof-block-title"><span>Sức chứa theo chỉ tiêu</span><b>${fmtNum(siteArea)} m² ÷ ${QUOTA_FORMAT.format(pop.quota)} m²/người</b></div>
    <div class="proof-bar">${bar(pctOf(pop.added, reach), 'seg-net')}</div>
    <div class="proof-bar-legend">
      <span><i class="seg-net"></i>Đáp ứng <b>~${fmtNum(pop.added)}</b> / ${fmtNum(reach)} người chưa được phục vụ</span>
      ${lack > 0
        ? `<span><i class="seg-gap"></i>Vượt sức chứa ~${fmtNum(lack)} người (cần thêm ~${fmtNum(Math.ceil(lack * pop.quota))} m²)</span>`
        : `<span>Đủ quy mô, còn dư cho ~${fmtNum(pop.capacity - reach)} người</span>`}
    </div>
  </section>`;
}

// ② Quy mô loại công trình của phường so với chỉ tiêu: hiện có / khu đất bổ sung / còn thiếu
function scaleBlockHtml(data, label) {
  const sc = data.scale;
  if (!sc) return '';
  const addPct = Math.max(0, sc.afterPct - sc.currentPct);
  const used = Math.min(sc.siteArea, sc.deficit);
  return `<section class="proof-block">
    <div class="proof-block-title"><span>Quy mô ${label} của phường</span><b>cần ${fmtNum(sc.required)} m²</b></div>
    <div class="proof-bar proof-bar-scale">${bar(sc.currentPct, 'seg-exist')}${bar(addPct, 'seg-add')}</div>
    <div class="proof-bar-legend">
      <span><i class="seg-exist"></i>Theo quy hoạch ${fmtNum(sc.existing)} m² <b>${fmtNum(sc.currentPct)}%</b></span>
      <span><i class="seg-add"></i>Khu đất +${fmtNum(used)} m² <b>+${fmtNum(Math.round(addPct * 10) / 10)}%</b></span>
      <span><i class="seg-gap"></i>Còn thiếu ${fmtNum(Math.max(0, sc.deficit - used))} m²</span>
    </div>
  </section>`;
}

function buildPanelHtml(data, typeColor) {
  const px = data.pixels;
  const pop = data.population;
  const sc = data.scale;
  const existingN = data.existing.length;
  const label = escapeHtml(data.label);
  const cell = fmtNum(data.pixelSize);
  const isScale = isScaleBasis(data);
  const coverageHtml = coverageBlockHtml(data, label) + capacityBlockHtml(data);
  const reach = pop.reach ?? pop.added;
  const listed = data.existing.slice(0, MAX_LISTED_EXISTING)
    .map(e => `<li>${escapeHtml(e.name || e.id)} <span class="proof-muted">(phục vụ ${fmtNum(e.radius)} m)</span></li>`).join('');
  const more = existingN > MAX_LISTED_EXISTING ? `<li class="proof-muted">… và ${existingN - MAX_LISTED_EXISTING} công trình khác</li>` : '';
  const scaleKpi = sc
    ? `<div class="proof-kpi k-green"><b><span data-count="${sc.currentPct}" data-dec="1">0</span>→<span data-count="${sc.afterPct}" data-dec="1">0</span>%</b><span>quy mô theo chỉ tiêu</span></div>`
    : `<div class="proof-kpi k-green"><b>+<span data-count="${data.scaleAddPct}" data-dec="1">0</span>%</b><span>nhu cầu diện tích</span></div>`;

  return `
    <div class="proof-head">
      <div class="proof-title">
        <span class="proof-kicker">${ico('book')}Chi tiết phương án</span>
        <b><i class="proof-type-dot" style="background:${typeColor}"></i>${label}</b>
      </div>
      <button type="button" class="proof-close" aria-label="Đóng">${ico('close')}</button>
    </div>
    <div class="proof-site">${ico('pin')}${escapeHtml(data.candidate.name || 'Khu đất chưa sử dụng')} · ${escapeHtml(data.ward)}</div>
    <div class="proof-verdict ${isScale ? 'v-scale' : 'v-coverage'}">
      <span class="proof-badge">${isScale ? 'Bù thiếu quy mô' : 'Mở rộng độ phủ'}</span>
      ${summaryHtml(data, label)}
    </div>
    <div class="proof-kpis">
      <div class="proof-kpi k-yellow${pop.added ? '' : ' is-zero'}"><b>+<span data-count="${pop.added}">0</span></b><span>người được phục vụ thêm</span></div>
      <div class="proof-kpi k-cyan${data.coverageAddPct ? '' : ' is-zero'}"><b>+<span data-count="${data.coverageAddPct}" data-dec="1">0</span>%</b><span>độ phủ của phường</span></div>
      ${scaleKpi}
    </div>
    ${isScale ? scaleBlockHtml(data, label) + coverageHtml : coverageHtml + scaleBlockHtml(data, label)}
    <div class="proof-legend">
      ${legendItem(`border:2px dashed ${CANDIDATE_COLOR};`, 'Phạm vi khu đất')}
      ${legendItem(`background:${typeColor}22; border:1.5px dashed ${typeColor};`, existingN ? `${existingN} ${label} theo quy hoạch` : `Quy hoạch chưa có ${label} gần đây`)}
      ${legendItem(`background:${NET_COLOR}22; border:2px solid ${NET_COLOR};`, 'Vùng chưa được phục vụ')}
      ${legendItem('background:#22c55e;', 'Dân đã được phục vụ')}
      ${legendItem('background:#ffd400;', 'Dân sẽ được phục vụ thêm')}
    </div>
    ${existingN ? detailDisclosure(`<p>${label} theo quy hoạch ở gần (${existingN})</p><ul class="proof-nearby">${listed}${more}</ul>`, 'Công trình quy hoạch lân cận') : ''}
    ${detailDisclosure(`
      <div class="proof-muted proof-note">Căn cứ kịch bản quy hoạch: công trình đã phê duyệt, có quy mô quy hoạch (gồm quy hoạch mới, không gồm công trình di dời). Nhu cầu tính theo dân số dự báo.
        ${pop.popPeople
          ? `Dân lấy theo dấu chân nhà ở (ô ${cell} m, mỗi ô là số người). Không chia đều như pixel cũ. Chưa có lớp phân bố dân cư quy hoạch nên dùng phân bố hiện trạng.`
          : `Bản đồ dân cư chia ô vuông ${cell} × ${cell} m; chỉ đếm ô có người. Chưa có lớp phân bố dân cư quy hoạch nên dùng phân bố hiện trạng.`}</div>
      <table class="proof-table">
      ${pop.popPeople ? `
      <tr class="proof-group"><td colspan="2">① Dân nhà ở chưa được phục vụ</td></tr>
      <tr><td>Dân trong phạm vi phục vụ</td><td>${fmtNum(px.buffer)} người</td></tr>
      <tr><td>− Đã có ${label} theo quy hoạch phục vụ</td><td>${fmtNum(px.covered)} người</td></tr>
      <tr class="proof-strong"><td>= Chưa được phục vụ</td><td>${fmtNum(px.net)} người</td></tr>
      <tr class="proof-group"><td colspan="2">② Số dân được phục vụ thêm</td></tr>
      <tr><td>Dân số phường</td><td>${fmtNum(pop.ward)} người</td></tr>
      <tr><td>Dân nhà ở của phường trên raster</td><td>${fmtNum(px.wardTotal)} người</td></tr>
      <tr class="proof-strong"><td>Quy về dân số phường</td><td>≈ ${fmtNum(reach)} người</td></tr>
      ` : `
      <tr class="proof-group"><td colspan="2">① Ô dân cư chưa được phục vụ</td></tr>
      <tr><td>Ô dân cư trong phạm vi phục vụ</td><td>${fmtNum(px.buffer)} ô</td></tr>
      <tr><td>− Đã có ${label} theo quy hoạch phục vụ</td><td>${fmtNum(px.covered)} ô</td></tr>
      <tr class="proof-strong"><td>= Chưa được phục vụ</td><td>${fmtNum(px.net)} ô</td></tr>
      <tr class="proof-group"><td colspan="2">② Số dân được phục vụ thêm</td></tr>
      <tr><td>Dân số phường</td><td>${fmtNum(pop.ward)} người</td></tr>
      <tr><td>÷ ${fmtNum(px.wardTotal)} ô dân cư = bình quân mỗi ô</td><td>${PER_PIXEL_FORMAT.format(pop.perPixel || 0)} người</td></tr>
      <tr class="proof-strong"><td>× ${fmtNum(px.net)} ô = Dân chưa được phục vụ</td><td>≈ ${fmtNum(reach)} người</td></tr>
      `}
      ${pop.capacity != null ? `<tr><td>Sức chứa: ${fmtNum(data.scale ? data.scale.siteArea : 0)} m² ÷ ${QUOTA_FORMAT.format(pop.quota)} m²/người</td><td>${fmtNum(pop.capacity)} người</td></tr>` : ''}
      <tr class="proof-result"><td>= Số dân được phục vụ thêm${pop.capacity != null ? ' (lấy số nhỏ hơn)' : ''}</td><td>≈ ${fmtNum(pop.added)} người</td></tr>
      <tr class="proof-group"><td colspan="2">③ Độ phủ tăng thêm</td></tr>
      <tr><td>${fmtNum(pop.added)} ÷ ${fmtNum(pop.ward)} người</td><td>${fmtNum(data.coverageAddPct)}%</td></tr>
      ${scaleRowsHtml(data)}
      </table>`, 'Phương pháp tính')}`;
}

// Độ phủ không tăng (khu đất đã nằm trong phạm vi công trình cùng loại): lý do chọn là phường còn thiếu quy mô theo chỉ tiêu
const isScaleBasis = (data) => (data.basis ? data.basis === 'scale' : data.coverageAddPct < CSD_MIN_COVERAGE_PCT);

function summaryHtml(data, label) {
  const sc = data.scale;
  if (isScaleBasis(data)) {
    const n = data.existing.length;
    const head = `Khu đất đã nằm trong phạm vi của ${n ? `${n} ${label} theo quy hoạch` : `${label} theo quy hoạch`} nên độ phủ không tăng.`;
    if (!sc) return `<p>${head} Diện tích khu đất đáp ứng thêm <b class="c-green">${fmtNum(data.scaleAddPct)}%</b> nhu cầu ${label} của phường theo chỉ tiêu.</p>`;
    return `<p>${head} Theo quy hoạch, phường mới đạt <b class="c-red">${fmtNum(sc.currentPct)}%</b> chỉ tiêu (thiếu ${fmtNum(sc.deficit)} m²) —
      bổ sung khu đất giúp <b>giảm tải</b> cho các cơ sở theo quy hoạch.</p>`;
  }
  const pop = data.population;
  if (pop.capacity != null && pop.reach > pop.added) {
    return `<p>Trong bán kính có ~${fmtNum(pop.reach)} người chưa có ${label}, nhưng theo chỉ tiêu ${QUOTA_FORMAT.format(pop.quota)} m²/người
      khu đất chỉ đáp ứng khoảng <b>${fmtNum(pop.added)} người</b>.</p>`;
  }
  return `<p>Xây ${label} tại đây phục vụ thêm khoảng <b>${fmtNum(pop.added)} người</b> hiện chưa có ${label} trong bán kính phục vụ.</p>`;
}

function scaleRowsHtml(data) {
  const sc = data.scale;
  if (!sc) return `<tr><td colspan="2" class="proof-muted">Diện tích khu đất đáp ứng ${fmtNum(data.scaleAddPct)}% nhu cầu của phường theo chỉ tiêu.</td></tr>`;
  const used = Math.min(sc.siteArea, sc.deficit);
  return `
      <tr class="proof-group"><td colspan="2">④ Bù thiếu quy mô theo chỉ tiêu</td></tr>
      <tr><td>Nhu cầu của phường theo chỉ tiêu (dân số dự báo)</td><td>${fmtNum(sc.required)} m²</td></tr>
      <tr><td>− Theo quy hoạch (đạt ${fmtNum(sc.currentPct)}%)</td><td>${fmtNum(sc.existing)} m²</td></tr>
      <tr class="proof-strong"><td>= Còn thiếu</td><td>${fmtNum(sc.deficit)} m²</td></tr>
      <tr><td>Khu đất bù vào${sc.siteArea > sc.deficit ? ' (chỉ tính phần thiếu)' : ''}</td><td>${fmtNum(used)} m²</td></tr>
      <tr class="proof-result"><td>= Quy mô sau bổ sung</td><td>${fmtNum(sc.currentPct)}% → ${fmtNum(sc.afterPct)}%</td></tr>`;
}

/**
 * @param csd       khu đất (id, lat, lng, size)
 * @param suggestion đề xuất được chọn (code, label)
 * @param targetMap bản đồ đang mở popup
 * @param fit       { padTopLeft, padBottomRight } — vùng bản đồ không bị che (panel phải / thanh so sánh)
 */
export async function showCsdProof(csd, suggestion, targetMap, fit) {
  clearProofLayers();
  const seq = requestSeq;
  const myTask = task = startTaskProgress(`Chi tiết phương án «${suggestion.label}»`);
  myTask.creep(SERVER_PCT, SERVER_TAU_MS, 'Đang đếm dân cư trong vùng phục vụ');
  setLayerFocus(suggestion.code);

  let data;
  try {
    const q = `action=explainCSD&id=${encodeURIComponent(csd.id || '')}&lat=${csd.lat}&lng=${csd.lng}`
      + `&size=${Number(csd.size) || 0}&code=${encodeURIComponent(suggestion.code)}&pop=${encodeURIComponent(popQuery())}`;
    const res = await fetch(geeApi(q));
    data = await res.json();
    if (!res.ok || data.error) throw new Error(data.message || `HTTP ${res.status}`);
  } catch (err) {
    if (seq === requestSeq) {
      myTask.fail('Không lập được bảng chi tiết');
      task = null;
      setLayerFocus(null);
      showToast(`Không lập được bảng chi tiết: ${err.message}`, 'error');
    }
    return;
  }
  if (seq !== requestSeq) return;
  myTask.set(DRAW_PCT, 'Đang dựng lớp minh chứng');

  const typeColor = BUFFER_COLORS[data.code] || BUFFER_COLORS['12-CSD'];
  const c = data.candidate;
  const glHost = !!(targetMap && typeof targetMap.getCanvas === 'function' && typeof targetMap.hasLayer !== 'function');
  if (glHost) {
    const turf = globalThis.turf;
    const features = [];
    const hole = turf.circle([c.lng, c.lat], c.radius / 1000, { steps: 64 }).geometry;
    features.push({
      type: 'Feature',
      properties: { role: 'mask' },
      geometry: {
        type: 'Polygon',
        coordinates: [[[-179.9, -89], [179.9, -89], [179.9, 89], [-179.9, 89], [-179.9, -89]], hole.coordinates[0]]
      }
    });
    const wardInfo = (state.wardLabelsList || []).find(w => w.name === data.ward);
    if (wardInfo?.geometry) {
      features.push({ type: 'Feature', properties: { role: 'ward' }, geometry: wardInfo.geometry });
    }
    (data.existing || []).forEach((e) => {
      const ring = turf.circle([e.lng, e.lat], e.radius / 1000, { steps: 48 }).geometry;
      features.push({ type: 'Feature', properties: { role: 'exist', color: typeColor }, geometry: ring });
      features.push({ type: 'Feature', properties: { role: 'pt', color: typeColor }, geometry: { type: 'Point', coordinates: [e.lng, e.lat] } });
    });
    if (data.netGeometry) {
      const g = data.netGeometry.type === 'Feature' ? data.netGeometry.geometry : data.netGeometry;
      if (g) features.push({ type: 'Feature', properties: { role: 'net' }, geometry: g });
    }
    features.push({
      type: 'Feature',
      properties: { role: 'cand' },
      geometry: turf.circle([c.lng, c.lat], c.radius / 1000, { steps: 64 }).geometry
    });
    features.push({ type: 'Feature', properties: { role: 'pt', color: CANDIDATE_COLOR }, geometry: { type: 'Point', coordinates: [c.lng, c.lat] } });
    try { window.__maplibrePaintCsdProof?.(features); } catch { /* */ }
    const leftClear = Math.max(((fit && fit.padTopLeft) || [20, 20])[0], leftToolbarWidth(targetMap) + 8);
    const div = document.createElement('div');
    div.className = 'proof-panel';
    div.innerHTML = buildPanelHtml(data, typeColor);
    div.style.marginLeft = `${leftClear}px`;
    div.style.marginTop = `${panelTopOffset(targetMap, leftClear, 340)}px`;
    div.querySelector('.proof-close')?.addEventListener('click', clearCsdProof);
    targetMap.getContainer().appendChild(div);
    countUp(div);
    active = { group: { remove() { div.remove(); } }, panel: { remove() { div.remove(); }, getContainer: () => div } };
    if (task === myTask) { myTask.done(); task = null; }
    try { targetMap.closePopup?.(); } catch { /* */ }
    const dLat = (c.radius * 2.3) / 111320;
    const dLng = dLat / Math.max(0.2, Math.cos(c.lat * Math.PI / 180));
    let west = c.lng - dLng, east = c.lng + dLng, south = c.lat - dLat, north = c.lat + dLat;
    (data.existing || []).forEach((e) => {
      west = Math.min(west, e.lng); east = Math.max(east, e.lng);
      south = Math.min(south, e.lat); north = Math.max(north, e.lat);
    });
    try {
      targetMap.fitBounds([[west, south], [east, north]], { padding: 48, maxZoom: 17 });
    } catch { /* */ }
    return;
  }
  const group = L.layerGroup();
  ensurePanes(targetMap);

  if (data.tileUrl) {
    group.addLayer(watchTiles(geeTileLayer(data.tileUrl, geeTileOpts({ opacity: 0.8, zIndex: 50 })), 'Minh chứng dân cư'));
  }

  // Làm tối bản đồ ngoài phạm vi khu đất (cả icon) để mắt tập trung vào vùng phân tích
  const hole = turf.circle([c.lng, c.lat], c.radius / 1000, { steps: 128 }).geometry.coordinates[0].map(([x, y]) => [y, x]);
  group.addLayer(L.polygon([[[-89, -179.9], [89, -179.9], [89, 179.9], [-89, 179.9]], hole], {
    pane: MASK_PANE, className: 'proof-mask', stroke: false,
    fillColor: '#020617', fillOpacity: SPOTLIGHT_OPACITY, interactive: false
  }));

  const wardInfo = (state.wardLabelsList || []).find(w => w.name === data.ward);
  if (wardInfo && wardInfo.geometry) {
    group.addLayer(L.geoJSON(wardInfo.geometry, {
      interactive: false,
      style: { color: '#ffffff', weight: 2, dashArray: '2,6', fill: false, opacity: 0.9 }
    }));
  }

  // Phạm vi công trình cùng loại hiện có: viền đứt, nền rất nhạt để nhiều vòng chồng nhau không thành mảng màu
  data.existing.forEach(e => {
    group.addLayer(L.circle([e.lat, e.lng], {
      radius: e.radius, interactive: false,
      color: typeColor, weight: 1.2, opacity: 0.8, dashArray: '5,5', fillColor: typeColor, fillOpacity: 0.05
    }));
  });

  if (data.netGeometry) {
    try {
      group.addLayer(L.geoJSON(data.netGeometry, {
        interactive: false,
        style: { color: NET_COLOR, weight: 2, fillColor: NET_COLOR, fillOpacity: 0.08 }
      }));
    } catch (e) {
      // Vùng trống rỗng (đã phủ kín) → không có hình để vẽ
    }
  }

  group.addLayer(L.circle([c.lat, c.lng], {
    radius: c.radius, interactive: false, pane: TOP_PANE, className: 'proof-ring',
    color: CANDIDATE_COLOR, weight: 3, dashArray: '12,8', fill: false
  }));

  data.existing.forEach(e => {
    group.addLayer(pulseMarker(e.lat, e.lng, typeColor, `${escapeHtml(e.name || e.id)} · R ${fmtNum(e.radius)} m`));
  });
  group.addLayer(pulseMarker(c.lat, c.lng, CANDIDATE_COLOR, `Khu đất đề xuất · ${escapeHtml(data.label)}`, true));

  group.addTo(targetMap);

  const padTopLeft = (fit && fit.padTopLeft) || [20, 20];
  const leftClear = Math.max(padTopLeft[0], leftToolbarWidth(targetMap) + 8);

  const panel = L.control({ position: 'topleft' });
  panel.onAdd = () => {
    const div = L.DomUtil.create('div', 'proof-panel');
    div.innerHTML = buildPanelHtml(data, typeColor);
    div.style.marginLeft = `${leftClear}px`;
    div.style.marginTop = `${panelTopOffset(targetMap, leftClear, 340)}px`;
    L.DomEvent.disableClickPropagation(div);
    L.DomEvent.disableScrollPropagation(div);
    div.querySelector('.proof-close').addEventListener('click', clearCsdProof);
    return div;
  };
  panel.addTo(targetMap);
  countUp(panel.getContainer());

  active = { group, panel };
  if (task === myTask) {
    myTask.done();
    task = null;
  }

  targetMap.closePopup();
  const bounds = L.latLng(c.lat, c.lng).toBounds(c.radius * 2.3);
  data.existing.forEach(e => bounds.extend(L.latLng(e.lat, e.lng)));
  const padBottomRight = (fit && fit.padBottomRight) || [20, 20];
  // Bản đồ đủ rộng thì dồn vùng minh chứng sang phải bảng số liệu để không bị che
  const panelRight = leftClear + panel.getContainer().offsetWidth + 16;
  const roomRight = targetMap.getSize().x - panelRight - padBottomRight[0];
  targetMap.fitBounds(bounds, {
    paddingTopLeft: [roomRight >= 320 ? panelRight : leftClear, padTopLeft[1]],
    paddingBottomRight: padBottomRight,
    maxZoom: 17
  });
}
