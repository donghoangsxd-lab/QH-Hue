/**
 * Chọn feature trúng điểm: ưu tiên thu_tu_uu_tien cao nhất; bỏ bi_thay_the đang ẩn.
 */

/** Lô bị thay thế / ẩn bằng filter so sánh. */
export function isSupersededHidden(feat, { includeSuperseded = false } = {}) {
  if (includeSuperseded) return false;
  const v = feat?.properties?.bi_thay_the;
  return v === true || v === 1 || v === '1' || v === 'true' || v === 'TRUE';
}

/**
 * Điểm ưu tiên: thu_tu_uu_tien (schema §5) → fallback getPriority / scaleBase.
 * Số lớn hơn = ưu tiên hơn (QHCT > QHPK > QHC).
 */
export function featurePickScore(feat, {
  getPriority,
  plans
} = {}) {
  const props = feat?.properties || {};
  const raw = props.thu_tu_uu_tien ?? props.thuTuUuTien;
  const n = Number(raw);
  if (Number.isFinite(n)) return n;
  if (typeof getPriority === 'function') {
    const s = Number(getPriority(feat, plans));
    if (Number.isFinite(s)) return s;
  }
  return 0;
}

/** Dedup cùng promoteId / id giữa solid+pattern layers. */
export function featureStableId(feat) {
  if (feat?.id != null && feat.id !== '') return String(feat.id);
  const p = feat?.properties || {};
  if (p.id != null && p.id !== '') return String(p.id);
  if (p.i != null && p.i !== '') return String(p.i);
  const src = String(feat?.source || '');
  const layer = String(p.l || '');
  const name = String(p.n || '');
  return `${src}|${layer}|${name}`;
}

/**
 * Trong các feature trúng điểm: bỏ bi_thay_the ẩn, gộp id trùng, lấy ưu tiên cao nhất.
 */
export function pickTopFeature(features, opts = {}) {
  const list = Array.isArray(features) ? features : [];
  const visible = list.filter((f) => !isSupersededHidden(f, opts));
  if (!visible.length) return null;

  const byId = new Map();
  for (const f of visible) {
    const id = featureStableId(f);
    const score = featurePickScore(f, opts);
    const prev = byId.get(id);
    if (!prev || score > prev.score) byId.set(id, { f, score });
  }
  let best = null;
  for (const row of byId.values()) {
    if (!best || row.score > best.score) best = row;
  }
  return best?.f || null;
}

export function lotPickLevel(feat, plans = []) {
  const props = feat?.properties || {};
  const srcRaw = String(feat?.source || '');
  const layerId = String(feat?.layer?.id || '');
  if (srcRaw === 'axis-qh756-sdd' || /qh756-sdd/.test(layerId)) {
    return 'qh756';
  }
  if (srcRaw === 'axis-qhc25-vision' || /qhc25-vision/.test(layerId)) {
    return 'qhc25';
  }
  const cap = String(props.cap || props.pickLevel || '').toLowerCase();
  if (cap === 'qhct' || cap === 'qhpk' || cap === 'qh756') return cap;
  if (cap === 'qhc' || cap === 'qhc10' || cap === 'qhc_10000') return 'qhc10';
  if (cap === 'qhc25' || cap === 'qhc_25000') return 'qhc25';
  const src = srcRaw.replace(/^plan-/, '');
  const plan = plans.find((p) => p.slug === src || p.slug === props.s || p.slug === props.ma_do_an);
  if (plan?.level === 'qhct') return 'qhct';
  if (plan?.level === 'qhc') return 'qhc10';
  if (plan?.level === 'qh756') return 'qh756';
  if (/^qhct-/.test(src)) return 'qhct';
  if (/^qhc-/.test(src) || src === 'qhc_10000') return 'qhc10';
  return 'qhpk';
}

export const PICK_LEVEL_LABEL = {
  qhpk: 'QHPK',
  qhct: 'QHCT',
  qhc10: 'QHC 1/10.000',
  qhc25: 'QHC 1/25.000',
  qh756: 'QH756'
};
