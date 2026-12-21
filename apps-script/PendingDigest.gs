// =========================================================================
// PENDING DIGEST — email tổng hợp hồ sơ chờ phê duyệt, 8:00 sáng hằng ngày (giờ VN)
//
// Quét 5 nguồn hồ sơ / dữ liệu đang chờ duyệt:
//   1. Sheet tab ChoDuyet (TrangThai = cho_duyet): chỉ tiêu, kiến trúc, bản vẽ, văn bản, quy chế, dự án, ĐCCB sổ tay...
//   2. GCS pending/cad/index.json: file DXF / KML / GeoJSON người dùng gửi chờ duyệt.
//   3. Sheet các tab hạ tầng (21 tab VALID_PREFIXES): điểm TrangThai = FALSE (đề xuất điểm, điểm OSM chờ duyệt...).
//   4. GCS projects/decision-proposals.json: PDF quyết định (+ văn bản kèm) chờ duyệt, khóa theo tên đồ án.
//   5. GCS projects/adjustments.json: hồ sơ điều chỉnh cục bộ có status = pending.
//
// Nếu có mục MỚI chưa từng báo → gửi 1 email tổng hợp tới NOTIFY_EMAIL. Không có gì mới → im lặng.
// Danh sách ID đã báo lưu trong Script Properties (PENDING_DIGEST_SEEN_JSON, tự tách nhiều phần khi dài).
//
// Cài đặt (1 lần, trên Chrome):
//   - appsscript.json có scope https://www.googleapis.com/auth/script.send_mail
//   - Chạy testDailyPendingDigestSendNow() → cấp quyền gửi email → nhận email [TEST]
//   - Chạy setupDailyPendingDigestTrigger() → tạo trigger 8:00 hằng ngày
// Tùy chọn: Script Property NOTIFY_EMAIL để đổi địa chỉ nhận.
// =========================================================================

var PD_TZ = 'Asia/Ho_Chi_Minh';
var PD_HANDLER = 'sendDailyPendingDigest';
var PD_SEEN_KEY = 'PENDING_DIGEST_SEEN_JSON';
var PD_EMAIL_KEY = 'NOTIFY_EMAIL';
var PD_DEFAULT_EMAIL = 'donghoangsxd@gmail.com';
var PD_WEB_URL = 'https://qh-hue.donghoangsxd.workers.dev';
var PD_BUCKET_FALLBACK = 'hue-infra-data-us';
var PD_PROP_CHUNK = 8000; // giới hạn 9 KB mỗi giá trị Script Property
var PD_MAX_ROWS_PER_GROUP = 40;
var PD_CHO_DUYET_SHEET = 'ChoDuyet';

var PD_SOURCES = [
  { key: 'cd', label: 'Hồ sơ cán bộ / người dùng gửi (tab ChoDuyet)' },
  { key: 'cad', label: 'File DXF / KML / GeoJSON chờ duyệt' },
  { key: 'pt', label: 'Điểm công trình chờ duyệt (TrangThai = FALSE)' },
  { key: 'qd', label: 'PDF quyết định chờ duyệt' },
  { key: 'dc', label: 'Hồ sơ điều chỉnh cục bộ chờ duyệt' }
];

var PD_KIND_LABELS = {
  'chi-tieu': 'Chỉ tiêu đô thị',
  'kien-truc': 'Công trình kiến trúc',
  'su-dung-dat': 'Sử dụng đất quy hoạch',
  'hien-trang': 'Sử dụng đất hiện trạng',
  'ranh-gioi': 'Ranh giới',
  'ban-ve': 'Bản vẽ hạ tầng',
  'van-ban': 'Văn bản PDF',
  'quy-che': 'Quy chế kiến trúc',
  'du-an': 'Dự án đầu tư',
  'so-tay-dccb': 'ĐCCB sổ tay (text)'
};

var PD_DOC_LABELS = { 'quy-dinh': 'Quy định quản lý', 'thuyet-minh': 'Thuyết minh' };

