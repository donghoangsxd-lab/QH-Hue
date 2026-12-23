// Bảng thông tin đồ án: #planBriefSlot trong panel B (không phủ lô). Đóng × không bỏ lô đang chọn.
// Diện tích ranh, dân số, điều chỉnh cục bộ, phần đã có QHPK / QHCT.
// Diện tích con là hợp các ranh cắt theo đồ án đang mở (chỗ chồng chỉ tính một lần).
// Đóng ×: nếu đang info một đồ án thì thoát về chỉ-ranh nhưng giữ thẻ lô (keepPopups);
// brief QHC tĩnh (không focusedProject) chỉ ẩn, không bỏ lô đang chọn.
import { state } from './state.js';
import { PLAN_LEVELS, planLevelOf } from './generalPlan.js';
import { PROJECT_INFO_EVENT, focusProject, resolveProjectTenQH, parcelsOfScheme } from './projectFiles.js';
import { PROJECT_UNFOCUS_EVENT, exitProjectToBoundary, inspectPeers, inspectHostArea, openInspectDecision, projectDossierSummaryHtmlByName } from './projectLayer.js';
import { projectPopulation, PROJECT_POP_EVENT, openProjectInfo } from './projectReview.js';
import { adjustmentsOf, adjustmentsKnown, adjustmentSiteCount, ADJUST_CHANGE_EVENT } from './adjustLayer.js';
import { splitProjectName } from './projectNames.js';
import { displayNameForTenQH, SOTAY_DISPLAY_EVENT } from './soTayDisplay.js';
import { escapeHtml, fmtNum, fmtPct, formatPlanArea, ico } from './utils.js';
import { QHC2045, QHC10_CENTER_BRIEF, QHC_CENTER_INFO_EVENT, isQhcStaticName } from './qhc2045.js';
import { loadQhc25Scale, qhcScaleBriefHtml } from './qhc25Scale.js';
import { getLevel, LEVEL_EVENT } from './mapLevel.js';
import { sddScanBriefHtml, syncSddScanBrief } from './schemeSddScan.js';
import { computeProjectCover, showProjectCover, clearProjectCover, coverLotsOf } from './projectCover.js';
import { geodesicAreaM2 } from './workers/lib/measure.js';

import {
  CHECK_STEPS, CHECK_GROUPS, CHECK_LABELS, checkStepById, checkStepOfRow, checkKindOf, planLotsOf,
  evaluateStep, stepCoverRows, summarizeChecks
} from './projectChecklistCore.js';

const HA = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 2 });
const WAIT = '<span class="project-brief-wait">…</span>';

let seq = 0;
let openName = '';
let detailOpen = false;
let lastCard = null;
const coverCache = new Map();
/** Dòng thẩm định đang vẽ độ phủ trên bản đồ (info mode) và bước duyệt đang mở. */
let coverTypeKey = '';
let coverStats = null;
let coverSeq = 0;
let checkStepId = '';
let checkBusy = '';
let checkRun = null;

function resetInfraCover() {
  coverTypeKey = '';
  coverStats = null;
  coverSeq += 1;
  checkStepId = '';
  checkBusy = '';
  checkRun = null;
  clearProjectCover();
}

const ha = (m2) => HA.format((Number(m2) || 0) / 10000);
const peopleHtml = (n) => (n > 0 ? `${fmtNum(n)}<small>người</small>` : '—');

function entryOf(name) {
  const list = state.projectCatalog || [];
  const hit = list.find(p => p && p.tenQH === name);
  if (hit) return hit;
  // Khóa ổn định: slug / tên sổ tay / tên schemes → bản ghi catalog.
  const keyed = resolveProjectTenQH(name);
  return keyed && keyed !== name ? (list.find(p => p && p.tenQH === keyed) || null) : null;
}

function areaM2(geom) {
  if (!geom || typeof turf === 'undefined') return 0;
  try { return geodesicAreaM2(turf.feature(geom)); } catch (e) { return 0; }
}

function boxesOverlap(a, b) {
  return a && b && a[0] <= b[2] && b[0] <= a[2] && a[1] <= b[3] && b[1] <= a[3];
}

function clipGeom(geom, mask) {
  if (!geom || (geom.type !== 'Polygon' && geom.type !== 'MultiPolygon')) return null;
  if (!mask) return geom;
  if (typeof turf === 'undefined') return null;
  try {
    const piece = turf.feature(geom);
    const host = turf.feature(mask);
    if (!turf.booleanIntersects(piece, host)) return null;
    const hit = turf.intersect(piece, host);
    return hit && hit.geometry ? hit.geometry : null;
  } catch (e) { return null; }
}

// turf 6 hay vỡ vòng khi hợp ranh chi tiết; làm tròn rồi thử lại, vẫn lỗi thì bỏ mảnh đó
function safeUnion(a, b) {
  try { return turf.union(a, b) || a; } catch (e) { /* thử lại với tọa độ làm tròn */ }
  for (const precision of [6, 5]) {
    try {
      return turf.union(turf.truncate(a, { precision }), turf.truncate(b, { precision })) || a;
    } catch (err) { /* giảm độ chính xác */ }
  }
  return a;
}

