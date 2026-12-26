/**
 * HTML thẻ lô MapLibre — cùng lớp CSS panel (land-popup / lp-*) theo ui-spec.
 */

import {
  bindLandCardTabs,
  lotBannerLandUse,
  lotEyebrowLabel,
  landUseBannerHtml,
  landUseWithSymbol,
  lotSymbol,
  metricGridHtml,
  metricCellsHtml,
  landCardTabsHtml,
  regulationsPaneHtml,
  shortLandUse,
  summarizeLotAreas,
  multiLandCardHtml
} from '../../lotPopup.js';
import { TT16_STYLES, tt16SwatchCss, landPatternKey } from '../../tt16Symbols.js';
import { formatPlanArea, escapeHtml } from '../../utils.js';
import { sanitizeZoneDescText } from '../../lotCiteCore.js';
import { roadAccessHtml } from '../../lotRoadAccessCore.js';
import { classifyVisionParcel, zoneAreaHa, QHC2045 } from '../../qhc2045.js';
import { wardNameAt } from '../../mapEngine.js';
import { resolveLotKey, schemeLotCodeRule, remapBakedTourismKey } from '../symbology.js';
import { allSchemeCatalog } from '../planCatalog.js';
import { areaM2FromProps, planMetricsFromProps } from './area.js';
import { PICK_LEVEL_LABEL, lotPickLevel } from './pick.js';
import { QH756_COLORS } from '../../qh756SddLayer.js';
import { qh756LandName } from '../../qh756LandNames.js';
import { geodesicAreaM2 } from '../../workers/lib/measure.js';


/** Tâm (hoặc điểm đầu) geometry → wardNameAt như Leaflet qhcVisionCardHtml. */
function featLatLng(feat) {
  const g = feat?.geometry;
  if (!g?.coordinates) return null;
  try {
    if (typeof turf !== 'undefined' && turf.centroid) {
      const c = turf.centroid(feat).geometry?.coordinates;
      if (c?.length >= 2) return { lng: c[0], lat: c[1] };
    }
  } catch { /* */ }
  const walk = (node) => {
    if (!Array.isArray(node)) return null;
    if (node.length >= 2 && typeof node[0] === 'number') return { lng: node[0], lat: node[1] };
    for (const child of node) {
      const hit = walk(child);
      if (hit) return hit;
    }
    return null;
  };
  return walk(g.coordinates);
}

