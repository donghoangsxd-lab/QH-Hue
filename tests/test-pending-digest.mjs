// Kiểm thử apps-script/PendingDigest.gs (email tổng hợp hồ sơ chờ duyệt 8:00 hằng ngày).
// Chạy: node tests/test-pending-digest.mjs
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const digestSrc = fs.readFileSync(path.join(root, 'apps-script/PendingDigest.gs'), 'utf8');
const codeSrc = fs.readFileSync(path.join(root, 'apps-script/Code.gs'), 'utf8');

const CHO_DUYET_HEADERS = ['Id', 'Email', 'HoTen', 'DonVi', 'Loai', 'DoAn', 'TrangThai', 'ThoiGian', 'LyDo', 'Gcs', 'TomTat'];
const INFRA_HEADERS = ['ID_DoiTuong', 'Ten_CongTrinh', 'Ten_XaPhuong', 'Nhom_HaTang', 'Latitude', 'Longitude',
  'QuyMo_HT', 'QuyMo_QH', 'Ten_QH', 'TrangThai', 'ThoiGianCapNhat', 'Note', 'Geojson'];

function pad(n) { return String(n).padStart(2, '0'); }

function makeEnv(data) {
  const env = {
    data,
    props: {},
    mails: [],
    logs: [],
    triggers: [],
    created: [],
    mailFail: false
  };
  const sheet = (name, rows) => ({
    getName: () => name,
    getLastRow: () => rows.length,
    getDataRange: () => ({ getValues: () => rows.map(r => r.slice()) })
  });
  env.SpreadsheetApp = {
    getActiveSpreadsheet: () => ({
      getSheetByName: (n) => (n === 'ChoDuyet' && env.data.choDuyet ? sheet('ChoDuyet', env.data.choDuyet) : null),
      getSheets: () => Object.entries(env.data.infra || {}).map(([n, rows]) => sheet(n, rows))
    })
  };
  env.UrlFetchApp = {
    fetch: (url) => {
      const m = url.match(/\/o\/([^?]+)\?alt=media/);
      const name = decodeURIComponent(m[1]);
      assert.match(url, /\/b\/hue-infra-data-us\//);
      const entry = env.data.gcs[name];
      if (entry && entry.error) return { getResponseCode: () => entry.error, getContentText: () => 'err' };
      if (entry === undefined) return { getResponseCode: () => 404, getContentText: () => '' };
      return { getResponseCode: () => 200, getContentText: () => JSON.stringify(entry) };
    }
  };
  const mkTrigger = (handler, cfg) => ({ getHandlerFunction: () => handler, cfg });
  env.ScriptApp = {
    getOAuthToken: () => 'token',
    getProjectTriggers: () => env.triggers.slice(),
    deleteTrigger: (t) => { env.triggers = env.triggers.filter(x => x !== t); },
    newTrigger: (handler) => {
      const cfg = { handler };
      const b = {
        timeBased: () => b,
        everyDays: (n) => { cfg.everyDays = n; return b; },
        atHour: (h) => { cfg.atHour = h; return b; },
        nearMinute: (m) => { cfg.nearMinute = m; return b; },
        inTimezone: (tz) => { cfg.tz = tz; return b; },
        create: () => { const t = mkTrigger(handler, cfg); env.triggers.push(t); env.created.push(cfg); return t; }
      };
      return b;
    }
  };
  env.mkTrigger = mkTrigger;
  const propsApi = {
    getProperty: (k) => (k in env.props ? env.props[k] : null),
    setProperty: (k, v) => { env.props[k] = String(v); return propsApi; },
    setProperties: (obj) => { Object.entries(obj).forEach(([k, v]) => { env.props[k] = String(v); }); return propsApi; },
    deleteProperty: (k) => { delete env.props[k]; return propsApi; }
  };
  env.PropertiesService = { getScriptProperties: () => propsApi };
  env.MailApp = {
    sendEmail: (msg) => {
      if (env.mailFail) throw new Error('Service invoked too many times for one day: email');
      env.mails.push(msg);
    }
  };
  env.Utilities = {
    formatDate: (d, tz, fmt) => {
      assert.equal(tz, 'Asia/Ho_Chi_Minh');
      const t = new Date(d.getTime() + 7 * 3600 * 1000);
      const map = { yyyy: t.getUTCFullYear(), MM: pad(t.getUTCMonth() + 1), dd: pad(t.getUTCDate()), HH: pad(t.getUTCHours()), mm: pad(t.getUTCMinutes()) };
      return fmt.replace(/yyyy|MM|dd|HH|mm/g, k => map[k]);
    }
  };
  env.Logger = { log: (m) => env.logs.push(String(m)) };
  env.LockService = { getScriptLock: () => ({ tryLock: () => true, releaseLock: () => {} }) };

  const ctx = vm.createContext({
    SpreadsheetApp: env.SpreadsheetApp, UrlFetchApp: env.UrlFetchApp, ScriptApp: env.ScriptApp,
    PropertiesService: env.PropertiesService, MailApp: env.MailApp, Utilities: env.Utilities,
    Logger: env.Logger, LockService: env.LockService, console
  });
  // Nạp Code.gs trước để dùng lại BUCKET_NAME, VALID_PREFIXES, readPendingCadIndex như khi chạy thật.
  vm.runInContext(codeSrc, ctx, { filename: 'Code.gs' });
  vm.runInContext(digestSrc, ctx, { filename: 'PendingDigest.gs' });
  env.ctx = ctx;
  env.run = (fn) => vm.runInContext(fn + '()', ctx);
  env.seen = () => {
    const head = env.props.PENDING_DIGEST_SEEN_JSON;
    if (!head) return [];
    const m = head.match(/^@parts:(\d+)$/);
    let text = head;
    if (m) { text = ''; for (let i = 0; i < Number(m[1]); i++) text += env.props['PENDING_DIGEST_SEEN_JSON_' + i] || ''; }
    return JSON.parse(text);
  };
  return env;
}

const T0 = Date.UTC(2026, 11, 18, 3, 0, 0); // 10:00 giờ VN

function baseData() {
  return {
    choDuyet: [
      CHO_DUYET_HEADERS,
      ['a'.repeat(32), 'canbo1@example.com', 'Nguyễn Văn A', 'xa:phu-xuan', 'chi-tieu', '', 'cho_duyet', new Date(T0), '', 'cho-duyet/' + 'a'.repeat(32) + '.json', 'xa:phu-xuan'],
      ['b'.repeat(32), 'canbo2@example.com', 'Trần Thị B', 'tp:TP', 'van-ban', 'QHCT phường Vỹ Dạ', 'cho_duyet', new Date(T0 + 3600e3), '', 'cho-duyet/' + 'b'.repeat(32) + '.json', 'Thuyết minh · tm.pdf'],
      ['c'.repeat(32), 'x@example.com', 'Đã duyệt', 'tp:TP', 'du-an', 'Dự án cũ', 'da_duyet', new Date(T0), '', '', '']
    ],
    infra: {
      '1-CV Công viên': [
        INFRA_HEADERS,
        ['CV-001', 'Công viên A', 'Phường Vỹ Dạ', '', '', '', 100, '', '', true, '01/12/2026 08:00:00', '', ''],
        ['CV-009', 'Công viên đề xuất', 'Phường An Cựu', '', '', '', 0, 500, '', false, '17/12/2026 09:30:00', 'Đề xuất quy hoạch mới từ GEE', '']
      ],
      '13-BUS': [
        INFRA_HEADERS,
        ['BUS-003', 'Trạm xe buýt Bến xe', 'Phường Phú Hội', 'Cấp đô thị', '', '', 0, '', '', 'FALSE', '16/12/2026 10:00:00', 'Đề xuất từ OpenStreetMap (OSM:node/123)', '']
      ],
      'NOXH': [['Trạng thái', 'Tên'], ['FALSE', 'Không phải tab hạ tầng']]
    },
    gcs: {
      'pending/cad/index.json': {
        v: 1, saved: T0,
        items: [{ id: 'f'.repeat(24), ext: 'dxf', fileName: 'QH-khu-A.dxf', phase: 'QH', sender: 'Lê C', note: 'Gửi bổ sung', summary: { parcels: 12 }, size: 1000, at: T0 }]
      },
      'projects/decision-proposals.json': {
        v: 1,
        items: { 'QHPK khu D': { slug: 'qhpk-khu-d', name: 'QD-123.pdf', bytes: 512000, at: T0, docs: { 'thuyet-minh': { name: 'tm.pdf', bytes: 10, at: T0 } } } }
      },
      'projects/adjustments.json': {
        v: 1,
        items: [
          { id: '1'.repeat(16), tenQH: 'QHCT phường Thuận Hóa', slug: 'qhct-thuan-hoa', status: 'pending', title: 'ĐCCB lô A1', lots: 3, at: T0, sender: 'Phạm D', note: 'Điều chỉnh lộ giới' },
          { id: '2'.repeat(16), tenQH: 'QHCT đã duyệt', slug: 'x', status: 'approved', title: 'Cũ', lots: 1, at: T0, sender: '' }
        ]
      }
    }
  };
}

let passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('  ok  ' + name); }
  catch (err) { console.error('  FAIL ' + name); console.error(err); process.exitCode = 1; }
}

