// =========================================================================
// GOOGLE APPS SCRIPT: HTXH-HUE (TỐI ƯU BATCH IN-MEMORY & LOCKSERVICE)
// Quy mô tách 2 cột: QuyMo_HT (hiện trạng) & QuyMo_QH (quy hoạch)
// Nhập hàng loạt từ DXF: doPost action=importCadBatch; công trình hạ tầng ghi vào các tab loại (cột Geojson, Ten_QH).
// Lô đất ngoài nhóm hạ tầng không ghi tab DXF-NN — webapp ghi thư mục projects/<slug>/ trên bucket
// (hien-trang, su-dung-dat, diem-chuc-nang, ranh-gioi, quyet-dinh.pdf). File gộp projects/<slug>.json là bản cũ.
// Quyết định phê duyệt: projects/decisions.json + projects/<slug>/quyet-dinh.pdf.
// File người dùng gửi chờ duyệt: projects/decision-proposals.json (không ghi đường dẫn) + cho-duyet/<32 hex>.pdf (tối đa 2 MB).
// Văn bản kèm và quy chế của cán bộ: cho-duyet/<id>.json + cho-duyet/<id>.pdf, dòng ChoDuyet kind van-ban / quy-che.
// PDF admin lớn hơn 2 MB không đi qua Apps Script (URL ký trên Cloud Run, tối đa 10 MB).
// putBucketPdf khi Cloud Run chưa ghi được PDF.
// Tab DXF-NN cũ vẫn xóa cùng đồ án. Ranh tổng đồ án vẫn ở tab DS_DoAn.
// syncCad = false: chỉ dựng lại infrastructure_hue.json, không dựng lại cad_parcels.json.
// Sheet 15-DA (dự án kêu gọi đầu tư) không phải điểm hạ tầng: đóng gói mọi cột sang invest_calls.json.
// Xóa đồ án: doPost action=deleteProject. putBucketObject / deleteBucketObject: ghi file bucket khi Cloud Run chưa có quyền.
// Admin sửa / đổi loại / xóa 1 công trình từ bảng thông tin lô: doPost action=editInfraRow / retypeInfraRow / deleteInfraRow.
// Các action này hẹn syncSheetsToGCS (scheduleSheetsSync), không đóng gói GeoJSON trong doPost — tránh 502 Worker/CF.
// Gán hạ tầng hiện trạng cho thửa địa chính 2016: tab HaTangHienTrang, doPost saveHaTangHienTrang / deleteHaTangHienTrang / getHaTangHienTrang.
// Khóa dòng là (số tờ, số thửa, xã/phường cũ). Điểm được đóng vào infrastructure_hue.json để tính độ phủ.
// Bản web app phải Deploy lại (Manage deployments → Edit → New version) thì các action này mới chạy.
// Sau mỗi lần đồng bộ hẹn warmWebappCache (Script Property WEBAPP_URL) để webapp tính sẵn thống kê phường.
// Danh mục đồ án trục B: tab SoTayQH. Đọc getSoTaySheet, ghi upsertSoTayRow (khóa RowId = mã đồ án, không theo số dòng).
// Tab này không vào infrastructure_hue.json. Sau khi dán Code.gs phải Deploy lại web app (Manage deployments → Edit → New version).
// =========================================================================

const BUCKET_NAME = "hue-infra-data-us";
const GEOJSON_FILE_NAME = "infrastructure_hue.json";
const CAD_FILE_NAME = "cad_parcels.json";
const CAD_SHEET_NAME = "CAD_Polygon";
const CAD_HEADERS = ["ID_DoiTuong", "Layer", "DienTich", "File", "ThoiGianNhap", "GeoJSON", "GiaiDoan"];
// Danh mục đồ án: 1 dòng / đồ án (Ten_QH là khóa). TenDayDu / TenRutGon là tên hiển thị, điền từ Ten_QH khi ô còn trống.
// LinkQD ngay sau tên rút gọn là link mở quyết định (PDF trên bucket hoặc link ngoài).
const PROJECT_SHEET_NAME = "DS_DoAn";
const PROJECT_LINK_HEADER = "LinkQD";
const PROJECT_HEADERS = ["Ten_QH", "TenDayDu", "TenRutGon", "LinkQD", "File", "Phuong", "SoCongTrinh", "SoLoDat", "ThoiGianNhap", "Geojson", "DanSoHT", "DanSoQH"];
const PROJECT_POP_HEADERS = ["DanSoHT", "DanSoQH"];
// Bảng danh mục đồ án trên webapp. RowId là khóa ổn định (mã đồ án); Ma chỉ là bản sao hiển thị.
const SOTAY_SHEET_NAME = "SoTayQH";
const SOTAY_HEADERS = ["RowId", "Ma", "Ten", "Cap", "Phuong", "QuyetDinh", "Ngay", "CapPheDuyet", "DienTich", "DanSo", "DayDu", "UpdatedAt", "UpdatedBy"];
// Sao lưu dòng hạ tầng có sẵn trước khi đồ án ghi đè (lần đầu đồ án chạm vào dòng). Xóa đồ án: dòng có sao lưu được
// ghi trả giá trị cũ thay vì xóa. Tab ẩn; GiaTriCu = JSON { tên cột: { v | f (công thức) | d (ngày ISO) } }
const BACKUP_SHEET_NAME = "DoAn_SaoLuu";
const BACKUP_HEADERS = ["Ten_QH", "Tab", "ID_DoiTuong", "ThoiGian", "GiaTriCu", "GeojsonCu"];
// Các cột importCadBatch có thể ghi đè trên dòng có sẵn (Geojson lưu riêng cột GeojsonCu)
const BACKUP_COL_KEYS = ["lat", "lng", "ward", "nhom", "quyMoHT", "quyMoQH", "tenQH", "trangThai", "thoiGian", "ghiChu",
  "tangCao", "matDoXD", "heSoSDD", "kyHieu"];
const VALID_PREFIXES = ["1-CV", "2-BDX", "3-MN", "4-TH", "5-THCS", "6-THPT", "7-YT", "8-VH", "9-TM", "10-PCCC", "11-NT", "12-CSD", "13-BUS", "14-NOXH",
  "15-GT", "16-CN", "17-CD", "18-SM", "19-XL", "20-CTR", "21-TT"];

// Mạng lưới + điểm HTKT lẻ: tab tự tạo khi ghi điểm đầu tiên
const NETWORK_TABS = {
  "13-BUS": "Trạm dừng xe buýt", "10-PCCC": "Trụ sở PCCC", "11-NT": "Nhà tang lễ, nghĩa trang", "14-NOXH": "Nhà ở xã hội",
  "15-GT": "15-GT HTKT Giao thông", "16-CN": "16-CN HTKT Cấp nước", "17-CD": "17-CD HTKT Cấp điện",
  "18-SM": "18-SM HTKT San nền thoát mưa", "19-XL": "19-XL HTKT Thoát nước thải",
  "20-CTR": "20-CTR HTKT Chất thải rắn", "21-TT": "21-TT HTKT Viễn thông"
};
// Loại không cần diện tích: điểm quy hoạch mới được ghi QuyMo_QH = 0
const NO_AREA_TYPES = ["13-BUS", "10-PCCC", "15-GT", "16-CN", "17-CD", "18-SM", "19-XL", "20-CTR", "21-TT"];
// Chỉ tiêu quy hoạch lô (tầng cao, mật độ xây dựng %, hệ số sử dụng đất) — tab cũ chưa có thì tự thêm cuối dòng tiêu đề khi nhập đồ án
const PLAN_HEADERS = ["TangCao", "MatDoXD", "HeSoSDD"];
const LOT_CODE_HEADER = "KyHieu";
const STANDARD_HEADERS = ["ID_DoiTuong", "Ten_CongTrinh", "Ten_XaPhuong", "Nhom_HaTang", "Latitude", "Longitude",
  "QuyMo_HT", "QuyMo_QH", "Ten_QH", "TrangThai", "ThoiGianCapNhat", "Note", "Geojson"].concat(PLAN_HEADERS, [LOT_CODE_HEADER]);
const GEOJSON_MAX_CHARS = 45000;

// Cột được xác định theo tên tiêu đề dòng 1 (không phân biệt hoa thường, bỏ khoảng trắng)
const COLUMN_ALIASES = {
  id: ['id_doituong'],
  name: ['ten_congtrinh'],
  ward: ['ten_xaphuong'],
  nhom: ['nhom_hatang'],
  lat: ['latitude'],
  lng: ['longitude'],
  quyMoHT: ['quymo_ht', 'quymo_s'],
  quyMoQH: ['quymo_qh'],
  tenQH: ['ten_qh'],
  trangThai: ['trangthai'],
  geojson: ['geojson'],
  thoiGian: ['thoigiancapnhat'],
  ghiChu: ['note', 'ghichu'],
  tangCao: ['tangcao'],
  matDoXD: ['matdoxd', 'matdoxaydung'],
  heSoSDD: ['hesosdd', 'hesosudungdat'],
  kyHieu: ['kyhieu', 'kyhieulo']
};
const PLAN_KEYS = { floors: 'tangCao', coverage: 'matDoXD', far: 'heSoSDD' };

function getAccessTokenDirect() {
  return ScriptApp.getOAuthToken();
}

function parseCleanNumber(val) {
  if (val === null || val === undefined || val === '') return 0;
  var str = String(val).trim();
  if (str.indexOf('.') !== -1 && str.indexOf(',') !== -1) {
    str = str.replace(/\./g, '').replace(',', '.');
  } else {
    str = str.replace(',', '.');
  }
  var num = parseFloat(str);
  return isNaN(num) ? 0 : num;
}

// Ô trống = null (giai đoạn đó không có công trình), số 0 nhập tường minh = có công trình nhưng chưa rõ diện tích
function parseOptionalNumber(val) {
  if (val === null || val === undefined || String(val).trim() === '') return null;
  return parseCleanNumber(val);
}

// Locale vi-VN đọc dấu chấm thập phân thành dấu phân cách nghìn (16.452800 → 16452800): chia 10 tới khi vào miền hợp lệ
function rescaleCoord(num, limit) {
  if (!isFinite(num) || num === 0) return num;
  var k = 0;
  while (Math.abs(num) / Math.pow(10, k) > limit && k < 12) k++;
  return k ? Number((num / Math.pow(10, k)).toFixed(7)) : num;
}

function parseCoordinate(val, limit) {
  return rescaleCoord(parseCleanNumber(val), limit);
}

function isNoxhSheetName(name) {
  var n = String(name || "");
  return n === "NOXH" || /^\s*\d+\s*[-_.]\s*NOXH\s*$/i.test(n);
}

function isValidInfraSheet(sheetName) {
  if (isNoxhSheetName(sheetName)) return false;
  var cleanName = sheetName.replace(/\s+/g, ' ').trim();
  return VALID_PREFIXES.some(function(prefix) {
    return cleanName.indexOf(prefix) === 0 || cleanName.startsWith(prefix);
  });
}

function normalizeHeader(h) {
  return String(h || '').trim().toLowerCase().replace(/\s+/g, '');
}

// Trả về chỉ số cột (0-based) theo tiêu đề, -1 nếu tab không có cột đó
function getColumnMap(headerRow) {
  var normalized = headerRow.map(normalizeHeader);
  var map = {};
  Object.keys(COLUMN_ALIASES).forEach(function(key) {
    var idx = -1;
    COLUMN_ALIASES[key].some(function(alias) {
      idx = normalized.indexOf(alias);
      return idx !== -1;
    });
    map[key] = idx;
  });
  return map;
}

function cellAt(row, idx) {
  return idx >= 0 ? row[idx] : undefined;
}

function getSheetHeaders(sheet) {
  var lastCol = sheet.getLastColumn();
  return lastCol > 0 ? sheet.getRange(1, 1, 1, lastCol).getValues()[0] : [];
}

// Dải ô vượt số dòng/cột của tab báo "Tọa độ của dải ô đích nằm ngoài kích thước của trang tính": chèn thêm trước khi ghi
function ensureSheetSize(sheet, lastRow, lastCol) {
  var addRows = lastRow - sheet.getMaxRows();
  if (addRows > 0) sheet.insertRowsAfter(sheet.getMaxRows(), addRows);
  var addCols = lastCol - sheet.getMaxColumns();
  if (addCols > 0) sheet.insertColumnsAfter(sheet.getMaxColumns(), addCols);
}

// Thêm cột chỉ tiêu quy hoạch còn thiếu vào cuối dòng tiêu đề (không đụng cột sẵn có)
function ensurePlanColumns(sheet) {
  var headers = getSheetHeaders(sheet);
  var col = getColumnMap(headers);
  // Khóa COLUMN_ALIASES = tên cột viết thường chữ đầu (TangCao → tangCao)
  var missing = PLAN_HEADERS.filter(function(h) { return col[h.charAt(0).toLowerCase() + h.slice(1)] < 0; });
  if (col.kyHieu < 0) missing.push(LOT_CODE_HEADER);
  if (!missing.length) return;
  ensureSheetSize(sheet, 1, headers.length + missing.length);
  sheet.getRange(1, headers.length + 1, 1, missing.length).setValues([missing]).setFontWeight('bold');
}

// "1,2" / "40" / "3-5" → số nếu được, không thì chuỗi ngắn; trống → ''
function planValue(v) {
  var s = String(v === null || v === undefined ? '' : v).trim().replace(',', '.');
  if (!s) return '';
  var n = Number(s);
  return isFinite(n) ? n : s.slice(0, 20);
}

// plan = { floors, coverage, far } từ webapp → fn(chỉ số cột, giá trị) cho từng chỉ tiêu có giá trị và tab có cột
function eachPlanValue(plan, col, fn) {
  if (!plan) return;
  Object.keys(PLAN_KEYS).forEach(function(k) {
    var v = planValue(plan[k]);
    var idx = col[PLAN_KEYS[k]];
    if (v !== '' && idx >= 0) fn(idx, v);
  });
}

function setLotCode(it, col, fn) {
  var s = String(it && it.lotCode != null ? it.lotCode : '').trim();
  if (s && col.kyHieu >= 0) fn(col.kyHieu, s.slice(0, 40));
}

// Chỉ tiêu quy hoạch của dòng → thuộc tính GeoJSON (chỉ ô có giá trị, giữ file bucket gọn)
function planProps(row, col, props) {
  PLAN_HEADERS.forEach(function(h) {
    var v = cellAt(row, col[h.charAt(0).toLowerCase() + h.slice(1)]);
    if (v !== undefined && v !== null && String(v).trim() !== '') props[h] = String(v).trim();
  });
  var code = cellAt(row, col.kyHieu);
  if (code !== undefined && code !== null && String(code).trim() !== '') props.KyHieu = String(code).trim();
  return props;
}

// Từ 1000 trở đi giữ đủ chữ số (tránh "CV-1000" bị cắt thành "CV-000")
function formatId(prefix, num) {
  return prefix + "-" + (num < 1000 ? ("00" + num).slice(-3) : String(num));
}

function maxIdNumber(data, idCol, prefix) {
  var maxNum = 0;
  for (var i = 1; i < data.length; i++) {
    var currentId = String(cellAt(data[i], idCol) || '').trim();
    if (currentId.indexOf(prefix + "-") === 0) {
      var numPart = parseInt(currentId.split('-')[1], 10);
      if (!isNaN(numPart) && numPart > maxNum) maxNum = numPart;
    }
  }
  return maxNum;
}

function nextIdForSheet(data, idCol, prefix) {
  return formatId(prefix, maxIdNumber(data, idCol, prefix) + 1);
}

function findInfraSheet(ss, typeCode) {
  var sheets = ss.getSheets();
  for (var s = 0; s < sheets.length; s++) {
    var name = sheets[s].getName().trim();
    if (isNoxhSheetName(name)) continue;
    if (name.indexOf(typeCode) === 0) return sheets[s];
  }
  return null;
}

// Tab hạ tầng theo mã. Loại mạng lưới chưa có tab thì tạo tab đúng tên mã (13-BUS, 10-PCCC, 11-NT), đặt ngay sau 12-CSD.
// Loại khác chưa có tab → null (không tự tạo, tránh ghi nhầm sang tab đầu tiên).
function ensureInfraSheet(ss, typeCode) {
  var sheet = findInfraSheet(ss, typeCode);
  if (sheet || !NETWORK_TABS.hasOwnProperty(typeCode)) return sheet;
  if (ss.getSheetByName(typeCode)) return null;
  var after = findInfraSheet(ss, "12-CSD");
  var index = after ? after.getIndex() : ss.getNumSheets();
  sheet = ss.insertSheet(typeCode, index);
  sheet.getRange(1, 1, 1, STANDARD_HEADERS.length).setValues([STANDARD_HEADERS]).setFontWeight("bold");
  sheet.setFrozenRows(1);
  sheet.getRange(2, 5, 2, 2).setNumberFormat("@");
  return sheet;
}

// Giá trị cột Nhom_HaTang theo danh sách chọn của Sheet
function sheetNhom(nhom) {
  return nhom === 'Cấp đô thị' ? 'Cấp đô thị' : 'Cấp DVO';
}

// Tên phường/xã ghi Sheet dạng ngắn như dữ liệu sẵn có: "Phường Thuận Hóa" → "Thuận Hóa"
function sheetWard(ward) {
  return String(ward || '').replace(/^\s*(Phường|Xã|Thị trấn)\s+/i, '').trim();
}

function jsonOutput(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

// Xếp dòng tab hạ tầng theo Ten_QH rồi ID_DoiTuong để dòng cùng đồ án nằm liền nhau; Ten_QH trống xuống cuối.
// Webapp và các lệnh sửa dòng đều tìm theo ID nên đổi thứ tự dòng không ảnh hưởng; Range.sort giữ định dạng, danh sách chọn theo dòng.
// Gọi khi đã giữ ScriptLock.
function sortSheetsByProject(sheets) {
  var sorted = [], failed = [];
  sheets.forEach(function(sheet) {
    var lastRow = sheet.getLastRow();
    var lastCol = sheet.getLastColumn();
    if (lastRow < 3 || lastCol < 1) return;
    var col = getColumnMap(getSheetHeaders(sheet));
    if (col.tenQH < 0 || col.id < 0) return;
    try {
      sheet.getRange(2, 1, lastRow - 1, lastCol).sort([
        { column: col.tenQH + 1, ascending: true },
        { column: col.id + 1, ascending: true }
      ]);
      sorted.push(sheet.getName());
    } catch (err) {
      failed.push(sheet.getName() + ": " + (err.message || err));
    }
  });
  return { sorted: sorted, failed: failed };
}

function sortInfraSheets() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  var out;
  try {
    out = sortSheetsByProject(ss.getSheets().filter(function(s) { return isValidInfraSheet(s.getName()); }));
    SpreadsheetApp.flush();
  } finally {
    lock.releaseLock();
  }
  return { "success": true, "sorted": out.sorted, "failed": out.failed };
}

// ĐÓNG GÓI GEOJSON TỪ TOÀN BỘ CÁC TAB HẠ TẦNG (DÙNG CHUNG CHO SYNC GCS VÀ getJson)
function collectFeatures(ss) {
  var features = [];

  ss.getSheets().forEach(function(sheet) {
    var sheetName = sheet.getName();
    if (!isValidInfraSheet(sheetName)) return;

    var data = sheet.getDataRange().getValues();
    if (data.length <= 1) return;

    var col = getColumnMap(data[0]);
    if (col.id < 0 || col.lat < 0 || col.lng < 0) {
      Logger.log("⚠ Tab '" + sheetName + "': thiếu cột ID_DoiTuong/Latitude/Longitude, bỏ qua!");
      return;
    }

    var count = 0;
    // Mã tab (vd. "14-NOXH"): webapp dùng khi tiền tố ID không nhận ra loại
    var tabCode = sheetName.replace(/\s+/g, ' ').trim().split(' ')[0];
    for (var i = 1; i < data.length; i++) {
      var row = data[i];
      var id = String(row[col.id] || '').trim();
      var name = String(cellAt(row, col.name) || '').trim();
      if (id === '' && name === '') continue;

      var lat = parseCoordinate(row[col.lat], 90);
      var lng = parseCoordinate(row[col.lng], 180);
      if (lat === 0 || lng === 0) continue;

      var quyMoHT = parseOptionalNumber(cellAt(row, col.quyMoHT));
      var rawStatus = cellAt(row, col.trangThai);
      count++;
      features.push({
        "type": "Feature",
        "geometry": { "type": "Point", "coordinates": [lng, lat] },
        "properties": planProps(row, col, {
          "ID_DoiTuong": id,
          "Ten_CongTrinh": name,
          "Ten_XaPhuong": String(cellAt(row, col.ward) || ''),
          "Nhom_HaTang": String(cellAt(row, col.nhom) || ''),
          "QuyMo_HT": quyMoHT,
          "QuyMo_QH": parseOptionalNumber(cellAt(row, col.quyMoQH)),
          "QuyMo_S": quyMoHT || 0, // giữ cho webapp bản cũ, bằng quy mô hiện trạng
          "Ten_QH": String(cellAt(row, col.tenQH) || ''),
          "TrangThai": String(rawStatus === undefined || rawStatus === null ? 'TRUE' : rawStatus).toUpperCase(),
          "ThoiGianCapNhat": String(cellAt(row, col.thoiGian) || ''),
          "GhiChu": String(cellAt(row, col.ghiChu) || ''),
          "Tab": tabCode
        })
      });
    }
    Logger.log("✓ Tab '" + sheetName + "': Đóng gói " + count + " điểm!");
  });

  appendHtFeatures(ss, features);
  return features;
}

function parseGeomCell(text) {
  try {
    var geom = JSON.parse(String(text || ''));
    if (geom && (geom.type === 'Polygon' || geom.type === 'MultiPolygon')) return geom;
  } catch (e) {}
  return null;
}

function pushParcel(out, seen, props, geometry) {
  var kind = props.Kind === 'DXF' ? 'DXF' : 'INFRA';
  var phase = props.GiaiDoan === 'QH' ? 'QH' : 'HT';
  var id = String(props.ID_DoiTuong || '').trim();
  if (!id || !geometry) return;
  var key = kind + '|' + phase + '|' + id;
  if (seen[key]) return;
  seen[key] = true;
  props.Kind = kind;
  props.GiaiDoan = phase;
  out.push({ "type": "Feature", "geometry": geometry, "properties": props });
}

// Ranh hạ tầng: cột Geojson trên tab hạ tầng, rồi tab CAD_Polygon cho dòng chưa có cột M.
// Ranh đất ngoài 13 nhóm: tab DXF-* (không đưa vào infrastructure_hue.json).
function collectCadFeatures(ss, pointFeatures) {
  var out = [];
  var seen = {};
  var live = {};
  pointFeatures.forEach(function(f) { live[f.properties.ID_DoiTuong] = true; });

  ss.getSheets().forEach(function(sheet) {
    var sheetName = sheet.getName();
    var dxf = /^DXF-\d+$/i.test(String(sheetName).trim());
    if (!dxf && !isValidInfraSheet(sheetName)) return;
    var data = sheet.getDataRange().getValues();
    if (data.length <= 1) return;
    var col = getColumnMap(data[0]);
    if (col.id < 0 || col.geojson < 0) return;
    for (var i = 1; i < data.length; i++) {
      var id = String(data[i][col.id] || '').trim();
      var geom = parseGeomCell(cellAt(data[i], col.geojson));
      if (!id || !geom) continue;
      // Dòng mảnh phường (<ID>.2) của lô vắt ranh: ranh lô vẽ theo dòng chính
      if (!dxf && (!live[id] || /\.\d+$/.test(id))) continue;
      var note = String(cellAt(data[i], col.ghiChu) || '');
      var layerMatch = note.match(/Layer\s+([^\s;|]+)/i);
      var ht = parseOptionalNumber(cellAt(data[i], col.quyMoHT));
      var qh = parseOptionalNumber(cellAt(data[i], col.quyMoQH));
      var phases = [];
      if (dxf) phases.push(qh !== null ? 'QH' : 'HT');
      else {
        if (ht !== null) phases.push('HT');
        if (qh !== null) phases.push('QH');
        if (!phases.length) phases.push('HT');
      }
      phases.forEach(function(ph) {
        var props = {
          // ID lô đất đánh lại từ DXF-001 ở mỗi tab đồ án → kèm tên tab cho duy nhất
          "ID_DoiTuong": dxf ? sheetName + '/' + id : id,
          "Layer": layerMatch ? layerMatch[1] : '',
          "DienTich": ph === 'QH' ? (qh || 0) : (ht || 0),
          "File": String(cellAt(data[i], col.tenQH) || ''),
          "ThoiGianNhap": String(cellAt(data[i], col.thoiGian) || ''),
          "GiaiDoan": ph,
          "Kind": dxf ? 'DXF' : 'INFRA'
        };
        if (dxf) {
          props.Ten = String(cellAt(data[i], col.name) || '');
          props.Nhom = String(cellAt(data[i], col.nhom) || '');
          props.XaPhuong = String(cellAt(data[i], col.ward) || '');
          planProps(data[i], col, props);
        }
        pushParcel(out, seen, props, geom);
      });
    }
  });

  var sheet = ss.getSheetByName(CAD_SHEET_NAME);
  if (sheet && sheet.getLastRow() > 1) {
    var data = sheet.getDataRange().getValues();
    var col = {};
    data[0].map(normalizeHeader).forEach(function(h, i) { col[h] = i; });
    if (col.id_doituong !== undefined && col.geojson !== undefined) {
      for (var r = 1; r < data.length; r++) {
        var id = String(data[r][col.id_doituong] || '').trim();
        if (!id || !live[id]) continue;
        var geom = parseGeomCell(data[r][col.geojson]);
        var ph = String(cellAt(data[r], col.giaidoan === undefined ? -1 : col.giaidoan) || '').trim().toUpperCase() === 'QH' ? 'QH' : 'HT';
        pushParcel(out, seen, {
          "ID_DoiTuong": id,
          "Layer": String(cellAt(data[r], col.layer === undefined ? -1 : col.layer) || ''),
          "DienTich": parseCleanNumber(cellAt(data[r], col.dientich === undefined ? -1 : col.dientich)),
          "File": String(cellAt(data[r], col.file === undefined ? -1 : col.file) || ''),
          "ThoiGianNhap": String(cellAt(data[r], col.thoigiannhap === undefined ? -1 : col.thoigiannhap) || ''),
          "GiaiDoan": ph,
          "Kind": "INFRA"
        }, geom);
      }
    }
  }
  collectProjectFeatures(ss, out);
  Logger.log("✓ Ranh lô: " + out.length);
  // Ghi cả khi rỗng: xóa đồ án cuối cùng phải xóa luôn ranh trên bucket
  return out;
}