function escape(s) {
  if (typeof escapeHtml === 'function') return escapeHtml(s);
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** slug kiểu qhc-trung-tam — không dùng làm nhãn Đồ án. */
function looksLikeSchemeSlug(s) {
  const t = String(s || '').trim();
  if (!t || /\s/.test(t)) return false;
  return /^[a-z0-9]+(?:-[a-z0-9]+)+$/i.test(t);
}

let _catalogBySlug = null;
function catalogBySlug() {
  if (!_catalogBySlug) {
    _catalogBySlug = new Map(
      allSchemeCatalog().map((row) => [String(row.slug), row])
    );
  }
  return _catalogBySlug;
}

/** Tên đồ án hiển thị: catalog (Leaflet) → plans/meta; không trả slug thô. */
function schemeDisplayName(slug, props = {}, plans = []) {
  const key = String(slug || '');
  const fromCat = catalogBySlug().get(key);
  if (fromCat?.name && !looksLikeSchemeSlug(fromCat.name)) return String(fromCat.name);
  const fromPlans = plans.find((p) => p.slug === key);
  if (fromPlans?.name && !looksLikeSchemeSlug(fromPlans.name)) return String(fromPlans.name);
  const ten = props.ten_do_an || props.tenDoAn || '';
  if (ten && !looksLikeSchemeSlug(ten)) return String(ten);
  return fromCat?.name || fromPlans?.name || ten || '';
}

function metaForFeat(feat, plans = []) {
  const props = feat?.properties || {};
  const slug = String(
    props.ma_do_an || props.s || String(feat?.source || '').replace(/^plan-/, '')
  );
  const fromCat = catalogBySlug().get(slug);
  const fromPlans = plans.find((p) => p.slug === slug);
  const name = schemeDisplayName(slug, props, plans) || fromCat?.name || fromPlans?.name || '';
  return {
    slug,
    name,
    level: fromCat?.level || fromPlans?.level || props.cap || 'qhpk'
  };
}

function isQhc25VisionFeat(feat) {
  const src = String(feat?.source || '');
  const lid = String(feat?.layer?.id || '');
  const cap = String(feat?.properties?.cap || feat?.properties?.pickLevel || '');
  return src === 'axis-qhc25-vision' || /qhc25-vision/.test(lid) || cap === 'qhc25';
}

function isQh756Feat(feat) {
  const src = String(feat?.source || '');
  const lid = String(feat?.layer?.id || '');
  const cap = String(feat?.properties?.cap || feat?.properties?.pickLevel || '');
  return src === 'axis-qh756-sdd' || /qh756-sdd/.test(lid) || cap === 'qh756';
}

function lotModelFromFeat(feat, plans = []) {
  const props = feat?.properties || {};
  const level = lotPickLevel(feat, plans);

  // QH756: mã loại đất tỉnh (ma/ten/area) — không map TT16.
  if (isQh756Feat(feat) || level === 'qh756') {
    const ma = String(props.ma || props.layer || props.l || '').trim().toUpperCase();
    const ten = qh756LandName(ma) || String(props.ten || ma || 'Lô QH756');
    const color = (QH756_COLORS && QH756_COLORS[ma]) || '#94a3b8';
    const area = areaM2FromProps(props);
    return {
      layer: ma || String(props.layer || ''),
      name: ma,
      lotCode: ma,
      mixLabel: ten,
      mixId: ma || ten,
      mixColor: color,
      area,
      phase: 'QH',
      file: 'QHTP (756/QĐ)',
      pickLevel: 'qh756',
      plan: null,
      props,
      meta: { slug: 'qh756', name: 'QH756', level: 'qh756' },
      key: '',
      style: { color, label: ten }
    };
  }

  // QHC 1/25.000: vùng tổ chức không gian (vision GeoJSON) — không phải lô TT16 tile.
  if (isQhc25VisionFeat(feat) || level === 'qhc25') {
    const cats = window.__maplibreQhc25Cats || {};
    const info = classifyVisionParcel(feat, cats);
    let turfM2 = null;
    if (typeof turf !== 'undefined' && feat?.geometry) {
      try { turfM2 = geodesicAreaM2(feat); } catch { turfM2 = null; }
    }
    const ha = zoneAreaHa(props, turfM2) || 0;
    const areaM2 = ha > 0 ? ha * 10000 : (Number(turfM2) > 0 ? Number(turfM2) : 0);
    return {
      layer: info.label || 'Tổ chức không gian',
      name: info.name || info.label || '',
      lotCode: info.name || '',
      mixLabel: info.label || info.name || '',
      mixId: info.label || 'qhc25',
      mixColor: info.color || '#94a3b8',
      area: areaM2,
      areaHa: ha,
      phase: 'QH',
      file: info.file || QHC2045.short || 'QHC đô thị TT-Huế',
      pickLevel: 'qhc25',
      plan: null,
      props,
      meta: { slug: 'qhc-hue-2045', name: QHC2045.short, level: 'qhc25' },
      key: '',
      style: { color: info.color, label: info.label },
      visionZone: info.name || info.label || '',
      visionDesc: info.desc || ''
    };
  }

  const meta = metaForFeat(feat, plans);
  const key = resolveLotKey(props);
  const style = key && TT16_STYLES[key];
  const layerGoc = String(props.layer_goc || '').trim();
  const layer = (remapBakedTourismKey(props) && layerGoc)
    ? layerGoc
    : String(props.layer_goc || props.loai_dat || props.l || '');
  // Schema MapLibre: ten_lo dài (HT_DAT_… OHT.B-10 – … #277); Leaflet dùng lotSymbol → OHT.B-10 / OCT.
  const rawName = String(props.n || props.ky_hieu || props.ten_lo || props.lotCode || '').trim();
  let name = lotSymbol(rawName, '');
  if (!name) {
    // Mã ngắn không số (OCT, GT…); không lấy chuỗi CAD có khoảng trắng / _DAT_.
    if (rawName && rawName.length <= 16 && !/\s/.test(rawName) && !/_DAT_/i.test(rawName)) name = rawName;
  }
  if (!name) name = rawName;
  const area = areaM2FromProps(props);
  const plan = planMetricsFromProps(props);
  const pickLevel = level === 'qhc10' || meta.level === 'qhc'
    ? 'qhc10'
    : (level || (meta.level === 'qhc' ? 'qhc10' : (meta.level || 'qhpk')));
  return {
    layer,
    name,
    lotCode: name,
    mixLabel: shortLandUse(layer) || name,
    mixId: key || layer || name,
    mixColor: (style && style.color) || '#94a3b8',
    area,
    phase: props.ph === 'HT' || props.trang_thai === 'hien_trang' ? 'HT' : 'QH',
    // Tên hiển thị từ planCatalog; không ghi slug thô (qhc-trung-tam…).
    file: meta.name || '',
    pickLevel,
    plan,
    props,
    meta,
    key,
    style
  };
}

/** Thẻ một lô (Chỉ tiêu / Quy định). opts.plan / opts.dossierEntry ghi đè khi đã enrich. */
export function singleLotCardHtml(feat, plans = [], opts = {}) {
  const model = lotModelFromFeat(feat, plans);
  if (opts.plan) model.plan = opts.plan;
  if (opts.facilityName && !model.name) model.name = opts.facilityName;
  const ruleLabel = (schemeLotCodeRule(model.props || {}) || {}).label || '';
  const type = ruleLabel || lotBannerLandUse(model) || (model.style && model.style.label) || model.layer || 'Lô quy hoạch';
  // Cùng Leaflet landPopupHtml: chỉ ký hiệu lô (OHT.B-10), không chuỗi CAD/ten_lo dài.
  const code = lotSymbol(model.name || '', model.lotCode || '') || '';
  const tone = (model.style && model.style.color) || '#94a3b8';
  const swatch = tt16SwatchCss(model.key, 0.6) || `background:${tone};`;
  const levelEye = PICK_LEVEL_LABEL[model.pickLevel]
    || (model.meta.level === 'qhc' ? 'QHC' : String(model.meta.level || 'Quy hoạch').toUpperCase());
  const eyebrow = lotEyebrowLabel(code, levelEye);
  const areaQhc = model.pickLevel === 'qhc10' || model.pickLevel === 'qhc25'
    || model.pickLevel === 'qh756' || model.meta.level === 'qhc';
  const areaText = model.pickLevel === 'qhc25' && model.areaHa > 0
    ? formatPlanArea(model.areaHa, true, 'ha')
    : (model.area > 0 ? formatPlanArea(model.area, areaQhc) : '');
  const phaseHtml = model.pickLevel === 'qhc25'
    ? '<span class="lp-phase lp-phase-qh">Tổ chức không gian</span>'
    : (model.phase === 'HT'
      ? '<span class="lp-phase lp-phase-ht">Hiện trạng</span>'
      : '');
  const swatchEl = (model.pickLevel === 'qhc25' || model.pickLevel === 'qh756')
    ? `<i class="qhc-sw lp-swatch" style="background:${tone}"></i>`
    : `<i class="lp-swatch" style="${swatch}"></i>`;
  const banner = model.pickLevel === 'qhc25'
    ? landUseBannerHtml(type, swatchEl)
    : landUseBannerHtml(landUseWithSymbol(type, code), swatchEl);
  const tip = [code, model.layer, model.file].filter(Boolean).join(' · ');
  const eyeLabel = model.pickLevel === 'qhc25'
    ? 'Quy hoạch chung 1/25.000'
    : (model.pickLevel === 'qh756' ? 'QH756' : eyebrow);
  const descPlain = model.visionDesc ? sanitizeZoneDescText(model.visionDesc) : '';
  const descHtml = descPlain
    ? `<p class="qhc-pop-desc lp-meta">${escape(descPlain)}</p>`
    : '';

  // Parity Leaflet qhcVisionCardHtml: chỉ Diện tích | Phường, xã — không ô mật độ/tầng/hệ số «—».
  // QH756: chỉ diện tích (ha) + dải loại đất — không mật độ / tầng / hệ số.
  let metrics;
  let metaBlock = '';
  if (model.pickLevel === 'qhc25') {
    const ll = featLatLng(feat);
    let ward = '';
    try {
      if (ll) ward = wardNameAt(ll.lat, ll.lng) || '';
    } catch { ward = ''; }
    metrics = metricCellsHtml([
      { tone: 'area', icon: 'ruler', label: 'Diện tích', value: areaText || '—' },
      { tone: 'floors', icon: 'map', label: 'Phường, xã', value: ward || '—' }
    ]);
  } else if (model.pickLevel === 'qh756') {
    metrics = metricCellsHtml([
      { tone: 'area', icon: 'ruler', label: 'Diện tích', value: areaText || '—' }
    ]);
    metaBlock = `<div class="lp-meta lp-info">
        <div class="pp-row"><span class="pp-k">Lớp</span><span class="pp-v">${escape(model.file)}</span></div>
      </div>`;
  } else {
    metrics = metricGridHtml(areaText, model.plan);
    // Parity Leaflet landPopupHtml: không dòng «Lớp O-NO» / Đồ án (đã có #projectBrief).
    metaBlock = '';
  }

  const dossierEntry = opts.dossierEntry || null;
  const roadHtml = (model.pickLevel === 'qhc25' || model.pickLevel === 'qh756') ? '' : roadAccessHtml(opts.roadAccess);
  return {
    html: `<div class="pp land-popup land-popup-card maplibre-lot-card">
    <div class="pp-title lp-head" title="${escape(tip)}">
      <div class="lp-head-main">
        <div class="lp-eyebrow">
          <span class="lp-eyebrow-label">${escape(eyeLabel)}</span>
          ${phaseHtml}
        </div>
      </div>
    </div>
    ${landCardTabsHtml('chi-tieu')}
    <div class="lp-pane is-on" data-lp-pane="chi-tieu" role="tabpanel">
      ${metrics}
      ${banner}
      ${descHtml}
      ${metaBlock}
      ${roadHtml}
    </div>
    <div class="lp-pane" data-lp-pane="quy-dinh" role="tabpanel" hidden>
      ${regulationsPaneHtml(null)}
    </div>
  </div>`,
    model
  };
}

/** Thẻ tổng hợp chọn nhiều lô + % loại đất. */
export function multiLotCardHtml(lots, { pickLevel } = {}) {
  const rows = (lots || []).map((lot) => {
    const props = lot.props || {};
    const key = resolveLotKey(props) || (remapBakedTourismKey(props) ? '' : landPatternKey(props.l || props.loai_dat, props.n));
    const style = key && TT16_STYLES[key];
    const layerGoc = String(props.layer_goc || '').trim();
    const layer = (remapBakedTourismKey(props) && layerGoc)
      ? layerGoc
      : (props.loai_dat || props.l || layerGoc);
    const label = (schemeLotCodeRule(props) || {}).label || (schemeLotCodeRule(props) && style && style.label) || lotBannerLandUse({
      layer,
      name: props.n || props.ten_lo,
      mixLabel: layer
    }) || (style && style.label) || String(props.l || props.loai_dat || 'Đất khác');
    return {
      id: key || label,
      label,
      areaM2: Number(lot.areaM2) || areaM2FromProps(props),
      color: (style && style.color) || '#94a3b8'
    };
  });
  const summary = summarizeLotAreas(rows);
  const levelName = PICK_LEVEL_LABEL[pickLevel] || '';
  const n = summary.count || rows.length;
  const html = multiLandCardHtml(summary, {
    areaQhc: pickLevel === 'qhc10' || pickLevel === 'qhc25',
    eyebrow: levelName ? `${levelName} · Đã chọn ${n} lô` : `Đã chọn ${n} lô`,
    hint: levelName
      ? `Bấm thêm lô ${levelName} để chọn tiếp (Shift không bắt buộc khi đã chọn từ 2 lô); bấm lại để bỏ chọn.`
      : 'Bấm thêm lô cùng cấp để chọn tiếp; bấm lại để bỏ chọn.'
  });
  return { html, summary };
}

export function bindCardUi(host) {
  if (!host) return;
  bindLandCardTabs(host);
}

export { lotModelFromFeat, metaForFeat };