async function unionArea(geoms, token, simplify) {
  let acc = null;
  for (let i = 0; i < geoms.length; i += 1) {
    if (token !== seq) return 0;
    let feature = null;
    try {
      feature = simplify
        ? turf.simplify(turf.feature(geoms[i]), { tolerance: 0.00005, highQuality: false })
        : turf.feature(geoms[i]);
    } catch (e) { feature = null; }
    if (!feature || !feature.geometry) continue;
    acc = acc ? safeUnion(acc, feature) : feature;
    if (i % 6 === 5) await new Promise(resolve => setTimeout(resolve, 0));
  }
  if (!acc || token !== seq) return 0;
  try { return geodesicAreaM2(acc); } catch (e) { return 0; }
}

async function clippedArea(geoms, mask, token, simplify) {
  const parts = [];
  (geoms || []).forEach(geom => {
    const hit = clipGeom(geom, mask);
    if (hit) parts.push(hit);
  });
  if (!parts.length || typeof turf === 'undefined') return 0;
  if (parts.length === 1) return areaM2(parts[0]);
  return unionArea(parts, token, simplify);
}

function childrenOf(host, level) {
  const box = host && host.bbox;
  return (state.projectCatalog || []).filter(p => {
    if (!p || !p.boundary || !host || p.tenQH === host.tenQH) return false;
    if (planLevelOf(p.tenQH) !== level) return false;
    return boxesOverlap(box, p.bbox) || !box || !p.bbox;
  });
}

async function coveredM2(host, level, token) {
  if (!host || !host.boundary) return 0;
  const kids = childrenOf(host, level);
  const key = `${host.tenQH}|${level}|${kids.map(p => `${p.tenQH}:${(p.bbox || []).join(',')}`).join('|')}`;
  if (coverCache.has(key)) return coverCache.get(key);
  const m2 = await clippedArea(kids.map(p => p.boundary), host.boundary, token, true);
  if (token === seq) coverCache.set(key, m2);
  return m2;
}

function shareOf(part, whole) {
  if (part == null) return null;
  if (!(whole > 0)) return { bare: part > 0 ? `${ha(part)} ha` : '—' };
  const used = Math.min(part, whole);
  return { used, whole, pct: used / whole * 100 };
}

function meterBar(share) {
  if (!share || !(share.pct > 0)) return '';
  const width = Math.min(100, Math.max(share.pct, 1.5));
  return `<div class="project-brief-track"><i style="--meter:${width}%"></i></div>`;
}

function meterRow(label, title, value, share, tone) {
  const on = !!(share && share.pct > 0);
  const klass = share ? (on ? ' is-on' : ' is-zero') : '';
  return `<div class="project-brief-meter${klass}" data-tone="${tone}" title="${escapeHtml(title)}">
      <div class="project-brief-meter-top"><span>${label}</span><b>${value}</b></div>${meterBar(share)}</div>`;
}

const PHONE_LAYOUT = window.matchMedia('(max-width: 840px), ((pointer: coarse) and (max-height: 560px) and (max-width: 1400px))');

function briefOnMap(el) {
  const host = el?.parentElement;
  return !!(el && !el.hidden && host && (host.id === 'mapArea' || host.classList?.contains('leaflet-container')));
}

function syncBriefStack() {
  const root = document.documentElement;
  const brief = document.getElementById('projectBrief');
  // Brief đã gắn trong panel trục không đẩy cột bảng nổi trên bản đồ.
  const rows = [
    [document.querySelector('.urban-focus-bar'), '--stack-urban'],
    [document.querySelector('.ovd-card'), '--stack-demo'],
    [briefOnMap(brief) ? brief : null, '--stack-brief']
  ];
  let y = 0;
  rows.forEach(([el, key]) => {
    root.style.setProperty(key, `${y}px`);
    const h = el && !el.hidden ? el.offsetHeight : 0;
    if (h > 2) y += h + 8;
  });
  root.style.setProperty('--brief-stack', `${y}px`);
  // Bảng dự án đầu tư gắn #investInfoSlot trong panel F — không chiếm cột nổi trên bản đồ.
  const col = PHONE_LAYOUT.matches ? '0px' : (y > 0 ? '336px' : '0px');
  root.style.setProperty('--info-col', col);
}

function shareLabel(share) {
  if (!share) return WAIT;
  if (share.bare) return share.bare;
  return `${ha(share.used)} ha · ${fmtPct(share.pct)}`;
}

