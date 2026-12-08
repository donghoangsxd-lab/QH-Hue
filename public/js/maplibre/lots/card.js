/**
 * HTML thẻ lô MapLibre — cùng lớp CSS panel (land-popup / lp-*) theo ui-spec.
 */

import {
  bindLandCardTabs,
  lotBannerLandUse,
  lotEyebrowLabel,
  landUseBannerHtml,
  landUseWithSymbol,
  metricGridHtml,
  landCardTabsHtml,
  regulationsPaneHtml,
  shortLandUse,
  summarizeLotAreas,
  multiLandCardHtml
} from '../../lotPopup.js';
import { TT16_STYLES, tt16SwatchCss, landPatternKey } from '../../tt16Symbols.js';
import { formatPlanArea, escapeHtml } from '../../utils.js';
import { resolveLotKey } from '../symbology.js';
import { areaM2FromProps, planMetricsFromProps } from './area.js';
import { PICK_LEVEL_LABEL } from './pick.js';

function escape(s) {
  if (typeof escapeHtml === 'function') return escapeHtml(s);
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function metaForFeat(feat, plans = []) {
  const props = feat?.properties || {};
  const slug = String(
    props.ma_do_an || props.s || String(feat?.source || '').replace(/^plan-/, '')
  );
  const plan = plans.find((p) => p.slug === slug) || {
    slug,
    name: props.ten_do_an || slug,
    level: props.cap || 'qhpk'
  };
  return plan;
}

function lotModelFromFeat(feat, plans = []) {
  const props = feat?.properties || {};
  const meta = metaForFeat(feat, plans);
  const key = resolveLotKey(props);
  const style = key && TT16_STYLES[key];
  const layer = String(props.loai_dat || props.l || '');
  const name = String(props.n || props.ky_hieu || '');
  const area = areaM2FromProps(props);
  const plan = planMetricsFromProps(props);
  return {
    layer,
    name,
    lotCode: name,
    mixLabel: shortLandUse(layer) || name,
    mixId: key || layer || name,
    mixColor: (style && style.color) || '#94a3b8',
    area,
    phase: props.ph === 'HT' || props.trang_thai === 'hien_trang' ? 'HT' : 'QH',
    file: meta.name || meta.slug || '',
    pickLevel: meta.level === 'qhc' ? 'qhc10' : (meta.level || 'qhpk'),
    plan,
    props,
    meta,
    key,
    style
  };
}

/** Thẻ một lô (Chỉ tiêu / Quy định). */
export function singleLotCardHtml(feat, plans = []) {
  const model = lotModelFromFeat(feat, plans);
  const type = lotBannerLandUse(model) || (model.style && model.style.label) || model.layer || 'Lô quy hoạch';
  const code = model.name || '';
  const tone = (model.style && model.style.color) || '#94a3b8';
  const swatch = tt16SwatchCss(model.key, 0.6) || `background:${tone};`;
  const levelEye = PICK_LEVEL_LABEL[model.pickLevel]
    || (model.meta.level === 'qhc' ? 'QHC' : String(model.meta.level || 'Quy hoạch').toUpperCase());
  const eyebrow = lotEyebrowLabel(code, levelEye);
  const areaQhc = model.pickLevel === 'qhc10' || model.pickLevel === 'qhc25' || model.meta.level === 'qhc';
  const areaText = model.area > 0 ? formatPlanArea(model.area, areaQhc) : '';
  const phaseHtml = model.phase === 'HT'
    ? '<span class="lp-phase lp-phase-ht">Hiện trạng</span>'
    : '';
  const swatchEl = `<i class="lp-swatch" style="${swatch}"></i>`;
  const banner = landUseBannerHtml(landUseWithSymbol(type, code), swatchEl);
  const metrics = metricGridHtml(areaText, model.plan);
  const tip = [code, model.layer, model.file].filter(Boolean).join(' · ');
  return {
    html: `<div class="pp land-popup land-popup-card maplibre-lot-card">
    <div class="pp-title lp-head" title="${escape(tip)}">
      <div class="lp-head-main">
        <div class="lp-eyebrow">
          <span class="lp-eyebrow-label">${escape(eyebrow)}</span>
          ${phaseHtml}
        </div>
      </div>
    </div>
    ${landCardTabsHtml('chi-tieu')}
    <div class="lp-pane is-on" data-lp-pane="chi-tieu" role="tabpanel">
      ${metrics}
      ${banner}
      <div class="lp-meta lp-info">
        <div class="pp-row"><span class="pp-k">Đồ án</span><span class="pp-v">${escape(model.file)}</span></div>
        <div class="pp-row"><span class="pp-k">Lớp</span><span class="pp-v">${escape(model.layer || '—')}</span></div>
      </div>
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
    const key = resolveLotKey(props) || landPatternKey(props.l || props.loai_dat, props.n);
    const style = key && TT16_STYLES[key];
    const label = lotBannerLandUse({
      layer: props.loai_dat || props.l,
      name: props.n,
      mixLabel: props.loai_dat || props.l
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
