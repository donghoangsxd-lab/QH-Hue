// Nhãn nền vệ tinh mặc định BẬT + thông báo khởi động đếm hồ sơ QĐ/QL/TM theo bảng danh mục quy hoạch.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { countPlanDocs, docsStatusOfCatalogProject } from '../public/js/catalogTableCore.js';

const read = (p) => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8');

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

const { decisionNoticeText, DECISION_NOTICE_GENERIC } = await import('../public/js/decisionNotice.js');
assert.equal(decisionNoticeText({ total: 580, qd: 30, ql: 12, tm: 8 }),
  'Hiện nay mới có 30/580 đồ án có quyết định, 12/580 có quy định quản lý, 8/580 có thuyết minh. Đề nghị các anh chị bổ sung vào!');
assert.equal(decisionNoticeText(null), DECISION_NOTICE_GENERIC, 'lỗi tải → câu chung, không số');
assert.equal(decisionNoticeText({ total: 0, qd: 0, ql: 0, tm: 0 }), DECISION_NOTICE_GENERIC);
assert.equal(decisionNoticeText({ total: 5, qd: 9, ql: 0, tm: 0 }), DECISION_NOTICE_GENERIC, 'số vô lý → câu chung');
assert.doesNotMatch(DECISION_NOTICE_GENERIC, /\d/);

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
console.log('test-sat-label-notice ok');