/** Tên cạnh tem cấp: đúng tên sổ tay; GIS thì bỏ tiền tố trùng tem QHPK/QHCT. */
function briefTitle(name) {
  const entry = entryOf(name);
  // Cùng nguồn Leaflet: sổ tay theo tenQH hoặc slug catalog.
  const alias = displayNameForTenQH(name)
    || displayNameForTenQH(entry?.slug)
    || displayNameForTenQH(entry?.tenQH);
  if (alias) return alias;
  const split = splitProjectName(name);
  let title = split.tenDayDu || split.tenRutGon || name;
  title = String(title || '')
    .replace(/^Quy hoạch\s+(phân khu|chi tiết|chung)(\s+tỷ lệ\s+1\/[\d.]+)?\s+/i, '')
    .replace(/^(QHPK|QHCT|QHC)\b[\s.:–—-]*/i, '')
    .replace(/\s+/g, ' ')
    .trim();
  return title || name;
}

function metersOf(card) {
  const count = card.adjN == null ? '' : `${fmtNum(card.adjN)} vị trí · `;
  const adjustShare = card.adjN == null ? null : shareOf(card.adjM2, card.hostM2);
  const adjustValue = card.adjN == null ? WAIT : `${count}${shareLabel(adjustShare)}`;
  const list = [];
  if (card.lookupM2 > 0) {
    const inside = shareOf(card.overlapM2, card.lookupM2);
    list.push(meterRow('Trong vùng tra cứu', 'Phần diện tích vùng đang tra cứu nằm trong đồ án', shareLabel(inside), inside, 'cover'));
  }
  list.push(meterRow(
    'Điều chỉnh cục bộ',
    'Số vị trí và tổng diện tích điều chỉnh cục bộ. Số lần = số quyết định khác nhau; mỗi quyết định có thể gồm nhiều vị trí.',
    adjustValue,
    adjustShare,
    'adjust'
  ));
  if (card.level === 'QHC') {
    list.push(meterRow('Đã có QHPK', 'Tổng diện tích khu vực đã có QHPK', shareLabel(shareOf(card.qhpkM2, card.hostM2)), shareOf(card.qhpkM2, card.hostM2), 'cover'));
  }
  if (card.level === 'QHC' || card.level === 'QHPK') {
    list.push(meterRow('Đã có QHCT', 'Tổng diện tích khu vực đã có QHCT', shareLabel(shareOf(card.qhctM2, card.hostM2)), shareOf(card.qhctM2, card.hostM2), 'cover'));
  }
  return list;
}

function briefTools(card, { pdf = true, info = true } = {}) {
  const hasDecision = !!(card.entry && card.entry.decision);
  const helpBtn = `<button type="button" class="project-brief-tool${detailOpen ? ' is-on' : ''}" data-brief-help aria-expanded="${detailOpen}" title="${detailOpen ? 'Ẩn thông tin chi tiết đồ án' : 'Xem thông tin chi tiết đồ án'}" aria-label="Thông tin chi tiết đồ án">${ico('faq')}</button>`;
  const pdfBtn = pdf
    ? `<button type="button" class="project-brief-tool" data-brief-pdf data-brief-name="${escapeHtml(card.name)}"${hasDecision ? '' : ' disabled'} title="${hasDecision ? 'Xem PDF quyết định phê duyệt' : 'Chưa có PDF quyết định'}" aria-label="Xem PDF quyết định">${ico('file')}</button>`
    : '';
  const infoBtn = info
    ? `<button type="button" class="project-brief-tool" data-brief-info data-brief-name="${escapeHtml(card.name)}" title="Xem bảng thông tin đồ án" aria-label="Xem bảng thông tin đồ án">${ico('table')}</button>`
    : '';
  return `<div class="project-brief-tools">
      ${helpBtn}${pdfBtn}${infoBtn}
      <button type="button" class="project-brief-close" data-brief-close aria-label="Ẩn bảng thông tin">×</button>
    </div>`;
}

function coverPopArg(pop) {
  const qh = Number(pop?.qh) || 0;
  const ht = Number(pop?.ht) || 0;
  return qh > 0 ? qh : ht;
}

function chipHtml(state) {
  const label = state === 'frame' ? 'Đang xây dựng' : state === 'pending' ? 'Chưa kiểm tra' : CHECK_LABELS[state];
  const tone = state === 'pending' ? 'na' : state;
  return `<span class="check-chip is-${tone}">${label}</span>`;
}