console.log('test-pending-digest');

test('quét đủ 5 nguồn, có hồ sơ mới → gửi đúng 1 email tới donghoangsxd@gmail.com với đủ thông tin', () => {
  const env = makeEnv(baseData());
  const res = env.run('sendDailyPendingDigest');
  assert.equal(res.sent, true);
  assert.equal(res.fresh, 7);
  assert.equal(env.mails.length, 1);
  const m = env.mails[0];
  assert.equal(m.to, 'donghoangsxd@gmail.com');
  assert.match(m.subject, /^\[QH-Hue\] Có 7 hồ sơ chờ phê duyệt mới \(\d{2}\/\d{2}\/\d{4}\)$/);
  for (const s of ['Nguyễn Văn A', 'canbo1@example.com', 'Chỉ tiêu đô thị', 'QHCT phường Vỹ Dạ', 'Thuyết minh · tm.pdf',
    'QH-khu-A.dxf', 'Lê C', '12 đối tượng', 'CV-009', 'Công viên đề xuất', 'BUS-003', 'Nhập từ OSM (Admin)',
    'QHPK khu D', 'QD-123.pdf', 'QHCT phường Thuận Hóa', 'ĐCCB lô A1', 'Phạm D', 'https://qh-hue.donghoangsxd.workers.dev']) {
    assert.ok(m.body.includes(s), 'plain text thiếu: ' + s);
    assert.ok(m.htmlBody.includes(s.replace(/&/g, '&amp;')), 'html thiếu: ' + s);
  }
  assert.ok(!m.body.includes('Dự án cũ'), 'không báo dòng đã duyệt');
  assert.ok(!m.body.includes('Công viên A'), 'không báo điểm đã duyệt');
  assert.ok(!m.body.includes('QHCT đã duyệt'), 'không báo ĐCCB đã duyệt');
  assert.ok(m.body.includes('18/12/2026 10:00'), 'thời gian theo giờ VN');
  assert.deepEqual(env.seen().sort(), ['cad:' + 'f'.repeat(24), 'cd:' + 'a'.repeat(32), 'cd:' + 'b'.repeat(32),
    'dc:' + '1'.repeat(16), 'pt:1-CV:CV-009', 'pt:13-BUS:BUS-003', 'qd:QHPK khu D:' + T0].sort());
});

