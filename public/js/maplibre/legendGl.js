// Chú giải TT16 + Độ trong suốt trên #rpDock — cùng chuẩn font/cỡ với panel trục (ui-spec).

import {
  renderTt16Legend,
  setLotOpacity,
  LEGEND_SETS
} from '../tt16Symbols.js';
import { lotFillOpacity } from './symbology.js';

/**
 * MapLibre: mặc định 0 — nền trắng dưới hoa văn trong suốt (chỉ nét).
 * Tô đặc lô vẫn LOT_FILL_FULL×LOT_SLIDER_DEFAULT khi slider=0 (symbology.lotFillOpacity).
 */
export const LOT_WHITE_SLIDER_DEFAULT = 0;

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
    // Mặc định MapLibre: 0% nền hoa văn trong suốt (chỉ nét); tô đặc giữ LOT_SLIDER_DEFAULT qua lotFillOpacity().
    setLotOpacity(LOT_WHITE_SLIDER_DEFAULT);
    const pct = Math.round(LOT_WHITE_SLIDER_DEFAULT * 100);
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
      slider.value = String(Math.round(LOT_WHITE_SLIDER_DEFAULT * 100));
      show(slider.value);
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
