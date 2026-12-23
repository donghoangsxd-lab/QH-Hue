// Lớp "Thửa đất địa chính 2016" (bảng lớp dữ liệu): 686 nghìn thửa lấy từ gis21.hue.gov.vn, không gồm tên chủ sử dụng.
// Tile vector PMTiles (lớp "thuadat", zoom 15–16) đọc thẳng từ bucket bằng HTTP Range; zoom > 16 phóng to từ tile 16.
// Chọn một phường/xã trên droplist: chỉ vẽ phần nền thửa nằm trong ranh phường hiện nay (sau sáp nhập), không theo mã xã cũ.
// Chuột trái không chọn thửa (lớp nền). Mở thửa: chuột phải «Xem thông tin thửa đất» hoặc ô tìm tờ/thửa.
// Menu «Xem thông tin quy hoạch»: submenu chỉ cấp có lô tại điểm (QH756 → QHCT); bấm thẳng mục mở cấp chi tiết nhất.
// Menu thửa / lô QH: chuyển sang B. Quy hoạch, bật đúng cấp, thẻ thửa/lô (thửa không mở brief đồ án — một thửa có thể giao nhiều đồ án).
// Tra lô trước khi đóng bảng thửa: đóng bảng trả lớp đang xem lúc trước và có thể gỡ đúng lô dưới điểm bấm.
// Droplist đang ở lớp quy hoạch: bảng thửa đặt góc trái (5 trang QHTP 756/QĐ, QHC 1/25.000, QHC 1/10.000, QHPK 1/2.000, QHCT 1/500).
// Bấm một trang thì bật đúng lớp đó (tắt các lớp quy hoạch khác), giữ khung nhìn; không gắn brief một đồ án.
// Nút Phân tích QH của đo diện tích mở cùng 5 trang trên polygon vùng đo.
// Droplist Hệ thống đô thị giữ popup tại thửa.
import { map, WARD_BOUNDS_EVENT, openLotPopup, wardNameAt } from './mapEngine.js';
import { state } from './state.js';
import { CITY_SCOPE, boundsOverlap, lngLatToTileLocal, parcelEdgeHops, pointInClip, tileBounds, wardClipFor } from './parcelWardClip.js';
import { trackWork, watchTiles } from './loadProgress.js';
import { MAP_MAX_ZOOM } from './basemap.js';
import { planMap, getViewMode, isSplitOn, setViewMode } from './planMap.js';
import { geeApi } from './api.js';
import { escapeHtml, fmtNum, showToast, ico } from './utils.js';
import { analyzeParcelPlan, parcelPlanHtml, planPlace, mountParcelPies, clearParcelPies, landGeomsOf } from './planLandStats.js';
import { parcelQhcHtml, qhcFeatureAt, showQhcFeature } from './qhc2045Layer.js';
import { parcelQhctHtml, qhctFeatureAt, showQhctLot } from './qhctLayer.js';
import { annotateCompliance } from './planCompliance.js';
import { getLevel, setLevel, LEVEL_EVENT } from './mapLevel.js';
import { applyInspectLevel, geometryPoint, inspectLevelSyncing } from './viewFlow.js';
import { mountParcelAssign } from './parcelInfra.js';
import { restoreInspectFocus } from './projectLayer.js';
import { planLotsIn, lotsRevision, whenCatalogSettled } from './projectFiles.js';
import { planLevelOf } from './generalPlan.js';
import { pickPlanningLot } from './qhpkOverlap.js';
import { getPlanTenTomTat } from './planKey.js';
import { attachLotBuildup, clearLotBuildupMap } from './lotBuildup.js';
import { lotBuildupSlotHtml } from './lotScreen.js';
import { qh756LotAt, parcelQh756Html } from './qh756SddLayer.js';
import { bindGeomHoverTip, bindOuterEdgeClip } from './hoverTip.js';
import { tilesForBox, hienTrangResult, hienTrangHtml } from './cadastreHienTrang.js';
import { geodesicAreaM2 } from './workers/lib/measure.js';


const LIBS = {
  pmtiles: 'https://cdn.jsdelivr.net/npm/pmtiles@4.5.0/+esm',
  vectorTile: 'https://cdn.jsdelivr.net/npm/@mapbox/vector-tile@2.0.5/+esm',
  pbf: 'https://cdn.jsdelivr.net/npm/pbf@4.0.1/+esm'
};
const LAYER = 'thuadat';
const MIN_ZOOM = 15;
const DATA_ZOOM = 16;
const LABEL_ZOOM = 18;
const PANE = 'cadastrePane';
// Trên hatch / lô quy hoạch (overlayPane 400), dưới dấu chân công trình (gbaPane 408).
// Pane không bắt chuột: click vẫn tới lô / marker bên dưới; bấm nền mới mở thửa.
const PANE_Z = 405;
const TILE_CACHE = 96;
const INDEX_CACHE = 8;
const FILL_ALPHA = 0.35;
/** Nền thửa (fill loại đất): ranh đen rõ trên màu đất. */
const STROKE = '#000000';
/** Chỉ viền trên vệ tinh (không tô): vàng nhạt đọc được trên ảnh tối. */
const STROKE_PLAN = '#fde68a';
// Thửa đang chọn: một nét trắng đặc chỉ ở mặt ngoài mép (cắt phần trong, không phủ hatch / màu lô).
// Quầng này không dùng cho ranh phường/xã. Pane dưới tooltip (650) và popup (700).
const HL_PANE = 'cadastreHighlightPane';
const HL_PANE_Z = 630;
const SEL_YELLOW = '#FFD400';
const HIGHLIGHT = {
  color: SEL_YELLOW, weight: 4, opacity: 1,
  fillColor: SEL_YELLOW, fillOpacity: 0.28, fill: true,
  lineJoin: 'round', className: 'cad-parcel-outer'
};
// Thành phần đất khi bấm dòng bảng QH: cùng hiệu ứng ranh TP (quầng vàng + nét trắng).
const LAND_GLOW = { color: '#facc15', weight: 11, opacity: 0.45, fill: false, lineJoin: 'round' };
const landEdgeStyle = (color) => ({
  color: '#ffffff', weight: 2.4, opacity: 1, dashArray: null,
  fillColor: color || '#94a3b8', fillOpacity: 0.38, fillRule: 'nonzero', lineJoin: 'round'
});

// Nhóm loại đất (mã theo Thông tư 28/2014/TT-BTNMT, Phụ lục 01) cho dòng phụ popup; thửa nhiều mục đích lấy mã đầu
const GROUPS = [
  { label: 'Đất ở', codes: ['ODT', 'ONT'] },
  { label: 'Nông nghiệp', codes: ['LUC', 'LUK', 'LUN', 'LUA', 'BHK', 'NHK', 'HNK', 'CLN', 'NKH'] },
  { label: 'Rừng', codes: ['RSX', 'RPH', 'RDD'] },
  { label: 'Mặt nước, thủy sản', codes: ['NTS', 'LMU', 'SON', 'MNC'] },
  { label: 'Cơ quan, công cộng', codes: ['TSC', 'DTS', 'DVH', 'DYT', 'DGD', 'DTT', 'DKH', 'DXH', 'DNG', 'DSK', 'DSH', 'DKV', 'DCH', 'DCK', 'DBV', 'DNL', 'DRA', 'DDT', 'DDL', 'TON', 'TIN', 'NTD', 'CQP', 'CAN'] },
  { label: 'Sản xuất, kinh doanh', codes: ['SKK', 'SKN', 'SKT', 'TMD', 'SKC', 'SKS', 'SKX'] },
  { label: 'Giao thông, thủy lợi', codes: ['DGT', 'DTL'] },
  { label: 'Chưa sử dụng, khác', codes: [] }
];
const GROUP_OF = new Map(GROUPS.flatMap((g) => g.codes.map((c) => [c, g])));
const OTHER = GROUPS[GROUPS.length - 1];

// Màu nền theo mã loại đất, theo bảng màu ký hiệu bản đồ hiện trạng / quy hoạch sử dụng đất ngành TN&MT
const PUBLIC = '#ffaaa0';
const MINE = '#cdaacd';
const LAND_COLORS = {
  LUC: '#ffff64', LUK: '#ffff78', LUN: '#ffff8c', LUA: '#ffff78', BHK: '#fff0b4', NHK: '#fff0b4', HNK: '#fff0b4',
  CLN: '#ffd7aa', NKH: '#f5f08c', RSX: '#b4ffb4', RPH: '#beff1e', RDD: '#6eff64', NTS: '#aaffff', LMU: '#fafafa',
  ODT: '#ffa0ff', ONT: '#ffd0ff', CQP: '#ff5046', CAN: '#ff5046', DGT: '#ffaa32', DTL: '#aaffff',
  SON: '#a0ffff', MNC: '#b4ffff', NTD: '#d2d2d2', SKS: MINE, SKX: MINE, DRA: MINE,
  BCS: '#fafafa', DCS: '#fafafa', NCS: '#e6e6c8'
};
const NO_CODE_COLOR = '#d4d4d4';

const LAND_NAMES = {
  LUC: 'Đất chuyên trồng lúa nước', LUK: 'Đất trồng lúa nước còn lại', LUN: 'Đất trồng lúa nương',
  BHK: 'Đất bằng trồng cây hàng năm khác', NHK: 'Đất nương rẫy trồng cây hàng năm khác', CLN: 'Đất trồng cây lâu năm',
  RSX: 'Đất rừng sản xuất', RPH: 'Đất rừng phòng hộ', RDD: 'Đất rừng đặc dụng', NTS: 'Đất nuôi trồng thủy sản',
  LMU: 'Đất làm muối', NKH: 'Đất nông nghiệp khác', ONT: 'Đất ở tại nông thôn', ODT: 'Đất ở tại đô thị',
  TSC: 'Đất xây dựng trụ sở cơ quan', DTS: 'Đất xây dựng trụ sở của tổ chức sự nghiệp', DVH: 'Đất xây dựng cơ sở văn hóa',
  DYT: 'Đất xây dựng cơ sở y tế', DGD: 'Đất xây dựng cơ sở giáo dục và đào tạo', DTT: 'Đất xây dựng cơ sở thể dục thể thao',
  DKH: 'Đất xây dựng cơ sở khoa học và công nghệ', DXH: 'Đất xây dựng cơ sở dịch vụ xã hội', DNG: 'Đất xây dựng cơ sở ngoại giao',
  DSK: 'Đất xây dựng công trình sự nghiệp khác', CQP: 'Đất quốc phòng', CAN: 'Đất an ninh', SKK: 'Đất khu công nghiệp',
  SKN: 'Đất cụm công nghiệp', SKT: 'Đất khu chế xuất', TMD: 'Đất thương mại, dịch vụ', SKC: 'Đất cơ sở sản xuất phi nông nghiệp',
  SKS: 'Đất sử dụng cho hoạt động khoáng sản', SKX: 'Đất sản xuất vật liệu xây dựng, làm đồ gốm', DGT: 'Đất giao thông',
  DTL: 'Đất thủy lợi', DDT: 'Đất có di tích lịch sử - văn hóa', DDL: 'Đất danh lam thắng cảnh', DSH: 'Đất sinh hoạt cộng đồng',
  DKV: 'Đất khu vui chơi, giải trí công cộng', DNL: 'Đất công trình năng lượng', DBV: 'Đất công trình bưu chính, viễn thông',
  DCH: 'Đất chợ', DRA: 'Đất bãi thải, xử lý chất thải', DCK: 'Đất công trình công cộng khác', TON: 'Đất cơ sở tôn giáo',
  TIN: 'Đất cơ sở tín ngưỡng', NTD: 'Đất làm nghĩa trang, nghĩa địa, nhà tang lễ, nhà hỏa táng', SON: 'Đất sông, ngòi, kênh, rạch, suối',
  MNC: 'Đất có mặt nước chuyên dùng', PNK: 'Đất phi nông nghiệp khác', BCS: 'Đất bằng chưa sử dụng',
  DCS: 'Đất đồi núi chưa sử dụng', NCS: 'Núi đá không có rừng cây'
};