// Tab hạ tầng: dùng VALID_PREFIXES của Code.gs nếu có, nếu không dùng danh sách dự phòng.
var PD_INFRA_PREFIXES_FALLBACK = ['1-CV', '2-BDX', '3-MN', '4-TH', '5-THCS', '6-THPT', '7-YT', '8-VH', '9-TM', '10-PCCC', '11-NT',
  '12-CSD', '13-BUS', '14-NOXH', '15-GT', '16-CN', '17-CD', '18-SM', '19-XL', '20-CTR', '21-TT'];

// ---------------------------------------------------------------- Tiện ích

function pdStr_(v) {
  return String(v === null || v === undefined ? '' : v).replace(/^\s+|\s+$/g, '');
}

function pdCut_(v, max) {
  var s = pdStr_(v).replace(/\s+/g, ' ');
  return s.length > max ? s.slice(0, max - 1) + '…' : s;
}

function pdEsc_(v) {
  return pdStr_(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function pdPad2_(n) {
  return (n < 10 ? '0' : '') + n;
}

// Date → dd/MM/yyyy HH:mm; số epoch ms → như Date; chuỗi giữ nguyên (đã là dd/MM/yyyy HH:mm:ss).
function pdTime_(v) {
  if (v === null || v === undefined || v === '') return '';
  if (Object.prototype.toString.call(v) === '[object Date]') {
    return isNaN(v.getTime()) ? '' : Utilities.formatDate(v, PD_TZ, 'dd/MM/yyyy HH:mm');
  }
  if (typeof v === 'number' && isFinite(v) && v > 0) return Utilities.formatDate(new Date(v), PD_TZ, 'dd/MM/yyyy HH:mm');
  var s = pdStr_(v);
  if (/^\d{12,}$/.test(s)) return Utilities.formatDate(new Date(Number(s)), PD_TZ, 'dd/MM/yyyy HH:mm');
  var iso = s.match(/^(\d{4})-(\d{2})-(\d{2})T/);
  if (iso) {
    var d = new Date(s);
    if (!isNaN(d.getTime())) return Utilities.formatDate(d, PD_TZ, 'dd/MM/yyyy HH:mm');
  }
  return s.replace(/(\d{1,2}:\d{2}):\d{2}$/, '$1');
}

function pdToday_() {
  return Utilities.formatDate(new Date(), PD_TZ, 'dd/MM/yyyy');
}

function pdProps_() {
  return PropertiesService.getScriptProperties();
}

function pdRecipient_() {
  var v = '';
  try { v = pdStr_(pdProps_().getProperty(PD_EMAIL_KEY)); } catch (e) { v = ''; }
  return v || PD_DEFAULT_EMAIL;
}

function pdBucket_() {
  try {
    if (typeof BUCKET_NAME === 'string' && BUCKET_NAME) return BUCKET_NAME;
  } catch (e) { /* Code.gs cũ không có hằng này */ }
  return PD_BUCKET_FALLBACK;
}

// Đọc JSON trên bucket. 404 → null (chưa có file = hàng chờ rỗng). Lỗi khác → throw.
function pdReadGcsJson_(objectName) {
  var url = 'https://storage.googleapis.com/storage/v1/b/' + pdBucket_() + '/o/' + encodeURIComponent(objectName) + '?alt=media';
  var res = UrlFetchApp.fetch(url, {
    headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() },
    muteHttpExceptions: true
  });
  var code = res.getResponseCode();
  if (code === 404) return null;
  if (code !== 200) throw new Error('Không đọc được ' + objectName + ' (HTTP ' + code + ')');
  var text = res.getContentText();
  if (!pdStr_(text)) return null;
  return JSON.parse(text);
}

function pdHeaderIndex_(headerRow, names) {
  var norm = headerRow.map(function(h) { return pdStr_(h).toLowerCase().replace(/\s+/g, ''); });
  for (var i = 0; i < names.length; i++) {
    var at = norm.indexOf(names[i]);
    if (at >= 0) return at;
  }
  return -1;
}

function pdItem_(o) {
  return {
    key: o.key,
    source: o.source,
    title: pdCut_(o.title, 160) || '(không tên)',
    kind: pdCut_(o.kind, 80),
    sender: pdCut_(o.sender, 120),
    summary: pdCut_(o.summary, 200),
    time: pdTime_(o.time),
    sortAt: o.sortAt || 0
  };
}

// ---------------------------------------------------------------- 5 nguồn

// 1. Tab ChoDuyet: Id, Email, HoTen, DonVi, Loai, DoAn, TrangThai, ThoiGian, LyDo, Gcs, TomTat
function pdScanChoDuyet_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName(PD_CHO_DUYET_SHEET);
  if (!sheet || sheet.getLastRow() < 2) return [];
  var data = sheet.getDataRange().getValues();
  var h = data[0];
  var c = {
    id: pdHeaderIndex_(h, ['id']),
    email: pdHeaderIndex_(h, ['email']),
    name: pdHeaderIndex_(h, ['hoten']),
    unit: pdHeaderIndex_(h, ['donvi']),
    kind: pdHeaderIndex_(h, ['loai']),
    plan: pdHeaderIndex_(h, ['doan']),
    status: pdHeaderIndex_(h, ['trangthai']),
    time: pdHeaderIndex_(h, ['thoigian']),
    summary: pdHeaderIndex_(h, ['tomtat'])
  };
  if (c.id < 0 || c.status < 0) throw new Error('Tab ChoDuyet thiếu cột Id / TrangThai');
  var out = [];
  for (var r = 1; r < data.length; r++) {
    var row = data[r];
    var id = pdStr_(row[c.id]);
    if (!id || pdStr_(row[c.status]).toLowerCase() !== 'cho_duyet') continue;
    var kind = c.kind >= 0 ? pdStr_(row[c.kind]) : '';
    var who = [];
    if (c.name >= 0 && pdStr_(row[c.name])) who.push(pdStr_(row[c.name]));
    if (c.email >= 0 && pdStr_(row[c.email])) who.push(pdStr_(row[c.email]));
    if (c.unit >= 0 && pdStr_(row[c.unit])) who.push(pdStr_(row[c.unit]));
    var plan = c.plan >= 0 ? pdStr_(row[c.plan]) : '';
    var summary = c.summary >= 0 ? pdStr_(row[c.summary]) : '';
    out.push(pdItem_({
      key: 'cd:' + id,
      source: 'cd',
      title: plan || summary,
      kind: PD_KIND_LABELS[kind] || kind,
      sender: who.join(' · '),
      summary: summary && summary !== plan ? summary : '',
      time: c.time >= 0 ? row[c.time] : ''
    }));
  }
  return out;
}

