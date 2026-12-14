// Popup STEP 1: tái dùng helper lotPopup (cùng thông tin lõi Leaflet land card).

import {
  lotBannerLandUse,
  lotEyebrowLabel,
  landUseBannerHtml,
  landUseWithSymbol,
  metricGridHtml,
  landCardTabsHtml,
  regulationsPaneHtml,
  shortLandUse
} from '../lotPopup.js';
import { TT16_STYLES, tt16SwatchCss } from '../tt16Symbols.js';
import { formatPlanArea } from '../utils.js';
import { resolveLotKey, schemeLotCodeRule } from './symbology.js';

function escapeHtml(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

const LEVEL_EYEBROW = {
  qhpk: 'QHPK',
  qhct: 'QHCT',
  qhc: 'QHC'
};

/** Dựng HTML popup từ props tile MVT (+ meta đồ án). */
export function protoLotPopupHtml(props, meta = {}) {
  const layer = String(props.l || '');
  const name = String(props.n || '');
  const key = resolveLotKey(props);
  const style = key && TT16_STYLES[key];
  const p = {
    layer,
    name,
    lotCode: name,
    mixLabel: shortLandUse(layer) || name,
    area: Number(props.area) || 0,
    phase: props.ph === 'HT' ? 'HT' : 'QH',
    file: meta.name || meta.slug || '',
    pickLevel: meta.level || 'qhpk',
    plan: null
  };
  const type = (schemeLotCodeRule(props) || {}).label || lotBannerLandUse(p) || (style && style.label) || layer || 'Lô quy hoạch';
  const code = name || '';
  const tone = (style && style.color) || '#94a3b8';
  const swatch = tt16SwatchCss(key, 0.6) || `background:${tone};`;
  const eyebrow = lotEyebrowLabel(code, LEVEL_EYEBROW[meta.level] || 'Quy hoạch');
  const areaM2 = Number(props.area) || 0;
  const areaText = areaM2 > 0 ? formatPlanArea(areaM2, meta.level === 'qhc') : '';
  const phase = p.phase === 'QH' ? '' : 'Hiện trạng';
  const phaseHtml = phase
    ? `<span class="lp-phase lp-phase-ht">${escapeHtml(phase)}</span>`
    : '';
  const swatchEl = `<i class="lp-swatch" style="${swatch}"></i>`;
  const banner = landUseBannerHtml(landUseWithSymbol(type, code), swatchEl);
  const metrics = metricGridHtml(areaText, null);
  const tip = [name, layer, meta.name].filter(Boolean).join(' · ');
  return `<div class="pp land-popup land-popup-card maplibre-proto-popup">
    <div class="pp-title lp-head" title="${escapeHtml(tip)}">
      <div class="lp-head-main">
        <div class="lp-eyebrow">
          <span class="lp-eyebrow-label">${escapeHtml(eyebrow)}</span>
          ${phaseHtml}
        </div>
      </div>
    </div>
    ${landCardTabsHtml('chi-tieu')}
    <div class="lp-pane is-on" data-lp-pane="chi-tieu" role="tabpanel">
      ${metrics}
      ${banner}
      <div class="lp-meta lp-info">
        <div class="pp-row"><span class="pp-k">Đồ án</span><span class="pp-v">${escapeHtml(meta.name || meta.slug || '')}</span></div>
        <div class="pp-row"><span class="pp-k">Lớp</span><span class="pp-v">${escapeHtml(layer || '—')}</span></div>
      </div>
    </div>
    <div class="lp-pane" data-lp-pane="quy-dinh" role="tabpanel" hidden>
      ${regulationsPaneHtml(null)}
    </div>
  </div>`;
}