function coverStatsHtml() {
  if (!coverStats) return '';
  const pct = coverStats.housingCoverPct != null ? `${fmtNum(coverStats.housingCoverPct)}%` : '—';
  const haTxt = (v) => (v == null ? '—' : `${HA.format(v)}<small>ha</small>`);
  const dens = coverStats.densityHa == null ? '—' : `${HA.format(coverStats.densityHa)}<small>người/ha</small>`;
  const popTxt = (n) => (n == null ? '—' : `${fmtNum(n)}<small>người</small>`);
  return `<div class="project-brief-cover-stats">
      <div title="Số lô đất loại đã chọn trong đồ án"><span>Cơ sở</span><b>${fmtNum(coverStats.facilityCount)}</b></div>
      <div title="Bán kính phục vụ theo QCVN"><span>Bán kính</span><b>${fmtNum(coverStats.radiusM)}&nbsp;m</b></div>
      <div title="Diện tích đất ở nằm trong bán kính / tổng đất ở"><span>Đất ở được phủ</span><b>${pct}</b></div>
      <div title="Dân số quy hoạch chia tổng diện tích đất ở"><span>Mật độ bình quân</span><b>${dens}</b></div>
      <div title="Đất ở nằm trong bán kính phục vụ"><span>Đất ở trong bán kính</span><b>${haTxt(coverStats.coveredHa)}</b></div>
      <div title="Đất ở nằm ngoài bán kính phục vụ"><span>Đất ở ngoài bán kính</span><b>${haTxt(coverStats.gapHa)}</b></div>
      <div title="Ước tính: mật độ bình quân × đất ở trong bán kính"><span>Dân số được phục vụ</span><b>${popTxt(coverStats.peopleServed)}<small>ước tính</small></b></div>
      <div title="Ước tính: mật độ bình quân × đất ở ngoài bán kính"><span>Dân số chưa được phục vụ</span><b>${popTxt(coverStats.peopleUnserved)}<small>ước tính</small></b></div>
    </div>`;
}

function stepBodyHtml(step, card) {
  if (step.frame) {
    const planned = (step.planned || []).map(t => `<li>${escapeHtml(t)}</li>`).join('');
    return `<div class="check-step-body">
      <p class="project-brief-cover-note">Bước này đang ở dạng khung để đồng bộ quy trình duyệt; chưa có logic kiểm tra. Dự kiến kiểm tra:</p>
      <ul class="check-planned">${planned}</ul>
    </div>`;
  }
  if (checkBusy) return `<div class="check-step-body"><p class="project-brief-cover-note">${escapeHtml(checkBusy)}</p></div>`;
  const result = checkRun && checkRun.results[step.id];
  if (!result) return '<div class="check-step-body"><p class="project-brief-cover-note">Chưa có lô đất của đồ án (đang tải hoặc chưa nhập) nên chưa tính được. Đóng rồi mở lại bước để thử lại.</p></div>';
  const kind = checkKindOf(card.level);
  const rows = stepCoverRows(step, kind, coverPopArg(card.pop));
  const select = rows.length
    ? `<label class="project-brief-cover-label">Xem độ phủ trên bản đồ
        <select data-brief-cover aria-label="Chọn loại hạ tầng để xem độ phủ">${
          rows.map(def => `<option value="${escapeHtml(def.key)}"${def.key === coverTypeKey ? ' selected' : ''}>${escapeHtml(def.label)}</option>`).join('')
        }</select>
      </label>`
    : '';
  let lastRow = '';
  const items = result.criteria.map(c => {
    const head = c.rowLabel !== lastRow ? `<div class="check-row-name">${escapeHtml(c.rowLabel)}</div>` : '';
    lastRow = c.rowLabel;
    return `${head}<div class="check-crit is-${c.status}">
      <div class="check-crit-head"><span>${escapeHtml(c.name)}</span>${chipHtml(c.status)}</div>
      <div class="check-crit-value">${escapeHtml(c.value)}</div>
      <div class="check-crit-target">Chuẩn: ${escapeHtml(c.target)}</div>
      ${c.note ? `<div class="check-crit-note">${escapeHtml(c.note)}</div>` : ''}
    </div>`;
  }).join('');
  const note = rows.length
    ? '<p class="project-brief-cover-note">Xanh nhạt = trong bán kính · đỏ nhạt = ngoài bán kính, đất ở đậm hơn. Đạt từ 90% đất ở trong bán kính (Bảng 4, Chú thích 3: «đại đa số dân cư»; quy chuẩn không ghi tỷ lệ). Dân số là ước tính theo mật độ bình quân.</p>'
    : '';
  return `<div class="check-step-body">${select}${items}${coverStatsHtml()}${note}</div>`;
}

function checklistHtml(card) {
  const results = (checkRun && checkRun.results) || {};
  const sum = summarizeChecks(results);
  const summary = `<p class="check-summary" title="Tổng hợp các bước đã kiểm tra">
      <span class="is-pass">${fmtNum(sum.pass)} Đạt</span>
      <span class="is-warn">${fmtNum(sum.warn)} Cảnh báo</span>
      <span class="is-fail">${fmtNum(sum.fail)} Chưa đạt</span>
      <span class="is-na">${fmtNum(sum.na + sum.pending)} Chưa đánh giá</span>
    </p>`;
  let stepNo = 0;
  const groups = CHECK_GROUPS.map(group => {
    const steps = CHECK_STEPS.filter(s => s.group === group.key).map(step => {
      stepNo += 1;
      const open = step.id === checkStepId;
      const state = step.frame ? 'frame' : (results[step.id] ? results[step.id].state : 'pending');
      return `<li class="check-step is-${state === 'pending' ? 'na' : state}${open ? ' is-open' : ''}">
        <button type="button" class="check-step-btn" data-check-step="${escapeHtml(step.id)}" aria-expanded="${open}">
          <span class="check-step-no">${stepNo}</span><span class="check-step-name">${escapeHtml(step.label)}</span>${chipHtml(state)}
        </button>
        ${open ? stepBodyHtml(step, card) : ''}
      </li>`;
    }).join('');
    return `<h4 class="check-group">${escapeHtml(group.label)}</h4><ol class="check-steps">${steps}</ol>`;
  }).join('');
  return `<div class="project-brief-cover project-brief-check">
    <div class="check-head"><span>Duyệt đồ án theo QCVN</span><button type="button" class="check-all" data-check-all${checkBusy ? ' disabled' : ''}>Kiểm tra tất cả</button></div>
    ${summary}
    ${groups}
  </div>`;
}