// 2. pending/cad/index.json: { v, saved, items: [{ id, ext, fileName, phase, sender, note, summary:{parcels,...}, size, at, kind, replaces }] }
function pdScanCadPending_() {
  var data;
  if (typeof readPendingCadIndex === 'function') {
    data = readPendingCadIndex();
  } else {
    data = pdReadGcsJson_('pending/cad/index.json');
  }
  var items = data && Array.isArray(data.items) ? data.items : [];
  var out = [];
  items.forEach(function(it) {
    if (!it || !it.id) return;
    var bits = [];
    if (it.note) bits.push(pdStr_(it.note));
    var s = it.summary && typeof it.summary === 'object' ? it.summary : null;
    if (s && Number(s.parcels) > 0) bits.push(Number(s.parcels) + ' đối tượng');
    if (it.kind === 'review' && it.replaces) bits.push('rà soát thay cho ' + pdStr_(it.replaces));
    out.push(pdItem_({
      key: 'cad:' + pdStr_(it.id),
      source: 'cad',
      title: it.fileName || ('hoso.' + pdStr_(it.ext)),
      kind: pdStr_(it.ext).toUpperCase() + (it.phase ? ' · ' + (it.phase === 'QH' ? 'Quy hoạch' : 'Hiện trạng') : ''),
      sender: it.sender,
      summary: bits.join(' · '),
      time: it.at,
      sortAt: Number(it.at) || 0
    }));
  });
  return out;
}

