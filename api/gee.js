const axios = require('axios');
const crypto = require('crypto');
const zlib = require('zlib');
const constants = require('../config/constants');
const { initGEE, getGeeContext, ensureNha, eeEvaluate, applyPopEdits, getPopEditsVersion, startPopBake, getTaskState, loadNha, startPopNhaTask, listRecentTasks, cancelGeeTask, popNhaAssets, setActivePopTable, setActivePopImage, POP_SCALE_M, POP_NHA_ASSET, POP_NHA_TABLE } = require('../services/geeService');
const { popNhaStatusText } = require('../services/popNhaStatus');
const popWatch = require('../services/popNhaWatch');
const { getRawDataList, getCadParcels, getInvestCalls, getInvestEdits, forgetTextFile, getDrainage, getBasins, getDrainArrows, getHillshade, invalidateCache, getDataVersion } = require('../services/gcsService');
const gcsWrite = require('../services/gcsWrite');
const {
  requireAdmin, requireAnyAdmin, requireAxisAdmin, httpError, verifyGoogleIdToken, readBearerToken,
  isAdminEmail, canAdminAxis, axesOf, assertChoKindAccess, axisForChoKind
} = require('../services/authService');
const choDuyet = require('../services/choDuyetStore');
const investBoundPending = require('../services/investBoundPending');
const { stageSpec, applyPublication } = require('../services/reviewPublish');
const { limitPublicGet, geeLimitOpts } = require('../services/getRate');
const usageStats = require('../services/usageStatsStore');
const usageCore = require('../services/usageStatsCore');
const roads = require('../services/roadsService');
const popEdits = require('../services/popEditsService');
const sat = require('../services/satService');
const satTiles = require('../services/satTileCache');
const tree = require('../services/treePriority');
const projects = require('../services/projectStore');
const soTayDccbLink = require('../services/soTayDccbLink');
const pdfLimits = require('../services/pdfLimits');
const statsStore = require('../services/statsStore');
const osmOpen = require('../services/osmOpen');
const osmSports = require('../services/osmSports');
const fs = require('fs');
const path = require('path');
const parcelInfra = require('../services/parcelInfraInventory');
const noxh = require('../services/noxh');
const qhHienTrang = require('../services/qhHienTrang');
const bldgFloors = require('../services/bldgFloors');
const bldgAdditions = require('../services/bldgAdditions');

let cachedWardStats = null;
let cachedWardStatsPop = '';
let cachedWardStatsPeople = false;
let lastWardStatsFetch = 0;
let cachedWardStatsTtl = 0;
// Cloud Run cắt request ở 60 s tính cả khởi động nguội trước khi vào handler: đếm pixel độ phủ dừng ở mốc BUDGET,
// ước lượng dừng ở mốc DEADLINE, watchdog trả 503 sau DEADLINE + 2 s
const WARD_STATS_BUDGET_MS = 30000;
const WARD_STATS_DEADLINE_MS = 38000;
const WARD_STATS_ESTIMATE_TTL = 3 * 60 * 1000;
// Ứng viên chưa có số đếm đã lưu: getWardStats đếm ngay tối đa INLINE (sửa lẻ tẻ), phần còn lại (đổi dữ liệu hàng loạt)
// trả ước lượng + danh sách phường countPending để client đếm nền từng phường qua countWardCandidates, mỗi lượt tối đa BATCH
const WARD_STATS_INLINE_COUNT = 800;
const WARD_COUNT_BATCH = 1500;
// Bảng phường chỉ hiện 2 gợi ý ưu tiên của khu đất CSD với các trường này; chi tiết đầy đủ + loại không đủ diện tích
// tối thiểu xem ở popup khu đất (analyzeCSD)
const CSD_ROW_FIELDS = ['code', 'label', 'status', 'basis', 'currentScalePct', 'scaleAddPct', 'coverageAddPct',
  'coverageMethod', 'capacityLimited', 'capacity', 'quota', 'note'];
const pickFields = (obj, keys) => keys.reduce((o, k) => {
  if (obj[k] !== undefined) o[k] = obj[k];
  return o;
}, {});
let cachedWardStatsVersion = -1;
let cachedCityNetwork = null;
let cachedCountPending = [];
/** Độ phủ đã tính: { "HT:<phường>" | "QH:<phường>": { sig, ratios, Avg_Coverage_Score } } — chỉ dùng lại khi chữ ký dữ liệu khớp */
let cachedCoverageByWard = {};
// Tăng khi đổi cách tính độ phủ để mọi cache cũ (server + trình duyệt) tự hết hiệu lực
const COVERAGE_ALGO_VERSION = 3;

const isApprovedStatus = (status) => constants.isApprovedStatus(status);
const CODES = constants.CODES_TO_CHECK;
const clamp = (v, min, max) => Math.min(max, Math.max(min, v));
const round1 = (v) => Number(v.toFixed(1));

async function calculateNetworkIsochrone16(lat, lng, banKinh) {
  const R = parseFloat(banKinh) || 500;
  const reachRatio = constants.ISOCHRONE_CONFIG?.REACH_RATIO || 0.9;
  const sampleAngles = 16;
  const maxReachKm = (R * reachRatio) / 1000;
  const angleStep = 360 / sampleAngles;
  
  const angles = Array.from({ length: sampleAngles }, (_, i) => i * angleStep);

  try {
    const distancePromises = angles.map(async (angle) => {
      const rad = (angle * Math.PI) / 180;
      const destLat = lat + (maxReachKm / 111) * Math.cos(rad);
      const destLng = lng + (maxReachKm / (111 * Math.cos(lat * Math.PI / 180))) * Math.sin(rad);
      
      try {
        const osrmUrl = `https://router.project-osrm.org/route/v1/driving/${lng},${lat};${destLng},${destLat}?overview=false`;
        const res = await axios.get(osrmUrl, { timeout: 1200 });
        
        if (res.data && res.data.routes && res.data.routes[0]) {
          const route = res.data.routes[0];
          if (route.distance > R * 1.3) return maxReachKm * 0.4;
          return Math.min(maxReachKm, (route.distance / 1000));
        }
      } catch (e) {}
      
      return maxReachKm * 0.45;
    });

    const rawDistances = await Promise.all(distancePromises);

    const smoothedDistances = [];
    const n = rawDistances.length;
    for (let i = 0; i < n; i++) {
      const prev = rawDistances[(i - 1 + n) % n];
      const curr = rawDistances[i];
      const next = rawDistances[(i + 1 + n) % n];
      smoothedDistances.push((prev + curr * 2 + next) / 4);
    }

    const polygonCoordinates = [];
    angles.forEach((angle, idx) => {
      const rad = (angle * Math.PI) / 180;
      const distKm = smoothedDistances[idx];
      
      const pLat = lat + (distKm / 111) * Math.cos(rad);
      const pLng = lng + (distKm / (111 * Math.cos(lat * Math.PI / 180))) * Math.sin(rad);
      polygonCoordinates.push([pLng, pLat]);
    });

    if (polygonCoordinates.length > 0) {
      polygonCoordinates.push(polygonCoordinates[0]);
    }

    return {
      type: 'Polygon',
      coordinates: [polygonCoordinates]
    };
  } catch (err) {
    const fallbackCoords = [];
    for (let i = 0; i < sampleAngles; i++) {
      const angle = (i * 360) / sampleAngles;
      const rad = (angle * Math.PI) / 180;
      fallbackCoords.push([
        lng + (maxReachKm / (111 * Math.cos(lat * Math.PI / 180))) * Math.sin(rad),
        lat + (maxReachKm / 111) * Math.cos(rad)
      ]);
    }
    fallbackCoords.push(fallbackCoords[0]);
    return { type: 'Polygon', coordinates: [fallbackCoords] };
  }
}

// ============================ KIỂM TRA ĐẦU VÀO / BẢO MẬT ============================

function readJsonBody(req) {
  let body = req.body || {};
  if (typeof body === 'string') {
    try { body = JSON.parse(body); } catch (e) { body = {}; }
  }
  return body && typeof body === 'object' ? body : {};
}

/** Đích gắn hồ sơ: lớp tĩnh (layer / slug lop-*) hoặc tên đồ án. Query dự phòng khi thân JSON lỗi parse. */
function resolveProjectTarget(body = {}, query = {}) {
  let layer = String(body.layer || query.layer || '').trim().slice(0, 40);
  if (!layer) {
    const slug = String(body.slug || query.slug || '').trim();
    if (slug.startsWith('lop-')) layer = slug.slice(4).slice(0, 40);
  }
  const tenQH = layer ? '' : sanitizeSheetText(body.tenQH || query.tenQH, 120);
  return { layer, tenQH };
}

function jsonBodyOrQueryError(body, layer, tenQH) {
  if (body && body.__jsonParseError) {
    if (layer || tenQH) return null;
    return 'Thân JSON PDF không đọc được (file quá lớn hoặc hỏng). Thử file ≤ 8 MB hoặc gửi lại.';
  }
  return null;
}

function stagedTokenOf(body) {
  const token = String((body && body.staged) || '');
  return /^[a-f0-9]{32}$/.test(token) ? token : '';
}

function sendInlinePdfError(res, err) {
  return res.status(err.status || 400).json({ error: true, message: err.message || 'File PDF không hợp lệ.' });
}

const INVEST_EDITS_NAME = 'invest_edits.json';
const CTPTNO_EDITS_NAME = 'ctptno_edits.json';
const INVEST_EDIT_MAX = 400;

function cleanInvestText(value, max) {
  return String(value ?? '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').trim().slice(0, max);
}

function investProjectName(row) {
  if (!row || typeof row !== 'object') return '';
  const key = Object.keys(row).find(k => /tên dự án/i.test(k));
  return key ? String(row[key] || '').replace(/\s+/g, ' ').trim() : '';
}

function parseInvestFields(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const out = {};
  Object.keys(raw).slice(0, 42).forEach(k => {
    const key = cleanInvestText(k, 80);
    if (!key) return;
    // _quyMo / _quyMoUnit: chỉ tiêu quy mô Admin (trục F); các khóa _ khác vẫn bỏ.
    if (key.startsWith('_') && key !== '_quyMo' && key !== '_quyMoUnit') return;
    const val = cleanInvestText(raw[k], 2000);
    if (key === '_quyMo' || key === '_quyMoUnit') {
      out[key] = val || '';
      return;
    }
    if (val) out[key] = val;
  });
  return investProjectName(out) ? out : null;
}

function parseInvestCalls(text) {
  if (!text) return null;
  try {
    const data = JSON.parse(text);
    return data && Array.isArray(data.rows) ? data : null;
  } catch (e) {
    return null;
  }
}

const INVEST_GROUP_IDS = new Set([
  'sangon', 'dulich', 'thuongmai', 'khu_cn', 'cum_cn', 'cnc', 'nangluong',
  'khu_dt', 'kdc_nt', 'noxh', 'chungcu_tm', 'nongnghiep',
  'yte', 'vanhoa', 'giaoduc', 'giaothong', 'congvien', 'htkt_khac',
  'khac', 'dangnghien'
]);
const INVEST_GROUP_LEGACY = {
  dvtm: 'thuongmai',
  'dvtm-khac': 'thuongmai',
  xang: 'thuongmai',
  khachsan: 'dulich',
  congnghiep: 'khu_cn',
  khudothi: 'khu_dt',
  chungcu: 'chungcu_tm',
  benxe: 'giaothong',
  baido: 'giaothong'
};

function cleanInvestGroupId(value) {
  const id = cleanInvestText(value, 40);
  const mapped = INVEST_GROUP_LEGACY[id] || id;
  return INVEST_GROUP_IDS.has(mapped) ? mapped : '';
}

function cleanInvestGeometry(raw) {
  if (raw === null) return null;
  if (!raw || typeof raw !== 'object') return undefined;
  const type = raw.type;
  if (type !== 'Polygon' && type !== 'MultiPolygon') return undefined;
  const text = JSON.stringify(raw);
  if (text.length > 800000) return undefined;
  try {
    return JSON.parse(text);
  } catch (e) {
    return undefined;
  }
}

function parseInvestStore(text) {
  if (!text) return { items: [], groups: [] };
  try {
    const data = JSON.parse(text);
    const list = data && Array.isArray(data.items) ? data.items : [];
    const items = [];
    list.forEach(it => {
      if (items.length >= INVEST_EDIT_MAX) return;
      if (!it || !it.key || !it.fields || typeof it.fields !== 'object') return;
      const row = {
        key: cleanInvestText(it.key, 200),
        match: cleanInvestText(it.match, 200),
        fields: it.fields
      };
      const groupId = cleanInvestGroupId(it.groupId);
      if (groupId) row.groupId = groupId;
      const geometry = cleanInvestGeometry(it.geometry);
      if (geometry) row.geometry = geometry;
      if (it.geometry === null) row.geometry = null;
      items.push(row);
    });
    const groups = [];
    (data && Array.isArray(data.groups) ? data.groups : []).forEach(g => {
      if (groups.length >= 200) return;
      const keys = [];
      const seen = new Set();
      (Array.isArray(g && g.keys) ? g.keys : []).forEach(k => {
        const key = cleanInvestText(k, 400);
        if (!key || seen.has(key) || keys.length >= 40) return;
        seen.add(key);
        keys.push(key);
      });
      if (keys.length < 2) return;
      groups.push({ id: cleanInvestText(g.id, 40) || ('g' + groups.length), keys });
    });
    return { items, groups };
  } catch (e) {
    return { items: [], groups: [] };
  }
}

function investStoreText(items, groups) {
  return JSON.stringify({ v: 1, saved: Date.now(), items, groups });
}

async function writeInvestEdit({ key, match, fields, groupId, geometry }) {
  const store = parseInvestStore((await getInvestEdits())?.text);
  const current = store.items.filter(it => it.key !== key);
  const row = { key, match: match || '', fields };
  if (groupId) row.groupId = groupId;
  if (geometry) row.geometry = geometry;
  current.push(row);
  if (current.length > INVEST_EDIT_MAX) {
    const err = new Error('Quá nhiều dự án đã sửa');
    err.status = 413;
    throw err;
  }
  const text = investStoreText(current, store.groups);
  if (text.length > 1200000) {
    const err = new Error('Bản hiệu chỉnh quá lớn');
    err.status = 413;
    throw err;
  }
  await gcsWrite.putJson(INVEST_EDITS_NAME, text);
  forgetTextFile(constants.INVEST_EDITS_URL);
  return { groupId: groupId || '', hasGeometry: !!geometry };
}

function parseCtptnoStore(text) {
  try {
    const data = JSON.parse(text || '{}');
    const items = [];
    (Array.isArray(data.items) ? data.items : []).forEach(it => {
      if (!it || !it.key || items.length >= 300) return;
      const row = { key: cleanInvestText(it.key, 180) };
      if (it.link && it.link.name) {
        row.link = {
          source: cleanInvestText(it.link.source, 40),
          id: cleanInvestText(it.link.id, 200),
          name: cleanInvestText(it.link.name, 200)
        };
      }
      if (it.geometry) {
        const geometry = cleanInvestGeometry(it.geometry);
        if (geometry) row.geometry = geometry;
      }
      if (row.key && (row.link || row.geometry)) items.push(row);
    });
    return { items };
  } catch (e) {
    return { items: [] };
  }
}

async function writeCtptnoEdit({ key, link, geometry }) {
  // Cùng cách invest_edits: một JSON trên bucket, ghi khi admin lưu, không đọc mỗi request bản đồ.
  let raw = {};
  try {
    const got = await gcsWrite.readJson(CTPTNO_EDITS_NAME);
    raw = got && got.data ? got.data : {};
  } catch (e) { raw = {}; }
  const store = parseCtptnoStore(typeof raw === 'string' ? raw : JSON.stringify(raw || {}));
  const items = store.items.filter(it => it.key !== key);
  const row = { key };
  if (link && link.name) row.link = link;
  if (geometry) row.geometry = geometry;
  if (row.link || row.geometry) items.push(row);
  const text = JSON.stringify({ v: 1, saved: Date.now(), items });
  if (text.length > 1200000) {
    const err = new Error('Bản vị trí CTPTNO quá lớn');
    err.status = 413;
    throw err;
  }
  await gcsWrite.putJson(CTPTNO_EDITS_NAME, text);
  return { hasGeometry: !!geometry, hasLink: !!row.link };
}

async function publishInvestFromStage(obj) {
  const key = cleanInvestText(obj && obj.tenQH, 200) || 'Đề xuất chưa đặt tên';
  const packet = { ...(obj && obj.fields && typeof obj.fields === 'object' ? obj.fields : {}) };
  if (!investProjectName(packet)) packet['Tên dự án'] = key;
  const fields = parseInvestFields(packet) || { 'Tên dự án': key };
  const groupId = cleanInvestGroupId(obj && obj.groupId);
  const geometry = obj && obj.geometry ? cleanInvestGeometry(obj.geometry) : undefined;
  if (obj && obj.geometry && !geometry) {
    const err = new Error('Ranh chỉ nhận Polygon hoặc MultiPolygon');
    err.status = 400;
    throw err;
  }
  await writeInvestEdit({ key, match: key, fields, groupId, geometry });
}

function applyInvestEdits(base, items) {
  const data = base ? JSON.parse(JSON.stringify(base)) : { headers: [], rows: [] };
  if (!Array.isArray(data.rows)) data.rows = [];
  if (!Array.isArray(data.headers)) data.headers = [];
  const boundaries = [];
  items.forEach(it => {
    const key = it.key;
    const match = it.match || '';
    let row = data.rows.find(r => r && r._alias === key);
    if (!row && match) row = data.rows.find(r => investProjectName(r) === match);
    if (!row && !match) row = data.rows.find(r => investProjectName(r) === key);
    if (!row) {
      row = {};
      data.rows.push(row);
    }
    const map = row._map;
    Object.keys(row).forEach(k => { if (!String(k).startsWith('_')) delete row[k]; });
    Object.assign(row, it.fields);
    row._alias = key;
    if (map) row._map = map;
    if (it.groupId) row._groupId = it.groupId;
    Object.keys(it.fields).forEach(k => { if (!data.headers.includes(k)) data.headers.push(k); });
    if (it.geometry) boundaries.push({ key, match, geometry: it.geometry });
  });
  data.boundaries = boundaries;
  return data;
}

// Thân JSON nén gzip (client gửi gz=1, Content-Type octet-stream → req.body dạng Buffer); trần giải nén chặn file nén bất thường
const GZIP_BODY_MAX_BYTES = 8 * 1024 * 1024;
function readGzipJsonBody(req) {
  if (!Buffer.isBuffer(req.body)) return readJsonBody(req);
  try {
    const body = JSON.parse(zlib.gunzipSync(req.body, { maxOutputLength: GZIP_BODY_MAX_BYTES }).toString('utf8'));
    return body && typeof body === 'object' ? body : {};
  } catch (e) {
    return {};
  }
}

function isAllowedOrigin(req) {
  const origin = req.headers.origin;
  if (!origin) return true;
  if (constants.ALLOWED_ORIGINS.includes(origin)) return true;
  try { return new URL(origin).host === req.headers.host; } catch (e) { return false; }
}

// Đọc dữ liệu công khai cho mọi nguồn; thao tác ghi / POST chỉ nhận từ webapp (danh sách ALLOWED_ORIGINS)
// Vary: Origin cả khi trả '*': danh sách công trình được CDN / trình duyệt giữ cache, thiếu Vary thì bản của nguồn này bị trả cho nguồn khác
function applyCors(req, res) {
  const origin = req.headers.origin;
  res.setHeader('Vary', 'Origin');
  if (origin && isAllowedOrigin(req)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    res.setHeader('Access-Control-Max-Age', '600');
  } else if (req.method === 'GET') {
    res.setHeader('Access-Control-Allow-Origin', '*');
  }
}

function requirePostFromApp(req) {
  if (req.method !== 'POST') throw httpError(405, 'Phương thức không hợp lệ');
  if (!isAllowedOrigin(req)) throw httpError(403, 'Nguồn gửi yêu cầu không được phép');
}

function checkRate(store, req, max, windowMs, message) {
  const ip = String(req.headers['x-forwarded-for'] || (req.socket && req.socket.remoteAddress) || 'unknown').split(',')[0].trim();
  const now = Date.now();
  const hits = (store.get(ip) || []).filter(t => now - t < windowMs);
  if (hits.length >= max) throw httpError(429, message);
  hits.push(now);
  if (store.size > 5000) store.clear();
  store.set(ip, hits);
}

const addPointHits = new Map();
function checkAddPointRate(req) {
  checkRate(addPointHits, req, 10, 10 * 60 * 1000, 'Gửi quá nhiều đề xuất, vui lòng thử lại sau ít phút');
}

const urbanEntryHits = new Map();
function checkUrbanEntryRate(req) {
  checkRate(urbanEntryHits, req, 20, 10 * 60 * 1000, 'Gửi chỉ tiêu quá nhiều, vui lòng thử lại sau ít phút');
}
const kienTrucPdfHits = new Map();
function checkKienTrucPdfRate(req) {
  checkRate(kienTrucPdfHits, req, 8, 60 * 60 * 1000, 'Mỗi máy chỉ ghi được 8 quy chế mỗi giờ');
}
const ctPhapHits = new Map();
function checkCtPhapRate(req) {
  checkRate(ctPhapHits, req, 90, 60 * 60 * 1000, 'Mỗi máy chỉ ghi được 90 ảnh hoặc PDF công trình mỗi giờ');
}
const pendingPdfHits = new Map();
function checkPendingPdfRate(req) {
  checkRate(pendingPdfHits, req, 8, 60 * 60 * 1000, 'Mỗi máy chỉ gửi được 8 file PDF chờ duyệt mỗi giờ');
}
const usageHits = new Map();
function checkUsageRate(req) {
  checkRate(usageHits, req, 8, 10 * 60 * 1000, 'Gửi thống kê quá nhiều, vui lòng thử lại sau ít phút');
}
const URBAN_UNIT_RE = /^(tp:TP|dothi:[a-z0-9]+(?:-[a-z0-9]+)*|xa:[a-z0-9]+(?:-[a-z0-9]+)*)$/;
const URBAN_FIELDS = new Set([
  'danSo', 'danSoTamTru', 'dienTich', 'thangCapNhat', 'loaiPhuong', 'xaDatChuan', 'loaiDoThi', 'hienTrangDoThi',
  'matDoDuong', 'ldPhiNong', 'nuocSach', 'matDoCong', 'xlnt', 'ctr',
  'nghiaTrang', 'giuongBenh', 'khongGianXanh', 'vaiTro', 'trungTam', 'dauMoiGt', 'quyCheKt',
  'i01', 'i02', 'i03', 'i04', 'i05', 'i06', 'i11', 'i13', 'i14', 'i15'
]);
function httpsLink(raw) {
  const s = sanitizeSheetText(raw, 300);
  return /^https:\/\//i.test(s) ? s : '';
}

async function entryActor(req) {
  const user = await verifyGoogleIdToken(readBearerToken(req));
  const full = isAdminEmail(user.email);
  return {
    email: user.email,
    name: user.name,
    exp: user.exp,
    admin: full,
    axes: full ? [] : axesOf(user.email)
  };
}

async function scriptEntry(action, payload) {
  try {
    return await callAppsScript({ action }, payload);
  } catch (err) {
    const msg = String(err.message || '').replace(/^Apps Script:\s*/, '').split('. Web app')[0];
    if (/Email không được ghi|Chưa đăng nhập Google/.test(msg)) throw httpError(403, msg);
    throw err;
  }
}

/** Hồ sơ điều chỉnh đã duyệt → dòng ĐCCB sổ tay (khóa adjustId). */
async function syncApprovedAdjustToSoTay(item) {
  const ma = String(item && item.soTayMa || '').trim();
  const adjustId = String(item && item.id || '').trim();
  const ten = String(item && (item.title || item.summary) || '').trim() || 'Điều chỉnh cục bộ';
  if (!ma || !soTayDccbLink.ADJUST_ID_RE.test(adjustId)) return null;
  return soTayDccbLink.upsertDccbByAdjustId({
    ma,
    child: {
      id: String(item.dccbId || '').trim() || undefined,
      ten,
      adjustId,
      ghiChu: 'Đồng bộ từ hồ sơ điều chỉnh'
    },
    callAppsScript: (params, payload) => scriptEntry(params.action, payload)
  });
}

async function stageChoDuyet(actor, spec) {
  const stored = stageSpec({ ...spec, unit: spec.unit });
  stored.email = actor.email;
  stored.name = actor.name || '';
  const id = choDuyet.newId();
  const gcs = await choDuyet.putJson(id, stored);
  try {
    await scriptEntry('addChoDuyet', {
      action: 'addChoDuyet',
      email: actor.email,
      name: actor.name || '',
      unit: stored.unit,
      kind: stored.kind,
      tenQH: stored.tenQH || '',
      gcs,
      summary: stored.summary || ''
    });
  } catch (err) {
    try { await choDuyet.remove(gcs); } catch (drop) { /* file mồ côi vẫn bị Worker chặn */ }
    throw err;
  }
  return { id };
}

async function stagePdfChoDuyet(actor, spec) {
  const id = choDuyet.newId();
  const object = choDuyet.pdfObject(id);
  const stored = stageSpec({
    kind: spec.kind,
    unit: spec.unit,
    tenQH: spec.tenQH,
    summary: spec.summary,
    pdf: { name: spec.fileName, bytes: spec.buffer.length, role: spec.role, object }
  });
  stored.email = actor.email;
  stored.name = actor.name || '';
  await choDuyet.putPdf(id, spec.buffer);
  let gcs;
  try {
    gcs = await choDuyet.putJson(id, stored);
  } catch (err) {
    try { await choDuyet.remove(object); } catch (drop) { /* file mồ côi vẫn bị Worker chặn */ }
    throw err;
  }
  try {
    await scriptEntry('addChoDuyet', {
      action: 'addChoDuyet',
      email: actor.email,
      name: actor.name || '',
      unit: stored.unit,
      kind: stored.kind,
      tenQH: stored.tenQH || '',
      gcs,
      summary: stored.summary || ''
    });
  } catch (err) {
    try { await choDuyet.remove(gcs); } catch (drop) { /* file mồ côi vẫn bị Worker chặn */ }
    try { await choDuyet.remove(object); } catch (drop) { /* file mồ côi vẫn bị Worker chặn */ }
    throw err;
  }
  return { id };
}

async function dropChoDuyetFiles(id, jsonName) {
  try { await choDuyet.remove(jsonName); } catch (err) { /* hàng đã đóng */ }
  try { await choDuyet.remove(choDuyet.pdfObject(id)); } catch (err) { /* không kèm PDF */ }
}

async function publishKienTrucPoint(point, email) {
  const type = String(point.type || '');
  const name = sanitizeSheetText(point.name, 150);
  const isNetwork = constants.isNetworkCode(type);
  const nhomHaTang = isNetwork || point.nhomHaTang === 'Cấp đô thị' ? 'Cấp đô thị' : 'Cấp đơn vị ở';
  const phase = point.phase === 'QH' ? 'QH' : 'HT';
  const size = Number(point.size || 0);
  const pt = parseCoordInBounds(point.lat, point.lng);
  const noArea = isNetwork && !!constants.networkConfig[type].noArea;
  const khuVuc = String(point.khuVuc || '');
  if (![...CODES, '6-THPT', '12-CSD', ...constants.NETWORK_CODES, ...constants.HTKT_POINT_CODES].includes(type)) {
    throw httpError(400, 'Loại công trình không hợp lệ');
  }
  if (!name) throw httpError(400, 'Thiếu tên công trình');
  if (!pt) throw httpError(400, 'Tọa độ không hợp lệ hoặc nằm ngoài TP. Huế');
  if (!Number.isFinite(size) || size < 0 || size > 1e8) throw httpError(400, 'Diện tích không hợp lệ');
  if (phase === 'QH' && !(size > 0) && !noArea) throw httpError(400, 'Điểm quy hoạch mới cần diện tích > 0');
  if (khuVuc && !URBAN_UNIT_RE.test(khuVuc)) throw httpError(400, 'Đơn vị không hợp lệ');
  const evaluatedWardsForKt = await loadEvaluatedWards(wardVectorParsed);
  const geoWard = assignWardByGeometry(pt.lng, pt.lat, evaluatedWardsForKt);
  if (!geoWard) throw httpError(400, 'Vị trí nằm ngoài ranh giới 40 phường/xã');
  const radius = qcvnRadius({ type, name, nhomHaTang, size }, geoWard);
  const result = await scriptEntry('addKienTruc', {
    action: 'addKienTruc',
    admin: true,
    email,
    type,
    nhomHaTang,
    name,
    ward: geoWard,
    lat: pt.lat.toFixed(6),
    lng: pt.lng.toFixed(6),
    size: String(size),
    radius: radius ? String(radius) : '',
    phase,
    khuVuc,
    linkAnh: httpsLink(point.linkAnh),
    link3d: httpsLink(point.link3d)
  });
  return { id: result.id || null, ward: geoWard, radius };
}

// Hồ sơ file chờ duyệt (người dùng chưa đăng nhập): mỗi IP tối đa 3 file / giờ, mỗi file ≤ 2 MB
const PENDING_CAD_MAX_BYTES = 2 * 1024 * 1024;
const PENDING_CAD_EXTS = ['dxf', 'kml', 'geojson'];
const PENDING_CAD_ID = /^[a-f0-9]{24}$/;
const cadPendingHits = new Map();
function checkCadPendingRate(req) {
  checkRate(cadPendingHits, req, 3, 60 * 60 * 1000, 'Mỗi máy chỉ gửi được 3 file mỗi giờ, vui lòng thử lại sau');
}

// Hồ sơ điều chỉnh cục bộ của người dùng chưa đăng nhập: mỗi IP tối đa 4 hồ sơ / giờ. PDF người dùng tối đa 2 MB; admin tối đa 10 MB (phần trên 2 MB tải thẳng bucket).
const adjustHits = new Map();
function checkAdjustRate(req) {
  checkRate(adjustHits, req, 4, 60 * 60 * 1000, 'Mỗi máy chỉ gửi được 4 hồ sơ điều chỉnh mỗi giờ, vui lòng thử lại sau');
}
const ADJUST_SCAN_B64_MAX = 2800000;
const SDD_SCAN_B64_MAX = 7000000;

// File quyết định người dùng gửi chờ admin duyệt: mỗi IP tối đa 4 file / giờ, mỗi file tối đa 2 MB
const decisionProposalHits = new Map();
function checkDecisionProposalRate(req) {
  checkRate(decisionProposalHits, req, 4, 60 * 60 * 1000, 'Mỗi máy chỉ gửi được 4 file quyết định mỗi giờ, vui lòng thử lại sau');
}

// Có token mà không phải Admin (hết hạn, tài khoản khác) thì xử lý như người dùng thường
async function adminOrNull(req) {
  if (!req.headers.authorization) return null;
  try { return await requireAdmin(req); } catch (err) { return null; }
}

async function signedActor(req) {
  if (!req.headers.authorization) return null;
  try { return await verifyGoogleIdToken(readBearerToken(req)); } catch (err) { return null; }
}

function looksLikeCadFile(ext, content) {
  if (ext === 'dxf') return content.slice(0, 4000).includes('SECTION') && content.includes('ENTITIES');
  if (ext === 'kml') return /<kml[\s>]/i.test(content.slice(0, 5000));
  try {
    const g = JSON.parse(content);
    return !!g && (g.type === 'FeatureCollection' || g.type === 'Feature');
  } catch (e) {
    return false;
  }
}

// Tóm tắt kiểm tra do trình duyệt người gửi tính (chỉ để Admin xem nhanh trong danh sách chờ)
function parsePendingSummary(s) {
  if (!s || typeof s !== 'object') return {};
  const n = (v) => clamp(Math.round(Number(v) || 0), 0, 100000);
  return {
    parcels: n(s.parcels), create: n(s.create), update: n(s.update),
    wards: (Array.isArray(s.wards) ? s.wards : []).slice(0, 12).map(w => sanitizeSheetText(w, 60)).filter(Boolean),
    kinds: sanitizeSheetText(s.kinds, 200)
  };
}

async function readPendingCadIndex() {
  const r = await axios.get(`${constants.PENDING_CAD_BASE}index.json?v=${Date.now()}`, { timeout: 8000, validateStatus: () => true });
  if (r.status === 404 || r.status === 403) return { saved: 0, items: [] };
  if (r.status !== 200 || !r.data || !Array.isArray(r.data.items)) throw httpError(502, 'Không đọc được danh sách hồ sơ chờ duyệt');
  return { saved: Number(r.data.saved) || 0, items: r.data.items };
}

function parseCoordInBounds(latRaw, lngRaw) {
  const lat = Number(latRaw);
  const lng = Number(lngRaw);
  const b = constants.HUE_BOUNDS;
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (lat < b.minLat || lat > b.maxLat || lng < b.minLng || lng > b.maxLng) return null;
  return { lat, lng };
}

function parseRadius(raw, fallback = 500) {
  const r = Number(raw);
  const { min, max } = constants.RADIUS_LIMITS;
  return clamp(Number.isFinite(r) && r > 0 ? r : fallback, min, max);
}

// Vòng ngoài vùng phục vụ do client dựng ([[lng, lat], ...]): mọi đỉnh phải nằm trong bán kính (+ dung sai làm mềm) quanh công trình
function parseServiceRing(raw, pt, radius) {
  if (!Array.isArray(raw) || raw.length < 4 || raw.length > 3000) return null;
  const maxM = radius + 150;
  const mLat = 111320;
  const mLng = 111320 * Math.cos(pt.lat * Math.PI / 180);
  const ring = [];
  for (const c of raw) {
    if (!Array.isArray(c)) return null;
    const lng = Number(c[0]), lat = Number(c[1]);
    if (!parseCoordInBounds(lat, lng)) return null;
    if (Math.hypot((lat - pt.lat) * mLat, (lng - pt.lng) * mLng) > maxM) return null;
    ring.push([lng, lat]);
  }
  const first = ring[0], last = ring[ring.length - 1];
  if (first[0] !== last[0] || first[1] !== last[1]) ring.push([first[0], first[1]]);
  return ring;
}

// Tên ghi vào Google Sheet: bỏ ký tự điều khiển và ký tự đầu dòng khiến Sheet hiểu thành công thức (= + - @)
function sanitizeSheetText(raw, maxLen) {
  return String(raw || '')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^[=+\-@]+/, '')
    .trim()
    .slice(0, maxLen);
}

function chungCuOptionalNumber(raw, min, max) {
  if (raw === '' || raw == null) return null;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < min || n > max) return null;
  return n;
}

// Dòng tab Chung cư gửi từ popup Admin: chỉ giữ trường sheet, bỏ công thức và tọa độ ngoài Huế
function sanitizeChungCuItems(raw) {
  if (!Array.isArray(raw) || raw.length > 40) return null;
  const items = [];
  for (const it of raw) {
    if (!it || typeof it !== 'object') return null;
    const id = sanitizeSheetText(it.id, 40);
    if (!id || !/^[A-Za-z0-9_-]+$/.test(id)) return null;
    const pt = parseCoordInBounds(it.lat, it.lng);
    const confidence = ['high', 'medium', 'low'].includes(it.confidence) ? it.confidence : '';
    items.push({
      id,
      name: sanitizeSheetText(it.name, 180),
      lat: pt ? Number(pt.lat.toFixed(6)) : null,
      lng: pt ? Number(pt.lng.toFixed(6)) : null,
      ward: sanitizeSheetText(it.ward, 80),
      floors: chungCuOptionalNumber(it.floors, 1, 80),
      units: chungCuOptionalNumber(it.units, 0, 20000),
      residents: chungCuOptionalNumber(it.residents, 0, 100000),
      footprint: chungCuOptionalNumber(it.footprint, 0, 500000),
      source: sanitizeSheetText(it.source, 40) || 'sheet',
      confidence,
      verified: it.verified === true || it.verified === 'TRUE' || it.verified === 1,
      note: sanitizeSheetText(it.note, 240)
    });
  }
  return items;
}

function noxhRingWkt(ring) {
  if (!Array.isArray(ring) || ring.length < 4 || ring.length > 8000) return '';
  const parts = [];
  for (const c of ring) {
    if (!Array.isArray(c)) return '';
    const pt = parseCoordInBounds(c[1], c[0]);
    if (!pt) return '';
    parts.push(`${Number(pt.lng.toFixed(6))} ${Number(pt.lat.toFixed(6))}`);
  }
  return `(${parts.join(', ')})`;
}

function noxhWkt(raw, geometry) {
  const wkt = String(raw || '').trim();
  if (/^(MULTI)?POLYGON\s*\(/i.test(wkt) && wkt.length <= 45000) return wkt;
  if (!geometry || !Array.isArray(geometry.coordinates)) return '';
  if (geometry.type === 'Polygon') {
    const rings = geometry.coordinates.map(noxhRingWkt);
    if (!rings.length || rings.some(r => !r)) return '';
    return `POLYGON (${rings.join(', ')})`;
  }
  if (geometry.type === 'MultiPolygon') {
    const polys = [];
    for (const poly of geometry.coordinates) {
      if (!Array.isArray(poly)) return '';
      const rings = poly.map(noxhRingWkt);
      if (!rings.length || rings.some(r => !r)) return '';
      polys.push(`(${rings.join(', ')})`);
    }
    if (!polys.length) return '';
    return `MULTIPOLYGON (${polys.join(', ')})`;
  }
  return '';
}

// Dòng tab NOXH: hiện trạng và quy hoạch, NOXH hoặc thương mại. Cả hai loại đều là chung cư khi tính dân.
function sanitizeNoxhItems(raw) {
  if (!Array.isArray(raw) || raw.length > 80) return null;
  const items = [];
  for (const it of raw) {
    if (!it || typeof it !== 'object') return null;
    const id = sanitizeSheetText(it.id, 64);
    if (id && !/^[A-Za-z0-9_-]+$/.test(id)) return null;
    const name = sanitizeSheetText(it.name, 180);
    const wkt = noxhWkt(it.wkt, it.geometry);
    const pt = parseCoordInBounds(it.lat, it.lng);
    if (!name && !wkt && !pt) return null;
    const kind = noxh.kindOf(it.kind);
    const item = {
      id,
      name,
      detail: sanitizeSheetText(it.detail, 400),
      ward: sanitizeSheetText(it.ward, 80),
      lat: pt ? Number(pt.lat.toFixed(6)) : null,
      lng: pt ? Number(pt.lng.toFixed(6)) : null,
      floors: chungCuOptionalNumber(it.floors, 1, 80),
      units: chungCuOptionalNumber(it.units, 0, 20000),
      residents: chungCuOptionalNumber(it.residents, 0, 100000),
      siteHa: chungCuOptionalNumber(it.siteHa, 0, 500),
      footprint: chungCuOptionalNumber(it.footprint, 0, 500000),
      coverage: chungCuOptionalNumber(it.coverage, 0, 100),
      far: chungCuOptionalNumber(it.far, 0, 30),
      status: noxh.phaseOf(it.status || it.detail),
      kind,
      wkt
    };
    if (it.kindDetail != null || it.loai_chi_tiet != null) {
      item.kindDetail = sanitizeSheetText(it.kindDetail != null ? it.kindDetail : it.loai_chi_tiet, 180);
    }
    if (it.confidence != null || it.do_tin_cay != null) {
      item.confidence = sanitizeSheetText(noxh.confidenceOf(it.confidence != null ? it.confidence : it.do_tin_cay), 80);
    }
    if (it.locateNote != null || it.ghi_chu_dinh_vi != null) {
      item.locateNote = sanitizeSheetText(it.locateNote != null ? it.locateNote : it.ghi_chu_dinh_vi, 400);
    }
    items.push(item);
  }
  return items;
}

let noxhCache = null;
let soTaySheetCache = { at: 0, body: null };
const SOTAY_SHEET_MS = 30 * 1000;
// Đồ án «TH.C.134» hoặc dòng ĐCCB / đính chính «TH.C.131/03».
const SOTAY_ROW_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,79}(\/[0-9]{1,4})?$/;

function sanitizeSoTaySheetRow(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const rowId = sanitizeSheetText(raw.rowId || raw.ma, 80);
  if (!SOTAY_ROW_RE.test(rowId)) return null;
  const out = { rowId, ma: rowId.indexOf('/') > 0 ? rowId.split('/')[0] : rowId, dayDu: raw.dayDu === true };
  const spec = {
    ten: 240, cap: 40, phuong: 180, quyetDinh: 80, ngay: 20, capPheDuyet: 80, dienTich: 40, danSo: 40, hieuLuc: 120
  };
  Object.keys(spec).forEach(key => {
    if (!Object.prototype.hasOwnProperty.call(raw, key)) return;
    out[key] = sanitizeSheetText(raw[key], spec[key]);
  });
  return out;
}
const NOXH_PROBE_MS = 60 * 1000;

function packFromNoxhSheet(data) {
  if (!data || data.missing === true || !Array.isArray(data.items)) return null;
  if (data.type === 'FeatureCollection' && data.items == null) return null;
  return noxh.normalizeNoxhPack(data);
}

function seedNoxhPack() {
  const raw = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'public', 'data', 'gba', 'apartments.json'), 'utf8'));
  const pack = noxh.normalizeNoxhPack(raw);
  pack.items.forEach(it => { it.source = 'seed'; });
  return pack;
}

// Tab NOXH nếu đã có; tab trống thì không chung cư; chưa có tab thì 4 dự án hiện trạng đóng gói sẵn.
async function loadNoxhPack() {
  if (noxhCache && Date.now() - noxhCache.at < NOXH_PROBE_MS) return noxhCache;
  let pack = null;
  let source = 'seed';
  try {
    const data = await callAppsScript({ action: 'getNoxh' });
    const parsed = packFromNoxhSheet(data);
    if (parsed) {
      pack = parsed;
      source = 'sheet';
    }
  } catch (err) {
    console.warn('Đọc tab NOXH qua Apps Script lỗi:', err.message);
  }
  if (!pack) {
    try {
      const r = await axios.get(`${constants.GBA_GCS_BASE}noxh.json`, { timeout: 12000, validateStatus: () => true });
      const parsed = r.status < 400 ? packFromNoxhSheet(r.data) : null;
      if (parsed) {
        pack = parsed;
        source = 'sheet';
      }
    } catch (err) {
      console.warn('Đọc noxh.json lỗi:', err.message);
    }
  }
  if (!pack) {
    try {
      pack = seedNoxhPack();
    } catch (err) {
      pack = { v: 1, version: 'empty', items: [] };
    }
    source = 'seed';
  }
  pack.items.forEach(it => { if (source === 'sheet') it.source = 'sheet'; });
  noxhCache = { at: Date.now(), pack, source };
  return noxhCache;
}

// ============================ NHẬP LÔ ĐẤT TỪ DXF ============================

const CAD_BATCH_MAX = 300;
// Ô Google Sheet chứa tối đa 50.000 ký tự: ranh dài hơn thì chỉ ghi điểm tâm
const CAD_GEOJSON_MAX_CHARS = 45000;
const round6 = (v) => Math.round(v * 1e6) / 1e6;

function parseCadGeometry(g) {
  if (!g || (g.type !== 'Polygon' && g.type !== 'MultiPolygon') || !Array.isArray(g.coordinates)) return null;
  const polys = g.type === 'Polygon' ? [g.coordinates] : g.coordinates;
  const out = [];
  for (const poly of polys) {
    if (!Array.isArray(poly) || !poly.length) return null;
    const rings = [];
    for (const ring of poly) {
      if (!Array.isArray(ring) || ring.length < 4 || ring.length > 20000) return null;
      const r = [];
      for (const c of ring) {
        if (!Array.isArray(c)) return null;
        const pt = parseCoordInBounds(c[1], c[0]);
        if (!pt) return null;
        r.push([round6(pt.lng), round6(pt.lat)]);
      }
      rings.push(r);
    }
    out.push(rings);
  }
  return out.length === 1 ? { type: 'Polygon', coordinates: out[0] } : { type: 'MultiPolygon', coordinates: out };
}

// Quy mô 1 giai đoạn của lô: { phase HT/QH, point, crossWard, area, size, layer, geometry }; null nếu không hợp lệ.
// Điểm (không có ranh): quy mô ghi 0 = có công trình, chưa rõ diện tích. Lô vắt ranh ghi quy mô 0
function parseCadStage(s, fallbackLayer) {
  if (!s || typeof s !== 'object') return null;
  const phase = s.phase === 'QH' || s.phase === 'HT' ? s.phase : null;
  const area = Number(s.area);
  const point = s.point === true;
  if (!phase || !Number.isFinite(area) || area > 1e8 || (point ? area !== 0 : area <= 0)) return null;
  const crossWard = !point && s.crossWard === true;
  const areaRounded = Math.round(area * 10) / 10;
  const geometry = point ? null : parseCadGeometry(s.geometry);
  return {
    phase, point, crossWard, area: areaRounded, size: crossWard ? 0 : areaRounded,
    layer: sanitizeSheetText(s.layer, 60) || fallbackLayer, geometry
  };
}

// Chỉ tiêu quy hoạch lô { floors, coverage, far } → cột TangCao / MatDoXD / HeSoSDD; null nếu trống
function parseCadPlan(plan) {
  if (!plan || typeof plan !== 'object') return null;
  const out = {};
  ['floors', 'coverage', 'far'].forEach(k => {
    const v = sanitizeSheetText(plan[k], 20);
    if (v) out[k] = v;
  });
  return Object.keys(out).length ? out : null;
}

const CAD_SPLITS_MAX = 3;

function parseLandArea(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out = {};
  Object.keys(raw).slice(0, 40).forEach(w => {
    const ward = sanitizeSheetText(w, 80);
    const types = raw[w];
    if (!ward || !types || typeof types !== 'object' || Array.isArray(types)) return;
    const row = {};
    Object.keys(types).slice(0, 40).forEach(k => {
      const label = sanitizeSheetText(k, 40);
      const n = Number(types[k]);
      if (label && Number.isFinite(n) && n >= 0 && n < 1e12) row[label] = Math.round(n * 10) / 10;
    });
    if (Object.keys(row).length) out[ward] = row;
  });
  return out;
}

// Dân số đồ án (người); ngoài 1–5.000.000 coi như chưa nhập
const PROJECT_POP_MAX = 5000000;
function parseProjectPop(v) {
  const n = Math.round(Number(v));
  return n > 0 && n <= PROJECT_POP_MAX ? n : 0;
}

// Danh mục đồ án gửi kèm phần cuối của lần nhập.
// boundarySource: gis (file ranh) | auto (dựng từ lô). keepBoundary: ghép hiện trạng, giữ ranh đang có.
// popHT / popQH: chỉ có khi tạo đồ án mới, 0 = giữ dân số đang có trong danh mục.
function parseCadRegistry(reg) {
  if (!reg || typeof reg !== 'object') return null;
  let boundary = parseCadGeometry(reg.boundary);
  if (boundary && JSON.stringify(boundary).length > CAD_GEOJSON_MAX_CHARS) boundary = null;
  const wards = (Array.isArray(reg.wards) ? reg.wards : []).slice(0, 12).map(w => sanitizeSheetText(w, 80)).filter(Boolean);
  const count = (v) => Math.max(0, Math.min(100000, Math.round(Number(v) || 0)));
  const boundarySource = reg.boundarySource === 'gis' ? 'gis' : reg.boundarySource === 'auto' ? 'auto' : null;
  return {
    boundary, boundarySource, keepBoundary: reg.keepBoundary === true,
    wards, infra: count(reg.infra), lands: count(reg.lands), landArea: parseLandArea(reg.landArea),
    popHT: parseProjectPop(reg.popHT), popQH: parseProjectPop(reg.popQH),
    tenDayDu: sanitizeSheetText(reg.tenDayDu, 240),
    tenRutGon: sanitizeSheetText(reg.tenRutGon, 80)
  };
}

// Mảnh phường phụ của lô vắt ranh: { ward, lat, lng, stages: [{ phase, area, geometry }] }, giai đoạn phải thuộc lô chính
function parseCadSplits(raw, layer, phases) {
  if (!Array.isArray(raw) || !raw.length) return [];
  if (raw.length > CAD_SPLITS_MAX) return null;
  const out = [];
  for (const sp of raw) {
    if (!sp || typeof sp !== 'object' || !Array.isArray(sp.stages) || !sp.stages.length || sp.stages.length > 2) return null;
    const pt = parseCoordInBounds(sp.lat, sp.lng);
    const ward = sanitizeSheetText(sp.ward, 80);
    const stages = sp.stages.map(s => parseCadStage({ ...s, point: false, crossWard: false }, layer));
    if (!pt || !ward || stages.some(s => !s || !phases.includes(s.phase))) return null;
    out.push({ ward, lat: pt.lat.toFixed(6), lng: pt.lng.toFixed(6), stages });
  }
  return out;
}

// 1 điểm chức năng (ghi file diem-chuc-nang.json, không vào Sheet); điểm không tên bỏ qua
function parseCadPoints(raw) {
  const out = [];
  raw.slice(0, 20000).forEach(p => {
    if (!p || typeof p !== 'object') return;
    const pt = parseCoordInBounds(p.lat, p.lng);
    const name = sanitizeSheetText(p.name, 150);
    if (!pt || !name) return;
    out.push({
      name,
      layer: sanitizeSheetText(p.layer, 60),
      lat: Math.round(pt.lat * 1e6) / 1e6,
      lng: Math.round(pt.lng * 1e6) / 1e6
    });
  });
  return out;
}

// 1 lô đất ngoài nhóm hạ tầng (ghi file đồ án trên bucket, không vào Sheet); null nếu không hợp lệ
function parseLandItem(it) {
  if (!it || typeof it !== 'object') return null;
  const pt = parseCoordInBounds(it.lat, it.lng);
  const area = Number(it.area);
  const geometry = parseCadGeometry(it.geometry);
  if (!pt || !geometry || !Number.isFinite(area) || area <= 0 || area > 1e8) return null;
  if (JSON.stringify(geometry).length > 2000000) return null;
  const layer = sanitizeSheetText(it.layer, 60);
  return {
    name: sanitizeSheetText(it.name, 150) || layer || 'Lô đất',
    ward: sanitizeSheetText(it.ward, 80),
    nhom: sanitizeSheetText(it.nhom, 40) || 'Đất khác',
    layer,
    lat: pt.lat.toFixed(6), lng: pt.lng.toFixed(6),
    area: Math.round(area * 10) / 10,
    phase: it.phase === 'QH' || it.phase === 'HT' ? it.phase : null,
    plan: parseCadPlan(it.plan),
    lotCode: sanitizeSheetText(it.lotCode, 40),
    stampArea: Number(it.stampArea) > 0 && Number(it.stampArea) < 1e8 ? Math.round(Number(it.stampArea)) : 0,
    geometry
  };
}

function sheetGeometry(geometry) {
  if (!geometry) return null;
  return JSON.stringify(geometry).length > CAD_GEOJSON_MAX_CHARS ? null : geometry;
}

// Ô Sheet tối đa 50.000 ký tự: ranh dài hơn vẫn giữ trong file đồ án, Sheet chỉ nhận điểm tâm
function sheetItem(it) {
  return {
    ...it,
    geometry: sheetGeometry(it.geometry),
    stages: (it.stages || []).map(s => ({ ...s, geometry: sheetGeometry(s.geometry) })),
    splits: (it.splits || []).map(sp => ({
      ...sp,
      stages: (sp.stages || []).map(s => ({ ...s, geometry: sheetGeometry(s.geometry) }))
    }))
  };
}

// Bán kính phục vụ theo QCVN 01:2026 (constants.standardRadius). Không ghi vào Sheet — cột I là Ten_QH.
function qcvnRadius(item, ward) {
  if (item.type === '12-CSD') return null;
  return constants.standardRadius(item, constants.wardProfile(ward));
}

// 1 lô do trình duyệt gửi → dữ liệu ghi Sheet; null nếu không hợp lệ.
// it.stages: 1–2 giai đoạn khác nhau (cặp HT + QH cùng vị trí); không có thì 1 giai đoạn = defaultPhase (ô Giai đoạn)
function parseCadItem(it, defaultPhase) {
  if (!it || typeof it !== 'object') return null;
  const type = String(it.type || '');
  const idPrefix = String(it.idPrefix || '').toUpperCase();
  if (!/^[A-Z_]{2,8}$/.test(idPrefix) || constants.codeMap[idPrefix] !== type) return null;
  const pt = parseCoordInBounds(it.lat, it.lng);
  const ward = sanitizeSheetText(it.ward, 80);
  const layer = sanitizeSheetText(it.layer, 60) || idPrefix;
  const matchId = it.matchId ? String(it.matchId) : null;
  const rawStages = Array.isArray(it.stages) && it.stages.length ? it.stages
    : [{ phase: defaultPhase, area: it.area, point: it.point, crossWard: it.crossWard, layer: it.layer, geometry: it.geometry }];
  if (rawStages.length > 2) return null;
  const stages = rawStages.map(s => parseCadStage(s, layer));
  if (stages.some(s => !s) || new Set(stages.map(s => s.phase)).size !== stages.length) return null;
  // Công trình chỉ có điểm: chỉ tạo mới
  const point = stages.every(s => s.point);
  if (!pt || !ward || (point && matchId)) return null;
  if (matchId && !/^[A-Za-z0-9_\-]{1,40}$/.test(matchId)) return null;
  const first = stages[0];
  const nhom = it.nhom === 'Cấp đô thị' ? 'Cấp đô thị' : 'Cấp đơn vị ở';
  const name = sanitizeSheetText(it.name, 150) || `${layer} (DXF)`;
  const splits = point ? [] : parseCadSplits(it.splits, layer, stages.map(s => s.phase));
  if (!splits) return null;
  return {
    type, idPrefix, nhom, name,
    radius: qcvnRadius({ id: `${idPrefix}-0`, type, name, nhomHaTang: nhom, size: first.size }, ward),
    ward, layer, matchId, crossWard: first.crossWard, point,
    lat: pt.lat.toFixed(6), lng: pt.lng.toFixed(6),
    area: first.area,
    size: first.size,
    geometry: first.geometry,
    plan: parseCadPlan(it.plan),
    lotCode: sanitizeSheetText(it.lotCode, 40),
    splits,
    stages
  };
}

// ============================ ADMIN SỬA 1 LÔ ĐỒ ÁN ============================

const LOT_ID_RE = /^[A-Za-z0-9_.\-]{1,40}$/;
// Mã tiền tố được chuyển lô đất → công trình (cấp đô thị ghi ở cột Nhom_HaTang, không dùng tiền tố _DT)
const LAND_TO_INFRA_CODES = new Set(['CV', 'BDX', 'MN', 'TH', 'THCS', 'THPT', 'YT', 'VH', 'TM', 'NT']);

// Quy mô sửa tay: '' = xóa ô (giai đoạn đó không có công trình); undefined = không đổi; NaN = không hợp lệ
function parseEditSize(v) {
  if (v === undefined) return undefined;
  const s = String(v ?? '').trim().replace(',', '.');
  if (!s) return '';
  const n = Number(s);
  return Number.isFinite(n) && n >= 0 && n <= 1e8 ? Math.round(n * 10) / 10 : NaN;
}

// Chỉ tiêu sửa tay: giữ khóa có gửi (kể cả '' để xóa)
function parseEditPlan(plan) {
  if (!plan || typeof plan !== 'object') return undefined;
  const out = {};
  ['floors', 'coverage', 'far'].forEach(k => { if (plan[k] !== undefined) out[k] = sanitizeSheetText(plan[k], 20); });
  return Object.keys(out).length ? out : undefined;
}

/** Trường sửa của lô hạ tầng (dòng Sheet); null nếu không hợp lệ */
function parseInfraEdit(f) {
  const out = {};
  if (f.name !== undefined) {
    out.name = sanitizeSheetText(f.name, 150);
    if (!out.name) return null;
  }
  if (f.nhom !== undefined) out.nhom = f.nhom === 'Cấp đô thị' ? 'Cấp đô thị' : 'Cấp đơn vị ở';
  for (const [key, src] of [['quyMoHT', f.sizeHT], ['quyMoQH', f.sizeQH]]) {
    const v = parseEditSize(src);
    if (Number.isNaN(v)) return null;
    if (v !== undefined) out[key] = v;
  }
  const plan = parseEditPlan(f.plan);
  if (plan) out.plan = plan;
  if (f.note !== undefined) out.note = sanitizeSheetText(f.note, 300);
  return Object.keys(out).length ? out : null;
}

// Diện tích trắc địa (m²), cùng công thức turf.area 6.x ở trình duyệt: vòng ngoài trừ các lỗ
const AREA_EARTH_R = 6378137;
function ringAreaM2(ring) {
  const n = ring.length;
  if (n < 3) return 0;
  const rad = Math.PI / 180;
  let total = 0;
  for (let i = 0; i < n; i++) {
    const p1 = ring[i], p2 = ring[(i + 1) % n], p3 = ring[(i + 2) % n];
    total += (p3[0] - p1[0]) * rad * Math.sin(p2[1] * rad);
  }
  return Math.abs(total * AREA_EARTH_R * AREA_EARTH_R / 2);
}

function geometryAreaM2(g) {
  const polys = g.type === 'Polygon' ? [g.coordinates] : g.coordinates;
  return polys.reduce((sum, rings) => sum + rings.reduce((s, r, i) => s + (i ? -ringAreaM2(r) : ringAreaM2(r)), 0), 0);
}

/** Trường sửa của lô đất khác (file đồ án trên bucket); null nếu không hợp lệ */
function parseLandEdit(f) {
  const out = {};
  if (f.name !== undefined) out.name = sanitizeSheetText(f.name, 150);
  if (f.nhom !== undefined) out.nhom = sanitizeSheetText(f.nhom, 40) || 'Đất khác';
  if (f.layer !== undefined) {
    out.layer = sanitizeSheetText(f.layer, 60);
    if (!out.layer) return null;
  }
  if (f.geometry !== undefined) {
    const geometry = parseCadGeometry(f.geometry);
    const pt = parseCoordInBounds(f.lat, f.lng);
    if (!geometry || !pt || JSON.stringify(geometry).length > 2000000) return null;
    const area = geometryAreaM2(geometry);
    if (!(area > 0) || area > 1e8) return null;
    Object.assign(out, { geometry, area: Math.round(area * 10) / 10, lat: pt.lat.toFixed(6), lng: pt.lng.toFixed(6) });
  }
  const plan = parseEditPlan(f.plan);
  if (plan) out.plan = plan;
  return Object.keys(out).length ? out : null;
}

// body != null → POST JSON tới doPost (dữ liệu lớn); còn lại GET tới doGet
async function callAppsScript(params, body = null) {
  if (!constants.GAS_BASE_URL) {
    throw httpError(503, 'Máy chủ chưa cấu hình GAS_BASE_URL (Cloud Run → Variables & Secrets)');
  }
  const query = new URLSearchParams(params);
  if (constants.GAS_SECRET) query.set('key', constants.GAS_SECRET);
  const url = `${constants.GAS_BASE_URL}?${query.toString()}`;
  const opts = {
    timeout: body ? 55000 : 25000,
    responseType: 'text',
    transformResponse: r => r,
    validateStatus: () => true
  };

  let res;
  try {
    // text/plain: Apps Script đưa nguyên chuỗi JSON vào e.postData.contents.
    // application/json đôi khi bị bỏ body, doPost chỉ thấy query rồi trả "Action không hợp lệ".
    const post = (target) => axios.post(target, JSON.stringify(body), {
      ...opts,
      maxBodyLength: Infinity,
      maxRedirects: 0,
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      transformRequest: [data => data]
    });
    const locOf = (r) => {
      const h = r && r.headers && r.headers.location;
      return r && r.status >= 300 && r.status < 400 ? (Array.isArray(h) ? h[0] : h) : null;
    };
    res = body ? await post(url) : await axios.get(url, opts);
    // Chuyển hướng sang /exec khác (/a/macros/..., /u/0/...) phải POST lại, đọc bằng GET sẽ rơi vào doGet và mất body.
    // Chỉ trang kết quả echo (googleusercontent) mới đọc bằng GET
    let prev = url;
    for (let hop = 0; body && hop < 3 && locOf(res); hop++) {
      const next = new URL(String(locOf(res)), prev).href;
      prev = next;
      if (/\/exec$/.test(new URL(next).pathname)) { res = await post(next); continue; }
      res = await axios.get(next, opts);
      break;
    }
  } catch (e) {
    throw httpError(502, 'Không kết nối được Google Apps Script');
  }

  const text = String(res.data || '');
  // Trang HTML Google (ie6 oldie / doctype): URL /exec sai, tạo deployment mới làm lệch GAS_BASE_URL, hoặc web app lỗi
  if (/<!doctype html>|ie\d+\s+oldie|\boldie\b|script\.google\.com\/macros/i.test(text)) {
    throw httpError(502,
      'Apps Script trả về trang HTML thay vì JSON. Trên Cloud Run, GAS_BASE_URL phải đúng URL Web app (.../exec) trong Sheet → Apps Script → Deploy → Manage deployments (Edit deployment hiện có → New version, không bấm New deployment).');
  }
  let data = null;
  try { data = JSON.parse(text); } catch (e) {}
  if (data && typeof data === 'object') {
    if (res.status >= 400 || data.error || data.success === false) {
      let msg = data.error || data.message || 'từ chối yêu cầu';
      if (String(msg).indexOf('Action không hợp lệ') === 0) {
        msg += '. Web app trên Sheet vẫn là bản cũ: Extensions → Apps Script, dán file apps-script/Code.gs, rồi Deploy → Manage deployments → Edit → Version: New version → Deploy. Save không cập nhật web app.';
      }
      throw httpError(502, `Apps Script: ${msg}`);
    }
    return data;
  }
  // Bản Apps Script cũ trả về trang HTML khi thêm điểm thành công
  if (res.status < 400 && text.includes('THÀNH CÔNG')) {
    const idMatch = text.match(/ID:\s*<b>([^<]+)<\/b>/i);
    return { success: true, id: idMatch ? idMatch[1].trim() : null };
  }
  throw httpError(502, 'Apps Script trả về phản hồi không hợp lệ');
}

projects.setTransport(async ({ op, name, content }) => {
  if (op === 'del') {
    const result = await callAppsScript({ action: 'deleteBucketObject' }, { action: 'deleteBucketObject', name });
    return result.success === true;
  }
  if (op === 'pdf') {
    const result = await callAppsScript({ action: 'putBucketPdf' }, { action: 'putBucketPdf', name, content });
    return result.saved === true;
  }
  const result = await callAppsScript({ action: 'putBucketObject' }, { action: 'putBucketObject', name, content });
  return result.saved === true;
});

// Đề xuất chuyển đổi CSD: độ phủ tăng dưới ngưỡng này (% dân cư phường) coi như không tăng → chọn theo thiếu quy mô
const CSD_MIN_COVERAGE_PCT = 0.5;

// Bậc cao độ (m) của bảng dân số / diện tích theo cao độ: dưới FLOOD_BIN_MIN gộp vào bậc đầu, từ FLOOD_BIN_MAX gộp vào bậc cuối
const FLOOD_BIN_MIN = -1;
const FLOOD_BIN_MAX = 40;
let cachedFloodBins = null;   // { version: phiên bản hiệu chỉnh dân cư, dem: nguồn cao độ, data }
const FLOOD_DEM = 'fabdem-hue';
const cachedSatStats = new Map();   // "lst|năm" hoặc "sar|năm|bản dân cư|bản dữ liệu" → kết quả thống kê lớp vệ tinh
const treeJobs = new Map();
const treeZoneMemo = new Map();
const TREE_ZONE_BUDGET_MS = 42000;
const TREE_WARD_MS = 22000;

function eeWithin(obj, ms) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout')), ms);
    eeEvaluate(obj).then(
      v => { clearTimeout(timer); resolve(v); },
      err => { clearTimeout(timer); reject(err); }
    );
  });
}

async function loadTreeFile(name) {
  try {
    return await gcsWrite.readJson(name);
  } catch (err) {
    console.warn('Đọc cache vùng cây:', err.message);
    return null;
  }
}

async function persistTree(name, state) {
  const file = {
    names: state.names,
    city: state.city,
    cityFailed: !!state.cityFailed,
    byWard: state.byWard,
    coarse: state.coarse
  };
  const match = state.generation == null ? '0' : state.generation;
  try {
    const saved = await gcsWrite.putJson(name, JSON.stringify(file), match);
    state.generation = saved.generation;
  } catch (err) {
    if (err.code !== 'GEN') {
      console.warn('Ghi cache vùng cây:', err.message);
      return;
    }
    const remote = await gcsWrite.readJson(name);
    if (!remote) return;
    const data = remote.data || {};
    state.generation = remote ? remote.generation : state.generation;
    state.names = state.names || data.names || null;
    state.city = state.city || data.city || null;
    state.cityFailed = !!(state.cityFailed || data.cityFailed);
    state.byWard = { ...(data.byWard || {}), ...(state.byWard || {}) };
    state.coarse = [...new Set([...(data.coarse || []), ...(state.coarse || [])])];
    const saved = await gcsWrite.putJson(name, JSON.stringify({
      names: state.names, city: state.city, cityFailed: !!state.cityFailed, byWard: state.byWard, coarse: state.coarse
    }), state.generation);
    state.generation = saved.generation;
  }
}

function treeZoneFeatures(state) {
  const out = [];
  Object.entries(state.byWard || {}).forEach(([ward, row]) => {
    (row.features || []).forEach(f => {
      out.push({
        type: 'Feature',
        geometry: f.geometry,
        properties: { ...(f.properties || {}), ward, scaleM: row.scale }
      });
    });
  });
  return out;
}

function treeZonePayload(state, meta) {
  const cityObj = state.city || {};
  const lstRaw = cityObj.lst != null ? cityObj.lst : cityObj.lst_mean;
  const ndviRaw = cityObj.ndvi != null ? cityObj.ndvi : cityObj.ndvi_mean;
  const zones = tree.normalizeZones({ features: treeZoneFeatures(state) }, { lst: lstRaw, ndvi: ndviRaw });
  const fine = Object.values(state.byWard).some(row => row.scale === tree.ZONE_SCALE_M);
  return {
    year: meta.year,
    cityLst: lstRaw == null || !Number.isFinite(Number(lstRaw)) ? null : round1(Number(lstRaw)),
    cityNdvi: ndviRaw == null || !Number.isFinite(Number(ndviRaw)) ? null : Math.round(Number(ndviRaw) * 100) / 100,
    scaleM: fine ? tree.ZONE_SCALE_M : tree.ZONE_SCALE_COARSE_M,
    coarseCount: (state.coarse || []).length,
    indicative: true,
    popSource: meta.popSource,
    popFallback: !!meta.popFallback,
    popFromTable: !!meta.popFromTable,
    popScaleNote: meta.popScaleNote || '',
    cemeteryCount: meta.cemeteryCount,
    levels: tree.ZONE_LEVELS,
    zones
  };
}

async function advanceTreeZones(ctx) {
  const name = ctx.cacheName;
  let state = treeZoneMemo.get(name);
  if (!state) {
    const remote = await loadTreeFile(name);
    const data = (remote && remote.data) || {};
    state = {
      generation: remote ? remote.generation : null,
      names: Array.isArray(data.names) ? data.names : null,
      city: data.city || null,
      cityFailed: !!data.cityFailed,
      byWard: data.byWard || {},
      coarse: data.coarse || []
    };
    treeZoneMemo.set(name, state);
  }
  const doneCount = () => Object.keys(state.byWard).length;
  const total = () => (state.names || []).length;
  if (state.names && total() > 0 && doneCount() >= total() && (state.city || state.cityFailed)) {
    return { pending: false, payload: treeZonePayload(state, ctx.meta) };
  }
  const t0 = Date.now();
  const left = () => TREE_ZONE_BUDGET_MS - (Date.now() - t0);
  if (!state.names) {
    const raw = await eeWithin(tree.wardNameList(ctx.ee, ctx.wards), Math.max(3000, Math.min(12000, left())));
    state.names = [...new Set((raw || []).map(s => String(s || '').trim()).filter(Boolean))];
    if (!state.names.length) throw new Error('Không đọc được danh sách phường');
    await persistTree(name, state);
  }
  const pending = state.names.filter(n => !state.byWard[n]);
  while (pending.length && left() > 6000) {
    const ward = pending.shift();
    let scale = tree.ZONE_SCALE_M;
    let fc = null;
    try {
      const req = tree.zonesForWard(ctx.ee, ctx.wards, ward, ctx.popImage, ctx.popCrs, ctx.popScale, ctx.popPeople, ctx.year, ctx.buffers, scale);
      fc = await eeWithin(req.zones, Math.min(TREE_WARD_MS, left() - 1500));
    } catch (err) {
      console.warn(`Vùng cây 30 m ${ward}:`, err.message);
      if (left() < 7000) break;
      scale = tree.ZONE_SCALE_COARSE_M;
      try {
        const req = tree.zonesForWard(ctx.ee, ctx.wards, ward, ctx.popImage, ctx.popCrs, ctx.popScale, ctx.popPeople, ctx.year, ctx.buffers, scale);
        fc = await eeWithin(req.zones, Math.min(16000, left() - 1000));
        state.coarse.push(ward);
      } catch (err2) {
        console.warn(`Vùng cây 60 m ${ward}:`, err2.message);
        state.byWard[ward] = { scale, features: [] };
        await persistTree(name, state);
        continue;
      }
    }
    state.byWard[ward] = { scale, features: (fc && fc.features) || [] };
    await persistTree(name, state);
  }
  if (!state.city && !state.cityFailed && doneCount() >= total() && left() > 8000) {
    try {
      state.city = await eeWithin(tree.buildCityStats(ctx.ee, ctx.wards, ctx.year, ctx.buffers), Math.min(18000, left() - 1000));
    } catch (err) {
      state.cityFailed = true;
      console.warn('Nhiệt thành phố cho vùng cây:', err.message);
    }
    await persistTree(name, state);
  }
  if (doneCount() >= total() && (state.city || state.cityFailed)) {
    return { pending: false, payload: treeZonePayload(state, ctx.meta) };
  }
  return { pending: true, done: doneCount(), total: total() };
}
// Tọa độ công trình là 1 điểm trong khu đất: xét rủi ro ngập / nhiệt trong vòng bán kính này quanh điểm
const RISK_BUFFER_M = 30;
// Trong vùng phát triển mới (satService.newDevImage) kiểm tra vườn hoa, bãi đỗ xe ≤ 400 m (Mục 2.2.3.3, đường chim bay)
const DEV_SERVICE_M = 400;
const wardNameOf = (p) => p.tenXa || p.NAME_2 || p.name || 'Phường';
// Pixel có dân (1/0). Đếm trên lưới raster dân cư (crs popProjection, POP_SCALE_M) như lúc chia dân số phường rồi quy ra người:
// dân trong vùng = dân phường × pixel có dân trong vùng / tổng pixel có dân của phường. Cộng thẳng popRasterNormalized
// (phép chiếu mặc định WGS84 do paint) ra gấp ~2,8 lần.
const populatedPixels = (popRasterNative) => popRasterNative.mask().gt(0).unmask(0).rename('pix');

/**
 * Diện tích (ha) theo cả 40 phường/xã của vùng hiện trạng (base) và vùng phát triển mới (dev) đúng như ranh đỏ/xanh trên
 * bản đồ. Đất xây dựng hiện nay = base + dev: dùng chung cho bảng "Vùng phát triển mới" và mẫu số mật độ đường.
 */
function loadDevAreas(ee, wardVectorParsed, from) {
  const key = `devArea|${from}|${sat.devRecentYears().join('-')}`;
  if (!cachedSatStats.has(key)) {
    const img = sat.newDevImage(ee, wardVectorParsed, from);
    const ha = ee.Image.pixelArea().divide(1e4);
    const stack = ha.multiply(img.select('base')).rename('base').addBands(ha.multiply(img.select('dev')).rename('dev'));
    const job = eeEvaluate(stack.reduceRegions({
      collection: wardVectorParsed, reducer: ee.Reducer.sum(), crs: sat.DEV_CRS, scale: sat.DEV_SCALE_M, tileScale: 8
    }).map(f => ee.Feature(null).copyProperties(f))).then(fc => {
      const wards = {};
      ((fc && fc.features) || []).forEach(f => {
        const p = f.properties || {};
        wards[wardNameOf(p)] = { baseHa: round1(Number(p.base) || 0), devHa: round1(Number(p.dev) || 0) };
      });
      return wards;
    }).catch(err => {
      cachedSatStats.delete(key);
      throw err;
    });
    if (cachedSatStats.size > 40) cachedSatStats.clear();
    cachedSatStats.set(key, job);
  }
  return cachedSatStats.get(key);
}

function invalidateAllCaches() {
  invalidateCache();
  cachedWardStats = null;
  cachedCoverageByWard = {};
}

/**
 * Áp vùng hiệu chỉnh dân cư mới nhất lên raster (đọc bucket tối đa 5 phút/lần; minVersion mới hơn bản đang áp → đọc ngay);
 * đổi phiên bản → bỏ mọi số liệu tính theo dân cư
 */
async function syncPopEdits(minVersion = 0) {
  let data;
  try {
    data = await popEdits.readPopEdits(minVersion > getPopEditsVersion());
  } catch (err) {
    console.warn('Đọc vùng hiệu chỉnh dân cư lỗi:', err.message);
    return;
  }
  if (data.saved === getPopEditsVersion()) return;
  applyPopEdits(data.saved, data.edits, data.asset);
  cachedFloodBins = null;
  cachedWardStats = null;
  cachedCoverageByWard = {};
  wardPopPixelCache.clear();
}

/** Ghi edits.json qua Apps Script (bucket không cho máy chủ ghi trực tiếp) */
async function writePopEdits(payload) {
  const content = JSON.stringify(payload);
  if (content.length > popEdits.MAX_CHARS) throw httpError(413, 'Danh sách vùng hiệu chỉnh quá lớn');
  const result = await callAppsScript({ action: 'savePopEdits' }, { action: 'savePopEdits', content });
  if (result.saved !== true) throw httpError(502, 'Apps Script chưa ghi được lên bucket (đã triển khai phiên bản mới của Code.gs chưa?)');
  popEdits.rememberPopEdits(payload);
}

const POP_NHA_TASK = 'gba/pop-nha-task.json';
const POP_NHA_PUBLIC = `${constants.GBA_GCS_BASE}pop-weights.csv`;
const POP_NHA_MIN_BYTES = 8000000;

function popNhaPeople() {
  try {
    const manifest = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'public', 'data', 'gba', 'pop-nha.json'), 'utf8'));
    return manifest.people || null;
  } catch (err) {
    return null;
  }
}

async function popNhaCsvInfo() {
  const upload = 'Giải nén rồi tải CSV không nén:\n'
    + 'gunzip -c public/data/gba/pop-weights.csv.gz > /tmp/pop-weights.csv\n'
    + 'gcloud storage cp /tmp/pop-weights.csv gs://hue-infra-data-us/gba/pop-weights.csv --content-type=text/csv';
  try {
    const meta = await gcsWrite.objectMeta('gba/pop-weights.csv');
    if (!meta) return { ok: false, message: `Chưa thấy file trên bucket. ${upload}` };
    const enc = meta.contentEncoding || '';
    const type = meta.contentType || '';
    if (enc.includes('gzip') || type.includes('gzip') || (meta.size > 0 && meta.size < POP_NHA_MIN_BYTES)) {
      return { ok: false, message: `File trên bucket có vẻ còn nén hoặc quá nhỏ (${meta.size} byte). Earth Engine cần CSV không nén, cột longitude,latitude,people. ${upload}` };
    }
    return { ok: true, bytes: meta.size, md5: meta.md5, updated: meta.updated };
  } catch (err) {
    try {
      const res = await axios.head(POP_NHA_PUBLIC, { timeout: 8000, validateStatus: () => true });
      const len = Number(res.headers['content-length'] || 0);
      if (res.status !== 200) return { ok: false, message: `Chưa thấy file trên bucket. ${upload}` };
      if (len > 0 && len < POP_NHA_MIN_BYTES) {
        return { ok: false, message: `File trên bucket có vẻ còn nén hoặc quá nhỏ (${len} byte). Earth Engine cần CSV không nén, cột longitude,latitude,people. ${upload}` };
      }
      return { ok: true, bytes: len, md5: '', updated: '' };
    } catch (headErr) {
      return { ok: false, message: `Không kiểm tra được file CSV: ${err.message}` };
    }
  }
}

async function readPopNhaTask() {
  try {
    const row = await gcsWrite.readJson(POP_NHA_TASK);
    if (!row) return null;
    const data = typeof row.data === 'string' ? JSON.parse(row.data) : row.data;
    if (!data || typeof data !== 'object') return null;
    return { ...data, _generation: row.generation };
  } catch (err) {
    return null;
  }
}

function withPopNhaText(rec, extra = {}) {
  const next = { ...rec, message: '' };
  delete next._generation;
  delete next._claimed;
  next.message = popNhaStatusText(next);
  return { saved: true, ...next, ...extra };
}

function isBusyRecord(rec) {
  if (!rec) return false;
  if (rec.state === 'STARTING' && Date.now() - Number(rec.at) < 120000) return true;
  return (rec.phase === 'table' || rec.phase === 'image') && !!rec.task && popWatch.isBusyState(rec.state);
}

async function savePopNha(rec, generation) {
  const body = withPopNhaText(rec);
  try {
    const written = await gcsWrite.putJson(POP_NHA_TASK, JSON.stringify(body), generation || undefined);
    return { ...body, _generation: written.generation };
  } catch (err) {
    if (err.code !== 'GEN') throw err;
    const other = await readPopNhaTask();
    return other ? withPopNhaText(other) : body;
  }
}

function adoptTableTask(task, prev, csv) {
  return {
    phase: 'table',
    task: task.id,
    asset: popWatch.assetOfTask(task),
    state: task.state || 'RUNNING',
    at: Number(task.created) || (prev && prev.at) || Date.now(),
    people: popNhaPeople(),
    liveTable: (prev && prev.liveTable) || POP_NHA_TABLE,
    liveImage: (prev && prev.liveImage) || '',
    imageMd5: (prev && prev.imageMd5) || '',
    imageCsvMd5: (prev && prev.imageCsvMd5) || '',
    csvMd5: (prev && prev.csvMd5) || (csv && csv.md5) || '',
    csvUpdated: (prev && prev.csvUpdated) || (csv && csv.updated) || '',
    ingestedMd5: (prev && prev.ingestedMd5) || '',
    ingestedUpdated: (prev && prev.ingestedUpdated) || '',
    error: task.error || '',
    description: task.description || '',
    started: task.started || null,
    updated: task.updated || null,
    adopted: true,
    note: ''
  };
}

function adoptImageTask(task, prev) {
  return {
    phase: 'image',
    task: task.id,
    asset: popWatch.imageAssetOfTask(task),
    state: task.state || 'RUNNING',
    at: Number(task.created) || (prev && prev.at) || Date.now(),
    people: popNhaPeople(),
    promote: false,
    liveTable: (prev && prev.liveTable) || POP_NHA_TABLE,
    liveImage: (prev && prev.liveImage) || '',
    imageMd5: (prev && prev.imageMd5) || '',
    imageCsvMd5: (prev && prev.imageCsvMd5) || '',
    csvMd5: (prev && prev.csvMd5) || '',
    csvUpdated: (prev && prev.csvUpdated) || '',
    ingestedMd5: (prev && prev.ingestedMd5) || '',
    ingestedUpdated: (prev && prev.ingestedUpdated) || '',
    error: task.error || '',
    description: task.description || '',
    started: task.started || null,
    updated: task.updated || null,
    adopted: true,
    note: ''
  };
}

async function maybeStartImage(rec, csv, activeImage) {
  if (!optsAllowsImage(rec, csv, activeImage)) return rec;
  try {
    return await claimAndBegin('image', rec, csv);
  } catch (err) {
    if (err.code === 'NO_TABLE') return rec;
    throw err;
  }
}

function optsAllowsImage(rec, csv, activeImage) {
  if (activeImage && popWatch.isBusyState(activeImage.state)) return false;
  if (!rec || (rec.state !== 'TABLE_READY' && rec.state !== 'ASSET_READY')) return false;
  if (!rec.ingestedMd5 || !csv || rec.ingestedMd5 !== csv.md5) return false;
  return rec.imageMd5 !== rec.ingestedMd5;
}

function cronAuthorized(req) {
  const secret = process.env.CRON_SECRET || '';
  if (!secret) return false;
  const header = String((req.headers && (req.headers.authorization || req.headers.Authorization)) || '');
  return header === `Bearer ${secret}`;
}

async function popNhaSnapshot() {
  const out = { assets: null, tasks: [] };
  try { out.assets = await popNhaAssets(); } catch (err) { out.assetsError = err.message; }
  try {
    const tasks = await listRecentTasks(40);
    out.tasks = tasks.filter(t => popWatch.isPopTableTask(t) || /Pixel-danso-nha|QH-Hue_Pixel-danso/i.test(`${t.description} ${t.id}`)).slice(0, 8);
    out.queued = tasks.filter(t => t.state === 'READY' || t.state === 'RUNNING').length;
  } catch (err) { out.tasksError = err.message; }
  return out;
}

async function cancelPopNha(rec) {
  if (!rec || !rec.task) return;
  try { await cancelGeeTask(rec.task); } catch (err) { /* tác vụ đã xong hoặc mã cũ */ }
}

async function beginPopNha(phase, extra = {}) {
  const started = await startPopNhaTask(phase, extra.liveTable, extra.liveImage);
  return {
      phase,
      task: started.task,
      asset: started.asset,
      promote: false,
      state: 'READY',
      at: Date.now(),
      people: popNhaPeople(),
      restarts: extra.restarts || 0,
      note: '',
      liveTable: extra.liveTable || POP_NHA_TABLE,
      liveImage: extra.liveImage || '',
      csvMd5: extra.csvMd5 || '',
      csvUpdated: extra.csvUpdated || '',
      ingestedMd5: extra.ingestedMd5 || '',
      ingestedUpdated: extra.ingestedUpdated || '',
      imageMd5: extra.imageMd5 || '',
      imageCsvMd5: extra.imageCsvMd5 || ''
  };
}

async function claimAndBegin(phase, rec, csv) {
  const claim = {
    phase,
    state: 'STARTING',
    at: Date.now(),
    task: '',
    people: popNhaPeople(),
    liveTable: (rec && rec.liveTable) || POP_NHA_TABLE,
    liveImage: (rec && rec.liveImage) || '',
    csvMd5: (csv && csv.md5) || '',
    csvUpdated: (csv && csv.updated) || '',
    ingestedMd5: (rec && rec.ingestedMd5) || '',
    ingestedUpdated: (rec && rec.ingestedUpdated) || '',
    imageMd5: (rec && rec.imageMd5) || '',
    imageCsvMd5: phase === 'image' ? ((csv && csv.md5) || '') : ((rec && rec.imageCsvMd5) || ''),
    note: ''
  };
  let generation = '';
  try {
    const match = rec && rec._generation ? rec._generation : (rec ? undefined : '0');
    const written = await gcsWrite.putJson(
      POP_NHA_TASK,
      JSON.stringify(withPopNhaText(claim)),
      match
    );
    generation = written.generation;
  } catch (err) {
    if (err.code === 'GEN') {
      const other = await readPopNhaTask();
      return other ? { ...other, _claimed: false } : { ...claim, _claimed: false };
    }
    throw err;
  }
  const started = await beginPopNha(phase, claim);
  return { ...started, _generation: generation, _claimed: true };
}

/**
 * Theo dõi CSV và tác vụ nạp. Tác vụ READY hoặc RUNNING không bị hủy.
 * Bấm lại khi đang chạy chỉ trả tác vụ đó. Bảng đang dùng không bị xóa trước khi bảng mới xong.
 */
async function advancePopNha(opts = {}) {
  const csv = await popNhaCsvInfo();
  if (!csv.ok) return { saved: true, phase: 'csv', state: 'NEED_CSV', message: csv.message, ...(await popNhaSnapshot()) };
  let rec = await readPopNhaTask();
  if (rec && rec.liveTable) setActivePopTable(rec.liveTable);
  if (rec && rec.liveImage) setActivePopImage(rec.liveImage);
  let activeTable = null;
  let activeImage = null;
  let tasksKnown = true;
  try {
    const recent = await listRecentTasks(40);
    activeTable = popWatch.pickActiveTask(recent);
    activeImage = popWatch.pickActiveImage(recent);
  } catch (err) {
    activeTable = null;
    activeImage = null;
    tasksKnown = false;
  }
  if (opts.cancel) {
    await cancelPopNha(rec);
    const stopped = {
      phase: 'idle', state: 'CANCELLED', task: rec && rec.task, asset: rec && rec.asset,
      at: Date.now(), people: popNhaPeople(), error: '', note: '',
      liveTable: (rec && rec.liveTable) || POP_NHA_TABLE,
      ingestedMd5: (rec && rec.ingestedMd5) || '',
      ingestedUpdated: (rec && rec.ingestedUpdated) || ''
    };
    const body = await savePopNha(stopped, rec && rec._generation);
    return { ...body, ...(await popNhaSnapshot()) };
  }
  const needKnown = !activeTable && (
    !rec || !rec.ingestedMd5 || (rec.task === popWatch.KNOWN_TASK && popWatch.isBusyState(rec.state))
  );
  if (needKnown) {
    try {
      const known = await getTaskState(popWatch.KNOWN_TASK);
      if (known && (known.state === 'READY' || known.state === 'RUNNING')) {
        activeTable = known;
        tasksKnown = true;
      }
    } catch (err) { /* mã đang chạy không đọc được thì không nạp thêm */ }
  }
  const imageBusy = rec && rec.phase === 'image' && isBusyRecord(rec);
  if (activeTable && !imageBusy && (!rec || rec.task !== activeTable.id || !isBusyRecord(rec))) {
    rec = { ...adoptTableTask(activeTable, rec, csv), _generation: rec && rec._generation };
  } else if (activeImage && !(activeTable && popWatch.isBusyState(activeTable.state)) && (!rec || rec.task !== activeImage.id || !isBusyRecord(rec))) {
    rec = { ...adoptImageTask(activeImage, rec), _generation: rec && rec._generation };
  }
  const busy = isBusyRecord(rec)
    || !!(activeTable && popWatch.isBusyState(activeTable.state))
    || !!(activeImage && popWatch.isBusyState(activeImage.state));
  const askStart = !!(opts.rebuild || opts.restart || opts.start || opts.watch);
  if (!tasksKnown && !busy && askStart) {
    const held = rec && rec.phase !== 'idle' ? rec : {
      phase: 'idle', state: 'IDLE', people: popNhaPeople(), at: Date.now(), note: '',
      liveTable: (rec && rec.liveTable) || POP_NHA_TABLE,
      ingestedMd5: (rec && rec.ingestedMd5) || '',
      ingestedUpdated: (rec && rec.ingestedUpdated) || ''
    };
    const heldBody = withPopNhaText(held);
    heldBody.message = `${heldBody.message} Chưa đọc được danh sách tác vụ nên chưa nạp thêm.`;
    return { ...heldBody, ...(await popNhaSnapshot()) };
  }
  if (!busy && opts.rebuild) {
    rec = await claimAndBegin('table', rec, csv);
  } else if (!busy && opts.restart) {
    rec = await claimAndBegin('image', rec, csv);
  } else if (!busy && opts.start && (!rec || rec.phase === 'idle')) {
    rec = await claimAndBegin('table', rec, csv);
  } else if (!busy && opts.watch && popWatch.csvChanged(rec, csv)) {
    rec = await claimAndBegin('table', rec, csv);
  } else if (!busy && opts.watch && (!rec || !rec.ingestedMd5)) {
    const assets = await popNhaAssets().catch(() => null);
    if (assets && assets.table) {
      rec = {
        ...(rec || {}),
        phase: 'ready',
        state: 'TABLE_READY',
        liveTable: (rec && rec.liveTable) || POP_NHA_TABLE,
        ingestedMd5: csv.md5,
        ingestedUpdated: csv.updated,
        popFromTable: true,
        at: (rec && rec.at) || Date.now(),
        people: popNhaPeople(),
        error: '',
        note: ''
      };
    } else {
      rec = await claimAndBegin('table', rec, csv);
    }
  }
  if (rec && rec.phase === 'idle') rec = null;
  if (rec && rec.phase === 'ready' && rec.state !== 'TABLE_READY' && !(opts.watch && optsAllowsImage(rec, csv, activeImage))) {
    await loadNha();
    const ready = getGeeContext('b');
    const kept = {
      liveTable: rec.liveTable || POP_NHA_TABLE,
      ingestedMd5: rec.ingestedMd5 || '',
      ingestedUpdated: rec.ingestedUpdated || '',
      _generation: rec._generation
    };
    if (ready.popSource === 'nha' && !ready.popFromTable) {
      rec = {
        ...kept,
        phase: 'ready', state: 'ASSET_READY', asset: POP_NHA_ASSET, popSource: 'nha',
        people: rec.people || popNhaPeople(), at: rec.at || Date.now(), note: ''
      };
      const body = await savePopNha(rec, rec._generation);
      return { ...body, ...(await popNhaSnapshot()) };
    }
    rec = {
      ...rec,
      ...kept,
      phase: 'image',
      state: 'ASSET_MISSING',
      popFromTable: !!ready.popTableReady,
      error: '',
      note: ''
    };
    const missing = await savePopNha(rec, rec._generation);
    return { ...missing, ...(await popNhaSnapshot()) };
  }
  if (rec && rec.task && (rec.phase === 'table' || rec.phase === 'image')) {
    let t;
    try {
      t = await getTaskState(rec.task);
    } catch (err) {
      t = { state: rec.state || 'UNKNOWN', error: err.message || '' };
    }
    const generation = rec._generation;
    const liveTable = rec.liveTable || POP_NHA_TABLE;
    const ingestedMd5 = rec.ingestedMd5 || '';
    const ingestedUpdated = rec.ingestedUpdated || '';
    rec = {
      ...rec,
      state: t.state,
      error: t.error || '',
      description: t.description || rec.description || '',
      started: t.started,
      updated: t.updated,
      people: rec.people || popNhaPeople(),
      liveTable,
      ingestedMd5,
      ingestedUpdated,
      note: '',
      _generation: generation
    };
    if (t.state === 'COMPLETED' && rec.phase === 'table') {
      const asset = rec.asset || POP_NHA_TABLE;
      const startedMd5 = rec.csvMd5 || '';
      const startedUpdated = rec.csvUpdated || '';
      setActivePopTable(asset);
      rec = {
        phase: 'ready',
        state: 'TABLE_READY',
        task: rec.task,
        asset,
        liveTable: asset,
        csvMd5: startedMd5,
        csvUpdated: startedUpdated,
        ingestedMd5: startedMd5 || csv.md5 || '',
        ingestedUpdated: startedUpdated || csv.updated || '',
        at: Date.now(),
        people: popNhaPeople(),
        popFromTable: true,
        error: '',
        note: '',
        _generation: generation
      };
      const drifted = !!(csv.md5 && startedMd5 && (
        csv.md5 !== startedMd5 || String(csv.updated || '') !== String(startedUpdated || '')
      ));
      if (drifted) rec = await claimAndBegin('table', rec, csv);
    } else if (t.state === 'COMPLETED' && rec.phase === 'image') {
      const asset = rec.asset || POP_NHA_ASSET;
      setActivePopImage(asset);
      rec = {
        phase: 'ready',
        state: 'ASSET_READY',
        task: rec.task,
        asset,
        at: Date.now(),
        people: popNhaPeople(),
        popFromTable: true,
        liveTable,
        liveImage: asset,
        ingestedMd5,
        ingestedUpdated,
        imageMd5: rec.imageCsvMd5 || ingestedMd5 || csv.md5 || '',
        imageCsvMd5: rec.imageCsvMd5 || '',
        csvMd5: rec.csvMd5 || '',
        csvUpdated: rec.csvUpdated || '',
        error: '',
        note: '',
        _generation: generation
      };
    } else if (t.state === 'FAILED' || t.state === 'CANCELLED') {
      const stopped = await savePopNha(rec, generation);
      return { ...stopped, ...(await popNhaSnapshot()) };
    }
  }
  if (rec && rec._claimed === false) {
    return { ...withPopNhaText(rec), ...(await popNhaSnapshot()) };
  }
  if (opts.watch && rec && !isBusyRecord(rec)) {
    rec = await maybeStartImage(rec, csv, activeImage);
  }
  if (rec && rec._claimed === false) {
    return { ...withPopNhaText(rec), ...(await popNhaSnapshot()) };
  }
  if (!rec) {
    return withPopNhaText({
      phase: 'idle', state: 'IDLE', people: popNhaPeople(), at: Date.now(), note: '',
      liveTable: POP_NHA_TABLE
    }, await popNhaSnapshot());
  }
  const body = await savePopNha(rec, rec._generation);
  return { ...body, ...(await popNhaSnapshot()) };
}

// ============================ HÌNH HỌC PHƯỜNG ============================

function isPointInPolygon(point, vs) {
  const x = point[0], y = point[1];
  let inside = false;
  for (let i = 0, j = vs.length - 1; i < vs.length; j = i++) {
    const xi = vs[i][0], yi = vs[i][1];
    const xj = vs[j][0], yj = vs[j][1];
    const intersect = ((yi > y) !== (yj > y)) && (x < (xj - xi) * (y - yi) / (yj - yi) + xi);
    if (intersect) inside = !inside;
  }
  return inside;
}

function isPointInPolygonRings(point, rings) {
  if (!rings || !rings[0] || !isPointInPolygon(point, rings[0])) return false;
  for (let i = 1; i < rings.length; i++) {
    if (isPointInPolygon(point, rings[i])) return false;
  }
  return true;
}

/**
 * Ranh giới phường từ GEE có thể là GeometryCollection (lẫn LineString).
 * Quy về Polygon / MultiPolygon để mọi phép kiểm tra điểm-trong-phường thống nhất.
 */
function normalizeWardGeometry(geometry) {
  if (!geometry) return null;
  const polygons = [];
  const collect = (g) => {
    if (!g) return;
    if (g.type === 'Polygon' && Array.isArray(g.coordinates)) polygons.push(g.coordinates);
    else if (g.type === 'MultiPolygon' && Array.isArray(g.coordinates)) g.coordinates.forEach(p => polygons.push(p));
    else if (g.type === 'GeometryCollection') (g.geometries || []).forEach(collect);
  };
  collect(geometry);
  if (polygons.length === 0) return null;
  if (polygons.length === 1) return { type: 'Polygon', coordinates: polygons[0] };
  return { type: 'MultiPolygon', coordinates: polygons };
}

function checkPointInGeoJSONGeometry(ptLng, ptLat, geometry) {
  const geom = (geometry && (geometry.type === 'Polygon' || geometry.type === 'MultiPolygon'))
    ? geometry
    : normalizeWardGeometry(geometry);
  if (!geom) return false;
  const pt = [ptLng, ptLat];
  try {
    if (geom.type === 'Polygon') return isPointInPolygonRings(pt, geom.coordinates);
    return geom.coordinates.some(rings => isPointInPolygonRings(pt, rings));
  } catch (e) {}
  return false;
}

function geometryBBox(geometry) {
  if (!geometry) return null;
  const polys = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  (polys || []).forEach(rings => (rings[0] || []).forEach(([x, y]) => {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }));
  return Number.isFinite(minX) ? [minX, minY, maxX, maxY] : null;
}

/** Khoảng cách mét (haversine) */
function distMeters(lat1, lng1, lat2, lng2) {
  const R = 6371000;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2
    + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
}

/** Diện tích polygon GeoJSON (m²) — equirectangular gần đúng */
function geoJsonAreaM2(geometry) {
  if (!geometry || !geometry.coordinates) return 0;
  const ringArea = (ring) => {
    if (!ring || ring.length < 3) return 0;
    const lat0 = ring.reduce((s, p) => s + p[1], 0) / ring.length;
    const mPerDegLat = 111320;
    const mPerDegLng = 111320 * Math.cos((lat0 * Math.PI) / 180);
    let sum = 0;
    for (let i = 0; i < ring.length - 1; i++) {
      const x1 = ring[i][0] * mPerDegLng;
      const y1 = ring[i][1] * mPerDegLat;
      const x2 = ring[i + 1][0] * mPerDegLng;
      const y2 = ring[i + 1][1] * mPerDegLat;
      sum += x1 * y2 - x2 * y1;
    }
    return Math.abs(sum) / 2;
  };
  try {
    if (geometry.type === 'Polygon') return ringArea(geometry.coordinates[0]);
    if (geometry.type === 'MultiPolygon') {
      return geometry.coordinates.reduce((s, poly) => s + ringArea(poly[0]), 0);
    }
  } catch (e) {}
  return 0;
}

/**
 * Ước lượng % độ phủ BỔ SUNG khi đặt hạ tầng tại (lat,lng):
 * = diện tích (buffer ∩ phường − đã phủ bởi cùng loại) / diện tích phường × 100.
 * Bán kính mặc định 1000m; phần chồng buffer cùng loại bị loại → thường chỉ vài %.
 */
function estimateCoverageAddPct({ lat, lng, radius, wardGeometry, wardArea = geoJsonAreaM2(wardGeometry), existingSameType }) {
  const R = Math.max(50, Number(radius) || 1000);
  if (!wardArea || wardArea <= 0 || lat == null || lng == null) return 0;

  const bufferArea = Math.PI * R * R;
  const rings = 5;
  const perRing = 16;
  let sampleTotal = 0;
  let sampleNewInWard = 0;

  // Chỉ công trình đủ gần mới có thể chồng lên buffer ứng viên
  const nearby = (existingSameType || []).filter(ex => ex.lat != null && ex.lng != null
    && distMeters(lat, lng, Number(ex.lat), Number(ex.lng)) <= R + Math.max(50, Number(ex.radius) || R));

  const isCoveredByExisting = (pLat, pLng) => {
    for (const ex of nearby) {
      const rEx = Math.max(50, Number(ex.radius) || Number(ex.banKinh) || R);
      if (distMeters(pLat, pLng, Number(ex.lat), Number(ex.lng)) <= rEx) return true;
    }
    return false;
  };

  const consider = (sLat, sLng) => {
    sampleTotal += 1;
    if (!checkPointInGeoJSONGeometry(sLng, sLat, wardGeometry)) return;
    if (isCoveredByExisting(sLat, sLng)) return;
    sampleNewInWard += 1;
  };

  consider(lat, lng);
  for (let ring = 1; ring <= rings; ring++) {
    const r = (R * ring) / rings;
    for (let k = 0; k < perRing; k++) {
      const ang = (2 * Math.PI * k) / perRing + (ring % 2) * (Math.PI / perRing);
      const dLat = (r * Math.cos(ang)) / 111320;
      const dLng = (r * Math.sin(ang)) / (111320 * Math.max(0.2, Math.cos((lat * Math.PI) / 180)));
      consider(lat + dLat, lng + dLng);
    }
  }

  if (sampleTotal <= 0) return 0;
  const netAreaInWard = (sampleNewInWard / sampleTotal) * bufferArea;
  const pct = (Math.min(netAreaInWard, wardArea) / wardArea) * 100;
  return Number(Math.min(100, Math.max(0, pct)).toFixed(1));
}

// ============================ ĐỀ XUẤT CHUYỂN ĐỔI QUỸ ĐẤT (CSD) ============================
// Dùng chung cho popup khu đất (analyzeCSD), bảng chi tiết phường (getWardStats) và lớp minh chứng (explainCSD)

// Đếm pixel trên lưới gốc của raster phân bổ dân cư (Pixel-danso) — phép đếm và lớp ảnh minh chứng dùng cùng lưới này
// Tổng pixel dân cư của phường không đổi theo dữ liệu công trình
const wardPopPixelCache = new Map();
let popPixelSizeCache = null;

function wardPixCacheKey(ctx, name) {
  return `${ctx.popPeople ? 'nha' : getPopEditsVersion()}|${name}`;
}

function covMemKey(scenario, name, people) {
  return `${scenario}:${name}${people ? '|nha' : ''}`;
}

/** Kích thước ô lưới (m) của raster dân cư gốc */
async function popPixelSize(popProjection) {
  if (popPixelSizeCache == null) {
    popPixelSizeCache = round1(Number(await eeEvaluate(popProjection.nominalScale())) || 0);
  }
  return popPixelSizeCache;
}

/**
 * Số dân tối đa 1 khu đất/công trình đáp ứng = diện tích ÷ chỉ tiêu m²/người của loại (chỉ tiêu tổng như bảng phường; THPT theo chỉ tiêu riêng;
 * công viên theo hạng: khu vực / đô thị → cây xanh đô thị, vườn hoa → cây xanh đơn vị ở).
 * capacity = null: chưa rõ diện tích (0) hoặc QCVN không quy định chỉ tiêu cho loại/địa bàn → không giới hạn.
 */
function capacityByQuota(item, size, profile) {
  const code = constants.resolveTypeCode(item);
  const quota = constants.isThptItem(item)
    ? (constants.baseQuota('THPT', profile) || 0)
    : code === '1-CV'
      ? (constants.baseQuota(constants.parkTier({ ...item, size }).urban ? 'CV_DT' : 'CV_DV', profile) || 0)
      : constants.quotaFor(code, profile);
  return { quota, capacity: quota > 0 && size > 0 ? Math.floor(size / quota) : null };
}

const capByCapacity = (pop, capacity) => (capacity == null ? pop : Math.min(pop, capacity));

/** Bán kính vùng phục vụ của khu đất khi xét loại `code`: theo quy chuẩn của loại và hồ sơ phường/xã */
function csdCandidateRadius(csd, code, profile) {
  if (code === '1-CV') return constants.parkTier({ type: code, size: csd.size }).radius;
  return constants.unitRadius(code, profile);
}

// ============================ MẠNG LƯỚI: TRẠM XE BUÝT, TRỤ SỞ PCCC, NHÀ TANG LỄ - NGHĨA TRANG ============================

const networkItemsOf = (list, code) => list.filter(it => it.type === code && isApprovedStatus(it.status) && it.lat != null && it.lng != null);
const isCemetery = (it) => String(it.ntKind || constants.ntKind(it)).startsWith('cemetery');

/**
 * Trạm của phường cách trạm gần nhất > gapMax (Mục 2.8.3.3: khu trung tâm ≤ 600 m); trạm cách < gapIgnore
 * coi là cặp trạm 2 chiều đường nên không tính là trạm kế cận
 */
function busGaps(stopsInWard, allStops) {
  const { gapMax, gapIgnore } = constants.networkConfig['13-BUS'];
  const out = [];
  stopsInWard.forEach(s => {
    let nearest = Infinity;
    allStops.forEach(o => {
      if (o === s) return;
      const d = distMeters(Number(s.lat), Number(s.lng), Number(o.lat), Number(o.lng));
      if (d >= gapIgnore && d < nearest) nearest = d;
    });
    if (nearest > gapMax) out.push({ id: s.id, name: s.name, lat: s.lat, lng: s.lng, nearestM: Number.isFinite(nearest) ? Math.round(nearest) : null });
  });
  return out;
}

const networkSlim = (it) => ({
  id: it.id, name: it.name, type: it.type, lat: it.lat, lng: it.lng,
  size: Number(it.size) || 0, radius: Number(it.radius) || 0, status: it.status,
  ...(it.type === '11-NT' ? { ntKind: it.ntKind || constants.ntKind(it) } : {})
});

/** Tóm tắt mạng lưới của 1 phường: approved = công trình đã duyệt trong phường, pending = điểm chờ duyệt */
function wardNetworkSummary(approved, pending, allBusStops, profile) {
  const of = (code) => approved.filter(it => it.type === code);
  const bus = of('13-BUS');
  return {
    bus: bus.map(networkSlim),
    // Khoảng cách trạm ≤ 600 m chỉ áp dụng khu trung tâm đô thị → chỉ xét phường
    busGaps: profile === 'DT' ? busGaps(bus, allBusStops) : [],
    busGapCheck: profile === 'DT',
    pccc: of('10-PCCC').map(networkSlim),
    pcccRadius: constants.networkRadius({}, '10-PCCC', profile),
    nt: of('11-NT').map(networkSlim),
    pending: pending.map(networkSlim)
  };
}

/** Chỉ tiêu toàn thành phố: số nhà tang lễ (Mục 2.12.1.1) và diện tích nghĩa trang (Mục 2.12.2.1) theo dân số quy hoạch */
function cityNetworkSummary(list, cityPop) {
  const cfg = constants.networkConfig['11-NT'];
  const nt = networkItemsOf(list, '11-NT');
  const cemeteries = nt.filter(isCemetery);
  const kindCount = (k) => nt.filter(it => (it.ntKind || constants.ntKind(it)) === k).length;
  return {
    pop: cityPop,
    busCount: networkItemsOf(list, '13-BUS').length,
    pcccCount: networkItemsOf(list, '10-PCCC').length,
    funeralCount: kindCount('funeral'),
    funeralRequired: Math.max(1, Math.ceil(cityPop / cfg.funeralPopPer)),
    crematoriumCount: kindCount('crematorium'),
    cemeteryCount: cemeteries.length,
    cemeteryArea: Math.round(cemeteries.reduce((s, it) => s + (Number(it.size) || 0), 0)),
    cemeteryNoArea: cemeteries.filter(it => !(Number(it.size) > 0)).length,
    cemeteryRequired: Math.round(cityPop * cfg.cemeteryQuota)
  };
}

/** Độ phủ mạng lưới đã tính: { "HT:<phường>": { sig, payload } } */
let cachedNetworkCoverage = {};

function networkSignature(groups, popTag) {
  const parts = Object.keys(groups).map(k => `${k}:${groups[k].map(it => [it.id, it.lat, it.lng, it.radius].join('|')).sort().join(';')}`);
  return crypto.createHash('md5').update(`n1${popTag}#${parts.join('#')}`).digest('hex').slice(0, 12);
}

/**
 * Dân số phường nằm trong vùng phục vụ trạm xe buýt (500 m), trụ sở PCCC (3 km phường / 5 km xã — theo phường đang xét)
 * và trong khoảng cách an toàn nghĩa trang / cơ sở hỏa táng (Bảng 23). Mọi công trình toàn TP đều được xét (buffer vượt ranh phường)
 */
async function computeNetworkCoverage(ctx, wardGeometry, groups) {
  const { ee, popRasterNormalized, popScale, popPeople, popProjection } = ctx;
  const geom = ee.Geometry(wardGeometry);
  const empty = ee.Image(0).selfMask();
  const maskOf = (items) => items.length
    ? ee.Image(0).byte().paint(ee.FeatureCollection(items.map(it =>
      ee.Feature(ee.Geometry.Point([Number(it.lng), Number(it.lat)]).buffer(Number(it.radius))))), 1).selfMask()
    : empty;
  const pop = popRasterNormalized.select('DanSoPixelNormalized');
  const img = ee.Image.cat([
    pop.rename('total'),
    ...Object.keys(groups).map(k => pop.updateMask(maskOf(groups[k])).rename(k))
  ]);
  const regionOpts = { reducer: ee.Reducer.sum().unweighted(), geometry: geom, scale: popScale, maxPixels: 1e9 };
  if (popPeople) regionOpts.crs = popProjection;
  const res = (await eeEvaluate(img.reduceRegion(regionOpts))) || {};
  const total = Math.round(Number(res.total) || 0);
  const out = { popTotal: total };
  Object.keys(groups).forEach(k => {
    const p = Math.round(Number(res[k]) || 0);
    out[k] = { pop: p, pct: total > 0 ? round1(clamp((p / total) * 100, 0, 100)) : 0, count: groups[k].length };
  });
  return out;
}

// ============================ NHẬP ĐIỂM OPENSTREETMAP (ADMIN) ============================

const OSM_IMPORT_MAX = 4000;
// Cùng loại đã có trong dữ liệu gần hơn ngưỡng này (m) → coi là trùng, không đề xuất lại
// (trạm xe buýt nhỏ: cặp trạm 2 chiều đường cách nhau ~20–30 m vẫn là 2 trạm)
const OSM_DUP_M = { "13-BUS": 12, "10-PCCC": 80, "11-NT": 60 };
const OSM_REF_RE = /^OSM:(node|way|relation)\/\d{1,12}$/;

/** Điểm OSM trình duyệt gửi lên → điểm hợp lệ (đúng loại, trong 40 phường/xã, chưa có trong dữ liệu) kèm phường và bán kính.
 * 8-VH (thể thao): trùng khi cùng mã OSM, hoặc cùng tên và cách nhau < 80 m; ghi TrangThai = TRUE. */
function prepareOsmImport(rawItems, allDataList, evaluatedWards) {
  const stats = {};
  constants.NETWORK_CODES.forEach(c => { stats[c] = { received: 0, outside: 0, duplicate: 0, accepted: 0 }; });
  stats['8-VH'] = { received: 0, outside: 0, duplicate: 0, accepted: 0 };
  const known = allDataList.filter(it => (constants.isNetworkCode(it.type) || it.type === '8-VH') && it.lat != null && it.lng != null);
  const knownRefs = new Set();
  allDataList.forEach(it => {
    const m = String(it.note || '').match(/OSM:(node|way|relation)\/\d+/);
    if (m) knownRefs.add(m[0]);
  });
  const sportsExisting = [];
  allDataList.forEach(it => {
    const ref = String(it.note || '').match(/OSM:(node|way|relation)\/\d+/);
    if (it.type === '8-VH' && it.lat != null && it.lng != null) {
      sportsExisting.push({ name: it.name, lat: Number(it.lat), lng: Number(it.lng), note: it.note });
    } else if (ref) sportsExisting.push({ name: '', note: it.note });
  });
  const accepted = [];
  const sportsRaw = [];
  rawItems.forEach(raw => {
    const type = String(raw && raw.type || '');
    if (type === '8-VH') { sportsRaw.push(raw); return; }
    if (!constants.isNetworkCode(type)) return;
    const st = stats[type];
    st.received++;
    const pt = parseCoordInBounds(raw.lat, raw.lng);
    const ref = String(raw.ref || '');
    if (!pt || !OSM_REF_RE.test(ref)) { st.outside++; return; }
    const ward = assignWardByGeometry(pt.lng, pt.lat, evaluatedWards);
    if (!ward) { st.outside++; return; }
    const near = (it) => it.type === type && distMeters(pt.lat, pt.lng, Number(it.lat), Number(it.lng)) < OSM_DUP_M[type];
    if (knownRefs.has(ref) || known.some(near) || accepted.some(near)) { st.duplicate++; return; }
    const name = sanitizeSheetText(raw.name, 150) || constants.networkConfig[type].label;
    const size = clamp(Math.round(Number(raw.size) || 0), 0, 1e7);
    const item = { type, name, ward, lat: pt.lat, lng: pt.lng, size, ref };
    item.radius = constants.standardRadius(item, constants.wardProfile(ward));
    accepted.push(item);
    st.accepted++;
  });
  const sportsCandidates = [];
  sportsRaw.forEach(raw => {
    const st = stats['8-VH'];
    st.received++;
    const pt = parseCoordInBounds(raw.lat, raw.lng);
    const ref = String(raw.ref || '');
    if (!pt || !OSM_REF_RE.test(ref)) { st.outside++; return; }
    const ward = assignWardByGeometry(pt.lng, pt.lat, evaluatedWards);
    if (!ward) { st.outside++; return; }
    const kind = String(raw.kind || '');
    const nhom = raw.nhom === 'Cấp đô thị' || osmSports.URBAN_KINDS.has(kind) ? 'Cấp đô thị' : 'Cấp DVO';
    const name = sanitizeSheetText(raw.name, 150) || (osmSports.LEISURE_VI[kind] || 'Công trình thể thao');
    sportsCandidates.push({
      type: '8-VH',
      name,
      ward,
      lat: pt.lat,
      lng: pt.lng,
      size: clamp(Math.round(Number(raw.size) || 0), 0, 1e7),
      ref,
      nhom,
      nhomHaTang: nhom,
      note: sanitizeSheetText(raw.note, 400) || osmSports.sportNote({}, kind || 'pitch', ref),
      approved: true,
      kind
    });
  });
  const { kept, skipped } = osmSports.dedupeSports(sportsCandidates, sportsExisting);
  skipped.forEach(() => { stats['8-VH'].duplicate++; });
  kept.forEach(item => {
    item.radius = constants.standardRadius(item, constants.wardProfile(item.ward));
    accepted.push(item);
    stats['8-VH'].accepted++;
  });
  return { accepted, stats };
}

/** Công trình cùng loại đã duyệt (toàn TP, kể cả phường bên cạnh) có buffer chạm tới buffer ứng viên */
function nearbySameType(approvedAll, code, lat, lng, radius) {
  return approvedAll.filter(it => metricCode(it) === code
    && distMeters(lat, lng, Number(it.lat), Number(it.lng)) <= radius + (Number(it.radius) || radius));
}

/** Buffer ứng viên ∩ phường, và phần còn trống = (buffer − hợp các buffer cùng loại) ∩ phường */
function candidateGeometries(ee, { lat, lng, radius, existing, ward }) {
  const wardGeom = ee.Geometry(ward.geometry);
  const buffer = ee.Geometry.Point([lng, lat]).buffer(radius);
  const covered = existing.length > 0
    ? ee.FeatureCollection(existing.map(it =>
      ee.Feature(ee.Geometry.Point([Number(it.lng), Number(it.lat)]).buffer(Number(it.radius) || radius))
    )).geometry()
    : null;
  const net = covered ? buffer.difference(covered, 1) : buffer;
  return { bufferInWard: buffer.intersection(wardGeom, 1), net: net.intersection(wardGeom, 1) };
}

/**
 * Đếm pixel dân cư của nhiều vùng trong 1 lần gọi GEE: [{ key, geometry }] → { key: số pixel }.
 * popRasterNative giữ phép chiếu gốc nên không truyền scale: GEE đếm đúng từng ô của raster gốc.
 */
async function countPopPixels(ctx, regions) {
  if (!regions.length) return {};
  const { ee } = ctx;
  return countPopPixelsFc(ctx, ee.FeatureCollection(regions.map(r => ee.Feature(r.geometry, { k: r.key }))));
}

/** Như countPopPixels nhưng nhận sẵn FeatureCollection có thuộc tính k. Nhà ở cộng số người; pixel cũ đếm ô. */
async function countPopPixelsFc(ctx, fc) {
  const { ee, popRasterNative, popRasterNormalized, popPeople, popScale, popProjection } = ctx;
  const img = popPeople ? popRasterNormalized.rename('pix') : popRasterNative;
  const prop = popPeople ? 'sum' : 'count';
  const opts = {
    collection: fc,
    reducer: popPeople ? ee.Reducer.sum().unweighted() : ee.Reducer.count(),
    tileScale: 4
  };
  if (popPeople) {
    opts.scale = popScale;
    opts.crs = popProjection;
  }
  const reduced = img.reduceRegions(opts).map(f => ee.Feature(null, { k: f.get('k'), n: f.get(prop) }));
  const res = (await eeEvaluate(reduced)) || {};
  const out = {};
  (res.features || []).forEach(f => {
    const p = f.properties || {};
    out[p.k] = Number(p.n) || 0;
  });
  return out;
}

/**
 * Pixel dân cư phần còn trống của nhiều ứng viên + tổng pixel các phường wardKeys: { c<i>: số pixel, "w:<phường>": số pixel }.
 * Tính bằng raster thay cho hình học của candidateGeometries().net (kết quả tương đương ở mức pixel): mỗi loại vẽ 1 ảnh
 * "đã phục vụ" từ buffer công trình cùng loại, ứng viên chỉ cộng pixel có dân × chưa phục vụ trong vòng tròn của mình,
 * nhóm theo mã phường (ảnh tô ranh) rồi lấy nhóm đúng phường ứng viên. Chi phí không tăng theo số công trình lân cận.
 */
async function countCandidatePixels(ctx, candidates, wardKeys) {
  const { ee, wardVectorParsed, popProjection, popRasterNative, popRasterNormalized, popPeople, popScale } = ctx;
  const names = wardVectorParsed.aggregate_array('tenXa');
  const wardId = ee.Image(0).int().paint(wardVectorParsed.map(f => f.set('wi', names.indexOf(f.get('tenXa')).add(1))), 'wi').rename('w');
  // Pixel cũ: đếm ô có dân. Nhà ở: cộng số người trong ô.
  const pix = popPeople ? popRasterNormalized.rename('pix') : populatedPixels(popRasterNative);
  const reducer = ee.Reducer.sum().unweighted().group({ groupField: 1, groupName: 'w' });
  const reduceOpts = { reducer, crs: popProjection, scale: popPeople ? popScale : POP_SCALE_M, tileScale: 4 };

  const byCode = new Map();
  candidates.forEach((c, i) => {
    if (!byCode.has(c.code)) byCode.set(c.code, { items: [], existing: new Set(), radius: Number(c.radius) || 0 });
    const g = byCode.get(c.code);
    g.items.push(ee.Feature(ee.Geometry.Point([Number(c.lng), Number(c.lat)]).buffer(Number(c.radius)), { k: `c${i}` }));
    c.existing.forEach(it => g.existing.add(it));
  });
  const parts = [...byCode.values()].map(g => {
    const covered = g.existing.size
      ? ee.Image(0).byte().paint(ee.FeatureCollection([...g.existing].map(it =>
        ee.Feature(ee.Geometry.Point([Number(it.lng), Number(it.lat)]).buffer(Number(it.radius) || g.radius)))), 1)
      : ee.Image(0).byte();
    return pix.multiply(covered.not()).addBands(wardId)
      .reduceRegions({ collection: ee.FeatureCollection(g.items), ...reduceOpts })
      .map(f => ee.Feature(null, { k: f.get('k'), groups: f.get('groups') }));
  });
  let rows = parts.reduce((acc, fc) => (acc ? acc.merge(fc) : fc), null);
  if (wardKeys.length) {
    const totals = ee.Feature(null, pix.addBands(wardId).reduceRegion({
      ...reduceOpts, geometry: wardVectorParsed.geometry(100).bounds(100), maxPixels: 1e9
    })).set('k', 'wards');
    rows = rows ? rows.merge(ee.FeatureCollection([totals])) : ee.FeatureCollection([totals]);
  }
  if (!rows) return {};
  const [wardNames, fc] = await Promise.all([eeEvaluate(names), eeEvaluate(rows)]);
  const sumIn = (groups, wardName) => {
    const hit = (groups || []).find(g => (wardNames || [])[Number(g.w) - 1] === wardName);
    return hit ? Number(hit.sum) || 0 : 0;
  };
  const out = {};
  ((fc && fc.features) || []).forEach(f => {
    const p = f.properties || {};
    if (p.k === 'wards') wardKeys.forEach(name => { out[`w:${name}`] = sumIn(p.groups, name); });
    else out[p.k] = sumIn(p.groups, candidates[Number(String(p.k).slice(1))].ward.name);
  });
  return out;
}

// Đổi khi đổi cách đếm của countCandidatePixels để bỏ số đếm cũ đã lưu
const CANDIDATE_ALGO = 'r2';

/** Chữ ký số đếm của 1 ứng viên: đổi khi vị trí, bán kính, loại, phường, công trình cùng loại lân cận hoặc bản dân cư đổi */
function candidateSig(c, pop) {
  const near = c.existing.map(it => `${it.lat},${it.lng},${Number(it.radius) || 0}`).sort().join(';');
  return statsStore.md5([CANDIDATE_ALGO, pop, c.code, c.lat, c.lng, c.radius, c.ward.name, near].join('|')).slice(0, 16);
}

/** Ngữ cảnh chỉ tiêu của phường: dân số quy hoạch + diện tích hiện có theo nhóm (giống cột quy mô của bảng phường) */
function buildWardContext(wardFeat, approvedItemsInWard) {
  const pop = wardFeat.pop || 10000;
  const projPop = Math.round(pop * constants.POP_GROWTH);
  const profile = constants.wardProfile(wardFeat.name);
  const { urbanResults, unitResults } = bucketWardInfra(approvedItemsInWard, projPop, { withSubItems: false, profile });
  return { name: wardFeat.name, geometry: wardFeat.geometry, pop, projPop, profile, urbanResults, unitResults };
}

/** Khu đất chưa sử dụng: theo mã loại, tiền tố ID hoặc cột nhóm hạ tầng trên Sheet */
function isCsdItem(item) {
  const prefix = String(item.id || '').split('-')[0];
  const nhom = String(item.nhomHaTang || '').toLowerCase();
  const typeCode = item.type || constants.codeMap[prefix] || "";
  return typeCode === "12-CSD" || prefix === "CSD" || nhom.includes("chưa sử dụng") || nhom.includes("csd");
}

/** Công trình đã duyệt theo kịch bản quy hoạch (gồm quy hoạch mới, bỏ di dời, diện tích QuyMo_QH) — căn cứ đề xuất CSD */
function planApprovedItems(allDataList) {
  return getPlanScenarioItems(allDataList).filter(it => isApprovedStatus(it.status) && it.lat != null && it.lng != null);
}

/**
 * Lọc 8 loại cho 1 khu đất, căn cứ kịch bản quy hoạch (ward.urbanResults / unitResults và approvedAll là số liệu quy hoạch):
 * (1) bỏ loại có DT tối thiểu lớn hơn khu đất, (2) bỏ loại phường đã đủ 100% quy mô.
 * Loại còn lại thành ứng viên chờ đếm pixel dân cư bổ sung (fillCoverageGains).
 * commercial: mọi loại đều đủ quy mô và vị trí đã được phục vụ → đề xuất khai thác đất thương mại, dịch vụ.
 */
function csdSuggestionCandidates(csd, ward, approvedAll) {
  const size = Number(csd.size || 0);
  const suggestions = [];
  const candidates = [];
  CODES.forEach(code => {
    const cfg = constants.infraConfig[code] || {};
    const label = cfg.label || code;
    const minSize = cfg.minSize || 0;
    const reqArea = Math.round(ward.projPop * constants.quotaFor(code, ward.profile));
    const existArea = codeCurrentArea(code, ward.urbanResults, ward.unitResults);
    const scaleFull = reqArea <= 0 || existArea >= reqArea;
    if (size < minSize) {
      suggestions.push({ code, label, minSize, status: 'ineligible', scaleFull, noQuota: reqArea <= 0 });
      return;
    }
    if (scaleFull) {
      suggestions.push({ code, label, status: 'fulfilled', scaleFull, noQuota: reqArea <= 0 });
      return;
    }
    const radius = csdCandidateRadius(csd, code, ward.profile);
    const existing = nearbySameType(approvedAll, code, csd.lat, csd.lng, radius);
    const deficitArea = reqArea - existArea;
    const s = {
      code, label, status: 'eligible',
      ...capacityByQuota({ type: code }, size, ward.profile),
      reqArea,
      existArea: Math.round(existArea),
      deficitArea: Math.round(deficitArea),
      isWardDeficit: true,
      currentScalePct: round1(clamp((existArea / reqArea) * 100, 0, 100)),
      // Chỉ phần diện tích lấp vào chỗ thiếu mới tính là bổ sung quy mô (khu đất lớn hơn phần thiếu không cộng thêm)
      scaleAddPct: round1(clamp((Math.min(size, deficitArea) / reqArea) * 100, 0, 100)),
      radiusUsed: radius,
      existingCount: existing.length,
      coverageAddPct: 0
    };
    suggestions.push(s);
    candidates.push({ code, lat: csd.lat, lng: csd.lng, radius, existing, ward, target: s });
  });
  const commercial = csdCommercialSuggestion(csd, suggestions, approvedAll);
  return { suggestions, candidates, commercial };
}

/** Vị trí nằm trong bán kính phục vụ của ít nhất 1 công trình cùng loại (danh sách đã duyệt theo quy hoạch) */
function isSiteServed(approvedAll, code, lat, lng) {
  return approvedAll.some(it => metricCode(it) === code
    && distMeters(Number(lat), Number(lng), Number(it.lat), Number(it.lng)) <= (Number(it.radius) || 0));
}

/**
 * Tại vị trí, cả 8 nhóm đều đạt theo quy hoạch: phường đủ 100% quy mô và vị trí đã nằm trong vùng phục vụ của công trình
 * cùng loại (loại QCVN không quy định chỉ tiêu cho phường/xã thì chỉ xét độ phủ khi có công trình) → không cần thêm
 * hạ tầng xã hội, đề xuất khai thác đất thương mại, dịch vụ. Không đạt thì null.
 */
function csdCommercialSuggestion(csd, suggestions, approvedAll) {
  if (!suggestions.every(s => s.scaleFull)) return null;
  const unserved = suggestions.filter(s => !s.noQuota && !isSiteServed(approvedAll, s.code, csd.lat, csd.lng));
  if (unserved.length) return null;
  return {
    code: 'TMDV',
    label: 'Đất thương mại, dịch vụ',
    status: 'commercial',
    isTopPriority: true,
    basis: 'commercial',
    note: 'Theo quy hoạch, phường đã đủ 100% quy mô và vị trí đã nằm trong phạm vi phục vụ của cả 8 nhóm hạ tầng'
  };
}

/** Cơ sở chọn công năng: mở rộng độ phủ (phục vụ thêm dân chưa có công trình) hay bù thiếu quy mô của phường */
function csdBasis(coverageAddPct) {
  return coverageAddPct >= CSD_MIN_COVERAGE_PCT ? 'coverage' : 'scale';
}

/**
 * Xếp ưu tiên: loại tăng được độ phủ đứng trước (% độ phủ giảm dần, bằng nhau theo % quy mô bổ sung);
 * loại không tăng độ phủ (khu đất đã nằm trong phạm vi công trình cùng loại) xét theo bảng chỉ tiêu của phường:
 * loại có tỷ lệ đạt quy mô thấp nhất trước, bằng nhau thì loại khu đất bù được nhiều hơn.
 */
function rankEligible(suggestions) {
  const eligible = suggestions.filter(s => s.status === 'eligible');
  eligible.forEach(s => { s.basis = csdBasis(s.coverageAddPct); });
  eligible.sort((a, b) => {
    if (a.basis !== b.basis) return a.basis === 'coverage' ? -1 : 1;
    if (a.basis === 'coverage') return (b.coverageAddPct - a.coverageAddPct) || (b.scaleAddPct - a.scaleAddPct);
    return (a.currentScalePct - b.currentScalePct) || (b.scaleAddPct - a.scaleAddPct);
  });
  if (eligible.length > 0) eligible[0].isTopPriority = true;
  return eligible;
}

/**
 * Đếm pixel dân cư mới được phục vụ cho mọi ứng viên trong 1 lần gọi GEE, quy đổi % theo tổng pixel dân cư của phường.
 * Chỉ ứng viên chưa có số đếm đã lưu (statsStore, khóa theo candidateSig) mới gửi GEE.
 * GEE lỗi / quá hạn (timeoutMs, ≤ 0 = bỏ qua GEE) → ước lượng hình học (coverageMethod = 'estimate'); quá deadline thì
 * ứng viên còn lại để độ phủ 0 cho kịp trả kết quả. prune = bỏ khỏi file đệm số đếm của ứng viên không còn dùng
 * (chỉ khi candidates là toàn bộ ứng viên của thành phố). maxCount = số ứng viên chưa đếm tối đa gửi GEE trong lượt này,
 * phần còn lại ước lượng (timing.uncounted). Trả về true nếu mọi ứng viên đếm được bằng pixel.
 */
async function fillCoverageGains(ctx, candidates, timeoutMs = 30000,
  { deadline = Infinity, timing = null, prune = false, maxCount = Infinity } = {}) {
  if (!candidates.length) return true;
  const { ee } = ctx;
  const t0 = Date.now();
  const pop = ctx.popPeople ? 'nha' : getPopEditsVersion();
  const stored = await statsStore.getCandidateCounts();
  const sigs = candidates.map(c => candidateSig(c, pop));
  const wardNames = [...new Set(candidates.map(c => c.ward.name))];
  wardNames.forEach(name => {
    const key = wardPixCacheKey(ctx, name);
    const v = stored.wardPix[key];
    if (!wardPopPixelCache.has(key) && v > 0) wardPopPixelCache.set(key, v);
  });
  const wardKeys = wardNames.filter(name => !wardPopPixelCache.has(wardPixCacheKey(ctx, name)));

  const counts = {};
  const newCounts = {};
  const todo = [];
  sigs.forEach((sig, i) => {
    if (stored.counts[sig] != null) counts[`c${i}`] = stored.counts[sig];
    else todo.push(i);
  });
  const batch = todo.slice(0, maxCount);
  let fresh = null;
  if (batch.length || wardKeys.length) {
    try {
      if (timeoutMs > 0) fresh = await withTimeout(countCandidatePixels(ctx, batch.map(i => candidates[i]), wardKeys), timeoutMs, null);
    } catch (e) {
      console.warn("fillCoverageGains: GEE lỗi, dùng ước lượng hình học:", e.message);
      if (timing) timing.geeError = String(e.message || e).slice(0, 300);
    }
    if (fresh) {
      batch.forEach((i, j) => {
        counts[`c${i}`] = fresh[`c${j}`] || 0;
        newCounts[sigs[i]] = counts[`c${i}`];
      });
      wardKeys.forEach(name => wardPopPixelCache.set(wardPixCacheKey(ctx, name), fresh[`w:${name}`] || 0));
    }
  }
  // Tổng pixel phường có thể đã đếm từ trước trong bộ nhớ instance (analyzeCSD, lượt trước) nên lưu mọi phường còn thiếu trong file
  const newWardPix = {};
  wardNames.forEach(name => {
    const key = wardPixCacheKey(ctx, name);
    const v = wardPopPixelCache.get(key);
    if (v > 0 && stored.wardPix[key] !== v) newWardPix[key] = v;
  });
  await statsStore.saveCandidateCounts(newCounts, newWardPix, prune ? new Set(sigs) : null);
  const counted = fresh ? batch.length : 0;
  if (timing) Object.assign(timing, { gee: Date.now() - t0, reused: candidates.length - todo.length, counted, uncounted: todo.length - counted });

  const wardAreas = new Map();
  const wardAreaOf = (ward) => {
    if (!wardAreas.has(ward.name)) wardAreas.set(ward.name, geoJsonAreaM2(ward.geometry));
    return wardAreas.get(ward.name);
  };
  let allPixel = true;
  let skipped = 0;
  candidates.forEach((c, i) => {
    const wardTotal = wardPopPixelCache.get(wardPixCacheKey(ctx, c.ward.name)) || 0;
    const capacity = c.target.capacity ?? null;
    const gained = counts[`c${i}`];
    if (gained != null && wardTotal > 0) {
      // Dân chưa được phục vụ trong bán kính, chỉ tính phần diện tích khu đất đáp ứng được theo chỉ tiêu m²/người
      const reach = gained * (c.ward.pop / wardTotal);
      const added = capByCapacity(reach, capacity);
      Object.assign(c.target, {
        popGained: gained,
        wardPopPixels: wardTotal,
        popReach: Math.round(reach),
        popAdded: Math.round(added),
        capacityLimited: added < reach,
        coverageAddPct: c.ward.pop > 0 ? round1(clamp((added / c.ward.pop) * 100, 0, 100)) : 0,
        coverageMethod: 'pixel'
      });
    } else if (Date.now() > deadline) {
      allPixel = false;
      skipped++;
      Object.assign(c.target, { popGained: null, capacityLimited: false, coverageAddPct: 0, coverageMethod: 'estimate' });
    } else {
      allPixel = false;
      const est = estimateCoverageAddPct({
        lat: c.lat, lng: c.lng, radius: c.radius, wardGeometry: c.ward.geometry, wardArea: wardAreaOf(c.ward), existingSameType: c.existing
      });
      const capPct = capacity == null || !(c.ward.pop > 0) ? Infinity : (capacity / c.ward.pop) * 100;
      Object.assign(c.target, {
        popGained: null,
        capacityLimited: est > capPct,
        coverageAddPct: round1(Math.min(est, capPct)),
        coverageMethod: 'estimate'
      });
    }
  });
  if (timing) Object.assign(timing, { estimate: Date.now() - t0 - (timing.gee || 0), candidates: candidates.length, skipped });
  return allPixel;
}

let cachedEvaluatedWards = null;
let cachedEvaluatedWardsAt = 0;
// "lng,lat" -> tên phường; toạ độ công trình hầu như không đổi nên chỉ phải kiểm tra điểm-trong-đa-giác 1 lần
const wardAssignCache = new Map();

async function loadEvaluatedWards(wardVectorParsed) {
  const now = Date.now();
  if (cachedEvaluatedWards && (now - cachedEvaluatedWardsAt < constants.WARD_GEOMETRY_CACHE_TTL)) {
    return cachedEvaluatedWards;
  }
  const fc = await eeEvaluate(wardVectorParsed);
  const evaluatedWards = ((fc && fc.features) || []).map(f => {
    const props = f.properties || {};
    const geometry = normalizeWardGeometry(f.geometry);
    const name = props.tenXa || props.NAME_2 || props.name || 'Phường';
    const areaOfficial = Number(constants.WARD_AREA_KM2[String(name).normalize('NFC').trim()]);
    const areaAttr = Number(String(props.dienTich == null ? '' : props.dienTich).replace(',', '.'));
    return {
      name,
      pop: Number(props.danSoNum || props.danSo || 10000),
      // Diện tích (km²): bảng chính thức → thuộc tính dienTich của polygon → tính từ hình học
      areaKm2: areaOfficial > 0 ? areaOfficial : areaAttr > 0 ? areaAttr : Math.round(geoJsonAreaM2(geometry) / 1e4) / 100,
      geometry,
      bbox: geometryBBox(geometry)
    };
  });
  cachedEvaluatedWards = evaluatedWards;
  cachedEvaluatedWardsAt = now;
  wardAssignCache.clear();
  return evaluatedWards;
}

/** Cách duy nhất xác định công trình thuộc phường nào: theo tọa độ, không dùng cột phường của sheet. */
function assignWardByGeometry(ptLngRaw, ptLatRaw, evaluatedWards) {
  const ptLng = Number(ptLngRaw);
  const ptLat = Number(ptLatRaw);
  if (ptLngRaw == null || ptLatRaw == null || !Number.isFinite(ptLng) || !Number.isFinite(ptLat)) return null;
  const key = `${ptLng},${ptLat}`;
  if (wardAssignCache.has(key)) return wardAssignCache.get(key);

  let found = null;
  for (const w of evaluatedWards) {
    const b = w.bbox;
    if (b && (ptLng < b[0] || ptLng > b[2] || ptLat < b[1] || ptLat > b[3])) continue;
    if (w.geometry && checkPointInGeoJSONGeometry(ptLng, ptLat, w.geometry)) {
      found = w.name;
      break;
    }
  }
  if (wardAssignCache.size > 50000) wardAssignCache.clear();
  wardAssignCache.set(key, found);
  return found;
}

// Mỗi phiên bản dữ liệu / ranh giới chỉ gán lại bán kính 1 lần
let standardRadiusKey = null;

/** Bán kính mọi công trình theo quy chuẩn của phường/xã chứa công trình (theo tọa độ) — dùng chung cho vùng phủ, heatmap, độ phủ */
function applyStandardRadius(list, evaluatedWards) {
  const key = `${getDataVersion()}|${cachedEvaluatedWardsAt}|${list.length}`;
  if (key === standardRadiusKey) return;
  list.forEach(it => {
    const ward = assignWardByGeometry(it.lng, it.lat, evaluatedWards);
    it.radius = constants.standardRadius(it, constants.wardProfile(ward || it.ward));
  });
  standardRadiusKey = key;
}

function findWardByName(evaluatedWards, wardName) {
  const clean = constants.cleanWardStr(wardName);
  return evaluatedWards.find(w => w.name === wardName || constants.cleanWardStr(w.name) === clean) || null;
}

// ============================ ĐỐI CHIẾU TÊN PHƯỜNG SHEET ↔ TỌA ĐỘ ============================

// Dấu nhắc ghi vào cột Note (Apps Script dùng cùng tiền tố để thay / gỡ); tên phường dạng ngắn như cột Ten_XaPhuong
const WARD_NOTE_PREFIX = '⚠ Phường/xã theo tọa độ:';
const WARD_OUTSIDE_TEXT = 'ngoài ranh 40 phường/xã';
const wardKey = (s) => constants.cleanWardStr(String(s || '').normalize('NFC').replace(/^\s*Thị trấn\s+/i, ''));
const shortWard = (s) => String(s || '').replace(/^\s*(Phường|Xã|Thị trấn)\s+/i, '').trim();

/**
 * Công trình có Ten_XaPhuong (Sheet) khác phường theo tọa độ → [{ id, sheetWard, coordWard, note }].
 * note = nội dung dấu nhắc cần có trong cột Note; noteOk = Note đã có đúng dấu đó.
 */
function findWardMismatches(items, evaluatedWards) {
  const out = [];
  items.forEach(it => {
    if (!it.id) return;
    const coord = assignWardByGeometry(it.lng, it.lat, evaluatedWards);
    if (coord && wardKey(coord) === wardKey(it.ward)) return;
    const note = `${WARD_NOTE_PREFIX} ${coord ? shortWard(coord) : WARD_OUTSIDE_TEXT}`;
    out.push({ id: it.id, name: it.name, sheetWard: it.ward || '', coordWard: coord, note, noteOk: String(it.note || '').includes(note) });
  });
  return out;
}

// ============================ PHÂN LOẠI & CHỈ TIÊU ============================

// Kịch bản quy hoạch: công trình có QuyMo_QH (bỏ di dời / không thể hiện), diện tích theo QuyMo_QH;
// cây xanh đổi hạng (bán kính) theo diện tích quy hoạch
function getPlanScenarioItems(allDataList) {
  return allDataList
    .filter(it => it.planChange !== 'relocate' && it.planChange !== 'none')
    .map(it => {
      const plan = { ...it, size: it.sizeQH ?? it.size };
      if (constants.resolveTypeCode(plan) === '1-CV') plan.radius = constants.parkTier(plan).radius;
      return plan;
    });
}

// Mã dùng để tính quy mô / độ phủ: THPT tách riêng khỏi 4-TH
function metricCode(item) {
  return constants.isThptItem(item) ? 'THPT' : constants.resolveTypeCode(item);
}

// Nhóm chỉ tiêu (khóa trong urbanInfraConfig / unitInfraConfig) của 1 công trình
function levelKeyOf(item) {
  if (constants.isThptItem(item)) return 'THPT';
  const keys = constants.CODE_LEVEL_KEYS[constants.resolveTypeCode(item)];
  if (!keys) return null;
  if (keys.length === 1) return keys[0];
  return constants.isUrbanLevel(item) ? keys[0] : keys[1];
}

function slimItem(item, profile) {
  const slim = {
    id: item.id, name: item.name, type: item.type,
    lat: item.lat, lng: item.lng,
    size: item.size, radius: item.radius, status: item.status
  };
  const rule = constants.minSizeRuleFor(item, constants.resolveTypeCode(item), profile);
  if (rule) {
    slim.minSize = rule.min;
    slim.minSizeRef = rule.ref;
  }
  return slim;
}

// Lô vắt ranh đã tách (item.wardParts, gcsService): bản chính tính phần diện tích còn lại cho phường chứa tọa độ lô,
// mỗi mảnh phường phụ là bản areaOnly đặt tại mảnh (chỉ cộng diện tích, không thêm vào danh sách / số công trình).
// partKey: 'sizeHT' (hiện trạng) / 'sizeQH' (quy hoạch)
function wardShareItems(item, partKey) {
  const parts = (item.wardParts || []).map(pt => ({ pt, size: Number(pt[partKey]) || 0 })).filter(x => x.size > 0);
  if (!parts.length) return [item];
  const rest = Math.max(0, (Number(item.size) || 0) - parts.reduce((s, x) => s + x.size, 0));
  return [{ ...item, wardArea: rest }, ...parts.map(x => ({ ...item, lat: x.pt.lat, lng: x.pt.lng, wardArea: x.size, areaOnly: true }))];
}

// Gom diện tích công trình đã duyệt vào các nhóm chỉ tiêu cấp đô thị / cấp đơn vị ở (chỉ tiêu theo hồ sơ phường/xã)
function bucketWardInfra(items, projPop, { withSubItems = true, profile = 'DT' } = {}) {
  const makeBucket = (key, cfg) => {
    const quota = constants.baseQuota(key, profile);
    return {
      label: cfg.label,
      quota,
      currentArea: 0,
      requiredArea: (quota || 0) * projPop,
      subItems: [],
      status: false
    };
  };
  const urbanResults = {};
  for (const key in constants.urbanInfraConfig) {
    urbanResults[key] = makeBucket(key, constants.urbanInfraConfig[key]);
  }
  const unitResults = {};
  for (const key in constants.unitInfraConfig) {
    unitResults[key] = makeBucket(key, constants.unitInfraConfig[key]);
  }

  items.forEach(item => {
    if (!isApprovedStatus(item.status)) return;
    const key = levelKeyOf(item);
    const bucket = key && (urbanResults[key] || unitResults[key]);
    if (!bucket) return;
    bucket.currentArea += Number(item.wardArea ?? item.size ?? 0);
    if (withSubItems && !item.areaOnly) bucket.subItems.push(slimItem(item, profile));
  });

  for (const key in constants.unitInfraConfig) {
    const sumOf = constants.unitInfraConfig[key].sumOf;
    if (sumOf) unitResults[key].currentArea = sumOf.reduce((s, k) => s + (unitResults[k] ? unitResults[k].currentArea : 0), 0);
  }

  return { urbanResults, unitResults };
}

// Tổng diện tích hiện có của 1 mã = cộng mọi nhóm chỉ tiêu (cấp đô thị + cấp đơn vị ở)
function codeCurrentArea(code, urbanResults, unitResults) {
  return (constants.CODE_LEVEL_KEYS[code] || []).reduce((s, k) => {
    const node = urbanResults[k] || unitResults[k];
    return s + (node ? node.currentArea : 0);
  }, 0);
}

// Tỷ lệ quy mô (%) của 8 mã hạ tầng so với chỉ tiêu tổng theo hồ sơ phường/xã, chặn trong 0–100; null = mã không có chỉ tiêu
function scaleByCode(urbanResults, unitResults, projPop, profile = 'DT') {
  const scales = {};
  CODES.forEach(c => {
    const required = constants.quotaFor(c, profile) * projPop;
    const current = codeCurrentArea(c, urbanResults, unitResults);
    scales[c] = required > 0 ? round1(clamp((current / required) * 100, 0, 100)) : null;
  });
  return scales;
}

// Bình quân quy mô trên các mã có chỉ tiêu
function avgScale(scales) {
  const vals = CODES.map(c => scales[c]).filter(v => v != null);
  return vals.length ? Number((vals.reduce((s, v) => s + v, 0) / vals.length).toFixed(1)) : 0;
}

// Công trình tham gia tính độ phủ (đã duyệt, thuộc 8 mã — THPT mang mã 4-TH nên cũng nằm trong đây)
function isCoverageItem(it) {
  return isApprovedStatus(it.status) && it.lat != null && it.lng != null
    && CODES.includes(constants.resolveTypeCode(it));
}

function coverageItemsInWard(list, wardName, evaluatedWards) {
  return list.filter(it => isCoverageItem(it) && assignWardByGeometry(it.lng, it.lat, evaluatedWards) === wardName);
}

// Chữ ký dữ liệu đầu vào độ phủ: đổi khi thêm/bớt/duyệt/dời công trình, đổi bán kính hoặc Admin hiệu chỉnh pixel dân cư
function coverageSignature(items, popTag) {
  const parts = items.map(it => [
    it.id, it.lat, it.lng, it.radius, constants.resolveTypeCode(it),
    constants.isUrbanLevel(it) ? 1 : 0, constants.isThptItem(it) ? 1 : 0
  ].join('|')).sort();
  const popVersion = getPopEditsVersion();
  const head = popTag === 'nha'
    ? `v${COVERAGE_ALGO_VERSION}nha`
    : `v${COVERAGE_ALGO_VERSION}${popVersion > 0 ? `p${popVersion}` : ''}`;
  return crypto.createHash('md5').update(`${head}#${parts.join(';')}`).digest('hex').slice(0, 12);
}

function bandKeyForCode(code) {
  return `cov_${String(code).replace(/-/g, '_')}`;
}

function readPixProp(props, key) {
  if (!props || key == null) return 0;
  const direct = props[key];
  if (direct != null && direct !== '') {
    const n = Number(direct);
    if (!Number.isNaN(n) && n >= 0) return n;
  }
  // EE đôi khi đổi dấu '-' thành '_'
  const altKey = String(key).replace(/-/g, '_');
  if (altKey !== key && props[altKey] != null && props[altKey] !== '') {
    const n2 = Number(props[altKey]);
    if (!Number.isNaN(n2) && n2 >= 0) return n2;
  }
  return 0;
}

function withTimeout(promise, ms, onTimeoutValue) {
  let timer = null;
  const timeoutPromise = new Promise((resolve) => {
    timer = setTimeout(() => resolve(onTimeoutValue), ms);
  });
  return Promise.race([promise, timeoutPromise]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

/**
 * Độ phủ 1 phường: 8 loại + tách đô thị/đơn vị ở (tránh ghi đè DT vs DV).
 */
async function computeSingleWardCoverage(ctx, wardGeometry, itemsInWard) {
  const { ee, popRasterNormalized, popPeople, popScale, popProjection } = ctx;
  const levelSplitCodes = ["1-CV", "2-BDX", "7-YT", "8-VH", "9-TM"];
  const ratios = {};
  CODES.forEach(c => { ratios[c] = 0; });
  levelSplitCodes.forEach(c => {
    ratios[`${c}_DT`] = 0;
    ratios[`${c}_DV`] = 0;
  });
  ratios.THPT = 0;

  if (!popRasterNormalized || !wardGeometry) {
    return { ratios, Avg_Coverage_Score: 0 };
  }

  const isUrbanItem = (it) => constants.isUrbanLevel(it);
  const isThptItem = (it) => constants.isThptItem(it);

  const wardGeom = ee.Geometry(wardGeometry);
  const emptyMask = ee.Image.constant(0).selfMask();
  const bandImages = [popRasterNormalized.rename('pix_total')];

  const pushBufferBand = (bandName, matchingItems, defaultRadius) => {
    if (!matchingItems || matchingItems.length === 0) {
      bandImages.push(popRasterNormalized.updateMask(emptyMask).rename(bandName));
      return;
    }
    const bufferFc = ee.FeatureCollection(matchingItems.map(it => {
      const effectiveR = Number(it.radius) || Number(it.banKinh) || defaultRadius || 500;
      return ee.Feature(ee.Geometry.Point([Number(it.lng), Number(it.lat)]).buffer(effectiveR));
    }));
    const bufferMask = ee.Image(0).byte().paint({ featureCollection: bufferFc, color: 1 }).gt(0);
    bandImages.push(popRasterNormalized.updateMask(bufferMask).rename(bandName));
  };

  const approved = (itemsInWard || []).filter(it =>
    isApprovedStatus(it.status) && it.lat != null && it.lng != null
  );

  // THPT có band riêng (cov_THPT), không tính vào độ phủ Tiểu học — khớp với cách tính quy mô
  const itemsOfType = (code) => approved.filter(it => metricCode(it) === code);

  CODES.forEach(c => {
    const defaultR = (constants.infraConfig && constants.infraConfig[c] && constants.infraConfig[c].radius) || 500;
    pushBufferBand(bandKeyForCode(c), itemsOfType(c), defaultR);
  });

  levelSplitCodes.forEach(c => {
    const urbanKey = constants.CODE_LEVEL_KEYS[c][0];
    const urbanDefault = (constants.urbanInfraConfig[urbanKey] && constants.urbanInfraConfig[urbanKey].radius) || 2000;
    const unitR = (constants.infraConfig && constants.infraConfig[c] && constants.infraConfig[c].radius) || 500;
    const ofType = itemsOfType(c);
    pushBufferBand(`${bandKeyForCode(c)}_DT`, ofType.filter(isUrbanItem), urbanDefault);
    pushBufferBand(`${bandKeyForCode(c)}_DV`, ofType.filter(it => !isUrbanItem(it)), unitR);
  });

  const thptDefaultR = (constants.urbanInfraConfig && constants.urbanInfraConfig.THPT && constants.urbanInfraConfig.THPT.radius) || 2000;
  pushBufferBand('cov_THPT', approved.filter(isThptItem), thptDefaultR);

  const stacked = ee.Image.cat(bandImages);
  const regionOpts = {
    reducer: popPeople ? ee.Reducer.sum().unweighted() : ee.Reducer.count(),
    geometry: wardGeom,
    scale: popScale,
    maxPixels: 1e9,
    tileScale: 4
  };
  if (popPeople) regionOpts.crs = popProjection;
  const dict = stacked.reduceRegion(regionOpts);

  const evalResult = (await eeEvaluate(dict)) || {};

  const totalPix = readPixProp(evalResult, 'pix_total');
  const pctFromBand = (bandName) => {
    const servedPix = readPixProp(evalResult, bandName);
    return totalPix > 0
      ? Number(Math.min(100, Math.max(0, (servedPix / totalPix) * 100)).toFixed(1))
      : 0;
  };

  let sum = 0;
  CODES.forEach(c => {
    ratios[c] = pctFromBand(bandKeyForCode(c));
    sum += ratios[c];
  });
  levelSplitCodes.forEach(c => {
    ratios[`${c}_DT`] = pctFromBand(`${bandKeyForCode(c)}_DT`);
    ratios[`${c}_DV`] = pctFromBand(`${bandKeyForCode(c)}_DV`);
  });
  ratios.THPT = pctFromBand('cov_THPT');

  return {
    ratios,
    Avg_Coverage_Score: Number((sum / (CODES.length || 1)).toFixed(1)),
    coverageSchema: COVERAGE_ALGO_VERSION,
    _debugCounts: {
      approved: approved.length,
      byType: Object.fromEntries(CODES.map(c => [c, itemsOfType(c).length])),
      byTypeDT: Object.fromEntries(levelSplitCodes.map(c => [c, itemsOfType(c).filter(isUrbanItem).length])),
      byTypeDV: Object.fromEntries(levelSplitCodes.map(c => [c, itemsOfType(c).filter(it => !isUrbanItem(it)).length])),
      thpt: approved.filter(isThptItem).length,
      totalPix
    }
  };
}

// Gắn độ phủ đã tính (nếu chữ ký dữ liệu còn khớp) vào 1 dòng thống kê phường
function applyCachedCoverage(row, people) {
  const hit = cachedCoverageByWard[covMemKey('HT', row.Ten_Phuong, people)];
  const ready = !!hit && hit.sig === row.covSig;
  CODES.forEach(c => { row[`Ratio_${c}`] = ready ? Number(hit.ratios[c] || 0) : 0; });
  row.ratios = ready ? { ...hit.ratios } : {};
  row.Avg_Coverage_Score = ready ? hit.Avg_Coverage_Score : 0;
  row._coverageReady = ready;
}

// Nhóm điểm heatmap client gửi lên: { groups: { "1-CV": [[lat, lng, radius], ...], ... } }
function parseHeatmapGroups(body) {
  const out = {};
  let total = 0;
  const groups = body.groups && typeof body.groups === 'object' ? body.groups : {};
  CODES.forEach(code => {
    const list = Array.isArray(groups[code]) ? groups[code] : [];
    out[code] = [];
    for (const p of list) {
      if (total >= constants.MAX_HEATMAP_POINTS) break;
      if (!Array.isArray(p)) continue;
      const lat = Number(p[0]), lng = Number(p[1]);
      if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) continue;
      out[code].push({ lat, lng, radius: parseRadius(p[2]) });
      total++;
    }
  });
  return out;
}

// Gán hạ tầng hiện trạng cho một thửa địa chính. Danh mục khớp constants.PARCEL_INFRA_TYPES.
function parcelInfraType(code) {
  return (constants.PARCEL_INFRA_TYPES || []).find(t => t.code === code) || null;
}

function parcelInfraStatus(id) {
  return (constants.PARCEL_INFRA_STATUS || []).find(s => s.id === id) || null;
}

function countCoords(node, acc) {
  if (!Array.isArray(node)) return acc;
  if (node.length >= 2 && typeof node[0] === 'number' && typeof node[1] === 'number') return acc + 1;
  return node.reduce((n, child) => countCoords(child, n), acc);
}

function parseParcelGeom(raw) {
  let geom = raw;
  if (typeof geom === 'string') {
    try { geom = JSON.parse(geom); } catch (e) { return null; }
  }
  if (!geom || (geom.type !== 'Polygon' && geom.type !== 'MultiPolygon') || !Array.isArray(geom.coordinates)) return null;
  const n = countCoords(geom.coordinates, 0);
  if (n < 4 || n > 8000) return null;
  const text = JSON.stringify({ type: geom.type, coordinates: geom.coordinates });
  if (text.length > 45000) return null;
  return { type: geom.type, coordinates: geom.coordinates, text };
}

function parcelCap(type, area, requested) {
  if (type.cap === 'urban') return 'Cấp đô thị';
  if (type.cap === 'unit' || type.cap === 'auto') {
    if (type.cap === 'auto' && area >= 10000) return 'Cấp đô thị';
    return 'Cấp đơn vị ở';
  }
  return requested === 'urban' ? 'Cấp đô thị' : 'Cấp đơn vị ở';
}

// CDN-Cache-Control là khóa cache biên Cloudflare. no-store chỉ còn cho hàng admin riêng và ?fresh= sau khi ghi.
function setCdn(res, browser, edge) {
  res.setHeader('Cache-Control', browser);
  res.setHeader('CDN-Cache-Control', edge);
}

const CDN_READ = ['public, max-age=60, s-maxage=600, stale-while-revalidate=3600', 'public, s-maxage=600, stale-while-revalidate=3600'];
const CDN_EDIT = ['public, max-age=0, s-maxage=120, stale-while-revalidate=600', 'public, s-maxage=120, stale-while-revalidate=600'];
const CDN_META = ['public, max-age=3600, s-maxage=86400, stale-while-revalidate=86400', 'public, s-maxage=86400, stale-while-revalidate=86400'];
const CDN_MISS = ['public, max-age=0, s-maxage=30, stale-while-revalidate=60', 'public, s-maxage=30, stale-while-revalidate=60'];
const CDN_STATS = ['public, max-age=60, s-maxage=900, stale-while-revalidate=3600', 'public, s-maxage=900, stale-while-revalidate=3600'];
const CDN_LIST = ['public, max-age=60, s-maxage=600, stale-while-revalidate=3600', 'public, s-maxage=600, stale-while-revalidate=3600'];
const CDN_COV = ['public, max-age=120, s-maxage=3600, stale-while-revalidate=86400', 'public, s-maxage=3600, stale-while-revalidate=86400'];

// ============================ HANDLER ============================

module.exports = async (req, res) => {
  const startedAt = Date.now();
  applyCors(req, res);
  if (req.method === 'OPTIONS') return res.status(204).end();
  // GET/POST đọc công khai. Ô vệ tinh và dân cư đi bucket riêng (một khung nhìn là nhiều ô).
  // Giới hạn ghi (đề xuất, hồ sơ) vẫn kiểm riêng, chặt hơn, bên trong từng action.
  if (limitPublicGet(req, res, geeLimitOpts(req.query && req.query.action))) return;

  try {
    const action = String(req.query.action || 'getInitData');

    // --- Thao tác không cần Earth Engine ---
    // Kiểm tra GAS_BASE_URL còn khớp web app /exec (admin): phải trả script=retype-fast-5
    if (action === 'gasScriptVersion') {
      requirePostFromApp(req);
      await requireAdmin(req);
      const result = await callAppsScript({ action: 'scriptVersion' }, { action: 'scriptVersion' });
      return res.status(200).json({
        success: true,
        script: result.script || '',
        ok: result.script === 'retype-fast-5'
      });
    }

    if (action === 'recordUsage') {
      requirePostFromApp(req);
      checkUsageRate(req);
      const delta = usageCore.normalizeDelta(readJsonBody(req));
      if (!delta.opens && !delta.keywords.length && !Object.keys(delta.features).length) {
        return res.status(400).json({ error: true, message: 'Không có tín hiệu thống kê' });
      }
      await usageStats.record(delta);
      res.setHeader('Cache-Control', 'private, no-store');
      return res.status(200).json({ success: true });
    }

    if (action === 'getUsageStats') {
      requirePostFromApp(req);
      await requireAdmin(req);
      const data = await usageStats.summary();
      res.setHeader('Cache-Control', 'private, no-store');
      return res.status(200).json(data);
    }

    if (action === 'verifyAdmin') {
      requirePostFromApp(req);
      const user = await requireAnyAdmin(req);
      const full = isAdminEmail(user.email);
      const axes = full ? [] : axesOf(user.email);
      return res.status(200).json({
        admin: true,
        fullAdmin: full,
        axes,
        email: user.email,
        name: user.name,
        exp: user.exp
      });
    }

    if (action === 'getOfficer') {
      requirePostFromApp(req);
      checkUrbanEntryRate(req);
      const user = await verifyGoogleIdToken(readBearerToken(req));
      if (isAdminEmail(user.email)) {
        return res.status(200).json({ success: true, admin: true, email: user.email, name: user.name, exp: user.exp, units: [] });
      }
      let found;
      try {
        found = await callAppsScript({ action: 'getCanBo' }, { action: 'getCanBo', email: user.email });
      } catch (err) {
        const msg = String(err.message || '');
        if (msg.includes('Action không hợp lệ')) {
          return res.status(503).json({ error: true, message: 'Web app trên Sheet vẫn là bản cũ. Deploy Apps Script: Version New version, rồi đăng nhập lại.' });
        }
        throw err;
      }
      const units = Array.isArray(found.units) ? found.units.filter(id => URBAN_UNIT_RE.test(id)) : [];
      if (!units.length) return res.status(403).json({ error: true, message: 'Email chưa được giao đơn vị hoặc đang tắt.' });
      return res.status(200).json({
        success: true,
        admin: false,
        email: user.email,
        name: found.name || user.name,
        exp: user.exp,
        units
      });
    }

    if (action === 'approvePoint') {
      requirePostFromApp(req);
      await requireAdmin(req);
      const id = String(readJsonBody(req).id || '').trim();
      if (!/^[A-Za-z0-9_\-]{1,40}$/.test(id)) {
        return res.status(400).json({ error: true, message: "Mã công trình không hợp lệ" });
      }
      const result = await callAppsScript({ action: 'approvePoint', id });
      invalidateAllCaches();
      return res.status(200).json({ success: true, id: result.id || id });
    }

    if (action === 'getCadParcels') {
      const parcels = await getCadParcels();
      setCdn(res, ...CDN_READ);
      return res.status(200).json({ parcels });
    }

    if (action === 'getProjectIndex') {
      const cat = await projects.catalog();
      setCdn(res, ...CDN_READ);
      return res.status(200).json({ v: 1, base: cat.base, migrated: cat.migrated, projects: cat.projects });
    }

    if (action === 'getProjectLots') {
      const slug = String(req.query.slug || '');
      const project = String(req.query.project || '');
      const data = slug ? await projects.lotsBySlug(slug) : await projects.legacyLots(project);
      if (!data) return res.status(404).json({ error: true, message: 'Không có file đồ án này' });
      setCdn(res, ...CDN_READ);
      return res.status(200).json(data);
    }

    // PDF quyết định. File trên 3 MB không nhét vào thân phản hồi; iframe chuyển tới URL công khai của bucket.
    if (action === 'getProjectDecision') {
      const slug = String(req.query.slug || '');
      try {
        const file = await projects.readDecision(slug, String(req.query.doc || '').slice(0, 16));
        if (file.direct && file.url) {
          setCdn(res, ...CDN_META);
          res.setHeader('Location', file.url);
          return res.status(302).end();
        }
        const ascii = String(file.name || 'quyet-dinh.pdf').replace(/[^\w.\-]+/g, '_') || 'quyet-dinh.pdf';
        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', `inline; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(file.name || 'quyet-dinh.pdf')}`);
        res.setHeader('Cache-Control', 'private, max-age=300');
        res.setHeader('X-Content-Type-Options', 'nosniff');
        return res.status(200).send(file.buffer);
      } catch (err) {
        return res.status(err.status || 500).json({ error: true, message: err.message || 'Không đọc được quyết định' });
      }
    }

    // Quyết định của lớp bản đồ dùng chung (Phân loại đô thị, QHC 2045); file đọc qua getProjectDecision
    if (action === 'getLayerDecisions') {
      const data = await projects.layerDecisions();
      setCdn(res, ...CDN_READ);
      return res.status(200).json({ success: true, ...data });
    }

    if (action === 'getWardParcels') {
      const ward = await projects.wardParcels();
      setCdn(res, ...CDN_READ);
      return res.status(200).json(ward);
    }

    // Bucket không mở CORS cho trình duyệt → chuyển tiếp nguyên văn bản TopoJSON (~1 MB), cache biên 1 giờ
    if (action === 'getDrainage' || action === 'getBasins') {
      const isBasins = action === 'getBasins';
      const d = await (isBasins ? getBasins() : getDrainage());
      if (!d || !d.text) {
        const message = isBasins
          ? 'Chưa có ranh lưu vực trên bucket — chạy node scripts/push-luuvuc.js'
          : 'Chưa có lớp thoát nước trên bucket — chạy node scripts/push-thoatnuoc.js';
        return res.status(404).json({ error: true, message });
      }
      res.setHeader('Cache-Control', 'public, max-age=600, s-maxage=3600, stale-while-revalidate=86400');
      if (d.etag) {
        res.setHeader('ETag', d.etag);
        if (req.headers['if-none-match'] === d.etag) return res.status(304).end();
      }
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      return res.status(200).send(d.text);
    }

    // Mũi tên hướng thoát nước mặt theo ô z12 (t=index | t=12_x_y). Ô gọi kèm v = thời điểm ghi trong index nên cache dài được
    if (action === 'getDrainArrows') {
      const t = String(req.query.t || '');
      if (!/^(index|\d{1,2}_\d{1,6}_\d{1,6})$/.test(t)) return res.status(400).json({ error: true, message: 'Tên ô không hợp lệ' });
      const d = await getDrainArrows(t);
      if (!d || !d.text) {
        const message = t === 'index' ? 'Chưa có mũi tên thoát nước trên bucket — chạy node scripts/push-huongthoat.js' : 'Không có ô này';
        return res.status(404).json({ error: true, message });
      }
      res.setHeader('Cache-Control', t === 'index'
        ? 'public, max-age=300, s-maxage=600, stale-while-revalidate=86400'
        : 'public, max-age=86400, s-maxage=604800, stale-while-revalidate=86400');
      if (d.etag) {
        res.setHeader('ETag', d.etag);
        if (req.headers['if-none-match'] === d.etag) return res.status(304).end();
      }
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      return res.status(200).send(d.text);
    }

    // Đổ bóng địa hình tĩnh (t=index | t=z_x_y). Ô gọi kèm v = thời điểm ghi trong index nên cache dài được
    if (action === 'getHillshade') {
      const t = String(req.query.t || '');
      if (!/^(index|\d{1,2}_\d{1,6}_\d{1,6})$/.test(t)) return res.status(400).json({ error: true, message: 'Tên ô không hợp lệ' });
      const d = await getHillshade(t);
      const body = d && (t === 'index' ? d.text : d.buf);
      if (!body || !body.length) {
        const message = t === 'index' ? 'Chưa có đổ bóng địa hình trên bucket — chạy node scripts/build-hillshade.js' : 'Không có ô này';
        return res.status(404).json({ error: true, message });
      }
      res.setHeader('Cache-Control', t === 'index'
        ? 'public, max-age=300, s-maxage=600, stale-while-revalidate=86400'
        : 'public, max-age=604800, s-maxage=2592000, immutable');
      if (d.etag) {
        res.setHeader('ETag', d.etag);
        if (req.headers['if-none-match'] === d.etag) return res.status(304).end();
      }
      res.setHeader('Content-Type', t === 'index' ? 'application/json; charset=utf-8' : 'image/png');
      return res.status(200).send(body);
    }

    // Danh sách 15-DA, cộng hiệu chỉnh và nhóm ranh admin đã gộp.
    if (action === 'getInvestCalls') {
      const d = await getInvestCalls();
      if (!d || !d.text) return res.status(404).json({ error: true, message: 'Chưa có danh sách sheet 15-DA' });
      const store = parseInvestStore((await getInvestEdits())?.text);
      // groups luôn có mặt, kể cả mảng rỗng: client coi danh sách server là chuẩn.
      // Không gửi ETag của file 15-DA vì thân phản hồi đã thêm groups.
      if (!store.items.length && !store.groups.length) {
        const bare = parseInvestCalls(d.text);
        if (!bare) return res.status(404).json({ error: true, message: 'Danh sách sheet 15-DA không đọc được' });
        bare.groups = [];
        bare.boundaries = [];
        res.setHeader('Cache-Control', 'public, max-age=30, s-maxage=60, stale-while-revalidate=120');
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        return res.status(200).json(bare);
      }
      const base = parseInvestCalls(d.text);
      if (!base) return res.status(404).json({ error: true, message: 'Danh sách sheet 15-DA không đọc được' });
      const data = store.items.length ? applyInvestEdits(base, store.items) : base;
      if (!Array.isArray(data.boundaries)) {
        data.boundaries = store.items.filter(it => it.geometry).map(it => ({
          key: it.key, match: it.match || '', geometry: it.geometry
        }));
      }
      data.groups = store.groups;
      setCdn(res, ...CDN_EDIT);
      return res.status(200).json(data);
    }

    if (action === 'saveInvestProject') {
      requirePostFromApp(req);
      await requireAxisAdmin(req, 'dautu');
      const body = readJsonBody(req);
      const key = cleanInvestText(body.key, 200);
      const match = cleanInvestText(body.match, 200);
      const fields = parseInvestFields(body.fields);
      if (!key || !fields) return res.status(400).json({ error: true, message: 'Thiếu tên dự án hoặc nội dung không hợp lệ' });
      const store = parseInvestStore((await getInvestEdits())?.text);
      const prev = store.items.find(it => it.key === key);
      const groupId = body.groupId === undefined
        ? (prev && prev.groupId) || ''
        : cleanInvestGroupId(body.groupId);
      let geometry;
      if (body.geometry === undefined) geometry = prev && prev.geometry !== undefined ? prev.geometry : undefined;
      else if (body.geometry === null) geometry = null;
      else geometry = cleanInvestGeometry(body.geometry);
      if (body.geometry !== undefined && body.geometry !== null && !geometry) {
        return res.status(400).json({ error: true, message: 'Ranh chỉ nhận Polygon hoặc MultiPolygon' });
      }
      try {
        const written = await writeInvestEdit({ key, match, fields, groupId, geometry });
        if (geometry) {
          try { await investBoundPending.removePendingByKey(key); } catch { /* chỉ mục chờ không chặn ghi admin */ }
        }
        return res.status(200).json({ success: true, groupId: written.groupId || null, hasGeometry: !!written.hasGeometry });
      } catch (err) {
        return res.status(err.status || 500).json({ error: true, message: err.message || 'Không ghi được dự án' });
      }
    }

    if (action === 'saveCtptnoEdit') {
      requirePostFromApp(req);
      await requireAxisAdmin(req, 'dautu');
      const body = readJsonBody(req);
      const key = cleanInvestText(body.key, 180);
      if (!key) return res.status(400).json({ error: true, message: 'Thiếu khóa khu vực' });
      let geometry;
      if (body.geometry == null) geometry = undefined;
      else {
        geometry = cleanInvestGeometry(body.geometry);
        if (!geometry) return res.status(400).json({ error: true, message: 'Ranh chỉ nhận Polygon hoặc MultiPolygon' });
      }
      let link;
      if (body.link && body.link.name) {
        link = {
          source: cleanInvestText(body.link.source, 40),
          id: cleanInvestText(body.link.id, 200),
          name: cleanInvestText(body.link.name, 200)
        };
      }
      try {
        const written = await writeCtptnoEdit({ key, link, geometry });
        return res.status(200).json({ success: true, ...written });
      } catch (err) {
        return res.status(err.status || 500).json({ error: true, message: err.message || 'Không ghi được vị trí' });
      }
    }

    // User đăng nhập Google đề xuất dự án (tên hoặc ranh) → hàng chờ kind du-an.
    if (action === 'submitInvestProposal') {
      requirePostFromApp(req);
      checkAddPointRate(req);
      const actor = await entryActor(req);
      if (actor.admin || canAdminAxis(actor.email, 'dautu')) {
        return res.status(400).json({ error: true, message: 'Quản trị ghi thẳng bằng Lưu dự án, không gửi hàng chờ' });
      }
      const body = readJsonBody(req);
      const name = cleanInvestText(body.key || body.name || body.tenQH, 200);
      const groupId = cleanInvestGroupId(body.groupId);
      const decision = cleanInvestText(body.decision, 300);
      const fields = parseInvestFields(body.fields) || {};
      if (name) fields['Tên dự án'] = name;
      if (decision && !fields['Quyết định pháp lý']) fields['Quyết định pháp lý'] = decision;
      const geometry = body.geometry != null ? cleanInvestGeometry(body.geometry) : null;
      if (body.geometry != null && !geometry) {
        return res.status(400).json({ error: true, message: 'Ranh chỉ nhận Polygon hoặc MultiPolygon' });
      }
      const replace = body.replace === true;
      try {
        if (geometry && name) await investBoundPending.assertNoPending(name);
        const staged = await stageChoDuyet(actor, {
          kind: 'du-an',
          unit: 'tp:TP',
          tenQH: name,
          summary: geometry
            ? (replace ? `Đề xuất thay ranh: ${name}` : `Đề xuất ranh: ${name}`)
            : (name || ''),
          fields,
          groupId,
          geometry: geometry || undefined
        });
        if (geometry && name) {
          await investBoundPending.upsertPending({
            id: staged.id,
            key: name,
            tenQH: name,
            name: actor.name || '',
            email: actor.email || '',
            time: new Date().toISOString(),
            replace,
            geometry
          });
        }
        return res.status(200).json({ success: true, staged: true, id: staged.id, pendingBound: !!geometry });
      } catch (err) {
        return res.status(err.status || 500).json({ error: true, message: err.message || 'Không gửi được đề xuất dự án' });
      }
    }

    // Gộp nhiều ranh KML thành một dự án. keys là khóa ranh; clear=true thì chỉ gỡ các khóa đó khỏi nhóm.
    if (action === 'saveInvestGroup') {
      requirePostFromApp(req);
      await requireAxisAdmin(req, 'dautu');
      const body = readJsonBody(req);
      const keys = [];
      const seen = new Set();
      (Array.isArray(body.keys) ? body.keys : []).forEach(k => {
        const key = cleanInvestText(k, 400);
        if (!key || seen.has(key) || keys.length >= 40) return;
        seen.add(key);
        keys.push(key);
      });
      if (!keys.length) return res.status(400).json({ error: true, message: 'Thiếu ranh cần gộp' });
      const clear = body.clear === true;
      if (!clear && keys.length < 2) return res.status(400).json({ error: true, message: 'Cần ít nhất hai ranh để thành một dự án' });
      const store = parseInvestStore((await getInvestEdits())?.text);
      const drop = new Set(keys);
      const groups = store.groups
        .map(g => ({ id: g.id, keys: g.keys.filter(k => !drop.has(k)) }))
        .filter(g => g.keys.length >= 2);
      if (!clear) groups.push({ id: 'g' + Date.now().toString(36), keys });
      const text = investStoreText(store.items, groups);
      if (text.length > 400000) return res.status(413).json({ error: true, message: 'Bản hiệu chỉnh quá lớn' });
      await gcsWrite.putJson(INVEST_EDITS_NAME, text);
      forgetTextFile(constants.INVEST_EDITS_URL);
      return res.status(200).json({ success: true, groups });
    }

    // Thửa đất địa chính 2016: client đọc PMTiles và chỉ mục thẳng từ bucket, chỉ nhận URL từ đây
    if (action === 'getCadastreInfo') {
      const base = constants.CADASTRE_GCS_BASE;
      res.setHeader('Cache-Control', 'public, max-age=3600, s-maxage=86400, stale-while-revalidate=86400');
      return res.status(200).json({ pmtiles: base + 'thuadat-2016.pmtiles', indexBase: base + 'index/', year: 2016 });
    }

    // Dấu chân GBA: trình duyệt đọc PMTiles (Range) và agg.json thẳng từ bucket
    if (action === 'getGbaInfo') {
      const base = constants.GBA_GCS_BASE;
      res.setHeader('Cache-Control', 'public, max-age=3600, s-maxage=86400, stale-while-revalidate=86400');
      return res.status(200).json({ pmtiles: base + 'buildings.pmtiles', agg: base + 'agg.json' });
    }

    // Số tầng quản trị sửa trên dấu chân. File riêng, không đụng bldg-overrides.
    if (action === 'getBldgFloors') {
      let pack = { v: 1, saved: 0, edits: {} };
      try { pack = await bldgFloors.readPack(); } catch (err) { console.warn('Đọc số tầng công trình:', err.message); }
      setCdn(res, ...CDN_EDIT);
      return res.status(200).json({ v: 1, saved: pack.saved || 0, edits: pack.edits || {} });
    }

    if (action === 'saveBldgFloor') {
      requirePostFromApp(req);
      await requireAdmin(req);
      const body = readJsonBody(req);
      const next = await bldgFloors.saveEdit(body);
      return res.status(200).json({ success: true, saved: true, at: next.saved, edits: next.edits });
    }

    // Dấu chân nhà quản trị vẽ thêm. File riêng, cạnh bản sửa tầng, không đụng bldg-overrides.
    if (action === 'getBldgAdditions') {
      let pack = { v: 1, saved: 0, features: [] };
      try { pack = await bldgAdditions.readPack(); } catch (err) { console.warn('Đọc dấu chân nhà thêm:', err.message); }
      setCdn(res, ...CDN_EDIT);
      return res.status(200).json({ v: 1, saved: pack.saved || 0, features: pack.features || [] });
    }

    if (action === 'saveBldgAddition') {
      requirePostFromApp(req);
      const user = await requireAdmin(req);
      const body = readJsonBody(req);
      const next = await bldgAdditions.saveChange(body, user);
      return res.status(200).json({ success: true, saved: true, at: next.saved, features: next.features });
    }

    // Tab Chung cư: Apps Script đọc sheet; chưa deploy thì lấy bản đã đồng bộ trên bucket
    if (action === 'getChungCu') {
      let data = null;
      try {
        data = await callAppsScript({ action: 'getChungCu' });
      } catch (err) {
        console.warn('Đọc tab Chung cư qua Apps Script lỗi:', err.message);
      }
      if (!data || !Array.isArray(data.items)) {
        try {
          const r = await axios.get(`${constants.GBA_GCS_BASE}chungcu.json`, { timeout: 12000, validateStatus: () => true });
          if (r.status < 400 && r.data && Array.isArray(r.data.items)) data = r.data;
        } catch (err) {
          console.warn('Đọc chungcu.json lỗi:', err.message);
        }
      }
      res.setHeader('Cache-Control', 'public, max-age=60, s-maxage=120, stale-while-revalidate=600');
      return res.status(200).json({ v: 1, items: (data && data.items) || [] });
    }

    if (action === 'saveChungCu') {
      requirePostFromApp(req);
      await requireAdmin(req);
      const body = readJsonBody(req);
      const items = sanitizeChungCuItems(body && body.items);
      if (!items || !items.length) return res.status(400).json({ error: true, message: 'Không có dòng chung cư hợp lệ' });
      const result = await callAppsScript({ action: 'saveChungCu' }, { action: 'saveChungCu', items });
      if (result.saved !== true) {
        return res.status(502).json({ error: true, message: 'Apps Script chưa ghi được tab Chung cư (đã triển khai phiên bản mới của Code.gs chưa?)' });
      }
      return res.status(200).json({ success: true, saved: true, count: result.count || items.length });
    }

    // Tab NOXH: nguồn chung cư. Chưa có tab thì trả 4 dự án hiện trạng đóng gói sẵn.
    if (action === 'getNoxh') {
      const live = await loadNoxhPack();
      res.setHeader('Cache-Control', 'public, max-age=60, s-maxage=60, stale-while-revalidate=300');
      return res.status(200).json({
        v: 1,
        source: live.source,
        version: live.pack.version,
        items: live.pack.items
      });
    }

    if (action === 'saveNoxh') {
      requirePostFromApp(req);
      await requireAdmin(req);
      const body = readJsonBody(req);
      const items = sanitizeNoxhItems(body && body.items);
      if (!items || !items.length) return res.status(400).json({ error: true, message: 'Không có dòng NOXH hợp lệ' });
      const result = await callAppsScript({ action: 'saveNoxh' }, { action: 'saveNoxh', items });
      if (result.saved !== true) {
        return res.status(502).json({ error: true, message: 'Apps Script chưa ghi được tab NOXH. Dán apps-script/Code.gs rồi Deploy phiên bản mới.' });
      }
      noxhCache = null;
      return res.status(200).json({ success: true, saved: true, count: result.count || items.length });
    }

    // Đường trục chính rút gọn cả thành phố (mức phóng còn thấy một lúc nhiều phường, trên mức một biểu đồ tròn)
    if (action === 'getMainRoads') {
      const cv = Math.max(0, Math.round(Number(req.query.cv) || 0));
      let lines = null;
      try {
        lines = await roads.mainRoadLines(cv);
      } catch (err) {
        console.warn('Đọc đường trục chính lỗi:', err.message);
      }
      if (!lines) return res.status(404).json({ error: true, message: 'Chưa có đường trục chính mức toàn thành phố' });
      res.setHeader('Cache-Control', 'public, max-age=300, s-maxage=600, stale-while-revalidate=86400');
      return res.status(200).json({ v: 1, lines });
    }

    // Mạng lưới đường toàn thành phố (Admin tải từ OSM theo phường, lưu bucket roads/v2/ qua Apps Script)
    // "Phạm vi thực tế": cắt đường quanh công trình từ mạng lưới đã lưu; chưa tải đủ → 404, trình duyệt tự hỏi Overpass
    if (action === 'getRoads') {
      const pt = parseCoordInBounds(req.query.lat, req.query.lng);
      if (!pt) return res.status(400).json({ error: true, message: "Tọa độ không hợp lệ" });
      const r = roads.roadsRadius(parseRadius(req.query.r));
      if (r > roads.ROADS_MAX_RADIUS) return res.status(404).json({ error: true, message: 'Bán kính quá lớn — trình duyệt tự tải' });
      const cv = Math.max(0, Math.round(Number(req.query.cv) || 0));
      let ways = null;
      try {
        ways = await roads.waysAround(pt.lat, pt.lng, r, cv);
      } catch (err) {
        console.warn('Đọc mạng lưới đường lỗi:', err.message);
      }
      if (!ways) return res.status(404).json({ error: true, message: 'Chưa có mạng lưới đường lưu sẵn' });
      // Bản lưu cũ chưa có nhóm vẽ: cache ngắn để Admin tải lại mạng lưới là có màu theo nhóm ngay
      const legacy = ways.some(w => w.length < 4);
      res.setHeader('Cache-Control', legacy
        ? 'public, max-age=600, s-maxage=600'
        : 'public, max-age=86400, s-maxage=604800, stale-while-revalidate=86400');
      return res.status(200).json({ v: 2, r, ways, source: 'network' });
    }

    // Chiều dài đường trục chính / kiệt theo phường (tính lúc Admin tải mạng lưới, lưu trong index)
    // custom: phiên bản + chiều dài theo phường của tuyến Admin vẽ bổ sung (client cộng thêm vào index)
    if (action === 'getWardRoads') {
      const fresh = req.query.fresh === '1';
      const index = await roads.readRoadsIndex(fresh);
      let custom = null;
      try {
        const c = await roads.readCustomRoads(0, fresh);
        custom = { saved: c.saved, count: c.roads.length, extra: roads.customExtra(c) };
      } catch (err) {
        console.warn('Đọc tuyến đường bổ sung lỗi:', err.message);
      }
      res.setHeader('Cache-Control', fresh || !custom ? 'no-store' : 'public, max-age=300, s-maxage=600, stale-while-revalidate=86400');
      return res.status(200).json({ v: 2, total: (index && index.total) || 0, wards: (index && index.wards) || {}, custom });
    }

    // 1 phần mạng lưới đường đã lưu của 1 phường (bucket không mở CORS cho trình duyệt) — Admin tách chiều dài theo nhóm vẽ
    if (action === 'getRoadPart') {
      const index = await roads.readRoadsIndex();
      const ward = String(req.query.ward || '').trim();
      const part = Math.round(Number(req.query.part));
      const entry = index && Object.prototype.hasOwnProperty.call(index.wards, ward) ? index.wards[ward] : null;
      if (!entry || !(part >= 0 && part < entry.parts)) return res.status(404).json({ error: true, message: 'Không có phần mạng lưới đường này' });
      const ways = await roads.readPart(ward, part, entry.at);
      res.setHeader('Cache-Control', 'public, max-age=3600, s-maxage=86400');
      return res.status(200).json({ v: 2, ward, part, at: entry.at, ways });
    }

    // Danh sách tuyến bổ sung đầy đủ (màn hình Admin vẽ / xóa tuyến)
    if (action === 'getCustomRoads') {
      const c = await roads.readCustomRoads(0, true);
      setCdn(res, ...CDN_EDIT);
      return res.status(200).json({ v: 2, saved: c.saved, roads: c.roads });
    }

    // Ghi đè toàn bộ danh sách tuyến bổ sung; base = phiên bản client đang sửa (khác bản trên bucket → 409, tránh 2 tab ghi đè nhau)
    if (action === 'saveCustomRoads') {
      requirePostFromApp(req);
      await requireAdmin(req);
      const body = readJsonBody(req);
      const list = roads.parseCustomRoads(body.roads);
      if (!list) return res.status(400).json({ error: true, message: 'Dữ liệu tuyến đường bổ sung không hợp lệ' });
      const current = await roads.readCustomRoads(0, true);
      if (Math.round(Number(body.base) || 0) !== current.saved) {
        return res.status(409).json({ error: true, message: 'Danh sách tuyến bổ sung vừa được sửa ở phiên khác — mở lại chế độ vẽ để tải bản mới' });
      }
      const payload = { v: 2, saved: Date.now(), roads: list };
      const content = JSON.stringify(payload);
      if (content.length > roads.MAX_PART_CHARS) return res.status(413).json({ error: true, message: 'Danh sách tuyến bổ sung quá lớn' });
      const result = await callAppsScript({ action: 'saveRoads' }, { action: 'saveRoads', key: 'custom', content });
      if (result.saved !== true) {
        return res.status(502).json({ error: true, message: 'Apps Script chưa ghi được lên bucket (đã triển khai phiên bản mới của Code.gs chưa?)' });
      }
      roads.rememberCustom(payload);
      return res.status(200).json({ success: true, saved: true, at: payload.saved, count: list.length });
    }

    // Vùng hiệu chỉnh raster dân cư (Admin vẽ xóa / thêm pixel dân cư) — đọc đầy đủ cho màn hình Admin
    if (action === 'getPopEdits') {
      const d = await popEdits.readPopEdits(true);
      setCdn(res, ...CDN_EDIT);
      return res.status(200).json({ v: 1, saved: d.saved, edits: d.edits, asset: d.asset, bake: d.bake });
    }

    // Ghi đè toàn bộ vùng hiệu chỉnh; base = phiên bản client đang sửa (khác bản trên bucket → 409)
    if (action === 'savePopEdits') {
      requirePostFromApp(req);
      await requireAdmin(req);
      const body = readJsonBody(req);
      const list = popEdits.parsePopEdits(body.edits);
      if (!list) return res.status(400).json({ error: true, message: 'Dữ liệu vùng hiệu chỉnh dân cư không hợp lệ' });
      const current = await popEdits.readPopEdits(true);
      if (current.bake) {
        return res.status(409).json({ error: true, message: 'Đang ghi cố định vào asset — chờ tác vụ GEE xong rồi sửa tiếp' });
      }
      if (Math.round(Number(body.base) || 0) !== current.saved) {
        return res.status(409).json({ error: true, message: 'Vùng hiệu chỉnh dân cư vừa được sửa ở phiên khác — mở lại panel để tải bản mới' });
      }
      const payload = popEdits.buildPayload({ saved: Date.now(), edits: list, asset: current.asset });
      await writePopEdits(payload);
      return res.status(200).json({ success: true, saved: true, at: payload.saved, count: list.length });
    }

    // Overlay sổ tay QH: admin thêm đồ án / ĐCCB → catalog/so-tay-edits.json (Class A hiếm, chỉ khi Admin ghi)
    if (action === 'saveSoTayEdits') {
      requirePostFromApp(req);
      await requireAdmin(req);
      const body = readJsonBody(req);
      const edits = body && body.edits && typeof body.edits === 'object' ? body.edits : null;
      if (!edits) return res.status(400).json({ error: true, message: 'Thiếu dữ liệu sổ tay bổ sung' });
      const projects = Array.isArray(edits.projects) ? edits.projects : [];
      const dccb = Array.isArray(edits.dccb) ? edits.dccb : [];
      const links = Array.isArray(edits.links) ? edits.links : [];
      const patches = Array.isArray(edits.patches) ? edits.patches : [];
      if (projects.length > 500 || dccb.length > 2000 || links.length > 2000 || patches.length > 2000) {
        return res.status(413).json({ error: true, message: 'Quá nhiều bản ghi sổ tay bổ sung' });
      }
      const payload = {
        v: 1,
        saved: Date.now(),
        projects,
        dccb,
        links,
        patches
      };
      const content = JSON.stringify(payload);
      if (content.length > 1500000) {
        return res.status(413).json({ error: true, message: 'Dữ liệu sổ tay bổ sung quá lớn' });
      }
      const result = await callAppsScript(
        { action: 'saveSoTayEdits' },
        { action: 'saveSoTayEdits', content }
      );
      if (result.saved !== true) {
        return res.status(502).json({
          error: true,
          message: 'Apps Script chưa ghi được sổ tay bổ sung (đã triển khai phiên bản mới của Code.gs chưa?)'
        });
      }
      return res.status(200).json({
        success: true,
        saved: true,
        at: payload.saved,
        projects: projects.length,
        dccb: dccb.length
      });
    }

    // Danh mục đồ án trục B ↔ tab SoTayQH. Cache RAM 30 giây; không GCS, không Earth Engine.
    if (action === 'getSoTayCatalog') {
      const fresh = String(req.query.fresh || '') === '1';
      const now = Date.now();
      if (!fresh && soTaySheetCache.body && now - soTaySheetCache.at < SOTAY_SHEET_MS) {
        setCdn(res, 'public, max-age=15, s-maxage=30', 'public, s-maxage=30');
        return res.status(200).json(soTaySheetCache.body);
      }
      let rows = [];
      let live = false;
      try {
        const data = await callAppsScript({ action: 'getSoTaySheet' }, { action: 'getSoTaySheet' });
        rows = Array.isArray(data.rows) ? data.rows.slice(0, 2000) : [];
        live = true;
      } catch (err) {
        console.warn('Đọc tab SoTayQH:', err.message);
      }
      const payload = { v: 1, live, updated: now, rows };
      if (live) soTaySheetCache = { at: now, body: payload };
      setCdn(res, 'public, max-age=15, s-maxage=30', 'public, s-maxage=30');
      return res.status(200).json(payload);
    }

    if (action === 'saveSoTayRow') {
      requirePostFromApp(req);
      checkUrbanEntryRate(req);
      const actor = await entryActor(req);
      if (!actor.admin) {
        let found;
        try {
          found = await callAppsScript({ action: 'getCanBo' }, { action: 'getCanBo', email: actor.email });
        } catch (err) {
          const msg = String(err.message || '');
          if (msg.includes('Action không hợp lệ')) {
            return res.status(503).json({ error: true, message: 'Web app trên Sheet vẫn là bản cũ. Dán apps-script/Code.gs rồi Deploy → Manage deployments → Edit → New version.' });
          }
          throw err;
        }
        const units = Array.isArray(found.units) ? found.units : [];
        if (!units.length) return res.status(403).json({ error: true, message: 'Email chưa được ghi (CanBo tắt hoặc chưa có).' });
      }
      const body = readJsonBody(req);
      const row = sanitizeSoTaySheetRow(body && body.row);
      if (!row) return res.status(400).json({ error: true, message: 'Dòng sổ tay không hợp lệ (thiếu mã đồ án).' });
      let result;
      try {
        result = await scriptEntry('upsertSoTayRow', {
          action: 'upsertSoTayRow',
          email: actor.email,
          admin: !!actor.admin,
          row
        });
      } catch (err) {
        const msg = String(err.message || '');
        if (msg.includes('Action không hợp lệ')) {
          return res.status(503).json({ error: true, message: 'Web app trên Sheet vẫn là bản cũ. Dán apps-script/Code.gs rồi Deploy → Manage deployments → Edit → New version.' });
        }
        throw err;
      }
      soTaySheetCache = { at: 0, body: null };
      return res.status(200).json({ success: true, saved: true, row: result.row || row });
    }

    if (action === 'saveRoadNetwork') {
      requirePostFromApp(req);
      await requireAdmin(req);
      const body = readJsonBody(req);
      const ward = String(body.ward || '').trim();
      const part = Math.round(Number(body.part));
      const ways = roads.parseNetworkPart(body.ways);
      if (!roads.wardSlug(ward) || ward.length > 80 || !(part >= 0 && part < roads.MAX_PARTS) || !ways) {
        return res.status(400).json({ error: true, message: 'Dữ liệu mạng lưới đường không hợp lệ' });
      }
      const content = JSON.stringify({ v: 2, ward, part, ways });
      if (content.length > roads.MAX_PART_CHARS) return res.status(413).json({ error: true, message: 'Phần mạng lưới đường quá lớn' });
      const result = await callAppsScript({ action: 'saveRoads' }, { action: 'saveRoads', key: `net_${roads.wardSlug(ward)}_${part}`, content });
      if (result.saved !== true) {
        return res.status(502).json({ error: true, message: 'Apps Script chưa ghi được lên bucket (đã triển khai phiên bản mới của Code.gs chưa?)' });
      }
      return res.status(200).json({ success: true, saved: true, ways: ways.length });
    }

    if (action === 'saveWardRoads') {
      requirePostFromApp(req);
      await requireAdmin(req);
      const body = readJsonBody(req);
      const parsed = roads.parseRoadsIndex(body.wards, body.total);
      if (!parsed) return res.status(400).json({ error: true, message: 'Dữ liệu chỉ mục mạng lưới đường không hợp lệ' });
      const payload = { v: 2, saved: Date.now(), ...parsed };
      const result = await callAppsScript({ action: 'saveRoads' }, { action: 'saveRoads', key: 'index', content: JSON.stringify(payload) });
      if (result.saved !== true) {
        return res.status(502).json({ error: true, message: 'Apps Script chưa ghi được lên bucket (đã triển khai phiên bản mới của Code.gs chưa?)' });
      }
      roads.rememberIndex(payload);
      return res.status(200).json({ success: true, saved: true, count: Object.keys(parsed.wards).length });
    }

    if (action === 'importCadBatch') {
      requirePostFromApp(req);
      await requireAdmin(req);
      const body = readJsonBody(req);
      if (body.boundaryOnly) {
        const registry = parseCadRegistry(body.registry);
        const tenQH = sanitizeSheetText(body.tenQH, 120);
        if (!tenQH || !registry || !registry.boundary) {
          return res.status(400).json({ error: true, message: 'Thiếu tên đồ án hoặc ranh giới' });
        }
        try {
          const saved = await projects.patchBoundary({ tenQH, boundary: registry.boundary, boundarySource: 'gis' });
          invalidateAllCaches();
          return res.status(200).json({ success: true, boundaryOnly: true, slug: saved.slug, bucket: saved.via });
        } catch (err) {
          return res.status(err.status || 500).json({ error: true, message: err.message || 'Không cập nhật được ranh' });
        }
      }
      const rawItems = Array.isArray(body.items) ? body.items : [];
      const rawLands = Array.isArray(body.lands) ? body.lands : [];
      if (!(rawItems.length + rawLands.length) || rawItems.length + rawLands.length > CAD_BATCH_MAX) {
        return res.status(400).json({ error: true, message: `Mỗi lần gửi 1–${CAD_BATCH_MAX} lô` });
      }
      const phase = body.phase === 'QH' ? 'QH' : 'HT';
      const fileName = sanitizeSheetText(body.fileName, 120) || 'DXF';
      const tenQH = sanitizeSheetText(body.tenQH, 120) || projects.projectTitle(fileName);
      const named = projects.namedPhase(fileName);
      let landsReset = body.landsReset === 'HT' || body.landsReset === 'QH' ? body.landsReset : body.landsReset === true;
      if (landsReset === true && named) landsReset = named;
      const infraReset = body.infraReset === 'HT' || body.infraReset === 'QH' || body.infraReset === 'BOTH'
        ? body.infraReset
        : (body.infraReset === true ? (named || phase) : null);
      const items = [];
      for (let i = 0; i < rawItems.length; i++) {
        const item = parseCadItem(rawItems[i], phase);
        if (!item) return res.status(400).json({ error: true, message: `Lô thứ ${i + 1} không hợp lệ (loại, tọa độ, phường, diện tích hoặc giai đoạn)` });
        items.push(item);
      }
      const lands = rawLands.map(parseLandItem).filter(Boolean);
      const sync = body.sync !== false;
      const registry = parseCadRegistry(body.registry);
      const sheetItems = items.map(sheetItem);
      let result = { created: [], updated: [], skipped: [], lotIds: [] };
      if (sheetItems.length || registry || sync) {
        const namePair = await projects.splitProjectName(tenQH);
        const sheetReg = registry && !registry.keepBoundary
          ? {
            boundary: registry.boundary, wards: registry.wards, infra: registry.infra, lands: registry.lands,
            popHT: registry.popHT, popQH: registry.popQH,
            tenDayDu: registry.tenDayDu || namePair.tenDayDu,
            tenRutGon: registry.tenRutGon || namePair.tenRutGon
          }
          : null;
        result = await callAppsScript({ action: 'importCadBatch' }, {
          action: 'importCadBatch',
          phase,
          fileName,
          sync,
          syncCad: false,
          skipDxf: true,
          items: sheetItems,
          lands: [],
          landsReset: false,
          registry: sheetReg
        });
      }
      if (items.length && !Array.isArray(result.lotIds)) {
        const asGet = result && result.type === 'FeatureCollection';
        return res.status(502).json({
          error: true,
          message: asGet
            ? 'Apps Script nhận lệnh ghi thành lệnh đọc (doGet, mất dữ liệu POST), Sheet chưa bị ghi. Kiểm tra GAS_BASE_URL trên Cloud Run là URL /exec của deployment đang dùng (Manage deployments → Edit → New version, không tạo deployment mới), rồi bấm Ghi lại.'
            : `Apps Script chưa trả mã lô (lotIds), phản hồi chỉ có: ${Object.keys(result || {}).slice(0, 8).join(', ') || 'rỗng'}. Deploy Code.gs → New version, rồi bấm Ghi lại để ghi tiếp.`
        });
      }
      const saved = await projects.saveChunk({
        tenQH,
        fileName,
        items,
        lotIds: result.lotIds || [],
        lands,
        landsReset,
        infraReset,
        points: Array.isArray(body.points) ? parseCadPoints(body.points) : null,
        registry
      });
      if (sync) invalidateAllCaches();
      return res.status(200).json({
        success: true,
        created: result.created || [],
        updated: result.updated || [],
        skipped: result.skipped || [],
        lands: lands.length,
        landsDropped: rawLands.length - lands.length,
        polygonsDropped: items.reduce((n, it) => n + it.stages.filter(s => !s.point && s.geometry && !sheetGeometry(s.geometry)).length, 0),
        slug: saved.slug,
        bucket: saved.via
      });
    }

    // Admin sửa 1 lô từ bảng thông tin: lô hạ tầng (INFRA) ghi dòng Sheet theo ID, lô đất khác (DXF) ghi file đồ án trên bucket
    if (action === 'editLot') {
      requirePostFromApp(req);
      await requireAdmin(req);
      const body = readJsonBody(req);
      const id = String(body.id || '').trim();
      if (!LOT_ID_RE.test(id)) return res.status(400).json({ error: true, message: 'Mã lô không hợp lệ' });
      const raw = body.fields && typeof body.fields === 'object' ? body.fields : {};
      if (body.kind === 'DXF' && body.toInfra) {
        const tenQH = sanitizeSheetText(body.tenQH, 120);
        const phase = body.phase === 'QH' ? 'QH' : 'HT';
        const to = typeof body.toInfra === 'object' ? body.toInfra : {};
        const code = String(to.code || '').toUpperCase();
        if (!tenQH || !LAND_TO_INFRA_CODES.has(code)) {
          return res.status(400).json({ error: true, message: 'Thiếu đồ án hoặc loại hạ tầng không hợp lệ' });
        }
        try {
          const land = await projects.readLand({ tenQH, id, phase });
          const layer = sanitizeSheetText(`${String(raw.layer || land.layer || code).split(' → ')[0].slice(0, 50)} → ${code}`, 60);
          const item = parseCadItem({
            type: constants.codeMap[code], idPrefix: code, nhom: to.nhom,
            name: sanitizeSheetText(raw.name, 150) || land.name, ward: to.ward, lat: to.lat, lng: to.lng, layer,
            plan: { ...(land.plan || {}), ...(raw.plan && typeof raw.plan === 'object' ? raw.plan : {}) },
            stages: [{ phase, area: land.area, geometry: land.geometry, layer }]
          }, phase);
          if (!item) return res.status(400).json({ error: true, message: 'Lô không chuyển được: thiếu phường, điểm ngoài phạm vi Huế hoặc ranh / diện tích lỗi' });
          const result = await callAppsScript({ action: 'importCadBatch' }, {
            action: 'importCadBatch', phase, fileName: `${phase}-${tenQH}`, sync: true, syncCad: false, skipDxf: true,
            items: [sheetItem(item)], lands: [], landsReset: false, registry: null
          });
          const newId = Array.isArray(result.lotIds) ? result.lotIds[0] : null;
          if (!newId) {
            const why = (result.skipped || [])[0];
            return res.status(502).json({ error: true, message: why ? `Sheet bỏ qua: ${why}` : 'Apps Script chưa trả mã công trình: Deploy Code.gs → New version' });
          }
          invalidateAllCaches();
          let done;
          try {
            done = await projects.landToInfra({ tenQH, id, phase, newId, layer });
          } catch (err) {
            return res.status(500).json({ error: true, message: `Sheet đã có ${newId} nhưng chưa thay được lô ${id} trong file đồ án: ${err.message}` });
          }
          return res.status(200).json({ success: true, kind: 'DXF', id, newId, type: item.type, saved: done.saved, lot: done.lot, bucket: done.via });
        } catch (err) {
          return res.status(err.status || 500).json({ error: true, message: err.message || 'Không chuyển được lô' });
        }
      }
      if (body.kind === 'DXF') {
        const tenQH = sanitizeSheetText(body.tenQH, 120);
        const fields = parseLandEdit(raw);
        if (!tenQH || !fields) return res.status(400).json({ error: true, message: 'Thiếu đồ án, hoặc thông tin sửa không hợp lệ (layer trống, ranh lô lỗi / ra ngoài phạm vi Huế)' });
        const sameLayer = body.sameLayer === true;
        if (sameLayer && fields.geometry) return res.status(400).json({ error: true, message: 'Sửa đồng loạt cả layer không kèm sửa ranh lô' });
        try {
          const saved = await projects.patchLand({ tenQH, id, phase: body.phase === 'QH' ? 'QH' : 'HT', fields, sameLayer });
          return res.status(200).json({ success: true, kind: 'DXF', id, saved: saved.saved, land: saved.land, lands: saved.lands, bucket: saved.via });
        } catch (err) {
          return res.status(err.status || 500).json({ error: true, message: err.message || 'Không ghi được file đồ án' });
        }
      }
      const fields = parseInfraEdit(raw);
      const type = raw.type === undefined ? '' : String(raw.type);
      if (type && type !== '6-THPT' && !Object.values(constants.codeMap).includes(type)) {
        return res.status(400).json({ error: true, message: 'Loại hạ tầng không hợp lệ' });
      }
      const editing = Object.keys(raw).some(k => k !== 'type' && k !== 'layer');
      if ((editing && !fields) || (!editing && !type)) {
        return res.status(400).json({ error: true, message: 'Thông tin sửa không hợp lệ (tên trống hoặc quy mô không phải số ≥ 0)' });
      }
      // Đổi loại = mã mới ở tab loại đích (Apps Script), rồi đổi mã + layer các lô của công trình trong file đồ án
      if (type) {
        const result = await callAppsScript({ action: 'retypeInfraRow' }, { action: 'retypeInfraRow', id, type, fields: fields || {} });
        if (!result.newId) {
          return res.status(502).json({ error: true, message: 'Apps Script chưa có retypeInfraRow: Deploy Code.gs → Manage deployments → Edit → New version' });
        }
        // Bản GAS đủ nhanh trả script=retype-fast-4; thiếu → Deploy New version chưa ăn
        if (result.script !== 'retype-fast-4') {
          console.warn(`retypeInfraRow script=${result.script || 'none'} (cần retype-fast-4) — Deploy Code.gs New version`);
        }
        const tenQH = sanitizeSheetText(body.tenQH, 120);
        const layer = sanitizeSheetText(raw.layer, 60);
        let lots = 0;
        let saved = 0;
        if (tenQH) {
          try {
            const done = await projects.retypeInfraLot({ tenQH, id, newId: result.newId, layer });
            lots = done.changed;
            saved = done.saved;
          } catch (err) {
            console.warn(`Đổi mã lô ${id} → ${result.newId} trong đồ án «${tenQH}»:`, err.message);
          }
        }
        invalidateAllCaches();
        return res.status(200).json({
          success: true, kind: 'INFRA', id, newId: result.newId, tab: result.tab || '', lots, saved,
          dropped: Array.isArray(result.dropped) ? result.dropped : [], script: result.script || ''
        });
      }
      const result = await callAppsScript({ action: 'editInfraRow' }, { action: 'editInfraRow', id, fields });
      invalidateAllCaches();
      return res.status(200).json({ success: true, kind: 'INFRA', id, tab: result.tab || '' });
    }

    // Admin xóa 1 lô từ bảng thông tin: INFRA xóa dòng Sheet theo ID (kèm ranh lô trong file đồ án), DXF xóa lô khỏi file đồ án
    if (action === 'deleteLot') {
      requirePostFromApp(req);
      await requireAdmin(req);
      const body = readJsonBody(req);
      const id = String(body.id || '').trim();
      if (!LOT_ID_RE.test(id)) return res.status(400).json({ error: true, message: 'Mã lô không hợp lệ' });
      const tenQH = sanitizeSheetText(body.tenQH, 120);
      if (body.kind === 'DXF') {
        if (!tenQH) return res.status(400).json({ error: true, message: 'Thiếu tên đồ án' });
        try {
          const done = await projects.deleteLot({ tenQH, id, kind: 'DXF', phase: body.phase === 'QH' ? 'QH' : 'HT' });
          return res.status(200).json({ success: true, kind: 'DXF', id, saved: done.saved, bucket: done.via });
        } catch (err) {
          return res.status(err.status || 500).json({ error: true, message: err.message || 'Không ghi được file đồ án' });
        }
      }
      const result = await callAppsScript({ action: 'deleteInfraRow' }, { action: 'deleteInfraRow', id });
      let lots = 0;
      if (tenQH) {
        try {
          lots = (await projects.deleteLot({ tenQH, id, kind: 'INFRA' })).removed;
        } catch (err) {
          console.warn(`Xóa ranh lô ${id} khỏi đồ án «${tenQH}»:`, err.message);
        }
      }
      invalidateAllCaches();
      return res.status(200).json({ success: true, kind: 'INFRA', id, rows: Number(result.rows) || 0, lots });
    }

    // Admin xóa 1 lớp chính của đồ án (layer = su-dung-dat | diem-chuc-nang | ranh-gioi | hien-trang)
    if (action === 'deleteProjectLayer') {
      requirePostFromApp(req);
      await requireAdmin(req);
      const body = readJsonBody(req);
      const tenQH = sanitizeSheetText(body.tenQH, 120);
      const role = String(body.layer ?? '').slice(0, 40);
      if (!tenQH) return res.status(400).json({ error: true, message: 'Thiếu tên đồ án' });
      try {
        const done = await projects.deleteLayer({ tenQH, role });
        return res.status(200).json({ success: true, removed: done.removed, saved: done.saved, counts: done.counts, bucket: done.via });
      } catch (err) {
        return res.status(err.status || 500).json({ error: true, message: err.message || 'Không ghi được file đồ án' });
      }
    }

    // Admin kiểm tra link quyết định (mở trang, nhận PDF hoặc trang xem) trước khi gán vào đồ án
    if (action === 'reviewProjectDecision') {
      requirePostFromApp(req);
      await requireAdmin(req);
      const url = String(readJsonBody(req).url || '').trim();
      if (!url) return res.status(400).json({ error: true, message: 'Thiếu link' });
      try {
        const review = await projects.reviewDecisionLink(url);
        return res.status(200).json({ success: true, ...review });
      } catch (err) {
        return res.status(err.status || 500).json({ error: true, message: err.message || 'Không kiểm tra được link' });
      }
    }

    // Giữ endpoint cũ (URL PUT thẳng bucket). Admin hiện gửi PDF ≤ 10 MB base64 qua putProjectDoc / putProjectDecision
    // vì bucket không mở CORS trình duyệt (PUT → Failed to fetch).
    if (action === 'signProjectPdf') {
      requirePostFromApp(req);
      await requireAdmin(req);
      const body = readJsonBody(req);
      const purpose = String(body.purpose || '');
      if (!['decision', 'doc', 'adjust'].includes(purpose)) {
        return res.status(400).json({ error: true, message: 'Không rõ loại file PDF.' });
      }
      const bytes = Number(body.bytes);
      if (!Number.isInteger(bytes) || bytes < 5) return res.status(400).json({ error: true, message: 'File PDF rỗng.' });
      if (bytes > pdfLimits.PDF_ADMIN_MAX_BYTES) return res.status(413).json({ error: true, message: pdfLimits.tooBigMessage(true) });
      if (bytes <= pdfLimits.PDF_INLINE_MAX_BYTES) {
        return res.status(400).json({ error: true, message: 'File PDF tối đa 2 MB gửi kèm yêu cầu, không cần đường tải trực tiếp.' });
      }
      const token = crypto.randomBytes(16).toString('hex');
      try {
        const signed = gcsWrite.signPutUrl({
          name: `projects/_pdf-in/${token}.pdf`,
          contentType: 'application/pdf',
          bytes
        });
        return res.status(200).json({ success: true, token, url: signed.url, headers: signed.headers });
      } catch (err) {
        const message = err.code === 'NO_SA'
          ? 'Tải PDF lớn hơn 2 MB cần service account ghi bucket (GEE_PRIVATE_KEY, quyền roles/storage.objectAdmin trên hue-infra-data-us).'
          : (err.message || 'Không cấp được đường tải PDF.');
        return res.status(err.status || 500).json({ error: true, message });
      }
    }

    // Admin gắn PDF tối đa 10 MB (base64 trong thân) hoặc link đã kiểm tra. stagedToken còn nhận nếu client cũ đã PUT.
    // body.layer / ?layer=: gắn cho lớp bản đồ dùng chung, không ghi cột LinkQD trên sheet DS_DoAn.
    if (action === 'putProjectDecision') {
      requirePostFromApp(req);
      await requireAdmin(req);
      const body = readJsonBody(req);
      const { layer, tenQH } = resolveProjectTarget(body, req.query);
      const parseErr = jsonBodyOrQueryError(body, layer, tenQH);
      if (parseErr) return res.status(400).json({ error: true, message: parseErr });
      if (!layer && !tenQH) {
        return res.status(400).json({ error: true, message: 'Thiếu tên đồ án hoặc mã lớp bản đồ' });
      }
      const url = String(body.url || '').trim();
      const staged = stagedTokenOf(body);
      let buffer = null;
      if (!url && !staged) {
        if (body.__jsonParseError) {
          return res.status(400).json({
            error: true,
            message: 'Thân JSON PDF không đọc được dù đã biết lớp/đồ án. Thử file nhỏ hơn hoặc gửi lại.'
          });
        }
        try { buffer = pdfLimits.inlineBuffer(body.pdf, true); }
        catch (err) { return sendInlinePdfError(res, err); }
      }
      try {
        const saved = url
          ? await projects.saveDecisionLink({ tenQH, layer, url })
          : await projects.saveDecision({ tenQH, layer, fileName: body.name, buffer, stagedToken: staged });
        const accessUrl = url ? saved.url : saved.accessUrl;
        let sheet = !!layer;
        let sheetMessage = '';
        if (!layer) {
          try {
            await callAppsScript({ action: 'setProjectLink' }, { action: 'setProjectLink', project: tenQH, link: accessUrl });
            sheet = true;
          } catch (err) {
            sheetMessage = err.message || 'Chưa ghi được cột LinkQD trên sheet';
          }
        }
        return res.status(200).json({
          success: true, kind: saved.kind || (url ? 'link' : 'pdf'), slug: saved.slug, name: saved.name,
          bytes: saved.bytes, at: saved.at, url: saved.url || '', embed: saved.embed === true,
          note: saved.note, accessUrl, sheet, sheetMessage, bucket: saved.via
        });
      } catch (err) {
        return res.status(err.status || 500).json({ error: true, message: err.message || 'Không ghi được quyết định' });
      }
    }

    // Văn bản kèm hồ sơ đồ án hoặc lớp dùng chung (body.layer / ?layer=): quy chế (quy-dinh), thuyết minh… Không ghi cột LinkQD.
    if (action === 'putProjectDoc') {
      requirePostFromApp(req);
      await requireAdmin(req);
      const body = readJsonBody(req);
      const { layer, tenQH } = resolveProjectTarget(body, req.query);
      const role = String(body.docRole || req.query.docRole || '').slice(0, 20);
      const parseErr = jsonBodyOrQueryError(body, layer, tenQH);
      if (parseErr) return res.status(400).json({ error: true, message: parseErr });
      if (!layer && !tenQH) {
        return res.status(400).json({ error: true, message: 'Thiếu tên đồ án hoặc mã lớp bản đồ' });
      }
      const url = String(body.url || '').trim();
      const staged = stagedTokenOf(body);
      let buffer = null;
      if (!url && !staged) {
        if (body.__jsonParseError) {
          return res.status(400).json({
            error: true,
            message: 'Thân JSON PDF không đọc được dù đã biết lớp/đồ án. Thử file nhỏ hơn hoặc gửi lại.'
          });
        }
        try { buffer = pdfLimits.inlineBuffer(body.pdf, true); }
        catch (err) { return sendInlinePdfError(res, err); }
      }
      try {
        const replaceId = String(body.docId || req.query.docId || '').slice(0, 16);
        const saved = url
          ? await projects.saveProjectDoc({ tenQH, layer, role, url, replaceId })
          : await projects.saveProjectDoc({ tenQH, layer, role, fileName: body.name, buffer, replaceId, stagedToken: staged });
        return res.status(200).json({ success: true, doc: saved.doc, docs: saved.docs, bucket: saved.via });
      } catch (err) {
        return res.status(err.status || 500).json({ error: true, message: err.message || 'Không ghi được văn bản' });
      }
    }

    if (action === 'deleteProjectDoc') {
      requirePostFromApp(req);
      await requireAdmin(req);
      const body = readJsonBody(req);
      const { layer, tenQH } = resolveProjectTarget(body, req.query);
      const id = String(body.docId || req.query.docId || '').slice(0, 16);
      if ((!layer && !tenQH) || !id) return res.status(400).json({ error: true, message: 'Thiếu văn bản cần gỡ' });
      try {
        const done = await projects.removeProjectDoc(tenQH, id, { layer });
        return res.status(200).json({ success: true, docs: done.docs });
      } catch (err) {
        return res.status(err.status || 500).json({ error: true, message: err.message || 'Không gỡ được văn bản' });
      }
    }

    // Bản vẽ hạ tầng của một đồ án (GeoJSON đường/vùng, WGS84). Lưu riêng, chưa nối mạng toàn thành phố.
    if (action === 'putProjectNet') {
      requirePostFromApp(req);
      await requireAdmin(req);
      const body = readJsonBody(req);
      const tenQH = sanitizeSheetText(body.tenQH, 120);
      const role = String(body.role || '').slice(0, 40);
      if (!tenQH) return res.status(400).json({ error: true, message: 'Thiếu tên đồ án' });
      try {
        const done = await projects.saveNet({ tenQH, role, features: body.features });
        return res.status(200).json({ success: true, saved: done.saved, count: done.count, bucket: done.via });
      } catch (err) {
        return res.status(err.status || 500).json({ error: true, message: err.message || 'Không ghi được bản vẽ' });
      }
    }

    if (action === 'deleteProjectDecision') {
      requirePostFromApp(req);
      await requireAdmin(req);
      const body = readJsonBody(req);
      const { layer, tenQH } = resolveProjectTarget(body, req.query);
      if (layer) {
        try {
          await projects.removeLayerDecision(layer);
          return res.status(200).json({ success: true, sheet: true });
        } catch (err) {
          return res.status(err.status || 500).json({ error: true, message: err.message || 'Không gỡ được quyết định' });
        }
      }
      if (!tenQH) return res.status(400).json({ error: true, message: 'Thiếu tên đồ án hoặc mã lớp bản đồ' });
      try {
        await projects.removeDecision(tenQH);
        let sheet = false;
        try {
          await callAppsScript({ action: 'setProjectLink' }, { action: 'setProjectLink', project: tenQH, link: '' });
          sheet = true;
        } catch (err) { /* cột LinkQD xóa khi triển khai Code.gs mới */ }
        return res.status(200).json({ success: true, sheet });
      } catch (err) {
        return res.status(err.status || 500).json({ error: true, message: err.message || 'Không gỡ được quyết định' });
      }
    }

    // Người dùng gửi PDF tối đa 2 MB: quyết định (+ tùy chọn quy định quản lý, thuyết minh). Chưa ghi decisions.json tới khi admin duyệt.
    if (action === 'submitDecisionProposal') {
      requirePostFromApp(req);
      const admin = await adminOrNull(req);
      if (!admin) checkDecisionProposalRate(req);
      const body = readJsonBody(req);
      const tenQH = sanitizeSheetText(body.tenQH, 120);
      if (!tenQH) return res.status(400).json({ error: true, message: 'Thiếu tên đồ án' });
      let buffer;
      try { buffer = pdfLimits.inlineBuffer(body.pdf, false); }
      catch (err) { return sendInlinePdfError(res, err); }
      const docsIn = Array.isArray(body.docs) ? body.docs.slice(0, 2) : [];
      const docs = [];
      for (const row of docsIn) {
        const role = String(row && row.role || '').slice(0, 20);
        if (role !== 'quy-dinh' && role !== 'thuyet-minh') {
          return res.status(400).json({ error: true, message: 'Loại văn bản kèm không hợp lệ' });
        }
        let docBuf;
        try { docBuf = pdfLimits.inlineBuffer(row.pdf, false, pdfLimits.userMaxBytesForRole(role)); }
        catch (err) { return sendInlinePdfError(res, err); }
        docs.push({ role, fileName: row.name, buffer: docBuf });
      }
      try {
        const proposal = await projects.saveDecisionProposal({
          tenQH, fileName: body.name, buffer, docs
        });
        return res.status(200).json({ success: true, proposal });
      } catch (err) {
        return res.status(err.status || 500).json({ error: true, message: err.message || 'Không gửi được file quyết định' });
      }
    }

    // PDF chờ duyệt: chỉ Admin đọc được (iframe xem trước khi đồng ý / từ chối). docRole = quy-dinh | thuyet-minh.
    if (action === 'getDecisionProposal') {
      requirePostFromApp(req);
      await requireAdmin(req);
      const body = readJsonBody(req);
      const tenQH = sanitizeSheetText(body.tenQH, 120);
      const docRole = String(body.docRole || '').slice(0, 20);
      if (!tenQH) return res.status(400).json({ error: true, message: 'Thiếu tên đồ án' });
      try {
        const file = await projects.readDecisionProposal(tenQH, docRole || undefined);
        const ascii = String(file.name || 'quyet-dinh-cho.pdf').replace(/[^\w.\-]+/g, '_') || 'quyet-dinh-cho.pdf';
        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', `inline; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(file.name || 'quyet-dinh-cho.pdf')}`);
        res.setHeader('Cache-Control', 'no-store');
        res.setHeader('X-Content-Type-Options', 'nosniff');
        return res.status(200).send(file.buffer);
      } catch (err) {
        return res.status(err.status || 500).json({ error: true, message: err.message || 'Không đọc được file chờ duyệt' });
      }
    }

    if (action === 'approveDecisionProposal') {
      requirePostFromApp(req);
      await requireAdmin(req);
      const tenQH = sanitizeSheetText(readJsonBody(req).tenQH, 120);
      if (!tenQH) return res.status(400).json({ error: true, message: 'Thiếu tên đồ án' });
      try {
        const saved = await projects.approveDecisionProposal(tenQH);
        let sheet = false;
        let sheetMessage = '';
        try {
          await callAppsScript({ action: 'setProjectLink' }, { action: 'setProjectLink', project: tenQH, link: saved.accessUrl });
          sheet = true;
        } catch (err) {
          sheetMessage = err.message || 'Chưa ghi được cột LinkQD trên sheet';
        }
        return res.status(200).json({
          success: true, kind: 'pdf', slug: saved.slug, name: saved.name, bytes: saved.bytes, at: saved.at,
          embed: true, accessUrl: saved.accessUrl, sheet, sheetMessage, bucket: saved.via,
          docs: Array.isArray(saved.docs) ? saved.docs : []
        });
      } catch (err) {
        return res.status(err.status || 500).json({ error: true, message: err.message || 'Không duyệt được quyết định' });
      }
    }

    if (action === 'rejectDecisionProposal') {
      requirePostFromApp(req);
      await requireAdmin(req);
      const tenQH = sanitizeSheetText(readJsonBody(req).tenQH, 120);
      if (!tenQH) return res.status(400).json({ error: true, message: 'Thiếu tên đồ án' });
      try {
        await projects.rejectDecisionProposal(tenQH);
        return res.status(200).json({ success: true });
      } catch (err) {
        return res.status(err.status || 500).json({ error: true, message: err.message || 'Không từ chối được file quyết định' });
      }
    }

    // Xóa toàn bộ 1 đồ án (Ten_QH): dòng hạ tầng, tab DXF-NN cũ, ranh lô, dòng DS_DoAn, thư mục projects/<slug>/
    if (action === 'deleteProject') {
      requirePostFromApp(req);
      await requireAdmin(req);
      const body = readJsonBody(req);
      const project = sanitizeSheetText(body.project, 120);
      if (!project) return res.status(400).json({ error: true, message: 'Thiếu tên đồ án' });
      const removed = await projects.deleteProjectFiles(project);
      const result = await callAppsScript({ action: 'deleteProject' }, { action: 'deleteProject', project, syncCad: false });
      invalidateAllCaches();
      return res.status(200).json({
        success: true,
        infra: Number(result.infra) || 0,
        restored: Number(result.restored) || 0,
        lands: Math.max(Number(result.lands) || 0, removed.landCount || 0),
        polygons: Number(result.polygons) || 0,
        slug: removed.slug
      });
    }

    // Đổi Ten_QH: danh mục bucket trước (thư mục giữ nguyên), rồi Sheet (tab hạ tầng, DXF-NN, DS_DoAn, DoAn_SaoLuu, CAD_Polygon).
    // Sheet lỗi giữa chừng thì gọi lại với cùng 2 tên: phần bucket đã đổi được bỏ qua
    if (action === 'renameProject') {
      requirePostFromApp(req);
      await requireAdmin(req);
      const body = readJsonBody(req);
      const project = sanitizeSheetText(body.project, 120);
      const newName = sanitizeSheetText(body.newName, 120);
      if (!project || !newName) return res.status(400).json({ error: true, message: 'Thiếu tên đồ án' });
      if (/^(HT|QH)[-_\s]/i.test(newName)) {
        return res.status(400).json({ error: true, message: 'Tên đồ án không bắt đầu bằng HT- / QH- (tiền tố này dành cho tên file)' });
      }
      const renamed = await projects.renameProject(project, newName);
      const result = await callAppsScript({ action: 'renameProject' }, { action: 'renameProject', project, newName });
      invalidateAllCaches();
      return res.status(200).json({
        success: true,
        bucket: renamed.bucket,
        infra: Number(result.infra) || 0,
        lands: Number(result.lands) || 0,
        registry: Number(result.registry) || 0,
        polygons: Number(result.polygons) || 0
      });
    }

    if (action === 'migrateProjects') {
      requirePostFromApp(req);
      await requireAdmin(req);
      const body = readJsonBody(req);
      const page = await projects.migratePage(body.cursor);
      invalidateAllCaches();
      return res.status(200).json({ success: true, ...page });
    }

    // Người dùng chưa đăng nhập gửi file DXF / KML / GeoJSON ≤ 2 MB → hàng chờ trên bucket (pending/cad/, không ghi Sheet);
    // Admin mở lại file trong khung Nhập hàng loạt, kiểm tra rồi mới ghi
    if (action === 'submitCadPending') {
      requirePostFromApp(req);
      const body = readJsonBody(req);
      const ext = String(body.ext || '').toLowerCase();
      const content = typeof body.content === 'string' ? body.content : '';
      if (!PENDING_CAD_EXTS.includes(ext)) return res.status(400).json({ error: true, message: 'Chỉ nhận file .dxf, .kml / .kmz hoặc .geojson' });
      if (!content || Buffer.byteLength(content, 'utf8') > PENDING_CAD_MAX_BYTES) {
        return res.status(413).json({ error: true, message: 'File rỗng hoặc vượt quá 2 MB' });
      }
      if (!looksLikeCadFile(ext, content)) return res.status(400).json({ error: true, message: `Nội dung file không đúng định dạng ${ext.toUpperCase()}` });
      checkCadPendingRate(req);
      const meta = {
        id: crypto.randomBytes(12).toString('hex'),
        ext,
        fileName: sanitizeSheetText(body.fileName, 120) || `hoso.${ext}`,
        phase: body.phase === 'QH' ? 'QH' : 'HT',
        crs: /^[A-Z0-9_]{1,20}$/.test(String(body.crs || '')) ? String(body.crs) : '',
        sender: sanitizeSheetText(body.sender, 80),
        note: sanitizeSheetText(body.note, 300),
        summary: parsePendingSummary(body.summary)
      };
      const popHT = parseProjectPop(body.popHT);
      const popQH = parseProjectPop(body.popQH);
      if (popHT) meta.popHT = popHT;
      if (popQH) meta.popQH = popQH;
      if (body.kind === 'review' && ext === 'geojson') {
        meta.kind = 'review';
        meta.replaces = sanitizeSheetText(body.replaces, 120);
      }
      const result = await callAppsScript({ action: 'addPendingCad' }, { action: 'addPendingCad', meta, content });
      if (result.full) {
        return res.status(503).json({ error: true, message: 'Hàng chờ duyệt đang đầy — vui lòng thử lại sau hoặc liên hệ Sở Xây dựng' });
      }
      if (result.saved !== true) {
        return res.status(502).json({ error: true, message: 'Chưa lưu được hồ sơ (Apps Script chưa triển khai phiên bản mới của Code.gs?)' });
      }
      return res.status(200).json({ success: true, id: meta.id, count: result.count || 0 });
    }

    if (action === 'getCadPending') {
      requirePostFromApp(req);
      await requireAdmin(req);
      const index = await readPendingCadIndex();
      res.setHeader('Cache-Control', 'no-store');
      return res.status(200).json({ v: 1, saved: index.saved, items: index.items });
    }

    // Nội dung 1 file chờ duyệt (bucket không mở CORS cho trình duyệt) → text thô
    if (action === 'getCadPendingFile') {
      requirePostFromApp(req);
      await requireAdmin(req);
      const id = String(readJsonBody(req).id || '');
      const it = PENDING_CAD_ID.test(id) ? (await readPendingCadIndex()).items.find(x => x.id === id) : null;
      if (!it || !PENDING_CAD_EXTS.includes(it.ext)) return res.status(404).json({ error: true, message: 'Không có hồ sơ này trong hàng chờ' });
      const r = await axios.get(`${constants.PENDING_CAD_BASE}${it.id}.${it.ext}?v=${Date.now()}`, {
        timeout: 20000, responseType: 'text', transformResponse: x => x, validateStatus: () => true
      });
      if (r.status !== 200) return res.status(404).json({ error: true, message: 'File hồ sơ không còn trên bucket' });
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      return res.status(200).send(String(r.data || ''));
    }

    if (action === 'removeCadPending') {
      requirePostFromApp(req);
      await requireAdmin(req);
      const id = String(readJsonBody(req).id || '');
      if (!PENDING_CAD_ID.test(id)) return res.status(400).json({ error: true, message: 'Mã hồ sơ không hợp lệ' });
      const result = await callAppsScript({ action: 'removePendingCad' }, { action: 'removePendingCad', id });
      if (result.success !== true) return res.status(502).json({ error: true, message: 'Apps Script chưa xóa được hồ sơ' });
      return res.status(200).json({ success: true, removed: !!result.removed, count: result.count || 0 });
    }

    // ---- Hồ sơ điều chỉnh cục bộ: Admin ghi thẳng, người dùng vào hàng chờ. PDF người dùng 2 MB, admin 10 MB; ảnh scan ≤ 2 MB ----
    if (action === 'submitAdjust') {
      requirePostFromApp(req);
      const actor = await signedActor(req);
      const admin = actor && isAdminEmail(actor.email) ? actor : null;
      if (!admin) checkAdjustRate(req);
      const body = readJsonBody(req);
      const tenQH = sanitizeSheetText(body.tenQH, 120);
      if (!tenQH) return res.status(400).json({ error: true, message: 'Thiếu tên đồ án' });
      const pdfOnly = body.pdfOnly === true;
      if (pdfOnly) {
        const staged = stagedTokenOf(body);
        let buffer = null;
        if (!staged) {
          try { buffer = pdfLimits.inlineBuffer(body.pdf, !!admin); }
          catch (err) { return sendInlinePdfError(res, err); }
        }
        const saved = await projects.saveAdjustment({
          tenQH, title: body.title, sender: body.sender, note: body.note, pdfOnly: true,
          approved: !!admin, by: admin ? admin.email : '', owner: actor ? actor.email : '',
          id: body.id, soTayMa: body.soTayMa, dccbId: body.dccbId
        });
        try {
          const pdf = await projects.attachAdjustPdf({
            id: saved.id, fileName: body.name, buffer, stagedToken: staged, admin: !!admin
          });
          if (saved.status === 'approved') {
            try { await syncApprovedAdjustToSoTay({ ...saved, soTayMa: body.soTayMa, dccbId: body.dccbId }); }
            catch (syncErr) { /* hồ sơ đã lưu; bảng danh mục cập nhật lần sau */ }
          }
          return res.status(200).json({ success: true, item: { ...saved, pdf } });
        } catch (err) {
          try { await projects.removeAdjustment(saved.id); } catch (e) { /* hồ sơ không còn file nếu xóa chỉ mục lỗi */ }
          return res.status(err.status || 500).json({ error: true, message: err.message || 'Không gắn được PDF quyết định' });
        }
      }
      const saved = await projects.saveAdjustment({
        tenQH, boundary: body.boundary, lots: body.lots, codes: body.codes, title: body.title,
        sender: body.sender, note: body.note, verdict: body.verdict, approved: !!admin, by: admin ? admin.email : '',
        owner: actor ? actor.email : '',
        id: body.id, soTayMa: body.soTayMa, dccbId: body.dccbId
      });
      if (saved.status === 'approved') {
        try { await syncApprovedAdjustToSoTay({ ...saved, soTayMa: body.soTayMa, dccbId: body.dccbId }); }
        catch (syncErr) { /* hồ sơ đã lưu */ }
      }
      return res.status(200).json({ success: true, item: saved });
    }

    // Stub hồ sơ điều chỉnh từ dòng ĐCCB sổ tay (chưa có PDF/DXF).
    if (action === 'ensureAdjustStub') {
      requirePostFromApp(req);
      const actor = await signedActor(req);
      const admin = actor && isAdminEmail(actor.email) ? actor : null;
      if (!admin && !actor) return res.status(401).json({ error: true, message: 'Cần đăng nhập Google' });
      const body = readJsonBody(req);
      const tenQH = sanitizeSheetText(body.tenQH, 120);
      const title = sanitizeSheetText(body.title, 300) || 'Điều chỉnh cục bộ';
      if (!tenQH) return res.status(400).json({ error: true, message: 'Thiếu tên đồ án' });
      try {
        const saved = await projects.ensureAdjustStub({
          tenQH,
          title,
          id: body.id,
          soTayMa: body.soTayMa,
          dccbId: body.dccbId,
          approved: !!admin,
          by: admin ? admin.email : '',
          owner: actor ? actor.email : ''
        });
        if (saved.status === 'approved' || admin) {
          try {
            await syncApprovedAdjustToSoTay({
              ...saved,
              soTayMa: body.soTayMa || saved.soTayMa,
              dccbId: body.dccbId || saved.dccbId,
              title
            });
          } catch (syncErr) { /* stub đã có */ }
        }
        return res.status(200).json({ success: true, item: saved });
      } catch (err) {
        return res.status(err.status || 500).json({ error: true, message: err.message || 'Không tạo được hồ sơ điều chỉnh' });
      }
    }

    if (action === 'putAdjustDraw') {
      requirePostFromApp(req);
      const admin = await adminOrNull(req);
      if (!admin) checkAdjustRate(req);
      const body = readJsonBody(req);
      const saved = await projects.attachAdjustDraw({
        id: String(body.id || ''), boundary: body.boundary, lots: body.lots, codes: body.codes, admin: !!admin
      });
      return res.status(200).json({ success: true, item: saved });
    }

    if (action === 'listOwnAdjustments') {
      requirePostFromApp(req);
      const actor = await verifyGoogleIdToken(readBearerToken(req));
      res.setHeader('Cache-Control', 'private, no-store');
      return res.status(200).json({ v: 1, items: await projects.listOwnAdjustments(actor.email) });
    }

    if (action === 'putAdjustPdf') {
      requirePostFromApp(req);
      const admin = await adminOrNull(req);
      const body = readJsonBody(req);
      const staged = stagedTokenOf(body);
      let buffer = null;
      if (!staged) {
        try { buffer = pdfLimits.inlineBuffer(body.pdf, !!admin); }
        catch (err) { return sendInlinePdfError(res, err); }
      }
      const saved = await projects.attachAdjustPdf({ id: String(body.id || ''), fileName: body.name, buffer, stagedToken: staged, admin: !!admin });
      return res.status(200).json({ success: true, pdf: saved });
    }

    // Ảnh tờ bản vẽ scan + 3 góc định vị; Admin gửi riêng georef (không ảnh) để chấm lại điểm
    if (action === 'putAdjustScan') {
      requirePostFromApp(req);
      const admin = await adminOrNull(req);
      const body = readJsonBody(req);
      const img = typeof body.image === 'string' ? body.image.replace(/\s+/g, '') : '';
      if (img.length > ADJUST_SCAN_B64_MAX) return res.status(413).json({ error: true, message: 'Ảnh scan lớn hơn 2 MB' });
      const saved = await projects.attachAdjustScan({
        id: String(body.id || ''), fileName: body.name, buffer: img ? Buffer.from(img, 'base64') : null, georef: body.georef, admin: !!admin
      });
      return res.status(200).json({ success: true, scan: saved });
    }

    // Ảnh scan sử dụng đất đồ án (Admin): nhiều tờ ≤ 5 MB, meta projects/<slug>/sdd-scans.json
    if (action === 'getSchemeSddScans') {
      const slug = String(req.query.slug || req.query.tenQH || '');
      setCdn(res, ...CDN_READ);
      return res.status(200).json(await projects.listSchemeSddScans(slug));
    }

    if (action === 'putSchemeSddScan') {
      requirePostFromApp(req);
      await requireAdmin(req);
      const body = readJsonBody(req);
      const img = typeof body.image === 'string' ? body.image.replace(/\s+/g, '') : '';
      if (img.length > SDD_SCAN_B64_MAX) return res.status(413).json({ error: true, message: 'Ảnh scan lớn hơn 5 MB' });
      const saved = await projects.putSchemeSddScan({
        slug: body.slug, tenQH: body.tenQH, id: body.id, fileName: body.name,
        buffer: img ? Buffer.from(img, 'base64') : null, georef: body.georef,
        label: body.label, opacity: body.opacity, on: body.on
      });
      return res.status(200).json({ success: true, scan: saved });
    }

    if (action === 'deleteSchemeSddScan') {
      requirePostFromApp(req);
      await requireAdmin(req);
      const body = readJsonBody(req);
      const out = await projects.deleteSchemeSddScan({ slug: body.slug, tenQH: body.tenQH, id: body.id });
      return res.status(200).json({ success: true, ...out });
    }

    if (action === 'getAdjustScan') {
      const admin = req.method === 'POST' ? await requireAdmin(req) : null;
      if (admin) requirePostFromApp(req);
      const id = String(admin ? readJsonBody(req).id : req.query.id || '');
      const file = await projects.readAdjustScan(id, { admin: !!admin });
      res.setHeader('Content-Type', file.type);
      res.setHeader('Cache-Control', admin ? 'no-store' : 'public, max-age=86400');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      return res.status(200).send(file.buffer);
    }

    // GET: hồ sơ đã duyệt (vẽ lên bản đồ quy hoạch). POST kèm token Admin: thêm hồ sơ chờ duyệt
    if (action === 'getAdjustments') {
      const admin = req.method === 'POST' ? await requireAdmin(req) : null;
      if (admin) requirePostFromApp(req);
      if (admin) res.setHeader('Cache-Control', 'private, no-store');
      else setCdn(res, ...CDN_READ);
      return res.status(200).json({ v: 1, items: await projects.listAdjustments({ admin: !!admin }) });
    }

    if (action === 'getAdjustDetail') {
      const admin = req.method === 'POST' ? await requireAdmin(req) : null;
      if (admin) requirePostFromApp(req);
      const id = String(admin ? readJsonBody(req).id : req.query.id || '');
      if (admin) res.setHeader('Cache-Control', 'private, no-store');
      else setCdn(res, ...CDN_READ);
      return res.status(200).json(await projects.readAdjustment(id, { admin: !!admin }));
    }

    if (action === 'getAdjustPdf') {
      const admin = req.method === 'POST' ? await requireAdmin(req) : null;
      if (admin) requirePostFromApp(req);
      const id = String(admin ? readJsonBody(req).id : req.query.id || '');
      const file = await projects.readAdjustPdf(id, { admin: !!admin });
      if (file.direct && file.url) {
        if (admin) res.setHeader('Cache-Control', 'private, no-store');
        else setCdn(res, ...CDN_META);
        return res.status(200).json({ direct: true, url: file.url, name: file.name });
      }
      const ascii = String(file.name).replace(/[^\w.\-]+/g, '_') || 'dieu-chinh.pdf';
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `inline; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(file.name)}`);
      res.setHeader('Cache-Control', admin ? 'no-store' : 'private, max-age=300');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      return res.status(200).send(file.buffer);
    }

    // Admin sửa 1 lô trong hồ sơ (lớp, loại đất, tầng cao, mật độ, hệ số, ranh). Không ghi file đồ án
    if (action === 'editAdjustLot') {
      requirePostFromApp(req);
      await requireAdmin(req);
      const body = readJsonBody(req);
      const saved = await projects.patchAdjustLot({ id: String(body.id || ''), index: body.index, fields: body.fields });
      return res.status(200).json({ success: true, ...saved });
    }

    if (action === 'approveAdjust' || action === 'removeAdjust') {
      requirePostFromApp(req);
      const user = await requireAdmin(req);
      const id = String(readJsonBody(req).id || '');
      if (action === 'approveAdjust') {
        const items = await projects.listAdjustments({ admin: true });
        const before = items.find((x) => x && x.id === id) || null;
        const done = await projects.approveAdjustment(id, user.email);
        if (before) {
          try {
            await syncApprovedAdjustToSoTay({
              id: before.id,
              title: before.title || before.summary,
              soTayMa: before.soTayMa,
              dccbId: before.dccbId
            });
          } catch (syncErr) { /* đã duyệt hồ sơ */ }
        }
        return res.status(200).json({ success: true, ...done });
      }
      const done = await projects.removeAdjustment(id);
      return res.status(200).json({ success: true, ...done });
    }

    // Thể thao, đường sắt, đường thủy nội địa từ OpenStreetMap. Không cần Earth Engine.
    if (action === 'getOsmOpen') {
      res.setHeader('Cache-Control', 'public, max-age=3600, s-maxage=21600, stale-while-revalidate=86400');
      const data = await osmOpen.loadOsmOpen();
      return res.status(200).json(data);
    }

    // Chú giải + URL ô. Năm đã chốt trỏ thẳng PNG trên bucket. Năm đang chạy trỏ getSatTile (map id nằm trong hàm, không ghi vào CDN).
    if (action === 'getSatMeta') {
      const body = satTiles.meta(req.query);
      if (!body) return res.status(400).json({ error: true, message: 'Lớp vệ tinh không hợp lệ' });
      setCdn(res, ...CDN_META);
      return res.status(200).json(body);
    }

    // Ô PNG: năm đã chốt lấy từ bucket nếu có; không thì GEE, thử lại, làm mới map id khi hết hạn.
    if (action === 'getSatTile') {
      try {
        const out = await satTiles.serve(req.query, async () => {
          await initGEE();
          return getGeeContext();
        });
        if (out.body) {
          Object.entries(out.headers || {}).forEach(([k, v]) => res.setHeader(k, v));
          return res.status(out.status).send(out.body);
        }
        if (out.headers) Object.entries(out.headers).forEach(([k, v]) => res.setHeader(k, v));
        else setCdn(res, ...CDN_MISS);
        return res.status(out.status).json({ error: true, message: out.message || 'Ô vệ tinh chưa tải được' });
      } catch (err) {
        console.error('Ô vệ tinh:', err && err.message ? err.message : err);
        setCdn(res, ...CDN_MISS);
        return res.status(502).json({ error: true, message: 'Ô vệ tinh chưa tải được' });
      }
    }

    if (action === 'getSingleIsochrone') {
      const pt = parseCoordInBounds(req.query.lat, req.query.lng);
      if (!pt) return res.status(400).json({ error: true, message: "Tọa độ không hợp lệ" });
      const banKinh = parseRadius(req.query.radius);
      const polyCoords = await calculateNetworkIsochrone16(pt.lat, pt.lng, banKinh);
      return res.status(200).json({
        type: 'Feature',
        geometry: polyCoords,
        properties: { banKinh }
      });
    }

    await initGEE();

    // Lịch tự động đã tắt. Admin nạp tay qua ingestPopNha. syncPopNha chỉ chạy khi có CRON_SECRET.
    if (action === 'syncPopNha') {
      if (!cronAuthorized(req)) return res.status(401).json({ error: true, message: 'Không đúng lịch' });
      try {
        return res.status(200).json(await advancePopNha({ watch: true }));
      } catch (err) {
        console.error('Đồng bộ CSV dân nhà ở lỗi:', err.message);
        return res.status(502).json({ error: true, message: `Chưa đồng bộ được CSV dân nhà ở: ${err.message}` });
      }
    }

    await syncPopEdits(Math.round(Number(req.query.pv) || 0));

    // Ghi cố định vùng hiệu chỉnh dân cư vào asset mới (tác vụ GEE chạy nền); trong lúc chạy vẫn tính theo asset cũ + vùng
    if (action === 'bakePopEdits') {
      requirePostFromApp(req);
      await requireAdmin(req);
      const body = readJsonBody(req);
      const current = await popEdits.readPopEdits(true);
      if (current.bake) return res.status(409).json({ error: true, message: 'Đang có tác vụ ghi cố định chạy — chờ xong' });
      if (Math.round(Number(body.base) || 0) !== current.saved) {
        return res.status(409).json({ error: true, message: 'Vùng hiệu chỉnh dân cư vừa được sửa ở phiên khác — mở lại panel để tải bản mới' });
      }
      if (!current.edits.length) return res.status(400).json({ error: true, message: 'Chưa có vùng hiệu chỉnh nào để ghi cố định' });
      if (getPopEditsVersion() !== current.saved) applyPopEdits(current.saved, current.edits, current.asset);
      const asset = popEdits.bakedAssetId();
      let task;
      try {
        task = await startPopBake(asset);
      } catch (err) {
        console.error('Ghi cố định asset dân cư lỗi:', err.message);
        return res.status(502).json({ error: true, message: `GEE không nhận tác vụ xuất asset (tài khoản dịch vụ cần quyền ghi asset trong dự án): ${err.message}` });
      }
      const bake = { task, asset, at: Date.now() };
      await writePopEdits(popEdits.buildPayload({ ...current, bake }));
      return res.status(200).json({ success: true, saved: true, bake });
    }

    // Trạng thái tác vụ ghi cố định; xong → asset mới làm nền, xóa danh sách vùng (đã nằm trong asset)
    if (action === 'popBakeStatus') {
      requirePostFromApp(req);
      await requireAdmin(req);
      const current = await popEdits.readPopEdits(true);
      if (!current.bake) return res.status(200).json({ success: true, saved: true, state: 'NONE', asset: current.asset, at: current.saved });
      const t = await getTaskState(current.bake.task);
      if (t.state === 'COMPLETED') {
        const payload = popEdits.buildPayload({ saved: Date.now(), edits: [], asset: current.bake.asset });
        await writePopEdits(payload);
        await syncPopEdits(payload.saved);
        return res.status(200).json({ success: true, saved: true, state: 'DONE', asset: payload.asset, at: payload.saved });
      }
      if (t.state === 'FAILED' || t.state === 'CANCELLED') {
        await writePopEdits(popEdits.buildPayload({ ...current, bake: null }));
        return res.status(200).json({ success: true, saved: true, state: t.state, error: t.error, asset: current.asset, at: current.saved });
      }
      return res.status(200).json({ success: true, saved: true, state: t.state, bake: current.bake, at: current.saved });
    }

    if (action === 'ingestPopNha') {
      requirePostFromApp(req);
      await requireAdmin(req);
      try {
        const body = readJsonBody(req);
        return res.status(200).json(await advancePopNha({
          rebuild: body.rebuild === true,
          cancel: body.cancel === true,
          restart: body.restart === true,
          start: body.start === true,
          watch: body.watch === true
        }));
      } catch (err) {
        console.error('Nạp Pixel-danso-nha lỗi:', err.message);
        return res.status(502).json({ error: true, message: `GEE không nhận tác vụ nạp dân nhà ở: ${err.message}` });
      }
    }

    if (action === 'getParcelInfra') {
      setCdn(res, ...CDN_READ);
      try {
        const result = await callAppsScript({ action: 'getHaTangHienTrang' }, { action: 'getHaTangHienTrang' });
        const rows = Array.isArray(result.rows) ? result.rows : [];
        return res.status(200).json({ success: true, rows });
      } catch (err) {
        // Web app Sheet chưa có action mới: bản đồ vẫn mở, không báo 502. Lời nhắc nằm ở lần admin bấm lưu.
        return res.status(200).json({ success: true, rows: [], pendingScript: true });
      }
    }

    const popMethodReq = String(req.query.pop || '') === 'old' ? 'old' : 'b';
    let noxhPack = null;
    if (popMethodReq === 'b') {
      try {
        noxhPack = (await loadNoxhPack()).pack;
      } catch (err) {
        console.warn('Gói NOXH:', err.message);
      }
    }
    const ctx = await ensureNha(popMethodReq, noxhPack);
    const { ee, wardVectorParsed, popRasterNormalized, popRasterNative, popRasterDisplay, popProjection, popPeople, popScale, popSource, popFallback, popFromTable, popScaleNote } = ctx;

    // --- Thao tác cần Earth Engine nhưng không cần danh sách công trình ---
    if (action === 'saveParcelInfra' || action === 'deleteParcelInfra') {
      requirePostFromApp(req);
      const user = await requireAdmin(req);
      const body = readJsonBody(req);
      const soTo = sanitizeSheetText(body.soTo, 40);
      const soThua = sanitizeSheetText(body.soThua, 40);
      const xaPhuong = sanitizeSheetText(body.xaPhuong, 120);
      if (!soTo || !soThua || !xaPhuong) return res.status(400).json({ error: true, message: 'Thiếu số tờ, số thửa hoặc xã/phường' });
      if (action === 'deleteParcelInfra') {
        const result = await callAppsScript({ action: 'deleteHaTangHienTrang' }, {
          action: 'deleteHaTangHienTrang', soTo, soThua, xaPhuong
        });
        invalidateAllCaches();
        return res.status(200).json({ success: true, id: result.id || null });
      }
      const type = parcelInfraType(String(body.loai || ''));
      const status = parcelInfraStatus(String(body.tinhTrang || ''));
      const ten = sanitizeSheetText(body.ten, 150);
      const quyMo = Number(body.quyMo);
      const dienTich = Number(body.dienTich);
      const geom = parseParcelGeom(body.geometry);
      const pt = parseCoordInBounds(body.lat, body.lng);
      if (!type) return res.status(400).json({ error: true, message: 'Loại công trình không hợp lệ' });
      if (!status) return res.status(400).json({ error: true, message: 'Chọn tình trạng: đang hoạt động, xuống cấp hoặc ngừng' });
      if (!ten) return res.status(400).json({ error: true, message: 'Nhập tên công trình' });
      if (!Number.isFinite(quyMo) || quyMo < 0 || quyMo > 1e7) return res.status(400).json({ error: true, message: 'Quy mô không hợp lệ' });
      if (!Number.isFinite(dienTich) || dienTich < 0 || dienTich > 1e8) return res.status(400).json({ error: true, message: 'Diện tích không hợp lệ' });
      if (!(dienTich > 0) && !type.noArea) return res.status(400).json({ error: true, message: 'Diện tích phải lớn hơn 0' });
      if (type.cap === 'choose' && body.cap !== 'urban' && body.cap !== 'unit') {
        return res.status(400).json({ error: true, message: 'Chọn cấp hạ tầng: cấp đô thị hoặc cấp đơn vị ở' });
      }
      if (!geom) return res.status(400).json({ error: true, message: 'Ranh thửa không hợp lệ hoặc quá chi tiết' });
      if (!pt) return res.status(400).json({ error: true, message: 'Tọa độ tâm thửa không hợp lệ hoặc nằm ngoài TP. Huế' });
      const wards = await loadEvaluatedWards(wardVectorParsed);
      const xaMoi = assignWardByGeometry(pt.lng, pt.lat, wards) || '';
      const nhom = parcelCap(type, dienTich, body.cap);
      const result = await callAppsScript({ action: 'saveHaTangHienTrang' }, {
        action: 'saveHaTangHienTrang',
        loai: type.code,
        ten,
        quyMo,
        donVi: type.unit || '',
        dienTich,
        tinhTrang: status.id,
        ghiChu: sanitizeSheetText(body.ghiChu, 300),
        soTo, soThua, xaPhuong,
        maXa: sanitizeSheetText(body.maXa, 20),
        diaChi: sanitizeSheetText(body.diaChi, 300),
        lat: pt.lat.toFixed(6),
        lng: pt.lng.toFixed(6),
        geojson: geom.text,
        nhom,
        xaMoi,
        nguoi: sanitizeSheetText(`${user.name || ''} <${user.email}>`, 120)
      });
      invalidateAllCaches();
      return res.status(200).json({
        success: true,
        id: result.id || null,
        updated: !!result.updated,
        active: status.active,
        xaMoi,
        nhom,
        loai: type.code,
        ten
      });
    }

    if (action === 'addPoint') {
      requirePostFromApp(req);
      checkAddPointRate(req);
      const body = readJsonBody(req);
      const type = String(body.type || '');
      const name = sanitizeSheetText(body.name, 150);
      const isNetwork = constants.isNetworkCode(type);
      const isHtkt = constants.isHtktPointCode(type);
      const nhomHaTang = isNetwork || isHtkt || body.nhomHaTang === 'Cấp đô thị' ? 'Cấp đô thị' : 'Cấp đơn vị ở';
      const phase = body.phase === 'QH' ? 'QH' : 'HT';
      const size = Number(body.size || 0);
      const pt = parseCoordInBounds(body.lat, body.lng);
      const noArea = (isNetwork && !!constants.networkConfig[type].noArea)
        || (isHtkt && !!(constants.htktPointConfig[type] || {}).noArea);

      if (![...CODES, '6-THPT', '12-CSD', ...constants.NETWORK_CODES, ...constants.HTKT_POINT_CODES].includes(type)) {
        return res.status(400).json({ error: true, message: "Loại hạ tầng không hợp lệ" });
      }
      if (!name) return res.status(400).json({ error: true, message: "Thiếu tên công trình" });
      if (!pt) return res.status(400).json({ error: true, message: "Tọa độ không hợp lệ hoặc nằm ngoài TP. Huế" });
      if (!Number.isFinite(size) || size < 0 || size > 1e8) return res.status(400).json({ error: true, message: "Diện tích không hợp lệ" });
      if (phase === 'QH' && !(size > 0) && !noArea) return res.status(400).json({ error: true, message: "Điểm quy hoạch mới cần diện tích > 0" });

      const evaluatedWardsForAdd = await loadEvaluatedWards(wardVectorParsed);
      const geoWard = assignWardByGeometry(pt.lng, pt.lat, evaluatedWardsForAdd);
      if (!geoWard) return res.status(400).json({ error: true, message: "Vị trí nằm ngoài ranh giới 40 phường/xã" });
      const radius = isHtkt ? 0 : qcvnRadius({ type, name, nhomHaTang, size }, geoWard);

      const result = await callAppsScript({
        action: 'addPoint',
        type,
        nhomHaTang,
        name,
        ward: geoWard,
        lat: pt.lat.toFixed(6),
        lng: pt.lng.toFixed(6),
        size: String(size),
        radius: radius ? String(radius) : '',
        phase
      });
      invalidateAllCaches();
      return res.status(200).json({ success: true, id: result.id || null, ward: geoWard, radius });
    }

    // Chỉ tiêu đô thị và công trình kiến trúc: chỉ khi bấm Lưu / Gửi. Không invalidate cache hạ tầng, không sync infrastructure_hue.json.
    // Quản trị ghi thẳng tab công bố. Cán bộ (CanBo, TRUE) vào hàng chờ ChoDuyet + object cho-duyet/.
    if (action === 'saveUrbanInputs' || action === 'getUrbanInputs') {
      requirePostFromApp(req);
      checkUrbanEntryRate(req);
      const actor = await entryActor(req);
      const body = action === 'getUrbanInputs' ? {} : readJsonBody(req);
      if (action === 'saveUrbanInputs') {
        const unitKey = String(body.unitKey || '');
        if (!URBAN_UNIT_RE.test(unitKey)) return res.status(400).json({ error: true, message: 'Đơn vị không hợp lệ' });
        const src = body.fields && typeof body.fields === 'object' ? body.fields : {};
        const fields = {};
        Object.keys(src).forEach(key => {
          if (!URBAN_FIELDS.has(key)) return;
          fields[key] = sanitizeSheetText(src[key], 40);
        });
        if (!Object.values(fields).some(value => value)) return res.status(400).json({ error: true, message: 'Chưa có chỉ tiêu để gửi' });
        const packet = {
          unitKey,
          unitType: sanitizeSheetText(body.unitType, 12),
          unitCode: sanitizeSheetText(body.unitCode, 40),
          unitName: sanitizeSheetText(body.unitName, 80),
          officer: sanitizeSheetText(body.officer, 80) || actor.name || actor.email,
          fields
        };
        if (!actor.admin) {
          const staged = await stageChoDuyet(actor, { kind: 'chi-tieu', unit: unitKey, summary: unitKey, fields: packet });
          return res.status(200).json({ success: true, staged: true, id: staged.id });
        }
        const result = await scriptEntry('saveUrbanInputs', { action: 'saveUrbanInputs', admin: true, email: actor.email, ...packet });
        return res.status(200).json({ success: true, saved: result.saved || 0, staged: false });
      }
      const result = await scriptEntry('getUrbanInputs', { action: 'getUrbanInputs', admin: actor.admin, email: actor.email });
      return res.status(200).json({
        success: true,
        saved: 0,
        rows: Array.isArray(result.rows) ? result.rows.slice(0, 4000) : []
      });
    }

    if (action === 'addKienTruc') {
      requirePostFromApp(req);
      checkAddPointRate(req);
      const actor = await entryActor(req);
      const body = readJsonBody(req);
      const khuVuc = String(body.khuVuc || '');
      if (!actor.admin) {
        if (!URBAN_UNIT_RE.test(khuVuc)) return res.status(400).json({ error: true, message: 'Cán bộ phải chọn đơn vị được giao' });
        const type = String(body.type || '');
        const name = sanitizeSheetText(body.name, 150);
        const pt = parseCoordInBounds(body.lat, body.lng);
        if (![...CODES, '6-THPT', '12-CSD', ...constants.NETWORK_CODES, ...constants.HTKT_POINT_CODES].includes(type)) {
          return res.status(400).json({ error: true, message: 'Loại công trình không hợp lệ' });
        }
        if (!name || !pt) return res.status(400).json({ error: true, message: 'Thiếu tên hoặc tọa độ hợp lệ' });
        const staged = await stageChoDuyet(actor, {
          kind: 'kien-truc',
          unit: khuVuc,
          summary: name,
          point: {
            type: String(body.type || ''),
            nhomHaTang: body.nhomHaTang,
            name,
            lat: body.lat,
            lng: body.lng,
            size: body.size,
            phase: body.phase,
            khuVuc,
            linkAnh: body.linkAnh,
            link3d: body.link3d
          }
        });
        return res.status(200).json({ success: true, staged: true, id: staged.id });
      }
      const saved = await publishKienTrucPoint(body, actor.email);
      return res.status(200).json({ success: true, staged: false, id: saved.id, ward: saved.ward, radius: saved.radius });
    }

    if (action === 'submitChoDuyet') {
      requirePostFromApp(req);
      checkUrbanEntryRate(req);
      const actor = await entryActor(req);
      if (actor.admin) return res.status(400).json({ error: true, message: 'Quản trị ghi thẳng lớp công bố, không gửi hàng chờ' });
      const body = readJsonBody(req);
      const unit = String(body.unitKey || '');
      if (!URBAN_UNIT_RE.test(unit)) return res.status(400).json({ error: true, message: 'Đơn vị không hợp lệ' });
      const staged = await stageChoDuyet(actor, {
        kind: body.kind,
        unit,
        tenQH: body.tenQH,
        role: body.role,
        summary: body.summary,
        features: body.features,
        fields: body.fields,
        lotReview: body.lotReview,
        clip: body.clip
      });
      return res.status(200).json({ success: true, staged: true, id: staged.id });
    }

    if (action === 'publishSchemeDraw') {
      requirePostFromApp(req);
      await requireAdmin(req);
      checkUrbanEntryRate(req);
      const body = readJsonBody(req);
      const tenQH = sanitizeSheetText(body.tenQH, 120);
      const kind = String(body.kind || '');
      if (!tenQH) return res.status(400).json({ error: true, message: 'Thiếu tên đồ án' });
      try {
        const done = await projects.publishSchemeDraw({ tenQH, kind, features: body.features });
        const note = done.skipped
          ? (kind === 'ranh-gioi' ? 'Đồ án đã có ranh, không thêm bản sao.' : 'Đồ án đã có lớp sử dụng đất, không thêm bản sao.')
          : '';
        return res.status(200).json({ success: true, skipped: !!done.skipped, note, slug: done.slug || '' });
      } catch (err) {
        return res.status(err.status || 500).json({ error: true, message: err.message || 'Không ghi được lớp' });
      }
    }

    if (action === 'submitChoDuyetPdf') {
      requirePostFromApp(req);
      const actor = await entryActor(req);
      if (actor.admin) return res.status(400).json({ error: true, message: 'Quản trị ghi thẳng file đã duyệt, không gửi hàng chờ' });
      checkPendingPdfRate(req);
      const body = readJsonBody(req);
      const kind = String(body.kind || '');
      if (kind !== 'van-ban' && kind !== 'quy-che') return res.status(400).json({ error: true, message: 'Loại PDF không hợp lệ' });
      const unit = String(body.unitKey || '');
      if (!URBAN_UNIT_RE.test(unit)) return res.status(400).json({ error: true, message: 'Đơn vị không hợp lệ' });
      const role = String(body.docRole || '').slice(0, 20);
      let buffer;
      // Thuyết minh: cán bộ gửi tối đa 5 MB; các văn bản chờ duyệt khác vẫn 2 MB.
      try { buffer = pdfLimits.inlineBuffer(body.pdf, false, kind === 'van-ban' ? pdfLimits.userMaxBytesForRole(role) : 0); }
      catch (err) { return sendInlinePdfError(res, err); }
      if (buffer.slice(0, 4).toString('ascii') !== '%PDF') return res.status(400).json({ error: true, message: 'Chỉ nhận file PDF.' });
      try {
        const fileName = sanitizeSheetText(body.name, 120);
        const roleLabel = kind === 'van-ban' ? projects.docRoleLabel(role) : '';
        const staged = await stagePdfChoDuyet(actor, {
          kind,
          unit,
          tenQH: kind === 'van-ban' ? sanitizeSheetText(body.tenQH, 120) : '',
          role,
          summary: roleLabel ? `${roleLabel} · ${fileName}`.slice(0, 180) : fileName,
          fileName: body.name,
          buffer
        });
        return res.status(200).json({ success: true, staged: true, id: staged.id });
      } catch (err) {
        return res.status(err.status || 500).json({ error: true, message: err.message || 'Không gửi được PDF chờ duyệt' });
      }
    }

    if (action === 'listChoDuyet' || action === 'previewChoDuyet' || action === 'getChoDuyetPdf' || action === 'approveChoDuyet' || action === 'rejectChoDuyet') {
      requirePostFromApp(req);
      const user = await requireAnyAdmin(req);
      const fullAdmin = isAdminEmail(user.email);
      checkUrbanEntryRate(req);
      res.setHeader('Cache-Control', 'private, no-store');
      const body = readJsonBody(req);
      if (action === 'listChoDuyet') {
        const result = await scriptEntry('listChoDuyet', { action: 'listChoDuyet', admin: true, email: user.email });
        let rows = Array.isArray(result.rows) ? result.rows : [];
        if (!fullAdmin) {
          rows = rows.filter(r => {
            const axis = axisForChoKind(r && r.kind);
            return axis && canAdminAxis(user.email, axis);
          });
        }
        return res.status(200).json({ success: true, rows });
      }
      const id = String(body.id || '');
      if (!/^[a-f0-9]{32}$/.test(id)) return res.status(400).json({ error: true, message: 'Mã hàng chờ không hợp lệ' });
      const found = await scriptEntry('getChoDuyet', { action: 'getChoDuyet', admin: true, email: user.email, id });
      const row = found.row || {};
      if (row.status !== 'cho_duyet') return res.status(409).json({ error: true, message: 'Hồ sơ đã được xử lý' });
      assertChoKindAccess(user.email, row.kind);
      if (action === 'previewChoDuyet' || action === 'getChoDuyetPdf') {
        const obj = await choDuyet.readJson(row.gcs);
        if (action === 'getChoDuyetPdf') {
          const expect = choDuyet.pdfObject(id);
          if (!obj.pdf || obj.pdf.object !== expect) return res.status(404).json({ error: true, message: 'Hồ sơ không kèm file PDF' });
          let buffer;
          try { buffer = await choDuyet.readPdf(expect); }
          catch (err) { return res.status(err.status || 500).json({ error: true, message: err.message || 'Không đọc được PDF chờ duyệt' }); }
          const ascii = String(obj.pdf.name || 'cho-duyet.pdf').replace(/[^\w.\-]+/g, '_') || 'cho-duyet.pdf';
          res.setHeader('Content-Type', 'application/pdf');
          res.setHeader('Content-Disposition', `inline; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(obj.pdf.name || 'cho-duyet.pdf')}`);
          res.setHeader('Cache-Control', 'private, no-store');
          res.setHeader('X-Content-Type-Options', 'nosniff');
          return res.status(200).send(buffer);
        }
        const features = Array.isArray(obj.features) ? obj.features : [];
        if (obj.kind === 'du-an' && obj.geometry) {
          features.push({ name: obj.tenQH || '', geometry: obj.geometry, props: { ...(obj.fields || {}) } });
        }
        const pdf = obj.pdf && obj.pdf.name ? { name: String(obj.pdf.name).slice(0, 120), bytes: Number(obj.pdf.bytes) || 0 } : null;
        const showFields = (obj.kind === 'du-an' || obj.kind === 'so-tay-dccb') && obj.fields ? obj.fields : undefined;
        return res.status(200).json({
          success: true,
          id,
          kind: row.kind,
          summary: row.summary || '',
          tenQH: row.tenQH || '',
          unit: row.unit || '',
          features,
          fields: showFields,
          pdf,
          lotReview: Array.isArray(obj.lotReview) ? obj.lotReview : [],
          clip: obj.clip || null
        });
      }
      if (action === 'rejectChoDuyet') {
        const reason = sanitizeSheetText(body.reason, 300);
        if (!reason) return res.status(400).json({ error: true, message: 'Cần lý do từ chối' });
        await scriptEntry('setChoDuyet', { action: 'setChoDuyet', admin: true, email: user.email, id, status: 'tu_choi', lyDo: reason });
        await dropChoDuyetFiles(id, row.gcs);
        if (row.kind === 'du-an') {
          try { await investBoundPending.removePendingById(id); } catch { /* chỉ mục chờ */ }
        }
        return res.status(200).json({ success: true, id, status: 'tu_choi' });
      }
      const obj = await choDuyet.readJson(row.gcs);
      if (obj.pdf) obj.pdf.object = choDuyet.pdfObject(id);
      const keepIds = Array.isArray(body.keepIds) ? body.keepIds.map(item => String(item).slice(0, 40)).filter(Boolean).slice(0, 4000) : [];
      obj.keepIds = keepIds;
      const done = await applyPublication(obj, {
        projects,
        callAppsScript: (params, payload) => scriptEntry(params.action, payload),
        publishKienTruc: (point, email) => publishKienTrucPoint(point, email),
        publishInvest: publishInvestFromStage,
        readPendingPdf: (name) => choDuyet.readPdf(name),
        publishSoTayDccb: async (packet) => {
          const f = packet.fields || {};
          const ma = String(f.ma || '').trim();
          const ten = String(f.ten || '').trim();
          if (!ma || !ten) throw httpError(400, 'Thiếu mã hoặc tên ĐCCB');
          let adjustId = String(f.adjustId || '').trim().toLowerCase();
          if (!soTayDccbLink.ADJUST_ID_RE.test(adjustId)) {
            adjustId = crypto.randomBytes(8).toString('hex');
          }
          const dccbId = String(f.id || '').trim() || `${ma}.${adjustId.slice(0, 4)}`;
          const tenQH = String(packet.tenQH || '').trim();
          if (tenQH) {
            try {
              await projects.ensureAdjustStub({
                tenQH,
                title: ten,
                id: adjustId,
                soTayMa: ma,
                dccbId,
                approved: true,
                by: packet.email || ''
              });
            } catch (stubErr) {
              // Đồ án chưa có trên catalog bản đồ — vẫn ghi ĐCCB text.
            }
          }
          await soTayDccbLink.upsertDccbByAdjustId({
            ma,
            child: {
              id: dccbId,
              ten,
              quyetDinh: String(f.quyetDinh || '').trim(),
              ngay: String(f.ngay || '').trim(),
              coQuan: String(f.coQuan || '').trim(),
              ghiChu: `Đề xuất · ${packet.email || ''}`.slice(0, 120),
              adjustId
            },
            callAppsScript: (params, payload) => scriptEntry(params.action, payload)
          });
        }
      });
      const keepNote = keepIds.length ? `Giữ hình gốc: ${keepIds.join(', ')}` : '';
      await scriptEntry('setChoDuyet', {
        action: 'setChoDuyet',
        admin: true,
        email: user.email,
        id,
        status: 'da_duyet',
        lyDo: [done.note, keepNote].filter(Boolean).join(' ').slice(0, 300)
      });
      await dropChoDuyetFiles(id, row.gcs);
      if (row.kind === 'du-an' || (obj && obj.kind === 'du-an')) {
        try { await investBoundPending.removePendingById(id); } catch { /* chỉ mục chờ */ }
      }
      return res.status(200).json({ success: true, id, status: 'da_duyet', published: !!done.published, skipped: !!done.skipped, note: done.note || '' });
    }

    if (action === 'putKienTrucPdf') {
      requirePostFromApp(req);
      await requireAdmin(req);
      checkKienTrucPdfRate(req);
      const body = readJsonBody(req);
      const unitKey = String(body.unitKey || '');
      if (!URBAN_UNIT_RE.test(unitKey)) return res.status(400).json({ error: true, message: 'Đơn vị không hợp lệ' });
      const staged = stagedTokenOf(body);
      let buffer = null;
      if (!staged) {
        try { buffer = pdfLimits.inlineBuffer(body.pdf, true); }
        catch (err) { return sendInlinePdfError(res, err); }
      }
      try {
        const saved = await projects.saveKienTrucPdf({ unitKey, fileName: body.name, buffer, stagedToken: staged });
        return res.status(200).json({ success: true, ...saved });
      } catch (err) {
        return res.status(err.status || 500).json({ error: true, message: err.message || 'Không ghi được quy chế' });
      }
    }

    if (action === 'putCtPhapTep') {
      requirePostFromApp(req);
      await requireAdmin(req);
      checkCtPhapRate(req);
      const body = readJsonBody(req);
      const kind = String(body.kind || '');
      try {
        let tep;
        if (kind === 'pdf') {
          tep = await projects.saveCtPhapPdf({
            fileName: body.name,
            pdf: body.pdf,
            stagedToken: stagedTokenOf(body)
          });
        } else if (kind === 'anh') {
          tep = await projects.saveCtPhapAnh({ id: body.id, slot: body.slot, fileName: body.name, image: body.image });
        } else if (kind === 'xoa') {
          tep = await projects.removeCtPhapAnh({ id: body.id, slot: body.slot });
        } else {
          return res.status(400).json({ error: true, message: 'Không rõ loại tệp' });
        }
        return res.status(200).json({ success: true, tep });
      } catch (err) {
        return res.status(err.status || 500).json({ error: true, message: err.message || 'Không ghi được tệp công trình' });
      }
    }

    if (action === 'analyzePoint') {
      const isPost = req.method === 'POST';
      const src = isPost ? readJsonBody(req) : req.query;
      const pt = parseCoordInBounds(src.lat, src.lng);
      if (!pt) return res.status(400).json({ error: true, message: "Tọa độ không hợp lệ" });
      const radius = parseRadius(src.radius);
      const item = {
        id: String(src.id || '').slice(0, 50), name: String(src.name || '').slice(0, 200), type: String(src.type || '').slice(0, 20),
        nhomHaTang: String(src.nhomHaTang || '').slice(0, 40)
      };
      const size = clamp(Number(src.size) || 0, 0, 1e8);

      let polyCoords;
      if (isPost) {
        const ring = parseServiceRing(src.polygon, pt, radius);
        if (!ring) return res.status(400).json({ error: true, message: "Vùng phục vụ không hợp lệ" });
        polyCoords = { type: 'Polygon', coordinates: [ring] };
      } else {
        polyCoords = await calculateNetworkIsochrone16(pt.lat, pt.lng, radius);
      }
      // Pixel cũ: cộng giá trị đã chia đều ở lưới 60 m. Nhà ở: cộng số người ở lưới 30 m.
      const servedOpts = {
        reducer: ee.Reducer.sum().unweighted(),
        geometry: ee.Geometry(polyCoords),
        scale: popPeople ? popScale : POP_SCALE_M,
        maxPixels: 1e9
      };
      if (popPeople) servedOpts.crs = popProjection;
      const servedPopRes = await eeEvaluate(popRasterNormalized.reduceRegion(servedOpts));

      const reachPop = Math.round(servedPopRes ? servedPopRes.DanSoPixelNormalized || 0 : 0);
      // Dân số phục vụ không vượt quá số dân diện tích công trình đáp ứng theo chỉ tiêu m²/người (hồ sơ phường/xã chứa công trình)
      let cap = { quota: 0, capacity: null };
      if (item.type || item.id) {
        const wardName = assignWardByGeometry(pt.lng, pt.lat, await loadEvaluatedWards(wardVectorParsed));
        cap = capacityByQuota(item, size, constants.wardProfile(wardName || ''));
      }
      return res.status(200).json({
        servedPop: capByCapacity(reachPop, cap.capacity), reachPop, ...cap, popSource, popFallback: !!popFallback,
        popFromTable: !!popFromTable, popScaleNote: popScaleNote || ''
      });
    }

    if (action === 'getHeatmapTile') {
      if (req.method !== 'POST') return res.status(405).json({ error: true, message: "Phương thức không hợp lệ" });
      const groups = parseHeatmapGroups(req.query.gz ? readGzipJsonBody(req) : readJsonBody(req));
      const categoryImageLayers = [];

      CODES.forEach(code => {
        const pts = groups[code];
        if (!pts.length) return;
        const fc = ee.FeatureCollection(pts.map(p => ee.Feature(ee.Geometry.Point([p.lng, p.lat]).buffer(p.radius))));
        categoryImageLayers.push(ee.Image(0).byte().paint({ featureCollection: fc, color: 1 }));
      });

      let heatmapMasked;
      if (categoryImageLayers.length > 0) {
        const summedCol = ee.ImageCollection(categoryImageLayers).sum();
        heatmapMasked = summedCol.updateMask(summedCol.gt(0));
      } else {
        heatmapMasked = ee.Image(0).clip(ee.Geometry.Point([107.5905, 16.4637]).buffer(100)).selfMask();
      }

      try {
        const mapId = await new Promise((resolve, reject) => {
          heatmapMasked.getMap(
            { min: 1, max: 8, palette: ['#5dade2', '#2ecc71', '#f1c40f', '#f39c12', '#e67e22', '#d35400', '#e74c3c', '#900c3f'] }, 
            (m, err) => err ? reject(err) : resolve(m)
          );
        });
        return res.status(200).json({ urlFormat: mapId.urlFormat });
      } catch (mapErr) {
        console.error("GEE GetMap Tile Error:", mapErr && mapErr.message);
        return res.status(502).json({ error: true, message: "Không tạo được heatmap từ GEE" });
      }
    }

    if (action === 'getWardFromPoint') {
      const pt = parseCoordInBounds(req.query.lat, req.query.lng);
      if (!pt) return res.status(200).json({ ward: null });
      const evaluatedWardsPt = await loadEvaluatedWards(wardVectorParsed);
      return res.status(200).json({ ward: assignWardByGeometry(pt.lng, pt.lat, evaluatedWardsPt) });
    }

    if (action === 'getPopRasterTile') {
      // pv: Admin vừa lưu vùng hiệu chỉnh → lấy ảnh mới ngay; người dùng khác nhận ảnh mới sau tối đa 5 phút
      res.setHeader('Cache-Control', req.query.pv ? 'private, no-store' : 'public, max-age=60, s-maxage=900, stale-while-revalidate=300');
      res.setHeader('CDN-Cache-Control', req.query.pv ? 'private, no-store' : 'public, s-maxage=900, stale-while-revalidate=300');
      const popMax = popPeople ? 30 : 5;
      const tileImg = popRasterDisplay || popRasterNormalized;
      // Một sắc cam (ColorBrewer Oranges): ô đông đậm hơn. Khớp .pop-legend-bar và .pa3-lg-pop.
      const popPalette = ['#fff5eb', '#fee6ce', '#fdd0a2', '#fdae6b', '#fd8d3c', '#f16913', '#d94801', '#7f2704'];
      const mapId = await new Promise((resolve, reject) => {
        tileImg.getMap(
          { min: 0, max: popMax, palette: popPalette },
          (m, err) => err ? reject(err) : resolve(m)
        );
      });
      return res.status(200).json({
        urlFormat: mapId.urlFormat, popSource, popFallback: !!popFallback, popFromTable: !!popFromTable,
        popScale, popScaleNote: popScaleNote || '', max: popMax
      });
    }

    // Mô phỏng ngập (floodSim.js): dân số và diện tích mỗi phường theo từng mét cao độ nền FABDEM (cùng nguồn lớp địa hình);
    // trình duyệt tự cộng các bậc thấp hơn mực nước nên kéo thanh mực nước không phải gọi lại máy chủ
    if (action === 'getFloodBins') {
      // Diện tích ngập và thanh so sánh pixel cũ luôn đọc Pixel-danso. Dân phương pháp B tính sẵn ở trình duyệt.
      const floodCtx = getGeeContext('old');
      res.setHeader('Cache-Control', req.query.pv ? 'no-store' : 's-maxage=3600, stale-while-revalidate=86400');
      const version = getPopEditsVersion();
      if (cachedFloodBins && cachedFloodBins.version === version && cachedFloodBins.dem === FLOOD_DEM) return res.status(200).json(cachedFloodBins.data);
      const bin = sat.demImage(floodCtx.ee).round().clamp(FLOOD_BIN_MIN, FLOOD_BIN_MAX).rename('bin');
      const img = populatedPixels(floodCtx.popRasterNative).addBands(floodCtx.ee.Image.pixelArea().rename('area')).addBands(bin);
      const fc = await eeEvaluate(img.reduceRegions({
        collection: floodCtx.wardVectorParsed,
        reducer: floodCtx.ee.Reducer.sum().unweighted().repeat(2).group({ groupField: 2, groupName: 'bin' }),
        crs: floodCtx.popProjection,
        scale: POP_SCALE_M
      }).map(f => ee.Feature(null).copyProperties(f)));
      const wards = ((fc && fc.features) || []).map(f => {
        const p = f.properties || {};
        const groups = p.groups || [];
        const pix = groups.reduce((s, g) => s + (g.sum[0] || 0), 0);
        const perPix = pix ? (Number(p.danSoNum) || 0) / pix : 0;
        return {
          name: wardNameOf(p),
          bins: groups.map(g => [g.bin, Math.round((g.sum[0] || 0) * perPix * 10) / 10, Math.round(g.sum[1] || 0)])
        };
      });
      const data = { binMin: FLOOD_BIN_MIN, binMax: FLOOD_BIN_MAX, wards };
      cachedFloodBins = { version, dem: FLOOD_DEM, data };
      return res.status(200).json(data);
    }

    // Cao độ nền FABDEM dạng ô Terrarium, chỉ trong HUE_BOUNDS + 10 km: terrainLayer.js / floodSim.js giải mã trên trình duyệt
    if (action === 'getDemTile') {
      res.setHeader('Cache-Control', 's-maxage=43200, stale-while-revalidate=3600');
      const region = sat.demRegion(ee, constants.HUE_BOUNDS);
      return res.status(200).json({ urlFormat: await sat.mapUrl(ee, sat.terrariumImage(ee, region)) });
    }

    // Vùng ngập mùa lũ từ radar Sentinel-1; year=all → số mùa lũ mỗi pixel bị ngập qua các năm
    if (action === 'getSarFloodTile') {
      const years = sat.sarYears();
      const all = req.query.year === 'all';
      const year = all ? null : sat.parseYear(req.query.year, years);
      if (!all && year == null) return res.status(400).json({ error: true, message: "Năm không hợp lệ" });
      setCdn(res, ...CDN_META);
      const spec = { layer: 'sar', year: all ? 'all' : year };
      return res.status(200).json({
        ...satTiles.tileUrls(spec),
        legend: sat.tileLegend('sar', spec),
        years,
        maxNativeZoom: satTiles.LAYERS.sar.maxZ
      });
    }

    // Nhiệt độ bề mặt mùa nóng (Landsat 8/9)
    if (action === 'getLstTile') {
      const years = sat.lstYears();
      const year = sat.parseYear(req.query.year, years);
      if (year == null) return res.status(400).json({ error: true, message: "Năm không hợp lệ" });
      setCdn(res, ...CDN_META);
      const spec = { layer: 'lst', year };
      return res.status(200).json({
        ...satTiles.tileUrls(spec),
        legend: sat.tileLegend('lst', spec),
        years,
        maxNativeZoom: satTiles.LAYERS.lst.maxZ
      });
    }

    if (action === 'getLstStats') {
      const year = sat.parseYear(req.query.year, sat.lstYears());
      if (year == null) return res.status(400).json({ error: true, message: "Năm không hợp lệ" });
      res.setHeader('Cache-Control', 's-maxage=43200, stale-while-revalidate=86400');
      const key = `lst|${year}`;
      if (!cachedSatStats.has(key)) {
        const fc = await eeEvaluate(sat.lstImage(ee, wardVectorParsed, year).reduceRegions({
          collection: wardVectorParsed,
          reducer: ee.Reducer.mean().combine(ee.Reducer.count(), null, true),
          scale: 30,
          tileScale: 4
        }).map(f => ee.Feature(null).copyProperties(f)));
        let sum = 0, n = 0;
        const wards = ((fc && fc.features) || []).map(f => {
          const p = f.properties || {};
          if (p.mean != null && p.count) { sum += p.mean * p.count; n += p.count; }
          return { name: wardNameOf(p), mean: p.mean == null ? null : round1(p.mean) };
        }).filter(w => w.mean != null);
        cachedSatStats.set(key, { year, city: n ? round1(sum / n) : null, wards });
      }
      return res.status(200).json(cachedSatStats.get(key));
    }

    // Ưu tiên trồng cây: part=zones là vùng 30 m; part=stats là bảng phường; part=tile giữ lưới điểm cũ.
    if (action === 'getTreePriority') {
      const year = tree.acceptYear(req.query.year, sat.lstYears());
      if (year == null) return res.status(400).json({ error: true, message: 'Năm không hợp lệ' });
      res.setHeader('Cache-Control', 's-maxage=43200, stale-while-revalidate=86400');
      let list = [];
      try { list = await getRawDataList(); } catch (err) { console.warn('Nghĩa trang cho ưu tiên trồng cây:', err.message); }
      const buffers = tree.cemeteryBuffers(list);
      const part = req.query.part === 'tile' ? 'tile' : (req.query.part === 'zones' ? 'zones' : 'stats');
      const packVersion = noxhPack && noxhPack.version ? noxhPack.version : 'none';
      const key = `tree|v10|${part}|${year}|${popSource}${popFromTable ? '|tbl' : ''}${popScaleNote ? '|c60' : ''}|${packVersion}|${getDataVersion()}`;
      if (!cachedSatStats.has(key) && !treeJobs.has(key)) {
        const job = (async () => {
          const args = [ee, wardVectorParsed, popRasterNormalized, popProjection, popScale, !!popPeople, year, buffers];
          let payload;
          if (part === 'zones') {
            const cacheName = `cache/tree-zones/v10-${year}-${packVersion}-${popScale || 0}-${popPeople ? 1 : 0}-${popFromTable ? 1 : 0}-${buffers.length}-${getDataVersion()}.json`;
            const step = await advanceTreeZones({
              ee,
              wards: wardVectorParsed,
              popImage: popRasterNormalized,
              popCrs: popProjection,
              popScale,
              popPeople: !!popPeople,
              year,
              buffers,
              cacheName,
              meta: {
                year,
                popSource,
                popFallback,
                popFromTable,
                popScaleNote: popScaleNote || '',
                cemeteryCount: buffers.length
              }
            });
            payload = step.pending
              ? { pending: true, year, done: step.done, total: step.total }
              : step.payload;
          } else {
            const built = tree.buildTreeRequest(...args);
            payload = part === 'tile'
              ? {
                year,
                cellM: built.cellM,
                legend: tree.TREE_VIS,
                urlFormat: await sat.mapUrl(ee, built.vis.visualize(tree.TREE_VIS))
              }
              : await (async () => {
                const [meanFc, sumFc] = await Promise.all([eeEvaluate(built.meanFc), eeEvaluate(built.sumFc)]);
                const rawRows = tree.rowsFromFeatures(meanFc, sumFc);
                const scored = tree.scoreTreeWards(popPeople ? rawRows : tree.assignFallbackPop(rawRows));
                return {
                  year,
                  ndviPartial: year === new Date().getFullYear(),
                  popSource,
                  popFallback: !!popFallback,
                  popFromTable: !!popFromTable,
                  popScaleNote: popScaleNote || '',
                  cellM: built.cellM,
                  cemeteryCount: buffers.length,
                  indicative: true,
                  cityLst: scored.cityLst,
                  ranked: scored.ranked,
                  wards: scored.wards
                };
              })();
          }
          if (!payload || !payload.pending) cachedSatStats.set(key, payload);
          return payload;
        })().finally(() => treeJobs.delete(key));
        treeJobs.set(key, job);
      }
      try {
        const payload = cachedSatStats.get(key) || await treeJobs.get(key);
        if (payload && payload.pending) res.setHeader('Cache-Control', 'no-store');
        return res.status(200).json(payload);
      } catch (err) {
        console.error('Ưu tiên trồng cây:', err && err.stack ? err.stack : err);
        const detail = err && err.message ? String(err.message).replace(/\s+/g, ' ').slice(0, 160) : '';
        setCdn(res, ...CDN_MISS);
        return res.status(502).json({
          error: true,
          message: detail ? `Chưa tính được chỉ số trên Google Earth Engine: ${detail}` : 'Chưa tính được chỉ số trên Google Earth Engine'
        });
      }
    }

    // NDVI trung vị Sentinel-2 cả năm, cắt 40 phường xã. compare = năm nền thì ảnh và thống kê là hiệu (năm − năm nền).
    // reduceRegions ở lưới 100 m để kịp hạn 60 giây của hàm.
    if (action === 'getNdviTile' || action === 'getNdviStats') {
      const years = sat.ndviYears();
      const year = sat.parseYear(req.query.year, years);
      const compare = req.query.compare ? sat.parseYear(req.query.compare, years) : null;
      if (year == null || (req.query.compare && compare == null)) return res.status(400).json({ error: true, message: 'Năm không hợp lệ' });
      if (compare != null && compare === year) return res.status(400).json({ error: true, message: 'Hai năm so sánh phải khác nhau' });
      if (action === 'getNdviTile') {
        setCdn(res, ...CDN_META);
        const spec = { layer: 'ndvi', year, compare };
        return res.status(200).json({
          ...satTiles.tileUrls(spec),
          legend: sat.tileLegend('ndvi', spec),
          years,
          maxNativeZoom: satTiles.LAYERS.ndvi.maxZ
        });
      }
      res.setHeader('Cache-Control', 's-maxage=43200, stale-while-revalidate=86400');
      const img = compare == null ? sat.ndviImage(ee, wardVectorParsed, year) : sat.ndviDiff(ee, wardVectorParsed, year, compare);
      const key = `ndvi|${year}|${compare || ''}`;
      if (!cachedSatStats.has(key)) {
        const fc = await eeEvaluate(img.reduceRegions({
          collection: wardVectorParsed,
          reducer: ee.Reducer.mean().combine(ee.Reducer.count(), null, true),
          scale: 100,
          tileScale: 4
        }).map(f => ee.Feature(null).copyProperties(f)));
        const ndviRound = (v) => Math.round(v * 100) / 100;
        let sum = 0, n = 0;
        const wards = ((fc && fc.features) || []).map(f => {
          const p = f.properties || {};
          if (p.mean != null && p.count) { sum += p.mean * p.count; n += p.count; }
          return { name: wardNameOf(p), mean: p.mean == null ? null : ndviRound(p.mean) };
        }).filter(w => w.mean != null);
        cachedSatStats.set(key, { year, compare, city: n ? ndviRound(sum / n) : null, wards });
      }
      return res.status(200).json(cachedSatStats.get(key));
    }

    // Phủ thực vật WorldCover 2021 hoặc mất rừng Hansen 2001–2025, cắt theo ranh phường
    if (action === 'getForestTile') {
      const mode = sat.FOREST_MODES.includes(req.query.mode) ? req.query.mode : null;
      if (!mode) return res.status(400).json({ error: true, message: 'Lớp rừng không hợp lệ' });
      setCdn(res, ...CDN_META);
      const spec = { layer: 'forest', mode };
      return res.status(200).json({
        ...satTiles.tileUrls(spec),
        legend: sat.tileLegend('forest', spec),
        mode,
        maxNativeZoom: satTiles.LAYERS.forest.maxZ
      });
    }

    if (action === 'getForestStats') {
      const mode = sat.FOREST_MODES.includes(req.query.mode) ? req.query.mode : null;
      if (!mode) return res.status(400).json({ error: true, message: 'Lớp rừng không hợp lệ' });
      res.setHeader('Cache-Control', 's-maxage=86400, stale-while-revalidate=604800');
      const key = `forest|${mode}`;
      if (!cachedSatStats.has(key)) {
        const image = mode === 'loss' ? sat.forestLossArea(ee, wardVectorParsed) : sat.forestCoverArea(ee, wardVectorParsed);
        const fc = await eeEvaluate(image.reduceRegions({
          collection: wardVectorParsed,
          reducer: ee.Reducer.sum(),
          scale: 30,
          tileScale: 4
        }).map(f => ee.Feature(null).copyProperties(f)));
        const ha1 = (v) => Math.round((Number(v) || 0) * 10) / 10;
        const wards = ((fc && fc.features) || []).map(f => {
          const p = f.properties || {};
          if (mode === 'loss') return { name: wardNameOf(p), coverHa: ha1(p.cover), lossHa: ha1(p.loss) };
          const row = { name: wardNameOf(p) };
          sat.COVER_CLASSES.forEach(c => { row[c.key] = ha1(p[c.key]); });
          return row;
        }).filter(w => w.name);
        const city = {};
        if (mode === 'loss') {
          city.coverHa = ha1(wards.reduce((s, w) => s + w.coverHa, 0));
          city.lossHa = ha1(wards.reduce((s, w) => s + w.lossHa, 0));
        } else {
          sat.COVER_CLASSES.forEach(c => { city[c.key] = ha1(wards.reduce((s, w) => s + (w[c.key] || 0), 0)); });
        }
        cachedSatStats.set(key, {
          mode,
          scale: 30,
          source: mode === 'loss'
            ? `Hansen Global Forest Change v1.13, Landsat ~30 m, tán năm 2000 ≥ ${sat.TREE_MIN_PCT}%, mất rừng 2001–${2000 + sat.HANSEN_LOSS_MAX}`
            : `ESA WorldCover v200, ${sat.WORLDCOVER_YEAR}, 10 m (thống kê lấy mẫu 30 m)`,
          classes: mode === 'loss' ? null : sat.COVER_CLASSES.map(({ key: k, name }) => ({ key: k, name })),
          city,
          wards
        });
      }
      return res.status(200).json(cachedSatStats.get(key));
    }

    // Chỉ tiêu 0202: m² mặt nước năm trước trừ năm đánh giá (JRC GSW v1.4, đến 2021)
    if (action === 'getWaterChange') {
      const year = Number(req.query.year);
      if (!Number.isInteger(year) || year < sat.GSW_MIN_YEAR || year > sat.GSW_MAX_YEAR) {
        return res.status(400).json({ error: true, message: `Năm mặt nước phải từ ${sat.GSW_MIN_YEAR} đến ${sat.GSW_MAX_YEAR}` });
      }
      const prev = year - 1;
      res.setHeader('Cache-Control', 's-maxage=86400, stale-while-revalidate=604800');
      const key = `water|${prev}|${year}`;
      if (!cachedSatStats.has(key)) {
        const fc = await eeEvaluate(sat.waterPairArea(ee, prev, year, wardVectorParsed).reduceRegions({
          collection: wardVectorParsed,
          reducer: ee.Reducer.sum(),
          scale: 30,
          tileScale: 4
        }).map(f => ee.Feature(null).copyProperties(f)));
        const m2 = (v) => Math.round(Number(v) || 0);
        const wards = ((fc && fc.features) || []).map(f => {
          const p = f.properties || {};
          const a = m2(p.prev), b = m2(p.curr);
          return { name: wardNameOf(p), prevM2: a, currM2: b, declineM2: a - b };
        }).filter(w => w.name);
        cachedSatStats.set(key, {
          source: 'JRC Global Surface Water v1.4 YearlyHistory',
          year, prev, maxYear: sat.GSW_MAX_YEAR,
          note: 'Mặt nước = pixel waterClass 2 (theo mùa) hoặc 3 (thường xuyên), lưới 30 m. Ước tính vệ tinh, không thay kiểm kê mặt nước.',
          wards
        });
      }
      return res.status(200).json(cachedSatStats.get(key));
    }

    // Chỉ tiêu 0301: (dân số cuối/đầu) / (đất xây dựng cuối/đầu). WorldPop 2015–2020, Dynamic World built 2016–2021.
    if (action === 'getLandPopRatio') {
      res.setHeader('Cache-Control', 's-maxage=86400, stale-while-revalidate=604800');
      const key = 'landpop|2015-2020|2016-2021';
      if (!cachedSatStats.has(key)) {
        const [y0, y1] = sat.POP_CHANGE_YEARS;
        const [b0, b1] = sat.BUILT_CHANGE_YEARS;
        const sumPop = (year) => eeEvaluate(sat.worldPopImage(ee, year).reduceRegions({
          collection: wardVectorParsed, reducer: ee.Reducer.sum(), scale: 100, tileScale: 4
        }).map(f => ee.Feature(null).copyProperties(f)));
        const sumBuilt = (year) => eeEvaluate(sat.builtAreaM2(ee, wardVectorParsed, year).reduceRegions({
          collection: wardVectorParsed, reducer: ee.Reducer.sum(), scale: 20, tileScale: 4
        }).map(f => ee.Feature(null).copyProperties(f)));
        const [popA, popB, builtA, builtB] = await Promise.all([sumPop(y0), sumPop(y1), sumBuilt(b0), sumBuilt(b1)]);
        const byName = {};
        const take = (fc, field, prop) => ((fc && fc.features) || []).forEach(f => {
          const p = f.properties || {};
          const name = wardNameOf(p);
          const row = byName[name] || (byName[name] = { name, pop0: 0, pop1: 0, built0: 0, built1: 0 });
          row[field] = Math.round(Number(p[prop] != null ? p[prop] : p.sum) || 0);
        });
        take(popA, 'pop0', 'population');
        take(popB, 'pop1', 'population');
        take(builtA, 'built0', 'm2');
        take(builtB, 'built1', 'm2');
        cachedSatStats.set(key, {
          pop: { source: 'WorldPop GP 100 m, Việt Nam', years: [y0, y1] },
          land: { source: 'Google Dynamic World, nhãn built (tháng 1–8)', years: [b0, b1], scale: 20 },
          note: 'Đất phi nông nghiệp ước bằng diện tích nhãn đất xây dựng, không phải kiểm kê đất phi nông nghiệp. Hai kỳ lệch 1 năm vì WorldPop dừng ở 2020 còn Dynamic World đủ năm từ 2016.',
          wards: Object.values(byName)
        });
      }
      return res.status(200).json(cachedSatStats.get(key));
    }

    // Đối chiếu dân số phường (thuộc tính danSoNum, mẫu số mọi chỉ tiêu m²/người) với tổng WorldPop / GHSL trong ranh phường
    if (action === 'getPopCheck') {
      res.setHeader('Cache-Control', 's-maxage=86400, stale-while-revalidate=604800');
      const key = 'popcheck';
      if (!cachedSatStats.has(key)) {
        const [evaluatedWards, ...sums] = await Promise.all([
          loadEvaluatedWards(wardVectorParsed),
          ...sat.POP_REFS.map(src => eeEvaluate(src.image(ee).reduceRegions({
            collection: wardVectorParsed, reducer: ee.Reducer.sum(), tileScale: 4
          }).map(f => ee.Feature(null).copyProperties(f))))
        ]);
        const byWard = {};
        evaluatedWards.forEach(w => { byWard[w.name] = { name: w.name, pop: w.pop }; });
        sat.POP_REFS.forEach((src, i) => {
          ((sums[i] && sums[i].features) || []).forEach(f => {
            const p = f.properties || {};
            const row = byWard[wardNameOf(p)];
            if (row && p.sum != null) row[src.key] = Math.round(p.sum);
          });
        });
        cachedSatStats.set(key, {
          sources: sat.POP_REFS.map(({ key: k, label }) => ({ key: k, label })),
          wards: Object.values(byWard)
        });
      }
      return res.status(200).json(cachedSatStats.get(key));
    }

    if (action === 'getNewDevTile') {
      const from = Number(req.query.from);
      if (!sat.DEV_FROM_YEARS.includes(from)) return res.status(400).json({ error: true, message: "Năm gốc không hợp lệ" });
      setCdn(res, ...CDN_META);
      const spec = { layer: 'dev', from, endYear: sat.devRecentYears()[1] };
      return res.status(200).json({
        ...satTiles.tileUrls(spec),
        legend: sat.tileLegend('dev', spec),
        years: sat.DEV_FROM_YEARS,
        maxNativeZoom: satTiles.LAYERS.dev.maxZ
      });
    }

    // Mẫu số mật độ đường theo phường/xã: đất xây dựng hiện nay = vùng hiện trạng + vùng phát triển mới từ năm gốc mặc định
    if (action === 'getBuiltArea') {
      res.setHeader('Cache-Control', 's-maxage=86400, stale-while-revalidate=604800');
      const from = sat.DEV_FROM_DEFAULT;
      const areas = await loadDevAreas(ee, wardVectorParsed, from);
      const wards = {};
      Object.entries(areas).forEach(([name, a]) => { wards[name] = Math.round((a.baseHa + a.devHa) * 10) / 1000; });
      return res.status(200).json({ years: sat.devRecentYears(), from, scale: sat.DEV_SCALE_M, wards });
    }

    if (action === 'getBoundaryTile') {
      // urlFormat là map id Earth Engine, hết hạn: trình duyệt không giữ, CDN giữ một giờ.
      res.setHeader('Cache-Control', 'public, max-age=0, must-revalidate, s-maxage=3600, stale-while-revalidate=86400');
      const wardOutline = ee.Image().byte().paint({ featureCollection: wardVectorParsed, color: 1, width: 2 });
      const mapId = await new Promise((resolve, reject) => {
        wardOutline.getMap({ palette: ['#00ffff'] }, (m, err) => err ? reject(err) : resolve(m));
      });
      return res.status(200).json({ urlFormat: mapId.urlFormat });
    }

    if (action === 'getWardLabels') {
      res.setHeader('Cache-Control', 'public, max-age=86400, s-maxage=86400, stale-while-revalidate=604800');

      const wardCentroidFc = wardVectorParsed.map(f =>
        f.set('centroidCoords', f.geometry().centroid(1).coordinates())
      );

      const fc = await eeEvaluate(wardCentroidFc);
      const labels = ((fc && fc.features) || []).map(f => {
        const props = f.properties || {};
        const coords = props.centroidCoords || [107.5905, 16.4637];
        return {
          name: props.tenXa || props.NAME_2 || props.name || 'Phường',
          lat: coords[1],
          lng: coords[0],
          geometry: normalizeWardGeometry(f.geometry)
        };
      });

      return res.status(200).json({ labels });
    }

    if (action === 'getBoundaryVector') {
      res.setHeader('Cache-Control', 'public, max-age=86400, s-maxage=86400, stale-while-revalidate=604800');
      const fcGeoJson = (await eeEvaluate(wardVectorParsed)) || { type: 'FeatureCollection', features: [] };
      (fcGeoJson.features || []).forEach(f => { f.geometry = normalizeWardGeometry(f.geometry); });
      return res.status(200).json(fcGeoJson);
    }

    // --- Thao tác cần danh sách công trình ---
    const allDataListRaw = await getRawDataList({ force: Boolean(req.query.fresh) });
    const qhPack = await qhHienTrang.loadPack();

    if (action === 'getQhReview') {
      await requireAdmin(req);
      const items = qhHienTrang.reviewRows(qhPack, allDataListRaw);
      return res.status(200).json({
        saved: true,
        counts: qhHienTrang.countClasses(qhPack),
        items
      });
    }

    if (action === 'saveQhReview') {
      requirePostFromApp(req);
      const user = await requireAdmin(req);
      const body = readJsonBody(req);
      const id = String((body && body.id) || '').trim().slice(0, 80);
      const cls = body && (body.cls == null || body.cls === '') ? null : String(body.cls || '');
      if (!id || !qhPack.auto[id]) {
        return res.status(404).json({ error: true, message: 'Không có lô này trong kết quả phân loại' });
      }
      if (cls != null && cls !== 'da_co' && cls !== 'chua_co') {
        return res.status(400).json({ error: true, message: 'Quyết định không hợp lệ' });
      }
      const overrides = { ...(qhPack.overrides || {}) };
      if (cls == null) delete overrides[id];
      else overrides[id] = { cls, at: new Date().toISOString(), by: user.email };
      try {
        await qhHienTrang.writeRemote({ ...qhPack, overrides });
      } catch (err) {
        const message = err.code === 'NO_SA'
          ? 'Máy chủ chưa có quyền ghi bucket, quyết định chưa được lưu.'
          : (err.message || 'Không lưu được quyết định');
        return res.status(err.status || 502).json({ error: true, message });
      }
      cachedWardStats = null;
      cachedWardStatsVersion = -1;
      return res.status(200).json({ saved: true, id, cls: cls || 'auto' });
    }

    if (action === 'reclassifyQhLots') {
      requirePostFromApp(req);
      await requireAdmin(req);
      const fresh = qhHienTrang.reclassify(qhPack, allDataListRaw);
      try {
        await qhHienTrang.writeRemote({ ...qhPack, extra: fresh.extra });
      } catch (err) {
        const message = err.code === 'NO_SA'
          ? 'Máy chủ chưa có quyền ghi bucket, chưa cập nhật được phân loại.'
          : (err.message || 'Không cập nhật được phân loại');
        return res.status(err.status || 502).json({ error: true, message });
      }
      cachedWardStats = null;
      cachedWardStatsVersion = -1;
      return res.status(200).json({
        saved: true,
        added: fresh.added,
        dropped: fresh.dropped,
        counts: qhHienTrang.countClasses({ ...qhPack, auto: { ...qhPack.auto, ...fresh.extra }, extra: fresh.extra })
      });
    }

    try {
      applyStandardRadius(allDataListRaw, await loadEvaluatedWards(wardVectorParsed));
    } catch (e) {
      console.error("Không gán được bán kính theo ranh phường/xã:", e && e.message);
    }
    // da_co (và quyết định quản trị Đã có) tính vào hiện trạng. Sheet không đổi.
    const allDataList = qhHienTrang.apply(allDataListRaw, qhPack);
    // Hiện trạng: công trình có QuyMo_HT, cộng lô file QH được phân loại da_co (apply đổi planChange thành keep)
    const rawDataList = allDataList.filter(it => it.planChange !== 'new' && it.planChange !== 'none');

    // Thống kê vùng ngập mùa lũ (Sentinel-1): diện tích, dân cư theo phường + công trình hiện trạng đã duyệt nằm trong vùng ngập
    if (action === 'getSarFloodStats') {
      const year = sat.parseYear(req.query.year, sat.sarYears());
      if (year == null) return res.status(400).json({ error: true, message: "Năm không hợp lệ" });
      res.setHeader('Cache-Control', 's-maxage=3600, stale-while-revalidate=86400');
      const key = `sar|${year}|${popPeople ? 'nha' : 'pix'}|${getPopEditsVersion()}|${getDataVersion()}`;
      if (!cachedSatStats.has(key)) {
        const flood = sat.sarFloodMask(ee, wardVectorParsed, year);
        const pix = popPeople ? popRasterNormalized.rename('pix') : populatedPixels(popRasterNative);
        const img = pix.addBands(pix.multiply(flood).rename('pixFlood')).addBands(ee.Image.pixelArea().multiply(flood).rename('area'));
        const items = rawDataList.filter(it => isApprovedStatus(it.status) && it.id && Number.isFinite(Number(it.lat)) && Number.isFinite(Number(it.lng)));
        const pts = ee.FeatureCollection(items.map((it, i) => ee.Feature(ee.Geometry.Point([Number(it.lng), Number(it.lat)]), { i })));
        const [fc, hit] = await Promise.all([
          eeEvaluate(img.reduceRegions({
            collection: wardVectorParsed, reducer: ee.Reducer.sum().unweighted(), crs: popProjection,
            scale: popPeople ? popScale : POP_SCALE_M, tileScale: 4
          }).map(f => ee.Feature(null).copyProperties(f))),
          items.length
            ? eeEvaluate(flood.reduceRegions({ collection: pts, reducer: ee.Reducer.max(), scale: 20, tileScale: 4 }).filter(ee.Filter.eq('max', 1)).aggregate_array('i'))
            : []
        ]);
        let pop0 = 0, popF = 0, area = 0;
        const wards = ((fc && fc.features) || []).map(f => {
          const p = f.properties || {};
          const wardPop = Number(p.danSoNum) || 0;
          const wp = p.pix ? wardPop * (p.pixFlood || 0) / p.pix : 0;
          pop0 += wardPop; popF += wp; area += p.area || 0;
          return { name: wardNameOf(p), pop: Math.round(wp), area: Math.round(p.area || 0) };
        }).filter(w => w.pop > 0 || w.area > 0).sort((a, b) => b.pop - a.pop);
        if (cachedSatStats.size > 40) cachedSatStats.clear();
        cachedSatStats.set(key, {
          year,
          area: Math.round(area),
          pop: Math.round(popF),
          popAll: Math.round(pop0),
          wards,
          ids: (hit || []).map(i => items[i] && items[i].id).filter(Boolean),
          popSource, popFallback: !!popFallback
        });
      }
      return res.status(200).json(cachedSatStats.get(key));
    }

    // Rủi ro tại từng công trình (mọi trạng thái, kể cả quy hoạch mới và quỹ đất), mỗi lần gọi 1 năm để vừa giới hạn thời gian:
    // kind=flood → id công trình có pixel ngập (Sentinel-1) trong vòng RISK_BUFFER_M ở mùa lũ year;
    // kind=lst → nhiệt độ bề mặt trung bình (Landsat) trong vòng RISK_BUFFER_M ở mùa nóng year
    if (action === 'getInfraRisk') {
      const kind = req.query.kind === 'lst' ? 'lst' : 'flood';
      const year = sat.parseYear(req.query.year, kind === 'lst' ? sat.lstYears() : sat.sarYears());
      if (year == null) return res.status(400).json({ error: true, message: "Năm không hợp lệ" });
      res.setHeader('Cache-Control', 's-maxage=3600, stale-while-revalidate=86400');
      const key = `risk|${kind}|${year}|${getDataVersion()}`;
      if (!cachedSatStats.has(key)) {
        const items = allDataList.filter(it => it.id && Number.isFinite(Number(it.lat)) && Number.isFinite(Number(it.lng)));
        const pts = ee.FeatureCollection(items.map((it, i) => ee.Feature(ee.Geometry.Point([Number(it.lng), Number(it.lat)]).buffer(RISK_BUFFER_M), { i })));
        let data;
        if (kind === 'flood') {
          const hit = items.length
            ? await eeEvaluate(sat.sarFloodMask(ee, wardVectorParsed, year)
              .reduceRegions({ collection: pts, reducer: ee.Reducer.max(), scale: 20, tileScale: 4 })
              .filter(ee.Filter.eq('max', 1)).aggregate_array('i'))
            : [];
          data = { year, ids: (hit || []).map(i => items[i] && items[i].id).filter(Boolean) };
        } else {
          const fc = items.length
            ? await eeEvaluate(sat.lstImage(ee, wardVectorParsed, year)
              .reduceRegions({ collection: pts, reducer: ee.Reducer.mean(), scale: 30, tileScale: 4 })
              .filter(ee.Filter.notNull(['mean']))
              .map(f => ee.Feature(null, { i: f.get('i'), v: f.get('mean') })))
            : null;
          const vals = {};
          ((fc && fc.features) || []).forEach(f => {
            const it = items[f.properties.i];
            if (it) vals[it.id] = round1(f.properties.v);
          });
          data = { year, vals };
        }
        if (cachedSatStats.size > 40) cachedSatStats.clear();
        cachedSatStats.set(key, data);
      }
      return res.status(200).json(cachedSatStats.get(key));
    }

    // Vùng hiện trạng / vùng phát triển mới từ năm from trong cả 40 phường/xã. Trong vùng phát triển mới: dân số ước tính
    // (đơn vị ở, Mục 2.2.3.2), công viên/vườn hoa nằm trong vùng, tỷ lệ diện tích trong 400 m quanh công viên/vườn hoa,
    // bãi đỗ xe hiện trạng đã duyệt (Mục 2.2.3.3) — chỉ tiêu này chỉ xét ở phường bộ chỉ tiêu đô thị (dt = true)
    if (action === 'getNewDevStats') {
      const from = Number(req.query.from);
      if (!sat.DEV_FROM_YEARS.includes(from)) return res.status(400).json({ error: true, message: "Năm gốc không hợp lệ" });
      res.setHeader('Cache-Control', 's-maxage=3600, stale-while-revalidate=86400');
      const key = `dev|${from}|${sat.devRecentYears().join('-')}|${popPeople ? 'nha' : 'pix'}|${getDataVersion()}`;
      if (!cachedSatStats.has(key)) {
        const [evaluatedWards, areas] = await Promise.all([
          loadEvaluatedWards(wardVectorParsed),
          loadDevAreas(ee, wardVectorParsed, from)
        ]);
        const approved = rawDataList.filter(it => isApprovedStatus(it.status) && Number.isFinite(Number(it.lat)) && Number.isFinite(Number(it.lng)));
        const near = (code) => {
          const zones = approved.filter(it => constants.resolveTypeCode(it) === code)
            .map(it => ee.Feature(ee.Geometry.Point([Number(it.lng), Number(it.lat)]).buffer(DEV_SERVICE_M)));
          return zones.length ? ee.Image(0).byte().paint(ee.FeatureCollection(zones), 1) : ee.Image(0).byte();
        };
        const dev = sat.newDevImage(ee, wardVectorParsed, from).select('dev');
        const devHa = ee.Image.pixelArea().divide(1e4).multiply(dev);
        const stack = devHa.multiply(near('1-CV')).rename('park')
          .addBands(devHa.multiply(near('2-BDX')).rename('parking'));
        const pix = popPeople ? popRasterNormalized.rename('pix') : populatedPixels(popRasterNative);
        const parks = approved.filter(it => constants.resolveTypeCode(it) === '1-CV');
        const parkPts = ee.FeatureCollection(parks.map((it, i) => ee.Feature(ee.Geometry.Point([Number(it.lng), Number(it.lat)]).buffer(RISK_BUFFER_M), { i })));
        const [fc, popFc, parkHit] = await Promise.all([
          eeEvaluate(stack.reduceRegions({ collection: wardVectorParsed, reducer: ee.Reducer.sum(), crs: sat.DEV_CRS, scale: sat.DEV_SCALE_M, tileScale: 8 })
            .map(f => ee.Feature(null).copyProperties(f))),
          eeEvaluate(pix.addBands(pix.multiply(dev).rename('pixDev')).reduceRegions({
            collection: wardVectorParsed, reducer: ee.Reducer.sum().unweighted(), crs: popProjection,
            scale: popPeople ? popScale : POP_SCALE_M, tileScale: 4
          }).map(f => ee.Feature(null).copyProperties(f))),
          parks.length
            ? eeEvaluate(dev.reduceRegions({ collection: parkPts, reducer: ee.Reducer.max(), crs: sat.DEV_CRS, scale: sat.DEV_SCALE_M, tileScale: 4 })
              .filter(ee.Filter.eq('max', 1)).aggregate_array('i'))
            : []
        ]);
        const popByWard = {};
        ((popFc && popFc.features) || []).forEach(f => {
          const p = f.properties || {};
          popByWard[wardNameOf(p)] = p.pix ? (Number(p.danSoNum) || 0) * (Number(p.pixDev) || 0) / p.pix : 0;
        });
        const parksByWard = {};
        (parkHit || []).forEach(i => {
          const it = parks[i];
          const w = it && assignWardByGeometry(it.lng, it.lat, evaluatedWards);
          if (w) (parksByWard[w] = parksByWard[w] || []).push({ id: it.id, name: it.name, size: Number(it.size) || 0, lat: Number(it.lat), lng: Number(it.lng) });
        });
        const pctOf = (part, whole) => (whole > 0 ? round1(Math.min(100, (part / whole) * 100)) : null);
        const wards = ((fc && fc.features) || []).map(f => {
          const p = f.properties || {};
          const name = wardNameOf(p);
          const a = areas[name] || { baseHa: 0, devHa: 0 };
          const devArea = a.devHa;
          return {
            name,
            dt: constants.wardProfile(name) === 'DT',
            devHa: a.devHa,
            baseHa: a.baseHa,
            builtHa: round1(a.baseHa + a.devHa),
            devPop: Math.round(popByWard[name] || 0),
            parks: parksByWard[name] || [],
            parkPct: pctOf(Number(p.park) || 0, devArea),
            parkingPct: pctOf(Number(p.parking) || 0, devArea)
          };
        }).sort((a, b) => b.devHa - a.devHa);
        if (cachedSatStats.size > 40) cachedSatStats.clear();
        cachedSatStats.set(key, {
          from, to: sat.devRecentYears(), serviceM: DEV_SERVICE_M,
          unitPop: constants.POP_PER_UNIT, parkRule: constants.UNIT_PARK_RULE, wards,
          popSource, popFallback: !!popFallback
        });
      }
      return res.status(200).json(cachedSatStats.get(key));
    }

    // Admin: ghi dấu nhắc "phường theo tọa độ" vào cột Note cho công trình lệch phường, gỡ dấu ở dòng đã sửa đúng
    if (action === 'syncWardNotes') {
      requirePostFromApp(req);
      await requireAdmin(req);
      const evaluatedWards = await loadEvaluatedWards(wardVectorParsed);
      const mismatches = findWardMismatches(allDataList, evaluatedWards);
      const flagged = new Set(mismatches.map(m => m.id));
      const stale = allDataList.filter(it => it.id && !flagged.has(it.id) && String(it.note || '').includes(WARD_NOTE_PREFIX)).length;
      const summary = { success: true, mismatches: mismatches.length, marked: 0, cleared: 0 };
      if (!stale && mismatches.every(m => m.noteOk)) return res.status(200).json({ ...summary, unchanged: true });
      const result = await callAppsScript({ action: 'markWardNotes' }, {
        action: 'markWardNotes',
        prefix: WARD_NOTE_PREFIX,
        items: mismatches.map(m => ({ id: m.id, note: m.note }))
      });
      invalidateAllCaches();
      return res.status(200).json({
        ...summary,
        marked: Number(result.marked) || 0,
        cleared: Number(result.cleared) || 0,
        noNoteColumn: Array.isArray(result.noNoteColumn) ? result.noNoteColumn : []
      });
    }

    // Admin: sửa cột Ten_XaPhuong theo phường của tọa độ; công trình nằm ngoài ranh 40 phường/xã giữ nguyên để kiểm tra tay
    if (action === 'fixWardNames') {
      requirePostFromApp(req);
      await requireAdmin(req);
      const evaluatedWards = await loadEvaluatedWards(wardVectorParsed);
      const mismatches = findWardMismatches(allDataList, evaluatedWards);
      const items = mismatches.filter(m => m.coordWard).map(m => ({ id: m.id, ward: shortWard(m.coordWard) }));
      const outside = mismatches.filter(m => !m.coordWard).map(m => m.id);
      if (!items.length) return res.status(200).json({ success: true, fixed: 0, outside, unchanged: true });
      const result = await callAppsScript({ action: 'fixWardNames' }, { action: 'fixWardNames', items });
      invalidateAllCaches();
      return res.status(200).json({
        success: true,
        requested: items.length,
        fixed: Number(result.fixed) || 0,
        tabs: Array.isArray(result.tabs) ? result.tabs : [],
        noWardColumn: Array.isArray(result.noWardColumn) ? result.noWardColumn : [],
        outside
      });
    }

    // Khu đất CSD theo id (diện tích QuyMo_QH trên sheet); không có id thì dùng tọa độ + diện tích gửi lên.
    // Mọi số liệu đánh giá lấy theo kịch bản quy hoạch, không dùng hiện trạng
    const resolveCsdRequest = async () => {
      const id = String(req.query.id || '').trim();
      const record = id ? allDataList.find(it => it.id === id) : null;
      if (record && (record.planChange === 'relocate' || record.planChange === 'none')) {
        throw httpError(400, "Quy hoạch không giữ khu đất này (QuyMo_QH trống) nên không đề xuất chuyển đổi công năng");
      }
      let csd = record ? getPlanScenarioItems([record])[0] : null;
      if (!csd) {
        const pt = parseCoordInBounds(req.query.lat, req.query.lng);
        if (!pt) throw httpError(400, "Tọa độ không hợp lệ");
        csd = { id: null, lat: pt.lat, lng: pt.lng, size: clamp(Number(req.query.size) || 0, 0, 1e8) };
      }
      const evaluatedWardsCsd = await loadEvaluatedWards(wardVectorParsed);
      const wardName = assignWardByGeometry(csd.lng, csd.lat, evaluatedWardsCsd);
      const wardFeat = wardName ? findWardByName(evaluatedWardsCsd, wardName) : null;
      if (!wardFeat || !wardFeat.geometry) throw httpError(400, "Khu đất nằm ngoài ranh giới 40 phường/xã");
      const approvedAll = planApprovedItems(allDataList);
      const approvedInWard = approvedAll.flatMap(it => wardShareItems(it, 'sizeQH'))
        .filter(it => assignWardByGeometry(it.lng, it.lat, evaluatedWardsCsd) === wardName);
      const ward = buildWardContext(wardFeat, approvedInWard);
      return { csd, ward, approvedAll, ...csdSuggestionCandidates(csd, ward, approvedAll) };
    };

    if (action === 'analyzeCSD') {
      const { ward, suggestions, candidates, commercial } = await resolveCsdRequest();
      if (commercial) return res.status(200).json({ ward: ward.name, basis: 'plan', suggestions: [commercial], ineligible: [] });
      await fillCoverageGains(ctx, candidates);
      return res.status(200).json({
        ward: ward.name,
        basis: 'plan',
        suggestions: rankEligible(suggestions).slice(0, 2),
        ineligible: suggestions.filter(s => s.status === 'ineligible'),
        popSource, popFallback: !!popFallback
      });
    }

    // Minh chứng trực quan cho 1 đề xuất: công trình cùng loại đã trừ, vùng còn trống, pixel dân cư được đếm
    if (action === 'explainCSD') {
      const code = String(req.query.code || '');
      if (!CODES.includes(code)) return res.status(400).json({ error: true, message: "Loại hạ tầng không hợp lệ" });
      const { csd, ward, suggestions, candidates } = await resolveCsdRequest();
      const cand = candidates.find(c => c.target.code === code);
      if (!cand) {
        const s = suggestions.find(x => x.code === code);
        const reason = s && s.status === 'ineligible'
          ? `Khu đất nhỏ hơn diện tích tối thiểu (${s.minSize} m²)`
          : 'Theo quy hoạch, phường đã đạt 100% quy mô loại này';
        return res.status(400).json({ error: true, message: reason });
      }

      const { bufferInWard, net } = candidateGeometries(ee, cand);
      const regions = [
        { key: 'buffer', geometry: bufferInWard },
        { key: 'net', geometry: net }
      ];
      const pixKey = wardPixCacheKey(ctx, ward.name);
      if (!wardPopPixelCache.has(pixKey)) regions.push({ key: 'ward', geometry: ee.Geometry(ward.geometry) });
      const [counts, netGeoJson, mapId, pixelSize] = await Promise.all([
        countPopPixels(ctx, regions),
        eeEvaluate(net.simplify(5)),
        // Pixel dân cư trên lưới gốc của raster: 1 = đã được phục vụ (trong buffer, ngoài vùng trống), 2 = được đếm bổ sung
        new Promise((resolve, reject) => {
          const img = ee.Image(0).byte()
            .paint(ee.FeatureCollection([ee.Feature(bufferInWard)]), 1)
            .paint(ee.FeatureCollection([ee.Feature(net)]), 2)
            .reproject(popProjection);
          img.updateMask(img.gt(0)).updateMask(popRasterNative.mask())
            .getMap({ min: 1, max: 2, palette: ['22c55e', 'ffd400'] }, (m, err) => err ? reject(err) : resolve(m));
        }),
        popPixelSize(popProjection)
      ]);
      if (counts.ward != null) wardPopPixelCache.set(pixKey, counts.ward);

      const wardTotal = wardPopPixelCache.get(pixKey) || 0;
      const bufferPix = counts.buffer || 0;
      const netPix = counts.net || 0;
      // Dân số bình quân 1 pixel = dân số phường / số pixel dân cư của phường (làm tròn như hiển thị để nhân tay khớp)
      const popPerPixel = wardTotal > 0 ? Number((ward.pop / wardTotal).toFixed(2)) : 0;
      const t = cand.target;
      // Cùng phép tính với fillCoverageGains: dân trong vùng trống, giới hạn bởi sức chứa theo chỉ tiêu m²/người
      const reachExact = wardTotal > 0 ? netPix * (ward.pop / wardTotal) : 0;
      const addedExact = capByCapacity(reachExact, t.capacity);
      const coverageAddPct = ward.pop > 0 ? round1(clamp((addedExact / ward.pop) * 100, 0, 100)) : 0;
      const reach = Math.round(popPerPixel * netPix);
      return res.status(200).json({
        code,
        label: cand.target.label,
        ward: ward.name,
        candidate: { id: csd.id, name: csd.name || null, lat: csd.lat, lng: csd.lng, radius: cand.radius },
        existing: cand.existing.map(it => ({ id: it.id, name: it.name, lat: it.lat, lng: it.lng, radius: Number(it.radius) || cand.radius })),
        netGeometry: netGeoJson,
        pixels: { buffer: bufferPix, covered: Math.max(0, bufferPix - netPix), net: netPix, wardTotal },
        coverageAddPct,
        basis: csdBasis(coverageAddPct),
        scaleAddPct: t.scaleAddPct,
        scale: {
          required: t.reqArea,
          existing: t.existArea,
          deficit: t.deficitArea,
          siteArea: Math.round(Number(csd.size) || 0),
          currentPct: t.currentScalePct,
          afterPct: round1(clamp(t.currentScalePct + t.scaleAddPct, 0, 100))
        },
        population: {
          ward: ward.pop,
          perPixel: popPerPixel,
          reach,
          quota: t.quota,
          capacity: t.capacity,
          added: capByCapacity(reach, t.capacity),
          popPeople: !!popPeople
        },
        pixelSize,
        tileUrl: mapId.urlFormat,
        popSource, popFallback: !!popFallback
      });
    }

    if (action === 'getNetworkCoverage') {
      const evaluatedWards = await loadEvaluatedWards(wardVectorParsed);
      const targetWard = findWardByName(evaluatedWards, String(req.query.ward || '').trim().slice(0, 100));
      if (!targetWard || !targetWard.geometry) return res.status(404).json({ error: true, message: "Không tìm thấy ranh giới phường" });
      const isPlan = String(req.query.scenario || '').toUpperCase() === 'QH';
      const list = isPlan ? getPlanScenarioItems(allDataList) : rawDataList;
      const profile = constants.wardProfile(targetWard.name);
      const pcccR = constants.networkRadius({}, '10-PCCC', profile);
      const groups = {
        bus: networkItemsOf(list, '13-BUS'),
        pccc: networkItemsOf(list, '10-PCCC').map(it => ({ ...it, radius: pcccR })),
        nt: networkItemsOf(list, '11-NT').filter(it => Number(it.radius) > 0)
      };
      const sig = networkSignature(groups, popPeople ? 'nha' : `p${getPopEditsVersion()}`);
      const cacheKey = covMemKey(isPlan ? 'QH' : 'HT', targetWard.name, popPeople);
      const hit = cachedNetworkCoverage[cacheKey];
      if (hit && hit.sig === sig) return res.status(200).json(hit.payload);
      const storeKey = `NET${cacheKey}`;
      const stored = await statsStore.getWardEntry(storeKey, sig);
      if (stored && stored.payload) {
        cachedNetworkCoverage[cacheKey] = { sig, payload: stored.payload };
        return res.status(200).json(stored.payload);
      }

      const result = await withTimeout(computeNetworkCoverage(ctx, targetWard.geometry, groups), 45000, null);
      if (!result) return res.status(504).json({ error: true, message: "GEE quá thời gian khi tính độ phủ mạng lưới" });
      const payload = { ward: targetWard.name, scenario: isPlan ? 'QH' : 'HT', pcccRadius: pcccR, sig, ...result, popSource, popFallback: !!popFallback };
      cachedNetworkCoverage[cacheKey] = { sig, payload };
      await statsStore.putWardEntry(storeKey, cachedNetworkCoverage[cacheKey]);
      return res.status(200).json(payload);
    }

    // Admin: điểm OSM (trình duyệt tải từ Overpass) → lọc trùng, gán phường, bán kính → ghi Sheet ở trạng thái chờ duyệt
    if (action === 'importOsmNetwork') {
      requirePostFromApp(req);
      await requireAdmin(req);
      const body = readJsonBody(req);
      const rawItems = Array.isArray(body.items) ? body.items : [];
      if (!rawItems.length || rawItems.length > OSM_IMPORT_MAX) {
        return res.status(400).json({ error: true, message: `Mỗi lần gửi 1–${OSM_IMPORT_MAX} điểm` });
      }
      const { accepted, stats } = prepareOsmImport(rawItems, allDataList, await loadEvaluatedWards(wardVectorParsed));
      if (body.dryRun || !accepted.length) {
        return res.status(200).json({ success: true, dryRun: true, stats, items: accepted });
      }
      if (accepted.some(it => it.type === '8-VH')) {
        let ver = null;
        try {
          ver = await callAppsScript({ action: 'scriptVersion' }, { action: 'scriptVersion' });
        } catch (err) {
          ver = { error: err.message };
        }
        if (!ver || !parcelInfra.OSM_SCRIPT_IDS.includes(ver.script)) {
          return res.status(409).json({
            error: true,
            needRedeploy: true,
            stats,
            message: 'Chưa ghi Sheet. Web app Apps Script cần bản osm-vh-1 hoặc parcel-infra-1 (công trình thể thao ghi TrangThai = TRUE, nhóm Cấp đô thị hoặc Cấp DVO). Extensions → Apps Script, dán apps-script/Code.gs, Deploy → Manage deployments → Edit → Version: New version → Deploy, rồi bấm Ghi lại. Nếu không triển khai được, dán scripts/data/osm-sports-8vh.csv vào tab 8-VH (không dán thêm nếu đã bấm Ghi thành công).'
          });
        }
      }
      const result = await callAppsScript({ action: 'addPendingPoints' }, {
        action: 'addPendingPoints',
        items: accepted.map(it => ({ ...it, lat: it.lat.toFixed(6), lng: it.lng.toFixed(6) }))
      });
      const created = Number(result && result.created);
      const skipped = Number(result && result.skipped);
      if (!Number.isFinite(created) || !Number.isFinite(skipped)) {
        return res.status(502).json({
          error: true,
          message: 'Apps Script không trả số điểm đã ghi. Dán apps-script/Code.gs vào Sheet rồi Deploy → Manage deployments → Edit → Version: New version → Deploy.'
        });
      }
      invalidateAllCaches();
      return res.status(200).json({ success: true, stats, created, skipped, sheets: result.sheets || [] });
    }

    // Admin: sổ hạ tầng dựng sẵn từ thửa đất 2016. Kiểm tra đọc file; Ghi gửi từng lô đã rà.
    // Thiếu diện tích, phường/xã hoặc tên thì từ chối cả lô, không ghi ô trống.
    if (action === 'importParcelInfra') {
      requirePostFromApp(req);
      await requireAdmin(req);
      const body = readJsonBody(req);
      const includeTraining = body.includeTraining === true;
      let rawItems = Array.isArray(body.items) ? body.items : null;
      let fileSummary = null;
      if (!rawItems) {
        if (!body.dryRun) {
          return res.status(400).json({ error: true, message: 'Thiếu danh sách dòng. Bấm Kiểm tra trước khi Ghi.' });
        }
        const file = path.join(__dirname, '..', 'scripts', 'data', 'parcel-infra', 'rows.json');
        if (!fs.existsSync(file)) {
          return res.status(404).json({ error: true, message: 'Chưa có sổ thửa. Chạy node scripts/build-parcel-infra.js rồi triển khai lại.' });
        }
        const payload = JSON.parse(fs.readFileSync(file, 'utf8'));
        rawItems = Array.isArray(payload) ? payload : (payload.rows || []);
        fileSummary = payload.summary || null;
      }
      if (!body.dryRun && rawItems.length > 500) {
        return res.status(400).json({ error: true, message: 'Mỗi lần ghi tối đa 500 dòng' });
      }
      const wards = await loadEvaluatedWards(wardVectorParsed);
      const existing = allDataList.map(it => ({
        name: it.name,
        lat: it.lat,
        lng: it.lng,
        type: constants.isThptItem(it) ? '6-THPT' : it.type,
        note: it.note
      }));
      let prepared;
      try {
        prepared = parcelInfra.prepareParcelImport(
          rawItems,
          existing,
          (lat, lng) => assignWardByGeometry(lng, lat, wards),
          { strict: true, includeTraining }
        );
      } catch (err) {
        if (err && err.counts) {
          return res.status(400).json({
            error: true,
            validationFailed: true,
            counts: err.counts,
            message: err.message
          });
        }
        throw err;
      }
      if (body.dryRun || !prepared.accepted.length) {
        return res.status(200).json({
          success: true,
          dryRun: true,
          stats: prepared.stats,
          items: prepared.accepted,
          summary: fileSummary,
          validation: prepared.stats.validation
        });
      }
      let ver = null;
      try {
        ver = await callAppsScript({ action: 'scriptVersion' }, { action: 'scriptVersion' });
      } catch (err) {
        ver = { error: err.message };
      }
      if (!ver || ver.script !== parcelInfra.SCRIPT_ID) {
        return res.status(409).json({
          error: true,
          needRedeploy: true,
          stats: prepared.stats,
          message: 'Chưa ghi Sheet. Web app Apps Script chưa có bản parcel-infra-1 (giữ đủ tên phường/xã, bỏ qua thửa đã ghi theo mã THUA). Extensions → Apps Script, dán apps-script/Code.gs, Deploy → Manage deployments → Edit → Version: New version → Deploy, rồi bấm Ghi lại. Nếu không triển khai được, dán CSV trong scripts/data/parcel-infra/ vào đúng tab (không dán thêm nếu đã bấm Ghi thành công).'
        });
      }
      const result = await callAppsScript({ action: 'addPendingPoints' }, {
        action: 'addPendingPoints',
        items: prepared.accepted.map(it => ({
          type: it.type,
          name: it.name,
          ward: it.ward,
          lat: Number(it.lat).toFixed(6),
          lng: Number(it.lng).toFixed(6),
          size: it.size,
          ref: it.ref,
          nhom: it.nhom,
          note: it.note,
          approved: it.approved === true,
          keepWard: true
        }))
      });
      const created = Number(result && result.created);
      const skipped = Number(result && result.skipped);
      if (!Number.isFinite(created) || !Number.isFinite(skipped)) {
        return res.status(502).json({
          error: true,
          message: 'Apps Script không trả số dòng đã ghi. Dán apps-script/Code.gs vào Sheet rồi Deploy → Manage deployments → Edit → Version: New version → Deploy.'
        });
      }
      invalidateAllCaches();
      return res.status(200).json({
        success: true,
        stats: prepared.stats,
        created,
        skipped,
        sheets: result.sheets || [],
        validation: prepared.stats.validation
      });
    }

    if (action === 'getWardCoverage') {
      const wardName = String(req.query.ward || '').trim().slice(0, 100);
      if (!wardName) {
        return res.status(400).json({ error: true, message: "Thiếu tên phường" });
      }

      const evaluatedWards = await loadEvaluatedWards(wardVectorParsed);
      const targetWard = findWardByName(evaluatedWards, wardName);
      if (!targetWard || !targetWard.geometry) {
        return res.status(404).json({ error: true, message: "Không tìm thấy ranh giới phường" });
      }

      const isPlan = String(req.query.scenario || '').toUpperCase() === 'QH';
      const scenarioList = isPlan ? getPlanScenarioItems(allDataList) : rawDataList;
      const itemsInWard = coverageItemsInWard(scenarioList, targetWard.name, evaluatedWards);
      const sig = coverageSignature(itemsInWard, popPeople ? 'nha' : undefined);
      const cacheKey = covMemKey(isPlan ? 'QH' : 'HT', targetWard.name, popPeople);

      const buildPayload = (ratiosSrc, avg, status) => {
        const payload = { ward: targetWard.name, ratios: {}, Avg_Coverage_Score: avg || 0, sig, coverageStatus: status, popSource, popFallback: !!popFallback };
        Object.keys(ratiosSrc || {}).forEach(c => {
          payload.ratios[c] = Number(ratiosSrc[c] || 0);
          payload[`Ratio_${c}`] = payload.ratios[c];
        });
        CODES.forEach(c => {
          if (payload.ratios[c] == null) payload.ratios[c] = 0;
          payload[`Ratio_${c}`] = payload.ratios[c];
        });
        payload.coverageSchema = COVERAGE_ALGO_VERSION;
        if (isPlan) payload.scenario = 'QH';
        return payload;
      };

      const hit = cachedCoverageByWard[cacheKey];
      if (hit && hit.sig === sig) {
        setCdn(res, ...CDN_COV);
        return res.status(200).json(buildPayload(hit.ratios, hit.Avg_Coverage_Score, 'ok'));
      }
      const stored = await statsStore.getWardEntry(cacheKey, sig);
      if (stored && stored.ratios) {
        cachedCoverageByWard[cacheKey] = { sig, ratios: stored.ratios, Avg_Coverage_Score: stored.Avg_Coverage_Score };
        setCdn(res, ...CDN_COV);
        return res.status(200).json(buildPayload(stored.ratios, stored.Avg_Coverage_Score, 'ok'));
      }

      try {
        const result = await withTimeout(
          computeSingleWardCoverage(ctx, targetWard.geometry, itemsInWard),
          45000,
          { ratios: {}, Avg_Coverage_Score: 0, timedOut: true }
        );
        const payload = buildPayload(result.ratios, result.Avg_Coverage_Score, result.timedOut ? 'timeout' : 'ok');
        if (result._debugCounts) payload.itemCounts = result._debugCounts;

        if (!result.timedOut) {
          cachedCoverageByWard[cacheKey] = {
            sig,
            ratios: { ...payload.ratios },
            Avg_Coverage_Score: payload.Avg_Coverage_Score
          };
          await statsStore.putWardEntry(cacheKey, cachedCoverageByWard[cacheKey]);
          setCdn(res, ...CDN_COV);
        } else {
          setCdn(res, 'public, max-age=0, s-maxage=60, stale-while-revalidate=120', 'public, s-maxage=60, stale-while-revalidate=120');
        }
        return res.status(200).json(payload);
      } catch (err) {
        console.error("getWardCoverage error:", err && err.message);
        setCdn(res, ...CDN_MISS);
        return res.status(502).json({ error: true, message: "Lỗi tính độ phủ từ GEE", coverageStatus: 'error' });
      }
    }

    // countWardCandidates: dựng bảng như getWardStats nhưng chỉ đếm pixel ứng viên chưa có số đếm của 1 phường rồi lưu
    if (action === 'getWardStats' || action === 'countWardCandidates') {
      const countWard = action === 'countWardCandidates' ? String(req.query.ward || '') : null;
      const now = Date.now();
      const popCacheTag = popPeople ? 'nha' : `pix${getPopEditsVersion()}`;
      if (!countWard && !req.query.fresh && cachedWardStats && cachedWardStatsVersion === getDataVersion()
          && cachedWardStatsPop === popCacheTag
          && (now - lastWardStatsFetch < cachedWardStatsTtl)) {
        cachedWardStats.forEach(row => applyCachedCoverage(row, cachedWardStatsPeople));
        if (req.query.fresh) res.setHeader('Cache-Control', 'private, no-store');
        else setCdn(res, ...CDN_STATS);
        return res.status(200).json({
          data: cachedWardStats, network: cachedCityNetwork, coverageStatus: 'cached', countPending: cachedCountPending,
          popSource, popFallback: !!popFallback
        });
      }
      const timing = { start: now - startedAt };
      const watchdog = setTimeout(() => {
        if (res.headersSent) return;
        console.warn('getWardStats quá hạn, timing (ms):', JSON.stringify(timing));
        res.status(503).json({ error: true, message: 'Thống kê phường quá thời gian, thử lại sau ít phút', timing });
      }, WARD_STATS_DEADLINE_MS + 2000);

      const evaluatedWards = await loadEvaluatedWards(wardVectorParsed);
      timing.wards = Date.now() - startedAt;
      const wardOf = (item) => assignWardByGeometry(item.lng, item.lat, evaluatedWards);

      const wardMap = {};
      evaluatedWards.forEach(w => {
        const totalPop = w.pop || 10000;
        const projPop = Math.round(totalPop * constants.POP_GROWTH);
        wardMap[w.name] = {
          meta: w,
          Ten_Phuong: w.name,
          Dan_So_Vector: totalPop,
          projectedPopulation: projPop,
          currentUnits: Math.max(1, Math.ceil(totalPop / constants.POP_PER_UNIT)),
          projectedUnits: Math.max(1, Math.ceil(projPop / constants.POP_PER_UNIT)),
          items: [],
          covItems: [],
          pendingItems: [],
          csdRaw: [],
          planItems: [],
          planCovItems: [],
          planCovChanges: [],
          network: [],
          networkPending: []
        };
      });
      if (countWard && !wardMap[countWard]) {
        clearTimeout(watchdog);
        return res.status(400).json({ error: true, message: 'Không tìm thấy phường/xã' });
      }

      // 1 lượt duyệt hiện trạng: phân loại công trình theo phường
      rawDataList.forEach(item => {
        if (item.lat == null || item.lng == null) return;
        const w = wardMap[wardOf(item)];
        if (!w) return;
        if (constants.isNetworkCode(item.type)) {
          (isApprovedStatus(item.status) ? w.network : w.networkPending).push(item);
          return;
        }
        const prefix = String(item.id || '').split('-')[0];
        const typeCode = item.type || constants.codeMap[prefix] || "";
        if (isCoverageItem(item)) w.covItems.push(item);
        // Khu đất CSD xét ở lượt quy hoạch bên dưới
        if (isCsdItem(item)) return;
        if (isApprovedStatus(item.status)) {
          wardShareItems(item, 'sizeHT').forEach(x => wardMap[wardOf(x)]?.items.push(x));
        } else if (CODES.includes(typeCode)) {
          w.pendingItems.push(item);
        }
      });

      // Lượt quy hoạch: quy mô QH của phường và danh sách khu đất CSD được quy hoạch giữ lại (căn cứ đề xuất chuyển đổi)
      const planScenario = getPlanScenarioItems(allDataList);
      planScenario.forEach(item => {
        if (item.lat == null || item.lng == null) return;
        const w = wardMap[wardOf(item)];
        if (!w) return;
        if (isCoverageItem(item)) w.planCovItems.push(item);
        if (isCsdItem(item)) {
          w.csdRaw.push(item);
          return;
        }
        wardShareItems(item, 'sizeQH').forEach(x => wardMap[wardOf(x)]?.planItems.push(x));
      });
      allDataList.forEach(item => {
        if (item.planChange !== 'new' && item.planChange !== 'relocate') return;
        if (!isApprovedStatus(item.status) || item.lat == null || item.lng == null) return;
        const w = wardMap[wardOf(item)];
        if (w) w.planCovChanges.push(item.id);
      });

      timing.classify = Date.now() - startedAt;
      const resultTable = [];
      const approvedAll = rawDataList.filter(it => isApprovedStatus(it.status) && it.lat != null && it.lng != null);
      const planApprovedAll = planScenario.filter(it => isApprovedStatus(it.status) && it.lat != null && it.lng != null);
      const coverageCandidates = [];
      const rankAfterCount = [];
      const allBusStops = networkItemsOf(rawDataList, '13-BUS');

      for (const wName in wardMap) {
        const data = wardMap[wName];
        const pop = data.Dan_So_Vector;
        const projPop = data.projectedPopulation;
        const wardGeom = data.meta.geometry;
        const profile = constants.wardProfile(wName);

        const { urbanResults, unitResults } = bucketWardInfra(data.items, projPop, { profile });
        const scales = scaleByCode(urbanResults, unitResults, projPop, profile);
        const planBuckets = bucketWardInfra(data.planItems, projPop, { withSubItems: false, profile });
        const planScales = scaleByCode(planBuckets.urbanResults, planBuckets.unitResults, projPop, profile);

        // Gợi ý chuyển đổi quỹ đất chưa sử dụng (CSD) theo quy hoạch: cùng logic với popup khu đất, % độ phủ đếm pixel sau vòng lặp
        const wardCtx = { name: wName, geometry: wardGeom, pop, projPop, profile, urbanResults, unitResults };
        const csdCtx = { ...wardCtx, urbanResults: planBuckets.urbanResults, unitResults: planBuckets.unitResults };
        const csdItems = data.csdRaw.map(item => {
          const { suggestions, candidates, commercial } = csdSuggestionCandidates(item, csdCtx, planApprovedAll);
          coverageCandidates.push(...candidates);
          const row = {
            id: item.id,
            name: item.name || item.ten || "Khu đất chưa sử dụng",
            size: Number(item.size || 0),
            lat: item.lat,
            lng: item.lng,
            radius: Number(item.radius) || 500,
            suggestions: [],
            status: item.status,
            needsApproval: !isApprovedStatus(item.status)
          };
          rankAfterCount.push(() => {
            row.suggestions = commercial
              ? [pickFields(commercial, CSD_ROW_FIELDS)]
              : rankEligible(suggestions).slice(0, 2).map(s => pickFields(s, CSD_ROW_FIELDS));
          });
          return row;
        });

        const pendingItems = data.pendingItems.map(item => {
          const code = constants.resolveTypeCode(item) || item.type || "12-CSD";
          const size = Number(item.size || 0);
          const reqArea = Math.round(constants.quotaFor(code, profile) * projPop);
          const infraCfg = constants.infraConfig ? constants.infraConfig[code] : null;
          const radius = Number(item.radius) || constants.unitRadius(code, profile);
          const row = {
            id: item.id,
            name: item.name,
            type: code,
            typeLabel: (infraCfg && infraCfg.label) || code,
            size,
            lat: item.lat,
            lng: item.lng,
            radius,
            status: item.status,
            ...capacityByQuota(item, size, profile),
            scaleAddPct: reqArea > 0 ? round1(clamp((size / reqArea) * 100, 0, 100)) : 0,
            coverageAddPct: 0
          };
          coverageCandidates.push({
            code: metricCode(item), lat: item.lat, lng: item.lng, radius,
            existing: nearbySameType(approvedAll, metricCode(item), item.lat, item.lng, radius),
            ward: wardCtx,
            target: row
          });
          return row;
        });

        const areaKm2 = Number(data.meta.areaKm2) || 0;
        const calculatedRow = {
          Ten_Phuong: wName,
          Dan_So_Vector: pop,
          Dien_Tich_Km2: areaKm2,
          Mat_Do_Dan_So: areaKm2 > 0 ? Math.round(pop / areaKm2) : 0,
          projectedPopulation: projPop,
          currentUnits: data.currentUnits,
          projectedUnits: data.projectedUnits,
          profile,
          profileLabel: constants.wardProfileLabel(wName),
          countRules: constants.COUNT_RULES[profile] || {},
          parkRule: constants.UNIT_PARK_RULE.profiles.includes(profile) ? constants.UNIT_PARK_RULE : null,
          urbanResults,
          unitResults,
          csdItems,
          pendingItems,
          network: wardNetworkSummary(data.network, data.networkPending, allBusStops, profile),
          dvccSummary: {
            totalArea: (unitResults["YT_DV"]?.currentArea || 0) + (unitResults["VH_DV"]?.currentArea || 0) + (unitResults["TM_DV"]?.currentArea || 0),
            requiredArea: (constants.baseQuota('DVCC_TOTAL', profile) || 0) * projPop,
            status: false
          }
        };

        CODES.forEach(c => {
          calculatedRow[`Scale_${c}`] = scales[c];
          calculatedRow[`ScaleQH_${c}`] = planScales[c];
        });
        calculatedRow.Avg_Scale_Score = avgScale(scales);
        calculatedRow.Avg_Scale_QH = avgScale(planScales);

        calculatedRow.covSig = coverageSignature(data.covItems, popPeople ? 'nha' : undefined);
        // Độ phủ QH chỉ khác HT khi phường có công trình mới/di dời (mở rộng/thu hẹp không đổi bán kính)
        calculatedRow.planCovSig = data.planCovChanges.length ? coverageSignature(data.planCovItems, popPeople ? 'nha' : undefined) : '';
        calculatedRow._assignMode = 'geometry';
        calculatedRow._schema = 10;
        applyCachedCoverage(calculatedRow, popPeople);

        resultTable.push(calculatedRow);
        timing.wardRows = resultTable.length;
        timing.lastWard = Date.now() - startedAt;
      }

      if (countWard) {
        const list = coverageCandidates.filter(c => c.ward.name === countWard);
        await fillCoverageGains(ctx, list, Math.min(30000, startedAt + WARD_STATS_BUDGET_MS - Date.now()),
          { deadline: startedAt + WARD_STATS_DEADLINE_MS, timing, maxCount: WARD_COUNT_BATCH });
        // Bảng đang giữ trong bộ nhớ instance này còn số ước lượng; instance khác tự hết hạn sau WARD_STATS_ESTIMATE_TTL
        if (timing.counted) cachedWardStats = null;
        timing.total = Date.now() - startedAt;
        clearTimeout(watchdog);
        if (res.headersSent) return;
        res.setHeader('Cache-Control', 'private, no-store');
        return res.status(200).json({
          ward: countWard, candidates: list.length, counted: timing.counted || 0, remaining: timing.uncounted || 0, timing
        });
      }

      await withTimeout(Promise.all(resultTable.filter(r => !r._coverageReady).map(async r => {
        const htKey = covMemKey('HT', r.Ten_Phuong, popPeople);
        const stored = await statsStore.getWardEntry(htKey, r.covSig);
        if (!stored || !stored.ratios) return;
        cachedCoverageByWard[htKey] = { sig: r.covSig, ratios: stored.ratios, Avg_Coverage_Score: stored.Avg_Coverage_Score };
        applyCachedCoverage(r, popPeople);
      })), 5000, null);
      timing.rows = Date.now() - startedAt;
      const geeBudget = req.query.cov === 'estimate' ? 0 : Math.min(30000, startedAt + WARD_STATS_BUDGET_MS - Date.now());
      const allPixel = await fillCoverageGains(ctx, coverageCandidates, geeBudget,
        { deadline: startedAt + WARD_STATS_DEADLINE_MS, timing, prune: true, maxCount: WARD_STATS_INLINE_COUNT });
      const countPending = [...new Set(coverageCandidates
        .filter(c => c.target.coverageMethod === 'estimate').map(c => c.ward.name))];
      rankAfterCount.forEach(fn => fn());

      resultTable.sort((a, b) => b.Dan_So_Vector - a.Dan_So_Vector);

      const cityPop = resultTable.reduce((s, r) => s + (Number(r.projectedPopulation) || 0), 0);
      const cityNetwork = {
        HT: cityNetworkSummary(rawDataList, cityPop),
        QH: cityNetworkSummary(getPlanScenarioItems(allDataList), cityPop)
      };

      // Kết quả ước lượng (GEE lỗi / quá hạn) chỉ giữ ngắn để lần sau đếm lại bằng pixel mà không tính lại ở mọi lượt mở trang
      cachedWardStats = resultTable;
      cachedWardStatsPop = popCacheTag;
      cachedWardStatsPeople = popPeople;
      cachedWardStatsTtl = allPixel ? constants.WARD_STATS_CACHE_TTL : WARD_STATS_ESTIMATE_TTL;
      cachedCityNetwork = cityNetwork;
      cachedCountPending = countPending;
      cachedWardStatsVersion = getDataVersion();
      lastWardStatsFetch = now;
      timing.total = Date.now() - startedAt;
      clearTimeout(watchdog);
      console.log('getWardStats timing (ms):', JSON.stringify(timing));
      if (res.headersSent) return;
      if (req.query.fresh) res.setHeader('Cache-Control', 'private, no-store');
      else setCdn(res, ...CDN_STATS);

      return res.status(200).json({
        data: resultTable, network: cityNetwork, coverageStatus: 'per_ward', countPending, timing,
        popSource, popFallback: !!popFallback
      });
    }

    const planDataList = allDataList.filter(it => it.planChange === 'new');
    // CDN giữ 10 phút; fresh = client vừa ghi dữ liệu → bỏ qua CDN
    if (req.query.fresh) res.setHeader('Cache-Control', 'private, no-store');
    else setCdn(res, ...CDN_LIST);
    return res.status(200).json({ rawDataList, planDataList, qhApplied: true });

  } catch (err) {
    const status = err.status || 500;
    if (status >= 500) console.error("GEE API Error:", err);
    return res.status(status).json({ error: true, message: err.message || 'Lỗi máy chủ' });
  }
};
