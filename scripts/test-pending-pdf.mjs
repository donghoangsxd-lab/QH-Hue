import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { pendingDecisionObject, pendingDocObject } = require('../services/pdfPaths.js');
const { stageSpec } = require('../services/reviewPublish.js');

const a = pendingDecisionObject('qhc-hue-2045', 'khoa-thu');
const b = pendingDecisionObject('qhc-hue-2045', 'khoa-thu');
assert.equal(a, b);
assert.match(a, /^cho-duyet\/[a-f0-9]{32}\.pdf$/);
assert.notEqual(a, pendingDecisionObject('qhc-hue-2045', 'khoa-khac'));
assert.throws(() => pendingDecisionObject('Tên có dấu', 'khoa-thu'), /không hợp lệ/);
const qd = pendingDocObject('qhc-hue-2045', 'quy-dinh', 'khoa-thu');
const tm = pendingDocObject('qhc-hue-2045', 'thuyet-minh', 'khoa-thu');
assert.match(qd, /^cho-duyet\/[a-f0-9]{32}\.pdf$/);
assert.notEqual(qd, a);
assert.notEqual(qd, tm);
assert.throws(() => pendingDocObject('qhc-hue-2045', 'phe-duyet', 'khoa-thu'), /không hợp lệ/);

const object = `cho-duyet/${'a'.repeat(32)}.pdf`;
const quyChe = stageSpec({
  kind: 'quy-che',
  unit: 'dothi:vinh-thanh',
  summary: 'Quy chế',
  pdf: { name: 'quy-che.pdf', bytes: 1200, object }
});
assert.equal(quyChe.kind, 'quy-che');
assert.equal(quyChe.tenQH, '');
assert.equal(quyChe.pdf.object, object);

const vanBan = stageSpec({
  kind: 'van-ban',
  unit: 'xa:an-cuu',
  tenQH: 'Đồ án thử',
  pdf: { name: 'qd.pdf', bytes: 800, role: 'quy-dinh', object }
});
assert.equal(vanBan.pdf.role, 'quy-dinh');
assert.equal(vanBan.summary, 'qd.pdf');
assert.throws(() => stageSpec({
  kind: 'van-ban',
  unit: 'xa:an-cuu',
  tenQH: 'Đồ án thử',
  pdf: { name: 'qd.pdf', bytes: 800, role: 'khac', object }
}), /văn bản/);

const read = (rel) => fs.readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');
const gee = read('api/gee.js');
const entry = read('public/js/entryFlows.js');
const steps = read('public/js/entrySteps.js');
const store = read('services/projectStore.js');
const script = read('apps-script/Code.gs');
const queue = read('public/js/reviewQueue.js');
assert.match(gee, /submitChoDuyetPdf/);
assert.match(gee, /docRoleLabel\(role\)/);
assert.match(gee, /getChoDuyetPdf/);
assert.match(gee, /readPendingPdf/);
assert.match(entry, /submitChoDuyetPdf/);
assert.match(entry, /kind: 'quy-che'/);
assert.match(entry, /kind: 'van-ban'/);
// Nhãn bước hồ sơ nằm ở entrySteps (entryFlows chỉ gọi step.docRole / submitChoDuyetPdf)
assert.match(steps, /label: 'Quyết định'/);
assert.match(steps, /label: 'Quy chế'/);
assert.match(steps, /docRole: 'quy-dinh'/);
assert.doesNotMatch(steps, /Quy định quản lý/);
assert.doesNotMatch(entry, /Quy định quản lý/);
const card = read('public/js/projectLayer.js');
assert.match(card, /'quy-dinh': \{ short: 'QĐ', label: 'Quy định quản lý' \}/);
assert.match(card, /<option value="quy-dinh">Quy định quản lý<\/option>/);
assert.match(card, /<option value="phe-duyet">Quyết định phê duyệt<\/option>/);
assert.match(card, /<option value="dinh-chinh">Quyết định đính chính<\/option>/);
assert.match(store, /'quy-dinh': 'Quy định quản lý'/);
assert.match(store, /function docRoleLabel/);
assert.match(store, /pendingDocObject/);
assert.match(store, /PENDING_DOC_ROLES/);
assert.doesNotMatch(entry, /cần quản trị để ghi bucket/);
assert.match(store, /pendingDecisionObject/);
assert.match(store, /rewriteObject/);
const viewer = read('public/js/decisionViewer.js');
assert.match(viewer, /data-propose-slots/);
assert.match(viewer, /data-propose-role="\$\{slot\.id\}"/);
assert.match(viewer, /id: 'phe-duyet'/);
assert.match(viewer, /id: 'quy-dinh'/);
assert.match(viewer, /id: 'thuyet-minh'/);
assert.match(viewer, /body\.docs/);
assert.match(gee, /body\.docs/);
assert.match(gee, /docRole/);
assert.match(script, /"van-ban": true/);
assert.match(script, /"quy-che": true/);
assert.ok(script.includes('cho-duyet\\/[a-f0-9]{32}\\.pdf'));
assert.match(queue, /Xem PDF/);
assert.match(read('docs/bon-truc.md'), /cho-duyet\/<32 hex>\.pdf/);
assert.match(read('docs/cong-suat-do-an.md'), /\/gcs\/docs\/108-QD-TTg\.pdf/);
assert.match(read('.github/workflows/upload-docs.yml'), /credentials_json: \$\{\{ secrets\.GCP_SA_KEY \}\}/);
assert.doesNotMatch(read('.github/workflows/upload-docs.yml'), /pull_request:/);
assert.match(read('scripts/upload-app-docs.sh'), /docs\/614-QD-UBND\.pdf/);
assert.match(read('scripts/upload-app-docs.sh'), /docs\/756-QD-UBND\.pdf/);
assert.match(read('scripts/upload-app-docs.sh'), /docs\/1372-QD-UBND\.pdf\|2890860/);
assert.match(read('scripts/upload-app-docs.sh'), /docs\/3474-QD-UBND\.pdf\|586311/);
assert.match(read('scripts/upload-app-docs.sh'), /docs\/3474-QD-UBND-thuyet-minh\.pdf\|1486295/);
assert.match(read('scripts/upload-app-docs.sh'), /docs\/3474-QD-UBND-ban-do-minh-hoa\.pdf\|14360817/);
assert.match(read('scripts/upload-app-docs.sh'), /docs\/2369-QD-UBND\.pdf 672889/);
assert.match(read('scripts/upload-app-docs.sh'), /docs\/2369-QD-UBND-de-an\.pdf 1429483/);
assert.match(read('scripts/upload-app-docs.sh'), /fetch-chuong-trinh-pdf\.mjs/);
assert.match(read('.github/workflows/upload-docs.yml'), /fetch-chuong-trinh-pdf\.mjs/);

console.log('pending pdf ok');