function pdInfraPrefixes_() {
  try {
    if (typeof VALID_PREFIXES !== 'undefined' && Array.isArray(VALID_PREFIXES) && VALID_PREFIXES.length) return VALID_PREFIXES;
  } catch (e) { /* dùng dự phòng */ }
  return PD_INFRA_PREFIXES_FALLBACK;
}

function pdIsPendingStatus_(v) {
  if (v === false) return true;
  var s = pdStr_(v).toUpperCase();
  return s === 'FALSE' || s === '0';
}

function pdPointOrigin_(note) {
  var n = pdStr_(note);
  if (/từ GEE/i.test(n)) return 'Đề xuất từ webapp';
  if (/OSM:(node|way|relation)\/\d+/.test(n) || /OpenStreetMap/i.test(n)) return 'Nhập từ OSM (Admin)';
  if (/THUA:\d+\//.test(n)) return 'Gán từ thửa địa chính';
  return '';
}

// 3. Các tab hạ tầng: ID_DoiTuong, Ten_CongTrinh, Ten_XaPhuong, TrangThai, ThoiGianCapNhat, Note, Ten_QH
function pdScanPendingPoints_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var prefixes = pdInfraPrefixes_();
  var sheets = ss.getSheets();
  var out = [];
  var seen = {};
  var errors = [];
  var used = {};
  prefixes.forEach(function(prefix) {
    var sheet = null;
    for (var s = 0; s < sheets.length; s++) {
      var sheetName = pdStr_(sheets[s].getName());
      if (sheetName.indexOf(prefix) !== 0) continue;
      if (typeof isNoxhSheetName === 'function' && isNoxhSheetName(sheetName)) continue;
      sheet = sheets[s];
      break;
    }
    if (!sheet || sheet.getLastRow() < 2 || used[sheet.getName()]) return;
    used[sheet.getName()] = true;
    try {
      var data = sheet.getDataRange().getValues();
      var h = data[0];
      var c = {
        id: pdHeaderIndex_(h, ['id_doituong']),
        name: pdHeaderIndex_(h, ['ten_congtrinh']),
        ward: pdHeaderIndex_(h, ['ten_xaphuong']),
        plan: pdHeaderIndex_(h, ['ten_qh']),
        status: pdHeaderIndex_(h, ['trangthai']),
        time: pdHeaderIndex_(h, ['thoigiancapnhat']),
        note: pdHeaderIndex_(h, ['note', 'ghichu'])
      };
      if (c.status < 0) return; // tab không có cột TrangThai thì bỏ qua
      for (var r = 1; r < data.length; r++) {
        var row = data[r];
        if (!pdIsPendingStatus_(row[c.status])) continue;
        var id = c.id >= 0 ? pdStr_(row[c.id]) : '';
        var name = c.name >= 0 ? pdStr_(row[c.name]) : '';
        if (!id && !name) continue;
        var key = 'pt:' + prefix + ':' + (id || ('r' + (r + 1) + ':' + name));
        if (seen[key]) continue;
        seen[key] = true;
        var note = c.note >= 0 ? pdStr_(row[c.note]) : '';
        var origin = pdPointOrigin_(note);
        var bits = [];
        if (c.ward >= 0 && pdStr_(row[c.ward])) bits.push(pdStr_(row[c.ward]));
        if (c.plan >= 0 && pdStr_(row[c.plan])) bits.push(pdStr_(row[c.plan]));
        if (note) bits.push(note.replace(/\s+/g, ' '));
        out.push(pdItem_({
          key: key,
          source: 'pt',
          title: (id ? id + ' — ' : '') + (name || '(không tên)'),
          kind: sheet.getName() + (origin ? ' · ' + origin : ''),
          sender: '',
          summary: bits.join(' · '),
          time: c.time >= 0 ? row[c.time] : ''
        }));
      }
    } catch (err) {
      errors.push(sheet.getName() + ': ' + (err && err.message ? err.message : err));
    }
  });
  if (errors.length) throw new Error(errors.join('; '));
  return out;
}