// Ranh tổng đồ án (tab DS_DoAn) → Kind PROJECT trong cad_parcels.json: webapp vẽ ranh đồ án khi thu nhỏ, liệt kê ở panel Lớp dữ liệu
function collectProjectFeatures(ss, out) {
  var sheet = ss.getSheetByName(PROJECT_SHEET_NAME);
  if (!sheet || sheet.getLastRow() < 2) return;
  var data = sheet.getDataRange().getValues();
  var col = {};
  data[0].map(normalizeHeader).forEach(function(h, i) { col[h] = i; });
  for (var r = 1; r < data.length; r++) {
    var name = String(cellAt(data[r], col.ten_qh === undefined ? -1 : col.ten_qh) || '').trim();
    var geom = parseGeomCell(cellAt(data[r], col.geojson === undefined ? -1 : col.geojson));
    if (!name || !geom) continue;
    var time = cellAt(data[r], col.thoigiannhap === undefined ? -1 : col.thoigiannhap);
    if (time instanceof Date) time = Utilities.formatDate(time, "Asia/Ho_Chi_Minh", "dd/MM/yyyy HH:mm");
    out.push({ "type": "Feature", "geometry": geom, "properties": {
      "ID_DoiTuong": name,
      "Kind": "PROJECT",
      "File": name,
      "XaPhuong": String(cellAt(data[r], col.phuong === undefined ? -1 : col.phuong) || ''),
      "SoCongTrinh": parseCleanNumber(cellAt(data[r], col.socongtrinh === undefined ? -1 : col.socongtrinh)),
      "SoLoDat": parseCleanNumber(cellAt(data[r], col.solodat === undefined ? -1 : col.solodat)),
      "ThoiGianNhap": String(time || '')
    } });
  }
}

// HÀM ĐẨY DỮ LIỆU ĐÈ LÊN GCS BUCKET (VỚI CƠ CHẾ KHÓA LOCKSERVICE)
function uploadToGCS(content, fileName) {
  var objectName = fileName || GEOJSON_FILE_NAME;
  try {
    var token = ScriptApp.getOAuthToken();
    var url = "https://storage.googleapis.com/upload/storage/v1/b/" + BUCKET_NAME + "/o?uploadType=media&name=" + encodeURIComponent(objectName);

    var response = UrlFetchApp.fetch(url, {
      "method": "post",
      "contentType": "application/json",
      "headers": {
        "Authorization": "Bearer " + token
      },
      "payload": content,
      "muteHttpExceptions": true
    });

    var responseCode = response.getResponseCode();
    var responseBody = response.getContentText();

    Logger.log("🚀 KẾT QUẢ UPLOAD GCS " + objectName + " [" + responseCode + "]: " + responseBody);

    if (responseCode === 200 && objectName === GEOJSON_FILE_NAME) {
      var stamp = UrlFetchApp.fetch(
        "https://storage.googleapis.com/storage/v1/b/" + BUCKET_NAME + "/o/" + encodeURIComponent(objectName) + "?updateMask=cacheControl",
        {
          "method": "patch",
          "contentType": "application/json",
          "headers": { "Authorization": "Bearer " + token },
          "payload": JSON.stringify({ cacheControl: "public, max-age=60, must-revalidate" }),
          "muteHttpExceptions": true
        }
      );
      if (stamp.getResponseCode() !== 200) console.error("Không gắn Cache-Control cho " + objectName + ": " + stamp.getContentText());
    }

    if (responseCode !== 200) {
      console.error("Lỗi Upload GCS " + objectName + " Code " + responseCode + ": " + responseBody);
    }
    return responseCode === 200;
  } catch (err) {
    Logger.log("❌ Lỗi ngoại lệ Sync GCS: " + err.toString());
    console.error(err);
    return false;
  }
}

// PDF quyết định phê duyệt (byte[]), contentType application/pdf để trình duyệt xem trực tiếp
function uploadBytesToGCS(bytes, fileName, contentType) {
  try {
    var token = ScriptApp.getOAuthToken();
    var url = "https://storage.googleapis.com/upload/storage/v1/b/" + BUCKET_NAME + "/o?uploadType=media&name=" + encodeURIComponent(fileName);
    var response = UrlFetchApp.fetch(url, {
      "method": "post",
      "contentType": contentType || "application/octet-stream",
      "headers": { "Authorization": "Bearer " + token },
      "payload": bytes,
      "muteHttpExceptions": true
    });
    var code = response.getResponseCode();
    if (code !== 200) console.error("Lỗi Upload GCS " + fileName + " Code " + code + ": " + response.getContentText());
    return code === 200;
  } catch (err) {
    console.error(err);
    return false;
  }
}

function investMapCoords(text) {
  var s = String(text || '');
  var patterns = [
    /(-?\d{1,2}\.\d+)\s*,\s*\+?(-?\d{1,3}\.\d+)/,
    /@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/,
    /!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/
  ];
  for (var i = 0; i < patterns.length; i++) {
    var m = s.match(patterns[i]);
    if (!m) continue;
    var lat = Number(m[1]);
    var lng = Number(m[2]);
    if (lat >= 15 && lat <= 18 && lng >= 106 && lng <= 109) return lat + ',' + lng;
  }
  return '';
}

// Link maps.app.goo.gl không có tọa độ. Một lần chuyển hướng ra URL dạng "16.5,+107.6".
function attachInvestMapPoints(rows) {
  var key = '';
  for (var i = 0; i < rows.length && !key; i++) {
    var names = Object.keys(rows[i]);
    for (var n = 0; n < names.length; n++) {
      if (/google|vị trí/i.test(names[n])) { key = names[n]; break; }
    }
  }
  if (!key) return;
  var cache = CacheService.getScriptCache();
  var pending = [];
  for (var r = 0; r < rows.length; r++) {
    var url = String(rows[r][key] || '');
    if (!/^https?:\/\//i.test(url)) continue;
    var hit = '';
    try { hit = cache.get('inv:' + url) || ''; } catch (e) { hit = ''; }
    if (hit) {
      if (hit !== '-') rows[r]._map = hit;
      continue;
    }
    var direct = investMapCoords(url);
    if (direct) { rows[r]._map = direct; continue; }
    pending.push({ row: rows[r], url: url });
  }
  for (var start = 0; start < pending.length; start += 40) {
    var slice = pending.slice(start, start + 40);
    var responses;
    try {
      responses = UrlFetchApp.fetchAll(slice.map(function(item) {
        return { url: item.url, followRedirects: false, muteHttpExceptions: true };
      }));
    } catch (err) {
      continue;
    }
    for (var j = 0; j < slice.length; j++) {
      var point = '';
      try {
        var headers = responses[j].getHeaders() || {};
        var loc = headers.Location || headers.location || '';
        point = investMapCoords(loc);
      } catch (e2) { point = ''; }
      if (point) slice[j].row._map = point;
      try { cache.put('inv:' + slice[j].url, point || '-', 21600); } catch (e3) {}
    }
  }
}

// Sheet 15-DA: danh sách dự án kêu gọi đầu tư (không có tọa độ điểm). Dòng tiêu đề chứa «TÊN DỰ ÁN».
function collectInvestCalls(ss) {
  var sheet = null;
  var sheets = ss.getSheets();
  for (var i = 0; i < sheets.length; i++) {
    var name = String(sheets[i].getName() || '').replace(/\s+/g, ' ').trim();
    if (name === '15-DA' || name.indexOf('15-DA') === 0) { sheet = sheets[i]; break; }
  }
  if (!sheet || sheet.getLastRow() < 2) return null;
  var data = sheet.getDataRange().getValues();
  var headerRow = -1;
  var nameCol = -1;
  var scan = Math.min(data.length, 40);
  for (var r = 0; r < scan && headerRow < 0; r++) {
    for (var c = 0; c < data[r].length; c++) {
      var head = String(data[r][c] || '').replace(/\s+/g, ' ').trim();
      if (/tên dự án/i.test(head)) { headerRow = r; nameCol = c; break; }
    }
  }
  if (headerRow < 0) return { headers: [], rows: [] };
  var headers = data[headerRow].map(function(h) { return String(h || '').replace(/\s+/g, ' ').trim(); });
  var rows = [];
  for (var i = headerRow + 1; i < data.length; i++) {
    var project = String(data[i][nameCol] || '').replace(/\s+/g, ' ').trim();
    if (!project || /tên dự án/i.test(project)) continue;
    var fields = {};
    headers.forEach(function(h, c) {
      if (!h) return;
      var v = data[i][c];
      if (v instanceof Date) v = Utilities.formatDate(v, 'Asia/Ho_Chi_Minh', 'dd/MM/yyyy');
      else if (typeof v === 'number' && isFinite(v)) v = String(v);
      else v = String(v == null ? '' : v);
      v = v.replace(/[ \t\f\v]+/g, ' ').replace(/\s*\n\s*/g, '\n').trim();
      if (v) fields[h] = v;
    });
    if (fields[headers[nameCol]]) rows.push(fields);
  }
  attachInvestMapPoints(rows);
  return { headers: headers.filter(Boolean), rows: rows };
}

// 1. TỰ ĐỘNG ĐÓNG GÓI GEOJSON VÀ UPLOAD LÊN BUCKET (XỬ LÝ MẢNG IN-MEMORY)
// includeCad = false: chỉ infrastructure_hue.json (nhập / xóa một đồ án không dựng lại cad_parcels.json)
function syncSheetsToGCS(includeCad) {
  var lock = LockService.getScriptLock();
  try {
    // Không waitLock dài: nếu admin đang đổi loại thì bỏ lượt này, trigger sẽ hẹn lại
    if (!lock.tryLock(3000)) {
      Logger.log("⚠ syncSheetsToGCS: đang khóa (đổi loại/sửa), hẹn lại");
      scheduleSheetsSync(includeCad !== false);
      return;
    }

    Logger.log("=== BẮT ĐẦU ĐỒNG BỘ DỮ LIỆU SANG GCS ===");
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var registrySheet = ss.getSheetByName(PROJECT_SHEET_NAME);
    if (registrySheet) ensureProjectSheet(ss);
    var features = collectFeatures(ss);
    Logger.log("📊 TỔNG SỐ DỮ LIỆU ĐÓNG GÓI BẢN ĐỒ: " + features.length);
    uploadToGCS(JSON.stringify({ "type": "FeatureCollection", "features": features }));

    if (includeCad !== false) {
      var cadFeatures = collectCadFeatures(ss, features);
      if (cadFeatures) {
        uploadToGCS(JSON.stringify({ "type": "FeatureCollection", "features": cadFeatures }), CAD_FILE_NAME);
      }
    }
    var investCalls = collectInvestCalls(ss);
    if (investCalls) uploadToGCS(JSON.stringify(investCalls), "invest_calls.json");
    syncChungCu(ss);
    syncNoxh(ss);
    scheduleWebappWarm();

  } catch (err) {
    Logger.log("❌ Lỗi syncSheetsToGCS: " + err.toString());
  } finally {
    lock.releaseLock();
  }
}

// TÍNH SẴN TRÊN WEBAPP SAU ĐỒNG BỘ: máy chủ Cloud Run đếm pixel ứng viên + độ phủ phường đổi chữ ký rồi lưu bucket (cache/v1/),
// người mở web đầu tiên không phải chờ GEE. Chạy bằng trigger hẹn giờ (không gọi thẳng trong syncSheetsToGCS: doPost từ
// webapp chỉ chờ 25–55 s). Cần Script Property WEBAPP_URL (vd. https://<tên miền webapp>); thiếu thì bỏ qua.
const WARM_HANDLER = "warmWebappCache";
// Gộp nhiều lần sửa liên tiếp vào 1 lượt tính
const WARM_DELAY_MS = 60 * 1000;
// Apps Script cắt 1 lượt chạy ở 6 phút: hết ngân sách thì hẹn lượt sau làm tiếp
const WARM_BUDGET_MS = 4.5 * 60 * 1000;

function scheduleWebappWarm() {
  try {
    if (!PropertiesService.getScriptProperties().getProperty("WEBAPP_URL")) return;
    var pending = ScriptApp.getProjectTriggers().some(function(t) { return t.getHandlerFunction() === WARM_HANDLER; });
    if (!pending) ScriptApp.newTrigger(WARM_HANDLER).timeBased().after(WARM_DELAY_MS).create();
  } catch (err) {
    Logger.log("⚠ Không hẹn được lượt tính sẵn webapp: " + err.toString());
  }
}

// Đồng bộ Sheet → GCS ngoài doPost: đổi loại / sửa / xóa công trình trả JSON ngay (Worker/Cloud Run chỉ chờ ~25–55 s).
// Gộp nhiều lần sửa liên tiếp vào 1 lượt; cờ CAD (Script Property) OR nếu bất kỳ lần nào cần cad_parcels.json.
// Không được gọi syncSheetsToGCS trong catch: tạo trigger từ web app đôi khi lỗi → sync đồng bộ lại gây 502.
const SYNC_HANDLER = "runScheduledSheetsSync";
const SYNC_DELAY_MS = 5 * 1000;
const SYNC_CAD_PROP = "PENDING_SYNC_CAD";
const SYNC_PENDING_PROP = "PENDING_SHEETS_SYNC";
const RETYPE_MAP_PROP = "PENDING_RETYPE_MAP";
const SCRIPT_BUILD = "retype-fast-5";

function scheduleSheetsSync(includeCad) {
  var props = PropertiesService.getScriptProperties();
  try {
    if (includeCad) props.setProperty(SYNC_CAD_PROP, "1");
    props.setProperty(SYNC_PENDING_PROP, "1");
  } catch (e) {
    Logger.log("⚠ Không ghi cờ PENDING_SHEETS_SYNC: " + e.toString());
  }
  try {
    var pending = ScriptApp.getProjectTriggers().some(function(t) { return t.getHandlerFunction() === SYNC_HANDLER; });
    if (!pending) ScriptApp.newTrigger(SYNC_HANDLER).timeBased().after(SYNC_DELAY_MS).create();
  } catch (err) {
    Logger.log("⚠ Không hẹn được đồng bộ bucket (bỏ qua, không sync trong doPost): " + err.toString());
  }
}

function queueRetypeFollowup(fromId, toId, tabName) {
  try {
    var props = PropertiesService.getScriptProperties();
    var list = [];
    try { list = JSON.parse(props.getProperty(RETYPE_MAP_PROP) || "[]") || []; } catch (e) { list = []; }
    list.push({ from: fromId, to: toId, tab: String(tabName || "") });
    props.setProperty(RETYPE_MAP_PROP, JSON.stringify(list));
    props.setProperty(SYNC_CAD_PROP, "1");
  } catch (err) {
    Logger.log("⚠ queueRetypeFollowup: " + err.toString());
  }
}

/** Đổi mã CAD_Polygon + DoAn_SaoLuu sau retype (chạy ngoài doPost). */
function applyPendingRetypes(ss) {
  var props = PropertiesService.getScriptProperties();
  var raw = props.getProperty(RETYPE_MAP_PROP);
  if (!raw) return false;
  props.deleteProperty(RETYPE_MAP_PROP);
  var list = [];
  try { list = JSON.parse(raw) || []; } catch (e) { return false; }
  if (!list.length) return false;
  var cadChanged = false;
  list.forEach(function(item) {
    var fromId = String(item.from || "").trim();
    var toId = String(item.to || "").trim();
    var tabName = String(item.tab || "").trim();
    if (!fromId || !toId) return;
    var suffixOf = function(v) {
      var s = String(v || "").trim();
      if (s === fromId) return "";
      var rest = s.indexOf(fromId + ".") === 0 ? s.slice(fromId.length + 1) : "";
      return /^\d+$/.test(rest) ? "." + rest : null;
    };
    if (rewriteColumn(ss.getSheetByName(CAD_SHEET_NAME), 0, function(v) {
      var sfx = suffixOf(v);
      return sfx === null ? null : toId + sfx;
    }) > 0) cadChanged = true;
    var bak = ss.getSheetByName(BACKUP_SHEET_NAME);
    if (bak && bak.getLastRow() > 1) {
      var tabCol = BACKUP_HEADERS.indexOf("Tab");
      var range = bak.getRange(2, tabCol + 1, bak.getLastRow() - 1, 2);
      var pairs = range.getValues();
      var changed = false;
      pairs.forEach(function(p) {
        var sfx = suffixOf(p[1]);
        if (sfx === null) return;
        if (tabName) p[0] = tabName;
        p[1] = toId + sfx;
        changed = true;
      });
      if (changed) range.setValues(pairs);
    }
  });
  return cadChanged;
}

function runScheduledSheetsSync() {
  ScriptApp.getProjectTriggers().forEach(function(t) {
    if (t.getHandlerFunction() === SYNC_HANDLER) ScriptApp.deleteTrigger(t);
  });
  var props = PropertiesService.getScriptProperties();
  var includeCad = props.getProperty(SYNC_CAD_PROP) === "1";
  props.deleteProperty(SYNC_CAD_PROP);
  props.deleteProperty(SYNC_PENDING_PROP);
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  if (applyPendingRetypes(ss)) includeCad = true;
  syncSheetsToGCS(includeCad);
}

/** doPost: đồng bộ ngay khi Cloud Run/admin gọi riêng (không gắn vào retype). */
function flushSheetsSync(body) {
  var includeCad = !!(body && (body.includeCad === true || body.includeCad === "1"));
  var props = PropertiesService.getScriptProperties();
  if (props.getProperty(SYNC_CAD_PROP) === "1") includeCad = true;
  props.deleteProperty(SYNC_CAD_PROP);
  props.deleteProperty(SYNC_PENDING_PROP);
  ScriptApp.getProjectTriggers().forEach(function(t) {
    if (t.getHandlerFunction() === SYNC_HANDLER) ScriptApp.deleteTrigger(t);
  });
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  if (applyPendingRetypes(ss)) includeCad = true;
  syncSheetsToGCS(includeCad);
  return { "success": true, "synced": true, "includeCad": includeCad, "script": SCRIPT_BUILD };
}

/** Tab có thể chứa ID (THCS-001 → tab 5-THCS) — tránh đọc mọi tab hạ tầng. */
function candidateSheetsForId(ss, id) {
  var code = String(id || "").trim().split("-")[0];
  var out = [];
  var seen = {};
  VALID_PREFIXES.forEach(function(prefix) {
    var mid = prefix.indexOf("-") >= 0 ? prefix.slice(prefix.indexOf("-") + 1) : prefix;
    if (code !== mid && String(id).indexOf(mid + "-") !== 0 && String(id).indexOf(prefix) !== 0) return;
    var sh = findInfraSheet(ss, prefix);
    if (sh && !seen[sh.getSheetId()]) {
      seen[sh.getSheetId()] = true;
      out.push(sh);
    }
  });
  return out;
}

function warmWebappCache() {
  // Xóa trigger trước: dữ liệu đổi trong lúc đang tính sẽ hẹn lượt mới
  ScriptApp.getProjectTriggers().forEach(function(t) {
    if (t.getHandlerFunction() === WARM_HANDLER) ScriptApp.deleteTrigger(t);
  });
  var base = PropertiesService.getScriptProperties().getProperty("WEBAPP_URL");
  if (!base) {
    Logger.log("⚠ Chưa có Script Property WEBAPP_URL, bỏ qua tính sẵn");
    return;
  }
  var api = base.replace(/\/+$/, "") + "/api/gee?action=";
  var started = Date.now();
  var overBudget = function() { return Date.now() - started > WARM_BUDGET_MS; };
  var get = function(qs) {
    try {
      var res = UrlFetchApp.fetch(api + qs, { "muteHttpExceptions": true });
      if (res.getResponseCode() !== 200) {
        Logger.log("⚠ " + qs + " → HTTP " + res.getResponseCode());
        return null;
      }
      return JSON.parse(res.getContentText());
    } catch (err) {
      Logger.log("⚠ " + qs + " lỗi: " + err.toString());
      return null;
    }
  };

  var stats = get("getWardStats&fresh=1");
  if (!stats || !stats.data) return;
  var counted = 0, covered = 0;
  (stats.countPending || []).forEach(function(ward) {
    for (var round = 0; round < 5 && !overBudget(); round++) {
      var r = get("countWardCandidates&ward=" + encodeURIComponent(ward));
      if (!r) break;
      counted += r.counted || 0;
      if (!r.counted || !r.remaining) break;
    }
  });
  // Phường chưa có độ phủ khớp chữ ký; QH đã lưu thì máy chủ trả ngay từ bucket
  stats.data.forEach(function(w) {
    if (overBudget()) return;
    var ward = encodeURIComponent(w.Ten_Phuong);
    if (!w._coverageReady && get("getWardCoverage&ward=" + ward)) covered++;
    if (w.planCovSig && !overBudget() && get("getWardCoverage&scenario=QH&ward=" + ward)) covered++;
  });
  Logger.log("🔥 Tính sẵn webapp: đếm " + counted + " ứng viên, " + covered + " lượt độ phủ, "
    + Math.round((Date.now() - started) / 1000) + " s");
  if (overBudget()) scheduleWebappWarm();
}

// CHẠY 1 LẦN TRONG TRÌNH SOẠN THẢO: đổi tiêu đề QuyMo_S -> QuyMo_HT (giữ nguyên giá trị)
// và chèn cột QuyMo_QH trống ngay bên phải cho cả 9 tab
function migrateQuyMoColumns() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  ss.getSheets().forEach(function(sheet) {
    var sheetName = sheet.getName();
    if (!isValidInfraSheet(sheetName)) return;

    var norm = getSheetHeaders(sheet).map(normalizeHeader);
    var htIdx = norm.indexOf('quymo_ht');
    var sIdx = norm.indexOf('quymo_s');

    if (htIdx === -1 && sIdx !== -1) {
      sheet.getRange(1, sIdx + 1).setValue('QuyMo_HT');
      htIdx = sIdx;
    }
    if (htIdx === -1) {
      Logger.log("⚠ Tab '" + sheetName + "': không thấy cột QuyMo_S/QuyMo_HT, bỏ qua!");
      return;
    }
    if (norm.indexOf('quymo_qh') === -1) {
      sheet.insertColumnAfter(htIdx + 1);
      sheet.getRange(1, htIdx + 2).setValue('QuyMo_QH');
    }
    Logger.log("✓ Tab '" + sheetName + "': đã có QuyMo_HT + QuyMo_QH");
  });
  syncSheetsToGCS();
}

// CHẠY 1 LẦN TRONG TRÌNH SOẠN THẢO: sửa ô Latitude/Longitude bị mất dấu thập phân (vd. tab 13-BUS nhập từ CSV:
// 16.452.800 → 16.4528), ghi lại dạng văn bản để locale không đọc sai lần nữa
function fixCoordinateCells() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  ss.getSheets().forEach(function(sheet) {
    var sheetName = sheet.getName();
    if (!isValidInfraSheet(sheetName)) return;
    var data = sheet.getDataRange().getValues();
    if (data.length <= 1) return;
    var col = getColumnMap(data[0]);
    if (col.lat < 0 || col.lng < 0) return;
    var fixed = 0;
    [[col.lat, 90], [col.lng, 180]].forEach(function(pair) {
      var c = pair[0], limit = pair[1];
      var range = sheet.getRange(2, c + 1, data.length - 1, 1);
      var values = range.getValues();
      var changed = false;
      for (var i = 0; i < values.length; i++) {
        var raw = parseCleanNumber(values[i][0]);
        if (!raw || Math.abs(raw) <= limit) continue;
        values[i][0] = String(rescaleCoord(raw, limit));
        changed = true;
        fixed++;
      }
      if (changed) {
        range.setNumberFormat("@");
        range.setValues(values);
      }
    });
    if (fixed) Logger.log("✓ Tab '" + sheetName + "': sửa " + fixed + " ô tọa độ");
  });
  syncSheetsToGCS();
}

// 2. BẮT SỰ KIỆN CHỈNH SỬA THỦ CÔNG & TỰ ĐỘNG CHUYỂN TAB KHI ADMIN DUYỆT 'TRUE'
//    Xử lý đúng khi dán/sửa NHIỀU DÒNG cùng lúc (copy-paste hàng loạt)
function installedOnEdit(e) {
  if (!e || !e.range) return;

  var range = e.range;
  var sheet = range.getSheet();
  var sheetName = sheet.getName().trim();

  if (sheetName === "Chung cư") {
    syncChungCu(SpreadsheetApp.getActiveSpreadsheet());
    return;
  }
  if (isNoxhSheetName(sheetName)) {
    syncNoxh(SpreadsheetApp.getActiveSpreadsheet());
    return;
  }

  if (!isValidInfraSheet(sheetName)) return;

  var startRow = range.getRow();
  var numRows = range.getNumRows();
  var startCol = range.getColumn();
  var endCol = startCol + range.getNumColumns() - 1;

  var headers = getSheetHeaders(sheet);
  var col = getColumnMap(headers);
  var statusCol = col.trangThai + 1; // 1-based, = 0 nếu tab không có cột
  var timeCol = col.thoiGian + 1;
  var noteCol = col.ghiChu + 1;

  // Bỏ qua nếu vùng chỉnh sửa chỉ nằm trong cột ThoiGianCapNhat/Note
  // — đây là các cột do chính script ghi lại, tránh gây vòng lặp trigger vô hạn
  var onlyAuxCols = true;
  for (var c = startCol; c <= endCol; c++) {
    if (c !== timeCol && c !== noteCol) { onlyAuxCols = false; break; }
  }
  if (onlyAuxCols) return;

  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(10000);
    var currentTime = Utilities.formatDate(new Date(), "Asia/Ho_Chi_Minh", "dd/MM/yyyy HH:mm:ss");
    var isCsdSheet = sheetName.indexOf("12-CSD") === 0;
    var touches = function(idx) { return idx >= 0 && startCol <= idx + 1 && endCol >= idx + 1; };
    var touchesStatus = statusCol > 0 && startCol <= statusCol && endCol >= statusCol;
    var touchesWard = touches(col.ward);
    var touchesCoord = touches(col.lat) || touches(col.lng);

    var rowsToDelete = []; // các dòng CSD đã chuyển đổi xong, cần xóa khỏi sheet gốc

    for (var offset = 0; offset < numRows; offset++) {
      var row = startRow + offset;
      if (row <= 1) continue; // bỏ qua dòng tiêu đề

      var handledAsConversion = false;

      // Admin duyệt TRUE ở Sheet CSD: chuyển khu đất sang tab công năng mới thành CÔNG TRÌNH QUY HOẠCH MỚI
      if (isCsdSheet && touchesStatus) {
        var val = sheet.getRange(row, statusCol).getValue();
        if (val === true || String(val).toUpperCase() === "TRUE") {
          var rowValues = sheet.getRange(row, 1, 1, headers.length).getValues()[0];
          var noteVal = String(cellAt(rowValues, col.ghiChu) || '');

          if (noteVal.indexOf("Đề xuất ->") !== -1) {
            var targetTypeCode = noteVal.split("Đề xuất ->")[1].trim();
            var targetSheet = null;

            SpreadsheetApp.getActiveSpreadsheet().getSheets().forEach(function(s) {
              if (s.getName().trim().indexOf(targetTypeCode) === 0) {
                targetSheet = s;
              }
            });

            if (targetSheet) {
              var targetData = targetSheet.getDataRange().getValues();
              var tCol = getColumnMap(targetData[0]);
              var newId = nextIdForSheet(targetData, tCol.id, targetTypeCode.split('-')[1]);

              // Chép theo tên cột (2 tab có thể khác thứ tự cột)
              var newRow = new Array(targetData[0].length).fill('');
              Object.keys(tCol).forEach(function(key) {
                if (tCol[key] >= 0 && col[key] >= 0) newRow[tCol[key]] = rowValues[col[key]];
              });

              // Khu đất trống chưa có công trình: HT để trống (= quy hoạch mới; số 0 sẽ bị hiểu là đã có công trình), diện tích khu đất chuyển sang QH
              var landArea = parseOptionalNumber(cellAt(rowValues, col.quyMoQH));
              if (landArea === null) landArea = parseCleanNumber(cellAt(rowValues, col.quyMoHT));
              if (tCol.quyMoQH >= 0) {
                if (tCol.quyMoHT >= 0) newRow[tCol.quyMoHT] = '';
                newRow[tCol.quyMoQH] = landArea;
              }

              if (tCol.id >= 0) newRow[tCol.id] = newId;
              if (tCol.nhom >= 0) newRow[tCol.nhom] = targetSheet.getName();
              if (tCol.trangThai >= 0) newRow[tCol.trangThai] = true;
              if (tCol.thoiGian >= 0) newRow[tCol.thoiGian] = currentTime;

              targetSheet.appendRow(newRow);
              rowsToDelete.push(row);
              handledAsConversion = true;
            }
          }
        }
      }

      // Nếu dòng này không phải trường hợp chuyển đổi CSD, chỉ cập nhật timestamp bình thường
      if (!handledAsConversion && timeCol > 0) {
        sheet.getRange(row, timeCol).setValue(currentTime);
      }
      if (!handledAsConversion && noteCol > 0 && (touchesWard || touchesCoord)) {
        clearFixedWardMark(sheet, row, col, touchesCoord);
      }
    }

    // Xóa từ dưới lên để không lệch số thứ tự dòng khi xóa nhiều dòng trong cùng 1 lượt
    rowsToDelete.sort(function(a, b) { return b - a; });
    rowsToDelete.forEach(function(r) {
      sheet.deleteRow(r);
    });

    syncSheetsToGCS();

  } catch (err) {
    Logger.log("❌ Lỗi installedOnEdit: " + err.toString());
  } finally {
    lock.releaseLock();
  }
}

