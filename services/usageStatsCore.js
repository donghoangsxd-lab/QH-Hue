'use strict';

// Gộp tín hiệu truy cập. Chỉ đếm, không lưu IP hay định danh người dùng.

const FEATURES = {
  'axis-hanhchinh': 'Trục A · Hành chính',
  'axis-quyhoach': 'Trục B · Quy hoạch',
  'axis-hatang': 'Trục C · Hạ tầng kỹ thuật',
  'axis-xahoi': 'Trục D · Hạ tầng xã hội',
  'axis-kientruc': 'Trục E · Kiến trúc',
  'axis-dautu': 'Trục F · Dự án đầu tư',
  'search-quick': 'Tìm nhanh',
  'search-layer': 'Tìm trong panel',
  'search-catalog': 'Tìm danh mục',
  lot: 'Bấm lô đất',
  scheme: 'Mở đồ án',
  'catalog-plan': 'Danh mục đồ án',
  'catalog-invest': 'Danh mục đầu tư',
  measure: 'Đo',
  print: 'Xuất bản đồ',
  split: 'Chia đôi màn hình',
  propose: 'Đề xuất',
  contribute: 'Tích hợp dữ liệu',
  sketch: 'Phác thảo',
  view3d: 'Xem 3D',
  legend: 'Chú giải',
  basemap: 'Lớp nền',
  env: 'Lớp môi trường',
  intro: 'Giới thiệu',
  'whats-new': 'Có gì mới'
};

const MAX_FEATURES_PER_FLUSH = 24;
const MAX_COUNT_PER_FEATURE = 20;
const MAX_KEYWORDS_PER_FLUSH = 8;
const MAX_KEYWORD_KEYS = 300;
const KEEP_DAYS = 90;

function emptyStats() {
  return { v: 1, opens: 0, days: {}, features: {}, keywords: {}, updatedAt: '' };
}

function foldKeyword(raw) {
  return String(raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'd')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function keywordOf(raw) {
  const label = String(raw || '').replace(/\s+/g, ' ').trim();
  if (label.length < 2 || label.length > 40) return null;
  if (/@|https?:\/\//i.test(label)) return null;
  const key = foldKeyword(label);
  if (key.length < 2 || key.length > 40) return null;
  if (!/[a-z0-9]/i.test(key)) return null;
  return { key, label };
}

function dayKey(at) {
  const d = at instanceof Date ? at : new Date(at || Date.now());
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(d);
}

function pruneDays(days, today) {
  const keys = Object.keys(days || {}).sort();
  const cut = keys.filter((k) => k <= today).slice(-KEEP_DAYS);
  const next = {};
  cut.forEach((k) => { next[k] = days[k]; });
  return next;
}

function pruneKeywords(keywords) {
  const entries = Object.entries(keywords || {});
  if (entries.length <= MAX_KEYWORD_KEYS) return keywords || {};
  entries.sort((a, b) => (b[1].n - a[1].n) || a[0].localeCompare(b[0]));
  const next = {};
  entries.slice(0, MAX_KEYWORD_KEYS).forEach(([k, v]) => { next[k] = v; });
  return next;
}

function normalizeDelta(body) {
  const src = body && typeof body === 'object' ? body : {};
  const opens = src.opens === 1 || src.opens === true ? 1 : 0;
  const features = {};
  const rawFeat = src.features && typeof src.features === 'object' ? src.features : {};
  Object.keys(rawFeat).slice(0, MAX_FEATURES_PER_FLUSH).forEach((id) => {
    if (!FEATURES[id]) return;
    const n = Math.floor(Number(rawFeat[id]));
    if (!Number.isFinite(n) || n < 1) return;
    features[id] = Math.min(MAX_COUNT_PER_FEATURE, n);
  });
  const keywords = [];
  const rawKeys = Array.isArray(src.keywords) ? src.keywords : [];
  rawKeys.slice(0, MAX_KEYWORDS_PER_FLUSH).forEach((item) => {
    const hit = keywordOf(item);
    if (hit) keywords.push(hit);
  });
  return { opens, features, keywords };
}

function applyDelta(stats, delta, at) {
  const next = {
    v: 1,
    opens: Number(stats && stats.opens) || 0,
    days: { ...(stats && stats.days) },
    features: { ...(stats && stats.features) },
    keywords: { ...(stats && stats.keywords) },
    updatedAt: ''
  };
  const today = dayKey(at);
  if (delta.opens) {
    next.opens += delta.opens;
    next.days[today] = (Number(next.days[today]) || 0) + delta.opens;
  }
  Object.keys(delta.features || {}).forEach((id) => {
    next.features[id] = (Number(next.features[id]) || 0) + delta.features[id];
  });
  (delta.keywords || []).forEach((item) => {
    const prev = next.keywords[item.key] || { n: 0, label: item.label };
    next.keywords[item.key] = { n: prev.n + 1, label: prev.label || item.label };
  });
  next.days = pruneDays(next.days, today);
  next.keywords = pruneKeywords(next.keywords);
  next.updatedAt = new Date(at || Date.now()).toISOString();
  return next;
}

function topN(map, n, labelOf) {
  return Object.keys(map || {})
    .map((id) => ({ id, label: labelOf(id, map[id]), n: Number(map[id] && (map[id].n != null ? map[id].n : map[id])) || 0 }))
    .filter((row) => row.n > 0)
    .sort((a, b) => b.n - a.n || a.label.localeCompare(b.label, 'vi'))
    .slice(0, n);
}

function monthOpens(days, today) {
  const prefix = String(today || '').slice(0, 7);
  return Object.keys(days || {}).reduce((sum, k) => (k.startsWith(prefix) ? sum + (Number(days[k]) || 0) : sum), 0);
}

function summarize(stats, at) {
  const today = dayKey(at);
  const days = (stats && stats.days) || {};
  return {
    opens: Number(stats && stats.opens) || 0,
    today: Number(days[today]) || 0,
    month: monthOpens(days, today),
    features: topN((stats && stats.features) || {}, 10, (id) => FEATURES[id] || id),
    keywords: topN((stats && stats.keywords) || {}, 10, (_id, row) => (row && row.label) || _id),
    updatedAt: (stats && stats.updatedAt) || ''
  };
}

module.exports = {
  FEATURES,
  emptyStats,
  foldKeyword,
  keywordOf,
  dayKey,
  normalizeDelta,
  applyDelta,
  summarize
};