// 4. projects/decision-proposals.json: { v: 1, items: { <tên đồ án>: { slug, name, bytes, at, docs?: { 'quy-dinh'|'thuyet-minh': {...} } } } }
// Mọi mục trong file này đều đang chờ duyệt (duyệt / từ chối thì bị xóa khỏi file).
function pdScanDecisionProposals_() {
  var data = pdReadGcsJson_('projects/decision-proposals.json');
  var items = data && data.items && typeof data.items === 'object' ? data.items : {};
  var out = [];
  Object.keys(items).forEach(function(tenQH) {
    var it = items[tenQH];
    if (!it || typeof it !== 'object') return;
    var docs = ['Quyết định'];
    if (it.docs && typeof it.docs === 'object') {
      Object.keys(it.docs).forEach(function(role) { docs.push(PD_DOC_LABELS[role] || role); });
    }
    var kb = Number(it.bytes) > 0 ? Math.round(Number(it.bytes) / 1024) + ' KB' : '';
    out.push(pdItem_({
      key: 'qd:' + tenQH + ':' + (Number(it.at) || 0),
      source: 'qd',
      title: tenQH,
      kind: docs.join(' + '),
      sender: '',
      summary: [pdStr_(it.name), kb].filter(function(x) { return x; }).join(' · '),
      time: it.at,
      sortAt: Number(it.at) || 0
    }));
  });
  return out;
}

// 5. projects/adjustments.json: { v, items: [{ id, tenQH, slug, status: 'pending'|'approved', title, lots, at, stamp, sender, note, pdf, soTayMa, dccbId }] }
function pdScanAdjustments_() {
  var data = pdReadGcsJson_('projects/adjustments.json');
  var items = data && Array.isArray(data.items) ? data.items : [];
  var out = [];
  items.forEach(function(it) {
    if (!it || !it.id || pdStr_(it.status) !== 'pending') return;
    var bits = [];
    if (Number(it.lots) > 0) bits.push(Number(it.lots) + ' lô');
    if (it.pdf) bits.push('có PDF');
    if (it.note) bits.push(pdStr_(it.note));
    if (it.soTayMa) bits.push('sổ tay ' + pdStr_(it.soTayMa));
    out.push(pdItem_({
      key: 'dc:' + pdStr_(it.id),
      source: 'dc',
      title: it.tenQH || it.slug,
      kind: it.title || 'Điều chỉnh cục bộ',
      sender: it.sender,
      summary: bits.join(' · '),
      time: it.at || it.stamp,
      sortAt: Number(it.at) || 0
    }));
  });
  return out;
}

// Quét cả 5 nguồn; lỗi 1 nguồn không làm hỏng nguồn khác.
function pdScanAll_() {
  var scans = {
    cd: pdScanChoDuyet_,
    cad: pdScanCadPending_,
    pt: pdScanPendingPoints_,
    qd: pdScanDecisionProposals_,
    dc: pdScanAdjustments_
  };
  var result = { items: [], bySource: {}, errors: [], failed: {} };
  PD_SOURCES.forEach(function(src) {
    try {
      var list = scans[src.key]() || [];
      result.bySource[src.key] = list;
      list.forEach(function(it) { result.items.push(it); });
    } catch (err) {
      result.bySource[src.key] = [];
      result.failed[src.key] = true;
      var msg = src.label + ': ' + (err && err.message ? err.message : String(err));
      result.errors.push(msg);
      Logger.log('⚠ Pending digest — lỗi đọc nguồn ' + msg);
    }
  });
  return result;
}