// 3. XỬ LÝ ĐỌC / GHI CÁC YÊU CẦU TỪ BẢN ĐỒ
function doGet(e) {
  try {
    var params = e ? e.parameter : {};
    var action = params.action;

    // Chỉ máy chủ webapp (có khóa API_SECRET) mới được ghi vào Sheet
    var PROTECTED_ACTIONS = ["approvePoint", "addPoint", "proposeConvert"];
    if (PROTECTED_ACTIONS.indexOf(action) !== -1) {
      var secret = PropertiesService.getScriptProperties().getProperty("API_SECRET");
      if (!secret || params.key !== secret) {
        return ContentService.createTextOutput(JSON.stringify({ "error": "Sai khóa API" }))
          .setMimeType(ContentService.MimeType.JSON);
      }
    }
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    if (action === "getChungCu") {
      return ContentService.createTextOutput(JSON.stringify(readChungCu(ss)))
        .setMimeType(ContentService.MimeType.JSON);
    }
    if (action === "getNoxh") {
      return ContentService.createTextOutput(JSON.stringify(readNoxh(ss)))
        .setMimeType(ContentService.MimeType.JSON);
    }
    var currentTime = Utilities.formatDate(new Date(), "Asia/Ho_Chi_Minh", "dd/MM/yyyy HH:mm:ss");

    // A. PHÊ DUYỆT ĐIỂM HẠ TẦNG THÀNH TRUE TỪ BẢN ĐỒ
    if (action === "approvePoint") {
      var targetId = String(params.id || '').trim();
      if (!targetId) {
        return ContentService.createTextOutput(JSON.stringify({ "error": "Thiếu ID công trình" }))
          .setMimeType(ContentService.MimeType.JSON);
      }

      var sheets = ss.getSheets();
      var updated = false;

      for (var s = 0; s < sheets.length; s++) {
        var sheet = sheets[s];
        if (!isValidInfraSheet(sheet.getName())) continue;

        var data = sheet.getDataRange().getValues();
        if (data.length <= 1) continue;
        var col = getColumnMap(data[0]);
        if (col.id < 0 || col.trangThai < 0) continue;

        for (var r = 1; r < data.length; r++) {
          if (String(data[r][col.id] || '').trim() === targetId) {
            sheet.getRange(r + 1, col.trangThai + 1).setValue(true);
            if (col.thoiGian >= 0) sheet.getRange(r + 1, col.thoiGian + 1).setValue(currentTime);
            updated = true;
            break;
          }
        }
        if (updated) break;
      }

      if (updated) {
        syncSheetsToGCS();
        return ContentService.createTextOutput(JSON.stringify({ "success": true, "id": targetId }))
          .setMimeType(ContentService.MimeType.JSON);
      } else {
        return ContentService.createTextOutput(JSON.stringify({ "error": "Không tìm thấy ID đối tượng: " + targetId }))
          .setMimeType(ContentService.MimeType.JSON);
      }
    }

    // B. ENDPOINT TRẢ GEOJSON CHUẨN THUẦN (TEXT MIMETYPE TRÁNH REDIRECT 302)
    if (action === "getJson") {
      return ContentService.createTextOutput(JSON.stringify({ "type": "FeatureCollection", "features": collectFeatures(ss) }))
        .setMimeType(ContentService.MimeType.TEXT);
    }

    // C. THÊM ĐIỂM MỚI TỪ BẢN ĐỒ (phase=HT: bổ sung hiện trạng | phase=QH: đề xuất quy hoạch mới)
    if (action === "addPoint") {
      var typeCode = params.type || "12-CSD";
      var name = params.name || "Công trình mới";
      var ward = sheetWard(params.ward) || "Thuận Hóa";
      var phase = String(params.phase || 'HT').toUpperCase() === 'QH' ? 'QH' : 'HT';

      var latStr = String(params.lat || '0').replace(',', '.');
      var lngStr = String(params.lng || '0').replace(',', '.');
      var size = parseCleanNumber(params.size);
      // Bán kính theo QCVN 01:2026 do máy chủ webapp tính (cấp đô thị / đơn vị ở, phường / xã); trống = không có vùng phục vụ
      var radius = parseCleanNumber(params.radius);

      // Điểm quy hoạch mới bắt buộc có diện tích để phân biệt với công trình chưa rõ quy mô (trừ trạm xe buýt, trụ sở PCCC)
      if (phase === 'QH' && size <= 0 && NO_AREA_TYPES.indexOf(typeCode) === -1) {
        return ContentService.createTextOutput(JSON.stringify({ "error": "Điểm quy hoạch mới cần diện tích > 0" }))
          .setMimeType(ContentService.MimeType.JSON);
      }

      var targetSheet = ensureInfraSheet(ss, typeCode);
      if (!targetSheet) targetSheet = ss.getSheets()[0];

      var data = targetSheet.getDataRange().getValues();
      var col = getColumnMap(data[0]);
      if (phase === 'QH' && col.quyMoQH < 0) {
        return ContentService.createTextOutput(JSON.stringify({ "error": "Tab " + targetSheet.getName() + " chưa có cột QuyMo_QH" }))
          .setMimeType(ContentService.MimeType.JSON);
      }

      var newId = nextIdForSheet(data, col.id, typeCode.split('-')[1]);
      var newRow = new Array(data[0].length).fill('');
      var setCell = function(key, value) { if (col[key] >= 0) newRow[col[key]] = value; };

      setCell('id', newId);
      setCell('name', name);
      setCell('ward', ward);
      setCell('nhom', sheetNhom(params.nhomHaTang));
      setCell('lat', "'" + latStr);
      setCell('lng', "'" + lngStr);
      // Chỉ ghi cột quy mô của giai đoạn đang đề xuất (QH: QuyMo_HT để trống = quy hoạch mới)
      if (phase === 'QH') setCell('quyMoQH', size);
      else setCell('quyMoHT', size);
      setCell('trangThai', false);
      setCell('thoiGian', currentTime);
      setCell('ghiChu', phase === 'QH' ? "Đề xuất quy hoạch mới từ GEE" : "Thêm mới từ GEE");

      targetSheet.appendRow(newRow);

      var lastRow = targetSheet.getLastRow();
      if (col.lat >= 0) targetSheet.getRange(lastRow, col.lat + 1).setNumberFormat("@");
      if (col.lng >= 0) targetSheet.getRange(lastRow, col.lng + 1).setNumberFormat("@");

      syncSheetsToGCS();

      return ContentService.createTextOutput(JSON.stringify({ "success": true, "id": newId, "phase": phase }))
        .setMimeType(ContentService.MimeType.JSON);
    }

    // D. ĐỀ XUẤT CHUYỂN ĐỔI CÔNG NĂNG
    if (action === "proposeConvert") {
      var targetId = params.id;
      var targetType = params.targetType;

      var csdSheet = findInfraSheet(ss, "12-CSD");

      var updated = false;
      if (csdSheet) {
        var data = csdSheet.getDataRange().getValues();
        var col = getColumnMap(data[0]);
        for (var r = 1; r < data.length; r++) {
          if (col.id >= 0 && String(data[r][col.id]).trim() === String(targetId).trim()) {
            if (col.trangThai >= 0) csdSheet.getRange(r + 1, col.trangThai + 1).setValue(false);
            if (col.thoiGian >= 0) csdSheet.getRange(r + 1, col.thoiGian + 1).setValue(currentTime);
            if (col.ghiChu >= 0) csdSheet.getRange(r + 1, col.ghiChu + 1).setValue("Đề xuất -> " + targetType);
            updated = true;
            break;
          }
        }
      }

      if (updated) {
        syncSheetsToGCS();
        return HtmlService.createHtmlOutput(
          "<h2 style='color:#d35400;font-family:sans-serif;'>🚀 ĐÃ GỬI ĐỀ XUẤT CHUYỂN ĐỔI CÔNG NĂNG!</h2>"
        );
      } else {
        return HtmlService.createHtmlOutput(
          "<h2 style='color:#c0392b;font-family:sans-serif;'>⚠️ KHÔNG TÌM THẤY MÃ KHU ĐẤT!</h2>"
        );
      }
    }

    // E. MẶC ĐỊNH: KHÔNG XÁC ĐỊNH ACTION
    return ContentService.createTextOutput(JSON.stringify({ "type": "FeatureCollection", "features": [] }))
      .setMimeType(ContentService.MimeType.JSON);

  } catch (err) {
    return ContentService.createTextOutput(JSON.stringify({"error": err.toString()}))
      .setMimeType(ContentService.MimeType.JSON);
  }
}

// Body POST: JSON thuần, JSON bị bọc thành chuỗi, hoặc form field payload=
// Query ?action= vẫn dùng được khi Google không đưa action vào body (đúng lỗi "Action không hợp lệ")
function parsePostBody(e) {
  var params = (e && e.parameter) || {};
  var post = e && e.postData;
  var raw = post ? String(post.contents || '') : '';
  if (!raw && post && typeof post.getDataAsString === 'function') {
    try { raw = String(post.getDataAsString() || ''); } catch (err) { raw = ''; }
  }

  function asObject(text) {
    if (!text) return null;
    var parsed;
    try { parsed = JSON.parse(text); } catch (err) { return null; }
    if (typeof parsed === 'string') {
      try { parsed = JSON.parse(parsed); } catch (err2) { return null; }
    }
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
  }

  var body = asObject(params.payload) || null;
  if (!body || !body.action) {
    var text = raw;
    if (text && text.charAt(0) !== '{' && text.charAt(0) !== '[') {
      var match = text.match(/(?:^|&)payload=([^&]*)/);
      if (match) {
        try { text = decodeURIComponent(match[1].replace(/\+/g, '%20')); } catch (err) { text = ''; }
      }
    }
    body = asObject(text) || body || {};
  }
  if (!body.action && params.action) body.action = String(params.action);
  return body;
}

// Tab gán hạ tầng hiện trạng từ thửa địa chính. Không nằm trong VALID_PREFIXES nên collectFeatures gọi appendHtFeatures riêng.
const HT_SHEET = "HaTangHienTrang";
const HT_HEADERS = ["ID_DoiTuong", "SoTo", "SoThua", "XaPhuong", "MaXa", "DiaChi", "Loai", "Ten_CongTrinh",
  "QuyMo", "DonVi", "DienTich", "TinhTrang", "GhiChu", "GhiChuNguoi", "Latitude", "Longitude", "Geojson",
  "NguoiGan", "ThoiGianCapNhat", "XaMoi", "Nhom_HaTang"];
const HT_TYPES = {
  "1-CV": "CV", "2-BDX": "BDX", "3-MN": "MN", "4-TH": "TH", "5-THCS": "THCS", "6-THPT": "THPT",
  "7-YT": "YT", "8-VH": "VH", "9-TM": "TM", "10-PCCC": "PCCC", "11-NT": "NT", "12-CSD": "CSD",
  "13-BUS": "BUS", "14-NOXH": "NOXH"
};
const HT_STATUS = { "hoatdong": "Đang hoạt động", "xuongcap": "Xuống cấp", "ngung": "Ngừng hoạt động" };

function htNorm(v) {
  var s = String(v == null ? "" : v).trim().toLowerCase().replace(/\s+/g, " ");
  if (/^\d+$/.test(s)) return String(parseInt(s, 10));
  return s;
}

function ensureHtSheet(ss) {
  var sheet = ss.getSheetByName(HT_SHEET);
  if (!sheet) {
    sheet = ss.insertSheet(HT_SHEET);
    sheet.getRange(1, 1, 1, HT_HEADERS.length).setValues([HT_HEADERS]).setFontWeight("bold");
    sheet.setFrozenRows(1);
    return sheet;
  }
  var headers = getSheetHeaders(sheet);
  var have = {};
  headers.forEach(function(h) { have[normalizeHeader(h)] = true; });
  var missing = HT_HEADERS.filter(function(h) { return !have[normalizeHeader(h)]; });
  if (missing.length) {
    ensureSheetSize(sheet, 1, headers.length + missing.length);
    sheet.getRange(1, headers.length + 1, 1, missing.length).setValues([missing]).setFontWeight("bold");
  }
  return sheet;
}

function htColMap(headers) {
  var map = {};
  headers.forEach(function(h, i) { map[normalizeHeader(h)] = i; });
  return map;
}

function htCell(row, col, key) {
  var i = col[normalizeHeader(key)];
  return i >= 0 ? row[i] : "";
}

function htPut(row, col, key, value) {
  var i = col[normalizeHeader(key)];
  if (i >= 0) row[i] = value;
}

function nextDcId(data, idIdx, prefix) {
  var max = 0;
  var re = new RegExp("^" + prefix + "-DC-(\\d+)$", "i");
  for (var i = 1; i < data.length; i++) {
    var m = String(data[i][idIdx] || "").trim().match(re);
    if (m) max = Math.max(max, parseInt(m[1], 10) || 0);
  }
  var n = max + 1;
  return prefix + "-DC-" + (n < 1000 ? ("00" + n).slice(-3) : String(n));
}

function htFindRow(data, col, soTo, soThua, xa) {
  var a = htNorm(soTo), b = htNorm(soThua), c = htNorm(xa);
  for (var i = 1; i < data.length; i++) {
    if (htNorm(htCell(data[i], col, "SoTo")) === a
      && htNorm(htCell(data[i], col, "SoThua")) === b
      && htNorm(htCell(data[i], col, "XaPhuong")) === c) return i;
  }
  return -1;
}

function htNote(body) {
  var bits = ["Gán từ thửa địa chính 2016: tờ " + body.soTo + ", thửa " + body.soThua + ", " + body.xaPhuong];
  bits.push("Tình trạng: " + (HT_STATUS[body.tinhTrang] || body.tinhTrang));
  if (Number(body.quyMo) > 0) bits.push("Quy mô: " + body.quyMo + (body.donVi ? " " + body.donVi : ""));
  if (body.ghiChu) bits.push(String(body.ghiChu));
  return bits.join(". ").slice(0, 500);
}

function saveHaTangHienTrang(body) {
  var loai = String(body.loai || "");
  var prefix = HT_TYPES[loai];
  if (!prefix) return { "error": "Loại công trình không hợp lệ" };
  if (!HT_STATUS[body.tinhTrang]) return { "error": "Tình trạng không hợp lệ" };
  var soTo = String(body.soTo || "").trim();
  var soThua = String(body.soThua || "").trim();
  var xa = String(body.xaPhuong || "").trim();
  var name = String(body.ten || "").trim();
  if (!soTo || !soThua || !xa) return { "error": "Thiếu số tờ, số thửa hoặc xã/phường" };
  if (!name) return { "error": "Thiếu tên công trình" };

  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ensureHtSheet(ss);
  var data = sheet.getDataRange().getValues();
  if (!data.length) data = [HT_HEADERS.slice()];
  var col = htColMap(data[0]);
  var rowIdx = htFindRow(data, col, soTo, soThua, xa);
  var idIdx = col[normalizeHeader("ID_DoiTuong")];
  var oldId = rowIdx > 0 ? String(htCell(data[rowIdx], col, "ID_DoiTuong") || "") : "";
  var id = (oldId.indexOf(prefix + "-DC-") === 0) ? oldId : nextDcId(data, idIdx, prefix);
  var width = Math.max(data[0].length, HT_HEADERS.length);
  var row = new Array(width).fill("");
  if (rowIdx > 0) row = data[rowIdx].slice();
  while (row.length < width) row.push("");

  var active = body.tinhTrang !== "ngung";
  htPut(row, col, "ID_DoiTuong", id);
  htPut(row, col, "SoTo", soTo);
  htPut(row, col, "SoThua", soThua);
  htPut(row, col, "XaPhuong", xa);
  htPut(row, col, "MaXa", String(body.maXa || ""));
  htPut(row, col, "DiaChi", String(body.diaChi || "").slice(0, 300));
  htPut(row, col, "Loai", loai);
  htPut(row, col, "Ten_CongTrinh", name.slice(0, 150));
  htPut(row, col, "QuyMo", body.quyMo === "" || body.quyMo == null ? "" : Number(body.quyMo));
  htPut(row, col, "DonVi", String(body.donVi || ""));
  htPut(row, col, "DienTich", Number(body.dienTich) || 0);
  htPut(row, col, "TinhTrang", body.tinhTrang);
  htPut(row, col, "GhiChu", htNote(body));
  htPut(row, col, "GhiChuNguoi", String(body.ghiChu || "").slice(0, 300));
  htPut(row, col, "Latitude", "'" + String(body.lat));
  htPut(row, col, "Longitude", "'" + String(body.lng));
  htPut(row, col, "Geojson", String(body.geojson || "").slice(0, 45000));
  htPut(row, col, "NguoiGan", String(body.nguoi || "").slice(0, 120));
  htPut(row, col, "ThoiGianCapNhat", Utilities.formatDate(new Date(), "Asia/Ho_Chi_Minh", "dd/MM/yyyy HH:mm"));
  htPut(row, col, "XaMoi", String(body.xaMoi || ""));
  htPut(row, col, "Nhom_HaTang", body.nhom === "Cấp đô thị" ? "Cấp đô thị" : "Cấp đơn vị ở");

  var updated = rowIdx > 0;
  var sheetRow;
  if (updated) {
    ensureSheetSize(sheet, rowIdx + 1, row.length);
    sheet.getRange(rowIdx + 1, 1, 1, row.length).setValues([row]);
    sheetRow = rowIdx + 1;
  } else {
    sheet.appendRow(row);
    sheetRow = sheet.getLastRow();
  }
  var latCol = col[normalizeHeader("Latitude")];
  var lngCol = col[normalizeHeader("Longitude")];
  if (latCol >= 0) sheet.getRange(sheetRow, latCol + 1).setNumberFormat("@");
  if (lngCol >= 0) sheet.getRange(sheetRow, lngCol + 1).setNumberFormat("@");
  syncSheetsToGCS();
  return { "success": true, "id": id, "updated": updated, "active": active };
}

function deleteHaTangHienTrang(body) {
  var soTo = String(body.soTo || "").trim();
  var soThua = String(body.soThua || "").trim();
  var xa = String(body.xaPhuong || "").trim();
  if (!soTo || !soThua || !xa) return { "error": "Thiếu số tờ, số thửa hoặc xã/phường" };
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName(HT_SHEET);
  if (!sheet || sheet.getLastRow() < 2) return { "error": "Thửa này chưa được gán hạ tầng" };
  var data = sheet.getDataRange().getValues();
  var col = htColMap(data[0]);
  var rowIdx = htFindRow(data, col, soTo, soThua, xa);
  if (rowIdx < 0) return { "error": "Thửa này chưa được gán hạ tầng" };
  var id = String(htCell(data[rowIdx], col, "ID_DoiTuong") || "");
  sheet.deleteRow(rowIdx + 1);
  syncSheetsToGCS();
  return { "success": true, "id": id };
}

function listHaTangHienTrang() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName(HT_SHEET);
  if (!sheet || sheet.getLastRow() < 2) return { "success": true, "rows": [] };
  var data = sheet.getDataRange().getValues();
  var col = htColMap(data[0]);
  var rows = [];
  for (var i = 1; i < data.length && rows.length < 2000; i++) {
    var soTo = String(htCell(data[i], col, "SoTo") || "").trim();
    var soThua = String(htCell(data[i], col, "SoThua") || "").trim();
    if (!soTo && !soThua) continue;
    var geom = null;
    try { geom = JSON.parse(String(htCell(data[i], col, "Geojson") || "")); } catch (e) { geom = null; }
    if (geom && geom.type !== "Polygon" && geom.type !== "MultiPolygon") geom = null;
    rows.push({
      id: String(htCell(data[i], col, "ID_DoiTuong") || ""),
      soTo: soTo,
      soThua: soThua,
      xaPhuong: String(htCell(data[i], col, "XaPhuong") || ""),
      maXa: String(htCell(data[i], col, "MaXa") || ""),
      diaChi: String(htCell(data[i], col, "DiaChi") || ""),
      loai: String(htCell(data[i], col, "Loai") || ""),
      ten: String(htCell(data[i], col, "Ten_CongTrinh") || ""),
      quyMo: htCell(data[i], col, "QuyMo"),
      donVi: String(htCell(data[i], col, "DonVi") || ""),
      dienTich: htCell(data[i], col, "DienTich"),
      tinhTrang: String(htCell(data[i], col, "TinhTrang") || ""),
      ghiChu: String(htCell(data[i], col, "GhiChu") || ""),
      ghiChuNguoi: String(htCell(data[i], col, "GhiChuNguoi") || ""),
      lat: parseCoordinate(htCell(data[i], col, "Latitude"), 90),
      lng: parseCoordinate(htCell(data[i], col, "Longitude"), 180),
      geometry: geom,
      nguoi: String(htCell(data[i], col, "NguoiGan") || ""),
      thoiGian: String(htCell(data[i], col, "ThoiGianCapNhat") || ""),
      xaMoi: String(htCell(data[i], col, "XaMoi") || ""),
      nhom: String(htCell(data[i], col, "Nhom_HaTang") || "")
    });
  }
  return { "success": true, "rows": rows };
}

// Điểm hạ tầng hiện trạng từ tab HaTangHienTrang → infrastructure_hue.json (độ phủ, vùng phục vụ).
// QuyMo_QH để trống: công trình chỉ có ở hiện trạng. Ngừng hoạt động ghi TrangThai FALSE, không tính độ phủ.
function appendHtFeatures(ss, features) {
  try {
    var sheet = ss.getSheetByName(HT_SHEET);
    if (!sheet || sheet.getLastRow() < 2) return;
    var data = sheet.getDataRange().getValues();
    var col = htColMap(data[0]);
    if (col[normalizeHeader("ID_DoiTuong")] == null || col[normalizeHeader("Latitude")] == null) return;
    var count = 0;
    for (var i = 1; i < data.length; i++) {
      var id = String(htCell(data[i], col, "ID_DoiTuong") || "").trim();
      var name = String(htCell(data[i], col, "Ten_CongTrinh") || "").trim();
      if (!id || !name) continue;
      var lat = parseCoordinate(htCell(data[i], col, "Latitude"), 90);
      var lng = parseCoordinate(htCell(data[i], col, "Longitude"), 180);
      if (!lat || !lng) continue;
      var loai = String(htCell(data[i], col, "Loai") || "");
      var active = String(htCell(data[i], col, "TinhTrang") || "") !== "ngung";
      var ward = String(htCell(data[i], col, "XaMoi") || htCell(data[i], col, "XaPhuong") || "");
      count++;
      features.push({
        "type": "Feature",
        "geometry": { "type": "Point", "coordinates": [lng, lat] },
        "properties": {
          "ID_DoiTuong": id,
          "Ten_CongTrinh": name,
          "Ten_XaPhuong": ward,
          "Nhom_HaTang": String(htCell(data[i], col, "Nhom_HaTang") || ""),
          "QuyMo_HT": parseOptionalNumber(htCell(data[i], col, "DienTich")),
          "QuyMo_QH": null,
          "QuyMo_S": parseCleanNumber(htCell(data[i], col, "DienTich")),
          "Ten_QH": "",
          "TrangThai": active ? "TRUE" : "FALSE",
          "ThoiGianCapNhat": String(htCell(data[i], col, "ThoiGianCapNhat") || ""),
          "GhiChu": String(htCell(data[i], col, "GhiChu") || ""),
          "Tab": loai
        }
      });
    }
    if (count) Logger.log("✓ Tab '" + HT_SHEET + "': Đóng gói " + count + " điểm!");
  } catch (err) {
    Logger.log("⚠ HaTangHienTrang: " + err);
  }
}

// Tab chỉ tiêu đô thị và công trình kiến trúc. Tên tab Dong xác nhận: ChiTieuDoThi, KienTruc.
// Không nằm trong VALID_PREFIXES nên syncSheetsToGCS không đóng gói vào infrastructure_hue.json.
var CHI_TIEU_SHEET = "ChiTieuDoThi";
var KIEN_TRUC_SHEET = "KienTruc";
var CANBO_SHEET = "CanBo";
var CHO_DUYET_SHEET = "ChoDuyet";
var CHO_DUYET_HEADERS = ["Id", "Email", "HoTen", "DonVi", "Loai", "DoAn", "TrangThai", "ThoiGian", "LyDo", "Gcs", "TomTat"];
var CHO_DUYET_KINDS = { "chi-tieu": true, "kien-truc": true, "su-dung-dat": true, "hien-trang": true, "ranh-gioi": true, "ban-ve": true, "van-ban": true, "quy-che": true, "du-an": true, "so-tay-dccb": true };
var CHI_TIEU_HEADERS = ["UnitKey", "UnitType", "UnitCode", "UnitName", "Field", "Value", "Officer", "ThoiGianCapNhat"];
var KIEN_TRUC_HEADERS = ["ID_DoiTuong", "Ten_CongTrinh", "Ten_XaPhuong", "Nhom_HaTang", "Latitude", "Longitude", "QuyMo_HT", "QuyMo_QH", "BanKinh", "TrangThai", "ThoiGianCapNhat", "Note", "Loai", "KhuVuc", "LinkAnh", "Link3D"];

function ensureNamedSheet(ss, name, headers) {
  var sheet = ss.getSheetByName(name);
  if (!sheet) {
    sheet = ss.insertSheet(name);
    sheet.getRange(1, 1, 1, headers.length).setValues([headers]).setFontWeight("bold");
    sheet.setFrozenRows(1);
  }
  return sheet;
}

