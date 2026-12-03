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

/**
 * Lát thửa cộng đủ diện tích thửa. Phần dưới MIX_NOISE_PCT gộp vào «ngoài».
 * % = diện tích / total, không chuẩn hóa lại trên các lát còn lại.
 * slices gồm các loại đất và (nếu có) lát key '__none'.
 */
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