// ---------------------------------------------------------------- Trạng thái đã báo

function pdLoadSeen_() {
  var props = pdProps_();
  var head = props.getProperty(PD_SEEN_KEY);
  if (!head) return { exists: false, keys: {} };
  var text = head;
  var m = head.match(/^@parts:(\d+)$/);
  if (m) {
    text = '';
    for (var i = 0; i < Number(m[1]); i++) text += props.getProperty(PD_SEEN_KEY + '_' + i) || '';
  }
  var keys = {};
  try {
    var arr = JSON.parse(text);
    if (Array.isArray(arr)) arr.forEach(function(k) { keys[String(k)] = true; });
  } catch (e) {
    Logger.log('⚠ Pending digest — PENDING_DIGEST_SEEN_JSON hỏng, coi như chưa báo mục nào');
    return { exists: false, keys: {} };
  }
  return { exists: true, keys: keys };
}

function pdChunkCount_(props) {
  var head = props.getProperty(PD_SEEN_KEY) || '';
  var m = head.match(/^@parts:(\d+)$/);
  return m ? Number(m[1]) : 0;
}

// Lưu danh sách khóa đã báo; dài quá 8 KB thì tách thành nhiều property.
function pdSaveSeen_(keysObj) {
  var props = pdProps_();
  var list = Object.keys(keysObj).sort();
  var text = JSON.stringify(list);
  var oldParts = pdChunkCount_(props);
  var values = {};
  var parts = 0;
  if (text.length <= PD_PROP_CHUNK) {
    values[PD_SEEN_KEY] = text;
  } else {
    var chunks = [];
    for (var i = 0; i < text.length; i += PD_PROP_CHUNK) chunks.push(text.slice(i, i + PD_PROP_CHUNK));
    parts = chunks.length;
    chunks.forEach(function(ch, idx) { values[PD_SEEN_KEY + '_' + idx] = ch; });
    values[PD_SEEN_KEY] = '@parts:' + parts;
  }
  props.setProperties(values, false);
  for (var j = parts; j < oldParts; j++) props.deleteProperty(PD_SEEN_KEY + '_' + j);
}

// Giữ lại: khóa còn đang chờ duyệt + khóa thuộc nguồn đọc lỗi (không biết còn hay không).
function pdPruneSeen_(seenKeys, scan) {
  var current = {};
  scan.items.forEach(function(it) { current[it.key] = true; });
  var next = {};
  Object.keys(seenKeys).forEach(function(k) {
    var src = k.split(':')[0];
    if (current[k] || scan.failed[src]) next[k] = true;
  });
  return next;
}

function pdSameKeys_(a, b) {
  var ka = Object.keys(a).sort();
  var kb = Object.keys(b).sort();
  return ka.length === kb.length && ka.join('\n') === kb.join('\n');
}

// ---------------------------------------------------------------- Nội dung email