function canBoUnitLabels_() {
  return [
    "tp:TP — Toàn thành phố",
    "dothi:trung-tam — Khu vực đô thị trung tâm",
    "dothi:huong-thuy — Khu vực đô thị Hương Thủy",
    "dothi:huong-tra — Khu vực đô thị Hương Trà",
    "dothi:phong-dien — Quy hoạch chung đô thị Phong Điền",
    "dothi:chan-may — Quy hoạch chung đô thị Chân Mây",
    "dothi:a-luoi — Quy hoạch chung đô thị A Lưới",
    "dothi:quang-dien — Quy hoạch chung đô thị Quảng Điền",
    "dothi:vinh-thanh — Đô thị Vinh Thanh",
    "dothi:phu-da — Đô thị Phú Đa",
    "dothi:loc-son — Đô thị Lộc Sơn",
    "dothi:khe-tre — Quy hoạch chung đô thị Khe Tre",
    "dothi:sia — Đô thị Sịa",
    "dothi:phu-loc — Đô thị Phú Lộc",
    "dothi:lang-co — Đô thị Lăng Cô",
    "dothi:vinh-hien — Đô thị Vinh Hiền",
    "dothi:thanh-ha — Đô thị Thanh Hà",
    "dothi:hoa-chau — Đô thị Hóa Châu",
    "dothi:my-thuong — Đô thị Mỹ Thượng",
    "dothi:phu-ho — Quy hoạch chung đô thị Phú Hồ",
    "dothi:phu-vinh — Quy hoạch chung đô thị Phú Vinh",
    "dothi:phu-vang — Quy hoạch chung đô thị Phú Vang",
    "dothi:hung-loc — Quy hoạch chung đô thị Hưng Lộc",
    "dothi:hue-core — Vùng đô thị lõi trung tâm",
    "dothi:hue-outer — Các vùng còn lại",
    "xa:an-cuu — Phường An Cựu",
    "xa:duong-no — Phường Dương Nỗ",
    "xa:hoa-chau — Phường Hóa Châu",
    "xa:huong-an — Phường Hương An",
    "xa:huong-thuy — Phường Hương Thủy",
    "xa:huong-tra — Phường Hương Trà",
    "xa:kim-long — Phường Kim Long",
    "xa:kim-tra — Phường Kim Trà",
    "xa:my-thuong — Phường Mỹ Thượng",
    "xa:phong-dinh — Phường Phong Dinh",
    "xa:phong-phu — Phường Phong Phú",
    "xa:phong-quang — Phường Phong Quảng",
    "xa:phong-thai — Phường Phong Thái",
    "xa:phong-dien — Phường Phong Điền",
    "xa:phu-bai — Phường Phú Bài",
    "xa:phu-xuan — Phường Phú Xuân",
    "xa:thanh-thuy — Phường Thanh Thủy",
    "xa:thuan-an — Phường Thuận An",
    "xa:thuan-hoa — Phường Thuận Hóa",
    "xa:thuy-xuan — Phường Thủy Xuân",
    "xa:vy-da — Phường Vỹ Dạ",
    "xa:a-luoi-1 — Xã A Lưới 1",
    "xa:a-luoi-2 — Xã A Lưới 2",
    "xa:a-luoi-3 — Xã A Lưới 3",
    "xa:a-luoi-4 — Xã A Lưới 4",
    "xa:a-luoi-5 — Xã A Lưới 5",
    "xa:binh-dien — Xã Bình Điền",
    "xa:chan-may-lang-co — Xã Chân Mây - Lăng Cô",
    "xa:dan-dien — Xã Đan Điền",
    "xa:hung-loc — Xã Hưng Lộc",
    "xa:khe-tre — Xã Khe Tre",
    "xa:long-quang — Xã Long Quảng",
    "xa:loc-an — Xã Lộc An",
    "xa:nam-dong — Xã Nam Đông",
    "xa:phu-ho — Xã Phú Hồ",
    "xa:phu-loc — Xã Phú Lộc",
    "xa:phu-vang — Xã Phú Vang",
    "xa:phu-vinh — Xã Phú Vinh",
    "xa:quang-dien — Xã Quảng Điền",
    "xa:vinh-loc — Xã Vinh Lộc"
  ];
}

// Cùng luật public/js/canBoGate.js. Email lấy từ token Google mà Cloud Run đã kiểm, không lấy Session.getActiveUser
// (doPost chạy bằng tài khoản web app, không phải người đang đăng nhập trên trình duyệt).
function canBoUnitId_(cell) {
  var raw = String(cell || "").replace(/^\s+|\s+$/g, "");
  if (!raw) return "";
  return raw.split(" — ")[0].replace(/^\s+|\s+$/g, "");
}

function canBoStatusOn_(value) {
  return value === true || String(value == null ? "" : value).replace(/^\s+|\s+$/g, "").toUpperCase() === "TRUE";
}

function ensureCanBoSheet(ss) {
  var headers = ["Họ tên", "SĐT", "Đơn vị công tác", "Email", "Trạng thái"];
  var sheet = ss.getSheetByName(CANBO_SHEET);
  if (!sheet) {
    sheet = ss.insertSheet(CANBO_SHEET);
    sheet.getRange(1, 1, 1, headers.length).setValues([headers]).setFontWeight("bold");
    sheet.setFrozenRows(1);
  }
  var labels = canBoUnitLabels_();
  var firstLabel = labels.length ? labels[0] : "";
  if (String(sheet.getRange(1, 7).getValue() || "") !== "Mã đơn vị" || String(sheet.getRange(2, 7).getValue() || "") !== firstLabel) {
    var rows = labels.map(function(label) { return [label]; });
    sheet.getRange(1, 7).setValue("Mã đơn vị").setFontWeight("bold");
    sheet.getRange(2, 7, rows.length, 1).setValues(rows);
    sheet.hideColumns(7);
  }
  var rule = SpreadsheetApp.newDataValidation().requireValueInRange(sheet.getRange(2, 7, labels.length, 1), true).setAllowInvalid(false).build();
  sheet.getRange(2, 3, 500, 1).setDataValidation(rule);
  var flag = SpreadsheetApp.newDataValidation().requireValueInList(["TRUE", "FALSE"], true).setAllowInvalid(false).build();
  sheet.getRange(2, 5, 500, 1).setDataValidation(flag);
  return sheet;
}

function canBoUnitsFor_(email) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ensureCanBoSheet(ss);
  var data = sheet.getDataRange().getValues();
  var want = String(email || "").replace(/^\s+|\s+$/g, "").toLowerCase();
  var units = [];
  var name = "";
  for (var r = 1; r < data.length; r++) {
    var mail = String(data[r][3] || "").replace(/^\s+|\s+$/g, "").toLowerCase();
    if (!want || mail !== want || !canBoStatusOn_(data[r][4])) continue;
    var id = canBoUnitId_(data[r][2]);
    if (!id || units.indexOf(id) >= 0) continue;
    if (!name) name = String(data[r][0] || "");
    units.push(id);
  }
  return { "name": name, "units": units };
}

function assertCanWrite_(email, unitKey, admin) {
  if (admin) return;
  if (!email) throw new Error("Chưa đăng nhập Google");
  var found = canBoUnitsFor_(email);
  if (found.units.indexOf(String(unitKey || "")) < 0) throw new Error("Email không được ghi đơn vị này");
}

function saveUrbanInputs(body) {
  assertCanWrite_(body.email, body.unitKey, body.admin);
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var sheet = ensureNamedSheet(ss, CHI_TIEU_SHEET, CHI_TIEU_HEADERS);
    var fields = body.fields && typeof body.fields === "object" ? body.fields : {};
    var keys = Object.keys(fields);
    var data = sheet.getDataRange().getValues();
    var index = {};
    for (var r = 1; r < data.length; r++) index[String(data[r][0]) + "\t" + String(data[r][4])] = r + 1;
    var now = new Date();
    var saved = 0;
    keys.forEach(function(field) {
      var value = String(fields[field] == null ? "" : fields[field]).slice(0, 40);
      var at = index[String(body.unitKey || "") + "\t" + field];
      var row = [body.unitKey || "", body.unitType || "", body.unitCode || "", body.unitName || "", field, value, body.officer || "", now];
      if (at) sheet.getRange(at, 1, 1, row.length).setValues([row]);
      else if (value) {
        sheet.appendRow(row);
        index[String(body.unitKey || "") + "\t" + field] = sheet.getLastRow();
      }
      if (value || at) saved++;
    });
    return { "success": true, "saved": saved };
  } finally {
    lock.releaseLock();
  }
}

function getUrbanInputs(body) {
  body = body || {};
  if (!body.admin && !body.email) throw new Error("Chưa đăng nhập Google");
  var allow = null;
  if (!body.admin) {
    var found = canBoUnitsFor_(body.email);
    allow = {};
    found.units.forEach(function(id) { allow[id] = true; });
  }
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName(CHI_TIEU_SHEET);
  if (!sheet || sheet.getLastRow() < 2) return { "success": true, "rows": [] };
  var data = sheet.getDataRange().getValues();
  var rows = [];
  for (var r = 1; r < data.length; r++) {
    if (!data[r][0] || !data[r][4] || !data[r][5]) continue;
    if (allow && !allow[String(data[r][0])]) continue;
    rows.push({
      "unitKey": String(data[r][0]),
      "field": String(data[r][4]),
      "value": String(data[r][5]),
      "officer": String(data[r][6] || "")
    });
  }
  return { "success": true, "rows": rows };
}

function addKienTruc(body) {
  assertCanWrite_(body.email, body.khuVuc, body.admin);
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var sheet = ensureNamedSheet(ss, KIEN_TRUC_SHEET, KIEN_TRUC_HEADERS);
    var data = sheet.getDataRange().getValues();
    var n = 1;
    for (var i = 1; i < data.length; i++) {
      var m = String(data[i][0] || "").match(/^KT-(\d+)$/);
      if (m && Number(m[1]) >= n) n = Number(m[1]) + 1;
    }
    var idNum = String(n);
    while (idNum.length < 3) idNum = "0" + idNum;
    var phase = String(body.phase || "HT").toUpperCase() === "QH" ? "QH" : "HT";
    var size = Number(body.size) || 0;
    var row = [
      "KT-" + idNum,
      body.name || "",
      sheetWard(body.ward) || "",
      sheetNhom(body.nhomHaTang),
      "'" + String(body.lat || ""),
      "'" + String(body.lng || ""),
      phase === "QH" ? "" : size,
      phase === "QH" ? size : "",
      body.radius || "",
      false,
      new Date(),
      "Công trình kiến trúc từ webapp",
      body.type || "",
      body.khuVuc || "",
      body.linkAnh || "",
      body.link3d || ""
    ];
    sheet.appendRow(row);
    var lastRow = sheet.getLastRow();
    sheet.getRange(lastRow, 5, 1, 2).setNumberFormat("@");
    return { "success": true, "id": row[0] };
  } finally {
    lock.releaseLock();
  }
}

function choDuyetId_(gcs) {
  var m = String(gcs || "").match(/^cho-duyet\/([a-f0-9]{32})\.json$/);
  if (!m) throw new Error("Đường dẫn chờ duyệt không hợp lệ");
  return m[1];
}

function choDuyetSheet_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName(CHO_DUYET_SHEET);
  if (!sheet) {
    sheet = ss.insertSheet(CHO_DUYET_SHEET);
    sheet.getRange(1, 1, 1, CHO_DUYET_HEADERS.length).setValues([CHO_DUYET_HEADERS]).setFontWeight("bold");
    sheet.setFrozenRows(1);
    var flag = SpreadsheetApp.newDataValidation().requireValueInList(["cho_duyet", "da_duyet", "tu_choi"], true).setAllowInvalid(false).build();
    sheet.getRange(2, 7, 500, 1).setDataValidation(flag);
  }
  return sheet;
}

function choDuyetRow_(values) {
  return {
    "id": String(values[0] || ""),
    "email": String(values[1] || ""),
    "name": String(values[2] || ""),
    "unit": String(values[3] || ""),
    "kind": String(values[4] || ""),
    "tenQH": String(values[5] || ""),
    "status": String(values[6] || ""),
    "time": values[7] || "",
    "reason": String(values[8] || ""),
    "gcs": String(values[9] || ""),
    "summary": String(values[10] || "")
  };
}

function addChoDuyet(body) {
  var kind = String(body.kind || "");
  if (!CHO_DUYET_KINDS[kind]) throw new Error("Loại hồ sơ không hợp lệ");
  // Đề xuất dự án / ĐCCB text sổ tay: mọi email Google đã xác thực phía Cloud Run; không khóa tab CanBo.
  if (kind === "du-an" || kind === "so-tay-dccb") {
    if (!body.email) throw new Error("Chưa đăng nhập Google");
  } else {
    assertCanWrite_(body.email, body.unit, false);
  }
  var id = choDuyetId_(body.gcs);
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var sheet = choDuyetSheet_();
    var data = sheet.getDataRange().getValues();
    for (var i = 1; i < data.length; i++) {
      if (String(data[i][0] || "") === id) throw new Error("Hồ sơ chờ duyệt đã có");
    }
    sheet.appendRow([
      id,
      String(body.email || "").toLowerCase(),
      String(body.name || "").slice(0, 80),
      String(body.unit || ""),
      String(body.kind || ""),
      String(body.tenQH || "").slice(0, 120),
      "cho_duyet",
      new Date(),
      "",
      String(body.gcs || ""),
      String(body.summary || "").slice(0, 180)
    ]);
    return { "success": true, "id": id };
  } finally {
    lock.releaseLock();
  }
}

function listChoDuyet(body) {
  if (!body || !body.admin) throw new Error("Chỉ quản trị xem hàng chờ");
  var sheet = choDuyetSheet_();
  if (sheet.getLastRow() < 2) return { "success": true, "rows": [] };
  var data = sheet.getDataRange().getValues();
  var rows = [];
  for (var r = 1; r < data.length; r++) {
    if (String(data[r][6] || "") !== "cho_duyet") continue;
    var row = choDuyetRow_(data[r]);
    delete row.gcs;
    rows.push(row);
    if (rows.length >= 100) break;
  }
  return { "success": true, "rows": rows };
}

function getChoDuyet(body) {
  if (!body || !body.admin) throw new Error("Chỉ quản trị xem hàng chờ");
  var id = String(body.id || "");
  if (!/^[a-f0-9]{32}$/.test(id)) throw new Error("Mã hàng chờ không hợp lệ");
  var sheet = choDuyetSheet_();
  var data = sheet.getDataRange().getValues();
  for (var r = 1; r < data.length; r++) {
    if (String(data[r][0] || "") === id) return { "success": true, "row": choDuyetRow_(data[r]) };
  }
  throw new Error("Không có hồ sơ chờ duyệt này");
}

function setChoDuyet(body) {
  if (!body || !body.admin) throw new Error("Chỉ quản trị xử lý hàng chờ");
  var status = String(body.status || "");
  if (status !== "da_duyet" && status !== "tu_choi") throw new Error("Trạng thái không hợp lệ");
  if (status === "tu_choi" && !String(body.lyDo || "").replace(/^\s+|\s+$/g, "")) throw new Error("Cần lý do từ chối");
  var id = String(body.id || "");
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var sheet = choDuyetSheet_();
    var data = sheet.getDataRange().getValues();
    for (var r = 1; r < data.length; r++) {
      if (String(data[r][0] || "") !== id) continue;
      if (String(data[r][6] || "") !== "cho_duyet") throw new Error("Hồ sơ đã được xử lý");
      var at = r + 1;
      sheet.getRange(at, 7).setValue(status);
      sheet.getRange(at, 9).setValue(String(body.lyDo || "").slice(0, 300));
      return { "success": true, "id": id, "status": status, "gcs": String(data[r][9] || "") };
    }
    throw new Error("Không có hồ sơ chờ duyệt này");
  } finally {
    lock.releaseLock();
  }
}

// 4. GHI HÀNG LOẠT (POST JSON, CHỈ MÁY CHỦ WEBAPP CÓ KHÓA API_SECRET)
function doPost(e) {
  try {
    var params = (e && e.parameter) || {};
    var secret = PropertiesService.getScriptProperties().getProperty("API_SECRET");
    if (!secret || params.key !== secret) return jsonOutput({ "error": "Sai khóa API" });

    var body = parsePostBody(e);
    var action = String(body.action || '');
    if (action === "importCadBatch") return jsonOutput(importCadBatch(body));
    if (action === "markWardNotes") return jsonOutput(markWardNotes(body));
    if (action === "fixWardNames") return jsonOutput(fixWardNames(body));
    if (action === "editInfraRow") return jsonOutput(editInfraRow(body));
    if (action === "sortInfraSheets") return jsonOutput(sortInfraSheets());
    if (action === "retypeInfraRow") return jsonOutput(retypeInfraRow(body));
    if (action === "deleteInfraRow") return jsonOutput(deleteInfraRow(body));
    if (action === "deleteInfraRows") return jsonOutput(deleteInfraRows(body));
    if (action === "deleteProject") return jsonOutput(deleteProject(body));
    if (action === "renameProject") return jsonOutput(renameProject(body));
    if (action === "setProjectLink") return jsonOutput(setProjectLink(body));
    if (action === "putBucketObject") return jsonOutput(putBucketObject(body));
    if (action === "putBucketPdf") return jsonOutput(putBucketPdf(body));
    if (action === "deleteBucketObject") return jsonOutput(deleteBucketObject(body));
    if (action === "saveRoads") return jsonOutput(saveRoads(body));
    if (action === "savePopEdits") return jsonOutput(savePopEdits(body));
    if (action === "saveSoTayEdits") return jsonOutput(saveSoTayEdits(body));
    if (action === "getSoTaySheet") return jsonOutput(getSoTaySheet());
    if (action === "upsertSoTayRow") return jsonOutput(upsertSoTayRow(body));
    if (action === "saveChungCu") return jsonOutput(saveChungCu(body));
    if (action === "saveNoxh") return jsonOutput(saveNoxh(body));
    if (action === "saveDrainage") return jsonOutput(saveDrainage(body));
    if (action === "saveBasins") return jsonOutput(saveBasins(body));
    if (action === "saveDrainArrows") return jsonOutput(saveDrainArrows(body));
    if (action === "saveHillshade") return jsonOutput(saveHillshade(body));
    if (action === "addPendingCad") return jsonOutput(addPendingCad(body));
    if (action === "removePendingCad") return jsonOutput(removePendingCad(body));
    if (action === "saveHaTangHienTrang") return jsonOutput(saveHaTangHienTrang(body));
    if (action === "deleteHaTangHienTrang") return jsonOutput(deleteHaTangHienTrang(body));
    if (action === "getHaTangHienTrang") return jsonOutput(listHaTangHienTrang());
    if (action === "scriptVersion") return jsonOutput({ "success": true, "script": SCRIPT_BUILD });
    if (action === "flushSheetsSync") return jsonOutput(flushSheetsSync(body));
    if (action === "runScheduledSheetsSync") return jsonOutput(flushSheetsSync(body));
    if (action === "addPendingPoints") {
      if (!Array.isArray(body.items) || !body.items.length) {
        return jsonOutput({ "error": "Không nhận được danh sách điểm. Deploy bản Code.gs này: Manage deployments → Edit → Version: New version." });
      }
      return jsonOutput(addPendingPoints(body));
    }
    // Tab ChiTieuDoThi và KienTruc do Dong xác nhận tên. Không thuộc 14 nhóm hạ tầng, không gọi syncSheetsToGCS.
    if (action === "saveUrbanInputs") return jsonOutput(saveUrbanInputs(body));
    if (action === "getUrbanInputs") return jsonOutput(getUrbanInputs(body));
    if (action === "getCanBo") return jsonOutput(canBoUnitsFor_(body.email));
    if (action === "addKienTruc") return jsonOutput(addKienTruc(body));
    if (action === "addChoDuyet") return jsonOutput(addChoDuyet(body));
    if (action === "listChoDuyet") return jsonOutput(listChoDuyet(body));
    if (action === "getChoDuyet") return jsonOutput(getChoDuyet(body));
    if (action === "setChoDuyet") return jsonOutput(setChoDuyet(body));
    return jsonOutput({ "error": "Action không hợp lệ: " + action });
  } catch (err) {
    return jsonOutput({ "error": err.toString() });
  }
}

/**
 * Nhập lô đất từ DXF/KML/KMZ. body = { phase: 'HT'|'QH', fileName, sync, items: [{ type, idPrefix, nhom, name, ward,
 * lat, lng, size, area, crossWard, layer, matchId, geometry, stages, plan }] }
 * - plan: { floors, coverage, far } chỉ tiêu quy hoạch lô → cột TangCao / MatDoXD / HeSoSDD (tab chưa có cột thì tự thêm)
 * - stages: [{ phase, size, area, point, crossWard, layer, geometry }] — 1 giai đoạn, hoặc 2 (lô HT + QH cùng vị trí,
 *   tên layer theo TT16); không có stages thì 1 giai đoạn = body.phase với size / area / geometry của item
 * - matchId có trong Sheet → cập nhật tọa độ, phường, quy mô các giai đoạn đang nhập; không có → thêm dòng mới
 * - File HT-*.dxf ghi mọi lô vào QuyMo_HT; file QH-*.dxf ghi mọi lô vào QuyMo_QH (kể cả layer có tiền tố HT)
 * - Trùng điểm: giữ tên trên Sheet, ghi đè lat/lng bằng tâm polygon mới; Ten_QH và Geojson lấy từ file
 * - Layer không thuộc nhóm hạ tầng: webapp ghi projects/<slug>/su-dung-dat.json hoặc hien-trang.json, không gửi lands (skipDxf = true)
 * - sync = false: chưa đẩy infrastructure_hue.json. syncCad = false: không dựng lại cad_parcels.json
 * - lotIds: mã lô cùng thứ tự items (null nếu bỏ qua) để webapp gắn ranh vào file đồ án
 */
// Tách Ten_QH → TenDayDu / TenRutGon. Giữ cùng public/js/projectNames.js.
// Tách Ten_QH thành tên đầy đủ (TenDayDu) và tên rút gọn (TenRutGon).
// Ten_QH giữ làm khóa đồng bộ Sheet / bucket / bản đồ. Cùng quy tắc với public/js/projectNames.js.

const KIND_LABEL = {
  QHCT: 'Quy hoạch chi tiết',
  QHC: 'Quy hoạch chung',
  QHPK: 'Quy hoạch phân khu'
};

const KIND_RULES = [
  { re: /^qhct\s*\(\s*1\s*\/\s*2\.?000\s*\)\s*/i, kind: 'QHCT', scale: '1/2.000' },
  { re: /^qhct\b[\s.:–—-]*/i, kind: 'QHCT', scale: '' },
  { re: /^qhc(?![a-zđ])[\s.:–—-]*/i, kind: 'QHC', scale: '' },
  { re: /^qhpk\b[\s.:–—_]*/i, kind: 'QHPK', scale: '' }
];

const SMALL_WORDS = new Set(['và', 'của', 'các', 'tại', 'thuộc', 'cho', 'với', 'theo', 'đến', 'trên', 'trong', 'về']);
const SHORT_MAX = 46;

const NAME_OVERRIDE = {
  saigoncm: {
    tenDayDu: 'Quy hoạch phân khu Khu phi thuế quan Sài Gòn – Chân Mây',
    tenRutGon: 'Phi thuế quan SG–CM'
  },
  'qhpk tt phía nam': {
    tenDayDu: 'Trung tâm phía Nam thành phố Huế',
    tenRutGon: 'TT phía Nam'
  },
  'qhp~1': { tenDayDu: 'QHP~1', tenRutGon: 'QHP~1' }
};

function squash(s) {
  return String(s || '').normalize('NFC').replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
}

function foldKey(s) {
  return squash(s).toLowerCase();
}

function capFirst(s) {
  const t = squash(s);
  if (!t) return '';
  return t.charAt(0).toLocaleUpperCase('vi') + t.slice(1);
}

function titleCaseIfShouting(s) {
  if (!s || s !== s.toUpperCase() || !/\p{L}/u.test(s)) return s;
  return s.toLocaleLowerCase('vi').split(' ').map((w, i) => {
    const bare = w.replace(/^[("«]+|[)"».,]+$/g, '');
    if (i && SMALL_WORDS.has(bare)) return w.toLocaleLowerCase('vi');
    return w.charAt(0).toLocaleUpperCase('vi') + w.slice(1);
  }).join(' ');
}

function restoreRomans(s) {
  return s.replace(/(^|[\s,;/(–—-])(i{1,3}|iv|vi{0,3}|ix|x)(?=$|[\s,;/)–—-])/gi, (m, pre, num) => pre + num.toUpperCase());
}

function fixSpell(s) {
  return s
    .replace(/Thuỷ/g, 'Thủy').replace(/thuỷ/g, 'thủy')
    .replace(/\bPhia\b/g, 'Phía').replace(/\bphia\b/g, 'phía')
    .replace(/(^|[\s–])Tay\b/g, '$1Tây')
    .replace(/\bthue\b/gi, (m) => (m[0] === 'T' ? 'Thuế' : 'thuế'))
    .replace(/di lịch/gi, 'du lịch')
    .replace(/\bSG\s*[-–]\s*CM\b/g, 'Sài Gòn – Chân Mây')
    .replace(/\bHue\b/g, 'Huế')
    .replace(/\s+[–—-]\s*$/g, '')
    .replace(/(\S)\s*-\s*(\S)/g, '$1 – $2');
}

function unwrapSlug(raw) {
  const s = squash(raw);
  if (!/^[A-Za-z0-9]+(?:_[A-Za-z0-9]+)+$/.test(s)) return s;
  return s
    .replace(/_/g, ' ')
    .replace(/([a-zà-ỹ])([A-ZĐ])/g, '$1 $2')
    .replace(/([A-ZĐ]+)([A-ZĐ][a-zà-ỹ])/g, '$1 $2');
}

function expandTt(rest) {
  return /^phú lộc\b/i.test(rest.trim()) ? 'thị trấn' : 'trung tâm';
}

function expandBody(body) {
  let s = body.replace(/\bXD\b/g, 'xây dựng');
  s = s.replace(/\bKCN\b/g, 'khu công nghiệp');
  s = s.replace(/\bKDL\b/g, 'khu du lịch');
  s = s.replace(/\bKĐT\b/g, 'khu đô thị');
  s = s.replace(/\bĐTM\b/g, 'đô thị mới');
  s = s.replace(/\bTP\b/g, 'thành phố');
  s = s.replace(/\bTT\b/g, (m, offset, str) => expandTt(str.slice(offset + m.length)));
  s = s.replace(/^(?:qh|qhc|qhct|qhpk)\s+(?:chi tiết\s+)?/i, '');
  if (/^[A-Za-zĐ]$/.test(s)) s = `khu ${s.toUpperCase()}`;
  else if (/^[A-Za-zĐ]\s*[–,]/.test(s)) s = `khu ${s.charAt(0).toUpperCase()}${s.slice(1)}`;
  return squash(s);
}

function buildFull(kind, scale, body) {
  const label = KIND_LABEL[kind] || '';
  let rest = expandBody(body);
  if (!rest) return label || '';
  if (/quy hoạch\s+(chi tiết|phân khu|chung)/i.test(rest)) return capFirst(restoreRomans(rest));
  let lead = '';
  const adj = rest.match(/^(điều chỉnh(?:\s+cục bộ)?)\s+/i);
  if (adj) {
    lead = `${capFirst(adj[1])} `;
    rest = rest.slice(adj[0].length);
  }
  rest = capFirst(rest);
  const scaleTxt = scale ? ` tỷ lệ ${scale}` : '';
  return capFirst(restoreRomans(squash(`${lead}${label}${scaleTxt} ${rest}`)));
}

function swapPrefix(s, from, to) {
  const low = s.toLocaleLowerCase('vi');
  const f = from.toLocaleLowerCase('vi');
  if (!low.startsWith(f)) return s;
  const next = s.charAt(f.length);
  if (next && !/[\s,–—-]/.test(next)) return s;
  return to + s.slice(f.length);
}

function compressShort(s) {
  const rules = [
    ['khu dịch vụ du lịch', 'KDL'],
    ['khu công nghiệp', 'KCN'],
    ['khu du lịch', 'KDL'],
    ['khu đô thị', 'KĐT'],
    ['khu trung tâm', 'TT'],
    ['trung tâm', 'TT'],
    ['khu phi thuế quan', 'Phi thuế quan']
  ];
  return rules.reduce((out, [from, to]) => swapPrefix(out, from, to), s);
}

function endingPlace(body) {
  const core = squash(body).split(/\s+thuộc\s+/i)[0].split(/\s+tại\s+/i)[0];
  const m = core.match(/(?:^|[\s–,])([A-ZĐ][\p{L}']+(?:\s+[A-ZĐ][\p{L}']+){1,2})\s*$/u);
  if (!m) return '';
  const place = m[1].replace(/^(?:Phường|Xã|Thị trấn|Khu)\s+/u, '');
  if (/^(?:Khu|Phường|Xã|Quy hoạch|Xây|Dựng|Dịch|Vụ|Phụ|Trợ)$/iu.test(place)) return '';
  return place;
}