function detailBodyHtml(card) {
  if (card.qhcCity) {
    const scale = card.qhcScale || (getLevel() === 'qhc10' ? '10' : '25');
    const body = scale === '10' ? qhc10CenterBriefHtml() : qhcScaleBriefHtml();
    return `<div class="project-brief-detail">${body}</div>`;
  }
  const area = card.level === 'QHC'
    ? (formatPlanArea(card.hostM2, true) || '—')
    : (card.hostM2 > 0 ? `${ha(card.hostM2)}<small>ha</small>` : '—');
  const dossier = projectDossierSummaryHtmlByName(card.name);
  return `<div class="project-brief-detail">
    <div class="project-brief-hero"><span>Diện tích quy hoạch</span><strong>${area}</strong></div>
    ${popRows(card.pop || { ht: 0, qh: 0 })}
    ${checklistHtml(card)}
    <div class="project-brief-meters">${metersOf(card).join('')}</div>
    ${dossier}
    ${sddScanBriefHtml()}
  </div>`;
}

function tick() {
  return new Promise(resolve => setTimeout(resolve, 0));
}

function staleCheck(token, name) {
  return token !== coverSeq || openName !== name;
}

async function checkContext(name, token) {
  let lots = coverLotsOf(name);
  if (!lots.length) {
    try { await focusProject(name); } catch (e) { /* tải lô lỗi */ }
    if (staleCheck(token, name)) return null;
    lots = coverLotsOf(name);
  }
  // PMTiles chỉ vẽ QH: bộ nhớ đệm lazy rỗng hoặc chỉ có HT (htOnly) → tải file gốc để có lô quy hoạch.
  if (!lots.some(l => l && l.phase === 'QH')) {
    try {
      const full = (await parcelsOfScheme(name)).filter(p => p && p.geometry);
      if (staleCheck(token, name)) return null;
      if (full.some(p => p.phase === 'QH')) lots = full;
    } catch (e) { /* giữ lô đã có */ }
  }
  const pop = projectPopulation(name);
  const kind = checkKindOf(planLevelOf(name));
  const people = coverPopArg(pop);
  const planLots = planLotsOf(lots).map(l => (Number(l.area) > 0 ? l : { ...l, area: areaM2(l.geometry) }));
  if (!planLots.length) {
    checkRun = null;
    return null;
  }
  const sig = [name, kind, people, planLots.length].join('|');
  if (!checkRun || checkRun.sig !== sig) {
    checkRun = { sig, kind, people, pop, entry: entryOf(name), lots: planLots, covers: {}, results: {} };
  }
  return checkRun;
}

async function evalCheckStep(step, run, token, name) {
  const rows = stepCoverRows(step, run.kind, run.people);
  for (const def of rows) {
    if (def.key in run.covers) continue;
    await tick();
    if (staleCheck(token, name)) return false;
    run.covers[def.key] = computeProjectCover({
      boundary: run.entry?.boundary,
      lots: run.lots,
      typeKey: def.key,
      pop: run.pop,
      label: def.label
    });
  }
  run.results[step.id] = evaluateStep(step, { kind: run.kind, lots: run.lots, people: run.people, covers: run.covers });
  return true;
}

function showCoverOf(typeKey) {
  coverTypeKey = String(typeKey || '');
  coverStats = (checkRun && coverTypeKey && checkRun.covers[coverTypeKey]) || null;
  if (coverStats) showProjectCover(coverStats);
  else clearProjectCover();
}

function rerender() {
  if (!lastCard || lastCard.name !== openName) return;
  render(lastCard);
  const open = document.querySelector('#projectBrief .check-step.is-open');
  if (open) open.scrollIntoView({ block: 'nearest' });
}

function closeCheckStep() {
  coverSeq += 1;
  checkStepId = '';
  checkBusy = '';
  showCoverOf('');
  rerender();
}

async function openCheckStep(stepId, { typeKey = '', toggle = true } = {}) {
  const name = openName;
  const step = checkStepById(stepId);
  if (!name || !step) return;
  if (toggle && checkStepId === stepId && !typeKey) { closeCheckStep(); return; }
  const token = ++coverSeq;
  checkStepId = stepId;
  showCoverOf('');
  if (step.frame) {
    checkBusy = '';
    rerender();
    return;
  }
  checkBusy = 'Đang kiểm tra…';
  rerender();
  const run = await checkContext(name, token);
  if (!run) {
    if (!staleCheck(token, name)) { checkBusy = ''; rerender(); }
    return;
  }
  if (!(await evalCheckStep(step, run, token, name))) return;
  checkBusy = '';
  const rows = stepCoverRows(step, run.kind, run.people);
  const first = rows.find(def => run.covers[def.key] && run.covers[def.key].facilityCount > 0) || rows[0];
  showCoverOf(typeKey || (first ? first.key : ''));
  rerender();
}