const landCode = (l) => (String(l || '').toUpperCase().match(/[A-Z]{3}/) || [''])[0];
const groupOf = (l) => GROUP_OF.get(landCode(l)) || OTHER;
const colorOf = (l) => {
  const code = landCode(l);
  return code ? LAND_COLORS[code] || PUBLIC : NO_CODE_COLOR;
};

const $ = (id) => document.getElementById(id);

let visible = false;
let leftLayer = null, rightLayer = null;
let ready = null;               // Promise<{ archive, VectorTile, Pbf, info }>
let xaList = null;              // Promise<[{ maxa, tenxa, tenhuyen, n, bbox }]>
const xaByCode = new Map();
const tiles = new Map();        // "z/x/y" → Promise<[{ rings, props, bbox, extent }]>
const indexes = new Map();      // maxa → Promise<{ rows }>
let popup = null, highlight = null, landFill = null, clickSeq = 0;
let hoverTipOff = null;
let edgeClipOff = null;
const hlRenderers = new WeakMap();
let foreignAt = 0;
let cardState = null;
let wardClip = null;
let wardClipSig = '';

const PLAN_TABS = [
  { id: 'qh756', name: 'QHTP', scale: '756/QĐ' },
  { id: 'qhc25', name: 'QHC', scale: '1/25.000' },
  { id: 'qhc10', name: 'QHC', scale: '1/10.000' },
  { id: 'qhpk', name: 'QHPK', scale: '1/2.000' },
  { id: 'qhct', name: 'QHCT', scale: '1/500' }
];
// Tab thứ 6 chỉ có ở bảng vùng đo / phác thảo: thửa đất địa chính (hiện trạng) cắt với hình đo.
const HT_TAB = { id: 'hientrang', name: 'Hiện trạng', scale: 'thửa đất' };
const MEASURE_TABS = [...PLAN_TABS, HT_TAB];
const isPlanLevel = (id) => PLAN_TABS.some(t => t.id === id);
const isCardTab = (id) => MEASURE_TABS.some(t => t.id === id);

/**
 * Tab hiện trên bảng đo: bỏ tab đã biết là không có dữ liệu trong hình đo (avail: id → true/false; chưa biết thì giữ).
 * Tab mặc định giữ nếu còn hiện, không thì lấy tab hiện đầu tiên theo thứ tự.
 */
export function measureTabChoice(avail, preferred, tabs = MEASURE_TABS.map(t => t.id)) {
  const visible = tabs.filter(id => !(avail && avail.get && avail.get(id) === false));
  const tab = visible.includes(preferred) ? preferred : (visible[0] || preferred);
  return { visible, tab };
}

function setHint(text) {
  const el = $('cadastreHint');
  if (el) el.textContent = text;
}

function refreshWardClip() {
  const name = state.selectedWard || '';
  const next = wardClipFor(name, state.wardLabelsList);
  const sig = `${name}|${next ? 1 : 0}|${(state.wardLabelsList || []).length}`;
  if (sig === wardClipSig) return false;
  wardClipSig = sig;
  wardClip = next;
  return true;
}

function updateHint() {
  if (!visible) return setHint('(zoom để xem)');
  const zoom = map && map.getZoom() < MIN_ZOOM ? '(phóng to mức 15 để xem)' : '';
  const scope = wardClip && state.selectedWard && state.selectedWard !== CITY_SCOPE ? `· ${state.selectedWard}` : '';
  setHint([zoom, scope].filter(Boolean).join(' '));
}

function applyWardClip() {
  if (!refreshWardClip()) return;
  if (!visible) return;
  leftLayer?.redraw();
  rightLayer?.redraw();
  updateHint();
}

function setStatus(html) {
  const el = $('cadastreStatus');
  if (el) el.innerHTML = html;
}