function placeNames(text) {
  return [...String(text || '').matchAll(/(?:phường|xã|thị trấn)\s+([\p{L}]+(?:\s+[\p{L}]+){0,1})/giu)]
    .map(m => capFirst(m[1].replace(/\s+và$/i, '').trim()))
    .filter(n => n && !/^(?:và|các|khu)$/i.test(n));
}

function clip(s) {
  s = squash(s);
  if (s.length <= SHORT_MAX) return s;
  const cut = s.slice(0, SHORT_MAX);
  const at = cut.lastIndexOf(' ');
  return (at > 16 ? cut.slice(0, at) : cut).trim();
}

function buildShort(body, scale, shouted) {
  const adjusted = /^(điều chỉnh|Điều chỉnh)\b/.test(body);
  let s = squash(body)
    .replace(/\bXD\b/g, 'xây dựng')
    .replace(/^(?:qh|qhc|qhct|qhpk)\s+(?:chi tiết\s+)?/i, '')
    .replace(/^(điều chỉnh\s+)?(cục bộ\s+)?/i, '')
    .replace(/^(quy hoạch\s+)?(phân khu|chi tiết|chung)\s*/i, '')
    .replace(/^[\s,;:–—-]+/, '')
    .replace(/^(xây dựng\s+)?/i, '')
    .replace(/^tỷ lệ\s+1\s*\/\s*[\d.]+\s*/i, '')
    .replace(/\s+đến năm\s+.*/i, '')
    .replace(/\s*\(\s*1\s*\/\s*[\d.]+\s*\)/g, '')
    .replace(/\s*\((?![^)]*20\d{2})[^)]*\)/g, '');
  const year = (s.match(/\(\s*20\d{2}\s*\)/) || [''])[0];
  s = squash(s.replace(/\s*\(\s*20\d{2}\s*\)/g, ''));
  const placeAt = s.match(/\btại\s+((?:phường|xã|thị trấn)\s+.+)$/i);
  s = s.split(/\s+thuộc\s+/i)[0];
  s = s.split(/\s+tại\s+/i)[0];
  s = squash(s).replace(/^[\s,;:–—-]+/, '');
  const bits = s.split(/\s*,\s*/);
  if (bits.length > 1 && bits[0].length > 12 && !/^[IVX\d]+$/i.test(bits[1]) && !/^\d/.test(bits[1])) {
    const ward = bits.slice(1).join(', ').match(/phường\s+([\p{L}]+(?:\s+[\p{L}]+){0,1})/iu);
    s = ward ? `${bits[0]} – ${capFirst(ward[1].trim())}` : bits[0];
  }
  s = s.split(/\s+kết hợp\s+/i)[0];
  s = s.split(/\s+và các\s+/i)[0];
  s = s.split(/\s+hàng hóa\s+/i)[0];
  s = s.replace(/\s+trục trung tâm(?:\s+khu\s+du\s+lịch)?\s+/i, ' ');
  s = s.replace(/\s+–\s+phường\s+/gi, ' – ');
  const dash = s.split(/\s+–\s+/);
  if (dash.length > 1 && /^(khu|phường|xã|thị trấn|thành phố)(?=\s|$)/i.test(dash[1]) && dash[0].length >= 8) s = dash[0];
  s = squash(s).replace(/^khu vực\s+/i, '').replace(/^phường\s+/i, '').replace(/\s+và phường\s+/gi, ' – ').replace(/^Khu (phía\s+)/i, '$1').replace(/^[\s,;:–—-]+/, '');
  if (/sân g[oô]n/i.test(body)) {
    const places = [...new Set(placeNames(body))];
    if (places.length) s = `Sân gôn ${places.join(' – ')}`;
    else if (s.length > 28) {
      const golfAt = s.match(/sân g[oô]n\b.*/i);
      if (golfAt) s = capFirst(golfAt[0]);
    }
  }
  if (/^[A-Za-zĐ]$/.test(s)) s = `Khu ${s.toUpperCase()}`;
  else if (/^[A-Za-zĐ]\s*,/.test(s)) {
    const rest = squash(s.replace(/^[A-Za-zĐ]\s*,\s*/, ''));
    s = `Khu ${s.charAt(0).toUpperCase()}${rest ? ` – ${rest}` : ''}`;
  } else if (/^[A-Za-zĐ]\s*–/.test(s)) s = `Khu ${capFirst(s)}`;
  else s = capFirst(s);
  s = compressShort(s);
  if (/thuộc\s+khu đô thị mới\s+an vân dương/i.test(body) && !/an vân dương/i.test(s)) s = `${s} – An Vân Dương`;
  const tail = shouted ? '' : endingPlace(body);
  const tailLast = tail ? tail.split(/\s+/).pop() : '';
  if (tail && tailLast && !s.toLocaleLowerCase('vi').includes(tailLast.toLocaleLowerCase('vi'))) {
    if (/nghỉ dưỡng$/i.test(s)) s = s.replace(/nghỉ dưỡng$/i, tail);
    else if (`${s} – ${tail}`.length <= SHORT_MAX) s = `${s} – ${tail}`;
  }
  if (placeAt) {
    const missing = [...new Set(placeNames(placeAt[1]))].filter(n => !s.toLocaleLowerCase('vi').includes(n.toLocaleLowerCase('vi')));
    if (missing.length) {
      s = s.replace(/\s+sinh thái và nghỉ dưỡng ven biển$/i, ' ven biển');
      s = `${s} – ${missing.join(' – ')}`;
    }
  }
  const y = year.replace(/[()\s]/g, '');
  const marks = [y, scale].filter(Boolean);
  if (marks.length) s = `${s} (${marks.join(', ')})`;
  if (adjusted && !/điều chỉnh/i.test(s)) s = `${s} (điều chỉnh)`;
  return clip(s);
}

function splitProjectName(raw) {
  const original = squash(raw);
  if (!original) return { tenDayDu: '', tenRutGon: '' };
  const preset = NAME_OVERRIDE[foldKey(original)];
  if (preset) return { tenDayDu: preset.tenDayDu, tenRutGon: preset.tenRutGon };

  let s = unwrapSlug(original)
    .replace(/^\d+[.)]?\s+/, '')
    .replace(/^\d+\s+(?=điều chỉnh|quy hoạch)/i, '');
  const shouted = s === s.toUpperCase() && /\p{L}/u.test(s);
  s = restoreRomans(fixSpell(titleCaseIfShouting(s)));

  let kind = '';
  let scale = '';
  let body = s;
  for (const rule of KIND_RULES) {
    const m = body.match(rule.re);
    if (!m) continue;
    kind = rule.kind;
    scale = rule.scale;
    body = body.slice(m[0].length);
    break;
  }
  body = squash(body);
  const tenDayDu = kind ? buildFull(kind, scale, body) : capFirst(restoreRomans(fixSpell(body || original)));
  const tenRutGon = buildShort(body || original, scale, shouted) || tenDayDu || original;
  return { tenDayDu: tenDayDu || original, tenRutGon };
}

function namesOfProject(entry) {
  const tenQH = squash(entry && (entry.tenQH || entry.name));
  const split = splitProjectName(tenQH);
  return {
    tenQH,
    tenDayDu: squash(entry && entry.tenDayDu) || split.tenDayDu,
    tenRutGon: squash(entry && entry.tenRutGon) || split.tenRutGon
  };
}

function projectTitle(fileName) {
  var base = String(fileName || '').replace(/\.[^.]+$/, '').trim();
  var m = base.match(/^(?:RG|HT|QH)[\s_\-]+(.+)$/i);
  return String(m ? m[1] : base).slice(0, 120);
}

function filePhaseOf(fileName) {
  var base = String(fileName || '').replace(/\.[^.]+$/, '').trim();
  var m = base.match(/^(HT|QH)(?![A-Za-z])/i);
  return m ? m[1].toUpperCase() : null;
}

// Webapp tính THPT chung mã 4-TH; trên Sheet THPT có tab riêng 6-THPT
function sheetCodeOf(it) {
  return String(it.idPrefix || '').toUpperCase() === 'THPT' ? '6-THPT' : String(it.type || '');
}

function geoCell(geometry) {
  if (!geometry) return '';
  var text = JSON.stringify(geometry);
  return text.length > GEOJSON_MAX_CHARS ? '' : text;
}

/**
 * Lô vắt ranh phường: mỗi mảnh phường phụ 1 dòng <ID>.2, <ID>.3 (cùng tên, nhóm, đồ án, chỉ tiêu; quy mô = phần diện tích trong phường đó).
 * Dòng mảnh chỉ dùng tính diện tích chỉ tiêu phường (webapp không vẽ, không đếm thêm công trình).
 * Chỉ ghi quy mô các giai đoạn đang nhập; mảnh cũ không còn: xóa dòng nếu giai đoạn kia cũng trống, không thì chỉ xóa quy mô giai đoạn đang nhập.
 */
function writeWardSplits(c, id, it, stages, project, currentTime) {
  var phases = stages.map(function(st) { return st.phase; });
  var qColOf = function(ph) { return ph === 'QH' ? c.col.quyMoQH : c.col.quyMoHT; };
  var written = 0;
  (Array.isArray(it.splits) ? it.splits : []).forEach(function(sp) {
    var spStages = (sp.stages || []).filter(function(st) { return phases.indexOf(st.phase) >= 0; });
    if (!spStages.length) return;
    written++;
    var sid = id + '.' + (written + 1);
    var r = c.idRow[sid];
    var row = r === undefined ? new Array(c.data[0].length).fill('') : null;
    var set = row
      ? function(idx, v) { if (idx >= 0) row[idx] = v; }
      : function(idx, v) { if (idx >= 0) c.sheet.getRange(r + 1, idx + 1).setValue(v); };
    set(c.col.id, sid);
    set(c.col.name, it.name);
    set(c.col.ward, sheetWard(sp.ward));
    set(c.col.nhom, sheetNhom(it.nhom));
    set(c.col.lat, Number(sp.lat));
    set(c.col.lng, Number(sp.lng));
    spStages.forEach(function(st) { set(qColOf(st.phase), st.size); });
    set(c.col.tenQH, project);
    set(c.col.geojson, geoCell(spStages[0].geometry));
    set(c.col.trangThai, true);
    set(c.col.thoiGian, currentTime);
    set(c.col.ghiChu, "Phần trong " + sp.ward + " của lô " + id + " (tách ranh phường, chỉ tính diện tích chỉ tiêu phường)");
    eachPlanValue(it.plan, c.col, set);
    setLotCode(it, c.col, set);
    if (row) c.newRows.push(row);
  });
  var prefix = id + '.';
  Object.keys(c.idRow).forEach(function(rid) {
    if (rid.indexOf(prefix) !== 0) return;
    var n = Number(rid.slice(prefix.length));
    if (!(n >= 2) || n <= written + 1) return;
    var r = c.idRow[rid];
    var otherFilled = ['HT', 'QH'].some(function(ph) {
      var qc = qColOf(ph);
      return phases.indexOf(ph) < 0 && qc >= 0 && String(cellAt(c.data[r], qc)).trim() !== '';
    });
    if (!otherFilled) { c.staleRows.push(r); return; }
    phases.forEach(function(ph) { if (qColOf(ph) >= 0) c.sheet.getRange(r + 1, qColOf(ph) + 1).setValue(''); });
  });
}

function importCadBatch(body) {
  var items = Array.isArray(body.items) ? body.items : [];
  var phase = body.phase === 'QH' ? 'QH' : 'HT';
  var fileName = String(body.fileName || 'DXF');
  var filePhase = filePhaseOf(fileName);
  var project = projectTitle(fileName);
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var currentTime = Utilities.formatDate(new Date(), "Asia/Ho_Chi_Minh", "dd/MM/yyyy HH:mm:ss");
  var created = [], updated = [], skipped = [], polygons = [], lotIds = [];
  var landCount = 0;

  var needPlan = items.some(function(it) { return !!it.plan || !!it.lotCode; });
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var backup = readProjectBackup(ss, project);
    var ctx = {};
    var getCtx = function(typeCode) {
      if (ctx.hasOwnProperty(typeCode)) return ctx[typeCode];
      var sheet = ensureInfraSheet(ss, typeCode);
      if (!sheet) return (ctx[typeCode] = null);
      if (needPlan) ensurePlanColumns(sheet);
      var data = sheet.getDataRange().getValues();
      var col = getColumnMap(data[0]);
      var idRow = {};
      for (var r = 1; r < data.length; r++) {
        var rid = String(cellAt(data[r], col.id) || '').trim();
        if (rid) idRow[rid] = r;
      }
      return (ctx[typeCode] = { sheet: sheet, data: data, col: col, idRow: idRow, maxNum: {}, newRows: [], staleRows: [] });
    };
    var nextId = function(c, prefix) {
      if (!c.maxNum.hasOwnProperty(prefix)) c.maxNum[prefix] = maxIdNumber(c.data, c.col.id, prefix);
      c.maxNum[prefix]++;
      return formatId(prefix, c.maxNum[prefix]);
    };

    items.forEach(function(it) {
      var c = getCtx(sheetCodeOf(it));
      if (!c || c.col.id < 0 || c.col.lat < 0 || c.col.lng < 0) {
        skipped.push(it.layer + ": không có tab " + it.type + " hợp lệ");
        lotIds.push(null);
        return;
      }
      var stages = Array.isArray(it.stages) && it.stages.length ? it.stages
        : [{ phase: phase, size: it.size, area: it.area, point: it.point, crossWard: it.crossWard, layer: it.layer, geometry: it.geometry }];
      if (filePhase && stages.length) {
        stages = [stages[0]];
        stages[0].phase = filePhase;
      }
      var qCols = [];
      for (var k = 0; k < stages.length; k++) {
        stages[k].phase = stages[k].phase === 'QH' ? 'QH' : 'HT';
        var qc = stages[k].phase === 'QH' ? c.col.quyMoQH : c.col.quyMoHT;
        if (qc < 0) {
          skipped.push(it.layer + ": tab " + c.sheet.getName() + " thiếu cột QuyMo_" + stages[k].phase);
          lotIds.push(null);
          return;
        }
        qCols.push(qc);
      }

      var note = "Nhập từ file " + fileName + " (" + stages.map(function(st) {
        return "layer " + st.layer + " → QuyMo_" + st.phase
          + (st.point ? ", dạng điểm, chưa có diện tích" : "")
          + (st.crossWard ? ", vắt ranh phường, diện tích thật " + st.area + " m²" : "");
      }).join("; ") + ")";
      var splitWards = (Array.isArray(it.splits) ? it.splits : []).map(function(sp) { return sp.ward; });
      if (splitWards.length) note += "; vắt ranh phường: phần trong " + splitWards.join(", ") + " ghi dòng ID hậu tố .2, .3";
      var r = it.matchId ? c.idRow[it.matchId] : undefined;
      var id;

      if (r !== undefined) {
        // Cập nhật từng ô (không ghi đè cả dòng để giữ công thức/định dạng sẵn có)
        id = it.matchId;
        var sheetRow = r + 1;
        // Dòng đã thuộc đồ án này (do đồ án tạo hoặc đã sao lưu ở lần nhập trước) thì không sao lưu lại
        if (String(cellAt(c.data[r], c.col.tenQH) || '').trim() !== project) snapshotRow(backup, c, r, project, currentTime);
        var prevNote = String(cellAt(c.data[r], c.col.ghiChu) || '').trim();
        c.sheet.getRange(sheetRow, c.col.lat + 1).setValue(Number(it.lat));
        c.sheet.getRange(sheetRow, c.col.lng + 1).setValue(Number(it.lng));
        if (c.col.ward >= 0) c.sheet.getRange(sheetRow, c.col.ward + 1).setValue(sheetWard(it.ward));
        if (c.col.nhom >= 0) c.sheet.getRange(sheetRow, c.col.nhom + 1).setValue(sheetNhom(it.nhom));
        stages.forEach(function(st, k) { c.sheet.getRange(sheetRow, qCols[k] + 1).setValue(st.size); });
        if (c.col.tenQH >= 0) c.sheet.getRange(sheetRow, c.col.tenQH + 1).setValue(project);
        var geomText = geoCell(stages[0] && stages[0].geometry);
        if (c.col.geojson >= 0 && geomText) c.sheet.getRange(sheetRow, c.col.geojson + 1).setValue(geomText);
        if (c.col.trangThai >= 0) c.sheet.getRange(sheetRow, c.col.trangThai + 1).setValue(true);
        if (c.col.thoiGian >= 0) c.sheet.getRange(sheetRow, c.col.thoiGian + 1).setValue(currentTime);
        if (c.col.ghiChu >= 0) c.sheet.getRange(sheetRow, c.col.ghiChu + 1).setValue(prevNote ? prevNote + " | " + note : note);
        eachPlanValue(it.plan, c.col, function(idx, v) { c.sheet.getRange(sheetRow, idx + 1).setValue(v); });
        setLotCode(it, c.col, function(idx, v) { c.sheet.getRange(sheetRow, idx + 1).setValue(v); });
        updated.push(id);
      } else {
        id = nextId(c, String(it.idPrefix || it.type.split('-')[1]));
        var row = new Array(c.data[0].length).fill('');
        var set = function(idx, value) { if (idx >= 0) row[idx] = value; };
        set(c.col.id, id);
        set(c.col.name, it.name);
        set(c.col.ward, sheetWard(it.ward));
        set(c.col.nhom, sheetNhom(it.nhom));
        set(c.col.lat, Number(it.lat));
        set(c.col.lng, Number(it.lng));
        stages.forEach(function(st, k) { set(qCols[k], st.size); });
        set(c.col.tenQH, project);
        set(c.col.geojson, geoCell(stages[0] && stages[0].geometry));
        set(c.col.trangThai, true);
        set(c.col.thoiGian, currentTime);
        set(c.col.ghiChu, note);
        eachPlanValue(it.plan, c.col, set);
        setLotCode(it, c.col, set);
        c.newRows.push(row);
        created.push(id);
      }
      writeWardSplits(c, id, it, stages, project, currentTime);
      lotIds.push(id);
      stages.forEach(function(st) {
        if (st.geometry) polygons.push({ id: id, layer: st.layer, area: st.area, geometry: st.geometry, phase: st.phase });
      });
    });

    // Dòng mới ghi 1 lần mỗi tab, chép định dạng + danh sách chọn (Nhom_HaTang, TrangThai) từ dòng dữ liệu cuối.
    // Xóa dòng mảnh phường cũ trước (từ dưới lên để chỉ số dòng phía trên không đổi)
    Object.keys(ctx).forEach(function(k) {
      var c = ctx[k];
      if (!c) return;
      c.staleRows.sort(function(a, b) { return b - a; }).forEach(function(r) { c.sheet.deleteRow(r + 1); });
      if (!c.newRows.length) return;
      var start = c.sheet.getLastRow() + 1;
      var n = c.newRows.length;
      var w = c.data[0].length;
      ensureSheetSize(c.sheet, start + n - 1, w);
      var target = c.sheet.getRange(start, 1, n, w);
      if (start > 2) {
        var template = c.sheet.getRange(start - 1, 1, 1, w);
        template.copyTo(target, SpreadsheetApp.CopyPasteType.PASTE_FORMAT, false);
        template.copyTo(target, SpreadsheetApp.CopyPasteType.PASTE_DATA_VALIDATION, false);
      }
      target.setValues(c.newRows);
    });
    sortSheetsByProject(Object.keys(ctx).map(function(k) { return ctx[k] && ctx[k].sheet; }).filter(Boolean));

    appendProjectBackup(ss, backup);
    upsertCadPolygons(ss, polygons, fileName, currentTime, filePhase || phase);
    landCount = body.skipDxf === true ? 0 : writeDxfLands(ss, body.lands, project, filePhase || phase, currentTime, body.landsReset === true);
    if (body.registry) upsertProjectRegistry(ss, project, fileName, body.registry, currentTime);
    SpreadsheetApp.flush();
  } finally {
    lock.releaseLock();
  }

  if (body.sync !== false) syncSheetsToGCS(body.syncCad !== false);
  return { "success": true, "created": created, "updated": updated, "skipped": skipped, "polygons": polygons.length, "lands": landCount, "lotIds": lotIds };
}

/**
 * Ghi hàng loạt điểm hiện trạng. Mạng lưới (xe buýt, PCCC, nghĩa trang): TrangThai = FALSE, nhóm Cấp đô thị.
 * Công trình thể thao 8-VH gửi kèm approved = true và nhom (Cấp đô thị / Cấp DVO), Note có nguồn OSM.
 * body = { items: [{ type, name, ward, lat, lng, size, radius, ref, nhom, note, approved }] }
 * ref (VD "OSM:node/123" hoặc "THUA:maxa/tờ/thửa") — dòng có Note chứa cùng ref thì bỏ qua.
 * keepWard = true thì giữ nguyên Ten_XaPhuong (kể cả tiền tố Phường/Xã), không rút gọn.
 */
function addPendingPoints(body) {
  var items = Array.isArray(body.items) ? body.items : [];
  if (!items.length) return { "error": "Danh sách điểm rỗng" };
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) return { "error": "Script không gắn với Google Sheet (getActiveSpreadsheet trống)" };
  var currentTime = Utilities.formatDate(new Date(), "Asia/Ho_Chi_Minh", "dd/MM/yyyy HH:mm:ss");
  var created = [], skipped = 0, sheets = [];

  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var ctx = {};
    items.forEach(function(it) {
      var typeCode = String(it.type || '');
      if (!ctx.hasOwnProperty(typeCode)) {
        var sheet = null;
        try { sheet = ensureInfraSheet(ss, typeCode); }
        catch (err) { ctx[typeCode] = { error: err.message || String(err) }; }
        if (!ctx[typeCode]) {
          if (!sheet) ctx[typeCode] = { error: "Không có tab " + typeCode };
          else {
            var data = sheet.getDataRange().getValues();
            var col = getColumnMap(data[0]);
            var noteSet = {};
            for (var r = 1; r < data.length; r++) {
              var note = String(cellAt(data[r], col.ghiChu) || '');
              if (note) noteSet[note] = true;
              var refInNote = note.match(/OSM:(?:node|way|relation)\/\d+/);
              if (refInNote) noteSet[refInNote[0]] = true;
              var thuaRef = note.match(/THUA:\d+\/[^\s,;|]{1,40}\/[^\s,;|]{1,40}/);
              if (thuaRef) noteSet[thuaRef[0]] = true;
            }
            ctx[typeCode] = { sheet: sheet, data: data, col: col, noteSet: noteSet, maxNum: null, rows: [] };
          }
        }
      }
      var c = ctx[typeCode];
      var ref = String(it.ref || '');
      if (!c || c.error || c.col.id < 0 || c.col.lat < 0 || c.col.lng < 0 || (ref && c.noteSet[ref])) { skipped++; return; }

      var prefix = typeCode.split('-')[1];
      if (c.maxNum === null) c.maxNum = maxIdNumber(c.data, c.col.id, prefix);
      c.maxNum++;
      var id = formatId(prefix, c.maxNum);
      var row = new Array(c.data[0].length).fill('');
      var set = function(idx, value) { if (idx >= 0) row[idx] = value; };
      set(c.col.id, id);
      set(c.col.name, String(it.name || 'Công trình mới').slice(0, 150));
      set(c.col.ward, it.keepWard === true ? String(it.ward || '').replace(/^\s+|\s+$/g, '') : sheetWard(it.ward));
      set(c.col.nhom, it.nhom ? sheetNhom(it.nhom) : 'Cấp đô thị');
      set(c.col.lat, "'" + String(Number(it.lat)));
      set(c.col.lng, "'" + String(Number(it.lng)));
      set(c.col.quyMoHT, Number(it.size) > 0 ? Number(it.size) : 0);
      set(c.col.trangThai, it.approved === true);
      set(c.col.thoiGian, currentTime);
      var note = String(it.note || '').slice(0, 500);
      if (!note) note = "Đề xuất từ OpenStreetMap" + (ref ? " (" + ref + ")" : "");
      set(c.col.ghiChu, note);
      if (ref) c.noteSet[ref] = true;
      c.rows.push(row);
      created.push(id);
    });

    Object.keys(ctx).forEach(function(k) {
      var c = ctx[k];
      if (!c || c.error || !c.rows.length) return;
      var start = c.sheet.getLastRow() + 1;
      var width = c.data[0].length;
      ensureSheetSize(c.sheet, start + c.rows.length - 1, width);
      var target = c.sheet.getRange(start, 1, c.rows.length, width);
      if (start > 2) {
        var template = c.sheet.getRange(start - 1, 1, 1, width);
        template.copyTo(target, SpreadsheetApp.CopyPasteType.PASTE_FORMAT, false);
        template.copyTo(target, SpreadsheetApp.CopyPasteType.PASTE_DATA_VALIDATION, false);
      }
      target.setValues(c.rows);
      if (c.col.lat >= 0) c.sheet.getRange(start, c.col.lat + 1, c.rows.length, 1).setNumberFormat("@");
      if (c.col.lng >= 0) c.sheet.getRange(start, c.col.lng + 1, c.rows.length, 1).setNumberFormat("@");
      sheets.push(c.sheet.getName() + " (" + c.rows.length + ")");
    });
    SpreadsheetApp.flush();
  } finally {
    lock.releaseLock();
  }

  var failed = Object.keys(ctx).filter(function(k) { return ctx[k] && ctx[k].error; })
    .map(function(k) { return k + ": " + ctx[k].error; });
  if (!created.length) {
    return { "error": failed.length ? failed.join("; ") : "Không ghi được dòng nào", "created": 0, "skipped": skipped };
  }
  if (created.length) syncSheetsToGCS();
  return { "success": true, "created": created.length, "skipped": skipped, "sheets": sheets, "script": "parcel-infra-1", "warning": failed.join("; ") };
}

// MẠNG LƯỚI ĐƯỜNG OSM TOÀN THÀNH PHỐ (Admin tải theo phường/xã, máy chủ webapp gửi sang để lưu lên bucket)
// body = { key: "net_phuong-thuan-hoa_0" (1 phần mạng lưới 1 phường) | "index" (chỉ mục + chiều dài đường)
//        | "custom" (tuyến đường hiện trạng Admin vẽ bổ sung), content: JSON } → file roads/v2/<key>.json
function saveRoads(body) {
  var key = String(body.key || '');
  var content = String(body.content || '');
  if (!/^(net_[a-z0-9-]{1,60}_\d{1,2}|index|custom)$/.test(key)) return { "error": "Tên file mạng lưới đường không hợp lệ" };
  if (!content || content.length > 8000000) return { "error": "Dữ liệu mạng lưới đường rỗng hoặc quá lớn" };
  return { "success": true, "saved": uploadToGCS(content, "roads/v2/" + key + ".json") };
}