test('chạy lần 2 khi không có hồ sơ mới → KHÔNG gửi email', () => {
  const env = makeEnv(baseData());
  env.run('sendDailyPendingDigest');
  const before = JSON.stringify(env.props);
  const res = env.run('sendDailyPendingDigest');
  assert.equal(res.sent, false);
  assert.equal(res.fresh, 0);
  assert.equal(env.mails.length, 1);
  assert.equal(JSON.stringify(env.props), before);
});

test('hồ sơ cũ được duyệt + 1 hồ sơ mới → prune ID cũ, chỉ báo 1 hồ sơ mới', () => {
  const data = baseData();
  const env = makeEnv(data);
  env.run('sendDailyPendingDigest');
  // Hồ sơ chỉ tiêu của A được duyệt; điểm CV-009 được duyệt; thêm 1 ĐCCB sổ tay mới.
  data.choDuyet[1][6] = 'da_duyet';
  data.infra['1-CV Công viên'][2][9] = true;
  data.choDuyet.push(['d'.repeat(32), 'u@example.com', 'Người E', 'tp:TP', 'so-tay-dccb', 'QHPK khu D', 'cho_duyet', new Date(T0 + 7200e3), '', '', 'ĐCCB · Điều chỉnh cục bộ số 2']);
  const res = env.run('sendDailyPendingDigest');
  assert.equal(res.sent, true);
  assert.equal(res.fresh, 1);
  assert.equal(env.mails.length, 2);
  const m = env.mails[1];
  assert.match(m.subject, /Có 1 hồ sơ chờ phê duyệt mới/);
  assert.ok(m.body.includes('ĐCCB sổ tay (text)'));
  assert.ok(m.body.includes('Điều chỉnh cục bộ số 2'));
  assert.ok(!m.body.includes('Nguyễn Văn A'));
  assert.ok(!m.body.includes('CV-009'));
  const seen = env.seen();
  assert.ok(!seen.includes('cd:' + 'a'.repeat(32)), 'ID đã duyệt phải bị prune');
  assert.ok(!seen.includes('pt:1-CV:CV-009'), 'điểm đã duyệt phải bị prune');
  assert.ok(seen.includes('cd:' + 'd'.repeat(32)));
});