function ensureReady() {
  if (!ready) {
    ready = trackWork('Thửa đất địa chính', Promise.all([
      fetch(geeApi('action=getCadastreInfo')).then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`)))),
      import(LIBS.pmtiles), import(LIBS.vectorTile), import(LIBS.pbf)
    ]).then(([info, pm, vt, pbf]) => {
      if (!info || !info.pmtiles) throw new Error('máy chủ chưa cấu hình dữ liệu thửa đất');
      return { info, archive: new pm.PMTiles(info.pmtiles), VectorTile: vt.VectorTile, Pbf: pbf.default };
    }));
    ready.catch(() => { ready = null; });
  }
  return ready;
}

function ringBox(rings) {
  const b = [Infinity, Infinity, -Infinity, -Infinity];
  rings.forEach((r) => r.forEach(([x, y]) => {
    if (x < b[0]) b[0] = x;
    if (y < b[1]) b[1] = y;
    if (x > b[2]) b[2] = x;
    if (y > b[3]) b[3] = y;
  }));
  return b;
}

function loadTile(z, x, y) {
  const key = `${z}/${x}/${y}`;
  let p = tiles.get(key);
  if (p) {
    tiles.delete(key);
    tiles.set(key, p);
    return p;
  }
  p = ensureReady().then(async ({ archive, VectorTile, Pbf }) => {
    const res = await archive.getZxy(z, x, y);
    if (!res || !res.data) return [];
    const layer = new VectorTile(new Pbf(new Uint8Array(res.data))).layers[LAYER];
    const out = [];
    for (let i = 0; layer && i < layer.length; i++) {
      const f = layer.feature(i);
      const rings = f.loadGeometry().map((r) => r.map((pt) => [pt.x, pt.y]));
      out.push({ rings, props: f.properties, bbox: ringBox(rings), extent: layer.extent });
    }
    return out;
  });
  p.catch(() => tiles.delete(key));
  tiles.set(key, p);
  while (tiles.size > TILE_CACHE) tiles.delete(tiles.keys().next().value);
  return p;
}

// Vẽ một ô Leaflet từ tile nguồn (ô z > 16 là một phần của tile z16, phóng 2^dz lần).
// fill = false: chỉ vẽ viền (bản đồ quy hoạch, để không che màu lô đồ án)
function wardClipPath(clip, coords, dz, size, dpr, extent) {
  const z = coords.z - dz;
  const tileX = coords.x >> dz;
  const tileY = coords.y >> dz;
  const f = 2 ** dz;
  const ox = coords.x - (tileX << dz);
  const oy = coords.y - (tileY << dz);
  const k = (size * f * dpr) / extent;
  const view0 = (ox * extent) / f;
  const view1 = (oy * extent) / f;
  const view2 = ((ox + 1) * extent) / f;
  const view3 = ((oy + 1) * extent) / f;
  const path = new Path2D();
  let any = false;
  const geo = tileBounds(coords.z, coords.x, coords.y);
  clip.rings.forEach(({ ring, bbox }) => {
    if (!ring.length || !boundsOverlap(bbox, geo)) return;
    let minx = Infinity;
    let miny = Infinity;
    let maxx = -Infinity;
    let maxy = -Infinity;
    const pts = ring.map(([lng, lat]) => {
      const p = lngLatToTileLocal(lng, lat, z, tileX, tileY, extent);
      if (p[0] < minx) minx = p[0];
      if (p[1] < miny) miny = p[1];
      if (p[0] > maxx) maxx = p[0];
      if (p[1] > maxy) maxy = p[1];
      return p;
    });
    if (maxx < view0 || minx > view2 || maxy < view1 || miny > view3) return;
    any = true;
    path.moveTo((pts[0][0] - view0) * k, (pts[0][1] - view1) * k);
    for (let i = 1; i < pts.length; i++) path.lineTo((pts[i][0] - view0) * k, (pts[i][1] - view1) * k);
    path.closePath();
  });
  return any ? path : null;
}

function drawTile(canvas, feats, coords, dz, size, dpr, fill) {
  const ctx = canvas.getContext('2d');
  const extent = feats[0]?.extent || 4096;
  const clipPath = wardClip ? wardClipPath(wardClip, coords, dz, size, dpr, extent) : null;
  if (wardClip && !clipPath) return;
  if (clipPath) {
    ctx.save();
    ctx.clip(clipPath, 'evenodd');
  }
  if (!feats.length) {
    if (clipPath) ctx.restore();
    return;
  }
  const ext = feats[0].extent;
  const f = 2 ** dz;
  const ox = coords.x - ((coords.x >> dz) << dz);
  const oy = coords.y - ((coords.y >> dz) << dz);
  const k = (size * f * dpr) / ext;
  const view = [(ox * ext) / f, (oy * ext) / f, ((ox + 1) * ext) / f, ((oy + 1) * ext) / f];
  const seen = feats.filter((ft) => ft.bbox[2] >= view[0] && ft.bbox[0] <= view[2] && ft.bbox[3] >= view[1] && ft.bbox[1] <= view[3]);
  const px = (x) => (x - view[0]) * k;
  const py = (y) => (y - view[1]) * k;
  const trace = (ft) => ft.rings.forEach((r) => {
    ctx.moveTo(px(r[0][0]), py(r[0][1]));
    for (let i = 1; i < r.length; i++) ctx.lineTo(px(r[i][0]), py(r[i][1]));
    ctx.closePath();
  });
  if (fill) {
    ctx.globalAlpha = FILL_ALPHA;
    const byColor = new Map();
    seen.forEach((ft) => {
      const c = colorOf(ft.props.l);
      if (!byColor.has(c)) byColor.set(c, []);
      byColor.get(c).push(ft);
    });
    byColor.forEach((list, color) => {
      ctx.beginPath();
      list.forEach(trace);
      ctx.fillStyle = color;
      ctx.fill('evenodd');
    });
    ctx.globalAlpha = 1;
  }
  ctx.beginPath();
  seen.forEach(trace);
  ctx.strokeStyle = fill ? STROKE : STROKE_PLAN;
  // Nền thửa: nét đen dày hơn một chút để ranh tách khỏi màu đất vàng/hồng.
  const baseW = fill
    ? (coords.z >= 19 ? 2.4 : coords.z >= 17 ? 1.8 : 1.25)
    : (coords.z >= 19 ? 2.2 : coords.z >= 17 ? 1.6 : 1.0);
  ctx.lineWidth = baseW * dpr;
  ctx.stroke();
  if (coords.z < LABEL_ZOOM) {
    if (clipPath) ctx.restore();
    return;
  }
  ctx.font = `${10 * dpr}px system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#431407';
  seen.forEach((ft) => {
    const cx = (ft.bbox[0] + ft.bbox[2]) / 2;
    const cy = (ft.bbox[1] + ft.bbox[3]) / 2;
    // Mảnh thửa của tile bên cạnh nằm trong vùng đệm có tâm ngoài [0, ext]: không ghi nhãn trùng
    if (cx < 0 || cy < 0 || cx >= ext || cy >= ext) return;
    if ((ft.bbox[2] - ft.bbox[0]) * k < 18) return;
    ctx.fillText(String(ft.props.s ?? ''), px(cx), py(cy));
  });
  if (clipPath) ctx.restore();
}

const CadastreGrid = L.GridLayer.extend({
  createTile(coords, done) {
    const canvas = document.createElement('canvas');
    const size = this.getTileSize().x;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = size * dpr;
    canvas.height = size * dpr;
    if (wardClip && !boundsOverlap(wardClip.bbox, tileBounds(coords.z, coords.x, coords.y))) {
      done(null, canvas);
      return canvas;
    }
    const dz = Math.max(0, coords.z - DATA_ZOOM);
    loadTile(coords.z - dz, coords.x >> dz, coords.y >> dz)
      .then((feats) => { drawTile(canvas, feats, coords, dz, size, dpr, this.options.fill); done(null, canvas); })
      .catch((err) => { setHint('chưa tải được dữ liệu thửa'); done(err, canvas); });
    return canvas;
  }
});

function makeLayer(m, fill) {
  if (!m.getPane(PANE)) m.createPane(PANE);
  const pane = m.getPane(PANE);
  pane.style.zIndex = PANE_Z;
  pane.style.pointerEvents = 'none';
  const opacity = Number($('cadastreOpacity')?.value ?? 100) / 100;
  return watchTiles(new CadastreGrid({ pane: PANE, minZoom: MIN_ZOOM, maxZoom: MAP_MAX_ZOOM, opacity, fill, updateWhenZooming: false, keepBuffer: 1 }), 'Thửa đất địa chính').addTo(m);
}

const activeMap = () => (planMap && !isSplitOn() && getViewMode() === 'QH' ? planMap : map);

function insideRings(rings, x, y) {
  let inside = false;
  rings.forEach((r) => {
    for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
      const [xi, yi] = r[i];
      const [xj, yj] = r[j];
      if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
  });
  return inside;
}

function tileXY(latlng, z) {
  const n = 2 ** z;
  const rad = (latlng.lat * Math.PI) / 180;
  return [((latlng.lng + 180) / 360) * n, ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * n];
}

function toLngLat(z, x, y, ext) {
  const n = 2 ** z;
  return ([px, py]) => {
    const lng = ((x + px / ext) / n) * 360 - 180;
    const lat = (Math.atan(Math.sinh(Math.PI * (1 - (2 * (y + py / ext)) / n))) * 180) / Math.PI;
    return [lng, lat];
  };
}

// Tách vòng thành polygon: vòng ngoài có diện tích ký hiệu dương trong hệ tile (trục y hướng xuống)
function ringsToPolygons(rings, conv) {
  const polys = [];
  rings.forEach((r) => {
    let a = 0;
    for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += (r[j][0] - r[i][0]) * (r[j][1] + r[i][1]);
    const ring = r.map(conv);
    if (ring.length && (ring[0][0] !== ring[ring.length - 1][0] || ring[0][1] !== ring[ring.length - 1][1])) ring.push(ring[0]);
    if (ring.length < 4) return;
    if (a > 0 || !polys.length) polys.push([ring]);
    else polys[polys.length - 1].push(ring);
  });
  return polys;
}

const sameParcel = (a, b) => a.m === b.m && a.t === b.t && a.s === b.s;

// Thửa vắt nhiều tile bị cắt theo từng ô. Đi tiếp qua mép của mọi mảnh (một vòng chỉ thấy ô kề điểm bấm).
const PARCEL_TILE_CAP = 80;
async function parcelShape(hit, z, x, y) {
  const ext = hit.extent;
  const seen = new Set([`${x}/${y}`]);
  const home = await loadTile(z, x, y).catch(() => []);
  const pieces = home.filter((ft) => sameParcel(ft.props, hit.props)).map((ft) => ({ ft, x, y }));
  if (!pieces.length) pieces.push({ ft: hit, x, y });
  let frontier = pieces.slice();
  while (frontier.length && seen.size < PARCEL_TILE_CAP) {
    const jobs = [];
    for (const piece of frontier) {
      for (const [dx, dy] of parcelEdgeHops(piece.ft.bbox, ext)) {
        const nx = piece.x + dx;
        const ny = piece.y + dy;
        const key = `${nx}/${ny}`;
        if (seen.has(key)) continue;
        seen.add(key);
        jobs.push({ x: nx, y: ny });
      }
    }
    if (!jobs.length) break;
    const found = [];
    const lists = await Promise.all(jobs.map(async (job) => ({
      job, list: await loadTile(z, job.x, job.y).catch(() => [])
    })));
    for (const { job, list } of lists) {
      for (const ft of list) {
        if (!sameParcel(ft.props, hit.props)) continue;
        const piece = { ft, x: job.x, y: job.y };
        pieces.push(piece);
        found.push(piece);
      }
    }
    frontier = found;
  }
  const polys = pieces.flatMap((p) => ringsToPolygons(p.ft.rings, toLngLat(z, p.x, p.y, p.ft.extent || ext)));
  const shape = { type: 'Feature', properties: {}, geometry: { type: 'MultiPolygon', coordinates: polys } };
  if (pieces.length < 2 || typeof turf === 'undefined') return shape;
  try {
    return polys.slice(1).reduce((acc, p) => turf.union(acc, turf.polygon(p)) || acc, turf.polygon(polys[0]));
  } catch {
    return shape;
  }
}

async function parcelAt(latlng) {
  if (wardClip && !pointInClip(latlng.lng, latlng.lat, wardClip)) return null;
  const [fx, fy] = tileXY(latlng, DATA_ZOOM);
  const x = Math.floor(fx), y = Math.floor(fy);
  const feats = await loadTile(DATA_ZOOM, x, y);
  if (!feats.length) return null;
  const ext = feats[0].extent;
  const px = (fx - x) * ext, py = (fy - y) * ext;
  // Vài vòng cắt mép tile có thể chứa điểm theo luật chẵn-lẻ: lấy thửa khung nhỏ nhất, không lấy thửa lớn vắt mép
  let hit = null;
  let best = Infinity;
  feats.forEach((ft) => {
    if (px < ft.bbox[0] || px > ft.bbox[2] || py < ft.bbox[1] || py > ft.bbox[3]) return;
    if (!insideRings(ft.rings, px, py)) return;
    const area = (ft.bbox[2] - ft.bbox[0]) * (ft.bbox[3] - ft.bbox[1]);
    if (area < best) { best = area; hit = ft; }
  });
  return hit ? { hit, x, y } : null;
}

function placePhrase(name) {
  const s = String(name || '').trim();
  if (!s) return '';
  if (s.startsWith('Phường ')) return `phường ${s.slice(7)}`;
  if (s.startsWith('Xã ')) return `xã ${s.slice(3)}`;
  return s;
}

function placeShort(name) {
  const s = String(name || '').trim();
  if (!s) return '';
  if (s.startsWith('Phường ')) return `P. ${s.slice(7)}`;
  if (s.startsWith('Xã ')) return `X. ${s.slice(3)}`;
  return s;
}

function wardAt(latlng, short) {
  const lat = Number(latlng?.lat);
  const lng = Number(latlng?.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return '';
  return (short ? placeShort : placePhrase)(wardNameAt(lat, lng));
}

/** Tiêu đề bảng thửa: Thửa số … Tờ bản đồ … phường/xã … */
function parcelTipParts(p, latlng) {
  const so = String(p?.s ?? '').trim();
  const to = String(p?.t ?? '').trim();
  const ward = wardAt(latlng, false);
  const line1 = `Thửa số ${so} Tờ bản đồ ${to}${ward ? ` ${ward}` : ''}`;
  const a = Number(p?.a);
  const line2 = a > 0 ? `Diện tích ${fmtNum(a)}m²` : '';
  return { line1, line2 };
}

/** Tooltip khi rê thửa đang chọn: một dòng ngang «Thửa 134 · Tờ 8 · P. Thuận Hóa», dòng diện tích. */
function parcelHoverParts(p, latlng) {
  const so = String(p?.s ?? '').trim();
  const to = String(p?.t ?? '').trim();
  const ward = wardAt(latlng, true);
  const bits = [];
  if (so) bits.push(`Thửa ${so}`);
  if (to) bits.push(`Tờ ${to}`);
  if (ward) bits.push(ward);
  const a = Number(p?.a);
  return {
    line1: bits.join(' · '),
    line2: a > 0 ? `Diện tích ${fmtNum(a)} m²` : ''
  };
}

function parcelTipHtml(p, latlng) {
  const { line1, line2 } = parcelHoverParts(p, latlng);
  if (!line1 && !line2) return '';
  return `<div class="cad-tip-lines"><span class="cad-tip-l1">${escapeHtml(line1)}</span>${line2 ? `<span class="cad-tip-l2">${escapeHtml(line2)}</span>` : ''}</div>`;
}

function parcelFacts(p) {
  const code = landCode(p.l);
  const g = groupOf(p.l);
  const xa = xaByCode.get(String(p.m));
  const info = [
    ['Diện tích', Number(p.a) > 0 ? `${fmtNum(p.a)} m²` : ''],
    ['Loại đất', p.l ? `${p.l}${LAND_NAMES[code] ? ` · ${LAND_NAMES[code]}` : ''}` : ''],
    ['Địa chỉ', p.d],
    ['Xã/phường cũ', xa ? `${xa.tenxa}${xa.tenhuyen ? `, ${xa.tenhuyen}` : ''}` : `Mã ${p.m}`]
  ].filter(([, v]) => v);
  return { g, info };
}

function parcelInfoHtml(p, latlng) {
  const { g, info } = parcelFacts(p);
  const { line1, line2 } = parcelTipParts(p, latlng);
  const rows = info.map(([k, v]) => `<dt>${k}</dt><dd>${escapeHtml(String(v))}</dd>`).join('');
  return `<div class="lp-head">
      <i class="lp-swatch" style="background:${colorOf(p.l)}"></i>
      <div class="lp-head-main">
        <div class="lp-title-row"><span class="lp-title">${escapeHtml(line1)}</span><span class="lp-phase lp-phase-ht">Địa chính 2016</span></div>
        ${line2 ? `<div class="lp-area">${escapeHtml(line2)}</div>` : ''}
        <div class="lp-sub">${escapeHtml(g.label)}</div>
      </div>
    </div>
    <dl class="lp-info">${rows}</dl>
    ${lotBuildupSlotHtml()}
    <div class="ht-assign"></div>`;
}

function mountAssign(root, props, latlng, shapeP) {
  const xa = xaByCode.get(String(props.m));
  mountParcelAssign(root?.querySelector('.ht-assign'), {
    soTo: String(props.t ?? ''),
    soThua: String(props.s ?? ''),
    maXa: String(props.m ?? ''),
    xa: xa ? xa.tenxa : `Mã ${props.m}`,
    diaChi: String(props.d || ''),
    dienTich: Number(props.a) > 0 ? Number(props.a) : 0,
    lat: latlng?.lat,
    lng: latlng?.lng,
    geomTask: Promise.resolve(shapeP).then(s => s?.geometry || s)
  });
}

function parcelHtml(p, latlng) {
  return `<div class="land-popup">${parcelInfoHtml(p, latlng)}
    <button type="button" class="proof-btn cad-plan-btn" title="Diện tích từng loại đất quy hoạch trên thửa và chỉ tiêu các lô">${ico('area')}Xem chỉ tiêu quy hoạch</button>
    <div class="cad-plan"></div>
    <div class="pp-sub">Nguồn: gis21.hue.gov.vn (lập năm 2016), chỉ để tham khảo</div>
  </div>`;
}

let highlightGeom = null;

function clearHighlight() {
  hoverTipOff?.();
  hoverTipOff = null;
  edgeClipOff?.();
  edgeClipOff = null;
  highlight?.remove();
  highlight = null;
  highlightGeom = null;
}

function highlightRenderer(m) {
  if (!m.getPane(HL_PANE)) {
    const pane = m.createPane(HL_PANE);
    pane.style.zIndex = String(HL_PANE_Z);
    pane.style.pointerEvents = 'none';
  }
  let renderer = hlRenderers.get(m);
  if (!renderer) {
    renderer = L.svg({ pane: HL_PANE, padding: 0.5 });
    hlRenderers.set(m, renderer);
  }
  return renderer;
}

function bindSelectedHover(edge, targetMap, geom) {
  hoverTipOff?.();
  hoverTipOff = bindGeomHoverTip(edge, targetMap, geom);
}

/** Thửa đang mở (popup hoặc bảng): nguồn nhân bản phác thảo. */
export function openParcelSketchSource() {
  const geom = cardState?.geom || highlightGeom;
  if (!geom || (geom.type !== 'Polygon' && geom.type !== 'MultiPolygon')) return null;
  return {
    geometry: geom,
    label: cardState?.title || 'Thửa đất',
    kind: 'parcel',
    map: cardState?.map || null
  };
}

function clearLandFill() {
  landFill?.remove();
  landFill = null;
  if (cardState) cardState.landKey = null;
  document.getElementById('cadParcelCard')?.querySelectorAll('[data-land].is-on').forEach(n => n.classList.remove('is-on'));
  const canvas = document.querySelector('#cadParcelCard canvas');
  const chart = canvas && typeof Chart !== 'undefined' ? Chart.getChart(canvas) : null;
  if (chart?.$keys && chart.data?.datasets?.[0]) {
    chart.data.datasets[0].offset = chart.$keys.map(() => 0);
    chart.setActiveElements([]);
    chart.update('none');
  }
  restoreParcelOutline();
}

/** Thửa và lô trong thẻ không highlight cùng lúc: khi không còn lô tô thì vẽ lại viền thửa, không kéo bản đồ. */
function restoreParcelOutline() {
  if (!cardState?.geom || !cardState.map || highlight || landFill) return;
  drawHighlight({ type: 'Feature', properties: {}, geometry: cardState.geom }, cardState.map, undefined, { frame: false });
}

function closeParcel() {
  clickSeq++;
  setPlanAxisHold(false);
  cardState = null;
  clearHighlight();
  clearLandFill();
  clearParcelPies();
  clearLotBuildupMap();
  restoreInspectFocus();
  const card = document.getElementById('cadParcelCard');
  if (card) {
    card.hidden = true;
    card.classList.remove('pp-located', 'pp-has-buildup', 'pp-collapsible', 'pp-collapsed');
    card.title = '';
    if (card._qhLotBuildup) card._qhLotBuildup = null;
    card.innerHTML = '';
  }
  releaseParcelCardSlotMl(card);
  if (popup) {
    const p = popup;
    popup = null;
    p.remove();
  }
}

function ensureCard() {
  let el = document.getElementById('cadParcelCard');
  if (el) return el;
  el = document.createElement('aside');
  el.id = 'cadParcelCard';
  el.className = 'cad-card';
  el.hidden = true;
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-label', 'Thông tin thửa đất');
  (document.getElementById('mapArea') || document.body).appendChild(el);
  el.addEventListener('click', (e) => {
    if (e.target.closest('.pls-comp-fold')) return;
    if (el.classList.contains('pp-collapsed') && !e.target.closest('.cad-card-x')) {
      el.classList.remove('pp-collapsed');
      el.title = '';
      return;
    }
    const land = e.target.closest('[data-land]');
    if (land) { toggleLand(land.dataset.land, land.dataset.color); return; }
    const tab = e.target.closest('[data-cad-tab]');
    if (tab) { showTab(tab.dataset.cadTab); return; }
    if (e.target.closest('.cad-card-x')) { closeParcel(); return; }
    if (e.target.closest('[data-cad-collapse], .pp-collapse-btn')) {
      e.preventDefault();
      el.classList.add('pp-collapsed');
      el.title = 'Bấm lại để hiện bảng thông tin thửa';
      return;
    }
    if (e.target.closest('[data-cad-route], .pp-route-btn')) {
      e.preventDefault();
      const { lat, lng } = cardState || {};
      if (Number.isFinite(lat) && Number.isFinite(lng)) {
        window.open(`https://www.google.com/maps/dir/?api=1&destination=${lat.toFixed(6)},${lng.toFixed(6)}`, '_blank', 'noopener');
      }
      return;
    }
    if (e.target.closest('[data-cad-share], .pp-share-btn')) {
      e.preventDefault();
      const { lat, lng, title } = cardState || {};
      if (Number.isFinite(lat) && Number.isFinite(lng)) shareCadPoint(lat, lng, title);
      return;
    }
    // preventDefault cho <a href="#">; phép tính do attachLotBuildup (listener cùng phần tử).
    if (e.target.closest('[data-lot-buildup-run], .pp-buildup-btn')) e.preventDefault();
  });
  el.addEventListener('pls-pick', (e) => toggleLand(e.detail?.key, e.detail?.color));
  return el;
}

function tabsBar(current, label, list = PLAN_TABS) {
  const tabs = list.map(t => {
    const on = t.id === current;
    return `<button type="button" class="cad-tab${on ? ' is-on' : ''}" role="tab" data-cad-tab="${t.id}" aria-selected="${on}" title="${t.name} ${t.scale}"><b>${t.name}</b><small>${t.scale}</small></button>`;
  }).join('');
  return `<div class="cad-tabs" role="tablist" aria-label="${label}">${tabs}</div>`;
}

function cardToolBtns(closeLabel) {
  return `<a href="#" class="pp-buildup-btn" role="button" data-lot-buildup-run title="Xem mật độ xây dựng thực tế" aria-label="Xem mật độ xây dựng thực tế">${ico('coverage')}</a>
    <a href="#" class="pp-share-btn" role="button" data-cad-share title="Chia sẻ vị trí" aria-label="Chia sẻ vị trí">${ico('send')}</a>
    <a href="#" class="pp-route-btn" role="button" data-cad-route title="Chỉ đường" aria-label="Chỉ đường">${ico('road')}</a>
    <a href="#" class="pp-collapse-btn" role="button" data-cad-collapse title="Ẩn bảng thông tin (giữ viền thửa trên bản đồ)" aria-label="Ẩn bảng thông tin">${ico('eye-off')}</a>
    <button type="button" class="cad-card-x" title="Đóng" aria-label="${closeLabel}">${ico('close')}</button>`;
}

function cardHtml(p, latlng) {
  return `${cardToolBtns('Đóng bảng thửa')}
    <div class="cad-id pp land-popup">${parcelInfoHtml(p, latlng)}</div>
    <div class="cad-qh">
      <div class="pls-head">Thông tin quy hoạch:</div>
      ${tabsBar(getLevel(), 'Lớp quy hoạch trên thửa')}
      <div class="cad-page" role="tabpanel"></div>
    </div>`;
}

function measureTitleHtml(title) {
  const text = title || 'Vùng đo';
  if (text.length <= 22) return escapeHtml(text);
  const cut = text.lastIndexOf(' ', 22);
  if (cut < 8) return escapeHtml(text);
  return `${escapeHtml(text.slice(0, cut))}<br>${escapeHtml(text.slice(cut + 1))}`;
}

function measureCardHtml(tab, areaM2, title = 'Vùng đo') {
  const area = areaM2 >= 10000 ? `${fmtNum(areaM2 / 10000)} ha` : `${fmtNum(Math.round(areaM2))} m²`;
  return `${cardToolBtns('Đóng bảng vùng đo')}
    <div class="cad-id pp land-popup"><div class="lp-head"><div class="lp-head-main">
      <div class="lp-title-row"><span class="lp-title" style="white-space:normal;overflow:visible">${measureTitleHtml(title)}</span></div>
      <div class="lp-sub">${areaM2 > 0 ? area : ''}</div>
    </div></div>${lotBuildupSlotHtml()}</div>
    <div class="cad-qh">
      <div class="pls-head">Thông tin quy hoạch:</div>
      ${tabsBar(tab, 'Lớp quy hoạch trong vùng đo', MEASURE_TABS)}
      <div class="cad-page" role="tabpanel"></div>
    </div>`;
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

async function shareCadPoint(lat, lng, title) {
  let link = `${location.origin}${location.pathname}#ll=${Number(lat).toFixed(6)},${Number(lng).toFixed(6)}`;
  try {
    const mod = await import('./viewLink.js');
    if (mod.viewUrlWithLot) link = await mod.viewUrlWithLot({ lat, lng });
  } catch { /* giữ link tối thiểu */ }
  const data = { title: 'Quy hoạch Huế', text: title || 'Vị trí thửa đất', url: link };
  if (navigator.share) {
    try { await navigator.share(data); return; }
    catch (err) { if (err && err.name === 'AbortError') return; }
  }
  const ok = await copyText(link);
  showToast(ok ? 'Đã chép liên kết tới thửa đất' : 'Không chép được liên kết', ok ? 'success' : 'error');
}

function shapeGeometry(s) {
  if (!s) return null;
  if (s.type === 'Feature') return s.geometry || null;
  if (s.type === 'Polygon' || s.type === 'MultiPolygon') return s;
  return s.geometry || null;
}

function mountCadTools(el, { lat, lng, title, geom, geomTask }) {
  if (!el) return;
  el.classList.add('pp-located', 'pp-has-buildup', 'pp-collapsible');
  el.classList.remove('pp-collapsed');
  el.title = '';
  if (Number.isFinite(Number(lat)) && Number.isFinite(Number(lng))) {
    cardState && (cardState.lat = Number(lat), cardState.lng = Number(lng), cardState.title = title || '');
  }
  // Gán lot lên thẻ ngay (trước rAF của attachLotBuildup) để cập nhật geometry không bị đua.
  const lot = { geometry: geom || null };
  el._qhLotBuildup = lot;
  attachLotBuildup({
    getElement: () => el,
    isOpen: () => !el.hidden,
    on() {},
    once(_ev, fn) { fn?.(); }
  }, lot);
  if (!lot.geometry && geomTask) {
    Promise.resolve(geomTask).then((s) => {
      const geometry = shapeGeometry(s);
      if (!geometry || el._qhLotBuildup !== lot) return;
      lot.geometry = geometry;
    }).catch(() => {});
  }
}

// Đẩy bản đồ nếu ranh thửa chui xuống bảng góc trái
function nudgeParcel(targetMap, bounds) {
  const el = document.getElementById('cadParcelCard');
  if (!el || el.hidden || !targetMap || !bounds) return;
  const sw = targetMap.latLngToContainerPoint(bounds.getSouthWest());
  const ne = targetMap.latLngToContainerPoint(bounds.getNorthEast());
  const left = Math.min(sw.x, ne.x);
  const top = Math.min(sw.y, ne.y);
  const bottom = Math.max(sw.y, ne.y);
  const mr = targetMap.getContainer().getBoundingClientRect();
  const cr = el.getBoundingClientRect();
  const limit = cr.right - mr.left + 16;
  const overlapsY = bottom > cr.top - mr.top && top < cr.bottom - mr.top;
  if (overlapsY && left < limit - 8) targetMap.panBy([left - limit, 0], { animate: true, duration: 0.4 });
}

// Thửa nhỏ ở mức phóng vừa nhìn không rõ: phóng tới khi ranh chưa chiếm khung nhìn, không thu nhỏ nếu đang gần hơn
function frameParcel(targetMap, bounds) {
  if (!targetMap || !bounds?.isValid?.()) return;
  const el = document.getElementById('cadParcelCard');
  const cardW = el && !el.hidden ? el.getBoundingClientRect().width + 28 : 48;
  const padTL = L.point(cardW, 80);
  const padBR = L.point(40, 40);
  const fitZ = targetMap.getBoundsZoom(bounds, false, padTL.add(padBR));
  const zoom = Math.min(targetMap.getMaxZoom(), fitZ);
  if (targetMap.getZoom() < zoom - 0.2) {
    targetMap.once('moveend', () => nudgeParcel(targetMap, bounds));
    targetMap.flyToBounds(bounds, {
      paddingTopLeft: padTL, paddingBottomRight: padBR, maxZoom: zoom, duration: 0.55
    });
    return;
  }
  nudgeParcel(targetMap, bounds);
}

function drawHighlightGl(shape, tipHtml, opts = {}) {
  const map = window.__maplibreProto?.map || window.__maplibreContext?.map;
  if (!map?.getSource) return null;
  const SRC = 'cadastre-hl-gl';
  const LYR_FILL = 'cadastre-hl-gl-fill';
  const LYR = 'cadastre-hl-gl-line';
  const geom = shape?.type === 'Feature' ? shape : { type: 'Feature', properties: {}, geometry: shape?.geometry || shape };
  clearHighlight();
  highlightGeom = geom.geometry || geom;
  if (!map.getSource(SRC)) {
    map.addSource(SRC, { type: 'geojson', data: geom });
    map.addLayer({
      id: LYR_FILL,
      type: 'fill',
      source: SRC,
      paint: { 'fill-color': SEL_YELLOW, 'fill-opacity': 0.28 }
    });
    map.addLayer({
      id: LYR,
      type: 'line',
      source: SRC,
      paint: { 'line-color': SEL_YELLOW, 'line-width': 4, 'line-opacity': 1 }
    });
  } else {
    map.getSource(SRC).setData(geom);
    if (map.getLayer(LYR_FILL)) map.setLayoutProperty(LYR_FILL, 'visibility', 'visible');
    if (map.getLayer(LYR)) map.setLayoutProperty(LYR, 'visibility', 'visible');
  }
  highlight = {
    remove() {
      try {
        if (map.getLayer(LYR_FILL)) map.setLayoutProperty(LYR_FILL, 'visibility', 'none');
        if (map.getLayer(LYR)) map.setLayoutProperty(LYR, 'visibility', 'none');
        map.getSource(SRC)?.setData({ type: 'FeatureCollection', features: [] });
      } catch { /* */ }
    }
  };
  if (cardState) {
    cardState.map = window.__maplibreContext?.facade || targetMapStub();
    cardState.bounds = null;
  }
  return null;
}

function targetMapStub() {
  return window.__maplibreContext?.facade || null;
}

function drawHighlight(shape, targetMap, tipHtml, opts = {}) {
  if (targetMap?._maplibre || window.__qhMapEngine === 'maplibre') {
    try { return drawHighlightGl(shape, tipHtml, opts); }
    catch (err) { console.warn('[cadastre] highlight GL', err); return null; }
  }
  const renderer = highlightRenderer(targetMap);
  clearHighlight();
  highlightGeom = shape?.type === 'Feature' ? shape.geometry : (shape?.geometry || shape);
  const edge = L.geoJSON(shape, { renderer, pane: HL_PANE, style: HIGHLIGHT, interactive: false });
  highlight = L.layerGroup([edge]).addTo(targetMap);
  edgeClipOff = bindOuterEdgeClip(edge, targetMap);
  const tip = tipHtml || cardState?.tipHtml;
  if (tip) {
    edge.bindTooltip(tip, {
      sticky: false,
      direction: 'top',
      offset: [0, -10],
      className: 'cad-tip',
      opacity: 1,
      interactive: false
    });
  }
  const bounds = highlight.getLayers()[0]?.getBounds?.();
  if (cardState) {
    cardState.map = targetMap;
    cardState.bounds = bounds;
    if (opts.frame !== false) requestAnimationFrame(() => frameParcel(targetMap, bounds));
  }
  return bounds;
}

function planPage(id, geometry, recorded, place) {
  const w = planPlace(place);
  if (id === 'hientrang') return hienTrangPage(geometry, place);
  if (id === 'qh756') return parcelQh756Html(geometry, recorded, place).then(withData);
  if (id === 'qhc25' || id === 'qhc10') return parcelQhcHtml(geometry, id, recorded, place).then(withData);
  if (id === 'qhct') return parcelQhctHtml(geometry, recorded, place).then(withData);
  return analyzeParcelPlan(geometry, { level: 'QHPK', includeHidden: true }).then(async res => {
    await annotateCompliance('QHPK', geometry, res.parts);
    return {
      html: parcelPlanHtml(res, recorded, {
        title: 'Thông tin quy hoạch:',
        noneLabel: 'Đất khác',
        empty: `${w.it} chưa nằm trong lô QHPK 1/2.000 đã nạp.`,
        place,
        compact: place !== 'measure'
      }),
      shapes: res.shapes,
      hasData: (res.parts || []).length > 0
    };
  });
}

/** Có dữ liệu = có ít nhất một lô / vùng quy hoạch cắt hình. shapes.byLabel gom hình theo loại đất. */
function withData(page) {
  const by = page?.shapes?.byLabel;
  return { ...page, hasData: !!by && Object.values(by).some(g => (g || []).length > 0) };
}

// Thửa địa chính trong khung bao hình đo: đọc thẳng các tile z16 (PMTiles, HTTP Range) phủ khung bao,
// không phụ thuộc mức phóng hay việc lớp thửa đang bật. Mảnh cùng thửa (vắt nhiều tile) gộp theo mã xã + tờ + thửa.
const HT_TILE_CAP = 400;
async function cadastrePiecesIn(geometry) {
  const box = turf.bbox(turf.feature(geometry));
  const list = tilesForBox(box, DATA_ZOOM);
  if (list.length > HT_TILE_CAP) throw new Error('vùng đo quá rộng để đối chiếu thửa địa chính');
  const out = [];
  const CHUNK = 12;
  for (let i = 0; i < list.length; i += CHUNK) {
    const jobs = list.slice(i, i + CHUNK);
    const got = await Promise.all(jobs.map(([x, y]) => loadTile(DATA_ZOOM, x, y).then(feats => ({ x, y, feats }), () => ({ x, y, feats: [] }))));
    for (const { x, y, feats } of got) {
      for (const ft of feats) {
        const ext = ft.extent || 4096;
        const polys = ringsToPolygons(ft.rings, toLngLat(DATA_ZOOM, x, y, ext));
        if (!polys.length) continue;
        const p = ft.props || {};
        const id = [p.m, p.t, p.s].map(v => String(v ?? '')).join('|');
        out.push({ id: id === '||' ? null : id, code: landCode(p.l), geometry: { type: 'MultiPolygon', coordinates: polys } });
      }
    }
  }
  return out;
}

async function hienTrangPage(geometry, place) {
  await ensureReady();
  const pieces = await cadastrePiecesIn(geometry);
  const { res, parcels } = await hienTrangResult(geometry, pieces, (code) => ({
    label: code ? (LAND_NAMES[code] || code) : 'Không rõ loại đất',
    color: colorOf(code)
  }));
  return { html: hienTrangHtml(res, parcels, place), shapes: res.shapes, hasData: parcels > 0 && (res.parts || []).length > 0 };
}

function paintLand(geoms, color) {
  const m = cardState?.map;
  if (!m || !geoms?.length) return;
  // Pane riêng trên canvas PMTiles (z 439). Renderer mặc định của map nằm dưới lớp lô tile nên viền không thấy.
  const renderer = highlightRenderer(m);
  clearHighlight();

  const fc = {
    type: 'FeatureCollection',
    features: geoms.map(geometry => ({ type: 'Feature', properties: {}, geometry }))
  };
  const glow = L.geoJSON(fc, { renderer, pane: HL_PANE, interactive: false, style: LAND_GLOW });
  const edge = L.geoJSON(fc, { renderer, pane: HL_PANE, interactive: false, style: landEdgeStyle(color) });
  landFill = L.layerGroup([glow, edge]).addTo(m);
  const bounds = glow.getBounds?.();
  if (bounds?.isValid?.()) frameParcel(m, bounds);
}

function markLand(key) {
  const el = document.getElementById('cadParcelCard');
  el?.querySelectorAll('[data-land]').forEach(n => n.classList.toggle('is-on', n.dataset.land === key));
  const canvas = el?.querySelector('canvas');
  const chart = canvas && typeof Chart !== 'undefined' ? Chart.getChart(canvas) : null;
  if (!chart?.$keys) return;
  const idx = chart.$keys.indexOf(key);
  chart.data.datasets[0].offset = chart.$keys.map((_, i) => i === idx ? 6 : 0);
  chart.setActiveElements(idx >= 0 ? [{ datasetIndex: 0, index: idx }] : []);
  chart.update();
}

function toggleLand(key, color) {
  const st = cardState;
  if (!st || !key) return;
  if (st.landKey === key) { clearLandFill(); return; }
  clearLandFill();
  const pack = st.cache.get(st.tab)?.shapes;
  const geoms = landGeomsOf(pack, key);
  if (!geoms?.length) return;
  paintLand(geoms, color);
  st.landKey = key;
  markLand(key);
}

async function showTab(id, { syncMap = true } = {}) {
  const st = cardState;
  if (!st || !isCardTab(id)) return;
  if (id === 'hientrang' && st.kind !== 'measure') return;
  st.tab = id;
  if (syncMap) {
    if (id !== 'hientrang') applyInspectLevel(id, geometryPoint(st.geom, st.bounds), st.geom, {
      skipProjects: st.kind === 'parcel' || st.kind === 'measure'
    });
    const shown = planMap && !isSplitOn() && getViewMode() === 'QH' ? planMap : st.map;
    if (shown && st.map && shown !== st.map && st.geom) {
      st.map = shown;
      drawHighlight({ type: 'Feature', properties: {}, geometry: st.geom }, shown);
    }
  }
  if (!st.geom) return;
  const el = document.getElementById('cadParcelCard');
  const page = el?.querySelector('.cad-page');
  if (!page) return;
  el.querySelectorAll('[data-cad-tab]').forEach(b => {
    const on = b.dataset.cadTab === id;
    b.classList.toggle('is-on', on);
    b.setAttribute('aria-selected', String(on));
  });
  clearLandFill();
  if (st.cache.has(id)) {
    clearParcelPies();
    page.innerHTML = st.cache.get(id).html;
    mountParcelPies(page);
    nudgeParcel(st.map, st.bounds);
    return;
  }
  const tab = PLAN_TABS.find(t => t.id === id);
  clearParcelPies();
  page.innerHTML = `<div class="cad-busy">Đang đối chiếu ${escapeHtml(tab ? `${tab.name} ${tab.scale}` : id)}…</div>`;
  try {
    const pageData = await planPage(id, st.geom, st.recorded, st.place);
    if (cardState !== st) return;
    st.cache.set(id, pageData);
    if (st.tab !== id) return;
    page.innerHTML = pageData.html;
    mountParcelPies(page);
    nudgeParcel(st.map, st.bounds);
  } catch (err) {
    console.warn(st.place === 'measure' ? 'Tra quy hoạch vùng đo lỗi:' : 'Tra quy hoạch thửa lỗi:', err);
    if (cardState !== st || st.tab !== id) return;
    page.innerHTML = `<div class="sug-card ineligible">Không phân tích được: ${escapeHtml(err.message || String(err))}</div>`;
  }
}

function closeDocked() {
  [map, planMap].forEach(m => {
    const cls = m?._popup?.options?.className || '';
    if (cls === 'infra-popup' || cls === 'inspect-popup' || /\bland-lot-popup\b/.test(cls)) m.closePopup();
  });
}

/** Đóng bảng vùng đo; bảng thửa đang mở thì giữ. */
export function closeMeasurePlan() {
  if (cardState?.kind === 'measure') closeParcel();
}

/**
 * ring: vòng polygon đo [[lng, lat], …] đã khép.
 * Mở bảng góc trái với 5 cấp như bảng thửa. Đổi hình đo thì mapEngine gọi closeMeasurePlan.
 */
export function openMeasurePlan(ring, targetMap, opts = {}) {
  if (!targetMap || !ring || ring.length < 4) return;
  const title = (opts && opts.title) || 'Vùng đo';
  document.dispatchEvent(new CustomEvent('qh-dock-card', { detail: 'cadastre' }));
  closeDocked();
  closeParcel();
  const el = ensureCard();
  const tab = isPlanLevel(getLevel()) ? getLevel() : 'qhpk';
  const geom = { type: 'Polygon', coordinates: [ring] };
  let area = 0;
  let bounds = null;
  try { area = geodesicAreaM2(geom); } catch { area = 0; }
  try { bounds = L.geoJSON(geom).getBounds(); } catch { bounds = null; }
  let lat = null;
  let lng = null;
  try {
    const c = turf.pointOnFeature(turf.feature(geom)).geometry.coordinates;
    lng = c[0];
    lat = c[1];
  } catch { /* không có tâm */ }
  cardState = {
    kind: 'measure', place: 'measure', tab, cache: new Map(), avail: new Map(), preferredTab: tab,
    recorded: 0, geom, map: targetMap, bounds, landKey: null, lat, lng, title
  };
  el.innerHTML = measureCardHtml(tab, area, title);
  el.hidden = false;
  el.setAttribute('aria-label', title === 'Vùng đo' ? 'Quy hoạch sử dụng đất trong vùng đo' : title);
  mountCadTools(el, { lat, lng, title, geom });
  showTab(tab);
  if (bounds) requestAnimationFrame(() => nudgeParcel(targetMap, bounds));
  probeMeasureTabs(cardState);
}

/** Tính trước mọi tab của bảng đo để ẩn tab không có dữ liệu trong hình đo. */
async function probeMeasureTabs(st) {
  if (!st || st.kind !== 'measure') return;
  await Promise.all(MEASURE_TABS.map(async ({ id }) => {
    try {
      let page = st.cache.get(id);
      if (!page) {
        page = await planPage(id, st.geom, st.recorded, st.place);
        if (cardState !== st) return;
        if (!st.cache.has(id)) st.cache.set(id, page);
      }
      st.avail.set(id, page?.hasData !== false);
    } catch {
      // Lỗi tải: giữ tab để người dùng thấy thông báo lỗi khi bấm.
      st.avail.set(id, true);
    }
  }));
  if (cardState !== st) return;
  const el = document.getElementById('cadParcelCard');
  if (!el) return;
  const { visible, tab } = measureTabChoice(st.avail, st.preferredTab);
  el.querySelectorAll('[data-cad-tab]').forEach(b => { b.hidden = !visible.includes(b.dataset.cadTab); });
  el.querySelector('.cad-tabs')?.style.setProperty('--cad-tab-n', String(Math.max(1, visible.length)));
  if (!visible.length) {
    const page = el.querySelector('.cad-page');
    if (page) page.innerHTML = '<div class="sug-card ineligible">Vùng đo không có dữ liệu quy hoạch hay hiện trạng.</div>';
    return;
  }
  // Người dùng đã tự bấm tab khác thì giữ tab đó nếu còn hiện; chỉ đổi khi tab đang xem bị ẩn.
  if (!visible.includes(st.tab)) showTab(tab);
}

/** Địa chỉ và xã cũ trên thửa chứa điểm. null nếu không có thửa. Không gọi dịch vụ trả phí. */
export async function parcelFactsAt(latlng) {
  const found = await parcelAt(latlng);
  if (!found) return null;
  await loadXaList().catch(() => null);
  const p = found.hit.props;
  const xa = xaByCode.get(String(p.m));
  return {
    address: String(p.d || '').trim(),
    oldWard: xa ? `${xa.tenxa}${xa.tenhuyen ? `, ${xa.tenhuyen}` : ''}` : ''
  };
}

/** Nhãn submenu động «Xem thông tin quy hoạch» (chỉ cấp có lô tại điểm). */
const PLAN_LEVEL_LABEL = {
  qh756: 'QHTP (756)',
  qhc25: 'QHC 1/25.000',
  qhc10: 'QHC 1/10.000',
  qhpk: 'QHPK 1/2.000',
  qhct: 'QHCT 1/500'
};
let levelTask = null;

function setPlanAxisHold(on) {
  document.body?.classList.toggle('plan-info-open', !!on);
}

function lotContains(geom, lng, lat) {
  try { return turf.booleanPointInPolygon(turf.point([lng, lat]), turf.feature(geom)); }
  catch { return false; }
}

function lotM2(lot) {
  const n = Number(lot && lot.area);
  if (n > 0) return n;
  try { return geodesicAreaM2(turf.feature(lot.geometry)); } catch { return Number.POSITIVE_INFINITY; }
}

const lotDeps = () => ({ contains: lotContains, area: lotM2, levelOf: planLevelOf });

function dxfAt(lots, lng, lat, level) {
  const pool = (lots || []).filter(lot => lot && lot.geometry && lot.kind === 'DXF' && lot.file
    && (!lot.phase || lot.phase === 'QH') && planLevelOf(lot.file) === level);
  return pickPlanningLot(pool, lng, lat, level, lotDeps());
}

function pushLot(lots, seen, lot) {
  if (!lot || !lot.geometry) return;
  const key = `${lot.kind || ''}|${lot.file || ''}|${lot.phase || ''}|${lot.id || ''}`;
  if (lot.id && seen.has(key)) return;
  if (lot.id) seen.add(key);
  lots.push(lot);
}

// Lô nhóm hạ tầng (kind INFRA) không phải ô đất DXF, nhưng vẫn là lô của đồ án tại cấp đó.
function infraAt(lots, lng, lat, level) {
  let best = null;
  let bestArea = Infinity;
  (lots || []).forEach(lot => {
    if (!lot || lot.kind !== 'INFRA' || !lot.geometry || !lot.file) return;
    if (lot.phase && lot.phase !== 'QH') return;
    if (planLevelOf(lot.file) !== level) return;
    if (!lotContains(lot.geometry, lng, lat)) return;
    const area = lotM2(lot);
    if (area < bestArea) { best = lot; bestArea = area; }
  });
  return best;
}

async function collectPlanLevels(latlng) {
  await whenCatalogSettled().catch(() => {});
  const lng = latlng.lng;
  const lat = latlng.lat;
  const pad = 0.0008;
  const bbox = [lng - pad, lat - pad, lng + pad, lat + pad];
  const [vision, land, qhct, pack, qh756] = await Promise.all([
    qhcFeatureAt('25', latlng).catch(err => { console.warn('QHC 1/25.000:', err); return null; }),
    qhcFeatureAt('10', latlng).catch(err => { console.warn('QHC 1/10.000:', err); return null; }),
    qhctFeatureAt(latlng).catch(err => { console.warn('QHCT 1/500:', err); return null; }),
    planLotsIn(bbox, { includeHidden: true, at: [lng, lat] }).catch(err => { console.warn('Lô đồ án:', err); return null; }),
    qh756LotAt(latlng).catch(err => { console.warn('QH756:', err); return null; })
  ]);
  const lots = [];
  const seen = new Set();
  (state.landParcels || []).forEach(lot => pushLot(lots, seen, lot));
  (state.projectInfraLots || []).forEach(lot => {
    if (lot && lot.phase === 'QH') pushLot(lots, seen, { ...lot, kind: 'INFRA' });
  });
  (pack?.projects || []).forEach(p => (p.lots || []).forEach(lot => pushLot(lots, seen, lot)));
  (pack?.wardLots || []).forEach(lot => pushLot(lots, seen, lot));
  const qhcDxf = dxfAt(lots, lng, lat, 'QHC') || infraAt(lots, lng, lat, 'QHC');
  const qhpk = dxfAt(lots, lng, lat, 'QHPK') || infraAt(lots, lng, lat, 'QHPK');
  const qhctDxf = dxfAt(lots, lng, lat, 'QHCT') || infraAt(lots, lng, lat, 'QHCT');
  const rows = [];
  if (qh756) rows.push({ id: 'qh756', label: PLAN_LEVEL_LABEL.qh756, kind: 'qh756', lot: qh756 });
  if (vision) rows.push({ id: 'qhc25', label: PLAN_LEVEL_LABEL.qhc25, kind: 'vision', feature: vision });
  if (qhcDxf) rows.push({ id: 'qhc10', label: PLAN_LEVEL_LABEL.qhc10, kind: 'dxf', lot: qhcDxf });
  else if (land) rows.push({ id: 'qhc10', label: PLAN_LEVEL_LABEL.qhc10, kind: 'land', feature: land });
  if (qhpk) rows.push({ id: 'qhpk', label: PLAN_LEVEL_LABEL.qhpk, kind: 'dxf', lot: qhpk });
  if (qhctDxf) rows.push({ id: 'qhct', label: PLAN_LEVEL_LABEL.qhct, kind: 'dxf', lot: qhctDxf });
  else if (qhct) rows.push({ id: 'qhct', label: PLAN_LEVEL_LABEL.qhct, kind: 'static', feature: qhct });
  return { rows, incomplete: !pack || pack.missed > 0 };
}

/** Tất cả lô DXF/INFRA của cấp level chứa điểm (không chỉ lô nhỏ nhất). */
function allLotsOfLevelAt(lots, lng, lat, level) {
  return (lots || []).filter(lot => {
    if (!lot || !lot.geometry || !lot.file) return false;
    const k = lot.kind === 'DXF' || lot.kind === 'INFRA';
    if (!k) return false;
    if (lot.phase && lot.phase !== 'QH') return false;
    if (planLevelOf(lot.file) !== level) return false;
    return lotContains(lot.geometry, lng, lat);
  });
}

/** Slug / tên duy nhất của đồ án từ danh sách lô (loại bỏ trùng). */
function uniquePlansFromLots(lotList) {
  const seen = new Set();
  const result = [];
  for (const lot of lotList) {
    const name = lot.file || '';
    if (!name || seen.has(name)) continue;
    seen.add(name);
    const tenTomTat = getPlanTenTomTat(name) || name;
    result.push({ name, tenTomTat });
  }
  return result;
}

/**
 * Như planLevelsAt, nhưng mỗi hàng DXF có thêm mảng `plans` liệt kê tất cả đồ án chứa điểm ở cấp đó.
 * Dùng cho submenu menu chuột phải khi ≥2 đồ án chồng lấn tại cấp.
 */
export async function planLevelsWithOverlapAt(latlng) {
  const rows = await planLevelsAt(latlng);
  if (!rows.length) return rows;
  await whenCatalogSettled().catch(() => {});
  const lng = latlng.lng;
  const lat = latlng.lat;
  const pad = 0.0008;
  const bbox = [lng - pad, lat - pad, lng + pad, lat + pad];
  let pack = null;
  try { pack = await planLotsIn(bbox, { includeHidden: true, at: [lng, lat] }); } catch { /* */ }
  const lots = [];
  const seen = new Set();
  (state.landParcels || []).forEach(lot => pushLot(lots, seen, lot));
  (state.projectInfraLots || []).forEach(lot => {
    if (lot && lot.phase === 'QH') pushLot(lots, seen, { ...lot, kind: 'INFRA' });
  });
  (pack?.projects || []).forEach(p => (p.lots || []).forEach(lot => pushLot(lots, seen, lot)));
  (pack?.wardLots || []).forEach(lot => pushLot(lots, seen, lot));
  return rows.map(row => {
    if (row.kind !== 'dxf') return row;
    const levelMap = { qhpk: 'QHPK', qhct: 'QHCT', qhc10: 'QHC' };
    const level = levelMap[row.id];
    if (!level) return row;
    const all = allLotsOfLevelAt(lots, lng, lat, level);
    const plans = uniquePlansFromLots(all);
    return plans.length >= 2 ? { ...row, plans } : row;
  });
}

/** Các cấp có lô tại điểm, từ QH756 tới QHCT 1/500. Cấp không có lô bị bỏ. */
export function planLevelsAt(latlng) {
  if (!latlng) return Promise.resolve([]);
  const rev = lotsRevision();
  const key = `${latlng.lat.toFixed(5)},${latlng.lng.toFixed(5)}|${rev}`;
  if (levelTask && levelTask.key === key) return levelTask.task;
  let task;
  task = collectPlanLevels(latlng).then(out => {
    if (out.incomplete || lotsRevision() !== rev) {
      if (levelTask && levelTask.task === task) levelTask = null;
    }
    return out.rows;
  }).catch(err => {
    if (levelTask && levelTask.task === task) levelTask = null;
    throw err;
  });
  levelTask = { key, task };
  return task;
}

/** Chuyển sang B. Quy hoạch, mở panel lớp, bật chế độ xem QH (giữ khung nhìn). Không xổ droplist A–F. */
function goPlanAxis() {
  const mag = document.getElementById('layerMagMenu');
  if (mag) mag.hidden = true;
  document.dispatchEvent(new CustomEvent('qh:axis-tab', {
    detail: { id: 'quyhoach', openPanel: true, keepCamera: true }
  }));
  if (mag) mag.hidden = true;
  if (!isSplitOn() && getViewMode() !== 'QH') setViewMode('QH');
}

function planRowGeom(row) {
  if (!row) return null;
  if (row.kind === 'dxf') return row.lot?.geometry || null;
  return row.feature?.geometry || null;
}

const isMlEngine = () => window.__qhMapEngine === 'maplibre';

/** MapLibre: chọn feature lô tại điểm qua lots/index.js API (tránh Leaflet popup thất bại). */
function showPlanRowMl(row, latlng) {
  const lots = window.__maplibreLots;
  const mapRef = window.__maplibreProto?.map || window.__maplibreContext?.map;
  if (!lots?.api?.selectFeature || !mapRef?.queryRenderedFeatures) return false;
  try {
    const pt = mapRef.project([latlng.lng, latlng.lat]);
    const layerIds = (typeof lots.layerIds === 'function' ? lots.layerIds() : []);
    if (!layerIds.length) return false;
    const feats = mapRef.queryRenderedFeatures(pt, { layers: layerIds });
    if (!feats.length) return false;
    const best = feats[0];
    lots.api.selectFeature(best);
    return true;
  } catch { return false; }
}

function showPlanRow(row, latlng, targetMap, opts = {}) {
  // MapLibre: sử dụng lots API để hiện thẻ lô — không dùng Leaflet popup trên facade.
  if (isMlEngine() && row.kind !== 'static' && showPlanRowMl(row, latlng)) return;
  // Menu chuột phải: hiện dòng đồ án trên thẻ lô và đồng bộ brief (syncFocusedProjectToLot).
  if (row.kind === 'dxf') openLotPopup(row.lot, targetMap, latlng);
  else if (row.kind === 'static') showQhctLot(targetMap, row.feature, latlng);
  else showQhcFeature(row.id === 'qhc25' ? '25' : '10', row.feature, latlng, targetMap);
}

/**
 * Mở thẻ lô tại điểm. levelId bỏ trống thì lấy cấp chi tiết nhất còn lô.
 * Chuyển trục B, bật đúng cấp, mở brief đồ án giao vùng, rồi thẻ lô.
 * levelId `qh756`: bật QH756 và mở lô mã tỉnh tại điểm (nếu có).
 * opts.fromContextMenu: gọi từ menu chuột phải — không thu panel trái (không mở bảng Thông tin đồ án).
 */
export async function openPlanAt(latlng, targetMap, levelId, opts = {}) {
  if (!targetMap || !latlng) return false;
  let list = [];
  try { list = await planLevelsAt(latlng); }
  catch (err) {
    console.warn('Không lấy được lô đất quy hoạch:', err);
  }
  const row = levelId ? list.find(x => x.id === levelId) : list[list.length - 1];
  if (!row) {
    showToast(levelId === 'qh756'
      ? 'Không có lô QH756 tại vị trí này.'
      : 'Không có lô đất quy hoạch tại vị trí này.', 'info');
    return false;
  }
  if (row.id === 'qh756') {
    goPlanAxis();
    setLevel('qh756', { keepView: true });
    const lot = row.lot || await qh756LotAt(latlng);
    if (!lot) {
      showToast('Không có lô QH756 tại vị trí này.', 'info');
      return false;
    }
    openLotPopup(lot, targetMap, latlng);
    return true;
  }
  goPlanAxis();
  applyInspectLevel(row.id, latlng, planRowGeom(row), opts);
  showPlanRow(row, latlng, targetMap, opts);
  return true;
}

/** Cùng lối với bấm thửa: mở bảng thửa (hoặc popup) tại điểm, kể cả khi lớp đang tắt.
 *  revealPlan (menu chuột phải): sang B. Quy hoạch (không xổ mag A–F), cấp chi tiết nhất, hiện lô đồ án giao thửa (không chỉ ranh), thẻ thửa — không brief đồ án. */
export function openParcelAt(latlng, targetMap, opts = {}) {
  return openParcel(latlng, targetMap, opts);
}

/** MapLibre: đưa thẻ thửa #cadParcelCard vào #planInfoSlot (panel trái), xếp dưới thẻ lô. */
function placeParcelCardInLeftPanelMl(el) {
  if (!el || !isMlEngine()) return;
  const slot = document.getElementById('planInfoSlot');
  if (!slot) return;
  goPlanAxis();
  const pane = document.getElementById('layerPaneQuyHoach');
  if (pane) pane.hidden = false;
  // Panel trái đang thu: mở ra để thấy thẻ (như resolvePanelParent của thẻ lô).
  document.body.classList.remove('panel-collapsed', 'right-collapsed');
  if (el.parentElement !== slot) slot.appendChild(el);
  const lot = document.getElementById('maplibreLotsPanel');
  if (lot && lot.parentElement === slot && slot.firstElementChild !== lot) slot.insertBefore(lot, slot.firstElementChild);
  slot.hidden = false;
  document.body.classList.add('plan-info-open');
  try { document.dispatchEvent(new CustomEvent('qh-plan-info')); } catch { /* */ }
}

/** MapLibre: đóng riêng thẻ thửa — giữ thẻ lô / ĐCCB nếu đang mở. */
function releaseParcelCardSlotMl(card) {
  if (!isMlEngine()) return;
  const slot = document.getElementById('planInfoSlot');
  if (!slot) return;
  const lotOpen = !!slot.querySelector('#maplibreLotsPanel.is-open, .maplibre-lots-host.is-open');
  const adjOpen = !!slot.querySelector('#adjDccbCard');
  if (lotOpen || adjOpen) {
    slot.hidden = false;
    document.body.classList.add('plan-info-open');
    return;
  }
  if (card && card.parentElement === slot) (document.getElementById('mapArea') || document.body).appendChild(card);
  slot.hidden = true;
  document.body.classList.remove('plan-info-open');
}

async function openParcel(latlng, targetMap, opts = {}) {
  const seq = ++clickSeq;
  let found;
  try {
    [found] = await Promise.all([parcelAt(latlng), loadXaList().catch(() => null)]);
  } catch (err) {
    if (seq === clickSeq) showToast(`Chưa tải được dữ liệu thửa đất: ${err.message}`, 'error');
    return null;
  }
  if (seq !== clickSeq) return false;
  if (!found) {
    if (cardState) closeParcel();
    return false;
  }
  let planTab = isPlanLevel(getLevel()) ? getLevel() : '';
  if (opts.revealPlan) {
    goPlanAxis();
    let levels = [];
    try { levels = await planLevelsAt(latlng); } catch { levels = []; }
    if (seq !== clickSeq) return false;
    // Cấp chi tiết nhất còn lô tại điểm (QHCT → … → QHC 1/25.000).
    planTab = levels[levels.length - 1]?.id || planTab || 'qhpk';
    if (isPlanLevel(planTab)) setLevel(planTab, { keepView: true });
    const mag = document.getElementById('layerMagMenu');
    if (mag) mag.hidden = true;
  }
  document.dispatchEvent(new CustomEvent('qh-dock-card', { detail: 'cadastre' }));
  closeDocked();
  const props = found.hit.props;
  // MapLibre: mọi luồng (chuột phải, nhấn giữ, tìm thửa, menu) dùng thẻ #cadParcelCard trong panel trái,
  // không bao giờ mở popup nổi trên bản đồ.
  const planning = isMlEngine() || !!opts.revealPlan || isPlanLevel(getLevel());
  closeParcel();
  const mySeq = clickSeq;
  const shapeP = parcelShape(found.hit, DATA_ZOOM, found.x, found.y);
  const tip = parcelTipParts(props, latlng);
  const tipHtml = parcelTipHtml(props, latlng);
  if (planning) {
    const el = ensureCard();
    const tab = isPlanLevel(planTab) ? planTab : (isPlanLevel(getLevel()) ? getLevel() : 'qhpk');
    cardState = {
      kind: 'parcel', tab, cache: new Map(), recorded: Number(props.a), geom: null,
      map: targetMap, bounds: null, landKey: null,
      lat: latlng.lat, lng: latlng.lng,
      title: tip.line1, tipHtml
    };
    el.setAttribute('aria-label', 'Thông tin thửa đất');
    el.innerHTML = cardHtml(props, latlng);
    el.hidden = false;
    placeParcelCardInLeftPanelMl(el);
    mountAssign(el, props, latlng, shapeP);
    // Gắn nút mật độ ngay khi mở bảng; geometry cập nhật khi shapeP xong.
    mountCadTools(el, { lat: latlng.lat, lng: latlng.lng, title: cardState.title, geomTask: shapeP });
    const shape = await shapeP;
    if (mySeq !== clickSeq || !cardState) return true;
    cardState.geom = shape.geometry;
    if (el._qhLotBuildup) el._qhLotBuildup.geometry = shape.geometry;
    drawHighlight(shape, targetMap, tipHtml);
    showTab(cardState.tab);
    return true;
  }
  // Nội dung là phần tử DOM: popup.update() của Leaflet dựng lại nội dung dạng chuỗi và làm mất sự kiện nút
  const content = document.createElement('div');
  content.innerHTML = parcelHtml(props, latlng);
  // Leaflet 1.9 không chặn click trong popup mà dò cha của target lúc click tới bản đồ; nút tự thay nội dung
  // (target bị gỡ khỏi DOM) làm click lọt xuống: đóng popup và mở lại thửa ngay dưới nút
  L.DomEvent.on(content, 'click', L.DomEvent.stopPropagation);
  const own = L.popup({ maxWidth: 320, minWidth: 260, className: 'land-lot-popup cadastre-popup', autoPanPaddingTopLeft: [40, 90], autoPanPaddingBottomRight: [40, 20] })
    .setLatLng(latlng).setContent(content);
  popup = own;
  own.on('remove', () => { if (popup === own) { popup = null; clearHighlight(); clearParcelPies(); } });
  own.openOn(targetMap);
  content.querySelector('.cad-plan-btn')?.addEventListener('click', (e) => showParcelPlan(own, content, e.currentTarget, shapeP, props));
  mountAssign(content, props, latlng, shapeP);
  const shape = await shapeP;
  if (mySeq !== clickSeq || popup !== own) return true;
  drawHighlight(shape, targetMap, tipHtml);
  return true;
}

// Popup tự rộng ra khi có bảng kết quả, giữ nguyên phần thông tin thửa phía trên. Lỗi thì trả nút để bấm lại
async function fillPlan(own, btn, box, busy, task) {
  if (!box || btn.disabled) return;
  const idle = btn.innerHTML;
  btn.disabled = true;
  btn.innerHTML = `${ico('area')}${busy}`;
  try {
    const html = await task();
    if (popup !== own) return;
    btn.remove();
    clearParcelPies();
    box.innerHTML = html;
  } catch (err) {
    console.warn('Tra quy hoạch thửa lỗi:', err);
    if (popup !== own) return;
    btn.disabled = false;
    btn.innerHTML = idle;
    box.innerHTML = `<div class="sug-card ineligible">Không phân tích được: ${escapeHtml(err.message || String(err))}</div>`;
  }
  own.options.maxWidth = 380;
  own.update();
  if (popup === own) mountParcelPies(box);
}

const QHPK_BUSY = 'Đang tải lô quy hoạch các đồ án quanh thửa…';

// Droplist Hệ thống đô thị: một nút đối chiếu đồ án đã nạp (các lớp quy hoạch dùng bảng 5 trang)
function showParcelPlan(own, content, btn, shapeP, props) {
  const box = content.querySelector('.cad-plan');
  const recorded = Number(props.a);
  return fillPlan(own, btn, box, QHPK_BUSY, async () => parcelPlanHtml(await analyzeParcelPlan((await shapeP).geometry), recorded));
}

/** Chuột trái không chọn thửa. Giữ export để không gãy import cũ; luôn false. */
export function cadastreClick() {
  return false;
}

// Lớp thửa không bắt chuột (nổi trên hatch nhưng click xuyên xuống). Popup lô, công trình, marker giữ nguyên; click nền mới mở thửa.
function onPopupOpen(e) {
  const cls = e.popup.options.className || '';
  if (e.popup === popup || /\bcadastre-popup\b/.test(cls)) return;
  foreignAt = performance.now();
}

function loadXaList() {
  if (!xaList) {
    xaList = trackWork('Thửa đất địa chính', ensureReady()
      .then(({ info }) => fetch(`${info.indexBase}xa.json`))
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((list) => {
        list.forEach((x) => xaByCode.set(String(x.maxa), x));
        return list;
      }));
    xaList.catch(() => { xaList = null; });
  }
  return xaList;
}

function loadIndex(maxa) {
  let p = indexes.get(maxa);
  if (!p) {
    p = ensureReady()
      .then(({ info }) => fetch(`${info.indexBase}${encodeURIComponent(maxa)}.json`))
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))));
    p.catch(() => indexes.delete(maxa));
    indexes.set(maxa, p);
    while (indexes.size > INDEX_CACHE) indexes.delete(indexes.keys().next().value);
  }
  return p;
}

function fillXaSelect(list) {
  const sel = $('cadastreXa');
  if (!sel || sel.options.length > 1) return;
  const byHuyen = new Map();
  list.forEach((x) => {
    const h = x.tenhuyen || 'Chưa rõ huyện';
    if (!byHuyen.has(h)) byHuyen.set(h, []);
    byHuyen.get(h).push(x);
  });
  byHuyen.forEach((xs, h) => {
    const og = document.createElement('optgroup');
    og.label = h;
    xs.forEach((x) => {
      const opt = document.createElement('option');
      opt.value = x.maxa;
      opt.textContent = `${x.tenxa === 'Chua ro xa' ? `Mã ${x.maxa} (chưa rõ tên)` : x.tenxa} · ${fmtNum(x.n)} thửa`;
      og.appendChild(opt);
    });
    sel.appendChild(og);
  });
}

const sameNo = (a, b) => {
  const x = String(a ?? '').trim().toLowerCase();
  const y = String(b ?? '').trim().toLowerCase();
  return x === y || (/^\d+$/.test(x) && /^\d+$/.test(y) && Number(x) === Number(y));
};

function flyAndOpen(lat, lng) {
  if (isMlEngine()) {
    const gl = window.__maplibreProto?.map || window.__maplibreContext?.map;
    const facade = window.__maplibreContext?.facade || (gl ? { _maplibre: gl } : null);
    let opened = false;
    const open = () => { if (opened) return; opened = true; openParcel({ lat, lng }, facade); };
    if (gl?.flyTo) {
      try { gl.once('moveend', open); } catch { /* */ }
      try { gl.flyTo({ center: [lng, lat], zoom: Math.max(gl.getZoom() || 0, 19), duration: 800 }); } catch { open(); }
      setTimeout(open, 1400);
    } else open();
    return;
  }
  const m = activeMap();
  const target = L.latLng(lat, lng);
  m.once('moveend', () => openParcel(target, m));
  m.flyTo(target, Math.max(m.getZoom(), 19), { duration: 0.8 });
}

async function findParcel() {
  const maxa = $('cadastreXa')?.value;
  const to = $('cadastreTo')?.value.trim();
  const thua = $('cadastreThua')?.value.trim();
  if (!maxa) return setStatus('Chọn xã/phường (địa giới cũ) trước.');
  const xa = xaByCode.get(maxa);
  if (!to && !thua) {
    if (xa && xa.bbox) activeMap().fitBounds([[xa.bbox[1], xa.bbox[0]], [xa.bbox[3], xa.bbox[2]]]);
    return setStatus(`${escapeHtml(xa ? xa.tenxa : maxa)}: nhập số tờ và số thửa để tìm.`);
  }
  setStatus('Đang tìm...');
  let idx;
  try {
    idx = await loadIndex(maxa);
  } catch (err) {
    return setStatus(`Chưa tải được chỉ mục: ${escapeHtml(err.message)}`);
  }
  const rows = idx.rows || [];
  const hit = rows.find((r) => sameNo(r[0], to) && sameNo(r[1], thua));
  if (!hit) {
    const onSheet = rows.filter((r) => sameNo(r[0], to)).length;
    return setStatus(onSheet
      ? `Tờ ${escapeHtml(to)} có ${fmtNum(onSheet)} thửa nhưng không có thửa ${escapeHtml(thua)}.`
      : `Không có tờ ${escapeHtml(to)} trong ${escapeHtml(xa ? xa.tenxa : maxa)}.`);
  }
  setStatus(`Tờ ${escapeHtml(hit[0])}, thửa ${escapeHtml(hit[1])}${hit[4] ? ` · ${fmtNum(hit[4])} m²` : ''}${hit[5] ? ` · ${escapeHtml(hit[5])}` : ''}`);
  flyAndOpen(hit[3], hit[2]);
}

export function setCadastreVisible(on) {
  visible = !!on;
  const box = $('cadastreBox');
  if (box) box.style.display = visible ? '' : 'none';
  const opBox = $('cadastreOpBox');
  if (opBox) opBox.style.display = visible ? '' : 'none';
  if (!map) return;
  if (visible) {
    if (!leftLayer) leftLayer = makeLayer(map, true);
    // Leaflet planMap hoặc MapLibre planMapGl (qua splitPair rightMap không dùng ở đây).
    const right = planMap;
    if (right && !rightLayer) rightLayer = makeLayer(right, false);
    loadXaList().then(fillXaSelect).catch((err) => setStatus(`Chưa tải được danh mục xã: ${escapeHtml(err.message)}`));
  } else {
    closeParcel();
    leftLayer?.remove(); leftLayer = null;
    rightLayer?.remove(); rightLayer = null;
  }
  updateHint();
}

/** Khi vừa bật chia đôi mà giải thửa đã ON — gắn lớp lên bản đồ phải. */
function syncCadastreOnSplit() {
  if (!visible || !map) return;
  if (!leftLayer) leftLayer = makeLayer(map, true);
  if (planMap && !rightLayer) rightLayer = makeLayer(planMap, false);
}

let mlSearchBound = false;
/**
 * MapLibre boot không chạy initCadastreLayer (không có bản đồ Leaflet) → gắn riêng ô tìm thửa
 * (xã / tờ / thửa), đồng bộ tab theo cấp, Esc đóng riêng thẻ thửa.
 */
export function initCadastreSearchMl() {
  if (mlSearchBound) return;
  mlSearchBound = true;
  loadXaList().then(fillXaSelect).catch((err) => setStatus('Chưa tải được danh mục xã: ' + escapeHtml(err.message)));
  $('btnCadastreFind')?.addEventListener('click', findParcel);
  ['cadastreTo', 'cadastreThua'].forEach((id) => $(id)?.addEventListener('keydown', (e) => { if (e.key === 'Enter') findParcel(); }));
  document.addEventListener(LEVEL_EVENT, (e) => {
    if (inspectLevelSyncing()) return;
    if (cardState && isPlanLevel(e.detail?.level)) showTab(e.detail.level, { syncMap: false });
  });
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !cardState) return;
    const tag = document.activeElement?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    closeParcel();
  });
}