async function runAllChecks() {
  const name = openName;
  if (!name || checkBusy) return;
  const token = ++coverSeq;
  const keepKey = coverTypeKey;
  const live = CHECK_STEPS.filter(s => !s.frame);
  checkBusy = `Đang kiểm tra 0/${live.length}…`;
  rerender();
  const run = await checkContext(name, token);
  if (!run) {
    if (!staleCheck(token, name)) { checkBusy = ''; rerender(); }
    return;
  }
  for (let i = 0; i < live.length; i += 1) {
    checkBusy = `Đang kiểm tra ${i + 1}/${live.length}: ${live[i].label}…`;
    rerender();
    if (!(await evalCheckStep(live[i], run, token, name))) return;
  }
  checkBusy = '';
  showCoverOf(keepKey);
  rerender();
}

/** Mở bước chứa dòng thẩm định `typeKey` và vẽ độ phủ của dòng đó (từ bảng thẩm định hoặc sau khi đổi dữ liệu). */
function applyInfraCover(typeKey) {
  const key = String(typeKey || '');
  if (!key) { closeCheckStep(); return Promise.resolve(); }
  const step = checkStepOfRow(key, checkKindOf(planLevelOf(openName)));
  if (!step) return Promise.resolve();
  return openCheckStep(step.id, { typeKey: key, toggle: false });
}

/** Dữ liệu đổi (dân số, sổ tay): tính lại bước đang mở. */
function refreshOpenStep() {
  const id = checkStepId;
  const key = coverTypeKey;
  if (!id) return;
  checkStepId = '';
  void openCheckStep(id, { typeKey: key, toggle: false });
}

function popRows(pop) {
  const htTip = 'Dân số trong phạm vi đồ án ở thời điểm lập / điều chỉnh (số trong danh mục; nếu đã sửa trên máy này thì lấy số máy này).';
  const qhTip = 'Dân số dự báo theo quy hoạch của đồ án (cơ sở tính nhu cầu hạ tầng và số đơn vị ở).';
  return `<div class="project-brief-pops">
      <div class="project-brief-pop" title="${escapeHtml(htTip)}"><span>Dân số hiện trạng</span><b>${peopleHtml(pop.ht)}</b></div>
      <div class="project-brief-pop" title="${escapeHtml(qhTip)}"><span>Dân số quy hoạch</span><b>${peopleHtml(pop.qh)}</b></div>
    </div>`;
}

/** Brief QHC 1/10.000 trung tâm: hai mục Diện tích và Dân số (không lặp tiêu đề đồ án / «Quy mô»). */
function qhc10CenterBriefHtml() {
  const b = QHC10_CENTER_BRIEF;
  return `<div class="qhc25-scale-card qhc10-brief-card">
    <div class="project-brief-hero qhc10-brief-hero"><span>Diện tích</span><strong>≈ ${escapeHtml(b.dienTichHa)}<small>ha</small></strong></div>
    <h5 class="qhc25-scale-h">Dân số</h5>
    <div class="project-brief-pops qhc10-brief-pops">
      <div class="project-brief-pop"><span>Đến năm 2030</span><b>≈ ${escapeHtml(b.danSo2030)}</b></div>
      <div class="project-brief-pop"><span>Đến năm 2045</span><b>≈ ${escapeHtml(b.danSo2045)}</b></div>
    </div>
  </div>`;
}

/** Brief đồ án QHC đô thị: 1/25.000 = chỉ tiêu QĐ 108; 1/10.000 trung tâm = quy mô. */
function renderQhcCity(card) {
  const el = document.getElementById('projectBrief');
  if (!el) return;
  const scale = card.qhcScale || (getLevel() === 'qhc10' ? '10' : '25');
  const is10 = scale === '10';
  const stamp = is10 ? 'QHC 1/10.000' : 'QHC 1/25.000';
  el.dataset.level = 'QHC';
  el.dataset.qhcScale = scale;
  el.classList.toggle('is-detail-open', detailOpen);
  el.hidden = false;
  const sub = is10
    ? `${escapeHtml(QHC2045.status)} · Quy hoạch chung 1/10.000 khu vực đô thị trung tâm`
    : `${escapeHtml(QHC2045.status)} · Sơ đồ tổ chức không gian 1/25.000`;
  el.innerHTML = `<div class="project-brief-head">
      <h2 class="project-brief-name"><span class="project-brief-level">${stamp}</span>${escapeHtml(QHC2045.short)}</h2>
      ${briefTools(card, { pdf: false, info: true })}
    </div>
    <p class="project-brief-sub" title="${escapeHtml(QHC2045.name)}">${sub}</p>
    ${detailOpen ? detailBodyHtml(card) : ''}`;
  syncBriefStack();
}

