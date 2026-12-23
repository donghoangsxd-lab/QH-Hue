// Dock dưới khớp trục A–F: data-bottom-axis, module, đóng catalog khi đổi trục, D không bị đụng DOM.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

const html = read('public/index.html');
const css = read('public/css/style.css');
const dock = read('public/js/bottomDockAxis.js');
const app = read('public/js/app.js');
const catalog = read('public/js/catalogTable.js');
const uiSpec = read('docs/ui-spec.md');
const modules = read('.cursor/rules/modules.mdc');

assert.match(html, /id="bottomAxisHosts"/);
assert.match(html, /id="bottomPanel"/);
assert.match(html, /id="infraPieChart"/);
assert.match(html, /CƠ CẤU ĐẤT HẠ TẦNG/);
assert.match(html, /BẢNG TỔNG HỢP HẠ TẦNG/);

assert.match(dock, /export function initBottomDockAxis/);
assert.match(dock, /export async function applyBottomDockAxis/);
assert.match(dock, /qh:axis-shown/);
assert.match(dock, /browseState\(\)/);
assert.match(dock, /data-bottom-axis|dataset\.bottomAxis/);
assert.match(dock, /closeCatalogTable|closeCatalogIfOpen/);
assert.match(dock, /bottomPanelOverviewToolbarHtml/);
assert.match(read('public/js/bottomPanelToolbar.js'), /export function bottomPanelOverviewToolbarHtml/);
assert.match(read('public/js/app.js'), /bp-chrome-toggle-max/);
assert.match(dock, /LEVEL_EVENT/);
assert.match(dock, /loadFacetCatalog/);
assert.match(dock, /async function buildC|await buildC/);
assert.match(dock, /openAxisBCatalogShared|PHÂN LOẠI QUY HOẠCH/);
assert.match(dock, /THỐNG KÊ QUY HOẠCH/);
assert.match(dock, /openAxisFCatalogShared/);
assert.match(dock, /SỐ DỰ ÁN THEO PHƯỜNG/);
// Boot / dock thu: không mở catalog (tránh setBottomPanelCollapsed(false)); mở lại qua watchBottomReopen.
assert.match(dock, /if \(document\.body\.classList\.contains\('bottom-collapsed'\)\) return;/);
assert.match(dock, /function watchBottomReopen/);
assert.match(dock, /openAxisBCatalogShared\(\)/);
assert.match(dock, /openAxisFCatalogShared\(\)/);
assert.match(html, /<body[^>]*\bbottom-collapsed\b/);
assert.match(uiSpec, /không tự gỡ `bottom-collapsed` lúc boot|Khởi động:.*bottom-collapsed/);
assert.doesNotMatch(dock, /CẤP ĐANG XEM/);
assert.doesNotMatch(dock, /LEVEL_TO_FACET|mapLevelLabel/);
assert.doesNotMatch(dock, /ensureInvestCatalogLoaded|ensureDauTuAxis/);
assert.doesNotMatch(dock, /renderBottomPanel\s*\(/);

assert.match(app, /initBottomDockAxis/);
assert.match(app, /bootBottomPanelMapLibre/);

assert.match(css, /data-bottom-axis/);
assert.match(css, /\.bp-axis-host/);
assert.match(css, /data-bottom-axis="xahoi"/);
assert.match(css, /catalog-table-on.*bp-axis-host|bp-axis-host.*catalog-table-on/);

assert.match(catalog, /export function closeCatalogTable/);
assert.match(uiSpec, /data-bottom-axis|browseState\(\)\.axis/);
assert.match(modules, /bottomDockAxis\.js/);

const shellV = /export const SHELL_V = '([^']+)'/.exec(read('public/js/gbaVersion.js'))[1];
assert.ok(shellV, 'gbaVersion.js SHELL_V');
assert.ok(html.includes(shellV), 'index.html SHELL_V');
assert.ok(read('public/sw.js').includes(`SHELL_V = '${shellV}'`), 'sw.js SHELL_V');

console.log('test-bottom-dock-axis: ok', { shellV });