// MẠNG LƯỚI THOÁT NƯỚC, KHE TỤ THỦY (TopoJSON do scripts/push-thoatnuoc.js gửi) → file drainage/thoatnuoc.topojson (ghi đè)
function saveDrainage(body) {
  var content = String(body.content || '');
  if (!content || content.length > 8000000) return { "error": "Dữ liệu thoát nước rỗng hoặc quá 8 MB" };
  var topo;
  try { topo = JSON.parse(content); } catch (e) { return { "error": "Dữ liệu thoát nước không phải JSON" }; }
  if (!topo || topo.type !== "Topology" || !Array.isArray(topo.arcs)) return { "error": "Dữ liệu thoát nước không phải TopoJSON" };
  return { "success": true, "saved": uploadToGCS(content, "drainage/thoatnuoc.topojson"), "size": content.length };
}

// RANH LƯU VỰC SÔNG + TIỂU LƯU VỰC (TopoJSON do scripts/push-luuvuc.js gửi) → file drainage/luuvuc.topojson (ghi đè)
function saveBasins(body) {
  var content = String(body.content || '');
  if (!content || content.length > 8000000) return { "error": "Dữ liệu lưu vực rỗng hoặc quá 8 MB" };
  var topo;
  try { topo = JSON.parse(content); } catch (e) { return { "error": "Dữ liệu lưu vực không phải JSON" }; }
  if (!topo || topo.type !== "Topology" || !Array.isArray(topo.arcs)) return { "error": "Dữ liệu lưu vực không phải TopoJSON" };
  return { "success": true, "saved": uploadToGCS(content, "drainage/luuvuc.topojson"), "size": content.length };
}

// MŨI TÊN HƯỚNG THOÁT NƯỚC MẶT (scripts/push-huongthoat.js gửi 1 lô) → drainage/huongthoat/<z_x_y>.json theo ô + index.json.
// content = { index: { at, z, tiles: { "12_x_y": số mũi tên } }, tiles: { "12_x_y": { a: [...] } } }; index ghi sau cùng
// để webapp không đọc ô của lần ghi dở. Ô cũ không còn trong index được giữ lại nhưng không bao giờ được tải.
function saveDrainArrows(body) {
  var content = String(body.content || '');
  if (!content || content.length > 4000000) return { "error": "Dữ liệu mũi tên thoát nước rỗng hoặc quá 4 MB" };
  var data;
  try { data = JSON.parse(content); } catch (e) { return { "error": "Dữ liệu mũi tên thoát nước không phải JSON" }; }
  var tiles = data && data.tiles, index = data && data.index;
  if (!tiles || typeof tiles !== "object" || !index || !index.tiles) return { "error": "Thiếu tiles / index" };
  var keys = Object.keys(tiles);
  if (!keys.length || keys.length > 500) return { "error": "Số ô không hợp lệ: " + keys.length };
  for (var i = 0; i < keys.length; i++) {
    if (!/^\d{1,2}_\d{1,6}_\d{1,6}$/.test(keys[i])) return { "error": "Tên ô không hợp lệ: " + keys[i] };
    if (!Object.prototype.hasOwnProperty.call(index.tiles, keys[i])) return { "error": "Ô " + keys[i] + " không có trong index" };
  }
  var failed = [];
  keys.forEach(function (k) {
    if (!uploadToGCS(JSON.stringify(tiles[k]), "drainage/huongthoat/" + k + ".json")) failed.push(k);
  });
  if (failed.length) return { "error": "Không ghi được " + failed.length + " ô: " + failed.slice(0, 5).join(", ") };
  return { "success": true, "saved": uploadToGCS(JSON.stringify(index), "drainage/huongthoat/index.json"), "tiles": keys.length, "size": content.length };
}

// ĐỔ BÓNG ĐỊA HÌNH (scripts/build-hillshade.js gửi từng lô) → terrain/hillshade/<z_x_y>.png + index.json.
// content = { tiles: { "12_x_y": PNG base64 }, index?: { at, scale, minZoom, maxZoom, tiles } }; index chỉ có ở lô cuối
// để webapp không đọc bộ ô ghi dở.
function saveHillshade(body) {
  var content = String(body.content || '');
  if (!content || content.length > 6000000) return { "error": "Dữ liệu đổ bóng rỗng hoặc quá 6 MB" };
  var data;
  try { data = JSON.parse(content); } catch (e) { return { "error": "Dữ liệu đổ bóng không phải JSON" }; }
  var tiles = (data && data.tiles) || {}, index = data && data.index;
  var keys = Object.keys(tiles);
  if (keys.length > 100) return { "error": "Quá 100 ô trong một lô" };
  if (!keys.length && !index) return { "error": "Thiếu tiles / index" };
  if (index && (!index.tiles || typeof index.tiles !== "object")) return { "error": "index thiếu danh sách ô" };
  var failed = [];
  for (var i = 0; i < keys.length; i++) {
    var k = keys[i];
    if (!/^\d{1,2}_\d{1,6}_\d{1,6}$/.test(k)) return { "error": "Tên ô không hợp lệ: " + k };
    var bytes;
    try { bytes = Utilities.base64Decode(String(tiles[k])); } catch (err) { return { "error": "Ô " + k + " không phải base64" }; }
    if (!bytes || bytes.length < 8 || bytes.length > 400000 || bytes[1] !== 80 || bytes[2] !== 78 || bytes[3] !== 71) {
      return { "error": "Ô " + k + " không phải PNG hợp lệ" };
    }
    if (!uploadBytesToGCS(bytes, "terrain/hillshade/" + k + ".png", "image/png")) failed.push(k);
  }
  if (failed.length) return { "error": "Không ghi được " + failed.length + " ô: " + failed.slice(0, 5).join(", ") };
  var saved = index ? uploadToGCS(JSON.stringify(index), "terrain/hillshade/index.json") : true;
  return { "success": true, "saved": saved, "tiles": keys.length };
}

// VÙNG HIỆU CHỈNH RASTER DÂN CƯ (Admin vẽ xóa / thêm pixel dân cư) → file pop/edits.json (ghi đè toàn bộ)
function savePopEdits(body) {
  var content = String(body.content || '');
  if (!content || content.length > 2000000) return { "error": "Dữ liệu vùng hiệu chỉnh dân cư rỗng hoặc quá lớn" };
  return { "success": true, "saved": uploadToGCS(content, "pop/edits.json") };
}

// BẢN GHI ADMIN THÊM VÀO SỔ TAY QH (đồ án / ĐCCB) → catalog/so-tay-edits.json (overlay, không đụng file sổ tay gốc)
function saveSoTayEdits(body) {
  var content = String(body.content || '');
  if (!content || content.length > 1500000) return { "error": "Dữ liệu sổ tay bổ sung rỗng hoặc quá lớn" };
  try { JSON.parse(content); } catch (e) { return { "error": "Dữ liệu sổ tay bổ sung không phải JSON" }; }
  return { "success": true, "saved": uploadToGCS(content, "catalog/so-tay-edits.json") };
}

// Tab SoTayQH: lớp sống của bảng danh mục trục B. Không gọi syncSheetsToGCS.
function soTaySafe_(value, maxLen) {
  var s = String(value == null ? "" : value).replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").replace(/^\s+|\s+$/g, "");
  s = s.replace(/^[=+\-@]+/, "");
  if (s.length > maxLen) s = s.substring(0, maxLen);
  return s;
}

function soTayCell_(value) {
  if (value instanceof Date) return Utilities.formatDate(value, "Asia/Ho_Chi_Minh", "dd/MM/yyyy");
  return String(value == null ? "" : value).replace(/^\s+|\s+$/g, "");
}

function soTayMaOk_(id) {
  return /^[A-Za-z0-9][A-Za-z0-9._-]{0,79}(\/[0-9]{1,4})?$/.test(id);
}

function assertSoTayWriter_(email, admin) {
  if (admin === true) return;
  if (!email) throw new Error("Chưa đăng nhập Google");
  var found = canBoUnitsFor_(email);
  if (!found.units.length) throw new Error("Email không được ghi (CanBo tắt hoặc chưa có)");
}

function soTayHeaderMap_(sheet) {
  var width = Math.max(sheet.getLastColumn(), SOTAY_HEADERS.length);
  var head = sheet.getRange(1, 1, 1, width).getValues()[0];
  var map = {};
  for (var c = 0; c < head.length; c++) {
    var key = String(head[c] || "").replace(/\s+/g, "");
    if (key && map[key] == null) map[key] = c + 1;
  }
  if (map.RowId != null) return map;
  var blank = String(head.join("") || "").replace(/\s+/g, "") === "";
  if (blank || sheet.getLastRow() <= 1) {
    sheet.getRange(1, 1, 1, SOTAY_HEADERS.length).setValues([SOTAY_HEADERS]).setFontWeight("bold");
    sheet.setFrozenRows(1);
    map = {};
    for (var i = 0; i < SOTAY_HEADERS.length; i++) map[SOTAY_HEADERS[i]] = i + 1;
    return map;
  }
  return null;
}

function soTayRowObject_(dataRow, map) {
  function at(name) {
    var col = map[name];
    if (!col) return "";
    return soTayCell_(dataRow[col - 1]);
  }
  var rowId = at("RowId");
  if (!rowId) return null;
  return {
    "rowId": rowId,
    "ma": at("Ma") || rowId,
    "ten": at("Ten"),
    "cap": at("Cap"),
    "phuong": at("Phuong"),
    "quyetDinh": at("QuyetDinh"),
    "ngay": at("Ngay"),
    "capPheDuyet": at("CapPheDuyet"),
    "dienTich": at("DienTich"),
    "danSo": at("DanSo"),
    "dayDu": canBoStatusOn_(map.DayDu ? dataRow[map.DayDu - 1] : ""),
    "updatedAt": at("UpdatedAt"),
    "updatedBy": at("UpdatedBy"),
    "hieuLuc": at("HieuLuc")
  };
}

function getSoTaySheet() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName(SOTAY_SHEET_NAME);
  if (!sheet) return { "success": true, "live": true, "rows": [] };
  var map = soTayHeaderMap_(sheet);
  if (!map) return { "error": "Tab SoTayQH thiếu cột RowId" };
  var last = sheet.getLastRow();
  if (last < 2) return { "success": true, "live": true, "rows": [] };
  var width = sheet.getLastColumn();
  var values = sheet.getRange(2, 1, last - 1, width).getValues();
  var rows = [];
  for (var r = 0; r < values.length && rows.length < 2000; r++) {
    var row = soTayRowObject_(values[r], map);
    if (row) rows.push(row);
  }
  return { "success": true, "live": true, "rows": rows };
}

function upsertSoTayRow(body) {
  assertSoTayWriter_(body.email, body.admin);
  var row = body.row && typeof body.row === "object" ? body.row : {};
  var rowId = soTaySafe_(row.rowId || row.ma || "", 80);
  if (!soTayMaOk_(rowId)) return { "error": "Thiếu mã đồ án (RowId)" };
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var sheet = ensureNamedSheet(ss, SOTAY_SHEET_NAME, SOTAY_HEADERS);
    var map = soTayHeaderMap_(sheet);
    if (!map || map.RowId == null) return { "error": "Tab SoTayQH thiếu cột RowId" };
    var last = sheet.getLastRow();
    var found = 0;
    if (last >= 2) {
      var ids = sheet.getRange(2, map.RowId, last - 1, 1).getValues();
      for (var r = 0; r < ids.length; r++) {
        if (soTayCell_(ids[r][0]) === rowId) { found = r + 2; break; }
      }
    }
    var maxCol = SOTAY_HEADERS.length;
    Object.keys(map).forEach(function(k) { if (map[k] > maxCol) maxCol = map[k]; });
    var line = found ? sheet.getRange(found, 1, 1, maxCol).getValues()[0] : [];
    while (line.length < maxCol) line.push("");
    function put(header, value) {
      if (!map[header]) return;
      line[map[header] - 1] = value;
    }
    var fields = {
      "Ten": ["ten", 240],
      "Cap": ["cap", 40],
      "Phuong": ["phuong", 180],
      "QuyetDinh": ["quyetDinh", 80],
      "Ngay": ["ngay", 20],
      "CapPheDuyet": ["capPheDuyet", 80],
      "DienTich": ["dienTich", 40],
      "DanSo": ["danSo", 40],
      "HieuLuc": ["hieuLuc", 120]
    };
    put("RowId", rowId);
    put("Ma", rowId.indexOf("/") > 0 ? rowId.split("/")[0] : rowId);
    Object.keys(fields).forEach(function(header) {
      var key = fields[header][0];
      if (!Object.prototype.hasOwnProperty.call(row, key)) return;
      put(header, soTaySafe_(row[key], fields[header][1]));
    });
    if (row.dayDu === true) put("DayDu", "TRUE");
    else if (!found) put("DayDu", "FALSE");
    var now = Utilities.formatDate(new Date(), "Asia/Ho_Chi_Minh", "dd/MM/yyyy HH:mm:ss");
    put("UpdatedAt", now);
    put("UpdatedBy", soTaySafe_(body.email || "", 80));
    if (found) sheet.getRange(found, 1, 1, maxCol).setValues([line]);
    else if (typeof soTayInsertOrdered_ === "function") {
      // SoTayForm.gs: chèn ĐCCB sau đồ án gốc, đồ án mới cuối dãy mã; lỗi thì thêm cuối sheet.
      try { soTayInsertOrdered_(sheet, map, line); } catch (insertErr) { sheet.appendRow(line); }
    } else sheet.appendRow(line);
    var saved = soTayRowObject_(line, map);
    return { "success": true, "saved": true, "row": saved };
  } finally {
    lock.releaseLock();
  }
}

function bucketProjectJson(name) {
  return /^projects\/[a-z0-9]+(?:-[a-z0-9]+)*\.json$/.test(name);
}

function bucketProjectPart(name) {
  return /^projects\/[a-z0-9]+(?:-[a-z0-9]+)*\/(?:hien-trang|su-dung-dat|diem-chuc-nang|ranh-gioi)\.json$/.test(name);
}

function bucketDecisionPdf(name) {
  return /^projects\/[a-z0-9]+(?:-[a-z0-9]+)*\/quyet-dinh(?:-cho)?\.pdf$/.test(name);
}

function bucketPendingPdf(name) {
  return /^cho-duyet\/[a-f0-9]{32}\.pdf$/.test(name);
}

function bucketObjectNameOk(name) {
  return name === "projects/index.json" || name === "projects/decisions.json" || name === "projects/decision-proposals.json"
    || name === "cad_parcels.json" || bucketProjectJson(name) || bucketProjectPart(name);
}

// Cloud Run dựng nội dung file đồ án; bản này chỉ đẩy lên bucket (không ghi Sheet). Dùng khi service account chưa có quyền ghi.
function putBucketObject(body) {
  var name = String(body.name || "");
  var content = String(body.content || "");
  if (!bucketObjectNameOk(name)) return { "error": "Tên file bucket không hợp lệ" };
  if (!content || content.length > 40000000 || content.charAt(0) !== "{") return { "error": "Nội dung file rỗng, không phải JSON hoặc quá lớn" };
  return { "success": true, "saved": uploadToGCS(content, name) };
}

function bucketKienTrucPdf(name) {
  return /^kien-truc\/[a-z0-9]+(?:-[a-z0-9]+)*\/quy-che\.pdf$/.test(name);
}

function putBucketPdf(body) {
  var name = String(body.name || "");
  var b64 = String(body.content || "").replace(/\s+/g, "");
  if (!bucketDecisionPdf(name) && !bucketKienTrucPdf(name) && !bucketPendingPdf(name)) return { "error": "Tên file bucket không hợp lệ" };
  if (!b64) return { "error": "File PDF rỗng." };
  // cho-duyet/*.pdf có thể là thuyết minh của cán bộ (tối đa 5 MB); PDF khác vẫn 2 MB.
  var maxBytes = bucketPendingPdf(name) ? 5242880 : 2097152;
  var maxLabel = bucketPendingPdf(name) ? "5 MB" : "2 MB";
  if (b64.length > Math.ceil(maxBytes / 3) * 4) return { "error": "File PDF tối đa " + maxLabel + "." };
  var bytes;
  try { bytes = Utilities.base64Decode(b64); } catch (err) { return { "error": "File PDF không hợp lệ." }; }
  if (!bytes || bytes.length < 5) return { "error": "File PDF rỗng." };
  if (bytes.length > maxBytes) return { "error": "File PDF tối đa " + maxLabel + "." };
  if (bytes[0] !== 37 || bytes[1] !== 80 || bytes[2] !== 68 || bytes[3] !== 70) return { "error": "Chỉ nhận file PDF." };
  if (!uploadBytesToGCS(bytes, name, "application/pdf")) return { "error": "Không ghi được PDF lên bucket" };
  return { "success": true, "saved": true };
}

function deleteBucketObject(body) {
  var name = String(body.name || "");
  if (name === "projects/index.json" || name === "projects/decisions.json" || (!bucketProjectJson(name) && !bucketProjectPart(name) && !bucketDecisionPdf(name) && !bucketPendingPdf(name))) {
    return { "error": "Tên file bucket không hợp lệ" };
  }
  try {
    var token = ScriptApp.getOAuthToken();
    var url = "https://storage.googleapis.com/storage/v1/b/" + BUCKET_NAME + "/o/" + encodeURIComponent(name);
    var res = UrlFetchApp.fetch(url, {
      "method": "delete",
      "headers": { "Authorization": "Bearer " + token },
      "muteHttpExceptions": true
    });
    var code = res.getResponseCode();
    if (code === 200 || code === 204 || code === 404) return { "success": true };
    return { "error": "Xóa file bucket HTTP " + code };
  } catch (err) {
    return { "error": String(err) };
  }
}

// HỒ SƠ FILE CHỜ DUYỆT: người dùng chưa đăng nhập gửi DXF / KML / GeoJSON ≤ 2 MB (máy chủ webapp đã kiểm tra định dạng,
// giới hạn tần suất) → lưu tạm trên bucket pending/cad/<id>.<ext> + danh sách pending/cad/index.json, KHÔNG ghi Sheet.
// Admin mở file trên webapp, kiểm tra rồi ghi bằng importCadBatch; ghi xong / từ chối thì xóa khỏi hàng chờ.
const PENDING_CAD_PREFIX = "pending/cad/";
const PENDING_CAD_MAX_FILES = 30;
const PENDING_CAD_MAX_CHARS = 40000000;
const PENDING_CAD_KEEP_DAYS = 30;

function gcsObjectUrl(objectName) {
  return "https://storage.googleapis.com/storage/v1/b/" + BUCKET_NAME + "/o/" + encodeURIComponent(objectName);
}

function readPendingCadIndex() {
  var res = UrlFetchApp.fetch(gcsObjectUrl(PENDING_CAD_PREFIX + "index.json") + "?alt=media", {
    "headers": { "Authorization": "Bearer " + ScriptApp.getOAuthToken() },
    "muteHttpExceptions": true
  });
  var code = res.getResponseCode();
  if (code === 404) return { "v": 1, "saved": 0, "items": [] };
  if (code !== 200) throw new Error("Không đọc được danh sách hồ sơ chờ duyệt (" + code + ")");
  var data = JSON.parse(res.getContentText());
  return data && Array.isArray(data.items) ? data : { "v": 1, "saved": 0, "items": [] };
}

function writePendingCadIndex(index) {
  index.v = 1;
  index.saved = Date.now();
  return uploadToGCS(JSON.stringify(index), PENDING_CAD_PREFIX + "index.json");
}

function deleteFromGCS(objectName) {
  var res = UrlFetchApp.fetch(gcsObjectUrl(objectName), {
    "method": "delete",
    "headers": { "Authorization": "Bearer " + ScriptApp.getOAuthToken() },
    "muteHttpExceptions": true
  });
  var code = res.getResponseCode();
  return code === 204 || code === 200 || code === 404;
}

function pendingCadObject(it) {
  return PENDING_CAD_PREFIX + it.id + "." + it.ext;
}

// body = { meta: { id, ext, fileName, phase, crs, sender, note, summary }, content: nội dung file }
function addPendingCad(body) {
  var meta = body.meta || {};
  var content = String(body.content || '');
  if (!/^[a-f0-9]{24}$/.test(String(meta.id || '')) || ["dxf", "kml", "geojson"].indexOf(meta.ext) < 0) {
    return { "error": "Hồ sơ không hợp lệ" };
  }
  if (!content || content.length > 2200000) return { "error": "File rỗng hoặc vượt quá 2 MB" };

  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var index = readPendingCadIndex();
    var now = Date.now();
    var keepMs = PENDING_CAD_KEEP_DAYS * 86400000;
    var expired = index.items.filter(function(it) { return now - Number(it.at || 0) > keepMs; });
    expired.forEach(function(it) { deleteFromGCS(pendingCadObject(it)); });
    index.items = index.items.filter(function(it) { return now - Number(it.at || 0) <= keepMs; });

    var total = index.items.reduce(function(s, it) { return s + Number(it.size || 0); }, 0);
    if (index.items.length >= PENDING_CAD_MAX_FILES || total + content.length > PENDING_CAD_MAX_CHARS) {
      if (expired.length) writePendingCadIndex(index);
      return { "success": true, "saved": false, "full": true };
    }
    if (!uploadToGCS(content, pendingCadObject(meta))) return { "error": "Không ghi được file lên bucket" };
    meta.size = content.length;
    meta.at = now;
    index.items.push(meta);
    if (!writePendingCadIndex(index)) {
      deleteFromGCS(pendingCadObject(meta));
      return { "error": "Không ghi được danh sách hồ sơ chờ duyệt" };
    }
    return { "success": true, "saved": true, "count": index.items.length };
  } finally {
    lock.releaseLock();
  }
}

// body = { id } — Admin đã ghi file vào Sheet hoặc từ chối
function removePendingCad(body) {
  var id = String(body.id || '');
  if (!/^[a-f0-9]{24}$/.test(id)) return { "error": "Mã hồ sơ không hợp lệ" };
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var index = readPendingCadIndex();
    var it = index.items.filter(function(x) { return x.id === id; })[0];
    if (!it) return { "success": true, "removed": false, "count": index.items.length };
    index.items = index.items.filter(function(x) { return x.id !== id; });
    if (!writePendingCadIndex(index)) return { "error": "Không ghi được danh sách hồ sơ chờ duyệt" };
    deleteFromGCS(pendingCadObject(it));
    return { "success": true, "removed": true, "count": index.items.length };
  } finally {
    lock.releaseLock();
  }
}

// ĐỐI CHIẾU PHƯỜNG: dấu nhắc trong cột Note, VD "⚠ Phường/xã theo tọa độ: Thuận Hóa" (các mục trong Note cách nhau " | ")
const WARD_NOTE_PREFIX = "⚠ Phường/xã theo tọa độ:";

function splitNote(note) {
  return String(note || '').split('|').map(function(s) { return s.trim(); }).filter(function(s) { return s !== ''; });
}

// Note sau khi thay dấu nhắc cũ bằng mark ('' = chỉ gỡ); giữ nguyên các ghi chú khác
function noteWithWardMark(note, mark, prefix) {
  var parts = splitNote(note).filter(function(s) { return s.indexOf(prefix) !== 0; });
  if (mark) parts.push(mark);
  return parts.join(' | ');
}

function wardMarkOf(note, prefix) {
  var parts = splitNote(note).filter(function(s) { return s.indexOf(prefix) === 0; });
  return parts.length ? parts[parts.length - 1] : '';
}

function wardKey(s) {
  return String(s || '').normalize('NFC').replace(/^\s*(Phường|Xã|Thị trấn)\s+/i, '').trim().toLowerCase();
}

// Sửa tay trên Sheet: Ten_XaPhuong đã khớp dấu nhắc → gỡ; sửa tọa độ → gỡ (lần kiểm tra sau trên webapp sẽ ghi lại nếu vẫn lệch)
function clearFixedWardMark(sheet, row, col, coordChanged) {
  var cell = sheet.getRange(row, col.ghiChu + 1);
  var note = String(cell.getValue() || '');
  var mark = wardMarkOf(note, WARD_NOTE_PREFIX);
  if (!mark) return;
  var fixed = coordChanged
    || (col.ward >= 0 && wardKey(sheet.getRange(row, col.ward + 1).getValue()) === wardKey(mark.slice(WARD_NOTE_PREFIX.length)));
  if (fixed) cell.setValue(noteWithWardMark(note, '', WARD_NOTE_PREFIX));
}

/**
 * Máy chủ webapp gửi danh sách công trình có Ten_XaPhuong khác phường theo tọa độ: body = { prefix, items: [{ id, note }] }.
 * Dòng có trong danh sách → ghi / thay dấu nhắc; dòng không còn trong danh sách mà Note còn dấu cũ → gỡ.
 * Chỉ ghi lại cột Note của tab có thay đổi (1 lần / tab), rồi đồng bộ bucket.
 */
function markWardNotes(body) {
  var prefix = String(body.prefix || WARD_NOTE_PREFIX);
  var want = {};
  (Array.isArray(body.items) ? body.items : []).forEach(function(it) {
    var id = String(it.id || '').trim();
    var note = String(it.note || '').trim();
    if (id && note.indexOf(prefix) === 0) want[id] = note.slice(0, 200);
  });
  var marked = 0, cleared = 0, noNoteColumn = [];
  var ss = SpreadsheetApp.getActiveSpreadsheet();

  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    ss.getSheets().forEach(function(sheet) {
      if (!isValidInfraSheet(sheet.getName())) return;
      var data = sheet.getDataRange().getValues();
      if (data.length <= 1) return;
      var col = getColumnMap(data[0]);
      if (col.id < 0) return;
      if (col.ghiChu < 0) {
        var hasWanted = data.some(function(row, i) { return i > 0 && want[String(row[col.id] || '').trim()]; });
        if (hasWanted) noNoteColumn.push(sheet.getName());
        return;
      }
      var changed = false;
      var notes = data.slice(1).map(function(row) {
        var id = String(row[col.id] || '').trim();
        var note = String(row[col.ghiChu] || '');
        var mark = want[id] || '';
        if (mark === wardMarkOf(note, prefix)) return [note];
        changed = true;
        if (mark) marked++; else cleared++;
        return [noteWithWardMark(note, mark, prefix)];
      });
      if (changed) sheet.getRange(2, col.ghiChu + 1, notes.length, 1).setValues(notes);
    });
    SpreadsheetApp.flush();
  } finally {
    lock.releaseLock();
  }

  if (marked || cleared) syncSheetsToGCS();
  return { "success": true, "marked": marked, "cleared": cleared, "noNoteColumn": noNoteColumn };
}

/**
 * Admin sửa hàng loạt Ten_XaPhuong theo phường của tọa độ (máy chủ webapp tính): body = { items: [{ id, ward }] }.
 * Mỗi tab ghi lại cả cột Ten_XaPhuong / Note một lần (cột văn bản, không đụng Latitude / Longitude); dấu nhắc phường trong
 * Note gỡ luôn vì đã sửa; ThoiGianCapNhat của dòng sửa ghi bằng RangeList (một lệnh / tab).
 */
