/**
 * Sửa loai_dat nướng sẵn trên lớp gộp MapLibre.
 * Chỉ đổi khi tile tin khóa DL/C-DL nhưng layer_goc (và tên lô) không phải đất du lịch.
 * Không remap mù mọi layer_goc: nhiều khóa đã nướng đúng dù landPatternKey hiện tại lệch.
 */
import {
  landPatternKey,
  landPatternKeyForScheme,
  isSchemeTitleLayer,
  TT16_STYLES
} from '../../public/js/tt16Symbols.js';

const BAKED_TOURISM = new Set(['DL', 'C-DL']);

export function remapMergedLotProps(props = {}) {
  const baked = String(props.loai_dat || '').trim();
  if (!BAKED_TOURISM.has(baked)) return { changed: false, props };
  const goc = String(props.layer_goc || '').trim();
  if (!goc) return { changed: false, props };
  const slug = String(props.ma_do_an || props.s || '');
  const ten = String(props.ten_lo || props.n || '');
  const key = landPatternKeyForScheme(slug, goc, ten) || landPatternKey(goc, ten) || '';
  if (key && TT16_STYLES[key] && !BAKED_TOURISM.has(key)) {
    return {
      changed: true,
      props: {
        ...props,
        loai_dat: key,
        loai_dat_known: true,
        loai_dat_source: 'layer_goc-remap'
      }
    };
  }
  if (!key && isSchemeTitleLayer(goc)) {
    return {
      changed: true,
      props: {
        ...props,
        loai_dat: 'UNKNOWN',
        loai_dat_known: false,
        loai_dat_source: 'scheme-title'
      }
    };
  }
  return { changed: false, props };
}

export function remapMergedLotFeatures(features = []) {
  let changed = 0;
  const groups = new Map();
  const out = features.map((f) => {
    const r = remapMergedLotProps(f.properties || {});
    if (!r.changed) return f;
    changed += 1;
    const goc = String(f.properties?.layer_goc || '');
    const slug = String(f.properties?.ma_do_an || '');
    const k = `${slug} || ${goc} || ${f.properties?.loai_dat} -> ${r.props.loai_dat}`;
    groups.set(k, (groups.get(k) || 0) + 1);
    return { ...f, properties: r.props };
  });
  return { features: out, changed, groups: [...groups.entries()].map(([k, n]) => ({ k, n })) };
}