function pdBuildEmail_(newItems, scan, opts) {
  opts = opts || {};
  var today = pdToday_();
  var n = newItems.length;
  var subject = (opts.test ? '[TEST] ' : '') + '[QH-Hue] Có ' + n + ' hồ sơ chờ phê duyệt mới (' + today + ')';
  var totalPending = scan.items.length;
  var groups = PD_SOURCES.map(function(src) {
    return {
      src: src,
      fresh: newItems.filter(function(it) { return it.source === src.key; }),
      pending: (scan.bySource[src.key] || []).length,
      failed: !!scan.failed[src.key]
    };
  });

  var text = [];
  var html = [];
  text.push('QH-Hue — hồ sơ chờ phê duyệt mới tính đến ' + today);
  text.push('Mới chưa báo: ' + n + ' · Tổng đang chờ duyệt: ' + totalPending);
  if (opts.test) text.push('(Email chạy thử — không đánh dấu đã báo)');
  text.push('');
  html.push('<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;color:#222;max-width:680px">');
  html.push('<h2 style="font-size:17px;margin:0 0 6px">QH-Hue — hồ sơ chờ phê duyệt mới</h2>');
  html.push('<p style="margin:0 0 10px">Tính đến ' + today + ': <b>' + n + '</b> mục mới chưa báo · tổng đang chờ duyệt: <b>' + totalPending + '</b></p>');
  if (opts.test) html.push('<p style="margin:0 0 10px;color:#b45309"><i>Email chạy thử — không đánh dấu đã báo.</i></p>');

  groups.forEach(function(g) {
    if (!g.fresh.length) return;
    var head = g.src.label + ' — ' + g.fresh.length + ' mới / ' + g.pending + ' đang chờ';
    text.push('■ ' + head);
    html.push('<h3 style="font-size:15px;margin:14px 0 6px;border-bottom:1px solid #ddd;padding-bottom:3px">' + pdEsc_(head) + '</h3>');
    html.push('<table style="border-collapse:collapse;width:100%;font-size:13px">');
    g.fresh.slice(0, PD_MAX_ROWS_PER_GROUP).forEach(function(it, i) {
      var line2 = [it.kind, it.sender ? 'Người gửi: ' + it.sender : '', it.time].filter(function(x) { return x; }).join(' · ');
      text.push((i + 1) + '. ' + it.title);
      if (line2) text.push('   ' + line2);
      if (it.summary) text.push('   ' + it.summary);
      html.push('<tr><td style="vertical-align:top;padding:5px 6px 5px 0;color:#666;width:22px">' + (i + 1) + '.</td><td style="padding:5px 0;border-bottom:1px solid #f0f0f0">');
      html.push('<div style="font-weight:bold">' + pdEsc_(it.title) + '</div>');
      if (line2) html.push('<div style="color:#555">' + pdEsc_(line2) + '</div>');
      if (it.summary) html.push('<div style="color:#777">' + pdEsc_(it.summary) + '</div>');
      html.push('</td></tr>');
    });
    if (g.fresh.length > PD_MAX_ROWS_PER_GROUP) {
      var more = '… và ' + (g.fresh.length - PD_MAX_ROWS_PER_GROUP) + ' mục khác';
      text.push(more);
      html.push('<tr><td></td><td style="padding:5px 0;color:#777">' + pdEsc_(more) + '</td></tr>');
    }
    html.push('</table>');
    text.push('');
  });

  var others = groups.filter(function(g) { return !g.fresh.length; }).map(function(g) {
    return g.src.label + ': ' + (g.failed ? 'lỗi đọc' : g.pending + ' đang chờ, không có mới');
  });
  if (others.length) {
    text.push('Các luồng khác: ' + others.join('; '));
    html.push('<p style="margin:12px 0 0;color:#666;font-size:12px">Các luồng khác: ' + pdEsc_(others.join('; ')) + '</p>');
  }
  if (scan.errors.length) {
    text.push('');
    text.push('⚠ Không đọc được một số nguồn: ' + scan.errors.join(' | '));
    html.push('<p style="margin:8px 0 0;color:#b91c1c;font-size:12px">⚠ Không đọc được một số nguồn: ' + pdEsc_(scan.errors.join(' | ')) + '</p>');
  }
  text.push('');
  text.push('Mở webapp để duyệt: ' + PD_WEB_URL);
  html.push('<p style="margin:14px 0 0"><a href="' + PD_WEB_URL + '" style="color:#1d4ed8">Mở webapp QH-Hue để duyệt</a></p>');
  html.push('</div>');
  return { subject: subject, body: text.join('\n'), htmlBody: html.join('') };
}

// ---------------------------------------------------------------- Hàm chính