function fixWardNames(body) {
  var want = {};
  (Array.isArray(body.items) ? body.items : []).forEach(function(it) {
    var id = String(it.id || '').trim();
    var ward = String(it.ward || '').trim();
    if (id && ward) want[id] = ward.slice(0, 100);
  });
  var fixed = 0, tabs = [], noWardColumn = [];
  var currentTime = Utilities.formatDate(new Date(), "Asia/Ho_Chi_Minh", "dd/MM/yyyy HH:mm:ss");
  var ss = SpreadsheetApp.getActiveSpreadsheet();

  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    ss.getSheets().forEach(function(sheet) {
      if (!isValidInfraSheet(sheet.getName())) return;
      var data = sheet.getDataRange().getValues();
      if (data.length <= 1) return;
      var col = getColumnMap(data[0]);
      if (col.id < 0) return;
      var rows = [];
      for (var r = 1; r < data.length; r++) {
        var id = String(data[r][col.id] || '').trim();
        if (want[id] && wardKey(data[r][col.ward]) !== wardKey(want[id])) rows.push(r);
      }
      if (!rows.length) return;
      if (col.ward < 0) { noWardColumn.push(sheet.getName()); return; }

      var wards = data.slice(1).map(function(row) { return [row[col.ward]]; });
      rows.forEach(function(r) { wards[r - 1][0] = want[String(data[r][col.id]).trim()]; });
      sheet.getRange(2, col.ward + 1, wards.length, 1).setValues(wards);

      if (col.ghiChu >= 0) {
        var noteChanged = false;
        var notes = data.slice(1).map(function(row) { return [row[col.ghiChu]]; });
        rows.forEach(function(r) {
          var note = String(data[r][col.ghiChu] || '');
          if (!wardMarkOf(note, WARD_NOTE_PREFIX)) return;
          notes[r - 1][0] = noteWithWardMark(note, '', WARD_NOTE_PREFIX);
          noteChanged = true;
        });
        if (noteChanged) sheet.getRange(2, col.ghiChu + 1, notes.length, 1).setValues(notes);
      }
      if (col.thoiGian >= 0) {
        sheet.getRangeList(rows.map(function(r) { return sheet.getRange(r + 1, col.thoiGian + 1).getA1Notation(); })).setValue(currentTime);
      }
      fixed += rows.length;
      tabs.push(sheet.getName() + ': ' + rows.length);
    });
    SpreadsheetApp.flush();
  } finally {
    lock.releaseLock();
  }

  if (fixed) syncSheetsToGCS();
  return { "success": true, "fixed": fixed, "tabs": tabs, "noWardColumn": noWardColumn };
}

/**
 * Admin sửa 1 công trình từ bảng thông tin lô trên bản đồ: body = { id, fields: { name, nhom, quyMoHT, quyMoQH, plan, note } }.
 * Chỉ ghi khóa có trong fields; '' xóa ô (quy mô trống = giai đoạn đó không có công trình).
 * Ghi từng ô (không ghi lại cả dòng) để giữ định dạng văn bản của Latitude / Longitude và công thức ở cột khác.
 */
function editInfraRow(body) {
  var id = String(body.id || '').trim();
  if (!id) return { "error": "Thiếu ID công trình" };
  var done = writeInfraEdit(id, body.fields || {});
  if (!done.found) return { "error": "Không tìm thấy ID công trình: " + id };
  scheduleSheetsSync(false);
  return { "success": true, "id": id, "tab": done.found, "missing": done.missing };
}

// Ghi các ô sửa của dòng ID (chưa đồng bộ bucket); { found: tên tab | '', missing: [khóa tab không có cột] }
function writeInfraEdit(id, f) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var currentTime = Utilities.formatDate(new Date(), "Asia/Ho_Chi_Minh", "dd/MM/yyyy HH:mm:ss");
  var found = '';
  var missing = [];

  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var sheets = ss.getSheets();
    for (var s = 0; s < sheets.length && !found; s++) {
      var sheet = sheets[s];
      if (!isValidInfraSheet(sheet.getName())) continue;
      var data = sheet.getDataRange().getValues();
      if (data.length <= 1) continue;
      var col = getColumnMap(data[0]);
      if (col.id < 0) continue;
      for (var r = 1; r < data.length; r++) {
        if (String(data[r][col.id] || '').trim() !== id) continue;
        if (f.plan) {
          ensurePlanColumns(sheet);
          col = getColumnMap(getSheetHeaders(sheet));
        }
        var put = function(key, value) {
          if (col[key] < 0) { missing.push(key); return; }
          sheet.getRange(r + 1, col[key] + 1).setValue(value);
        };
        if (f.hasOwnProperty('name')) put('name', String(f.name));
        if (f.hasOwnProperty('nhom')) put('nhom', sheetNhom(f.nhom));
        if (f.hasOwnProperty('quyMoHT')) put('quyMoHT', f.quyMoHT === '' ? '' : parseCleanNumber(f.quyMoHT));
        if (f.hasOwnProperty('quyMoQH')) put('quyMoQH', f.quyMoQH === '' ? '' : parseCleanNumber(f.quyMoQH));
        if (f.plan) {
          Object.keys(PLAN_KEYS).forEach(function(k) {
            if (f.plan.hasOwnProperty(k)) put(PLAN_KEYS[k], planValue(f.plan[k]));
          });
        }
        if (f.hasOwnProperty('note')) put('ghiChu', String(f.note));
        if (col.thoiGian >= 0) sheet.getRange(r + 1, col.thoiGian + 1).setValue(currentTime);
        found = sheet.getName();
        break;
      }
    }
    SpreadsheetApp.flush();
  } finally {
    lock.releaseLock();
  }
  return { found: found, missing: missing };
}

/**
 * Admin đổi loại 1 công trình (VD trường THCS → Tiểu học): body = { id, type: "4-TH", fields? }.
 * Loại đọc theo tiền tố mã nên cấp mã mới ở tab loại đích: chuyển dòng ID và các dòng phần vắt ranh <ID>.N sang tab đó
 * (khớp cột theo tiêu đề, giữ công thức), đổi mã ở CAD_Polygon và DoAn_SaoLuu (xóa đồ án thì ghi trả vào dòng mới).
 * fields sửa kèm như editInfraRow, ghi sau khi chuyển. Trả { newId, tab }.
 */
function retypeInfraRow(body) {
  var id = String(body.id || '').trim();
  var type = String(body.type || '').trim();
  if (!id) return { "error": "Thiếu ID công trình" };
  if (VALID_PREFIXES.indexOf(type) < 0) return { "error": "Loại hạ tầng không hợp lệ: " + type };
  // '' = dòng chính, '.N' = phần vắt ranh, null = dòng khác
  var suffixOf = function(v) {
    var s = String(v || '').trim();
    if (s === id) return '';
    var rest = s.indexOf(id + '.') === 0 ? s.slice(id.length + 1) : '';
    return /^\d+$/.test(rest) ? '.' + rest : null;
  };
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var currentTime = Utilities.formatDate(new Date(), "Asia/Ho_Chi_Minh", "dd/MM/yyyy HH:mm:ss");
  var newId = '';
  var target = null;
  var moved = 0;
  var dropped = [];

  var lock = LockService.getScriptLock();
  // tryLock ngắn: nếu sync GCS đang giữ khóa thì báo rõ (tránh chờ 8–30s rồi Worker/CF trả 502 rỗng)
  if (!lock.tryLock(2500)) {
    return { "error": "Sheet đang đồng bộ lên bản đồ hoặc có lệnh khác đang chạy. Đợi khoảng 30–60 giây rồi bấm Lưu lại." };
  }
  try {
    target = ensureInfraSheet(ss, type);
    if (!target) return { "error": "Sheet chưa có tab " + type };
    var source = null, src = null, srcFormulas = null, srcCol = null, rows = [];
    // Chỉ đọc tab khớp tiền tố ID (không quét cả workbook — dễ vượt 30s Worker/CF)
    var candidates = candidateSheetsForId(ss, id);
    if (!candidates.length) {
      ss.getSheets().forEach(function(sh) {
        if (isValidInfraSheet(sh.getName()) && sh.getLastRow() >= 2) candidates.push(sh);
      });
    }
    for (var s = 0; s < candidates.length && !source; s++) {
      var sh = candidates[s];
      if (sh.getLastRow() < 2) continue;
      var data = sh.getDataRange().getValues();
      var col = getColumnMap(data[0]);
      if (col.id < 0) continue;
      var hit = [];
      for (var r = 1; r < data.length; r++) if (suffixOf(data[r][col.id]) !== null) hit.push(r);
      if (hit.length) {
        source = sh;
        src = data;
        srcCol = col;
        rows = hit;
        srcFormulas = sh.getDataRange().getFormulas();
      }
    }
    if (!source) return { "error": "Không tìm thấy ID công trình: " + id };
    if (source.getSheetId() === target.getSheetId()) return { "error": "Công trình " + id + " đã thuộc tab " + target.getName() };

    if (PLAN_HEADERS.some(function(h) { return srcCol[h.charAt(0).toLowerCase() + h.slice(1)] >= 0; })) ensurePlanColumns(target);
    var tgtHeaders = getSheetHeaders(target);
    var tgtCol = getColumnMap(tgtHeaders);
    if (tgtCol.id < 0) return { "error": "Tab " + target.getName() + " thiếu cột ID_DoiTuong" };
    var tgtNorm = tgtHeaders.map(normalizeHeader);
    var srcNorm = src[0].map(normalizeHeader);
    var colMap = {};
    srcNorm.forEach(function(h, i) { if (h && tgtNorm.indexOf(h) >= 0) colMap[i] = tgtNorm.indexOf(h); });
    Object.keys(COLUMN_ALIASES).forEach(function(k) { if (srcCol[k] >= 0 && tgtCol[k] >= 0) colMap[srcCol[k]] = tgtCol[k]; });
    newId = nextIdForSheet(target.getDataRange().getValues(), tgtCol.id, type.split('-')[1]);

    var width = src[0].length;
    var f = body.fields || {};
    var out = rows.map(function(r) {
      var formulas = (srcFormulas && srcFormulas[r]) || [];
      var row = tgtHeaders.map(function() { return ''; });
      for (var i = 0; i < width; i++) {
        var v = formulas[i] || src[r][i];
        if (!colMap.hasOwnProperty(i)) {
          if (v !== '' && v !== null && dropped.indexOf(String(src[0][i])) < 0) dropped.push(String(src[0][i]));
          continue;
        }
        row[colMap[i]] = v;
      }
      row[tgtCol.id] = newId + suffixOf(src[r][srcCol.id]);
      if (tgtCol.thoiGian >= 0) row[tgtCol.thoiGian] = currentTime;
      if (f.name !== undefined && tgtCol.name >= 0) row[tgtCol.name] = f.name;
      if (f.nhom !== undefined && tgtCol.nhom >= 0) row[tgtCol.nhom] = f.nhom === "Cấp đô thị" ? "Cấp đô thị" : "Cấp đơn vị ở";
      if (f.quyMoHT !== undefined && tgtCol.quyMoHT >= 0) row[tgtCol.quyMoHT] = f.quyMoHT === '' ? '' : f.quyMoHT;
      if (f.quyMoQH !== undefined && tgtCol.quyMoQH >= 0) row[tgtCol.quyMoQH] = f.quyMoQH === '' ? '' : f.quyMoQH;
      if (f.note !== undefined && tgtCol.ghiChu >= 0) row[tgtCol.ghiChu] = f.note;
      if (f.plan && typeof f.plan === 'object') {
        if (f.plan.floors !== undefined && tgtCol.tangCao >= 0) row[tgtCol.tangCao] = f.plan.floors;
        if (f.plan.coverage !== undefined && tgtCol.matDoXD >= 0) row[tgtCol.matDoXD] = f.plan.coverage;
        if (f.plan.far !== undefined && tgtCol.heSoSDD >= 0) row[tgtCol.heSoSDD] = f.plan.far;
      }
      return row;
    });
    var start = target.getLastRow() + 1;
    ensureSheetSize(target, start + out.length - 1, tgtHeaders.length);
    ['lat', 'lng', 'geojson'].forEach(function(k) {
      if (tgtCol[k] >= 0) target.getRange(start, tgtCol[k] + 1, out.length, 1).setNumberFormat('@');
    });
    target.getRange(start, 1, out.length, tgtHeaders.length).setValues(out);
    deleteRowBlocks(source, rows.map(function(r) { return r + 1; }));
    moved = out.length;
    // CAD + backup + syncSheetsToGCS: để trigger nền (tránh 502 Worker ~30s)
    queueRetypeFollowup(id, newId, target.getName());
    SpreadsheetApp.flush();
  } finally {
    lock.releaseLock();
  }

  scheduleSheetsSync(true);
  return {
    "success": true, "id": id, "newId": newId, "tab": target.getName(), "rows": moved,
    "dropped": dropped, "missing": [], "script": SCRIPT_BUILD
  };
}

/**
 * Admin xóa 1 công trình từ bảng thông tin lô: body = { id }. Xóa dòng ID và các dòng phần vắt ranh <ID>.2, <ID>.3…
 * ở mọi tab hạ tầng, ranh cũ cùng ID ở CAD_Polygon và bản sao lưu đồ án của ID (không còn dòng để ghi trả khi xóa đồ án).
 */
function deleteInfraRow(body) {
  var id = String(body.id || '').trim();
  if (!id) return { "error": "Thiếu ID công trình" };
  var done = removeInfraIds([id]);
  if (!done.rows) return { "error": "Không tìm thấy ID công trình: " + id };
  scheduleSheetsSync(false);
  return { "success": true, "id": id, "rows": done.rows, "tabs": done.tabs };
}

/**
 * Xóa nhiều công trình 1 lần (dọn dòng nhập trùng): body = { ids: [...] }, tối đa 500 mã.
 * Như deleteInfraRow nhưng mỗi tab đọc 1 lần và chỉ đồng bộ bucket 1 lần, để không vượt 6 phút của Apps Script.
 */
function deleteInfraRows(body) {
  var ids = (body && Array.isArray(body.ids) ? body.ids : []).map(function(v) { return String(v || '').trim(); }).filter(Boolean);
  if (!ids.length) return { "error": "Thiếu danh sách ID công trình" };
  if (ids.length > 500) return { "error": "Tối đa 500 mã mỗi lần" };
  var done = removeInfraIds(ids);
  if (done.rows) scheduleSheetsSync(false);
  return { "success": true, "rows": done.rows, "tabs": done.tabs, "missing": done.missing };
}

// Xóa dòng các ID (kèm dòng phần vắt ranh <ID>.N) ở tab hạ tầng, CAD_Polygon, DoAn_SaoLuu; chưa đồng bộ bucket
function removeInfraIds(ids) {
  var want = {};
  ids.forEach(function(id) { want[id] = true; });
  var found = {};
  var ownerOf = function(v) {
    var s = String(v || '').trim();
    if (want[s]) return s;
    var m = s.match(/^(.+)\.(\d+)$/);
    return m && want[m[1]] ? m[1] : null;
  };
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var rowsDeleted = 0;
  var tabs = [];

  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    ss.getSheets().forEach(function(sheet) {
      if (!isValidInfraSheet(sheet.getName()) || sheet.getLastRow() < 2) return;
      var data = sheet.getDataRange().getValues();
      var col = getColumnMap(data[0]);
      if (col.id < 0) return;
      var rows = [];
      for (var r = 1; r < data.length; r++) {
        var owner = ownerOf(data[r][col.id]);
        if (owner) { rows.push(r + 1); found[owner] = true; }
      }
      if (!rows.length) return;
      deleteRowBlocks(sheet, rows);
      rowsDeleted += rows.length;
      tabs.push(sheet.getName());
    });

    if (rowsDeleted) {
      var cad = ss.getSheetByName(CAD_SHEET_NAME);
      if (cad && cad.getLastRow() > 1) {
        var cadRows = [];
        cad.getRange(2, 1, cad.getLastRow() - 1, 1).getValues().forEach(function(v, i) { if (ownerOf(v[0])) cadRows.push(i + 2); });
        deleteRowBlocks(cad, cadRows);
      }
      var bak = ss.getSheetByName(BACKUP_SHEET_NAME);
      if (bak && bak.getLastRow() > 1) {
        var idCol = BACKUP_HEADERS.indexOf("ID_DoiTuong");
        var bakRows = [];
        bak.getRange(2, idCol + 1, bak.getLastRow() - 1, 1).getValues().forEach(function(v, i) { if (ownerOf(v[0])) bakRows.push(i + 2); });
        deleteRowBlocks(bak, bakRows);
      }
    }
    SpreadsheetApp.flush();
  } finally {
    lock.releaseLock();
  }
  return { rows: rowsDeleted, tabs: tabs, missing: ids.filter(function(id) { return !found[id]; }) };
}

// Một đồ án (Ten_QH) một tab DXF-NN. Nhập lại cùng đồ án thì thay toàn bộ dòng đất của tab đó.
function ensureDxfSheet(ss, project) {
  var sheets = ss.getSheets();
  var maxN = 0;
  var empty = null;
  var found = null;
  sheets.forEach(function(sh) {
    var m = String(sh.getName()).trim().match(/^DXF-(\d+)$/i);
    if (!m) return;
    var n = parseInt(m[1], 10);
    if (n > maxN) maxN = n;
    if (sh.getLastRow() < 2) { if (!empty) empty = sh; return; }
    var col = getColumnMap(getSheetHeaders(sh));
    if (col.tenQH < 0 || found) return;
    var val = String(sh.getRange(2, col.tenQH + 1).getValue() || '').trim();
    if (val === project) found = sh;
  });
  if (found) return found;
  if (empty) return empty;
  var name = 'DXF-' + ('0' + (maxN + 1)).slice(-2);
  var sheet = ss.insertSheet(name);
  sheet.getRange(1, 1, 1, STANDARD_HEADERS.length).setValues([STANDARD_HEADERS]).setFontWeight('bold');
  sheet.setFrozenRows(1);
  return sheet;
}

// reset = true ở phần đầu tiên của 1 lần nhập: xóa dòng cũ của đồ án rồi ghi lại; các phần sau ghi nối tiếp
function writeDxfLands(ss, lands, project, phase, currentTime, reset) {
  if (!Array.isArray(lands) || !lands.length) return 0;
  var sheet = ensureDxfSheet(ss, project);
  var headers = getSheetHeaders(sheet);
  if (headers.length < STANDARD_HEADERS.length) {
    ensureSheetSize(sheet, 1, STANDARD_HEADERS.length);
    sheet.getRange(1, 1, 1, STANDARD_HEADERS.length).setValues([STANDARD_HEADERS]).setFontWeight('bold');
    headers = STANDARD_HEADERS.slice();
  }
  ensurePlanColumns(sheet);
  headers = getSheetHeaders(sheet);
  var col = getColumnMap(headers);
  if (reset && sheet.getLastRow() > 1) sheet.getRange(2, 1, sheet.getLastRow() - 1, headers.length).clearContent();
  var width = headers.length;
  var ph = phase === 'QH' ? 'QH' : 'HT';
  var start = reset ? 2 : Math.max(2, sheet.getLastRow() + 1);
  var maxNum = start > 2 ? maxIdNumber(sheet.getRange(1, 1, start - 1, width).getValues(), col.id, 'DXF') : 0;
  var rows = lands.map(function(it, i) {
    var row = new Array(width).fill('');
    var set = function(idx, value) { if (idx >= 0 && idx < width) row[idx] = value; };
    set(col.id, formatId('DXF', maxNum + i + 1));
    set(col.name, String(it.name || it.layer || 'Lô đất').slice(0, 150));
    set(col.ward, sheetWard(it.ward));
    set(col.nhom, String(it.nhom || 'Đất khác').slice(0, 40));
    set(col.lat, Number(it.lat));
    set(col.lng, Number(it.lng));
    // Hồ sơ thẩm định gồm cả HT và QH: giai đoạn theo từng lô, không có thì theo tên file / ô Giai đoạn
    var lp = it.phase === 'QH' || it.phase === 'HT' ? it.phase : ph;
    if (lp === 'QH') set(col.quyMoQH, Number(it.area) || 0);
    else set(col.quyMoHT, Number(it.area) || 0);
    set(col.tenQH, project);
    set(col.trangThai, true);
    set(col.thoiGian, currentTime);
    set(col.ghiChu, 'Layer ' + String(it.layer || ''));
    set(col.geojson, geoCell(it.geometry));
    eachPlanValue(it.plan, col, set);
    setLotCode(it, col, set);
    return row;
  });
  ensureSheetSize(sheet, start + rows.length - 1, width);
  sheet.getRange(start, 1, rows.length, width).setValues(rows);
  return rows.length;
}

// Ranh lô theo (ID_DoiTuong, GiaiDoan): đã có thì ghi đè, chưa có thì thêm dòng. Dòng cũ chưa có GiaiDoan coi là HT
function upsertCadPolygons(ss, polygons, fileName, currentTime, phase) {
  if (!polygons.length) return;
  var sheet = ss.getSheetByName(CAD_SHEET_NAME);
  if (!sheet) {
    sheet = ss.insertSheet(CAD_SHEET_NAME);
    sheet.setFrozenRows(1);
  }
  sheet.getRange(1, 1, 1, CAD_HEADERS.length).setValues([CAD_HEADERS]);

  var last = sheet.getLastRow();
  var rowOf = {};
  if (last > 1) {
    sheet.getRange(2, 1, last - 1, CAD_HEADERS.length).getValues().forEach(function(v, i) {
      var id = String(v[0] || '').trim();
      var ph = String(v[6] || '').trim().toUpperCase() === 'QH' ? 'QH' : 'HT';
      if (id) rowOf[id + '|' + ph] = i + 2;
    });
  }

  var appends = [];
  polygons.forEach(function(p) {
    var ph = p.phase === 'QH' || p.phase === 'HT' ? p.phase : phase;
    var values = [p.id, p.layer, p.area, fileName, currentTime, JSON.stringify(p.geometry), ph];
    var r = rowOf[p.id + '|' + ph];
    if (r) sheet.getRange(r, 1, 1, values.length).setValues([values]);
    else appends.push(values);
  });
  if (appends.length) {
    var start = sheet.getLastRow() + 1;
    ensureSheetSize(sheet, start + appends.length - 1, CAD_HEADERS.length);
    sheet.getRange(start, 6, appends.length, 1).setNumberFormat("@");
    sheet.getRange(start, 1, appends.length, CAD_HEADERS.length).setValues(appends);
  }
}

function projectHeaderRow(sheet) {
  var n = Math.max(sheet.getLastColumn(), 1);
  return sheet.getRange(1, 1, 1, n).getValues()[0].map(function(h) { return String(h || '').trim(); });
}

function projectCol(headers, name) {
  var i = headers.indexOf(name);
  return i < 0 ? 0 : i + 1;
}

function insertProjectHeader(sheet, headers, afterName, header) {
  if (headers.indexOf(header) >= 0) return headers;
  var at = headers.indexOf(afterName);
  if (at < 0) return headers;
  sheet.insertColumnAfter(at + 1);
  sheet.getRange(1, at + 2).setValue(header).setFontWeight('bold');
  return projectHeaderRow(sheet);
}

// Sheet cũ: chèn TenDayDu, TenRutGon ngay sau Ten_QH, rồi LinkQD. Ô tên còn trống thì điền cả danh sách.
function ensureProjectSheet(ss) {
  var sheet = ss.getSheetByName(PROJECT_SHEET_NAME);
  if (!sheet) {
    sheet = ss.insertSheet(PROJECT_SHEET_NAME);
    sheet.setFrozenRows(1);
    sheet.getRange(1, 1, 1, PROJECT_HEADERS.length).setValues([PROJECT_HEADERS]).setFontWeight('bold');
    return sheet;
  }
  var headers = projectHeaderRow(sheet);
  if (!headers[0]) {
    sheet.getRange(1, 1, 1, PROJECT_HEADERS.length).setValues([PROJECT_HEADERS]).setFontWeight('bold');
    return sheet;
  }
  headers = insertProjectHeader(sheet, headers, "Ten_QH", "TenDayDu");
  headers = insertProjectHeader(sheet, headers, headers.indexOf("TenDayDu") >= 0 ? "TenDayDu" : "Ten_QH", "TenRutGon");
  var linkAfter = headers.indexOf("TenRutGon") >= 0 ? "TenRutGon" : "Ten_QH";
  headers = insertProjectHeader(sheet, headers, linkAfter, PROJECT_LINK_HEADER);
  var missing = PROJECT_POP_HEADERS.filter(function(h) { return headers.indexOf(h) < 0; });
  if (missing.length) {
    var start = headers.length + 1;
    ensureSheetSize(sheet, 1, start + missing.length - 1);
    sheet.getRange(1, start, 1, missing.length).setValues([missing]).setFontWeight('bold');
  }
  fillProjectNameColumns(sheet, "");
  return sheet;
}

// forceProject: tính lại 2 cột của đúng đồ án đó (đổi tên khóa). Các ô đã có chữ thì giữ.
function fillProjectNameColumns(sheet, forceProject) {
  var headers = projectHeaderRow(sheet);
  var nameCol = projectCol(headers, "Ten_QH");
  var fullCol = projectCol(headers, "TenDayDu");
  var shortCol = projectCol(headers, "TenRutGon");
  if (!nameCol || !fullCol || !shortCol) return 0;
  var last = sheet.getLastRow();
  if (last < 2) return 0;
  var span = last - 1;
  var names = sheet.getRange(2, nameCol, span, 1).getValues();
  var fulls = sheet.getRange(2, fullCol, span, 1).getValues();
  var shorts = sheet.getRange(2, shortCol, span, 1).getValues();
  var fullOut = [];
  var shortOut = [];
  var n = 0;
  var force = String(forceProject || "");
  for (var i = 0; i < names.length; i++) {
    var project = String(names[i][0] || "").trim();
    var full = String(fulls[i][0] || "").trim();
    var brief = String(shorts[i][0] || "").trim();
    if (project && (project === force || !full || !brief)) {
      var pair = splitProjectName(project);
      if (project === force || !full) { full = pair.tenDayDu; n++; }
      if (project === force || !brief) { brief = pair.tenRutGon; n++; }
    }
    fullOut.push([full]);
    shortOut.push([brief]);
  }
  if (n) {
    sheet.getRange(2, fullCol, span, 1).setValues(fullOut);
    sheet.getRange(2, shortCol, span, 1).setValues(shortOut);
  }
  return n;
}

function projectRowOf(sheet, headers, project) {
  var nameCol = projectCol(headers, "Ten_QH");
  var last = sheet.getLastRow();
  if (nameCol && last > 1) {
    var names = sheet.getRange(2, nameCol, last - 1, 1).getValues();
    for (var i = 0; i < names.length; i++) {
      if (String(names[i][0] || '').trim() === project) return i + 2;
    }
  }
  return 0;
}