test('1 nguồn GCS lỗi 500 → vẫn báo các nguồn còn lại, ghi chú lỗi, không mất trạng thái nguồn lỗi', () => {
  const data = baseData();
  const env = makeEnv(data);
  env.run('sendDailyPendingDigest');
  data.gcs['projects/adjustments.json'] = { error: 500 };
  data.gcs['projects/decision-proposals.json'].items['QHC mới'] = { slug: 'qhc-moi', name: 'qd.pdf', bytes: 2048, at: T0 + 99 };
  const res = env.run('sendDailyPendingDigest');
  assert.equal(res.sent, true);
  assert.equal(res.fresh, 1);
  assert.equal(res.errors.length, 1);
  const m = env.mails[1];
  assert.ok(m.body.includes('QHC mới'));
  assert.ok(m.body.includes('Không đọc được một số nguồn'));
  assert.ok(m.body.includes('HTTP 500'));
  assert.ok(env.seen().includes('dc:' + '1'.repeat(16)), 'nguồn lỗi không bị prune');
  // Nguồn hồi phục: hồ sơ ĐCCB cũ không bị báo lại.
  data.gcs['projects/adjustments.json'] = baseData().gcs['projects/adjustments.json'];
  const res2 = env.run('sendDailyPendingDigest');
  assert.equal(res2.sent, false);
  assert.equal(env.mails.length, 2);
});

test('gửi email lỗi → không đánh dấu đã báo, lần sau vẫn báo', () => {
  const env = makeEnv(baseData());
  env.mailFail = true;
  assert.throws(() => env.run('sendDailyPendingDigest'));
  assert.equal(env.props.PENDING_DIGEST_SEEN_JSON, undefined);
  env.mailFail = false;
  const res = env.run('sendDailyPendingDigest');
  assert.equal(res.sent, true);
  assert.equal(res.fresh, 7);
});

