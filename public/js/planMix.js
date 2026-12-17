// Lát dưới 1% diện tích thửa là lệch ranh giữa địa chính và lô quy hoạch, không hiện trên biểu đồ và chú giải chính.
// Phần còn lại chuẩn hóa lại cho đủ 100%. rawPct giữ tỷ lệ đo gốc cho tooltip.
export const MIX_NOISE_PCT = 1;

export function presentLandMix(slices) {
  const list = [];
  for (const s of slices || []) {
    const area = Number(s && s.area);
    const pct = Number(s && s.pct);
    if (!(area > 0) || !Number.isFinite(pct)) continue;
    list.push({ ...s, area, pct });
  }
  const kept = list.filter(s => s.pct >= MIX_NOISE_PCT);
  const use = kept.length ? kept : list;
  const sum = use.reduce((n, s) => n + s.area, 0);
  return use.map(s => ({
    ...s,
    rawPct: s.pct,
    pct: sum > 0 ? (s.area / sum) * 100 : 0
  }));
}

/** Gộp các mảnh cùng loại đất (cùng nhãn). Tên riêng khác nhãn không tách thành loại mới. */
export function sumLandUses(parts) {
  const by = new Map();
  for (const p of parts || []) {
    const label = String(p?.label || p?.name || 'Đất khác');
    const area = Number(p?.area);
    if (!(area > 0)) continue;
    let row = by.get(label);
    if (!row) {
      row = { label, area: 0, color: p.color || '#94a3b8', key: p.key || '', lots: [] };
      by.set(label, row);
    }
    row.area += area;
    row.lots.push(p);
    if (p.color) row.color = p.color;
    if (p.key) row.key = p.key;
  }
  return [...by.values()].sort((a, b) => b.area - a.area || a.label.localeCompare(b.label, 'vi'));
}

/** Tên đầy đủ khi rê: nhãn loại đất, kèm tên riêng nếu khác nhãn. */
export function landUseHint(label, names) {
  const base = String(label || '');
  const extra = [];
  for (const n of names || []) {
    const t = String(n || '').trim();
    if (t && t !== base && !extra.includes(t)) extra.push(t);
  }
  return extra.length ? `${base} — ${extra.join(', ')}` : base;
}

/**
 * Lát thửa cộng đủ diện tích hình. Phần dưới MIX_NOISE_PCT gộp vào «ngoài».
 * % = diện tích / total, không chuẩn hóa lại trên các lát còn lại.
 */
export function parcelMixSlices(parts, total, noneArea, noneLabel, noneColor = '#475569', opts = {}) {
  const area = Number(total) || 0;
  const slices = sumLandUses(parts).map((g) => ({
    key: g.label,
    label: g.label,
    color: g.color,
    pattern: g.key || '',
    area: g.area,
    pct: area > 0 ? (g.area / area) * 100 : 0,
    lots: g.lots
  }));
  const rest = Number(noneArea) || 0;
  if (rest > 0) {
    slices.push({
      key: '__none',
      label: noneLabel || 'Ngoài',
      color: noneColor,
      pattern: '',
      area: rest,
      pct: area > 0 ? (rest / area) * 100 : 0,
      lots: []
    });
  }
  // Vùng đo giữ mọi loại đất nhìn thấy, kể cả dải nhỏ hơn 1% (đường, mẩu lô). Thửa vẫn gộp lệch ranh.
  if (opts && opts.absorbSmall) return absorbSmallIntoLargest(slices, area);
  if (opts && opts.keepSmall) return slices;
  return balanceParcelMix(slices, area, noneLabel);
}

export function balanceParcelMix(slices, total, noneLabel) {
  const area = Number(total);
  const zones = [];
  let none = null;
  for (const s of slices || []) {
    const a = Number(s && s.area);
    if (!(a > 0)) continue;
    if (s.key === '__none') {
      none = { ...s, area: (none ? none.area : 0) + a };
      continue;
    }
    zones.push({ ...s, area: a });
  }
  const share = (a) => (area > 0 ? (a / area) * 100 : 0);
  const big = area > 0 ? zones.filter((s) => share(s.area) >= MIX_NOISE_PCT) : zones;
  const kept = big.length ? big : zones;
  const keptSet = new Set(kept);
  let dust = none ? none.area : 0;
  for (const s of zones) if (!keptSet.has(s)) dust += s.area;
  const out = kept.map((s) => {
    const pct = share(s.area);
    return { ...s, pct, rawPct: pct };
  });
  if (dust > 0) {
    const pct = share(dust);
    out.push({
      ...(none || {}),
      key: '__none',
      label: none?.label || noneLabel || 'Ngoài',
      color: none?.color || '#475569',
      pattern: '',
      area: dust,
      pct,
      rawPct: pct,
      lots: null
    });
  }
  return out;
}

/**
 * Vùng đo / phác thảo: nhóm loại đất (kể cả phần «Đất khác» ngoài lô) dưới MIX_NOISE_PCT diện tích vùng đo
 * là sai số đo / cắt hình → bỏ nhóm đó và cộng diện tích vào loại đất lớn nhất.
 * Diện tích các nhóm còn lại cộng đủ total, % = diện tích / total (cộng đủ 100%).
 * Mọi nhóm đều dưới ngưỡng thì giữ nguyên. Lô của nhóm bị bỏ chuyển vào danh sách lô của nhóm lớn nhất
 * để không mất lô thật khi xổ nhóm.
 */
export function absorbSmallIntoLargest(slices, total) {
  const area = Number(total) || 0;
  const list = [];
  for (const s of slices || []) {
    const a = Number(s && s.area);
    if (!(a > 0)) continue;
    list.push({ ...s, area: a });
  }
  const share = (a) => (area > 0 ? (a / area) * 100 : 0);
  const withPct = (arr) => arr.map((s) => { const pct = share(s.area); return { ...s, pct, rawPct: pct }; });
  if (!(area > 0) || !list.length) return withPct(list);
  const small = list.filter((s) => share(s.area) < MIX_NOISE_PCT);
  const kept = list.filter((s) => share(s.area) >= MIX_NOISE_PCT);
  if (!small.length || !kept.length) return withPct(list);
  // Ưu tiên cộng vào loại đất thật; chỉ cộng vào «Đất khác» khi không còn loại đất nào đạt ngưỡng.
  const pool = kept.filter((s) => s.key !== '__none');
  const cands = pool.length ? pool : kept;
  let big = cands[0];
  for (const s of cands) if (s.area > big.area) big = s;
  const addArea = small.reduce((n, s) => n + s.area, 0);
  const movedLots = small.flatMap((s) => (Array.isArray(s.lots) ? s.lots : []));
  const out = kept.map((s) => {
    if (s !== big) return s;
    const lots = Array.isArray(s.lots) || movedLots.length ? [...(Array.isArray(s.lots) ? s.lots : []), ...movedLots] : s.lots;
    return { ...s, area: s.area + addArea, lots, absorbed: addArea };
  });
  return withPct(out).sort((a, b) => b.area - a.area);
}

/** Diện tích phần ngoài lô quy hoạch còn hiện sau khi gộp (0 nếu đã cộng vào loại đất lớn nhất). */
export function shownNoneArea(slices) {
  const none = (slices || []).find((s) => s && s.key === '__none');
  return none ? Number(none.area) || 0 : 0;
}