// reg = { boundary (GeoJSON ranh tổng), wards: [tên phường], infra, lands, popHT, popQH } — nhập lại cùng đồ án thì ghi đè dòng cũ,
// giữ LinkQD; dân số 0 / thiếu thì giữ ô cũ
function upsertProjectRegistry(ss, project, fileName, reg, currentTime) {
  var sheet = ensureProjectSheet(ss);
  var headers = projectHeaderRow(sheet);
  var row = projectRowOf(sheet, headers, project);
  var isNew = !row;
  if (isNew) row = Math.max(sheet.getLastRow(), 1) + 1;
  ensureSheetSize(sheet, row, Math.max(headers.length, PROJECT_HEADERS.length));
  var fields = {
    "Ten_QH": project,
    "File": fileName || project,
    "Phuong": (Array.isArray(reg.wards) ? reg.wards : []).join(', '),
    "SoCongTrinh": Number(reg.infra) || 0,
    "SoLoDat": Number(reg.lands) || 0,
    "ThoiGianNhap": currentTime,
    "Geojson": geoCell(reg.boundary)
  };
  if (isNew) fields[PROJECT_LINK_HEADER] = '';
  if (Number(reg.popHT) > 0) fields["DanSoHT"] = Math.round(Number(reg.popHT));
  if (Number(reg.popQH) > 0) fields["DanSoQH"] = Math.round(Number(reg.popQH));
  var geoCol = projectCol(headers, "Geojson");
  if (geoCol) sheet.getRange(row, geoCol).setNumberFormat("@");
  Object.keys(fields).forEach(function(h) {
    var c = projectCol(headers, h);
    if (c) sheet.getRange(row, c).setValue(fields[h]);
  });
  var pair = splitProjectName(project);
  var shown = { "TenDayDu": String(reg.tenDayDu || pair.tenDayDu || "").slice(0, 240), "TenRutGon": String(reg.tenRutGon || pair.tenRutGon || "").slice(0, 80) };
  Object.keys(shown).forEach(function(h) {
    var c = projectCol(headers, h);
    if (!c || !shown[h]) return;
    if (!isNew && String(sheet.getRange(row, c).getValue() || "").trim()) return;
    sheet.getRange(row, c).setValue(shown[h]);
  });
}

// Ghi hoặc xóa link truy cập quyết định (cột LinkQD). link rỗng = xóa ô.
function setProjectLink(body) {
  var project = String(body.project || '').trim();
  var link = String(body.link || '').trim();
  if (!project) return { "error": "Thiếu tên đồ án" };
  if (link.length > 2000) return { "error": "Link quá dài" };
  if (link && !/^https?:\/\//i.test(link)) return { "error": "Link không hợp lệ" };
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var sheet = ensureProjectSheet(ss);
    var headers = projectHeaderRow(sheet);
    var nameCol = projectCol(headers, "Ten_QH");
    var linkCol = projectCol(headers, PROJECT_LINK_HEADER);
    if (!nameCol || !linkCol) return { "error": "Sheet DS_DoAn thiếu cột LinkQD" };
    var row = projectRowOf(sheet, headers, project);
    if (!row) {
      row = Math.max(sheet.getLastRow(), 1) + 1;
      ensureSheetSize(sheet, row, headers.length);
      sheet.getRange(row, nameCol).setValue(project);
    }
    sheet.getRange(row, linkCol).setValue(link);
    return { "success": true, "row": row };
  } catch (err) {
    return { "error": String(err) };
  } finally {
    lock.releaseLock();
  }
}

// Xóa các dòng (số dòng 1-based, tăng dần) theo từng khối liền nhau, từ dưới lên.
// Sheet không cho xóa hết mọi dòng không cố định: xóa tới dòng cuối thì chèn thêm 1 dòng trống trước
function deleteRowBlocks(sheet, rows) {
  var k = rows.length - 1;
  while (k >= 0) {
    var end = rows[k];
    var start = end;
    while (k > 0 && rows[k - 1] === start - 1) { k--; start--; }
    if (end >= sheet.getMaxRows()) sheet.insertRowsAfter(sheet.getMaxRows(), 1);
    sheet.deleteRows(start, end - start + 1);
    k--;
  }
}

// { keys: { "tab|id": true }, rows: [{ row, key, values, geojson }] sao lưu sẵn có của đồ án, pending: hàng chờ ghi }
function readProjectBackup(ss, project) {
  var out = { keys: {}, rows: [], pending: [] };
  var sheet = ss.getSheetByName(BACKUP_SHEET_NAME);
  if (!sheet || sheet.getLastRow() < 2) return out;
  sheet.getRange(2, 1, sheet.getLastRow() - 1, BACKUP_HEADERS.length).getValues().forEach(function(v, i) {
    if (String(v[0] || '').trim() !== project) return;
    var key = String(v[1]).trim() + '|' + String(v[2]).trim();
    out.keys[key] = true;
    out.rows.push({ row: i + 2, key: key, values: v[4], geojson: v[5] });
  });
  return out;
}

function snapshotRow(backup, c, r, project, currentTime) {
  var tab = String(c.sheet.getName()).trim();
  var id = String(cellAt(c.data[r], c.col.id) || '').trim();
  var key = tab + '|' + id;
  if (!id || backup.keys[key]) return;
  var headers = c.data[0];
  var formulas = c.sheet.getRange(r + 1, 1, 1, headers.length).getFormulas()[0];
  var old = {};
  BACKUP_COL_KEYS.forEach(function(k) {
    var idx = c.col[k];
    if (idx === undefined || idx < 0) return;
    var v = c.data[r][idx];
    old[String(headers[idx]).trim()] = formulas[idx] ? { f: formulas[idx] } : v instanceof Date ? { d: v.toISOString() } : { v: v };
  });
  var geo = '';
  if (c.col.geojson >= 0 && !formulas[c.col.geojson]) {
    old[String(headers[c.col.geojson]).trim()] = { g: true };
    geo = String(c.data[r][c.col.geojson] || '');
  }
  backup.keys[key] = true;
  backup.pending.push([project, tab, id, currentTime, JSON.stringify(old), geo]);
}

function appendProjectBackup(ss, backup) {
  if (!backup.pending.length) return;
  var sheet = ss.getSheetByName(BACKUP_SHEET_NAME);
  if (!sheet) {
    sheet = ss.insertSheet(BACKUP_SHEET_NAME);
    sheet.getRange(1, 1, 1, BACKUP_HEADERS.length).setValues([BACKUP_HEADERS]).setFontWeight('bold');
    sheet.setFrozenRows(1);
    sheet.hideSheet();
  }
  var start = sheet.getLastRow() + 1;
  ensureSheetSize(sheet, start + backup.pending.length - 1, BACKUP_HEADERS.length);
  sheet.getRange(start, 5, backup.pending.length, 2).setNumberFormat("@");
  sheet.getRange(start, 1, backup.pending.length, BACKUP_HEADERS.length).setValues(backup.pending);
  backup.pending = [];
}

// Ghi trả giá trị cũ theo tên cột (cột đã đổi chỗ vẫn đúng; cột đã bị xóa thì bỏ qua)
function restoreRow(sheet, headers, rowNum, entry) {
  var old;
  try { old = JSON.parse(entry.values || '{}'); } catch (e) { return false; }
  Object.keys(old).forEach(function(h) {
    var idx = headers.indexOf(h);
    if (idx < 0) return;
    var cell = sheet.getRange(rowNum, idx + 1);
    var o = old[h] || {};
    if (o.g) cell.setValue(String(entry.geojson || ''));
    else if (o.f) cell.setFormula(o.f);
    else if (o.d) cell.setValue(new Date(o.d));
    else cell.setValue(o.v === undefined || o.v === null ? '' : o.v);
  });
  return true;
}

/**
 * Xóa toàn bộ 1 đồ án (body.project = Ten_QH) ở các tab hạ tầng: dòng do đồ án tạo (kể cả dòng mảnh phường) bị xóa;
 * dòng có sẵn mà đồ án đã ghi đè (có sao lưu ở DoAn_SaoLuu) được ghi trả giá trị cũ. Xóa thêm tab DXF-NN của đồ án,
 * ranh CAD_Polygon của các dòng bị xóa / nhập từ file đồ án, dòng DS_DoAn và sao lưu của đồ án.
 */
function deleteProject(body) {
  var project = String(body.project || '').trim();
  if (!project) return { "error": "Thiếu tên đồ án" };
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var ids = {};
  var infra = 0, lands = 0, polygons = 0, restored = 0;
  var tabs = [];
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var backup = readProjectBackup(ss, project);
    var entryOf = {};
    backup.rows.forEach(function(e) { entryOf[e.key] = e; });
    ss.getSheets().forEach(function(sheet) {
      var name = String(sheet.getName()).trim();
      var dxf = /^DXF-\d+$/i.test(name);
      if ((!dxf && !isValidInfraSheet(name)) || sheet.getLastRow() < 2) return;
      var data = sheet.getDataRange().getValues();
      var col = getColumnMap(data[0]);
      if (col.tenQH < 0) return;
      var headers = data[0].map(function(h) { return String(h).trim(); });
      var rows = [];
      for (var r = 1; r < data.length; r++) {
        if (String(data[r][col.tenQH] || '').trim() !== project) continue;
        if (!dxf && col.id >= 0) {
          var id = String(data[r][col.id] || '').trim();
          var entry = entryOf[name + '|' + id];
          if (entry && restoreRow(sheet, headers, r + 1, entry)) { restored++; continue; }
          ids[id] = true;
        }
        rows.push(r + 1);
      }
      if (!rows.length) return;
      if (dxf) lands += rows.length; else infra += rows.length;
      if (dxf && rows.length === data.length - 1) {
        ss.deleteSheet(sheet);
        tabs.push(name);
        return;
      }
      deleteRowBlocks(sheet, rows);
    });

    var cad = ss.getSheetByName(CAD_SHEET_NAME);
    if (cad && cad.getLastRow() > 1) {
      var cadRows = [];
      cad.getRange(2, 1, cad.getLastRow() - 1, CAD_HEADERS.length).getValues().forEach(function(v, i) {
        if (ids[String(v[0] || '').trim()] || projectTitle(v[3]) === project) cadRows.push(i + 2);
      });
      deleteRowBlocks(cad, cadRows);
      polygons = cadRows.length;
    }

    var reg = ss.getSheetByName(PROJECT_SHEET_NAME);
    if (reg && reg.getLastRow() > 1) {
      var regRows = [];
      reg.getRange(2, 1, reg.getLastRow() - 1, 1).getValues().forEach(function(v, i) {
        if (String(v[0] || '').trim() === project) regRows.push(i + 2);
      });
      deleteRowBlocks(reg, regRows);
    }

    var bak = ss.getSheetByName(BACKUP_SHEET_NAME);
    if (bak && backup.rows.length) deleteRowBlocks(bak, backup.rows.map(function(e) { return e.row; }));
    SpreadsheetApp.flush();
  } finally {
    lock.releaseLock();
  }

  syncSheetsToGCS(body.syncCad !== false);
  return { "success": true, "infra": infra, "restored": restored, "lands": lands, "polygons": polygons, "tabs": tabs };
}

// Ghi đè các ô của 1 cột (từ dòng 2) mà next(value) trả chuỗi mới; next trả null = giữ. Ghi theo từng đoạn dòng liền nhau
function rewriteColumn(sheet, colIdx, next) {
  if (!sheet || colIdx < 0 || sheet.getLastRow() < 2) return 0;
  var vals = sheet.getRange(2, colIdx + 1, sheet.getLastRow() - 1, 1).getValues();
  var changed = 0, start = -1;
  var flush = function(end) {
    if (start < 0) return;
    sheet.getRange(start + 2, colIdx + 1, end - start, 1).setValues(vals.slice(start, end));
    start = -1;
  };
  for (var i = 0; i < vals.length; i++) {
    var v = next(vals[i][0]);
    if (v === null) { flush(i); continue; }
    vals[i][0] = v;
    changed++;
    if (start < 0) start = i;
  }
  flush(vals.length);
  return changed;
}

/**
 * Đổi tên đồ án (body.project → body.newName) ở mọi nơi Sheet dùng Ten_QH làm khóa: tab hạ tầng, tab DXF-NN, DS_DoAn,
 * DoAn_SaoLuu; cột File của CAD_Polygon (deleteProject nhận ranh lô theo tên file). Gọi lại lần 2 không đổi gì thêm.
 */
function renameProject(body) {
  var project = String(body.project || '').trim();
  var newName = String(body.newName || '').trim();
  if (!project || !newName) return { "error": "Thiếu tên đồ án" };
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var same = function(v) { return String(v || '').trim() === project ? newName : null; };
  var infra = 0, lands = 0, registry = 0, backups = 0, polygons = 0;
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    ss.getSheets().forEach(function(sheet) {
      var name = String(sheet.getName()).trim();
      var dxf = /^DXF-\d+$/i.test(name);
      if ((!dxf && !isValidInfraSheet(name)) || sheet.getLastRow() < 2) return;
      var col = getColumnMap(sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0]);
      var n = rewriteColumn(sheet, col.tenQH, same);
      if (dxf) lands += n; else infra += n;
    });
    registry = rewriteColumn(ss.getSheetByName(PROJECT_SHEET_NAME), 0, same);
    if (ss.getSheetByName(PROJECT_SHEET_NAME)) fillProjectNameColumns(ensureProjectSheet(ss), newName);
    backups = rewriteColumn(ss.getSheetByName(BACKUP_SHEET_NAME), 0, same);
    polygons = rewriteColumn(ss.getSheetByName(CAD_SHEET_NAME), CAD_HEADERS.indexOf("File"), function(v) {
      var file = String(v || '').trim();
      if (projectTitle(file) !== project) return null;
      var at = file.lastIndexOf(project);
      return file.slice(0, at) + newName + file.slice(at + project.length);
    });
    SpreadsheetApp.flush();
  } finally {
    lock.releaseLock();
  }

  if (infra || lands) syncSheetsToGCS(false);
  return { "success": true, "infra": infra, "lands": lands, "registry": registry, "backups": backups, "polygons": polygons };
}

// Tab Chung cư: admin xác nhận ứng viên (tên, vị trí, tầng, căn, dân, nguồn, cờ đã xác minh).
const CHUNG_CU_SHEET = "Chung cư";
const CHUNG_CU_HEADERS = ["ID", "Ten", "KinhDo", "ViDo", "PhuongXa", "SoTang", "SoCan", "DanCu", "DienTich", "Nguon", "TinCay", "DaXacMinh", "GhiChu"];
const CHUNG_CU_FILE = "gba/chungcu.json";

function ensureChungCuSheet(ss) {
  var sheet = ss.getSheetByName(CHUNG_CU_SHEET);
  if (!sheet) sheet = ss.insertSheet(CHUNG_CU_SHEET);
  var width = CHUNG_CU_HEADERS.length;
  if (sheet.getLastRow() === 0) {
    sheet.getRange(1, 1, 1, width).setValues([CHUNG_CU_HEADERS]);
    sheet.setFrozenRows(1);
    return sheet;
  }
  var headers = sheet.getRange(1, 1, 1, Math.max(sheet.getLastColumn(), 1)).getValues()[0].map(function(h) { return String(h || "").trim(); });
  if (headers[0] !== "ID") {
    sheet.insertRowBefore(1);
    sheet.getRange(1, 1, 1, width).setValues([CHUNG_CU_HEADERS]);
    sheet.setFrozenRows(1);
  }
  return sheet;
}

function chungCuNumber(v) {
  if (v === "" || v == null) return null;
  var n = Number(String(v).replace(",", "."));
  return isFinite(n) ? n : null;
}

function readChungCu(ss) {
  var sheet = ensureChungCuSheet(ss);
  var data = sheet.getDataRange().getValues();
  var items = [];
  for (var r = 1; r < data.length; r++) {
    var id = String(data[r][0] || "").trim();
    if (!id) continue;
    var verified = String(data[r][11] || "").trim().toUpperCase();
    items.push({
      id: id,
      name: String(data[r][1] || ""),
      lng: chungCuNumber(data[r][2]),
      lat: chungCuNumber(data[r][3]),
      ward: String(data[r][4] || ""),
      floors: chungCuNumber(data[r][5]),
      units: chungCuNumber(data[r][6]),
      residents: chungCuNumber(data[r][7]),
      footprint: chungCuNumber(data[r][8]),
      source: String(data[r][9] || "sheet"),
      confidence: String(data[r][10] || ""),
      verified: verified === "TRUE" || verified === "1" || data[r][11] === true,
      note: String(data[r][12] || "")
    });
  }
  return { v: 1, items: items };
}

function syncChungCu(ss) {
  try {
    var payload = readChungCu(ss);
    uploadToGCS(JSON.stringify(payload), CHUNG_CU_FILE);
    return payload.items.length;
  } catch (err) {
    Logger.log("⚠ Chung cư: " + err);
    return 0;
  }
}

function saveChungCu(body) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ensureChungCuSheet(ss);
  var items = (body && body.items) || [];
  if (!items.length) return { error: "Không có dòng chung cư" };
  var data = sheet.getDataRange().getValues();
  var rowOf = {};
  for (var r = 1; r < data.length; r++) rowOf[String(data[r][0] || "").trim()] = r + 1;
  items.forEach(function(it) {
    var id = String(it.id || "").trim();
    if (!id) return;
    var row = [
      id,
      String(it.name || ""),
      it.lng == null ? "" : it.lng,
      it.lat == null ? "" : it.lat,
      String(it.ward || ""),
      it.floors == null ? "" : it.floors,
      it.units == null ? "" : it.units,
      it.residents == null ? "" : it.residents,
      it.footprint == null ? "" : it.footprint,
      String(it.source || "sheet"),
      String(it.confidence || ""),
      it.verified ? "TRUE" : "FALSE",
      String(it.note || "")
    ];
    var at = rowOf[id];
    if (at) sheet.getRange(at, 1, 1, row.length).setValues([row]);
    else {
      sheet.appendRow(row);
      rowOf[id] = sheet.getLastRow();
    }
  });
  var n = syncChungCu(ss);
  return { saved: true, count: n };
}

// Tab chung cư: đúng tên NOXH trước, không có thì tab đánh số (14-NOXH). Chưa có tab thì missing=true, không tự tạo khi đọc.
const NOXH_SHEET = "NOXH";
const NOXH_HEADERS = ["Trạng thái", "Tên", "Mô tả", "Dân số", "Diện tích (ha)", "MĐXD (%)", "Tầng cao", "HSSDĐ", "Số căn hộ", "WKT", "Loại", "loai_chi_tiet", "do_tin_cay", "ghi_chu_dinh_vi"];
const NOXH_FILE = "gba/noxh.json";
const NOXH_ALIAS = {
  status: ["trangthai", "status", "tinhtrang"],
  name: ["ten", "tencongtrinh", "name"],
  detail: ["mota", "detail", "ghichu", "diengiai"],
  residents: ["danso", "dancu", "residents", "sodan"],
  siteHa: ["dientichha", "dientich", "siteha"],
  coverage: ["mdxd", "mdxdpct", "coverage", "matdo"],
  floors: ["tangcao", "tang", "sotang", "floors"],
  far: ["hssdd", "far", "hesosdd"],
  units: ["socanho", "socan", "units"],
  wkt: ["wkt", "wktsimplified", "ranh"],
  kind: ["loai", "phanloai", "kind", "nhom"],
  kindDetail: ["loaichitiet", "chitietloai", "kinddetail"],
  confidence: ["dotincay", "tincay", "confidence"],
  locateNote: ["ghichudinhvi", "dinhvi", "locatenote"],
  id: ["id", "madoituong", "iddoiduong"],
  lat: ["vido", "lat", "latitude"],
  lng: ["kinhdo", "lng", "longitude"],
  ward: ["phuongxa", "tenxaphuong", "ward", "xaphuong"]
};

function findNoxhSheet(ss) {
  var exact = ss.getSheetByName(NOXH_SHEET);
  if (exact) return exact;
  var sheets = ss.getSheets();
  for (var i = 0; i < sheets.length; i++) {
    if (/^\s*\d+\s*[-_.]\s*NOXH\s*$/i.test(sheets[i].getName())) return sheets[i];
  }
  return null;
}

function noxhFold(text) {
  var s = String(text || "").toLowerCase();
  var from = "àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ";
  var to = "aaaaaaaaaaaaaaaaaeeeeeeeeeeeiiiiiooooooooooooooooouuuuuuuuuuuyyyyyd";
  var out = "";
  for (var i = 0; i < s.length; i++) {
    var p = from.indexOf(s.charAt(i));
    out += p >= 0 ? to.charAt(p) : s.charAt(i);
  }
  return out.replace(/[^a-z0-9]+/g, "");
}

function noxhHeaderIndex(headers) {
  var idx = {};
  for (var i = 0; i < headers.length; i++) {
    var f = noxhFold(headers[i]);
    if (!f) continue;
    for (var field in NOXH_ALIAS) {
      if (idx[field] != null) continue;
      if (NOXH_ALIAS[field].indexOf(f) !== -1) idx[field] = i;
    }
  }
  return idx;
}

function noxhCell(row, idx, field) {
  if (idx[field] == null) return "";
  var v = row[idx[field]];
  return v == null ? "" : v;
}

function readNoxh(ss) {
  var sheet = findNoxhSheet(ss);
  if (!sheet) return { v: 1, missing: true, items: [] };
  if (sheet.getLastRow() < 1) return { v: 1, missing: false, items: [] };
  var data = sheet.getDataRange().getValues();
  var idx = noxhHeaderIndex(data[0]);
  var items = [];
  for (var r = 1; r < data.length; r++) {
    var name = String(noxhCell(data[r], idx, "name") || "").trim();
    var wkt = String(noxhCell(data[r], idx, "wkt") || "").trim();
    var id = String(noxhCell(data[r], idx, "id") || "").trim();
    var lat = chungCuNumber(noxhCell(data[r], idx, "lat"));
    var lng = chungCuNumber(noxhCell(data[r], idx, "lng"));
    if (!name && !wkt && !id && lat == null && lng == null) continue;
    items.push({
      id: id,
      name: name,
      detail: String(noxhCell(data[r], idx, "detail") || ""),
      residents: chungCuNumber(noxhCell(data[r], idx, "residents")),
      siteHa: chungCuNumber(noxhCell(data[r], idx, "siteHa")),
      coverage: chungCuNumber(noxhCell(data[r], idx, "coverage")),
      floors: chungCuNumber(noxhCell(data[r], idx, "floors")),
      far: chungCuNumber(noxhCell(data[r], idx, "far")),
      units: chungCuNumber(noxhCell(data[r], idx, "units")),
      wkt: wkt,
      status: String(noxhCell(data[r], idx, "status") || ""),
      kind: String(noxhCell(data[r], idx, "kind") || ""),
      kindDetail: String(noxhCell(data[r], idx, "kindDetail") || ""),
      confidence: String(noxhCell(data[r], idx, "confidence") || ""),
      locateNote: String(noxhCell(data[r], idx, "locateNote") || ""),
      lat: lat,
      lng: lng,
      ward: String(noxhCell(data[r], idx, "ward") || "")
    });
  }
  return {
    v: 1,
    missing: false,
    updated: Utilities.formatDate(new Date(), "Asia/Ho_Chi_Minh", "dd/MM/yyyy HH:mm:ss"),
    items: items
  };
}

function syncNoxh(ss) {
  try {
    var payload = readNoxh(ss);
    uploadToGCS(JSON.stringify(payload), NOXH_FILE);
    return payload.items.length;
  } catch (err) {
    Logger.log("⚠ NOXH: " + err);
    return 0;
  }
}

function noxhEnsureColumn(sheet, idx, field, title) {
  if (idx[field] != null) return;
  var col = Math.max(sheet.getLastColumn(), 1);
  var head = String(sheet.getRange(1, col).getValue() || "").trim();
  if (head) col += 1;
  sheet.getRange(1, col).setValue(title);
  idx[field] = col - 1;
}

function saveNoxh(body) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = findNoxhSheet(ss);
  if (!sheet) {
    sheet = ss.insertSheet(NOXH_SHEET);
    sheet.getRange(1, 1, 1, NOXH_HEADERS.length).setValues([NOXH_HEADERS]);
    sheet.setFrozenRows(1);
  }
  var items = (body && body.items) || [];
  if (!items.length) return { error: "Không có dòng NOXH" };
  if (sheet.getLastRow() < 1) {
    sheet.getRange(1, 1, 1, NOXH_HEADERS.length).setValues([NOXH_HEADERS]);
    sheet.setFrozenRows(1);
  }
  var width = Math.max(sheet.getLastColumn(), NOXH_HEADERS.length);
  var headers = sheet.getRange(1, 1, 1, width).getValues()[0];
  var idx = noxhHeaderIndex(headers);
  if (idx.name == null && idx.wkt == null) {
    sheet.getRange(1, 1, 1, NOXH_HEADERS.length).setValues([NOXH_HEADERS]);
    headers = NOXH_HEADERS.slice();
    idx = noxhHeaderIndex(headers);
    width = NOXH_HEADERS.length;
  }
  noxhEnsureColumn(sheet, idx, "status", "Trạng thái");
  noxhEnsureColumn(sheet, idx, "name", "Tên");
  noxhEnsureColumn(sheet, idx, "wkt", "WKT");
  noxhEnsureColumn(sheet, idx, "kind", "Loại");
  noxhEnsureColumn(sheet, idx, "kindDetail", "loai_chi_tiet");
  noxhEnsureColumn(sheet, idx, "confidence", "do_tin_cay");
  noxhEnsureColumn(sheet, idx, "locateNote", "ghi_chu_dinh_vi");
  var maxIdx = 0;
  for (var field in idx) if (idx[field] > maxIdx) maxIdx = idx[field];
  width = Math.max(sheet.getLastColumn(), width, maxIdx + 1);
  var data = sheet.getLastRow() >= 1 ? sheet.getRange(1, 1, sheet.getLastRow(), width).getValues() : [NOXH_HEADERS];
  items.forEach(function(it) {
    var wantId = String(it.id || "").trim();
    var wantName = String(it.name || "").trim();
    var at = 0;
    for (var r = 1; r < data.length; r++) {
      var rid = String(noxhCell(data[r], idx, "id") || "").trim();
      var rname = String(noxhCell(data[r], idx, "name") || "").trim();
      if ((wantId && rid && rid === wantId) || (wantName && rname === wantName)) {
        at = r + 1;
        break;
      }
    }
    var row = at ? data[at - 1].slice() : [];
    while (row.length < width) row.push("");
    function put(field, value) {
      if (idx[field] == null) return;
      row[idx[field]] = value == null ? "" : value;
    }
    var status = String(it.status || "");
    var folded = noxhFold(status);
    var hien = folded === "hientrang" || folded === "dahoanthanh" || folded === "hoanthanh" || folded === "true" || folded === "1" || folded.indexOf("hientrang") >= 0 || folded.indexOf("dahoanthanh") >= 0;
    var kindFold = noxhFold(it.kind);
    var kind = "";
    if (kindFold.indexOf("thuongmai") >= 0 || kindFold === "tm") kind = "Thương mại";
    else if (kindFold.indexOf("noxh") >= 0 || kindFold.indexOf("xahoi") >= 0) kind = "NOXH";
    put("id", wantId);
    put("status", hien ? "Hiện trạng" : "Quy hoạch");
    put("name", wantName);
    put("detail", it.detail || "");
    put("residents", it.residents == null ? "" : it.residents);
    put("siteHa", it.siteHa == null ? "" : it.siteHa);
    put("coverage", it.coverage == null ? "" : it.coverage);
    put("floors", it.floors == null ? "" : it.floors);
    put("far", it.far == null ? "" : it.far);
    put("units", it.units == null ? "" : it.units);
    put("wkt", it.wkt || "");
    put("kind", kind);
    if (it.kindDetail != null) put("kindDetail", it.kindDetail);
    if (it.confidence != null) put("confidence", it.confidence);
    if (it.locateNote != null) put("locateNote", it.locateNote);
    put("lat", it.lat == null ? "" : it.lat);
    put("lng", it.lng == null ? "" : it.lng);
    put("ward", it.ward || "");
    if (at) sheet.getRange(at, 1, 1, width).setValues([row]);
    else {
      sheet.appendRow(row);
      data.push(row);
    }
  });
  var n = syncNoxh(ss);
  return { saved: true, count: n };
}