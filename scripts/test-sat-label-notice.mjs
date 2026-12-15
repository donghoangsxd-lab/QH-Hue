// Nhãn nền vệ tinh mặc định BẬT khi mở bản đồ + thông báo nhỏ nhắc bổ sung PDF quyết định.
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = (p) => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8');

const gl = read('public/js/maplibre/basemapGl.js');
assert.match(gl, /let labelsOn = true;/, 'MapLibre: nhãn vệ tinh mặc định bật');
assert.match(gl, /btnLabels\.classList\.toggle\('active', labelsOn\)/, 'MapLibre: nút Aa đồng bộ trạng thái mặc định');

const lf = read('public/js/basemap.js');
assert.match(lf, /let labelsOn = true;/, 'Leaflet: nhãn vệ tinh mặc định bật');

const html = read('public/index.html');
assert.match(html, /class="layer-mini-btn active" id="btnRoadLabels"[^>]*aria-pressed="true"/, 'nút Aa hiện bật sẵn');

const notice = read('public/js/decisionNotice.js');
assert.match(notice, /Hiện nay dữ liệu còn thiếu nhiều: \$\{withQd\}\/\$\{total\} đồ án có gắn quyết định, đề nghị các anh chị bổ sung vào!/);
assert.match(notice, /DECISION_NOTICE_WITH_QD = 30;/);
assert.match(notice, /DECISION_NOTICE_TOTAL = 580;/);
assert.match(notice, /'Mở danh sách quy hoạch'/);
assert.match(notice, /openCatalogTable\(\{ source: 'plan' \}\)/, 'nút mở danh mục quy hoạch có sẵn');
assert.match(notice, /sessionStorage/);
assert.doesNotMatch(notice, /fetch\(|gcsUrl|geeApi/, 'không gọi thêm máy chủ');

const app = read('public/js/app.js');
assert.match(app, /import \{ initDecisionNotice \} from '\.\/decisionNotice\.js';/);
assert.match(app, /initDecisionNotice\(\);/);

assert.match(read('public/css/style.css'), /\.decision-notice \{/);

const v = read('public/js/gbaVersion.js').match(/SHELL_V = '([^']+)'/)[1];
assert.ok(html.includes(`app.js?v=${v}`) && read('public/sw.js').includes(`'${v}'`), 'SHELL_V đồng bộ');

console.log('test-sat-label-notice ok');
