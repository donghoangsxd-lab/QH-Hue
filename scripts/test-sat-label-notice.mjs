// Nhãn nền vệ tinh mặc định BẬT + thông báo khởi động đếm hồ sơ QĐ/QL/TM theo bảng danh mục quy hoạch.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { countPlanDocs, docsStatusOfCatalogProject } from '../public/js/catalogTableCore.js';

const read = (p) => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8').replace(/\r\n/g, '\n');

const gl = read('public/js/maplibre/basemapGl.js');
assert.match(gl, /let labelsOn = true;/, 'MapLibre: nhãn vệ tinh mặc định bật');
assert.match(gl, /btnLabels\.classList\.toggle\('active', labelsOn\)/);
assert.match(read('public/js/basemap.js'), /let labelsOn = true;/, 'Leaflet: nhãn mặc định bật');
const html = read('public/index.html');
assert.match(html, /class="layer-mini-btn active" id="btnRoadLabels"[^>]*aria-pressed="true"/);

// Đếm: cùng cờ cột Văn bản; chỉ đồ án còn hiệu lực
const mk = (p, hieuLuc = true) => {
  const d = docsStatusOfCatalogProject(p);
  return { docsQd: d.qd, docsQl: d.ql, docsTm: d.tm, hieuLuc };
};
const rows = [
  mk({ decision: { slug: 'a' }, docs: [{ role: 'quy-dinh', id: 1 }, { role: 'thuyet-minh', id: 2 }] }),
  mk({ decision: { url: 'x' } }),
  mk({ docs: [{ role: 'thuyet-minh', id: 3 }] }),
  mk({}),
  mk({ decision: { slug: 'z' }, docs: [{ role: 'quy-dinh', id: 9 }] }, false)
];
assert.deepEqual(countPlanDocs(rows), { total: 4, qd: 2, ql: 1, tm: 2 });
assert.deepEqual(countPlanDocs(rows, { activeOnly: false }), { total: 5, qd: 3, ql: 2, tm: 2 });
assert.deepEqual(countPlanDocs(null), { total: 0, qd: 0, ql: 0, tm: 0 });

const { decisionNoticeText, DECISION_NOTICE_ASK } = await import('../public/js/decisionNotice.js');
assert.equal(decisionNoticeText({ total: 580, qd: 30, ql: 12, tm: 8 }),
  'Hồ sơ còn thiếu: 30/580 quyết định, 12/580 quy định QL, 8/580 thuyết minh. Đề nghị bổ sung PDF đính kèm để tra cứu.');
assert.equal(DECISION_NOTICE_ASK, 'Đề nghị bổ sung file PDF đính kèm để thuận tiện tra cứu.');
assert.equal(decisionNoticeText(null), DECISION_NOTICE_ASK, 'lỗi tải → chỉ dòng đề nghị');
assert.equal(decisionNoticeText({ total: 0, qd: 0, ql: 0, tm: 0 }), DECISION_NOTICE_ASK);
assert.equal(decisionNoticeText({ total: 5, qd: 9, ql: 0, tm: 0 }), DECISION_NOTICE_ASK, 'số vô lý → chỉ dòng đề nghị');
assert.doesNotMatch(DECISION_NOTICE_ASK, /\d/);
assert.doesNotMatch(decisionNoticeText({ total: 580, qd: 30, ql: 12, tm: 8 }), /\n/, 'luôn 1 dòng');
assert.match(read('public/css/style.css'), /\.decision-notice-text \{[^}]*white-space: nowrap/, 'note 1 dòng không xuống hàng');
assert.match(read('public/css/style.css'), /rgba\(15,\s*23,\s*42,\s*0\.10\)/, 'nền gần trong suốt');

const notice = read('public/js/decisionNotice.js');
assert.doesNotMatch(notice, /\b30\b|\b580\b/, 'không còn số cứng');
assert.match(notice, /'Mở danh sách quy hoạch'/);
assert.match(notice, /openCatalogTable\(\{ source: 'plan' \}\)/);
assert.match(notice, /getPlanDocCounts\(\)/);
assert.match(notice, /sessionStorage/);
assert.doesNotMatch(notice, /fetch\(|gcsUrl|geeApi/, 'không gọi thêm máy chủ');
const table = read('public/js/catalogTable.js');
assert.match(table, /export async function getPlanDocCounts\(\)/);
assert.match(table, /countPlanDocs\(rows\)/);

const app = read('public/js/app.js');
assert.match(app, /import \{ initDecisionNotice \} from '\.\/decisionNotice\.js';/);
assert.match(app, /initDecisionNotice\(\);/);
assert.match(read('public/css/style.css'), /\.decision-notice \{/);

const v = read('public/js/gbaVersion.js').match(/SHELL_V = '([^']+)'/)[1];
assert.ok(html.includes('app.js?v=' + v) && read('public/sw.js').includes("'" + v + "'"), 'SHELL_V đồng bộ');
// Ranh QHPK MapLibre: không còn lớp fill đỏ (chỉ viền đứt như Leaflet); nguồn polygon giữ để đếm.
const qhpk = read('public/js/maplibre/qhpkRanhGl.js');
assert.doesNotMatch(qhpk, /type: 'fill'/, 'QHPK ranh: không có lớp fill');
assert.doesNotMatch(qhpk, /LYR\.fill|fillOpacity:/, 'QHPK ranh: không còn LYR.fill / fillOpacity');
assert.match(qhpk, /querySourceFeatures\(SRC\.fill\)/, 'giữ nguồn polygon để đếm');
assert.match(qhpk, /removeLayer\(LEGACY_FILL\)/, 'gỡ lớp fill cũ nếu còn');
assert.match(read('public/js/maplibre/axisLayers.js'), /const QHCT_OUTLINE = \{[^}]*fillOpacity: 0\n/, 'ranh QHCT không tô');
assert.match(read('public/js/maplibre/axisLayers.js'), /const QHC10_OUTLINE = \{[^}]*fillOpacity: 0\n/, 'ranh QHC10 không tô');
assert.match(read('public/js/maplibre/planning.js'), /'fill-color': '#ef4444',\n\s*\/\/[^\n]*\n\s*'fill-opacity': 0,/, 'ranh đồ án (plan-ranh) không tô');

console.log('test-sat-label-notice ok');