test('không có hồ sơ chờ duyệt nào → im lặng', () => {
  const env = makeEnv({ choDuyet: [CHO_DUYET_HEADERS], infra: {}, gcs: {} });
  const res = env.run('sendDailyPendingDigest');
  assert.equal(res.sent, false);
  assert.equal(env.mails.length, 0);
});

test('NOTIFY_EMAIL trong Script Properties đổi được người nhận', () => {
  const env = makeEnv(baseData());
  env.props.NOTIFY_EMAIL = 'khac@example.com';
  env.run('sendDailyPendingDigest');
  assert.equal(env.mails[0].to, 'khac@example.com');
});

test('danh sách đã báo dài > 8 KB → tách nhiều phần và đọc lại đúng', () => {
  const data = baseData();
  data.infra = {};
  const tabs = ['1-CV', '2-BDX', '3-MN', '4-TH', '5-THCS'];
  for (let t = 0; t < tabs.length; t++) {
    const rows = [INFRA_HEADERS];
    for (let i = 0; i < 120; i++) rows.push([tabs[t] + '-' + String(i).padStart(4, '0') + '-' + 'x'.repeat(20), 'Điểm ' + i, 'P', '', '', '', 0, '', '', false, '', '', '']);
    data.infra[tabs[t]] = rows;
  }
  const env = makeEnv(data);
  env.run('sendDailyPendingDigest');
  assert.match(env.props.PENDING_DIGEST_SEEN_JSON, /^@parts:\d+$/);
  Object.values(env.props).forEach(v => assert.ok(v.length <= 9000));
  assert.equal(env.seen().length, 600 + 5);
  const res = env.run('sendDailyPendingDigest');
  assert.equal(res.sent, false);
  assert.equal(env.mails.length, 1);
});

test('setupDailyPendingDigestTrigger xóa trigger cũ và tạo đúng 1 trigger 8h Asia/Ho_Chi_Minh', () => {
  const env = makeEnv(baseData());
  env.triggers.push(env.mkTrigger('sendDailyPendingDigest', {}), env.mkTrigger('sendDailyPendingDigest', {}), env.mkTrigger('syncSheetsToGCS', {}));
  env.run('setupDailyPendingDigestTrigger');
  env.run('setupDailyPendingDigestTrigger');
  const mine = env.triggers.filter(t => t.getHandlerFunction() === 'sendDailyPendingDigest');
  assert.equal(mine.length, 1);
  assert.equal(env.triggers.filter(t => t.getHandlerFunction() === 'syncSheetsToGCS').length, 1);
  const cfg = mine[0].cfg;
  assert.equal(cfg.everyDays, 1);
  assert.equal(cfg.atHour, 8);
  assert.equal(cfg.tz, 'Asia/Ho_Chi_Minh');
});

test('testDailyPendingDigestSendNow gửi email [TEST] và không đổi trạng thái đã báo', () => {
  const env = makeEnv(baseData());
  env.run('testDailyPendingDigestSendNow');
  assert.equal(env.mails.length, 1);
  assert.match(env.mails[0].subject, /^\[TEST\] \[QH-Hue\] Có 7 hồ sơ/);
  assert.equal(env.props.PENDING_DIGEST_SEEN_JSON, undefined);
  const res = env.run('sendDailyPendingDigest');
  assert.equal(res.fresh, 7);
  const empty = makeEnv({ choDuyet: [CHO_DUYET_HEADERS], infra: {}, gcs: {} });
  empty.run('testDailyPendingDigestSendNow');
  assert.equal(empty.mails.length, 1);
  assert.match(empty.mails[0].subject, /^\[TEST\].*Không có hồ sơ/);
});

test('appsscript.json có scope script.send_mail', () => {
  const j = JSON.parse(fs.readFileSync(path.join(root, 'apps-script/appsscript.json'), 'utf8'));
  assert.ok(j.oauthScopes.includes('https://www.googleapis.com/auth/script.send_mail'));
});

console.log(process.exitCode ? 'CÓ TEST LỖI' : `PASS ${passed}/${passed}`);