// Trigger 8:00 hằng ngày gọi hàm này.
function sendDailyPendingDigest() {
  var lock = null;
  try {
    lock = LockService.getScriptLock();
    if (!lock.tryLock(30000)) {
      Logger.log('Pending digest — đang có lần chạy khác, bỏ qua');
      return { sent: false, reason: 'locked' };
    }
  } catch (e) { lock = null; }
  try {
    var scan = pdScanAll_();
    var seen = pdLoadSeen_();
    var pruned = pdPruneSeen_(seen.keys, scan);
    var newItems = scan.items.filter(function(it) { return !pruned[it.key]; });

    if (!newItems.length) {
      if (!seen.exists || !pdSameKeys_(seen.keys, pruned)) pdSaveSeen_(pruned);
      Logger.log('Pending digest — không có hồ sơ mới (' + scan.items.length + ' đang chờ' +
        (scan.errors.length ? ', lỗi: ' + scan.errors.join(' | ') : '') + ')');
      return { sent: false, fresh: 0, pending: scan.items.length, errors: scan.errors };
    }

    var mail = pdBuildEmail_(newItems, scan, {});
    var to = pdRecipient_();
    MailApp.sendEmail({ to: to, subject: mail.subject, body: mail.body, htmlBody: mail.htmlBody, name: 'QH-Hue' });

    // Chỉ đánh dấu đã báo sau khi gửi thành công.
    var next = {};
    Object.keys(pruned).forEach(function(k) { next[k] = true; });
    newItems.forEach(function(it) { next[it.key] = true; });
    pdSaveSeen_(next);
    Logger.log('Pending digest — đã gửi ' + newItems.length + ' hồ sơ mới tới ' + to);
    return { sent: true, fresh: newItems.length, pending: scan.items.length, errors: scan.errors };
  } finally {
    if (lock) { try { lock.releaseLock(); } catch (e2) { /* bỏ qua */ } }
  }
}

// Xóa trigger cũ của sendDailyPendingDigest rồi tạo 1 trigger 8:00 sáng giờ VN.
function setupDailyPendingDigestTrigger() {
  var removed = 0;
  ScriptApp.getProjectTriggers().forEach(function(t) {
    if (t.getHandlerFunction() === PD_HANDLER) {
      ScriptApp.deleteTrigger(t);
      removed++;
    }
  });
  ScriptApp.newTrigger(PD_HANDLER).timeBased().everyDays(1).atHour(8).nearMinute(0).inTimezone(PD_TZ).create();
  var msg = 'Đã tạo trigger ' + PD_HANDLER + ' lúc 8:00 hằng ngày (' + PD_TZ + '); xóa ' + removed + ' trigger cũ.';
  Logger.log(msg);
  return msg;
}

// Chạy thử 1 lần trên Chrome: gửi email [TEST] liệt kê TẤT CẢ hồ sơ đang chờ duyệt, không đổi danh sách đã báo.
function testDailyPendingDigestSendNow() {
  var scan = pdScanAll_();
  var to = pdRecipient_();
  if (!scan.items.length) {
    var empty = '[TEST] [QH-Hue] Không có hồ sơ chờ phê duyệt (' + pdToday_() + ')';
    var note = 'Chạy thử thành công: hiện không có hồ sơ / dữ liệu nào đang chờ duyệt ở cả 5 nguồn.' +
      (scan.errors.length ? '\n⚠ Không đọc được: ' + scan.errors.join(' | ') : '');
    MailApp.sendEmail({ to: to, subject: empty, body: note + '\n\n' + PD_WEB_URL, name: 'QH-Hue' });
    Logger.log('Pending digest (thử) — không có hồ sơ chờ duyệt, đã gửi email xác nhận tới ' + to);
    return { sent: true, pending: 0, errors: scan.errors };
  }
  var mail = pdBuildEmail_(scan.items, scan, { test: true });
  MailApp.sendEmail({ to: to, subject: mail.subject, body: mail.body, htmlBody: mail.htmlBody, name: 'QH-Hue' });
  Logger.log('Pending digest (thử) — đã gửi ' + scan.items.length + ' hồ sơ đang chờ tới ' + to + ' (không đổi trạng thái đã báo)');
  return { sent: true, pending: scan.items.length, errors: scan.errors };
}