function render(card) {
  const el = document.getElementById('projectBrief');
  if (!el) return;
  lastCard = card;
  if (card.qhcCity) {
    renderQhcCity(card);
    return;
  }
  const level = PLAN_LEVELS.find(item => item.key === card.level);
  const title = briefTitle(card.name);
  el.dataset.level = card.level || '';
  el.classList.toggle('is-detail-open', detailOpen);
  el.hidden = false;
  el.innerHTML = `<div class="project-brief-head">
      <h2 class="project-brief-name"><span class="project-brief-level">${escapeHtml(level ? level.label : card.level)}</span>${escapeHtml(title)}</h2>
      ${briefTools(card)}
    </div>
    ${detailOpen ? detailBodyHtml(card) : ''}`;
  if (detailOpen) syncSddScanBrief(card.name);
  syncBriefStack();
}

function itemHtml(card) {
  const level = PLAN_LEVELS.find(item => item.key === card.level);
  const area = card.level === 'QHC'
    ? (formatPlanArea(card.hostM2, true) || '—')
    : (card.hostM2 > 0 ? `${ha(card.hostM2)}<small>ha</small>` : '—');
  const title = briefTitle(card.name);
  const decision = card.decision
    ? `<button type="button" class="project-brief-decision" data-brief-decision="${escapeHtml(card.name)}">${escapeHtml(card.decision)}</button>`
    : '';
  return `<section class="project-brief-item">
      <h2 class="project-brief-name"><span class="project-brief-level">${escapeHtml(level ? level.label : card.level)}</span>${escapeHtml(title)}</h2>
      <div class="project-brief-hero"><span>Diện tích quy hoạch</span><strong>${area}</strong></div>
      <div class="project-brief-meters">${metersOf(card).join('')}</div>
      ${decision}
    </section>`;
}

function renderStack(cards) {
  const el = document.getElementById('projectBrief');
  if (!el || !cards.length) return;
  el.dataset.level = cards[0].level || '';
  el.hidden = false;
  el.innerHTML = `<div class="project-brief-head">
      <span class="project-brief-count">${fmtNum(cards.length)} đồ án cùng cấp</span>
      <button type="button" class="project-brief-close" data-brief-close aria-label="Ẩn bảng thông tin">×</button>
    </div>
    <div class="project-brief-stack">${cards.map(itemHtml).join('')}</div>`;
  syncBriefStack();
}

function hide() {
  seq += 1;
  openName = '';
  detailOpen = false;
  lastCard = null;
  resetInfraCover();
  const el = document.getElementById('projectBrief');
  if (!el) return;
  el.hidden = true;
  el.classList.remove('is-detail-open');
  el.innerHTML = '';
  syncBriefStack();
}

function toggleDetail() {
  detailOpen = !detailOpen;
  if (lastCard) render(lastCard);
  else if (openName) show(openName);
}

async function fillCover(card, token) {
  const entry = card.entry;
  if (card.adjs) card.adjM2 = await clippedArea(card.adjs.map(it => it.boundary), entry && entry.boundary, token, false);
  if (token !== seq) return;
  if (card.level === 'QHC') card.qhpkM2 = await coveredM2(entry, 'QHPK', token);
  if (token !== seq) return;
  if (card.level === 'QHC' || card.level === 'QHPK') card.qhctM2 = await coveredM2(entry, 'QHCT', token);
}

function cardFromPeer(peer) {
  const entry = entryOf(peer.name);
  const level = peer.level || planLevelOf(peer.name);
  const known = adjustmentsKnown();
  const adjs = known ? adjustmentsOf(peer.name) : null;
  return {
    name: peer.name, level, decision: peer.decision || '', entry, adjs,
    hostM2: areaM2(entry && entry.boundary),
    lookupM2: inspectHostArea(),
    overlapM2: Number(peer.overlapM2) || 0,
    adjN: adjs ? adjustmentSiteCount(adjs) : null, adjM2: null, qhpkM2: null, qhctM2: null
  };
}

async function showStack(peers) {
  const token = ++seq;
  openName = peers.map(p => p.name).join('\0');
  const cards = peers.map(cardFromPeer);
  renderStack(cards);
  await Promise.all(cards.map(card => fillCover(card, token)));
  if (token !== seq) return;
  renderStack(cards);
}

