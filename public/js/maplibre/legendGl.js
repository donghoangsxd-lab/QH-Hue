// Chú giải TT16 + Độ trong suốt trên #rpDock — cùng chuẩn font/cỡ với panel trục (ui-spec).

import {
  renderTt16Legend,
  setLotOpacity,
  LEGEND_SETS,
  QH756_SLIDER_DEFAULT
} from '../tt16Symbols.js';
import { getLevel, LEVEL_EVENT } from '../mapLevel.js';
import { lotFillOpacity } from './symbology.js';

/**
 * MapLibre: mặc định 0 — nền trắng dưới hoa văn trong suốt (chỉ nét).
 * Tô đặc lô vẫn LOT_FILL_FULL×LOT_SLIDER_DEFAULT khi slider=0 (symbology.lotFillOpacity).
 * QH756: mặc định 100% = tô đặc (không nhân LOT_FILL_FULL).
 */
export const LOT_WHITE_SLIDER_DEFAULT = 0;
/** QHC 1/25.000 (qhc25): mặc định 60% để lớp vector đủ rõ khi mở web. */
export const QHC25_SLIDER_DEFAULT = 0.6;

export function sliderDefaultRatio(level = getLevel()) {
  if (level === 'qh756') return QH756_SLIDER_DEFAULT;
  if (level === 'qhc25') return QHC25_SLIDER_DEFAULT;
  return LOT_WHITE_SLIDER_DEFAULT;
}

let paintInfoRef = null;

export function setLegendPaintInfo(paintInfo) {
  paintInfoRef = paintInfo;
}

function applyOpacityFromSlider() {
  const slider = document.getElementById('lotOpacity');
  const ratio = slider ? Number(slider.value) / 100 : LOT_WHITE_SLIDER_DEFAULT;
  setLotOpacity(ratio);
  const op = lotFillOpacity();
  paintInfoRef?.setOpacity?.(op);
  paintInfoRef?.resync?.();
}

export function initLegendGl() {
  const list = document.getElementById('parcelLegend');
  if (list && !list.querySelector('[data-legend-pane]') && typeof renderTt16Legend === 'function') {
    try {
      renderTt16Legend(list);
    } catch (err) {
      console.warn('[maplibre] renderTt16Legend', err);
    }
  }

  // Hiện bộ QHPK (trục B mặc định)
  document.querySelectorAll('#parcelLegend [data-legend-pane]').forEach((el) => {
    el.hidden = el.getAttribute('data-legend-pane') !== 'QHPK';
  });
  document.querySelectorAll('[data-legend-set]').forEach((btn) => {
    const on = btn.dataset.legendSet === 'QHPK';
    btn.classList.toggle('active', on);
    btn.setAttribute('aria-selected', String(on));
    btn.addEventListener('click', () => {
      const set = btn.dataset.legendSet;
      document.querySelectorAll('[data-legend-set]').forEach((b) => {
        const hit = b.dataset.legendSet === set;
        b.classList.toggle('active', hit);
        b.setAttribute('aria-selected', String(hit));
      });
      document.querySelectorAll('#parcelLegend [data-legend-pane]').forEach((el) => {
        el.hidden = el.getAttribute('data-legend-pane') !== set;
      });
    });
  });

  const dock = document.getElementById('rpDock');
  const btnLegend = document.getElementById('btnDockLegend');
  const btnBase = document.getElementById('btnDockBase');
  const btnEnv = document.getElementById('btnDockEnv');
  const folds = {
    legend: document.getElementById('legendFold'),
    base: document.getElementById('axisBaseFold'),
    env: document.getElementById('axisEnvFold')
  };

  const showFold = (which) => {
    if (dock) dock.classList.remove('is-collapsed');
    Object.entries(folds).forEach(([k, el]) => {
      if (!el) return;
      el.hidden = k !== which;
    });
    [btnLegend, btnBase, btnEnv].forEach((b) => {
      if (!b) return;
      const on = (b === btnLegend && which === 'legend')
        || (b === btnBase && which === 'base')
        || (b === btnEnv && which === 'env');
      b.classList.toggle('active', on);
      b.setAttribute('aria-selected', String(on));
    });
  };

  btnLegend?.addEventListener('click', () => showFold('legend'));
  btnBase?.addEventListener('click', () => showFold('base'));
  btnEnv?.addEventListener('click', () => showFold('env'));

  const slider = document.getElementById('lotOpacity');
  const out = document.getElementById('lotOpacityValue');
  if (slider) {
    const show = (v) => { if (out) out.textContent = `${v}%`; };
    // Mặc định MapLibre: 0% nền hoa văn trong suốt; cấp QH756 → 100% tô đặc.
    const boot = sliderDefaultRatio();
    setLotOpacity(boot);
    const pct = Math.round(boot * 100);
    slider.value = String(pct);
    show(pct);
    applyOpacityFromSlider();
    let raf = 0;
    slider.addEventListener('input', () => {
      show(Number(slider.value));
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        applyOpacityFromSlider();
      });
    });
    out?.addEventListener('click', () => {
      const def = sliderDefaultRatio();
      slider.value = String(Math.round(def * 100));
      show(slider.value);
      applyOpacityFromSlider();
    });
    // Đổi cấp: đặt lại mặc định của cấp mới (qhc25 60%, qh756 100%, QHPK/QHCT/QHC10 0%).
    // Trong cùng một cấp, giá trị người dùng kéo được giữ nguyên.
    document.addEventListener(LEVEL_EVENT, (e) => {
      const lv = e.detail?.level ?? getLevel();
      if (lv === e.detail?.prev) return;
      const pct = Math.round(sliderDefaultRatio(lv) * 100);
      slider.value = String(pct);
      show(pct);
      applyOpacityFromSlider();
    });
  }

  if (dock) {
    dock.hidden = false;
    dock.style.display = '';
  }
  showFold('legend');

  return { applyOpacityFromSlider, legendSets: LEGEND_SETS };
}