export function initCadastreLayer() {
  if (!map) return;
  refreshWardClip();
  map.on('zoomend', updateHint);
  document.addEventListener('qh:ward-select', applyWardClip);
  window.addEventListener(WARD_BOUNDS_EVENT, applyWardClip);
  document.addEventListener(LEVEL_EVENT, (e) => {
    if (inspectLevelSyncing()) return;
    if (cardState && isPlanLevel(e.detail?.level)) showTab(e.detail.level, { syncMap: false });
  });
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !cardState) return;
    const tag = document.activeElement?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    closeParcel();
  });
  [map, planMap].forEach((m) => {
    m?.on('popupopen', onPopupOpen);
  });
  document.addEventListener('qh-dock-card', (e) => { if (e.detail !== 'cadastre' && cardState) closeParcel(); });
  $('chk_cadastre')?.addEventListener('change', (e) => setCadastreVisible(e.target.checked));
  $('cadastreOpacity')?.addEventListener('input', (e) => {
    const v = Number(e.target.value) / 100;
    leftLayer?.setOpacity(v);
    rightLayer?.setOpacity(v);
  });
  $('btnCadastreFind')?.addEventListener('click', findParcel);
  ['cadastreTo', 'cadastreThua'].forEach((id) => $(id)?.addEventListener('keydown', (e) => { if (e.key === 'Enter') findParcel(); }));
  document.addEventListener('qh:view-change', (e) => {
    if (e.detail?.split) syncCadastreOnSplit();
  });
}