async function show(name, { openDetail = false } = {}) {
  const project = resolveProjectTenQH(String(name || '').trim());
  const peers = inspectPeers();
  if (project && peers.some(p => p.name === project)) return showStack(peers);
  if (!project) { hide(); return; }
  const sameBrief = project === openName
    || (isQhcStaticName(project) && openName === QHC2045.short);
  if (!sameBrief) resetInfraCover();
  if (openDetail) detailOpen = true;
  else if (!sameBrief) detailOpen = false;
  const token = ++seq;
  openName = project;
  // QHC đô thị tĩnh: brief theo cấp đang xem (1/25.000 = QĐ 108; 1/10.000 = quy mô).
  if (isQhcStaticName(project)) {
    openName = QHC2045.short;
    const scale = getLevel() === 'qhc10' ? '10' : '25';
    render({ name: QHC2045.short, level: 'QHC', qhcCity: true, qhcScale: scale, entry: null });
    if (scale === '25') {
      try { await loadQhc25Scale(); } catch (e) { /* lỗi đã hiện trong khối chỉ tiêu */ }
      if (token !== seq) return;
      render({ name: QHC2045.short, level: 'QHC', qhcCity: true, qhcScale: scale, entry: null });
    }
    return;
  }
  const entry = entryOf(project);
  const level = planLevelOf(project);
  const hostM2 = areaM2(entry && entry.boundary);
  const pop = projectPopulation(project);
  const known = adjustmentsKnown();
  const adjs = known ? adjustmentsOf(project) : null;
  const base = {
    name: project, level, hostM2, pop, entry, adjs,
    adjN: adjs ? adjustmentSiteCount(adjs) : null, adjM2: null, qhpkM2: null, qhctM2: null
  };
  render(base);
  await fillCover(base, token);
  if (token !== seq) return;
  render(base);
}

export function openProjectBriefDetail(name) {
  return show(name || openName || QHC2045.short, { openDetail: true });
}

export function initProjectBrief() {
  const host = document.getElementById('mapArea');
  if (!host || document.getElementById('projectBrief')) return;
  const el = document.createElement('aside');
  el.id = 'projectBrief';
  el.className = 'project-brief';
  el.hidden = true;
  el.setAttribute('role', 'region');
  el.setAttribute('aria-label', 'Thông tin đồ án quy hoạch');
  host.appendChild(el);
  el.addEventListener('change', (e) => {
    const sel = e.target.closest('[data-brief-cover]');
    if (!sel) return;
    showCoverOf(sel.value);
    rerender();
  });
  el.addEventListener('click', (e) => {
    if (e.target.closest('[data-brief-close]')) {
      if (state.focusedProject) exitProjectToBoundary({ keepPopups: true });
      else hide();
      return;
    }
    const stepBtn = e.target.closest('[data-check-step]');
    if (stepBtn) { void openCheckStep(stepBtn.getAttribute('data-check-step')); return; }
    if (e.target.closest('[data-check-all]')) { void runAllChecks(); return; }
    if (e.target.closest('[data-brief-help]')) { toggleDetail(); return; }
    const pdf = e.target.closest('[data-brief-pdf]');
    if (pdf && !pdf.disabled) {
      openInspectDecision(pdf.getAttribute('data-brief-name'));
      return;
    }
    const info = e.target.closest('[data-brief-info]');
    if (info) {
      const n = info.getAttribute('data-brief-name');
      if (isQhcStaticName(n)) {
        document.dispatchEvent(new Event(QHC_CENTER_INFO_EVENT));
        return;
      }
      openProjectInfo(n);
      return;
    }
    const decision = e.target.closest('[data-brief-decision]');
    if (decision) openInspectDecision(decision.getAttribute('data-brief-decision'));
  });
  document.addEventListener(PROJECT_INFO_EVENT, (e) => show(e.detail));
  document.addEventListener(SOTAY_DISPLAY_EVENT, () => {
    if (!openName) return;
    void (async () => {
      await show(openName, { openDetail: detailOpen });
      refreshOpenStep();
    })();
  });
  document.addEventListener('qh:cover-focus', (e) => {
    if (!openName) return;
    void applyInfraCover(String(e.detail || ''));
  });
  document.addEventListener(LEVEL_EVENT, () => {
    if (openName !== QHC2045.short) return;
    const scale = getLevel() === 'qhc10' ? '10' : getLevel() === 'qhc25' ? '25' : '';
    if (!scale) return;
    show(QHC2045.short);
  });
  document.addEventListener(PROJECT_UNFOCUS_EVENT, hide);
  document.addEventListener(ADJUST_CHANGE_EVENT, () => {
    const peers = inspectPeers();
    if (peers.length && openName) show(peers[0].name);
    else if (openName) show(openName);
  });
  document.addEventListener(PROJECT_POP_EVENT, (e) => {
    const peers = inspectPeers();
    if (peers.some(p => p.name === e.detail)) show(peers[0].name);
    else if (e.detail === openName) {
      void show(openName).then(refreshOpenStep);
    }
  });
  const syncStack = () => syncBriefStack();
  new ResizeObserver(syncStack).observe(el);
  new MutationObserver(syncStack).observe(host, { subtree: true, attributes: true, attributeFilter: ['hidden'], childList: true });
  new MutationObserver(syncStack).observe(document.body, { attributes: true, attributeFilter: ['class'] });
  new MutationObserver(syncStack).observe(document.body, { subtree: true, attributes: true, attributeFilter: ['hidden'] });
  PHONE_LAYOUT.addEventListener('change', syncStack);
  window.addEventListener('resize', syncStack);
  syncStack();
}
