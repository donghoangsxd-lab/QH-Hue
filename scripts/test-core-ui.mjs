import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  HTKT_GROUPS, SNAP_TOLERANCE_M, SYNTH_LABEL, QHPK_HOOK_ID,
  isCotDenLayer, isPipeLine, isHydrantLayer, layerTags, qhpkLayersFromHook, withinSnap
} from '../public/js/htktModel.js';
import { planRadiusM, formatRadius, setPlanRadii } from '../public/js/planRadius.js';
import { shortPlaceName } from '../public/js/dvhcStats.js';
import { createSketchEditSession, minVertices } from '../public/js/sketchEdit.js';
import { qh756LandName } from '../public/js/qh756LandNames.js';

const root = new URL('..', import.meta.url);
const read = (rel) => fs.readFileSync(new URL(rel, root), 'utf8');
const html = read('public/index.html');
const css = read('public/css/style.css');

function innerById(src, id) {
  const open = new RegExp(`<(?<tag>[a-zA-Z0-9:-]+)(?<attrs>[^>]*?)\\bid=["']${id}["'][^>]*>`).exec(src);
  assert.ok(open, `thiếu #${id}`);
  const tag = open.groups.tag.toLowerCase();
  const from = open.index + open[0].length;
  if (open[0].endsWith('/>')) return '';
  const token = /<\/?([a-zA-Z0-9:-]+)(?:\s[^>]*)?>/g;
  token.lastIndex = from;
  let depth = 1;
  let t;
  while ((t = token.exec(src))) {
    if (t[1].toLowerCase() !== tag) continue;
    if (t[0].startsWith('</')) depth -= 1;
    else if (!t[0].endsWith('/>')) depth += 1;
    if (depth === 0) return src.slice(from, t.index);
  }
  assert.fail(`#${id} không đóng`);
}

const TITLES = [
  ['hanhchinh', 'A. Hệ thống đô thị, nông thôn'],
  ['quyhoach', 'B. Hệ thống quy hoạch'],
  ['hatang', 'C. Hạ tầng kỹ thuật'],
  ['xahoi', 'D. Hạ tầng xã hội'],
  ['kientruc', 'E. Quản lý kiến trúc'],
  ['dautu', 'F. Dự án đầu tư']
];

assert.match(html, /<body[^>]*\bright-collapsed\b/);
assert.match(html, /<body[^>]*\bbottom-collapsed\b/);
assert.match(read('docs/ui-spec.md'), /không tự gỡ `bottom-collapsed` lúc boot/);
assert.match(html, /id="btnUsageStats"/);
assert.match(html, /id="usageStatsModal"/);
assert.match(css, /\.usage-stats-modal/);
assert.match(read('docs/ui-spec.md'), /#btnUsageStats/);
assert.match(read('public/js/uiComponents.js'), /btnUsageStats/);
assert.match(read('public/js/usageStats.js'), /getUsageStats/);
assert.match(read('public/js/usageStats.js'), /status=approved/);
assert.match(read('docs/ui-spec.md'), /hồ sơ tích hợp đã duyệt/);
assert.match(read('public/js/bottomDockAxis.js'), /if \(document\.body\.classList\.contains\('bottom-collapsed'\)\) return;/);
assert.doesNotMatch(html, /id="levelHost"/);
assert.doesNotMatch(html, /id="levelPick"/);
assert.doesNotMatch(html, /id="layerMap"/);
assert.doesNotMatch(html, /id="btnMapLevel"/);
assert.doesNotMatch(html, /Lớp đang xem/);
assert.doesNotMatch(html, /Bản đồ nền và bản đồ môi trường/);
assert.doesNotMatch(html, /data-map-tab=/);

const main = innerById(html, 'layerMain');
for (const id of ['layerPaneHanhChinh', 'layerPaneQuyHoach', 'layerPaneHaTang', 'layerPaneXaHoi', 'layerPaneKienTruc', 'layerPaneDauTu']) {
  assert.ok(main.includes(`id="${id}"`), `#${id} nằm ngoài #layerMain`);
}

const mag = innerById(html, 'layerMag');
const track = innerById(html, 'layerMagTrack');
let cursor = 0;
for (const [id, title] of TITLES) {
  const at = track.indexOf(`data-main-tab="${id}"`);
  assert.ok(at > cursor, `sai thứ tự panel ${id}`);
  cursor = at;
  assert.ok(track.includes(`>${title}<`), `thiếu tiêu đề ${title}`);
  assert.ok(track.includes(`title="${title}"`), `thiếu title ${title}`);
}
assert.match(mag, /id="btnCollapseRightPanel"/);
assert.match(mag, /id="layerMagMenu"/);
assert.match(mag, /data-mag-step="-1"/);
assert.match(mag, /data-mag-step="1"/);

const tools = innerById(html, 'layerTools');
assert.match(tools, /id="layerSearch"/);
assert.match(tools, /id="adminTabSelect"/);
assert.match(tools, /id="qhLevelSelect"/);
assert.match(tools, /id="htktToolPicks"/);
assert.match(tools, /id="xahoiToolPicks"/);
assert.match(tools, /id="archTabSelect"/);
assert.match(tools, /id="dtGroupPick"/);
assert.match(tools, /data-view-mode="HT"/);
assert.match(tools, /data-view-mode="QH"/);
assert.match(tools, /id="btnAxisAll"/);
assert.ok(tools.indexOf('id="adminTabSelect"') < tools.indexOf('id="layerSearch"'), 'droplist A đứng trước ô tìm');
assert.ok(tools.indexOf('id="qhLevelSelect"') < tools.indexOf('id="layerSearch"'), 'droplist cấp đứng trước ô tìm');
assert.ok(tools.indexOf('id="archTabSelect"') < tools.indexOf('id="layerSearch"'), 'droplist E đứng trước ô tìm');
assert.ok(tools.indexOf('id="dtGroupPick"') < tools.indexOf('id="layerSearch"'), 'droplist F đứng trước ô tìm');
assert.ok(tools.indexOf('value="congtrinh"') < tools.indexOf('value="quyche"') ||
  innerById(html, 'archTabSelect').indexOf('value="congtrinh"') < innerById(html, 'archTabSelect').indexOf('value="quyche"'),
  'E: Công trình trước Quy chế');
assert.doesNotMatch(html, /id="dtPicks"|id="dtScopePick"/);
assert.match(read('public/js/chuyenNganh.js'), /syncViewSwitchVisibility/);
assert.match(read('public/js/chuyenNganh.js'), /axis === 'kientruc' \|\| axis === 'quyhoach' \|\| axis === 'dautu'/);
assert.match(read('public/css/style.css'), /data-active="kientruc"\] \.view-switch|data-active="dautu"\] \.view-switch/);
assert.match(innerById(html, 'archTabSelect'), /Công trình giá trị/);
assert.match(read('docs/ui-spec.md'), /Công trình giá trị/);
assert.match(read('public/js/chuyenNganh.js'), /adminTabSelect/);
assert.match(read('public/js/chuyenNganh.js'), /qhLevelSelect|archTabSelect|htktToolPicks/);
assert.match(read('docs/ui-spec.md'), /#archTabSelect|#htktToolPicks|#xahoiToolPicks/);
assert.match(read('docs/ui-spec.md'), /#adminTabSelect/);
assert.match(read('docs/ui-spec.md'), /#qhLevelSelect/);
assert.match(read('public/css/style.css'), /#layerMain\[data-active="hanhchinh"\] #layerSearch/);
assert.match(read('public/css/style.css'), /#layerMain\[data-active="quyhoach"\] #layerSearch/);
assert.match(read('public/css/style.css'), /axis-tool-picks|#archTabSelect|#dtGroupPick/);

const admin = innerById(html, 'layerPaneHanhChinh');
const tabs = innerById(html, 'adminTabs');
assert.match(html, /id="adminTabs"[^>]*hidden|id="adminTabs" hidden/);
const adminSel = innerById(html, 'adminTabSelect');
assert.ok(adminSel.indexOf('value="dvhc"') < adminSel.indexOf('value="dothi"'), 'Đơn vị hành chính đứng trước Hệ thống đô thị');
assert.doesNotMatch(adminSel, /value="chamdiem"/);
assert.match(adminSel, />Đơn vị hành chính</);
assert.match(adminSel, />Hệ thống đô thị</);
assert.ok(tabs.indexOf('data-admin-tab="dvhc"') < tabs.indexOf('data-admin-tab="dothi"'), 'Đơn vị hành chính đứng trước Hệ thống đô thị');
assert.match(tabs, />Đơn vị hành chính</);
assert.match(tabs, />Hệ thống đô thị</);
assert.doesNotMatch(tabs, /data-admin-tab="chamdiem"/);
assert.doesNotMatch(tabs, /\(40\)|\(25\)/);
assert.doesNotMatch(html, /id="levelPickUrban"/);
assert.match(html, /id="btnAdminChamDiem"/);
assert.match(admin, /id="gpList"/);
assert.doesNotMatch(read('public/js/generalPlanUi.js'), /gp-urban-rate|urbanizationHtml/);
assert.match(read('public/js/doThiQd756.js'), /export function urbanizationRateHt2025/);
assert.match(read('public/js/urbanFocus.js'), /ufb-urban-rate|urbanizationRateHt2025/);
assert.match(read('public/js/urbanAreaLayer.js'), /Tỷ lệ đô thị hóa \(2025\)|urbanizationRateHt2025/);
assert.match(css, /ua-sw:first-child:last-of-type\s*\{\s*margin-left:\s*36px;/);
assert.match(css, /\.ua-badge\s*\{[^}]*translate\(-50%,\s*calc\(-100%\s*-\s*2px\)\)/s);
assert.match(css, /\.ward-label-icon\s+\.ward-label-text\s*\{[^}]*translate\(-50%,\s*6px\)/s);
assert.doesNotMatch(admin, /id="chk_urban"/);
assert.doesNotMatch(admin, /id="chk_dvhc"/);
assert.match(html, /id="chk_urban"/);
assert.match(html, /id="chk_dvhc"/);
assert.match(html, /data-legend-pane="DVHC"/);
assert.match(html, /Phân loại phường, xã/);
assert.match(html, /id="chk_urban"[^>]*hidden|id="chk_urban" checked hidden/);
assert.doesNotMatch(html, /ua-legend-toggle[\s\S]*Phân loại đô thị/);
assert.match(html, /Phường loại II/);
assert.match(html, /Xã \(không ký hiệu số\)/);
assert.match(html, /ua-legend-flat/);
assert.match(html, /Quyết định 614 về công bố danh mục đô thị/);
assert.match(html, /Quyết định 756 phê duyệt QH thành phố/);
assert.match(html, /Xã \/ chưa xếp loại \(nền xanh\)/);
assert.doesNotMatch(html, /Nền theo trình độ|Ranh đô thị loại/);
assert.match(read('public/js/dvhcClassLayer.js'), /export function initDvhcClassLayer/);
assert.match(read('public/js/dvhcClassLayer.js'), /export function setDvhcClassFillOpacity/);
assert.match(read('public/js/urbanAreaLayer.js'), /export function setUrbanClassFillOpacity/);
assert.match(read('public/js/urbanAreaLayer.js'), /RURAL_FILL/);
assert.match(read('public/js/urbanAreaLayer.js'), /getWardDraw/);
assert.match(read('public/js/urbanAreaLayer.js'), /URBAN_LINE|dashArray:\s*'7 5'/);
assert.match(read('public/js/legendPanel.js'), /setUrbanClassFillOpacity/);
assert.match(read('public/js/legendPanel.js'), /setDvhcClassFillOpacity/);
assert.match(read('public/js/legendPanel.js'), /adminTab === 'dothi'/);
assert.match(read('public/js/legendPanel.js'), /LEGEND_OFF = new Set\(\['kientruc'\]\)/);
assert.doesNotMatch(read('public/js/legendPanel.js'), /LEGEND_OFF = new Set\(\[[^\]]*hanhchinh/);
assert.match(read('public/js/legendPanel.js'), /DOCK_COLLAPSE_DEFAULT = new Set\(\['kientruc', 'dautu'\]\)/);
assert.match(read('public/js/legendPanel.js'), /syncDockCollapseForAxis/);
assert.match(read('docs/ui-spec.md'), /Trục E và F: mỗi lần mở trục|#rpDock.*is-collapsed/);
assert.doesNotMatch(admin, /id="axisScopeAdmin"/);
assert.doesNotMatch(admin, /id="axisTownList"/);
const dock = innerById(html, 'rpDock');
assert.ok(dock.indexOf('id="legendFold"') < dock.indexOf('id="axisBaseFold"'), 'Chú giải đứng trước Lớp nền trong DOM');
assert.match(dock, /role="tablist"/);
assert.match(dock, /id="btnDockLegend"/);
assert.match(dock, /id="btnDockBase"/);
assert.ok(dock.indexOf('id="btnDockLegend"') < dock.indexOf('id="btnDockBase"'), 'Chú giải đứng trước Lớp nền');
assert.ok(dock.indexOf('id="btnDockBase"') < dock.indexOf('id="btnDockEnv"'), 'Lớp nền đứng trước Lớp môi trường');
assert.match(dock, /id="btnDockLegend"[^>]*aria-controls="legendFold"/);
assert.match(dock, /id="btnDockBase"[^>]*aria-controls="axisBaseFold"/);
assert.match(dock, /id="btnDockEnv"[^>]*aria-controls="axisEnvFold"/);
assert.match(dock, />Chú giải</);
assert.match(dock, />Lớp nền</);
assert.match(dock, />Lớp môi trường</);
const switchRow = dock.slice(dock.indexOf('class="dock-switch"'), dock.indexOf('id="legendFold"'));
assert.equal((switchRow.match(/class="dock-tab/g) || []).length, 3, 'Hàng tab đúng ba mục');
assert.ok(switchRow.indexOf('id="btnDockEnv"') < switchRow.indexOf('id="btnDockCollapse"'), 'Nút thu gọn nằm sau ba tab');
assert.match(switchRow, /id="btnDockCollapse"[^>]*aria-expanded="true"/);
assert.doesNotMatch(switchRow, /data-legend-set|QHPK 1\/2\.000/);
assert.match(dock, /id="axisEnvFold"/);
assert.match(dock, /id="btnFloodGap"/);
assert.match(dock, /id="floodGapTip"/);
assert.doesNotMatch(dock, /id="floodGapBox"/);
assert.doesNotMatch(dock, /Số nhà trong vùng ngập/);
assert.match(dock, /id="chk_terrain"/);
assert.match(dock, /id="legendLevelChips"[^>]*hidden/);
assert.match(dock, /id="basemapSelect"/);
assert.match(dock, /id="chk_bound"/);
assert.match(dock, /id="btnWardNames"/);
assert.match(read('public/js/chuyenNganh.js'), /prevAxis !== 'hanhchinh'[\s\S]*ward-names-off/);
assert.match(read('docs/ui-spec.md'), /mở trục A thì tắt tem|#btnWardNames/);
assert.match(dock, /id="chk_roads"/);
assert.match(dock, /id="chk_cadastre"/);
const plan = innerById(html, 'layerPaneQuyHoach');
const pick = innerById(html, 'levelPickQh');
const levelSel = innerById(html, 'qhLevelSelect');
let levelAt = 0;
let optAt = 0;
for (const [id, label] of [
  ['qh756', '1. QH thành phố Huế (756)'],
  ['qhc25', '2. QHC đô thị TT-Huế (108)'],
  ['qhc10', '3. QHC 1/10.000'],
  ['qhpk', '4. Quy hoạch phân khu'],
  ['qhct', '5. Quy hoạch chi tiết']
]) {
  const at = pick.indexOf(`data-level="${id}"`);
  assert.ok(at > levelAt, `sai thứ tự cấp ${label}`);
  levelAt = at;
  assert.ok(pick.slice(at, at + 240).includes(label), `thiếu nhãn ${label}`);
  const o = levelSel.indexOf(`value="${id}"`);
  assert.ok(o > optAt, `sai thứ tự option ${label}`);
  optAt = o;
  assert.ok(levelSel.slice(o, o + 120).includes(label), `thiếu option ${label}`);
}
assert.ok(levelSel.indexOf('value="ctkh"') > levelSel.indexOf('value="qhct"'), 'option ctkh sau QHCT');
assert.match(levelSel, /6\. Chương trình &amp; Đề án|6\. Chương trình & Đề án/);
assert.ok(pick.indexOf('data-level="ctkh"') > pick.indexOf('data-level="qhct"'), 'tab chương trình đứng sau QHCT');
assert.match(pick, /6\. Chương trình &amp; Đề án|6\. Chương trình & Đề án/);
assert.match(read('docs/ui-spec.md'), /6\. Chương trình & Đề án|Chương trình & Đề án/);
assert.match(read('docs/ui-spec.md'), /1\. QH thành phố Huế \(756\)/);
assert.match(read('public/js/projectLayer.js'), /skipCount|qh756.*qhc25/);
assert.match(read('docs/ui-spec.md'), /#chuongTrinhPane/);
assert.match(read('docs/ui-spec.md'), /vào mục này thì xóa/);
assert.match(read('public/js/chuyenNganh.js'), /closest\('#chuongTrinhPane'\)/);
assert.match(read('public/js/chuyenNganh.js'), /qh:program-tab/);
assert.match(read('public/js/mapLevel.js'), /id === 'ctkh'/);
assert.match(read('public/js/chuongTrinh.js'), /\/gcs\/docs\/1372-QD-UBND\.pdf/);
assert.match(read('public/js/chuongTrinh.js'), /bytes: 2890860/);
assert.match(read('public/js/chuongTrinh.js'), /\/gcs\/docs\/3474-QD-UBND\.pdf/);
assert.match(read('public/js/chuongTrinh.js'), /bytes: 586311/);
assert.match(read('public/js/chuongTrinh.js'), /\/gcs\/docs\/2369-QD-UBND\.pdf/);
assert.match(read('public/js/chuongTrinh.js'), /bytes: 672889/);
assert.match(read('public/js/chuongTrinh.js'), /\/gcs\/docs\/2369-QD-UBND-de-an\.pdf/);
assert.match(read('public/js/chuongTrinh.js'), /bytes: 1429483/);
assert.match(read('docs/ui-spec.md'), /Đề án phát triển công nghiệp/);
assert.equal(fs.existsSync(new URL('public/docs/1372-QD-UBND.pdf', root)), false);
assert.equal(fs.existsSync(new URL('public/docs/3474-QD-UBND.pdf', root)), false);
assert.equal(fs.existsSync(new URL('public/docs/2369-QD-UBND.pdf', root)), false);
assert.equal(fs.existsSync(new URL('public/docs/2369-QD-UBND-de-an.pdf', root)), false);
assert.match(plan, /id="levelHostQh"[^>]*hidden|id="levelHostQh" hidden/);
assert.doesNotMatch(pick, /data-level="urban"/);
assert.doesNotMatch(plan, /id="axisScopeQuyHoach"/);
assert.doesNotMatch(plan, /id="planPoints"/);
assert.doesNotMatch(plan, /id="baseQuyHoach"/);
assert.doesNotMatch(plan, /Dữ liệu hiện trạng/);
assert.doesNotMatch(plan, /Đồ án QHCT 1\/500/);
assert.match(plan, /id="chk_qhct"/);
const planJs = read('public/js/projectLayer.js');
const axisJs = read('public/js/chuyenNganh.js');
assert.match(planJs, /function paintLevelCounts/);
assert.doesNotMatch(planJs, /data-level-eye|function eyeHtml|class="pl-hrow"/);
assert.match(axisJs, /toggleActivePlanLevel/);
assert.match(axisJs, /browseState\(\)\.axis === 'quyhoach'/);
assert.match(read('public/js/mapLevel.js'), /emit\(prev, \{ keepView: true \}\)/);
const kienPane = innerById(html, 'layerPaneKienTruc');
assert.doesNotMatch(kienPane, /id="baseKienTruc"/);
assert.doesNotMatch(kienPane, /Dữ liệu hiện trạng/);
assert.doesNotMatch(read('public/js/chuyenNganh.js'), /paintBase\('kientruc'/);
assert.doesNotMatch(plan, /Thửa đất địa chính 2016/);
assert.doesNotMatch(plan, /Công trình vi phạm/);
assert.match(plan, /id="projectSearch"[^>]*hidden/);
assert.doesNotMatch(plan, /id="levelSplit"/);
assert.match(html, /id="swipePickLeft"/);
assert.match(html, /id="swipePickRight"/);
assert.match(html, /id="splitSideLeft"/);
assert.match(html, /id="splitSideRight"/);
assert.match(html, /swipe-label-left[\s\S]*splitSideLeft/);
assert.match(html, /swipe-label-right[\s\S]*splitSideRight/);
assert.match(css, /\.swipe-side-select/);
assert.match(read('public/js/splitPair.js'), /swipePickLeft|is-fixed/);
assert.match(read('public/js/planMap.js'), /swipe-label, select/);
assert.match(html, /id="btnViewMenu"/);
assert.match(html, /id="viewChooser"/);
assert.match(html, /id="compareChooser"/);
assert.match(html, /data-split-kind="same"/);
assert.match(html, /data-split-kind="offset"/);
assert.match(html, />Đồng tâm</);
assert.match(html, />Lệch tâm</);
assert.match(read('public/js/app.js'), /function initCompareChooser/);
assert.match(read('public/js/splitPair.js'), /isAdminUrbanSplit/);
assert.match(read('public/js/splitPair.js'), /setClassicSplitSides/);
assert.match(read('public/js/splitPair.js'), /SPLIT_LEVEL_LABELS|QH thành phố Huế \(756\)/);
assert.match(read('public/js/splitPair.js'), /classList\.remove\('is-fixed'\)/);
assert.doesNotMatch(read('public/js/splitPair.js'), /el\.disabled = isAdminUrbanSplit/);
assert.match(read('public/js/chuyenNganh.js'), /applyAdminUrbanSplit/);
assert.match(read('public/js/chuyenNganh.js'), /setLevel\('urban'/);
assert.match(read('public/js/chuyenNganh.js'), /setBrowseState\(\{ axis: id \}[\s\S]{0,400}?refreshSplitPair\(\)/);
assert.match(read('public/js/chuyenNganh.js'), /if \(justOn\) \{\s*applyAdminUrbanSplit\(true\)/);
assert.doesNotMatch(read('public/js/chuyenNganh.js'), /justOn \|\| \(adminMapOn && split\)/);
assert.match(read('public/js/qh756SddLayer.js'), /onSplitPair|mapsForLevel\('qh756'\)/);
assert.match(read('docs/ui-spec.md'), /Đồng tâm/);
assert.match(read('docs/ui-spec.md'), /hệ thống đô thị hiện trạng/);
assert.match(read('docs/ui-spec.md'), /refreshSplitPair|hai droplist luôn mở|compare-on/);
assert.match(read('public/css/style.css'), /swipe-label:not\(\.is-fixed\)/);
assert.match(read('public/css/style.css'), /body\.compare-on #rightPanel/);
assert.match(read('public/css/style.css'), /body\.compare-on #axisDock/);
assert.match(read('public/css/style.css'), /body\.compare-on \.swipe-label-left[\s\S]*25vw/);
assert.match(read('public/css/style.css'), /body\.compare-on \.swipe-label-right[\s\S]*75vw/);
const planMapJs = read('public/js/planMap.js');
assert.doesNotMatch(planMapJs, /offsetPx|shiftCenter|panBy\(\[offset/);
assert.match(planMapJs, /splitKind === 'offset'/);
assert.match(read('public/css/style.css'), /body\.split-offset\.compare-on #map\s*\{[^}]*right:\s*50%/);
assert.match(read('public/css/style.css'), /body\.split-offset\.compare-on #mapPlan\s*\{[^}]*left:\s*50%/);

function projectLayerAround(src, id) {
  const at = src.indexOf(`id="${id}"`);
  assert.ok(at > 0, id);
  const start = src.lastIndexOf('<div class="project-layer', at);
  assert.ok(start >= 0, `không thấy dòng lớp của ${id}`);
  const token = /<\/?div\b[^>]*>/g;
  const htmlSlice = src.slice(start);
  let depth = 0;
  let m;
  while ((m = token.exec(htmlSlice))) {
    if (m[0].startsWith('</')) depth -= 1;
    else if (!m[0].endsWith('/>')) depth += 1;
    if (depth === 0) return htmlSlice.slice(0, m.index + m[0].length);
  }
  assert.fail(`dòng lớp ${id} không đóng`);
}

{
  const row = projectLayerAround(plan, 'chk_gt25');
  assert.match(row, /Quy hoạch giao thông \(toàn TP\)/);
  assert.match(row, /data-gt25-head/);
  assert.match(row, /data-gt25-fold/);
  assert.match(row, /aria-controls="gt25Children"/);
  assert.doesNotMatch(row, /chk_gt25rail|data-qhc-rail|project-rail/);
  assert.ok(row.indexOf('project-layer-name') < row.indexOf('data-gt25-fold'), 'nút xổ lớp con đứng sau tên group GT25');
}
{
  const row = projectLayerAround(plan, 'chk_gt10');
  assert.match(row, /Quy hoạch giao thông \(trung tâm\)/);
  assert.match(row, /id="chk_gt10rail"[^>]*\bchecked\b/);
  assert.match(row, /data-qhc-rail=/);
  assert.match(row, /class="project-rail"/);
  assert.match(row, /title="Đường sắt"/);
  assert.match(row, /aria-label="Đường sắt"/);
  assert.match(row, /href="#i-rail"/);
  assert.ok(row.indexOf('project-layer-name') < row.indexOf('project-rail'), 'icon đường sắt phải đứng sau tên GT10');
  assert.doesNotMatch(row, /project-layer-sub|<button/);
  assert.match(row, /class="project-rail"[\s\S]*<\/label>\s*<\/div>\s*$/, 'icon đường sắt phải là phần cuối dòng GT10');
}
assert.doesNotMatch(plan, /id="chk_gt25rail"/);
assert.match(plan, /id="gt25Children"/);
assert.match(plan, /class="project-gt25"/);
assert.match(plan, /id="gt25Park"/);
assert.match(plan, /id="qhc25SpacePark"/);
assert.match(plan, /class="qhc25-space-label"/);
assert.doesNotMatch(plan, /project-layer-sub/);
assert.doesNotMatch(plan, /id="gt25RailHint"|id="gt10RailHint"/);
assert.match(plan, /id="qhc25HtktHt"/);
assert.match(plan, /id="qhc25HtktQh"/);
assert.match(plan, /class="qhc25-htkt"/);
assert.match(plan, /project-map-group-title/);
assert.match(plan, /a\. Các bản đồ hiện trạng/);
assert.match(plan, /b\. Các bản đồ quy hoạch/);
assert.match(plan, /data-map-group-toggle/);
assert.match(plan, /project-map-group is-collapsed/);
assert.doesNotMatch(plan, /id="qhc25Scale"/);
assert.match(plan, /data-qhc-info="25"/);
assert.match(plan, /data-qhc-info="10"/);
assert.match(read('public/css/style.css'), /\.project-rail \{[^}]*width: 18px/);
assert.match(read('public/css/style.css'), /\.project-rail \.ico \{[^}]*width: 13px/);
assert.match(read('public/css/style.css'), /\.qhc25-htkt \{/);
assert.match(read('public/css/style.css'), /\.project-map-group-title|\.project-map-group-head/);
assert.match(read('public/js/projectLayer.js'), /listLabelOf|mapGroupHtml|data-map-group-toggle|withLevelPrefix/);
assert.match(read('public/js/projectNames.js'), /withLevelPrefix/);
assert.match(read('docs/ui-spec.md'), /Đường sắt/);
assert.match(read('docs/ui-spec.md'), /#qhc25HtktHt/);
assert.match(read('docs/ui-spec.md'), /#qhc25HtktQh/);
assert.match(read('docs/ui-spec.md'), /#gt25Children/);
assert.match(read('docs/ui-spec.md'), /nhóm a mặc định thu|listLabelOf/);
assert.match(read('docs/ui-spec.md'), /data-brief-help/);
assert.match(read('docs/ui-spec.md'), /data-scheme-htkt|project-htkt/);
assert.match(read('docs/bon-truc.md'), /#qhc25HtktHt/);
assert.match(read('docs/bon-truc.md'), /#gt25Children/);
assert.match(read('docs/bon-truc.md'), /project-htkt|data-scheme-htkt/);
assert.match(read('public/js/chuyenNganh.js'), /function paintGt25Children\(/);
assert.match(read('public/js/chuyenNganh.js'), /gt25ChildrenOpen/);
assert.match(read('public/js/chuyenNganh.js'), /syncGt25Head|setGt25Head|gt25CanvasKind|data-gt25-canvas/);
assert.match(read('public/js/chuyenNganh.js'), /refreshGt25Roads/);
assert.match(read('public/js/qhc2045Layer.js'), /gt25CanvasParts|refreshGt25Roads/);
assert.match(read('public/js/chuyenNganh.js'), /Hiện trạng giao thông/);
assert.match(read('public/js/chuyenNganh.js'), /qhc25GtChildLayers\('quy-hoach'\)/);
assert.match(read('docs/ui-spec.md'), /data-gt25-canvas|group «Quy hoạch giao thông/);
assert.match(read('public/js/chuyenNganh.js'), /level === 'qhc25'\) openQhc25Layers/);
assert.match(read('public/js/chuyenNganh.js'), /const qhc25OpenSectors = new Set\(\)/);
assert.doesNotMatch(read('public/js/chuyenNganh.js'), /qhc25OpenSectors = new Set\(\[QHC25_SPACE\]\)/);
assert.doesNotMatch(read('public/js/chuyenNganh.js'), /qhc25OpenSectors = new Set\(QHC25_SECTORS/);
assert.match(read('docs/ui-spec.md'), /fold Không gian và ngành mặc định thu/);
// Tick ngành QHC 1/25.000 không ép raster; raster độc lập (onById + refresh sau paint).
assert.match(read('public/js/qhcRasterLayer.js'), /const onById = new Set\(\)/);
assert.match(read('public/js/qhcRasterLayer.js'), /export function refreshQhcRasterPaint/);
assert.match(read('public/js/chuyenNganh.js'), /refreshQhcRasterPaint/);
assert.doesNotMatch(read('public/js/chuyenNganh.js'), /rasterAfter[\s\S]{0,200}chk\.checked = turnOn/);
assert.match(read('docs/ui-spec.md'), /không tự bật theo tick ngành/);
assert.match(read('public/js/chuyenNganh.js'), /QHC25_SPACE = 'khong-gian'/);
assert.match(read('public/js/chuyenNganh.js'), /export function paintSchemeHtkt\(/);
assert.match(read('public/js/chuyenNganh.js'), /export function paintProjectHtktHosts\(/);
assert.match(read('public/js/chuyenNganh.js'), /qh:project-list-painted/);
assert.match(read('public/js/chuyenNganh.js'), /function qhpkHasCatalogLayers\(/);
assert.match(read('public/js/projectLayer.js'), /data-scheme-htkt/);
assert.match(read('public/js/projectLayer.js'), /htktHostHtml|catalogLevelOfProject/);
assert.match(read('public/js/projectLayer.js'), /qh:project-list-painted/);
assert.match(read('public/css/style.css'), /\.project-htkt/);
assert.match(plan, /id="qhc25Layers"(?![^>]*\bhidden\b)/);
assert.match(plan, /data-qhc-expand="25"[^>]*aria-expanded="true"/);
assert.match(read('public/css/style.css'), /\.gt25-children/);
assert.match(read('docs/ui-spec.md'), /Hiện trạng giao thông/);
assert.match(read('docs/bon-truc.md'), /Hiện trạng giao thông/);

const tech = innerById(html, 'layerPaneHaTang');
const social = innerById(html, 'layerPaneXaHoi');
assert.doesNotMatch(tech, /id="axisEnvFold"/);
assert.doesNotMatch(tech, /id="chk_terrain"/);
assert.doesNotMatch(tech, /id="isoSlotHaTang"/);
assert.doesNotMatch(tech, /Giả lập bán kính/);
assert.doesNotMatch(social, /id="isoSlotXaHoi"|id="inputIsoRadius"|Giả lập bán kính/);
assert.match(social, /id="planPoints"/);
assert.match(social, /Quỹ đất và công trình/);
assert.match(social, /id="chk_c9"/);
assert.doesNotMatch(social, /id="chk_c14"/);
assert.doesNotMatch(social, /id="chk_invest"/);
assert.match(social, /id="chk_c1"/);
const dauTu = innerById(html, 'layerPaneDauTu');
assert.ok(main.indexOf('id="layerPaneKienTruc"') < main.indexOf('id="layerPaneDauTu"'), 'Dự án đầu tư đứng sau Kiến trúc');
const dtPick = innerById(html, 'dtGroupPick');
assert.match(tools, /id="dtGroupPick"/);
assert.doesNotMatch(html, /id="dtPicks"|id="dtScopePick"/);
let dtAt = 0;
for (const [id, label] of [
  ['all', 'Toàn bộ dự án'],
  ['sangon', 'Sân gôn'],
  ['dulich', 'Khu du lịch'],
  ['thuongmai', 'Dịch vụ thương mại'],
  ['khu_cn', 'Khu công nghiệp'],
  ['cum_cn', 'Cụm công nghiệp'],
  ['cnc', 'Công nghệ cao'],
  ['nangluong', 'Công trình năng lượng'],
  ['khu_dt', 'Khu đô thị'],
  ['kdc_nt', 'Khu dân cư nông thôn'],
  ['noxh', 'Nhà ở xã hội'],
  ['chungcu_tm', 'Chung cư thương mại'],
  ['nongnghiep', 'Nông nghiệp'],
  ['yte', 'Y tế'],
  ['vanhoa', 'Văn hóa'],
  ['giaoduc', 'Giáo dục'],
  ['giaothong', 'Công trình giao thông'],
  ['congvien', 'Công viên'],
  ['htkt_khac', 'Công trình hạ tầng khác'],
  ['khac', 'Dự án khác'],
  ['dangnghien', 'Đang nghiên cứu']
]) {
  const at = dtPick.indexOf(`value="${id}"`);
  assert.ok(at > dtAt, `sai thứ tự nhóm ${label}`);
  dtAt = at;
  assert.ok(dtPick.slice(at, at + 320).includes(label), `thiếu nhãn ${label}`);
}
assert.match(dtPick, /value="all"[^>]*selected|value="all" selected/);
assert.match(dauTu, /data-dt-pane="all"/);
assert.doesNotMatch(dtPick, /value="dvtm"|value="congnghiep"|value="khudothi"|value="dulich_tm"|value="cnc_dien"|value="vanhoaxahoi"|value="benxe"|value="baido"|data-dt-tab=/);
assert.match(dauTu, /id="chk_c14"/);
assert.match(dauTu, /id="chk_invest"/);
assert.match(dauTu, /class="dt-invest-check"/);
assert.doesNotMatch(dauTu, /id="chk_invest"[^>]*\schecked\b/);
assert.match(read('docs/ui-spec.md'), /tắt khi mở trang/);
assert.match(read('public/js/investLayer.js'), /ensureInvestOn/);
assert.match(read('public/js/investLayer.js'), /export function ensureDauTuAxis/);
assert.match(read('public/js/chuyenNganh.js'), /if \(id === 'dautu'\) ensureDauTuAxis\(\)/);
assert.match(read('public/js/investLayer.js'), /queueInvestDraw/);
assert.match(read('public/js/investLayer.js'), /planMapLive/);
assert.match(read('public/js/chuyenNganh.js'), /cur === id/);
assert.doesNotMatch(dauTu, /Dự án kêu gọi đầu tư/);
assert.match(html, /id="dtMagLabel"/);
assert.match(dauTu, /id="aptBox"/);
assert.match(dauTu, /id="aptList"/);
assert.match(dauTu, /id="investList-sangon"/);
assert.match(dauTu, /id="investList-dulich"/);
assert.match(dauTu, /id="investList-thuongmai"/);
assert.match(dauTu, /id="investList-nangluong"/);
assert.match(dauTu, /id="investList-giaothong"/);
assert.match(dauTu, /id="investList-htkt_khac"/);
assert.match(dauTu, /id="investList-noxh"/);
assert.match(dauTu, /id="investList-khac"/);
assert.match(dauTu, /id="investList-dangnghien"/);
assert.match(dauTu, /data-dt-pane="noxh"/);
assert.doesNotMatch(dauTu, /id="investList-dvtm"|id="investList-khudothi"|data-dt-pane="dvtm"|data-dt-pane="khudothi"|data-dt-pane="dulich_tm"|data-dt-pane="cnc_dien"|data-dt-pane="vanhoaxahoi"|data-dt-pane="benxe"|data-dt-pane="baido"/);
assert.match(html, /id="btnSketchToInvest"/);
assert.match(html, /id="sketchInvestRow"/);
assert.match(read('public/js/sketchLayer.js'), /createInvestFromSketch|saveSketchAsInvest/);
assert.match(read('public/js/investLayer.js'), /createInvestFromSketch|dangnghien/);
assert.match(read('docs/ui-spec.md'), /#dtGroupPick|#layerTools/);
assert.doesNotMatch(read('docs/ui-spec.md'), /#dtScopePick/);
assert.match(read('docs/ui-spec.md'), /không droplist Phạm vi|không droplist phạm vi/);
assert.match(dauTu, /id="dtListPane"/);
assert.match(tools, /id="btnOpenCatalogPlan"/);
assert.match(tools, /id="btnOpenCatalogInvest"/);
assert.match(tools, /class="layer-catalog-btn"/);
assert.ok(tools.indexOf('id="layerSearch"') < tools.indexOf('id="btnOpenCatalogPlan"'));
assert.ok(tools.indexOf('id="btnOpenCatalogPlan"') < tools.indexOf('view-switch'));
assert.doesNotMatch(plan, /id="btnOpenCatalogPlan"|Bảng danh mục</);
assert.doesNotMatch(dauTu, /id="btnOpenCatalogInvest"|Bảng danh mục</);
assert.doesNotMatch(html, /id="axisToolsQuyHoach"|catalog-dt-tools|catalog-open-btn/);
assert.match(read('public/css/style.css'), /\.layer-catalog-btn/);
assert.match(read('public/css/style.css'), /#layerMain\[data-active="quyhoach"\] #btnOpenCatalogPlan/);
assert.match(read('public/css/style.css'), /#layerMain\[data-active="dautu"\] #btnOpenCatalogInvest/);
assert.match(html, /id="catalogTableHost"/);
assert.match(html, /id="btnCatalogExportCsv"/);
assert.match(html, /id="btnCatalogExportPdf"/);
assert.match(html, /id="catalogTableBody"/);
assert.match(html, /id="catalogCharts"/);
assert.match(html, /id="catalogStatusFilter"/);
assert.match(html, /id="catalogWardFilter"/);
assert.match(html, /id="catalogStatusChart"/);
assert.match(html, /id="catalogLevelChart"/);
assert.match(html, /id="catalogYearChart"/);
assert.match(html, /id="catalogWardChart"/);
assert.match(html, /id="btnCatalogFlipChart"/);
assert.match(html, /id="btnCatalogAdd"/);
assert.match(html, /id="catalogEditPanel"/);
assert.match(html, /id="catalogChartSummary"/);
assert.match(html, /id="catalogChartLegend"/);
assert.match(html, /id="catalogValidityTabs"/);
assert.match(html, /id="catalogTabHieuLuc"/);
assert.match(html, /id="catalogTabHetHieuLuc"/);
assert.match(html, /id="catalogCountHieuLuc"/);
assert.match(html, /id="catalogCountHetHieuLuc"/);
assert.ok(html.indexOf('id="btnCatalogFlipChart"') < html.indexOf('id="btnCatalogAdd"'));
assert.ok(html.indexOf('id="btnCatalogAdd"') < html.indexOf('id="btnCatalogExportCsv"'));
assert.match(read('public/js/catalogTable.js'), /btnCatalogAdd|mergeSoTayEdits|saveSoTayEdits|catalog-add-data|submitPendingDccb|so-tay-dccb|catalog-dccb-attach|openDccbAttach|ensureAdjustStub/);
assert.match(read('public/js/catalogTable.js'), /setRowHieuLuc|catalog-qd-btn|data-catalog-expire-ma|data-catalog-restore-ma|validityOn/);
assert.match(read('public/js/schemeValidity.js'), /isSchemeArchived|rebuildValidityFromPlanRows|SOTAY_VALIDITY_EVENT/);
assert.match(read('public/js/projectLayer.js'), /project-archive|isSchemeArchived|SOTAY_VALIDITY_EVENT/);
assert.match(read('public/js/projectFiles.js'), /isSchemeArchived/);
assert.match(read('public/js/facetStore.js'), /isSchemeArchived/);
assert.match(read('public/css/style.css'), /catalog-validity-tabs|catalog-qd-btn|project-archive/);
assert.match(read('docs/ui-spec.md'), /catalogValidityTabs|Hiệu lực|Lưu trữ|schemeValidity|hieuLuc/);
assert.doesNotMatch(read('public/js/catalogTable.js'), /catalog-add-dccb/);
{
  const cat = read('public/js/catalogTable.js');
  const addFn = cat.slice(cat.indexOf('function onAddDataClick'), cat.indexOf('export function initCatalogTable'));
  // Tách 2 nút: «+ ĐCCB» → form ĐCCB; «Bổ sung hồ sơ QH» → Đề xuất › Bổ sung.
  assert.match(cat, /function onAddDccbClick\(/);
  assert.match(cat, /openCatalogLocal\(/);
  assert.match(cat, /class="catalog-add-local"/);
  assert.match(cat, /Bổ sung hồ sơ QH/);
  assert.match(addFn, /openSupplementForRow/);
  assert.match(cat, /focusHoSoSupplement\(tenQH, \{ qmode: 'add' \}\)/);
  assert.match(cat, /focusAdjustSupplement\(tenQH,\s*adjustId\)/);
  assert.match(cat, /newAdjustId\(\)/);
}
assert.match(read('docs/ui-spec.md'), /so-tay-dccb|ĐCCB dạng text|#btnPropose|Gắn hồ sơ|adjustId|catalog-dccb-attach/);
assert.match(read('public/css/style.css'), /catalog-dccb-attach/);
assert.match(read('public/js/catalogTableCore.js'), /export function newAdjustId|child\.adjustId|soTayMaForTenQH/);
assert.match(read('services/soTayDccbLink.js'), /upsertDccbByAdjustId|ADJUST_ID_RE/);
assert.match(read('api/gee.js'), /ensureAdjustStub|syncApprovedAdjustToSoTay/);
assert.match(read('services/projectStore.js'), /ensureAdjustStub/);
assert.match(read('public/js/adjustImport.js'), /focusAdjustSupplement\(tenQH,\s*id\)|soTayMa/);
assert.match(read('public/css/style.css'), /catalog-plan-mode th:nth-child\(3\)[\s\S]*width:\s*auto/);
assert.match(read('public/css/style.css'), /catalog-plan-mode th:nth-child\(4\)[\s\S]*width:\s*80px/);
assert.match(read('public/css/style.css'), /catalog-sort-btn|catalog-sort-arrow|catalog-sort-pri/);
assert.match(read('public/js/catalogTable.js'), /sortPlanRowsByKeys|data-catalog-sort|togglePlanSort/);
assert.match(read('public/js/catalogTableCore.js'), /'Cấp độ'|sortPlanRowsByKeys|LEVEL_SCALE[\s\S]*QHC 1\/10\.000/);
assert.match(read('docs/ui-spec.md'), /Cấp độ|sortPlanRowsByKeys|catalog-sort-btn/);
assert.match(read('public/js/catalogTableCore.js'), /export function layerCountOfCatalogProject|phaseLayerCountsOfCatalogProject|docsStatusOfCatalogProject/);
assert.match(read('public/js/catalogTable.js'), /docsCellHtml|dataCellHtml|catalog-add-data|openProjectDocByName|openAddDccb/);
assert.match(read('public/js/reviewQueue.js'), /so-tay-dccb/);
assert.match(read('public/js/catalogTableCore.js'), /'Văn bản'[\s\S]*'Dữ liệu'/);
assert.match(read('public/js/projectLayer.js'), /export function openProjectDocByName/);
assert.doesNotMatch(read('public/js/catalogTableCore.js'), /'Trạng thái', 'Ranh'/);
assert.match(read('docs/ui-spec.md'), /Văn bản|Dữ liệu|QĐ\/--\/QL|openProjectDocByName/);
assert.match(html, /Văn bản[\s\S]*Dữ liệu/);
assert.match(read('public/js/catalogTable.js'), /wardCellHtml|Phường \/ xã/);
assert.match(read('public/js/catalogTableCore.js'), /'Phường \/ xã'/);
assert.match(read('public/js/projectLayer.js'), /export function zoomToProjectBoundary/);
assert.match(read('public/js/catalogTable.js'), /zoomToProjectBoundary|catalog-bound-link|data-catalog-link-ma/);
assert.match(read('public/js/catalogTable.js'), /openProjectByName|data-catalog-open-name|onOpenLinkedProject|openLinkPick|startLinkPick/);
assert.match(read('public/js/catalogTable.js'), /catalog-relink-row|data-catalog-relink-ma|relink:\s*true/);
assert.match(read('public/js/catalogLinkPick.js'), /consumeCatalogLinkPick|startLinkPick|relink/);
assert.match(read('public/js/catalogLinkCore.js'), /diffLinkFields|buildLinkPatch|catalogLinkLevelTab/);
assert.match(read('public/js/soTayDisplay.js'), /displayNameForTenQH|rebuildSoTayDisplayFromPlanRows|displayNameOfProject/);
assert.match(read('public/js/projectLayer.js'), /consumeCatalogLinkPick|displayNameForTenQH|refreshProjectLabels/);
assert.match(read('public/css/style.css'), /catalog-relink-row/);
assert.match(read('public/js/catalogTable.js'), /openAdoptSoTay|data-catalog-adopt-tenqh|catalogAdoptKind/);
assert.match(read('public/index.html'), /catalogResolveBox|catalogResolveFields/);
assert.match(read('docs/ui-spec.md'), /startLinkPick|displayNameForTenQH|openProject/);
assert.match(read('public/index.html'), /id="catalogAdoptKind"|id="catalogEditSoTayMa"/);
assert.match(read('public/js/catalogTableCore.js'), /links: \[\]|mapTenQH|patches: \[\]/);
assert.match(read('public/js/catalogTable.js'), /openEditProject|data-catalog-edit-ma|mode === 'edit'/);
assert.match(read('public/index.html'), /id="catalogEditBound"/);
assert.match(read('public/js/catalogTable.js'), /colgroup|count\.hidden = planOnly|nameCellHtml|areaCellHtml[\s\S]*<td class="catalog-area">—<\/td>/);
assert.match(read('public/css/style.css'), /catalog-chart-wrap \{[\s\S]*height:\s*84px/);
assert.match(read('public/css/style.css'), /catalog-chart-wrap-bar[\s\S]*height:\s*108px/);
assert.match(read('public/js/catalogTable.js'), /layout:\s*\{\s*padding:\s*\{\s*top:\s*2,\s*right:\s*4,\s*bottom:\s*4/);
assert.match(read('public/css/style.css'), /catalog-name-text[\s\S]*-webkit-line-clamp/);
assert.match(read('docs/ui-spec.md'), /Phường \/ xã \(ngay trước Quyết định\)|table-layout: fixed|colgroup|nhãn năm/);
assert.match(read('api/gee.js'), /saveSoTayEdits/);
assert.match(read('apps-script/Code.gs'), /saveSoTayEdits|so-tay-edits\.json/);
assert.match(html, /catalog-toolbar|catalog-table-box|catalog-chart-pies|catalog-chart-bars/);
assert.doesNotMatch(html, /id="catalogFilter"[^>]*ward-selector-dropdown/);
assert.doesNotMatch(html, /id="catalogWardFilter"[^>]*ward-selector-dropdown/);
assert.match(read('public/js/catalogTableCore.js'), /catalogWardLevelStats|catalogYearLevelStats|resolvePlanWards|groupPlanRowsByLevel/);
assert.match(read('public/js/catalogTable.js'), /catalogWardLevelStats|catalogYearLevelStats|catalogWardChart|displayName|groupPlanRowsByLevel|btnCatalogFlipChart/);
assert.match(read('public/js/catalogTable.js'), /setBottomPanelMaximized\(false\)/);
assert.match(read('public/css/style.css'), /catalog-chart-wrap-bar|catalog-ward-leg-qhc/);
assert.doesNotMatch(read('public/css/style.css'), /body\.bottom-max \.catalog-chart-ward/);
assert.match(read('public/css/style.css'), /#catalogTableHost table\.data-table\.catalog-data-table/);
assert.match(read('public/css/style.css'), /table-layout:\s*fixed/);
assert.match(read('docs/ui-spec.md'), /catalogWardChart|40 phường|catalogYearChart|catalogWardFilter|btnCatalogFlipChart/);
assert.match(read('docs/ui-spec.md'), /A\. QHC|catalog-table-box|table-layout|không `bottom-max`/);
assert.match(read('docs/ui-spec.md'), /Quyết định|Ngày ban hành|Cấp phê duyệt|Dân số|catalog-dccb-row|Phường \/ xã/);
assert.match(html, /Cấp độ[\s\S]*Phường \/ xã[\s\S]*Quyết định|Ngày ban hành|Cấp phê duyệt|Dân số/);
assert.match(read('public/js/catalogTable.js'), /catalog-dccb-row|planChildRowHtml/);
assert.match(read('public/js/catalogTableCore.js'), /children|areaTextOf|PLAN_TABLE_COLS/);
assert.match(read('public/css/style.css'), /catalog-dccb-row|catalog-ma/);
assert.doesNotMatch(html, /id="catalogTabPlan"|id="catalogTabInvest"|catalog-src-tabs/);
assert.match(read('public/js/utils.js'), /bindCommitSearch|committedSearchOf|LAYER_SEARCH_EVENT/);
assert.match(read('public/js/chuyenNganh.js'), /bindCommitSearch\(document\.getElementById\('layerSearch'\)/);
assert.doesNotMatch(read('public/js/chuyenNganh.js'), /getElementById\('layerSearch'\)\?\.addEventListener\('input'/);
assert.match(read('public/js/catalogTable.js'), /bindCommitSearch\(\$\('catalogSearch'\)/);
assert.doesNotMatch(read('public/js/catalogTable.js'), /catalogSearch'\)\?\.addEventListener\('input'/);
assert.match(read('docs/ui-spec.md'), /#layerSearch.*chỉ lọc khi Enter|#catalogSearch.*chỉ lọc khi Enter/);
assert.match(read('public/js/catalogTable.js'), /openCatalogTable|initCatalogTable|qh-so-tay|planRowsFromSoTay/);
assert.match(html, /<input type="date" id="catalogYearFrom"/);
assert.match(html, /<input type="date" id="catalogYearTo"/);
assert.match(read('docs/ui-spec.md'), /lọc QH phê duyệt từ ngày đến ngày/);
assert.match(read('public/js/catalogTableCore.js'), /export function dateRangeOf/);
assert.match(read('public/js/catalogTable.js'), /catalog-sheet-edit/);
assert.match(read('public/js/catalogTable.js'), /data-catalog-sheet-ma/);
assert.match(read('public/js/catalogTable.js'), /getSoTayCatalog/);
assert.match(read('public/js/catalogTable.js'), /saveSoTayRow/);
assert.match(read('public/js/catalogTable.js'), /SHEET_POLL_MS = 90000/);
assert.match(read('public/js/catalogTable.js'), /commitSheetEdit/);
assert.match(read('public/js/catalogTableCore.js'), /export function applySoTaySheetRows/);
assert.match(read('apps-script/Code.gs'), /SOTAY_SHEET_NAME = "SoTayQH"/);
assert.match(read('apps-script/Code.gs'), /function upsertSoTayRow/);
assert.match(read('apps-script/Code.gs'), /function getSoTaySheet/);
assert.match(read('api/gee.js'), /action === 'getSoTayCatalog'/);
assert.match(read('api/gee.js'), /action === 'saveSoTayRow'/);
assert.match(read('api/gee.js'), /upsertSoTayRow/);
assert.match(read('docs/ui-spec.md'), /SoTayQH/);
assert.match(read('docs/ui-spec.md'), /catalog-sheet-edit/);
assert.match(read('public/js/catalogTable.js'), /filterLevel = opts\.level != null \? String\(opts\.level\) : ''/);
assert.doesNotMatch(read('public/js/catalogTable.js'), /catalogTabPlan|catalogTabInvest/);
assert.match(read('public/css/style.css'), /\.bp-part-head\.catalog-table-head/);
assert.match(read('public/js/soTayMatch.js'), /matchSoTayToCatalog|classifyPlanStatus|zoneLetter|qdKey|mapIdOf|kkt|enrichCatalogWithSchemes|mapTenQHs/);
assert.match(read('public/js/catalogTable.js'), /catalogForPairing|enrichCatalogWithSchemes/);
assert.match(read('public/js/catalogTableCore.js'), /pairStatsFromPlanRows/);
assert.match(read('public/js/catalogTable.js'), /đã pair/);
assert.match(read('public/css/style.css'), /\.project-brief \{[\s\S]{0,280}width:\s*fit-content/);
assert.match(read('public/js/app.js'), /initCatalogTable/);
assert.ok(fs.existsSync('public/data/qh-so-tay.json'));
assert.match(read('docs/ui-spec.md'), /catalogTableHost|btnOpenCatalogPlan|btnOpenCatalogInvest/);
assert.match(read('docs/ui-spec.md'), /catalogCharts|qh-so-tay|Trạng thái/);
assert.match(read('docs/ui-spec.md'), /chỉ ở chế độ.*Dự án đầu tư|không tab Đồ án quy hoạch/);
assert.match(read('docs/ui-spec.md'), /không có tab chuyển sang dự án đầu tư/);
assert.match(dauTu, /id="investInfoSlot"/);
assert.doesNotMatch(dauTu, /id="investLoad"/);
assert.doesNotMatch(read('public/js/investLayer.js'), /startLoadMeter|showInvestLoad|primeInvestLoad/);
assert.doesNotMatch(read('public/js/app.js'), /primeInvestLoad/);
assert.doesNotMatch(read('public/css/style.css'), /\.invest-load|body\.invest-loading/);
assert.match(read('public/js/investLayer.js'), /INVEST_TAB_ALL|isAllTab|paintAllList/);
assert.match(read('public/js/investClassify.js'), /INVEST_TAB_ALL/);
assert.match(read('docs/ui-spec.md'), /Toàn bộ dự án|value="all"/);
assert.match(read('docs/ui-spec.md'), /Không thanh `#investLoad`/);
assert.match(read('public/js/investLayer.js'), /pickFinestInvestTab|qhct.*qhpk/);
assert.match(read('public/js/planLandStats.js'), /attachLotPicks|byLot|landGeomsOf/);
assert.match(read('docs/ui-spec.md'), /cấp chi tiết nhất còn lô|tô sáng viền ranh/);
assert.match(read('public/js/loadProgress.js'), /export function startLoadMeter/);
assert.match(read('public/js/apartmentLayer.js'), /data-apt-expand/);
assert.match(read('public/js/investLayer.js'), /data-invest-expand/);
assert.match(read('public/js/investLayer.js'), /invest-info-open|qh-invest-info/);
assert.match(read('public/js/investLayer.js'), /investHeadHtml|boundToolsHtml|data-info-tab="bound"|proposeBoundary|approvePendingBound/);
assert.match(read('public/js/investLayer.js'), /metricCellsHtml|investCardAreaText|Tính chất|Địa điểm/);
assert.match(read('public/js/investLayer.js'), /investCardAreaText|\/ 10000\} ha/);
assert.doesNotMatch(read('public/js/investLayer.js'), /Diện tích DS|Diện tích ranh/);
{
  const inv = read('public/js/investLayer.js');
  assert.match(inv, /cardToolsHtml|invest-share-btn|invest-route-btn|invest-tools/);
  assert.doesNotMatch(inv, /invest-badge/);
  assert.doesNotMatch(inv, /<details class="invest-goal">/);
  assert.match(inv, /<section class="invest-goal">/);
  assert.match(inv, /Quy mô công suất|prettyNature|investPlaceText|wardNameAt/);
  assert.match(inv, /Bảng tổng hợp \(cần khớp lại danh sách\)/);
  assert.doesNotMatch(inv, /dtScopePick|activeDtScope|fillDtScopePick/);
  const head = inv.match(/function investHeadHtml[\s\S]*?\n\}/);
  assert.ok(head, 'investHeadHtml');
  assert.doesNotMatch(head[0], /sectorDropSvg|invest-badge|investChipHtml/);
  assert.match(inv, /function boundToolsHtml[\s\S]*investChipHtml/);
}
assert.match(read('public/css/style.css'), /\.invest-card \.invest-tools/);
assert.match(read('public/css/style.css'), /\.invest-goal p, \.invest-copy[\s\S]*max-height:\s*none/);
assert.match(read('docs/ui-spec.md'), /Quy mô công suất|đo polygon \(ha\)/);
assert.match(read('docs/ui-spec.md'), /không icon giọt nước|Bảng tổng hợp|tự nhận diện/);
assert.match(read('public/js/investLayer.js'), /Đề xuất ranh KML\/DXF|Đề xuất thay ranh|Đồng ý|submitInvestProposal/);
assert.match(read('public/js/investLayer.js'), /invest_bound_pending|loadPendingBoundIndex|Chờ duyệt ranh|Chờ thay ranh/);
assert.match(read('public/css/style.css'), /\.invest-bound|\.invest-pending|is-pending|\.pls-type-group/);
assert.match(read('docs/ui-spec.md'), /Thông tin.*Ranh giới.*Chi tiết|gom theo loại đất/);
assert.match(read('docs/ui-spec.md'), /đề xuất ranh|Đồng ý|invest_bound_pending|Chờ duyệt ranh/);
assert.match(read('services/investBoundPending.js'), /assertNoPending|upsertPending|removePendingById/);
assert.match(read('config/constants.js'), /INVEST_BOUND_PENDING_URL/);
assert.match(read('config/constants.js'), /AXIS_ADMIN_EMAILS[\s\S]*dautu[\s\S]*ncthanhttkt@gmail\.com/);
assert.match(read('services/authService.js'), /requireAxisAdmin|requireAnyAdmin|axesOf|canAdminAxis/);
assert.match(read('public/js/authRole.js'), /canAdminAxis|isFullAdmin|AXIS_ADMIN/);
assert.match(read('public/js/investLayer.js'), /canAdminAxis\('dautu'\)/);
// Gắn ranh Admin: không để sheetOnly trùng admin (ký hiệu đôi); catalog lắng nghe qh:invest-data; fly khi ngoài khung.
assert.match(read('public/js/investLayer.js'), /function sheetIsUsed|function markSheetUsed/);
assert.match(read('public/js/investLayer.js'), /markProjectIds\(seen/);
assert.match(read('public/js/investLayer.js'), /qh:invest-data/);
assert.match(read('public/js/investLayer.js'), /centerInView/);
assert.match(read('public/js/catalogTable.js'), /qh:invest-data/);
assert.match(read('docs/ui-spec.md'), /qh:invest-data|sheetOnly|focusInvest/);
assert.match(read('api/gee.js'), /requireAxisAdmin\(req, 'dautu'\)/);
assert.match(read('docs/ui-spec.md'), /AXIS_ADMIN_EMAILS|ncthanhttkt@gmail\.com|Admin cấp 2/);
assert.match(read('public/js/investLayer.js'), /SELECTED|#fde047/);
assert.match(read('public/js/app.js'), /syncInvestInfoDock|investInfoSlot/);
assert.match(read('public/css/style.css'), /body\.invest-info-open #investInfoSlot/);
assert.match(read('docs/ui-spec.md'), /investInfoSlot|#investCard/);
assert.match(read('public/js/investLayer.js'), /dt-table|dt-td-area|areaTextOf/);
assert.match(read('public/js/investLayer.js'), /investSumRow|investTableHtml|pickInvestScale|formatInvestScale/);
assert.match(read('public/js/investLayer.js'), /investBoundIcon|dt-bound-ico/);
assert.doesNotMatch(read('public/js/investLayer.js'), /dt-th-bound|>Ranh</);
assert.doesNotMatch(read('public/js/investLayer.js'), /data-invest="|investHidden/);
assert.match(read('public/js/investLayer.js'), /_quyMo/);
assert.match(read('public/js/investLayer.js'), /stampNameInvestGroups|isAutoNameInvestGroup/);
assert.match(read('public/js/investGroups.js'), /stampNameInvestGroups|investBoundGroupKey/);
assert.match(read('docs/ui-spec.md'), /trùng tên|name:…/);
assert.match(read('public/js/investLayer.js'), /toggleInvestAxisAll|investAxisAllOn/);
assert.match(read('public/js/chuyenNganh.js'), /toggleInvestAxisAll/);
assert.match(read('public/js/investClassify.js'), /classifyInvestGroup|thuongmai|nangluong|giaothong|htkt_khac|kdc_nt/);
assert.match(read('public/js/investClassify.js'), /INVEST_SCALE|parseInvestScaleText|pickInvestScale/);
assert.doesNotMatch(read('public/js/investClassify.js'), /DVTM_SUBGROUPS|classifyDvtmSub/);
assert.match(read('public/js/investLayer.js'), /if \(!pack\)/);
assert.match(read('public/css/style.css'), /\.dt-table/);
assert.match(read('docs/ui-spec.md'), /dt-table|Không checkbox `data-invest`|_quyMo/);
assert.match(read('public/js/catalogTableCore.js'), /INVEST_TABLE_COLS|Chỉ tiêu|formatInvestScale/);
assert.match(read('api/gee.js'), /_quyMo|_quyMoUnit/);
assert.match(read('docs/ui-spec.md'), /Sân gôn|Khu du lịch|Dịch vụ thương mại|Công trình năng lượng|Công trình giao thông|Công trình hạ tầng khác/);
assert.match(read('docs/ui-spec.md'), /bảng.*\.dt-table|hàng \*\*Tổng\*\*/);
assert.doesNotMatch(dauTu, /id="dtPicks"|id="dtScopePick"/);
assert.doesNotMatch(dauTu, /Dữ liệu hiện trạng/);
assert.match(html, /id="legendDauTu"/);
const axisDock = innerById(html, 'axisDock');
assert.ok(axisDock.indexOf('data-axis-dock="kientruc"') < axisDock.indexOf('data-axis-dock="dautu"'), 'nút Đầu tư đứng sau Kiến trúc');
assert.match(axisDock, /title="F\. Dự án đầu tư"/);
assert.match(read('public/js/facetStore.js'), /F\. Dự án đầu tư/);
assert.match(read('public/js/chuyenNganh.js'), /'dautu'/);
assert.match(read('public/js/legendPanel.js'), /dauTuLegendHtml|investLegendHtml/);
assert.doesNotMatch(read('public/js/legendPanel.js'), /data-xh-mirror="chk_invest"/);
assert.doesNotMatch(read('public/js/legendPanel.js'), /\['chk_invest'/);
assert.match(read('public/js/investLayer.js'), /export function investLegendHtml/);
assert.match(read('public/js/investLayer.js'), /invest-legend-row|invest-legend-drop/);
assert.match(read('public/js/investLayer.js'), /GROUP_LOOK|dangnghien|dulich/);
assert.match(read('public/js/investLayer.js'), /culture|cart|parking|golf|scale\(1\.5\)/);
assert.match(read('public/js/investPinLook.js'), /vanhoa: \{ icon: 'culture'/);
assert.match(read('public/js/investPinLook.js'), /giaothong: \{ icon: 'road'/);
assert.match(read('public/js/investPinLook.js'), /yte: \{ icon: 'cross'/);
assert.match(read('public/js/investLayer.js'), /parking: '<text/);
assert.match(read('public/js/investPinLook.js'), /sangon: \{ icon: 'golf'/);
assert.match(read('public/js/investLayer.js'), /font-size="15"[^>]*>P</);
assert.match(read('public/js/investLayer.js'), /fill="#ef4444"/);
assert.match(read('public/js/investPinLook.js'), /export function groupPinIcon/);
assert.match(read('public/js/investLayer.js'), /p\.sector\.icon !== groupPinIcon/);
assert.match(read('public/js/investPinLook.js'), /dulich: \{ icon: 'tour'/);
assert.match(read('public/js/investPinLook.js'), /thuongmai: \{ icon: 'cart'/);
assert.doesNotMatch(read('public/js/investLayer.js'), /Du lịch \(vali\)|Thương mại \(xe đẩy\)/);
assert.doesNotMatch(read('public/js/investLayer.js'), /data-invest-legend-group|applyInvestLegendToggle|DVTM_SUBGROUPS|data-dvtm-fold/);
assert.match(read('public/js/investLayer.js'), /data-invest-pin/);
assert.match(read('public/js/investLayer.js'), /pinGroupsOn\.has\(p\.dtGroup\)/);
assert.match(read('public/js/chuyenNganh.js'), /resetInvestPins/);
assert.match(read('docs/ui-spec.md'), /Tất cả ghim|Tất cả nhóm/);
assert.match(read('docs/ui-spec.md'), /data-invest-pin/);
assert.match(read('public/js/maplibre/axesUi.js'), /qh:invest-pins/);
assert.match(read('public/js/maplibre/investHoverGl.js'), /wireInvestHoverGl/);
assert.match(read('public/js/investLayer.js'), /hidePin/);
assert.doesNotMatch(read('docs/ui-spec.md'), /không checkbox từng nhóm trong Chú giải/);
assert.doesNotMatch(read('public/js/legendPanel.js'), /LEGEND_OFF = new Set\(\[[^\]]*dautu/);
assert.match(read('docs/ui-spec.md'), /F\. Dự án đầu tư/);
assert.match(read('docs/ui-spec.md'), /Không checkbox «Dự án kêu gọi đầu tư»/);
assert.match(read('docs/ui-spec.md'), /Đang nghiên cứu|nhóm chi tiết/);
assert.match(social, /id="chk_edu"/);
assert.doesNotMatch(admin, /id="inputIsoRadius"/);
assert.doesNotMatch(plan, /id="inputIsoRadius"/);

assert.match(html, /id="legendHtkt"/);
assert.match(html, /data-cn-form="point"/);
assert.match(html, /data-cn-form="line"/);
assert.match(html, /data-cn-form="polygon"/);
assert.match(read('public/js/chuyenNganh.js'), /data-cn-sector-pick/);
assert.match(read('public/js/chuyenNganh.js'), /data-cn-level-pick/);
assert.match(read('public/js/chuyenNganh.js'), /data-cn-area-pick/);
assert.match(read('public/js/chuyenNganh.js'), />Cấp QH</);
assert.doesNotMatch(read('public/js/chuyenNganh.js'), /data-cn-all/);
assert.match(read('public/js/chuyenNganh.js'), /capNuocLegendHtml/);
assert.match(read('public/js/capNuocQhc.js'), /data-cnu-zone-on/);
assert.match(read('public/js/legendPanel.js'), /is-htkt/);
assert.match(read('public/js/legendPanel.js'), /is-plan-sector/);
assert.match(read('public/js/legendPanel.js'), /suppressPoints/);
assert.match(read('public/css/style.css'), /is-plan-sector #legendSector/);
assert.match(read('docs/ui-spec.md'), /không hiện điểm hạ tầng xã hội của trục D/);
assert.match(read('public/js/legendPanel.js'), /is-xh/);
assert.match(html, /id="legendXh"/);
assert.match(read('public/js/xahoiList.js'), /data-xh-type/);
assert.match(read('public/js/xahoiList.js'), /data-xh-scope/);
assert.match(read('docs/ui-spec.md'), /không ký hiệu chức năng sử dụng đất/);
const legend = innerById(html, 'tabLegend');
assert.match(legend, /id="parcelLegend"/);
assert.doesNotMatch(legend, /id="btnLegendClose"/);
assert.match(legend, /id="lotOpacity"/);
assert.doesNotMatch(legend, /Hiển thị lô đất/);
assert.match(legend, /Viền lô theo giai đoạn/);
assert.match(legend, /Độ trong suốt/);
assert.ok(legend.indexOf('Viền lô theo giai đoạn') < legend.indexOf('id="lotOpacity"'), 'Độ trong suốt phải dưới Viền lô');
assert.ok(legend.indexOf('id="parcelLegend"') < legend.indexOf('id="lotOpacity"'), 'Độ trong suốt phải dưới danh sách ký hiệu');
assert.match(read('public/js/legendPanel.js'), /PHASE_BORDER/, 'Viền giai đoạn chỉ khi QHC/QHPK/QHCT');
assert.match(read('public/js/legendPanel.js'), /phaseBorderOn/);
assert.doesNotMatch(legend, /Quyết định phê duyệt/);
const base = innerById(html, 'layerPaneBase');
assert.doesNotMatch(base, /Quyết định phê duyệt/);
assert.doesNotMatch(base, /id="waybackRelease"/);
assert.doesNotMatch(base, /value="wayback"/);
assert.doesNotMatch(base, /Mốc Wayback/);
assert.match(base, /id="baseLoadNote"/);
assert.match(base, /Một số lớp nạp lần đầu có thể mất 30–60 giây; số % bên phải là tiến độ tải\./);
assert.match(innerById(html, 'layerPaneEnv'), /id="envLoadNote"/);
for (const value of ['google', 'esri', 'positron']) {
  assert.match(base, new RegExp(`value="${value}"`), `thiếu nền ${value}`);
}
assert.match(base, /Esri vệ tinh/);
assert.doesNotMatch(base, /value="s2"|Sentinel-2 Cloudless/);
assert.doesNotMatch(base, /id="lotOpacity"/);
assert.doesNotMatch(base, /Hiển thị lô đất/);
assert.doesNotMatch(base, /Viền lô theo giai đoạn/);
assert.match(base, /id="chk_cadastre"/);
assert.match(base, /Thửa đất địa chính 2016/);
assert.doesNotMatch(base, /id="chk_qh_phanlo"|QH phân lô/);
assert.match(base, /id="chk_violate"/);
assert.match(base, /Công trình vi phạm/);
assert.doesNotMatch(base, /id="chk_violate"[^>]*checked/);
assert.match(base, /id="chk_nguon_nuoc"/);
assert.match(base, /Hành lang bảo vệ nguồn nước/);
assert.match(base, /id="chk_nguon_nuoc_cb"/);
assert.match(base, /data-axis-doc="data\/nguon-nuoc\/qd-1760-2025\.pdf"/);
assert.doesNotMatch(base, /id="chk_nguon_nuoc"[^>]*checked/);
assert.doesNotMatch(base, /id="chk_nguon_nuoc_cb"[^>]*checked/);
assert.match(read('public/js/qhctPhanLoLayer.js'), /setQhctPhanLoSlugs|MIN_ZOOM\s*=\s*16/);
assert.match(read('public/js/qhctPhanLoCore.js'), /PHANLO_LAYER_KEY|filterPhanLoSchemes/);
assert.match(read('public/js/qhctPhanLoTileIndex.js'), /QHCT_PHANLO_TILE_INDEX/);
assert.match(read('public/js/maplibre/qhctPhanLoGl.js'), /syncQhctPhanLoGl|MIN_ZOOM\s*=\s*16/);
assert.match(read('public/js/loadProgress.js'), /'Bản đồ phân lô': '\[data-phanlo-layer\]'/);
assert.match(read('public/js/projectFiles.js'), /ban-do-phan-lo|PHANLO_LAYER_KEY|kind: 'phanlo'/);
assert.match(read('public/js/facetStore.js'), /base-cadastre/);
assert.doesNotMatch(read('public/js/facetStore.js'), /base-qh-phanlo|chk_qh_phanlo/);
assert.match(read('public/js/chuyenNganh.js'), /localStorage\.removeItem\(STORE_KEY\)/);
assert.doesNotMatch(read('public/js/chuyenNganh.js'), /NO_PERSIST/);
assert.match(read('public/js/violateLayer.js'), /chk\.checked = false/);
assert.doesNotMatch(read('public/js/violateLayer.js'), /loadPack\(\)\.then/);

const title = innerById(html, 'mapTitle');
assert.match(html, /<header class="map-title map-intro" id="mapTitle"/);
assert.match(html, /id="quickLaunch"/);
assert.match(html, /id="quickLaunchInput"/);
assert.match(html, /placeholder="Tìm phường \/ đồ án…"/);
{
  const qs = read('public/js/quickSearch.js');
  assert.match(qs, /highlightWardBoundary/);
  assert.doesNotMatch(qs, /goAxis\('hanhchinh'\)/);
  assert.doesNotMatch(qs, /ensureAdminTab\('dvhc'\)/);
  assert.doesNotMatch(qs, /selectAdminWard/);
  assert.match(read('docs/ui-spec.md'), /giữ nguyên trục \/ tab \/ cấp đang xem/);
}
assert.match(html, /id="escHint"/);
assert.doesNotMatch(title, /id="escHint"/);
assert.match(css, /\.quick-launch/);
assert.match(css, /--quick-h/);
assert.match(css, /\.esc-hint[\s\S]*var\(--quick-h\)/);
assert.match(css, /\.install-app:not\(\[hidden\]\)[\s\S]*var\(--quick-h\)/);
assert.match(css, /\.pp-cite-btn/);
assert.match(read('public/js/mapEngine.js'), /data-lot-cite/);
assert.match(read('public/js/mapEngine.js'), /chép thông tin quy hoạch › mật độ xây dựng/i);
assert.match(html, /id="i-copy"/);
assert.match(title, /class="map-intro-kicker"/);
assert.match(title, /id="mapTitleText"/);
assert.match(title, /class="map-intro-line"/);
assert.match(html, /id="axisForeignStrip"/);
assert.match(html, /class="axis-foreign-strip"/);
assert.match(html, /Tắt lớp trục hoặc tab khác đang mở/);
assert.match(read('public/js/chuyenNganh.js'), /paintForeignAxes|clearAxisLayers|axisHasOpenLayers/);
assert.match(read('public/js/chuyenNganh.js'), /collectForeignChips|clearAxisSubTab|AXIS_SUBTABS|currentSubTabId/);
assert.match(read('public/js/chuyenNganh.js'), /isHatangLayerOn|isLayerDrawn/);
assert.match(read('public/js/chuyenNganh.js'), /function isHatangLayerOn[\s\S]*?return isLayerDrawn\(l\.id\)/);
assert.match(read('public/js/projectLayer.js'), /anyPlanLayerOn|clearAllPlanLayers|planLevelHasLayers|clearPlanLevelLayers/);
assert.match(
  read('public/js/projectLayer.js'),
  /function anyPlanLayerOn\(\) \{\r?\n  return LIST_LEVELS\.some\(l => eyeState\(l\.key\)\.on\);\r?\n\}/
);
assert.match(read('docs/ui-spec.md'), /B\.2|tab con/);
assert.match(read('public/css/style.css'), /axis-foreign-chip[\s\S]*?min-width:\s*var\(--tb-btn\)/);
assert.match(html, /id="btnOverview"/);
assert.doesNotMatch(title, /id="btnMapCatalog"/);
assert.doesNotMatch(title, />Mục lục</);
assert.match(title, /id="btnTitleDismiss"/);
assert.match(css, /\.map-title-actions\s*\{[^}]*position:\s*absolute/);
assert.match(css, /\.map-title-x\s*\{[^}]*width:\s*16px/);
assert.doesNotMatch(title, /btnMapLevel|map-title-level/);

const ctx = read('public/js/mapContext.js');
for (const label of [
  'Xem thông tin thửa đất',
  'Xem thông tin quy hoạch',
  'Xem thông tin phường/xã',
  'Xem khả năng tiếp cận hạ tầng',
  'Xem thông tin địa điểm',
  'Đánh dấu và ghi chú',
  'Đo khoảng cách',
  'Đo diện tích',
  'Xem Street View'
]) {
  assert.ok(ctx.includes(label), `menu chuột phải thiếu ${label}`);
}
assert.doesNotMatch(ctx, /Xem thông tin lô đất quy hoạch/);
assert.match(ctx, /data-act="ward"|act === 'ward'/);
assert.match(ctx, /selectWardDetail/);
assert.match(ctx, /setBottomPanelCollapsed\(false\)/);
assert.doesNotMatch(ctx, /act === 'ward'[\s\S]{0,400}qh:axis-tab[\s\S]{0,80}hanhchinh/);
assert.match(ctx, /map-ctx-menu/);
assert.match(ctx, /openStreetView\(/);
assert.doesNotMatch(ctx, /window\.open\(streetViewUrl|window\.open\([^)]*pano/);
assert.match(read('public/js/streetView.js'), /export function openStreetView/);
assert.match(read('public/js/mediaViewer.js'), /export function openMedia/);
assert.match(read('public/css/style.css'), /\.media-view\s*\{/);
assert.match(read('public/css/style.css'), /\.media-view[\s\S]*?width:\s*fit-content/);
assert.doesNotMatch(read('public/css/style.css'), /\.media-view\s*\{[^}]*background:\s*#0b1220/);
assert.match(ctx, /function planItem|map-ctx-plan/);
assert.match(ctx, /armPlanFly|planLevelsAt/);
assert.doesNotMatch(ctx, /planInfoItem|map-ctx-plan-info|PLAN_INFO_CHOICES|data-plan-info/);
assert.match(ctx, /canShowSketchClone/);
assert.match(ctx, /Đo diện tích[\s\S]*?cloneRow|item\('area'[\s\S]*?cloneRow/);
assert.doesNotMatch(read('public/js/cadastreLayer.js'), /PLAN_INFO_CHOICES/);
assert.match(read('public/js/cadastreLayer.js'), /Thửa số \$\{|parcelTipParts|parcelTipHtml/);
assert.match(read('public/js/cadastreLayer.js'), /Diện tích \$\{fmtNum/);
assert.match(read('public/css/style.css'), /\.leaflet-tooltip\.cad-tip/);
const cadSrc = read('public/js/cadastreLayer.js');
assert.match(cadSrc, /Thửa \$\{so\}/);
assert.match(cadSrc, /Tờ \$\{to\}/);
assert.match(cadSrc, /Diện tích \$\{fmtNum\(a\)\} m²/);
assert.match(cadSrc, /function bindSelectedHover/);
assert.match(cadSrc, /bindGeomHoverTip/);
assert.match(read('public/js/hoverTip.js'), /export function bindGeomHoverTip/);
assert.match(read('public/js/lotPopup.js'), /export function planningLotTipHtml/);
assert.match(read('public/js/lotPopup.js'), /formatPlanArea\(p\?\.area, isQhcLot\(p\)\)/);
assert.match(read('public/js/utils.js'), /export function formatPlanArea/);
assert.match(read('public/js/utils.js'), /minimumFractionDigits: 2/);
assert.match(read('public/js/planLandStats.js'), /function renderPieTip/);
assert.match(read('public/js/planLandStats.js'), /function landUseGroupsHtml/);
assert.match(read('public/js/planMix.js'), /export function sumLandUses/);
assert.match(read('public/js/planMix.js'), /export function parcelMixSlices/);
assert.match(read('public/js/planLandStats.js'), /pls-measure-group/);
assert.equal((read('public/js/planLandStats.js').match(/landUseGroupsHtml\(slices, res\.area/g) || []).length, 4);
assert.match(read('public/css/style.css'), /\.pls-measure-group/);
assert.match(read('docs/ui-spec.md'), /pls-measure-group/);
assert.match(read('public/css/style.css'), /\.pls-pie-tip[\s\S]{0,280}position:\s*fixed/);
assert.match(read('public/css/style.css'), /\.pls-pie-tip[\s\S]{0,500}white-space:\s*nowrap/);
assert.match(read('public/js/mapEngine.js'), /addLotSelectMark/);
assert.match(read('public/js/mapEngine.js'), /LOT_EDGE = \{ color: '#ffffff', weight: 5, opacity: 1/);
assert.match(read('public/js/mapEngine.js'), /closeOnClick: stick \? false/);
assert.match(read('public/js/qhc2045Layer.js'), /function deferQhcLot/);
assert.match(read('public/js/qhc2045Layer.js'), /planningLotTipHtml\(qhc10Lot/);
assert.match(read('public/js/projectBrief.js'), /keepPopups: true/);
assert.match(read('public/js/projectBrief.js'), /else hide\(\)/);
assert.match(read('public/js/projectLayer.js'), /keepPopups/);
assert.match(read('public/js/sketchLayer.js'), /function applySketchColor/);
assert.match(read('public/js/sketchLayer.js'), /sketchColorTarget/);
assert.match(read('docs/ui-spec.md'), /Lô quy hoạch đang chọn/);
assert.match(cadSrc, /STROKE = '#000000'/);
assert.match(cadSrc, /SEL_YELLOW = '#FFD400'/);
assert.match(cadSrc, /HIGHLIGHT = \{[\s\S]{0,120}color: SEL_YELLOW[\s\S]{0,120}fillColor: SEL_YELLOW/);
assert.doesNotMatch(cadSrc, /HIGHLIGHT_HALO|cad-parcel-glow/);
assert.match(cadSrc, /className: 'cad-parcel-outer'/);
assert.match(cadSrc, /function restoreParcelOutline/);
assert.match(cadSrc, /function paintLand[\s\S]{0,260}clearHighlight\(\)/);
assert.match(read('public/js/hoverTip.js'), /export function bindOuterEdgeClip/);
assert.match(read('public/js/hoverTip.js'), /clip-rule', 'evenodd'/);
assert.match(read('public/js/mapEngine.js'), /bindOuterEdgeClip/);
assert.doesNotMatch(cadSrc, /permanent:\s*true/);
assert.doesNotMatch(cadSrc, /HIGHLIGHT_HALO = \{ color: '#111827'/);
assert.match(read('public/js/maplibre/cadastreGl.js'), /PARCEL_STROKE = '#000000'/);
assert.match(read('public/js/maplibre/lots/parcel.js'), /SEL_YELLOW = '#FFD400'/);
assert.match(read('public/css/style.css'), /\.leaflet-tooltip\.cad-tip[\s\S]{0,420}white-space:\s*nowrap/);
assert.match(read('public/css/style.css'), /\.leaflet-tooltip\.cad-tip[\s\S]{0,420}font-family:\s*var\(--axis-font\)/);
assert.doesNotMatch(read('public/css/style.css'), /path\.cad-parcel-edge[\s\S]{0,160}drop-shadow/);
assert.match(read('docs/ui-spec.md'), /Thửa \{số\} · Tờ \{số\}/);
assert.match(read('docs/ui-spec.md'), /#FFD400/);
assert.match(read('docs/ui-spec.md'), /viền đen `#000000`/);
assert.match(read('docs/ui-spec.md'), /Ranh phường\/xã không quầng/);
assert.match(read('public/js/cadastreLayer.js'), /QHTP \(756\)/);
assert.match(read('public/js/cadastreLayer.js'), /pickPlanningLot/);
assert.match(read('public/js/cadastreLayer.js'), /id: 'qh756'/);
assert.match(read('public/js/cadastreLayer.js'), /qh756LotAt/);
assert.match(read('public/js/cadastreLayer.js'), /parcelQh756Html/);
assert.match(read('public/js/cadastreLayer.js'), /QHC 1\/25\.000/);
assert.match(read('public/js/cadastreLayer.js'), /QHC 1\/10\.000/);
assert.match(read('public/js/cadastreLayer.js'), /QHPK 1\/2\.000/);
assert.match(read('public/js/cadastreLayer.js'), /QHCT 1\/500/);
assert.match(read('public/js/qh756SddLayer.js'), /export async function qh756LotAt/);
assert.match(read('public/js/qh756SddLayer.js'), /export async function parcelQh756Html/);
assert.match(read('public/css/style.css'), /\.cad-tabs[\s\S]*?repeat\(5/);
assert.match(read('docs/ui-spec.md'), /Xem thông tin quy hoạch/);
assert.doesNotMatch(read('docs/ui-spec.md'), /Xem thông tin lô đất quy hoạch/);
assert.match(read('docs/ui-spec.md'), /QHTP \(756\)/);
assert.match(read('docs/ui-spec.md'), /chỉ các cấp đang có lô tại điểm/);
assert.match(read('docs/ui-spec.md'), /năm tab cấp/);
assert.match(read('docs/ui-spec.md'), /Nhân bản ranh đang chọn thành phác thảo» nằm ngay sau «Đo diện tích»/);
// Menu thửa / lô QH: sang trục B, bật cấp, mở brief đồ án + thẻ.
assert.match(read('public/js/cadastreLayer.js'), /goPlanAxis/);
assert.match(read('public/js/cadastreLayer.js'), /revealPlan/);
assert.match(read('public/js/cadastreLayer.js'), /applyInspectLevel/);
assert.match(ctx, /revealPlan:\s*true/);
assert.match(read('docs/ui-spec.md'), /chuyển sang B\. Hệ thống quy hoạch/);
// Đổi trục programmatic: syncMainPane / qh:axis-tab, không .click() tiêu đề mag (sẽ xổ A–F).
assert.match(read('public/js/chuyenNganh.js'), /function syncMainPane/);
assert.match(read('public/js/chuyenNganh.js'), /setMagMenu\(false\)/);
assert.doesNotMatch(read('public/js/chuyenNganh.js'), /openingAxis = true;\s*document\.querySelector\(`\[data-main-tab="\$\{id\}"\]`\)\?\.click\(\)/);
assert.doesNotMatch(read('public/js/projectLayer.js'), /\[data-main-tab="quyhoach"\]`\)\?\.click\(/);
// Bấm ô đất: chỉ đồng bộ brief khi đang chế độ info (focusedProject); tick = lô phẳng không mở brief.
assert.match(read('public/js/mapEngine.js'), /syncFocusedProjectToLot/);
assert.match(read('public/js/mapEngine.js'), /!state\.focusedProject/);
assert.match(read('public/js/mapEngine.js'), /PROJECT_TO_LOTS_EVENT/);
assert.match(read('public/js/projectFiles.js'), /PROJECT_TO_LOTS_EVENT/);
assert.match(read('public/js/projectLayer.js'), /keepView/);
assert.match(read('public/js/projectLayer.js'), /export function exitProjectInfo/);
assert.match(read('public/js/projectLayer.js'), /export function exitProjectToBoundary/);
assert.match(read('public/js/projectLayer.js'), /PROJECT_TO_LOTS_EVENT/);
{
  const pl = read('public/js/projectLayer.js');
  const tickFn = pl.slice(pl.indexOf('function openSchemeDetail'), pl.indexOf('function closeSchemeDetail'));
  assert.doesNotMatch(tickFn, /PROJECT_INFO_EVENT|focusedProject\s*=/);
  assert.match(tickFn, /lotProjects\.add/);
}
assert.match(read('public/js/qhc2045Layer.js'), /syncQhcCityBrief/);
assert.match(read('public/js/qhc2045Layer.js'), /QHC2045\.short/);
assert.match(read('public/js/projectBrief.js'), /qhcScaleBriefHtml|qhcCity/);
assert.match(read('public/js/qhctLayer.js'), /syncFocusedProjectToLot/);
assert.match(read('public/js/projectLayer.js'), /shareOpenProject\(p\.name\)/);
assert.match(ctx, /map-ctx-fly/);
assert.match(ctx, /data-level/);
assert.match(read('public/js/cadastreLayer.js'), /lotsRevision/);
assert.match(ctx, /LOTS_PROGRESS_EVENT/);
assert.match(read('public/index.html'), /id="planBriefSlot"/);
assert.match(read('public/index.html'), /id="planListPane"/);
assert.match(read('public/index.html'), /id="planInfoSlot"/);
assert.match(read('public/css/style.css'), /body\.plan-brief-open #planBriefSlot/);
assert.match(read('public/css/style.css'), /\.project-brief[\s\S]{0,200}left:\s*50%/);
assert.match(read('public/css/style.css'), /\.project-brief[\s\S]{0,240}translateX\(-50%\)/);
assert.match(read('public/js/app.js'), /Brief đồ án vào #planBriefSlot/);
assert.match(read('public/js/app.js'), /slot\.appendChild\(brief\)/);
assert.match(read('public/js/app.js'), /qhcClick\(e, targetMap\)\) return;[\s\S]{0,220}popupAt < 300/);
assert.doesNotMatch(read('public/js/app.js'), /không dock vào #planBriefSlot/);
// CB-130: MapLibre return sớm vẫn init brief + sổ tay (tên đầy đủ / dân số QH); click lô bắn PROJECT_INFO_EVENT.
assert.match(read('public/js/app.js'), /wirePlanBriefDockMl/);
assert.match(read('public/js/app.js'), /initProjectBrief\(\);\s*\n\s*wirePlanBriefDockMl\(\)/);
assert.match(read('public/js/app.js'), /\[maplibre\] initCatalogTable/);
assert.match(read('public/js/app.js'), /initCatalogTable\(\);/);
assert.match(read('public/js/maplibre/lots/index.js'), /openBriefAboveLot/);
assert.match(read('public/js/maplibre/lots/index.js'), /PROJECT_INFO_EVENT/);
assert.match(read('public/js/maplibre/lots/enrich.js'), /projectNameForFeat/);
assert.match(read('public/js/maplibre/lots/enrich.js'), /level === 'qhc25'/);
assert.match(read('public/js/maplibre/lots/enrich.js'), /level === 'qh756'/);
assert.match(read('public/css/style.css'), /z-index: 4/);
assert.match(read('public/css/style.css'), /body\.plan-info-open #planInfoSlot/);
assert.match(read('docs/ui-spec.md'), /#adjDccbCard` khi mở kéo cao hết `#planInfoSlot`/);
assert.match(read('public/css/style.css'), /#planInfoSlot > #adjDccbCard\.leaflet-popup\.dock-card \{[\s\S]{0,280}flex:\s*1 1 auto/);
assert.doesNotMatch(read('public/css/style.css'), /#adjDccbCard\.leaflet-popup\.dock-card \{[\s\S]{0,220}max-height:\s*min\(70%/);
assert.match(read('public/css/style.css'), /\.adj-pop-facts > div \{[\s\S]{0,180}grid-template-columns:\s*6\.6em/);
assert.match(read('public/css/style.css'), /body\.plan-info-open #planListPane > :not\(#planInfoSlot\)/);
assert.doesNotMatch(read('public/css/style.css'), /planInfoSlot > \.cad-card[\s\S]{0,500}inset 3px 0 0 rgb\(var\(--orange-rgb\)\)/);
assert.match(read('public/css/style.css'), /#layerPaneQuyHoach,\s*#layerPaneDauTu/);
assert.match(read('public/css/style.css'), /body\.plan-info-open #planInfoSlot > \.cad-card[\s\S]{0,400}width: 100% !important/);
assert.match(read('public/css/style.css'), /body\.plan-info-open #planInfoSlot > \.land-lot-popup[\s\S]{0,500}padding-top:\s*2px\s*!important/);
assert.doesNotMatch(read('public/css/style.css'), /body\.plan-info-open #planInfoSlot > \.land-lot-popup[\s\S]{0,500}padding:\s*28px 0 5px/);
assert.match(read('docs/ui-spec.md'), /lp-eyebrow.*cùng hàng với hàng icon|cùng hàng với hàng icon thao tác/);
assert.match(read('docs/ui-spec.md'), /chỉ dòng eyebrow chừa|ký hiệu lô \(lp-eyebrow|Tiêu đề lô \(dòng dưới\) giãn/);
{
  const css = read('public/css/style.css');
  assert.match(css, /\.land-lot-popup\.pp-located \.lp-eyebrow[\s\S]{0,80}padding-right:\s*124px/);
  assert.match(css, /\.land-lot-popup\.pp-located\.pp-collapsible\.pp-has-buildup \.lp-head[\s\S]{0,280}padding-right:\s*4px/);
  assert.doesNotMatch(css, /\.land-lot-popup\.pp-located\.pp-collapsible\.pp-has-buildup \.lp-head \{ padding-right: 200px/);
}
assert.match(read('docs/ui-spec.md'), /không thanh inset \/ dải tối mép trái/);
assert.match(read('public/css/style.css'), /rgba\(var\(--orange-rgb\), 0\.55\)/);
assert.match(read('docs/ui-spec.md'), /không bị bảng lô đè/);
assert.doesNotMatch(read('public/css/style.css'), /body\.plan-info-open #axisQuyHoach > :not\(\.level-host\):not\(#planInfoSlot\)/);
assert.match(read('public/js/mapEngine.js'), /planInfoSlot/);
assert.match(read('public/js/mapEngine.js'), /classList\.contains\('infra-popup'\)/);
assert.match(read('public/js/app.js'), /syncPlanBriefDock/);
assert.match(read('public/js/app.js'), /syncPlanInfoDock/);
assert.match(read('public/js/app.js'), /dock-card\.infra-popup/);
assert.match(read('public/js/app.js'), /dock-card\.qhc-popup/);
assert.match(read('public/js/app.js'), /planningPaneOn\(\) && !!slot && \(cadOn \|\| !!popup \|\| mlParcelOn\)/);
assert.match(read('public/js/app.js'), /maplibreParcelPanel/);
assert.doesNotMatch(read('public/js/app.js'), /!PHONE_INFO\.matches && planningPaneOn\(\) && !!slot/);
assert.match(read('public/js/mapEngine.js'), /ensureQuyHoachPane/);
assert.match(read('public/js/mapEngine.js'), /qh:axis-tab/);
assert.doesNotMatch(read('public/js/mapEngine.js'), /ensureQuyHoachPane[\s\S]{0,220}layerMagTrack[\s\S]{0,80}\?\.click\(/);
assert.match(read('public/js/mapEngine.js'), /qhc-popup/);
assert.match(read('public/js/qhc2045Layer.js'), /openDockPopup/);
assert.match(read('public/js/qhc2045Layer.js'), /qhc-popup land-lot-popup/);
assert.match(read('public/js/qhc2045Layer.js'), /qhcLotCardHtml|qhcVisionCardHtml/);
assert.match(read('public/js/qhc2045.js'), /export function framePointKind/);
assert.match(read('public/js/qhc2045.js'), /export function framePointSvg/);
assert.match(read('public/js/qhc2045Layer.js'), /framePointIcon|framePointKind/);
assert.match(read('public/css/style.css'), /\.qhc-pt-icon/);
assert.match(read('docs/ui-spec.md'), /QHC 1\/10\.000 \(lô đất\): chỉ hai ô Diện tích \| Tiểu vùng/);
assert.match(read('docs/ui-spec.md'), /không ô Khu \/ Giai đoạn/);
assert.match(read('docs/ui-spec.md'), /ký hiệu lô.*gộp vào ô Chức năng SDĐ|không dòng «Đồ án» ở chân thẻ/);
assert.match(read('public/js/lotPopup.js'), /export function lotSymbol|export function landUseWithSymbol/);
assert.doesNotMatch(read('public/js/mapEngine.js'), /phoneInfoSlot/);
assert.match(read('docs/ui-spec.md'), /không đè droplist B hay #qhLevelSelect/);
assert.match(plan, /id="chk_qh756"/);
assert.match(read('public/js/mapLevel.js'), /PLAN_TABS = \['qh756'/);
assert.match(read('public/js/qh756SddLayer.js'), /data\/qh756\/sdd\.json/);
assert.match(read('public/js/qh756SddLayer.js'), /from '\.\/gbaVersion\.js'/);
assert.doesNotMatch(read('public/js/qh756SddLayer.js'), /assetVersion/);
assert.match(read('public/js/qh756SddLayer.js'), /clickLandLot/);
assert.match(read('public/js/qh756SddLayer.js'), /pickLevel: 'qh756'/);
assert.match(read('public/js/qh756SddLayer.js'), /p\.layer \|\| p\.ma/);
assert.equal(qh756LandName('NNL'), 'Các loại đất nông nghiệp còn lại');
assert.equal(qh756LandName('CKS'), 'Đất sản xuất, kinh doanh phi nông nghiệp');
assert.equal(qh756LandName('zzz'), '');
assert.doesNotMatch(read('public/js/qh756LandNames.js'), /Không có trong Phụ lục/);
assert.match(read('public/js/qh756SddLayer.js'), /getLotOpacity\(\)/);
assert.match(read('public/js/tt16Symbols.js'), /LOT_FILL_FULL = 0\.8/);
assert.match(read('public/js/tt16Symbols.js'), /LEGEND_FILL_ALPHA = 0\.5/);
assert.match(read('public/js/tt16Symbols.js'), /tileFor\(key, false, \{ legend: true \}\)/);
assert.match(read('docs/ui-spec.md'), /LEGEND_FILL_ALPHA/);
assert.match(read('public/js/tt16Symbols.js'), /lotOpacity = LOT_SLIDER_DEFAULT/);
assert.match(html, /id="lotOpacity"[^>]*value="50"/);
assert.doesNotMatch(read('public/js/qh756SddLayer.js'), /fillOpacity: 0\.55/);
assert.match(css, /\.leaflet-qh756Sdd-pane path\.leaflet-interactive:focus/);
assert.doesNotMatch(css, /leaflet-qh756SddPane-pane/);
assert.match(html, /data-legend-set="QH756"/);
assert.match(read('public/js/legendPanel.js'), /qh756: 'QH756'/);
assert.match(read('public/js/legendPanel.js'), /QH756: \['chk_qh756'\]/);
assert.match(read('public/js/legendPanel.js'), /set === 'DVHC' \|\| set === 'URBAN'/);
assert.match(read('public/js/legendPanel.js'), /prefer === 'URBAN' \|\| prefer === 'DVHC'/);
assert.match(read('public/js/legendPanel.js'), /hanhchinh && \(visible\.has\(set\) \|\| prefer === set\)/);
assert.match(read('public/js/legendPanel.js'), /qh756LegendHtml/);
assert.match(read('public/js/qh756SddLayer.js'), /export function qh756LegendHtml/);
assert.match(read('public/js/qh756SddLayer.js'), /class="qh756-sw"/);
assert.match(read('public/js/qh756SddLayer.js'), /QH756_COLORS\[ma\]/);
// Phụ lục V mục 9.7 TT 08/2024/TT-BTNMT (RGB → hex) — vài mã hay lệch so với CAD/bản đồ TN&MT.
{
  const qh756 = read('public/js/qh756SddLayer.js');
  assert.match(qh756, /SKN:\s*'#faaaa0'/);
  assert.match(qh756, /ONT:\s*'#ffd0ff'/);
  assert.match(qh756, /ODT:\s*'#ffa0ff'/);
  assert.match(qh756, /CQP:\s*'#ff6450'/);
  assert.match(qh756, /CAN:\s*'#ff5046'/);
  assert.match(qh756, /DGT:\s*'#ffaa32'/);
  assert.match(qh756, /RPH:\s*'#beff1e'/);
  assert.match(qh756, /CKS:\s*'#ffa0aa'/);
  assert.match(qh756, /08\/2024\/TT-BTNMT/);
}
assert.match(css, /\.qh756-sw/);
assert.match(read('docs/ui-spec.md'), /Tab QH756: danh sách phẳng mã loại đất tỉnh/);
assert.match(read('docs/ui-spec.md'), /từ mức phóng 15 canvas ghi mã loại đất giữa lô/);
assert.match(read('public/js/qh756SddLayer.js'), /data\/qh756\/labels\.json/);
assert.match(read('public/js/qh756SddLayer.js'), /qh756-label-canvas/);
assert.doesNotMatch(read('public/js/qh756SddLayer.js'), /L\.marker/);
assert.match(read('public/js/mapEngine.js'), /label: 'Loại đất'/);
assert.doesNotMatch(read('public/js/mapEngine.js'), /metaRow\('Loại đất'/);
assert.match(read('public/js/mapEngine.js'), /\/ 10000\).toLocaleString\('vi-VN'/);
assert.match(read('public/js/mapEngine.js'), /areaOnly:\s*true/);
assert.match(read('public/js/mapEngine.js'), /buildup:\s*p\.pickLevel !== 'qh756'/);
assert.match(read('public/js/mapEngine.js'), /if \(p\.pickLevel !== 'qh756'\) fillLotBuildup/);
assert.match(read('public/js/lotPopup.js'), /opts\.areaOnly/);
assert.match(read('public/js/lotPopup.js'), /opts\.label \|\| 'Chức năng SDĐ'/);
assert.match(read('public/js/mapEngine.js'), /metricGridHtml\(areaText, null, \{ areaOnly: true \}\)/);
assert.match(read('scripts/build-qh756-sdd.mjs'), /layer: rawLayer/);
assert.match(read('docs/ui-spec.md'), /chỉ diện tích \(ha\) \+ một dải Loại đất/);
assert.match(read('docs/ui-spec.md'), /#lotOpacity.*fillOpacity|thanh Độ trong suốt `#lotOpacity`/);
assert.doesNotMatch(read('docs/ui-spec.md'), /dòng «Loại đất» = tên layer DXF/);
assert.match(read('public/js/qh756SddLayer.js'), /drawn\.forEach\(\(layer\) => \{/);
assert.doesNotMatch(read('public/js/qh756SddLayer.js'), /if \(group\) group\.setStyle/);
assert.match(read('public/js/viewFlow.js'), /return getLevel\(\) === 'urban'/);
assert.doesNotMatch(read('public/js/viewFlow.js'), /lv === 'urban' \|\| lv === 'qh756'/);
assert.match(read('docs/ui-spec.md'), /bấm lô mở thẻ `#planInfoSlot` qua `clickLandLot`/);
{
  // Chọn nhiều lô: ≥2 lô thì click tiếp không cần Shift; khóa theo geometry; bỏ keyup Shift giả khi mở dock.
  const eng = read('public/js/mapEngine.js');
  assert.match(eng, /function isLandMultiPick/);
  assert.match(eng, /selectedLandLots\.length < 2/);
  assert.match(eng, /isLandMultiPick\(e, p, m\)/);
  assert.match(eng, /lotGeomKeyIds/);
  assert.match(eng, /armIgnoreShiftRelease/);
  assert.match(eng, /ignoreShiftReleaseUntil/);
  assert.doesNotMatch(eng, /shiftKeyHeld = false;\s*\}\);/);
}
assert.match(read('public/js/app.js'), /initQh756SddLayer/);
assert.match(read('scripts/build-qh756-sdd.mjs'), /build-qh756-sdd/);
assert.match(read('docs/ui-spec.md'), /QHC 1\/25\.000 hoặc 1\/10\.000/);
assert.match(read('docs/ui-spec.md'), /không xổ droplist sáu trục/);
assert.match(read('docs/ui-spec.md'), /Thông tin quy hoạch:/);
assert.match(read('public/js/planLandStats.js'), /landUseGroupsHtml/);
assert.match(read('public/js/planLandStats.js'), /pls-type-group/);
assert.match(read('public/js/planLandStats.js'), /HSSDĐ/);
assert.doesNotMatch(read('public/js/planLandStats.js'), /<th>Stt<\/th>/);
assert.doesNotMatch(read('public/js/planLandStats.js'), /<th>Tỷ lệ<\/th>/);
assert.match(read('public/js/lotBuildup.js'), /_qhLotBuildup/);
assert.match(read('public/js/cadastreLayer.js'), /geomTask/);
assert.match(read('public/js/planLandStats.js'), /pieHtml\(res/);
assert.match(read('public/js/viewFlow.js'), /skipProjects/);
assert.match(read('public/js/viewFlow.js'), /revealLotsCovering/);
// QHPK/QHCT: mở tab không openLotsAtView (chỉ ranh). QHC 1/10.000 vẫn mở lô khi viewingPlace.
assert.doesNotMatch(read('public/js/viewFlow.js'), /openLotsAtView\('QHPK'\)/);
assert.doesNotMatch(read('public/js/viewFlow.js'), /openLotsAtView\('QHCT'\)/);
assert.match(read('public/js/viewFlow.js'), /!inspectSync && !state\.focusedProject\) revealWardProjects/);
assert.match(read('public/js/viewFlow.js'), /place && !inspectSync\) openLotsAtView\('QHC'\)/);
assert.match(read('public/js/projectLayer.js'), /invest-plan:not\(\[hidden\]\)/);
assert.match(read('public/js/investLayer.js'), /ensureDauTuPane\(\)/);
assert.match(read('public/js/projectLayer.js'), /export function revealLotsCovering/);
assert.match(read('public/js/planLandStats.js'), /landUseGroupsHtml\(slices, res\.area, !!opts\.areaQhc\)/);
assert.match(read('public/js/planMix.js'), /export function parcelMixSlices/);
assert.match(read('public/js/planLandStats.js'), /pls-mark-hatch/);
assert.match(read('docs/ui-spec.md'), /hiện lô đất quy hoạch của đồ án giao thửa/);
assert.match(read('docs/ui-spec.md'), /ô màu \+ ô hatch/);
assert.match(read('public/js/cadastreLayer.js'), /Thông tin quy hoạch:/);
assert.match(read('public/js/cadastreLayer.js'), /mountCadTools/);
assert.match(read('public/js/cadastreLayer.js'), /cad-qh/);
assert.match(read('public/js/cadastreLayer.js'), /kind !== 'INFRA'/);
assert.match(read('docs/ui-spec.md'), /bảng lô thuộc nhóm hạ tầng|ô đất quy hoạch/);
assert.doesNotMatch(read('public/css/style.css'), /body\.plan-info-open \.right-panel,\s*body\.plan-info-open \.axis-dock/);
assert.match(read('public/css/style.css'), /--info-card-w/);
assert.match(read('public/js/projectLayer.js'), /paintQhpkOverlaps/);
assert.match(read('public/js/projectLayer.js'), /OUTLINE_FILL = \{ QHC: 0\.2, QHPK: 0\.14, QHCT: 0\.14 \}/);
assert.match(read('public/js/projectLayer.js'), /#22c55e/);
assert.match(read('public/js/qhc2045Layer.js'), /OUTLINE_CENTER/);
assert.match(read('public/js/qhc2045Layer.js'), /dashArray: '8 4 1 4'/);
assert.match(read('public/js/qhc2045Layer.js'), /if \(outer && !qhcTilesOn\(\)\)/);
assert.match(read('public/js/qhc2045Layer.js'), /placeLots && !isLevelPair\(\) && !tiles/);
assert.doesNotMatch(read('public/js/qhc2045Layer.js'), /WASH_FILL/);
assert.match(read('public/js/qhc2045Layer.js'), /setQhcExtOn/);
assert.match(read('public/js/qhc2045Layer.js'), /chk_qhcExt|QHC_EXT_TITLE/);
assert.match(html, /id="chk_qhcExt"/);
assert.match(read('public/js/legendPanel.js'), /setQhcExtOn/);
assert.match(read('public/js/qhc2045Layer.js'), /Luôn đủ S0\+S1\+S2|không tab lọc giai đoạn|Không còn tab lọc giai đoạn/i);
assert.doesNotMatch(read('public/js/qhc2045Layer.js'), /label: 'Hiện trạng'/);
assert.doesNotMatch(read('public/js/qhc2045Layer.js'), /label: 'Đến 2030'/);
assert.match(read('public/js/qhpkOverlap.js'), /Đã được thay thế bởi/);
assert.match(read('docs/ui-spec.md'), /Vùng chồng ranh QHPK/);
assert.match(read('public/js/soTayDisplay.js'), /decisionYearForTenQH/);
assert.match(read('public/js/projectLayer.js'), /decisionYearOfProject/);
assert.match(read('docs/ui-spec.md'), /plan-info-open/);
assert.match(read('docs/ui-spec.md'), /plan-brief-open/);
assert.match(read('docs/ui-spec.md'), /planBriefSlot/);
assert.match(read('docs/ui-spec.md'), /planListPane/);
assert.doesNotMatch(ctx, /Xóa kết quả đo|Xóa phép đo/);

const engine = read('public/js/mapEngine.js');
assert.match(engine, /function landPopupHtml/);
assert.match(engine, /land-lot-popup/);
assert.match(engine, /class="lp-title"/);

const levelJs = read('public/js/mapLevel.js');
assert.match(levelJs, /data-level-pick/);
assert.match(levelJs, /function togglePlanTab/);
assert.match(levelJs, /qhLevelSelect/);
assert.match(levelJs, /setLevel\(id, \{ keepView: true \}\)/);
// QHPK phải có scope — không thì trySwitch/leaveScopeFocus im lặng sau khi tắt PE ranh.
assert.match(levelJs, /id: 'qhpk'[\s\S]*?scope: 'QHPK'/);
assert.doesNotMatch(read('public/js/viewFlow.js'), /frameVisibleSchemes/);
assert.doesNotMatch(read('public/js/projectLayer.js'), /frameVisibleSchemes/);
{
  const pl = read('public/js/projectLayer.js');
  assert.match(pl, /function listedProjects/);
  assert.match(pl, /function scheduleListForView/);
  assert.match(pl, /projectInView\(p, bounds\)/);
  assert.match(pl, /Trong khung nhìn · Esc hiện đủ/);
  const clearFn = pl.slice(pl.indexOf('export function clearProjectFocus'), pl.indexOf('export function revealLotsCovering'));
  assert.match(clearFn, /renderList\(\)/);
  assert.match(read('docs/ui-spec.md'), /Trong khung nhìn · Esc hiện đủ/);
}
const flowSrc = read('public/js/viewFlow.js');
const exitSrc = flowSrc.slice(flowSrc.indexOf('function onProjectExit'), flowSrc.indexOf('function wardToPick'));
assert.match(exitSrc, /setLevel\(from, \{ keepView: true \}\)/);
assert.match(exitSrc, /highlightWardBoundary\(state\.selectedWard, \{ fitView: false \}\)/);
assert.doesNotMatch(exitSrc, /fitView:\s*true|centerOnCity/);
assert.match(flowSrc, /selectWardDetail\(CITY_NAME, \{ fitView: false \}\)/);
assert.match(flowSrc, /setLevel\(getLevel\(\), \{ keepView: true \}\)/);
assert.match(read('public/js/mapEngine.js'), /export function focusWard\(wardName, \{ fitView = true \} = \{\}\)/);
assert.match(read('public/js/uiComponents.js'), /export function selectWardDetail\(wardName, \{ fitView = true \} = \{\}\)/);
assert.match(read('public/js/app.js'), /if \(!hasSharedCamera\(\)\) centerOnCity\(\{ animate: false \}\)/);
assert.match(read('public/js/projectLayer.js'), /function zoomTo\(p\)/);
{
  const pl = read('public/js/projectLayer.js');
  const outlineFn = pl.slice(pl.indexOf('function openOutlineProject'), pl.indexOf('function smallestProjectAt'));
  assert.match(outlineFn, /openProject\(p\)/);
  assert.match(outlineFn, /openSchemeDetail\(p\)/);
  assert.match(outlineFn, /!state\.focusedProject && state\.lotProjects\.size/);
  assert.match(outlineFn, /PROJECT_INFO_EVENT/);
  assert.match(pl, /export function trySwitchProjectAt/);
  assert.match(pl, /export function tryEnterProjectInfoAt/);
  // Hồi quy QHPK click (cả hai nhánh): (A) đã mở lô → tắt PE ranh + interactive false;
  // (B) vẫn mở thêm đồ án khác qua tryOpenFlatLotsAt, không khóa đồ án trước.
  const drawOut = pl.slice(pl.indexOf('function drawOutlinesOn'), pl.indexOf('function schemeRecords'));
  assert.doesNotMatch(drawOut, /open \|\| !below/);
  assert.match(drawOut, /if \(open \|\| \(!state\.showProjects && p\.name === state\.focusedProject\)\)/);
  assert.match(pl, /projectOutlinePane/);
  assert.match(pl, /OUTLINE_Z = 405/);
  assert.match(pl, /function syncOutlinePointer/);
  assert.match(pl, /outline-lots-open/);
  assert.match(drawOut, /syncOutlinePointer\(m, lotsDrawn(?:, liftLines)?\)/);
  assert.match(drawOut, /lotsDrawn = !!state\.focusedProject \|\| list\.some\(lotsOpen\)/);
  // Không chỉ tắt PE khi info — phẳng có lô cũng phải tắt (tránh nuốt click lô đồ án 1 sau khi mở 2).
  assert.doesNotMatch(drawOut, /blockOutline = !!state\.focusedProject/);
  assert.doesNotMatch(drawOut, /lotsDrawn = !infoMode/);
  const syncPe = pl.slice(pl.indexOf('function syncOutlinePointer'), pl.indexOf('function lotsOpenOf'));
  assert.match(syncPe, /ensureProjectLotPointer\(m\)/);
  assert.match(read('public/css/style.css'), /leaflet-projectOutline-pane\.outline-lots-open/);
  assert.match(read('public/css/style.css'), /\.leaflet-projectFocus-pane canvas[\s\S]{0,400}pointer-events:\s*none !important/);
  assert.match(engine, /const pe = active \? 'auto' : 'none'/);
  // Một bản đồ: vẽ cả HT+QH; chỉ tách phase khi compare HT|QH.
  const redrawLandsFn = engine.slice(engine.indexOf('function redrawLands'), engine.indexOf('function redrawNets'));
  assert.match(redrawLandsFn, /compare \? byPhase\(list, phase\) : list/);
  assert.match(engine, /PROJECT_LOT_PANE|projectLotPane/);
  assert.match(engine, /PROJECT_LOT_Z = 440/);
  assert.match(engine, /export function ensureProjectLotPointer/);
  assert.match(engine, /function syncProjectLotPointer/);
  assert.match(engine, /export function setReviewLotActive/);
  assert.match(engine, /pane: PROJECT_LOT_PANE,\s*renderer: landRenderer\(m\)/);
  // projectReview phải vẽ chung projectLotPane + bindLotHover và đóng khi thoát info (tránh đồ án 1 kẹt ở overlayPane z 400).
  const pr = read('public/js/projectReview.js');
  assert.match(pr, /pane: PROJECT_LOT_PANE,\s*renderer: projectLotRenderer\(m\)/);
  assert.match(pr, /onEachFeature: \(_feature, layer\) => layer\.on\('click', openLot\)/);
  // Đồ án PMTiles: không bỏ qua mọi polygon — chỉ vẽ overlay focus / chờ sửa.
  assert.match(pr, /const tileOverlayLot = \(lot\)/);
  assert.match(pr, /if \(tiled && !tileOverlayLot\(lot\)\) return;/);
  assert.doesNotMatch(pr, /if \(tiled\) return;/);
  assert.match(pr, /tiledProject[\s\S]{0,80}drawPhase\('HT'\)[\s\S]{0,40}drawPhase\('QH'\)/);
  // Ranh QHCT z 448 nằm trên lô. Canvas phủ kín nuốt click; SVG chỉ bắt nét.
  const qhct = read('public/js/qhctLayer.js');
  assert.match(qhct, /L\.svg\(\{ pane: OUTLINE_PANE \}\)/);
  assert.doesNotMatch(qhct, /L\.canvas\(\{ pane: OUTLINE_PANE/);
  assert.match(qhct, /onEachFeature: \(_f, layer\) => \{[\s\S]*layer\.on\('click', openLine\)/);
  assert.match(read('public/css/style.css'), /leaflet-qhctOutline-pane svg path\.leaflet-interactive \{[\s\S]*pointer-events:\s*stroke !important/);
  assert.match(pr, /bindLotHover\(shape\)/);
  assert.match(pr, /setReviewLotActive\(m,/);
  assert.match(pr, /qh:project-unfocus[\s\S]{0,120}closeProjectView\(\)/);
  const flow = read('public/js/viewFlow.js');
  assert.match(flow, /trySwitchProjectAt\(latlng\)/);
  assert.match(flow, /export function consumeProjectInfoMapClick/);
  assert.match(flow, /exitProjectToBoundary/);
  // Esc info ưu tiên trước escBusy (dock-card / cad-card không chặn thoát đồ án).
  const escFn = flow.slice(flow.indexOf('function onEscape'), flow.indexOf('export function initViewFlow'));
  assert.ok(escFn.indexOf('state.focusedProject') < escFn.indexOf('escBusy()'), 'Esc info trước escBusy');
  assert.match(read('public/js/app.js'), /consumeProjectInfoMapClick\(e\.latlng/);
  assert.match(engine, /LOT_CLICK_EVENT/);
  assert.match(engine, /allowLotOpen/);
  assert.match(pl, /LOT_CLICK_EVENT/);
  assert.match(pl, /trySwitchProjectAt\(e\.detail\.latlng\)/);
  const leaveProjectFn = flow.slice(flow.indexOf('function leaveProject'), flow.indexOf('function leaveScopeFocus'));
  assert.match(leaveProjectFn, /exitProjectToBoundary/);
  assert.match(leaveProjectFn, /keepLayers:\s*true/);
  assert.doesNotMatch(leaveProjectFn, /exitProjectInfo/);
  assert.match(html, /id="btnClearProject"/);
  assert.match(html, /class="ufb-x"[^>]*id="btnClearProject"/);
  assert.match(flow, /function syncProjectClearBtn/);
  assert.match(flow, /isSearchInput/);
  assert.match(flow, /type !== 'checkbox'/);
  assert.match(read('docs/ui-spec.md'), /btnClearProject/);
  assert.match(read('public/js/projectLayer.js'), /export function focusBoundary/);
  assert.match(read('public/js/projectLayer.js'), /opts\.keepLayers/);
  // Switch thử trước khi kiểm tra «ngoài» focused (ranh chồng QHPK).
  const leaveFn = flow.slice(flow.indexOf('function leaveScopeFocus'), flow.indexOf('function onProjectExit'));
  assert.match(leaveFn, /trySwitchProjectAt\(latlng\)/);
  // Lô phẳng: không mở info từ nền (chỉ bấm tên trong list); ranh ngoài → tải lô.
  assert.doesNotMatch(leaveFn, /tryEnterProjectInfoAt/);
  assert.match(leaveFn, /tryOpenFlatLotsAt\(latlng\)/);
  assert.ok(leaveFn.indexOf('trySwitchProjectAt') < leaveFn.indexOf('projectContains'), 'trySwitch trước projectContains');
  const enterFn = pl.slice(pl.indexOf('export function tryEnterProjectInfoAt'), pl.indexOf('export function tryOpenFlatLotsAt'));
  assert.match(enterFn, /lotProjects\.size/);
  assert.match(enterFn, /openProject\(best\)/);
  const flatFn = pl.slice(pl.indexOf('export function tryOpenFlatLotsAt'), pl.indexOf('export function openProjectAt'));
  assert.match(flatFn, /openSchemeDetail\(best\)/);
  assert.match(flatFn, /focusProjectLots\(best\.name\)/);
  assert.doesNotMatch(flatFn, /openProject\(/);
  assert.doesNotMatch(flatFn, /zoomTo/);
  // Không chặn theo openLotProjectContains — cho mở đồ án lồng; đã mở thì lotProjects.has(best).
  assert.doesNotMatch(flatFn, /openLotProjectContains/);
  assert.match(flatFn, /lotProjects\.has\(best\.name\)/);
  assert.match(read('docs/ui-spec.md'), /Hồi quy bắt buộc[\s\S]*không khóa đồ án 1/);
  assert.match(read('public/js/cadastreLayer.js'), /export function cadastreClick\(\) \{\s*return false;/);
  assert.doesNotMatch(read('public/js/app.js'), /cadastreClick\(/);
  assert.match(read('public/js/projectBrief.js'), /exitProjectToBoundary/);
  assert.match(read('docs/ui-spec.md'), /exitProjectToBoundary|Hai luồng tách biệt/);
  assert.match(read('docs/ui-spec.md'), /PROJECT_TO_LOTS_EVENT|chế độ xem lô phẳng/);
  assert.match(read('public/js/projectCover.js'), /computeProjectCover/);
  assert.match(read('public/js/projectCover.js'), /clearProjectCover/);
  assert.match(read('public/js/projectBrief.js'), /data-brief-cover/);
  assert.match(read('public/js/projectBrief.js'), /data-check-step/);
  assert.match(read('public/js/projectBrief.js'), /data-check-all/);
  assert.match(read('public/js/projectBrief.js'), /Duyệt đồ án theo QCVN/);
  assert.match(read('public/js/projectChecklistCore.js'), /export const CHECK_STEPS/);
  assert.match(read('public/js/projectChecklistCore.js'), /export function evaluateStep/);
  assert.match(read('public/css/style.css'), /\.check-step-btn/);
  assert.match(read('docs/ui-spec.md'), /Duyệt đồ án theo QCVN/);
  assert.match(read('public/js/projectLayer.js'), /clearProjectCover/);
  assert.match(read('docs/ui-spec.md'), /data-brief-cover|projectCover\.js/);
  assert.match(read('public/css/style.css'), /project-brief-cover/);
  assert.match(read('public/js/projectReviewCore.js'), /export function coverPatternOf/);
  assert.match(read('public/js/projectReviewCore.js'), /export function coverPeopleSplit/);
  assert.match(read('public/js/projectBrief.js'), /Mật độ bình quân/);
  assert.match(read('public/js/projectBrief.js'), /Dân số chưa được phục vụ/);
  assert.match(read('public/js/projectReview.js'), />Chưa tiếp cận</);
  assert.match(read('public/js/projectCover.js'), /coverPatternOf\(lot\.layer/);
  assert.match(read('public/js/projectCover.js'), /housingCoveredGeom/);
  assert.match(read('public/js/projectCover.js'), /COVER_Z = 520/);
  assert.match(read('public/js/projectCover.js'), /fillColor: '#00c853'/);
  assert.match(read('public/js/projectCover.js'), /fillColor: '#e53935'/);
  assert.match(read('public/js/projectCover.js'), /fillOpacity: 0\.5/);
  assert.match(read('public/js/projectCover.js'), /fillOpacity: 0\.9/);
  assert.match(read('public/js/projectCover.js'), /cover-mode/);
  assert.match(read('public/js/projectCover.js'), /plan-on/);
  assert.match(read('public/css/style.css'), /body\.cover-mode \.leaflet-projectLot-pane/);
  assert.match(read('public/index.html'), /id="coverLegend"/);
  assert.match(read('public/index.html'), /Trong bán kính phục vụ/);
  assert.match(read('public/index.html'), /Ngoài bán kính phục vụ/);
  assert.match(read('docs/ui-spec.md'), /#coverLegend/);
  assert.match(read('public/js/soTayDisplay.js'), /plannedPopForTenQH/);
  assert.match(read('public/js/projectReview.js'), /plannedPopForTenQH\(key\)/);
  assert.match(read('public/js/projectReview.js'), /plannedPopForTenQH\(entry\.slug\)/);
  assert.match(read('public/js/projectReview.js'), /const pop = projectPopulation\(project\)/);
  assert.match(read('public/js/projectReview.js'), /qh:cover-focus/);
  assert.match(read('docs/ui-spec.md'), /score:…/);
}
assert.match(read('public/js/urbanFocus.js'), /current && !keepView\) fitFocus/);
assert.match(read('public/js/chuyenNganh.js'), /keepCamera: !!e\.detail\?\.keepView/);
assert.match(read('docs/ui-spec.md'), /Bấm QHC10K khi đang xem QHC108 giữ nguyên khung nhìn/);
assert.match(levelJs, /listed\.clear\(\);\s*listed\.add\(id\)/);
assert.doesNotMatch(levelJs, /keepOthers/);
assert.match(levelJs, /ensurePlanTab/);
assert.doesNotMatch(levelJs, /getElementById\('levelPick'\)/);
assert.match(read('public/js/chuyenNganh.js'), /placeIsoRadius|legendXh|isoRadiusField/);
assert.doesNotMatch(read('public/js/chuyenNganh.js'), /isoSlotHaTang|isoSlotXaHoi/);

const cn = read('public/js/chuyenNganh.js');
assert.match(cn, /releaseAdminAnchor/);
assert.match(cn, /id !== 'hanhchinh'/);
assert.match(cn, /focusWard/);
assert.match(cn, /axis-area-city/);
assert.match(cn, /axis-area-pop/);
assert.match(cn, /Dân số/);
assert.match(cn, /DVHC_CITY\.name, null/);
assert.doesNotMatch(cn, /paintBase\(\s*['"]quyhoach['"]/);
assert.doesNotMatch(cn, /baseQuyHoach/);
const legendJs = read('public/js/legendPanel.js');
assert.match(legendJs, /new Set\(\['kientruc'\]\)/);
assert.doesNotMatch(legendJs, /new Set\(\['hanhchinh', 'kientruc'\]\)/);
assert.match(legendJs, /legendFoldEl\.hidden = !showLegend/);
assert.match(legendJs, /baseFold\.hidden = mode !== 'base'/);
assert.match(legendJs, /envFold\.hidden = mode !== 'env'/);
assert.match(legendJs, /btnDockLegend/);
assert.match(legendJs, /btnDockBase/);
assert.match(legendJs, /btnDockEnv/);
assert.match(legendJs, /btnDockCollapse/);
assert.match(legendJs, /is-collapsed/);
assert.match(legendJs, /const openDockIfCollapsed = \(\) => \{\s*if \(dock\?\.classList\.contains\('is-collapsed'\)\) setDockCollapsed\(false\);/);
assert.equal((legendJs.match(/openDockIfCollapsed\(\)/g) || []).length, 3, 'Ba tab đều mở dock khi đang thu');
assert.match(read('docs/ui-spec.md'), /đang thu gọn \(`is-collapsed`\), bấm Chú giải, Lớp nền hoặc Lớp môi trường mở rộng dock/);
assert.match(css, /--text-title:\s*#fde68a/);
assert.match(css, /\.mag-item\.is-current \.layer-main-label\s*\{[^}]*color:\s*var\(--text-title\)/);
assert.match(css, /\.mag-menu button\s*\{[^}]*color:\s*var\(--text-title\)/);
assert.match(css, /--axis-font:\s*var\(--font-sans\)/);
assert.match(css, /--axis-fs-header:\s*12px/);
assert.match(css, /--axis-fs-row:\s*12px/);
assert.match(css, /--axis-fs-chip:\s*11px/);
assert.match(css, /--axis-row-h:\s*22px/);
assert.match(css, /#legendFold\[hidden\]/);
assert.match(css, /#axisBaseFold\[hidden\]/);
assert.match(css, /#axisEnvFold\[hidden\]/);
assert.match(css, /\.level-pick-btn\.is-on\s*\{[^}]*background:\s*var\(--accent-orange\)/);
assert.doesNotMatch(css, /\.level-pick-btn\.is-current\s*\{[^}]*dashed/);
assert.doesNotMatch(css, /\.level-pick-btn\.is-on\.is-current/);
assert.match(css, /\.dock-switch\s*\{[^}]*flex-wrap:\s*nowrap/);
assert.match(css, /#projectList,\s*\n#gpList,[\s\S]*?#layerPaneEnv\s*\{[^}]*scrollbar-width:\s*thin/);
assert.match(css, /scrollbar-color:\s*#2a3d58\s+#141c2e/);
assert.doesNotMatch(css, /#layerPaneBase::-webkit-scrollbar\s*\{[^}]*width:\s*8px/);
assert.match(css, /#tabLayers \.layer-main-pane:not\(\[hidden\]\)\s*\{[^}]*padding-right:\s*0/);
assert.match(css, /#layerPaneBase,\s*#layerPaneEnv\s*\{[^}]*overflow-y:\s*auto/);
assert.match(css, /\.layer-pane-note/);
assert.match(css, /\.tt16-group-name\s*\{[^}]*font-size:\s*10px/);
assert.match(css, /\.rp-dock\s*\{[^}]*max-height:\s*33\.333%/);
assert.match(css, /\.right-panel\s*\{[^}]*left:\s*var\(--edge\)/);
assert.match(css, /\.map-toolbar\s*\{[^}]*right:\s*var\(--edge\)/);
assert.match(css, /\.map-toolbar\s*\{[^}]*top:\s*var\(--edge\)/);
assert.match(css, /body\.right-collapsed \.axis-dock\s*\{[^}]*left:\s*max\(8px/);
assert.match(css, /body\.right-collapsed \.axis-dock\s*\{[^}]*top:\s*var\(--edge\)/);
assert.match(css, /body\.right-collapsed \.axis-dock\s*\{[^}]*gap:\s*6px/);
assert.doesNotMatch(css, /body\.right-collapsed \.axis-dock\s*\{[^}]*top:\s*50%/);
assert.match(css, /--float-top:\s*var\(--edge\)/);
assert.match(css, /--float-gap:\s*8px/);
assert.match(css, /\.cad-card\s*\{[^}]*top:\s*calc\(var\(--float-top\)/);
assert.match(css, /\.sketch-palette\s*\{[^}]*--sketch-col-w:\s*calc\(126px/);
assert.match(css, /\.sketch-palette\s*\{[^}]*--sk-h:\s*calc\(7 \* var\(--tb-btn\) \+ 6 \* 6px\)/, 'panel phác thảo cao đúng dãy 7 nút');
assert.match(css, /\.sketch-group\s*\{[^}]*repeat\(3,\s*minmax\(0,\s*1fr\)\)/);
assert.match(css, /#sketchPalette \[hidden\]\s*\{\s*display:\s*none\s*!important/);
assert.doesNotMatch(css, /^\.sketch-body\s*\{[^}]*overflow/m, 'desktop: panel phác thảo không cuộn');
assert.match(read('public/js/maplibre/toolbarWire.js'), /wireRightPanelCollapse/);
assert.match(read('public/js/maplibre/toolbarWire.js'), /btnCollapseRightPanel/);
assert.match(css, /\.axis-area-city\s*\{[^}]*#fef3c7/);
assert.doesNotMatch(read('public/js/basemap.js'), /waybackconfig\.json/);
assert.doesNotMatch(read('public/js/basemap.js'), /waybackRelease/);
const gp = read('public/js/generalPlanUi.js');
assert.match(gp, /Đến 2030/);
assert.match(gp, /Sau 2030/);
assert.match(gp, /export function pickUrbanFromMap/);
assert.match(gp, /export function clearUrbanMapPick/);
assert.match(gp, /function paintCityGeom/);
assert.match(gp, /if \(cityPlan\) \{\s*paintCityGeom\(id,\s*\{\s*name\s*\}\);/s);
assert.match(gp, /if \(city\) paintCityGeom\(u\.id/);
assert.match(read('public/js/viewFlow.js'), /pickUrbanFromMap\(u\)/);
assert.match(gp, /function isCityRow/);
assert.match(gp, /const num = `\$\{n\}\.`/);
assert.match(gp, /g\.rows\.map\(item => areaBtn\(item, \+\+n, period\)\)/);
assert.doesNotMatch(gp, /isCityRow\(item\) \? null : \+\+n/);
assert.doesNotMatch(gp, /const num = city \? '' :/);
assert.match(gp, /getViewMode\(\) === 'HT'/);
assert.match(css, /#adminTabs \.admin-tab\s*\{[^}]*min-width:\s*max-content/);
assert.match(read('.cursorrules'), /docs\/ui-spec\.md/);
assert.match(cn, /shortPlaceName/);
assert.match(cn, /Đơn vị hành chính/);
assert.match(cn, /Dân số \(ng\)/);
assert.match(cn, /DT \(km2\)/);
assert.match(cn, /data-dvhc-sort/);
assert.match(cn, /sortDvhcWards|dvhcSortKey/);
assert.match(cn, /Loại HT/);
assert.match(cn, /Loại 2030/);
assert.match(cn, /showUrbanPlanOnBase/);
assert.match(read('public/js/urbanAreaLayer.js'), /planOnBase/);
assert.match(cn, /const loai = htMode \? lvCell\(marks\.ht/);
assert.doesNotMatch(cn, /\$\{lvCell\(marks\.ht[\s\S]{0,40}\$\{lvCell\(marks\.plan/);
assert.match(cn, /clearWardHighlight\(\)/);
const release = cn.slice(cn.indexOf('function releaseAdminAnchor'), cn.indexOf('function showAxis'));
assert.match(release, /clearWardHighlight\(\)/);
assert.match(gp, /if \(htOn\)/);
assert.match(gp, /shortPlaceName/);
assert.doesNotMatch(gp, /\$\{htHtml\}/);
assert.match(css, /--info-left:\s*calc\(var\(--edge\) \+ var\(--right-w\) \+ var\(--float-gap\)\)/);
assert.match(css, /var\(--edge\) \+ var\(--tb-btn\) \+ 16px/);
assert.match(css, /body\.right-collapsed\s*\{\s*--info-left:\s*calc\(max\(8px,\s*env\(safe-area-inset-left\)\) \+ var\(--axis-dock-box\) \+ var\(--float-gap\)\)/);
assert.match(css, /\.map-title-text\s*\{[^}]*white-space:\s*nowrap/);
assert.match(css, /--top-card-w:\s*min\(420px/);
assert.match(css, /--quick-card-w:\s*min\(280px/);
assert.match(css, /--quick-h:\s*29px/);
assert.match(css, /\.quick-launch-cluster\s*\{[^}]*width:\s*var\(--quick-card-w\)/);
assert.match(css, /\.quick-launch-cluster\s*\{[^}]*left:\s*50%/);
assert.match(css, /\.quick-launch-cluster\s*\{[^}]*transform:\s*translateX\(-50%\)/);
assert.match(css, /\.quick-launch-input\s*\{[^}]*font-size:\s*10\.5px/);
const titleCss = css.slice(css.indexOf('/* Hộp tiêu đề căn giữa ngang'), css.indexOf('.map-title::before'));
assert.match(titleCss, /\.map-title\s*\{[^}]*width:\s*var\(--top-card-w\)/);
assert.match(titleCss, /\.map-title\s*\{[^}]*left:\s*50%/);
assert.match(titleCss, /\.map-title\s*\{[^}]*right:\s*auto/);
assert.match(titleCss, /\.map-title\s*\{[^}]*margin:\s*0/);
assert.match(titleCss, /\.map-title\s*\{[^}]*transform:\s*translateX\(-50%\)/);
assert.doesNotMatch(titleCss, /margin-left:\s*auto/);
const titlePin = css.slice(css.indexOf('body.right-collapsed .map-title,'), css.indexOf('/* Dưới thanh tìm nhanh'));
for (const flag of ['right-collapsed', 'bottom-collapsed']) {
  assert.match(titlePin, new RegExp(`body\\.${flag} \\.map-title`));
}
assert.match(titlePin, /left:\s*50%/);
assert.match(titlePin, /transform:\s*translateX\(-50%\)/);
assert.match(titlePin, /right:\s*auto/);
assert.match(titlePin, /width:\s*var\(--top-card-w\)/);
// Chia đôi: pill fit-content riêng — không kéo --top-card-w (tránh khoảng đen thừa).
assert.match(css, /body\.compare-on \.map-title\s*\{[^}]*width:\s*fit-content/);
assert.doesNotMatch(css, /bottom-collapsed[^{}]*\{[^}]*\.map-title[^}]*left:\s*(?!50%)/);
const titleJs = read('public/js/app.js');
const titleFn = titleJs.slice(titleJs.indexOf('const VIEW_TITLES'), titleJs.indexOf('async function loadTouchGroups'));
assert.match(titleFn, /BẢN ĐỒ QUY HOẠCH THÀNH PHỐ HUẾ/);
assert.match(titleFn, /VIEW_TITLES\[key\]/);
assert.doesNotMatch(titleFn, /VIEW_TITLES_SHORT|BẢN ĐỒ QUY HOẠCH TP HUẾ/);
assert.doesNotMatch(titleFn, /style\.(?:left|right|width|maxWidth|fontSize)/);
assert.doesNotMatch(titleFn, /setProperty\(['\"]--map-title-w|setProperty\(['\"]--map-title-left|setProperty\(['\"]--top-card-w/);
assert.doesNotMatch(titleFn, /observe\(document\.body/);
assert.match(css, /grid-template-columns:\s*minmax\(0, 1fr\) 10ch 8ch 3\.4ch/);
assert.match(css, /\.axis-area\.axis-dvhc \.axis-area-pop[\s\S]*?text-align:\s*right/);
assert.match(css, /\.axis-area-head\.axis-dvhc \.axis-sort\.axis-area-pop[\s\S]*?text-align:\s*right/);
assert.match(css, /\.axis-area-head \.axis-sort\.is-on|axis-sort\[aria-pressed="true"\]/);
assert.match(css, /accent-orange/);
assert.doesNotMatch(css, /3\.2ch 6\.6ch/);
assert.match(html, /title="Hiện trạng \(QĐ 614\)"/);
assert.match(html, /title="Quy hoạch \(QĐ 756\)"/);
assert.match(html, /data-layer-decision="do-thi-hien-trang"[^>]*data-label="QĐ 614"/);
assert.match(html, /data-layer-decision="do-thi-quy-hoach"[^>]*data-label="QĐ 756"/);
assert.match(html, /data-axis-doc="\/gcs\/docs\/836-QD-BXD\.pdf"[^>]*data-label="QĐ 836"/);
assert.match(html, /ua-legend-doc[\s\S]*?Quyết định 836\/QĐ-BXD điều chỉnh QH tổng thể hệ thống đô thị &amp; nông thôn[\s\S]*?data-axis-doc="\/gcs\/docs\/836-QD-BXD\.pdf"/);
assert.match(html, /data-axis-doc="\/gcs\/docs\/836-QD-BXD\.pdf"[^>]*data-doc-filename="836-QD-BXD\.pdf"/);
assert.equal((html.match(/data-axis-doc="\/gcs\/docs\/836-QD-BXD\.pdf"/g) || []).length, 2);
const layerDecisionsJs = read('public/js/layerDecisions.js');
assert.match(layerDecisionsJs, /\/gcs\/docs\/614-QD-UBND\.pdf/);
assert.match(layerDecisionsJs, /bytes: 710578/);
assert.match(layerDecisionsJs, /\/gcs\/docs\/756-QD-UBND\.pdf/);
assert.match(layerDecisionsJs, /bytes: 795367/);
assert.match(layerDecisionsJs, /decisionFor\(id\)/);
assert.match(layerDecisionsJs, /fromApi\.kind === 'pdf'/);
assert.match(layerDecisionsJs, /data-axis-doc/);
assert.match(layerDecisionsJs, /openInlinePdf/);
assert.doesNotMatch(layerDecisionsJs, /data-layer-decision=["']836/);
assert.doesNotMatch(read('public/_headers'), /\/docs\/614-QD-UBND\.pdf/);
assert.equal(fs.existsSync(new URL('public/docs/614-QD-UBND.pdf', root)), false);
assert.equal(fs.existsSync(new URL('public/docs/756-QD-UBND.pdf', root)), false);
assert.equal((html.match(/data-dossier-layer-host="qhc-2045"/g) || []).length, 2);
assert.match(read('public/js/dossierAttach.js'), /Quy định quản lý/);
assert.match(read('public/js/dossierAttach.js'), /Thuyết minh/);
assert.match(read('public/js/layerDecisions.js'), /data-dossier-layer-host/);
assert.match(read('public/js/layerDecisions.js'), /export function openLayerPick/);
assert.match(read('public/js/layerDecisions.js'), /export function layerIdOfName/);
assert.match(read('public/js/projectLayer.js'), /data-dossier-menu/);
assert.match(read('public/js/projectLayer.js'), /data-dossier-tenqh/);
assert.match(read('public/js/projectLayer.js'), /openLayerPick/);
assert.match(read('public/js/projectLayer.js'), /layerIdOfName/);
assert.match(read('public/js/projectLayer.js'), /data-dossier-layer-host/);
assert.match(read('public/js/projectLayer.js'), /paintLayerDecisions/);
assert.match(read('public/js/decisionViewer.js'), /function writeBody/);
assert.match(read('api/gee.js'), /function resolveProjectTarget/);
assert.match(read('api/gee.js'), /Thiếu tên đồ án hoặc mã lớp bản đồ/);
// Hai host QHC (1/25.000 + 1/10.000) cùng khóa; QHPK/QHCT gắn theo tenQH đồ án nhập.
assert.match(read('public/js/layerDecisions.js'), /'qhc-2045'/);
assert.match(read('public/js/qhc2045Layer.js'), /openLayerPick\('qhc-2045'/);
assert.match(read('public/js/mapEngine.js'), /body: \{ tenQH: name, docRole: role/);
assert.match(layerDecisionsJs, /\/gcs\/docs\/108-QD-TTg\.pdf/);
assert.match(layerDecisionsJs, /bytes: 3401128/);
assert.equal(fs.existsSync(new URL('public/docs/108-QD-TTg.pdf', root)), false);
assert.match(read('public/js/decisionViewer.js'), /d\.kind === 'pdf'/);
assert.match(read('public/css/style.css'), /\.decision-view\s*\{[^}]*width:\s*min\(210mm/);
assert.doesNotMatch(read('public/css/style.css'), /\.decision-view\s*\{[^}]*left:\s*50%/);
assert.match(read('public/css/style.css'), /\.decision-pdf\s*\{/);
assert.match(read('public/js/decisionViewer.js'), /paintPdf/);
assert.match(read('public/js/decisionViewer.js'), /data-decision-frame/);
assert.match(read('public/js/decisionViewer.js'), /createObjectURL/);
assert.doesNotMatch(read('public/js/decisionViewer.js'), /pdf\.js|pdfjsLib|PDFJS_VER/);
assert.match(read('public/js/decisionViewer.js'), /data-decision-pdf/);
assert.match(read('public/js/decisionViewer.js'), /từ chối link phải mở tab mới/);
assert.match(read('public/js/decisionViewer.js'), /pickFile\(t\)/);
assert.match(read('public/js/decisionViewer.js'), /data-propose-slots/);
assert.match(read('public/js/decisionViewer.js'), /data-propose-pick/);
assert.match(read('public/js/decisionViewer.js'), /pickPropose\(/);
assert.match(read('public/js/decisionViewer.js'), /bindProposeDrop/);
assert.doesNotMatch(read('public/js/decisionViewer.js'), /data-propose-filein/);
assert.doesNotMatch(read('public/js/decisionViewer.js'), /input\.hidden\s*=\s*true/);
assert.match(read('public/css/style.css'), /\.decision-file-input[\s\S]{0,180}pointer-events:\s*none/);
assert.match(read('public/css/style.css'), /\.decision-view\.is-drop/);
assert.match(read('public/js/decisionViewer.js'), /id: 'quy-dinh'/);
assert.match(read('public/js/decisionViewer.js'), /id: 'thuyet-minh'/);
assert.match(read('public/js/decisionViewer.js'), /Cần đăng nhập quản trị để gắn PDF/);
assert.match(read('public/js/decisionViewer.js'), /data-decision-resize/);
assert.match(read('public/js/decisionViewer.js'), /data-decision-expand/);
assert.match(read('public/js/decisionViewer.js'), /qhhue_decision_pane_w/);
assert.match(read('public/js/decisionViewer.js'), /notifyMapLayout/);
assert.match(read('public/css/style.css'), /\.decision-resize-handle/);
assert.match(read('public/css/style.css'), /\.decision-view\.is-expanded/);
assert.match(read('services/projectStore.js'), /Chỉ chấp nhận link xem trực tiếp được hoặc file PDF/);
assert.doesNotMatch(read('public/_headers'), /\/docs\/108-QD-TTg\.pdf/);
assert.match(read('public/.assetsignore'), /\*\*\/\*\.pdf/);
assert.match(read('public/js/dvhcStats.js'), /export function shortPlaceName/);
assert.match(read('public/js/facetStore.js'), /A\. Hệ thống đô thị, nông thôn/);
assert.match(html, /Phát triển<br>đô thị|Phát triển<\/?br\s*\/?>đô thị/);
assert.match(html, /Hệ thống<br>quy hoạch/);
assert.match(html, /Quản lý<br>kiến trúc/);
assert.match(html, /Dự án<br>đầu tư/);
assert.match(read('docs/ui-spec.md'), /A\. Hệ thống đô thị, nông thôn/);
assert.match(read('docs/ui-spec.md'), /nhãn ngắn hai hàng/);
assert.doesNotMatch(html, /Quản lý theo đơn vị hành chính/);
assert.match(html, /data-admin-tab="dvhc"[^>]*>Đơn vị hành chính</);
assert.match(html, /data-admin-tab="dothi"[^>]*>Hệ thống đô thị</);
assert.doesNotMatch(html, /Hành chính \(40\)|Đô thị \(25\)/);
assert.doesNotMatch(html, /id="adminTabSelect"[\s\S]*value="chamdiem"/);
assert.match(read('public/js/chuyenNganh.js'), /setAdminScoreOn|btnAdminChamDiem/);
assert.match(read('public/js/chamDiemUi.js'), /export function setChamDiemOpen/);
assert.match(read('public/js/chuyenNganh.js'), /export function consumeDvhcMapClick/);
assert.match(read('public/js/chuyenNganh.js'), /dvhc-browse/);
assert.match(read('public/js/chuyenNganh.js'), /dothi-browse/);
assert.match(read('public/js/chuyenNganh.js'), /export function isDothiBrowse/);
assert.match(read('public/js/app.js'), /consumeDvhcMapClick/);
assert.match(read('public/js/app.js'), /consumeDothiMapClick/);
assert.match(read('public/js/viewFlow.js'), /export async function consumeDothiMapClick/);
assert.match(read('public/js/viewFlow.js'), /browseState\(\)\.axis === 'quyhoach'/);
assert.match(read('public/js/viewFlow.js'), /browseState\(\)\.axis === 'hanhchinh'/);
assert.match(read('public/js/urbanAreaLayer.js'), /export const urbanStatusAt/);
assert.doesNotMatch(read('public/js/urbanAreaLayer.js'), /Đơn vị hành chính nông thôn/);
assert.match(read('docs/ui-spec.md'), /chỉ chọn đúng xã\/phường/);
assert.match(read('docs/ui-spec.md'), /chỉ chọn theo ranh đô thị/);
assert.match(read('docs/ui-spec.md'), /chỉ chọn đồ án \/ lô quy hoạch/);
assert.doesNotMatch(html, /btnExpandRightPanel|rp-expand-btn/);
assert.match(html, /id="axisDock"/);
assert.match(html, /id="btnCollapseRightPanel"/);
assert.match(html, /id="btnExpandBottomPanel"/);
assert.match(cn, /showAxis\(tab\.dataset\.axisDock, \{ openPanel: true \}\)/);
assert.doesNotMatch(read('public/js/app.js'), /btnExpandRightPanel/);
assert.doesNotMatch(css, /#btnExpandBottomPanel[\s\S]{0,320}width:\s*72px/);
assert.match(css, /#btnExpandBottomPanel \{[\s\S]{0,220}width:\s*var\(--tb-btn\)/);
assert.match(css, /#btnExpandBottomPanel \{[\s\S]{0,180}right:\s*12px/);
assert.match(read('docs/ui-spec.md'), /không có nút «>>»/);
assert.match(read('docs/ui-spec.md'), /cùng bề rộng và cùng mép phải/);
assert.equal(shortPlaceName('Thành phố Huế'), 'Thành phố Huế');
assert.equal(shortPlaceName('Phường Thuận An'), 'P. Thuận An');
assert.equal(shortPlaceName('Xã A Lưới 1'), 'X. A Lưới 1');
assert.equal(shortPlaceName('Đô thị Huế'), 'Đô thị Huế');
assert.equal(shortPlaceName('Khu vực đô thị A'), 'Khu vực đô thị A');

const spec = read('docs/ui-spec.md');
assert.match(spec, /## Phác thảo/);
assert.match(spec, /Một lớp phủ phiên duy nhất|trục 7 tạm/);
assert.match(spec, /## Đo khoảng cách và diện tích/);
assert.match(spec, /Điều chỉnh/);
assert.match(spec, /Xóa đỉnh/);
assert.match(spec, /Phím Delete xóa mọi hình đang chọn/);
assert.match(spec, /giữ Shift để thêm hoặc bỏ hình/);
assert.match(spec, /Phím Delete xóa phép đo đang chọn/);
assert.doesNotMatch(spec, /Xóa phép đo|Xóa kết quả đo/);
assert.match(spec, /Esc hủy/);

const handles = read('public/js/vertexHandles.js');
assert.match(handles, /dragging\.disable\(\)/);
assert.match(handles, /insertMidpoint/);
assert.match(handles, /dragVertex/);
assert.match(handles, /Xóa đỉnh/);
assert.match(handles, /Xong/);
assert.match(handles, /}, 1500\)/);
assert.equal((handles.match(/dragging\.disable\(\)/g) || []).length, 1);

const sketch = read('public/js/sketchLayer.js');
assert.match(sketch, /selectShape\(fg/);
assert.match(sketch, /isShiftClick/);
assert.match(sketch, /pickedItems/);
assert.match(sketch, /removePicked/);
assert.match(sketch, /Điều chỉnh/);
assert.match(sketch, /Xong/);
assert.match(sketch, /function polygonRing/);
assert.match(sketch, /Xem phân tích quy hoạch/);
assert.match(sketch, /openMeasurePlan\(ring/);
assert.doesNotMatch(sketch, /from '\.\/planClip\.js'|clipPriority\(/);
assert.match(read('public/js/planLandStats.js'), /clipPriority/);
assert.match(read('public/js/cadastreLayer.js'), /export function openMeasurePlan/);
assert.match(read('docs/ui-spec.md'), /Xem phân tích quy hoạch/);
assert.match(sketch, /createVertexHandles/);
// Một lớp phủ phiên: mount lên cả map HT và planMap, không gắn một sketchHost cố định theo lúc vẽ.
assert.match(sketch, /function sketchMaps\(\)/);
assert.match(sketch, /function mountShape\(/);
assert.match(sketch, /item\.views\.set\(m, fg\)/);
assert.match(sketch, /relocateLiveEdit/);
assert.doesNotMatch(sketch, /Mỗi hình gắn với bản đồ lúc vẽ/);
// Menu «Xóa đỉnh» nằm ở vertexHandles / sketchEdit; sketchLayer chỉ mở phiên chỉnh.
assert.match(handles, /Xóa đỉnh/);
assert.match(sketch, /createInvestFromSketch|saveSketchAsInvest|dangnghien|Đang nghiên cứu/);
assert.doesNotMatch(sketch, /dragging\.disable\(\)/);
assert.match(sketch, /cancelAdjust\(\)/);
assert.match(sketch, /consumeSketchMapClick/);
assert.match(sketch, /createSketchEditSession/);
assert.match(sketch, /e\.key !== 'Delete'/);
assert.match(sketch, /removePicked\(\)/);
assert.match(sketch, /deleteSelectedMeasure/);
assert.match(sketch, /e\.key === 'Backspace' && pts\.length/);
assert.match(read('public/js/mapContext.js'), /sketch-handle/);
assert.match(read('public/js/app.js'), /consumeSketchMapClick\(e\)/);

const measureJs = read('public/js/mapEngine.js');
assert.match(measureJs, /createVertexHandles/);
assert.match(measureJs, /createSketchEditSession/);
assert.doesNotMatch(measureJs, /dragging\.disable\(\)/);
assert.doesNotMatch(measureJs, /function moveVertex|function insertVertex|function segmentMidpoints/);
assert.match(measureJs, /Điều chỉnh/);
assert.doesNotMatch(measureJs, /Xóa phép đo/);
assert.match(measureJs, /export function deleteSelectedMeasure/);
assert.match(measureJs, /Xong/);
assert.match(measureJs, /cancelMeasureEdit/);
assert.match(measureJs, /finishMeasureEdit/);
assert.match(measureJs, /consumeMeasureMapClick/);
assert.match(measureJs, /appendMeasurePoint/);
assert.doesNotMatch(measureJs, /finishAreaByInterior/);
assert.match(measureJs, /disarmMeasureTool/);
assert.match(measureJs, /measureResults = \[\]/);
assert.match(measureJs, /Đường đo cần ít nhất 2 đỉnh/);
assert.match(measureJs, /Vùng đo cần ít nhất 3 đỉnh/);
assert.match(measureJs, /item\.type === 'area' \? 'polygon' : 'polyline'/);
assert.match(read('docs/ui-spec.md'), /đa giác lõm|MEASURE_CLOSE_PX/);
assert.match(read('public/js/app.js'), /consumeMeasureMapClick\(e\)/);
const ctxNow = read('public/js/mapContext.js');
const onContext = ctxNow.slice(ctxNow.indexOf('function onContext'), ctxNow.indexOf('function bindLongPress'));
assert.match(onContext, /_measureHandled/);
assert.doesNotMatch(onContext, /activeMeasureType/);
assert.doesNotMatch(ctxNow, /Xóa kết quả đo|Xóa phép đo/);
assert.match(read('public/index.html'), /id="btnMeasureDist"[^>]*Điều chỉnh/);
assert.match(read('public/index.html'), /id="btnMeasureArea"[^>]*Điều chỉnh/);
assert.match(read('public/index.html'), /id="btnMeasurePick"/);
assert.match(read('public/index.html'), /id="measureChooser"[\s\S]*Đo diện tích/);
const phoneMenus = read('public/js/app.js');
assert.match(phoneMenus, /initPhoneToolMenus/);
assert.match(phoneMenus, /r\.left - menu\.offsetWidth/);
assert.doesNotMatch(phoneMenus.slice(phoneMenus.indexOf('initPhoneToolMenus'), phoneMenus.indexOf('btnMeasureProfile')), /r\.right \+ 6/);
assert.match(measureJs, /measure-mode/);
assert.match(read('public/js/sketchLayer.js'), /measureBlocksSketch/);
assert.match(read('public/js/sketchLayer.js'), /draftingSketch|sketch-hit-area|sketchStrokeWeight|strokeWeight/);
assert.match(read('public/js/sketchLayer.js'), /forwardSketchDraw|handleSketchClick/);
assert.match(read('public/js/sketchLayer.js'), /cloneSelectionToSketch|btnSketchClone|resolveSketchCloneSources/);
assert.match(read('public/js/sketchLayer.js'), /textMapLock|mapLock|refreshMapLockedTexts|heightM/);
assert.match(html, /id="sketchTextMapLock"/);
{
  const group = (id) => html.slice(html.indexOf('id="' + id + '"')).split('<span class="sketch-group-label"')[1].split('sketch-group')[0];
  const count = (id) => (group(id).split('<!-- Giá trị')[0].match(/class="sketch-btn"/g) || []).length;
  assert.deepEqual(['sketchSystemRow', 'sketchDrawRow', 'sketchTextRow'].map(count), [6, 15, 9], 'panel phác thảo chia 6 - 15 - 9');
  assert.match(group('sketchDrawRow'), /data-tool="spline"[\s\S]*data-tool="circle"[\s\S]*id="btnSketchClone"[\s\S]*id="btnSketchColor"[\s\S]*data-weight="5"[\s\S]*data-opacity="1"/);
  assert.match(group('sketchTextRow'), /data-tool="text"[\s\S]*id="btnSketchTextColor"[\s\S]*data-text-style="bold"[\s\S]*data-text-style="underline"[\s\S]*id="btnSketchTelex"[\s\S]*id="btnSketchTextLock"/);
  assert.doesNotMatch(html, /id="btnSketchClose"/, 'tắt panel bằng nút Phác thảo');
}
assert.match(html, /id="sketchColorPop"[\s\S]*data-color="#f43f5e"[\s\S]*data-color="#0f172a"/);
assert.match(html, /id="sketchStrokeWeight"/);
assert.doesNotMatch(html, /sketch-rail/);
assert.match(read('public/css/style.css'), /\.sketch-fly\s*\{[^}]*position:\s*absolute/);
assert.ok(html.indexOf('id="sketchCoordDialog"') > html.indexOf('id="sketchPalette"')
  && html.indexOf('id="sketchCoordDialog"') < html.indexOf('id="sketchColorPop"'), 'khung Nhập tọa độ nằm trong panel phác thảo');
assert.match(css, /\.sc-panel\s*\{[^}]*height:\s*var\(--sk-h\)/, 'khung Nhập tọa độ cao bằng panel phác thảo');
assert.doesNotMatch(css, /\.sc-dialog/, 'không còn hộp tọa độ phủ màn hình');
assert.match(read('public/css/style.css'), /\.sketch-palette\s*\{[^}]*overflow:\s*visible/);
assert.match(read('public/css/style.css'), /\.sketch-pop-colors\s*\{\s*grid-template-columns:\s*repeat\(7,/);
assert.doesNotMatch(read('public/js/sketchLayer.js'), /picked \? '#38bdf8'/);
assert.match(read('public/js/sketchLayer.js'), /color: '#ffffff'/);
assert.match(read('public/css/style.css'), /path\.sketch-shape\.sketch-picked/);
assert.match(read('docs/ui-spec.md'), /viền sáng nhẹ|không tô nét xanh dày/);
assert.match(read('docs/ui-spec.md'), /Lưới 3 cột × 10 hàng/);
assert.match(read('public/css/style.css'), /\.sketch-group\s*\{\s*grid-template-columns:\s*repeat\(6,\s*34px\)/);
assert.doesNotMatch(read('public/css/style.css'), /sketch-rail|\.sketch-end\s*\{\s*margin-left:\s*auto/);
assert.match(read('docs/ui-spec.md'), /\*\*Hệ thống\*\* 6[\s\S]*\*\*Vẽ hình\*\* 15[\s\S]*\*\*Ghi chữ\*\* 9/);
assert.match(read('docs/ui-spec.md'), /cột dọc hẹp/);
assert.match(read('public/js/sketchPalette.js'), /btnOverview/);
assert.match(read('public/js/sketchLayer.js'), /placeSketchPalette\(\)/);
assert.match(read('public/js/maplibre/toolbarWire.js'), /placeSketchPalette\(\)/);
assert.match(read('public/js/sketchPalette.js'), /sketchRect\.bottom\s*-\s*topRect\.top/);
assert.match(read('public/js/sketchLayer.js'), /HISTORY_MAX\s*=\s*20/);
assert.match(read('public/js/sketchLayer.js'), /function sketchUndo|function sketchRedo|recordHistory/);
assert.match(read('public/js/sketchLayer.js'), /textBold|textItalic|textUnderline/);
assert.match(read('public/js/mapEngine.js'), /DRAW_TOOL_Z = 690|DRAW_MARK_PANE|ensureDrawMarkPane/);
assert.match(read('public/js/mapEngine.js'), /DRAW_TIP_Z|ensureDrawOverlayPanes|tooltipPane/);
assert.match(read('public/js/mapEngine.js'), /getSketchCloneSources|setSketchCloneSources/);
assert.match(read('docs/ui-spec.md'), /tooltipPane|handleSketchClick/);
assert.match(read('public/js/cadastreLayer.js'), /openParcelSketchSource/);
assert.match(read('public/js/projectLayer.js'), /focusedProjectSketchSource/);
assert.match(read('public/js/mapContext.js'), /sketch-clone|cloneSelectionToSketch/);
assert.match(html, /id="sketchStrokeWeight"/);
assert.match(html, /id="btnSketchClone"/);
assert.match(read('public/css/style.css'), /measure-mode path\.sketch-hit/);
assert.match(read('public/css/style.css'), /detail-locked[\s\S]*drawToolPane-pane[\s\S]*sketch-hit/);
assert.match(read('public/css/style.css'), /detail-locked[\s\S]*marker-pane > \.sketch-text/);
assert.match(read('public/css/style.css'), /detail-locked[\s\S]*drawMarkPane-pane > \.sketch-text/);
assert.match(read('public/css/style.css'), /path\.sketch-hit-area/);
assert.match(read('docs/ui-spec.md'), /detail-locked/);
// MapLibre phác thảo: chữ + chọn/xóa (CB-132)
assert.match(read('public/js/maplibre/tools/constants.js'), /sketch-text/);
assert.match(read('public/js/maplibre/tools/index.js'), /createTextOverlay|deleteSelected|setSessionActive/);
assert.match(read('public/js/maplibre/tools/sketchModel.js'), /makeTextItem|createHistory/);
assert.match(read('public/js/maplibre/toolbarWire.js'), /text:\s*'sketch-text'/);
assert.match(read('public/css/style.css'), /maplibre-sketch-texts|maplibre-sketch-text/);

const linePts = [
  { lat: 16.46, lng: 107.58 },
  { lat: 16.47, lng: 107.59 }
];
const line = createSketchEditSession(linePts, 'line');
line.select();
assert.equal(line.isSelected(), true);
const menu = line.openMenu();
assert.ok(menu.includes('Điều chỉnh'), 'menu có Điều chỉnh');
assert.ok(menu.includes('Xóa hình này'));
line.startAdjust();
assert.ok(line.isEditing());
assert.deepEqual(line.vertexMenu(), ['Xóa đỉnh', 'Xong']);
assert.equal(line.deleteVertex(0).removed, false, 'đường giữ ít nhất 2 đỉnh');
assert.equal(minVertices('line'), 2);
assert.equal(line.workingPts().length, 2);
const dragged = line.dragVertex(1, { lat: 16.5, lng: 107.62 });
assert.equal(dragged[1].lat, 16.5);
assert.equal(dragged[1].lng, 107.62);
assert.notEqual(dragged[1].lat, linePts[1].lat);
const restored = line.cancel();
assert.equal(line.isEditing(), false);
assert.equal(restored[1].lat, linePts[1].lat, 'Esc trả lại vĩ độ');
assert.equal(restored[1].lng, linePts[1].lng, 'Esc trả lại kinh độ');
assert.equal(line.savedPts()[1].lat, linePts[1].lat);

const polyPts = [
  { lat: 16.45, lng: 107.55 },
  { lat: 16.46, lng: 107.55 },
  { lat: 16.46, lng: 107.56 }
];
const poly = createSketchEditSession(polyPts, 'polygon');
poly.select();
assert.ok(poly.openMenu().includes('Điều chỉnh'));
poly.startAdjust();
assert.equal(minVertices('polygon'), 3);
assert.equal(poly.deleteVertex(1).removed, false, 'đa giác giữ ít nhất 3 đỉnh');
const mids = poly.midpoints();
assert.equal(mids.length, 3);
poly.insertMidpoint(mids[0].insertAt, mids[0].at);
assert.equal(poly.workingPts().length, 4);
poly.dragVertex(mids[0].insertAt, { lat: 16.455, lng: 107.552 });
assert.equal(poly.workingPts()[mids[0].insertAt].lat, 16.455);
assert.equal(poly.deleteVertex(mids[0].insertAt).removed, true);
assert.equal(poly.workingPts().length, 3);
const kept = poly.finish();
assert.equal(kept.length, 3);
assert.equal(poly.isEditing(), false);
assert.deepEqual(poly.savedPts(), kept);
poly.startAdjust();
poly.dragVertex(0, { lat: 10, lng: 20 });
assert.equal(poly.workingPts()[0].lat, 10);
assert.deepEqual(poly.cancel(), kept);

const distPts = [
  { lat: 16.47, lng: 107.58 },
  { lat: 16.48, lng: 107.60 }
];
const dist = createSketchEditSession(distPts, 'polyline');
dist.select();
assert.ok(dist.openMenu().includes('Điều chỉnh'));
dist.startAdjust();
assert.equal(minVertices('polyline'), 2);
assert.equal(dist.deleteVertex(0).removed, false, 'đo khoảng cách giữ ít nhất 2 đỉnh');
assert.equal(dist.midpoints().length, 1);
dist.insertMidpoint(1, dist.midpoints()[0].at);
assert.equal(dist.workingPts().length, 3);
dist.dragVertex(1, { lat: 16.475, lng: 107.59 });
assert.equal(dist.workingPts()[1].lat, 16.475);
assert.deepEqual(dist.cancel(), distPts, 'Esc trả lại đường đo');
dist.startAdjust();
dist.dragVertex(0, { lat: 16.5, lng: 107.7 });
assert.equal(dist.finish()[0].lat, 16.5);
assert.equal(dist.isEditing(), false);

assert.match(social, /id="xahoiPicks"/);
assert.match(social, /id="xahoiList"/);
assert.match(social, /id="xahoiLayerSource"/);
assert.doesNotMatch(social, /id="xahoiTabs"|data-xh-tab=/);
assert.doesNotMatch(social, /id="xahoiRadiusOverlay"|id="funeralRow"/);
assert.doesNotMatch(social, /Cột đèn|Cấp điện|Giao thông|pointCatalog/);
assert.match(social, /id="chk_c1"/);
assert.match(social, /id="chk_c2"/);
assert.match(social, /id="chk_c11"/);
assert.match(social, /id="chk_c12"/);
assert.match(social, /id="chk_nt_grave"/);
assert.match(social, /id="chk_nt_funeral"/);
assert.match(social, /id="chk_c9"/);
assert.doesNotMatch(social, /id="xahoiHeat"|id="chk_heat"/);
const legendXh = innerById(html, 'legendXh');
assert.match(legendXh, /id="legendXhRows"/);
assert.match(legendXh, /id="isoRadiusField"/);
assert.match(legendXh, /id="inputIsoRadius"/);
assert.match(legendXh, /Giả lập bán kính chung/);
assert.match(legendXh, /id="xahoiHeat"/);
assert.match(legendXh, /id="chk_heat"/);
assert.match(legendXh, /Bản đồ nhiệt mức độ đáp ứng hạ tầng/);
assert.match(legendXh, /id="heatLegend"/);
assert.ok(legendXh.indexOf('id="isoRadiusField"') < legendXh.indexOf('id="xahoiHeat"'), 'bán kính đứng trên bản đồ nhiệt');
assert.match(read('public/js/legendPanel.js'), /Trạng thái điểm:.*Đã phê duyệt.*Chưa phê duyệt/s);
assert.equal((html.match(/id="chk_heat"/g) || []).length, 1);
assert.doesNotMatch(base, /id="chk_heat"/);
assert.match(read('public/js/legendPanel.js'), /data-buffer/);
assert.match(read('public/js/xahoiList.js'), /SOCIAL_TYPES|data-xh-level/);
assert.match(read('public/js/xahoiList.js'), /project-row xh-item/);
assert.match(read('docs/ui-spec.md'), /đánh số thứ tự/);
assert.doesNotMatch(html, /id="pointCatalog"/);
const shellV = /export const SHELL_V = '([^']+)'/.exec(read('public/js/gbaVersion.js'))[1];
assert.ok(shellV, "SHELL_V");
assert.match(html, new RegExp(`css/style\\.css\\?v=${shellV}`));
assert.match(html, new RegExp(`js/app\\.js\\?v=${shellV}`));
assert.match(html, /id="machineLoad"/);
assert.match(html, /class="machine-load"/);
assert.match(css, /\.machine-load\s*\{/);
assert.match(css, /\.machine-load\[hidden\]/);
assert.match(read('public/js/app.js'), /initMachineLoad/);
assert.match(read('docs/ui-spec.md'), /#machineLoad/);
{
  const { heapLoad, loadLabel, FULL_PCT } = await import('../public/js/machineLoad.js');
  assert.equal(heapLoad(null), null);
  assert.equal(heapLoad({ usedJSHeapSize: 50, jsHeapSizeLimit: 0 }), null);
  const mid = heapLoad({ usedJSHeapSize: 50 * 1048576, jsHeapSizeLimit: 100 * 1048576 });
  assert.equal(mid.pct, 50);
  assert.equal(loadLabel(50), 'Bộ nhớ trang 50%');
  assert.equal(FULL_PCT, 85);
  assert.match(loadLabel(90), /tắt bớt tab hoặc ứng dụng khác/);
}
assert.equal(HTKT_GROUPS.length, 8);
assert.equal(HTKT_GROUPS[7].id, 'tong-hop-duong-ong');
assert.equal(HTKT_GROUPS[7].label, 'Tổng hợp đường ống');
assert.deepEqual(SNAP_TOLERANCE_M, { QHCT: 0.5, QHPK: 1, QHC10: 10, QHC25: 100 });
assert.equal(SYNTH_LABEL, 'dữ liệu tự tổng hợp');
assert.equal(QHPK_HOOK_ID, 'qhpk-htkt');
assert.equal(withinSnap(0.5, 'QHCT'), true);
assert.equal(withinSnap(0.51, 'QHCT'), false);
assert.equal(withinSnap(100, 'QHC25'), true);
assert.equal(withinSnap(101, 'QHC25'), false);
assert.equal(isCotDenLayer({ name: 'Cột đèn chiếu sáng', file: 'cot-den.geojson' }), true);
assert.equal(isCotDenLayer({ name: 'Mạng lưới điện chiếu sáng', file: 'mang-luoi-dien-chieu-sang.geojson' }), false);
assert.equal(isPipeLine({ sector: 'cap-nuoc', geomType: 'LineString', name: 'Mạng cấp nước', file: 'mang.geojson' }), true);
assert.equal(isPipeLine({ sector: 'cap-dien', geomType: 'LineString', name: 'Cột đèn chiếu sáng(dạng đường)', file: 'cot-den.geojson' }), false);
assert.equal(isPipeLine({ sector: 'giao-thong', geomType: 'LineString', name: 'Mặt đường', file: 'mat-duong.geojson' }), false);
assert.equal(isHydrantLayer({ sector: 'cap-nuoc', name: 'Họng cứu hỏa', file: 'hong.geojson' }), true);
assert.equal(isHydrantLayer({ sector: 'chat-thai-ran-nghia-trang', name: 'Họng cứu hỏa', file: 'hong.geojson' }), false);
const hydrantTags = layerTags({ sector: 'cap-nuoc', geomType: 'Point', name: 'Họng cứu hỏa', file: 'hong.geojson', scheme: 'a', level: 'QHCT', kind: 'quy-hoach' });
assert.ok(hydrantTags.includes('hong-cuu-hoa'));
assert.ok(hydrantTags.includes('nhom:cap-nuoc'));
assert.deepEqual(qhpkLayersFromHook({ layers: [] }), []);
assert.equal(qhpkLayersFromHook({ layers: [{ level: 'QHPK', name: 'Tuyến', file: 't.geojson' }] }).length, 1);

setPlanRadii([]);
assert.equal(planRadiusM([], { scheme: 'a', sector: 'cap-nuoc', file: 'mang.geojson' }), null);
assert.equal(formatRadius(null), '—');
const filled = [{ maDoAn: 'a', nhom: 'cap-nuoc', subtype: 'mang', banKinh: '12,5' }];
setPlanRadii(filled);
assert.equal(planRadiusM(filled, { scheme: 'a', sector: 'cap-nuoc', file: 'mang.geojson' }), 12.5);
setPlanRadii([]);

const radii = JSON.parse(read('public/data/htkt/ban-kinh-quy-hoach.json'));
assert.equal(radii.tab, 'BanKinhQuyHoach');
assert.deepEqual(radii.rows, []);
assert.match(read('docs/templates/ban-kinh-quy-hoach.csv'), /^Ma_DoAn,Ten_DoAn,Cap,Nhom_HTKT,Subtype,Ten_Lop,BanKinh_m,Nguon,GhiChu/);
assert.match(read('docs/ban-kinh-quy-hoach.md'), /BanKinhQuyHoach/);
assert.match(read('public/js/chuyenNganh.js'), /capacityPanelHtml/);
assert.match(read('public/js/entryFlows.js'), /gateHosoCapacity/);
assert.match(read('public/js/entryFlows.js'), /fillHoSchemes/);
assert.match(read('public/js/entryFlows.js'), /id="hoSchemeSearch"/);
assert.match(read('public/js/entryFlows.js'), /schemePickOptions|refreshSchemeOpts/);
assert.match(read('public/js/entryFlows.js'), /drawSlotsHtml|data-ho-slot/);
assert.match(read('public/js/entryFlows.js'), /paintAdminTools|syncQuyHoachPanels/);
assert.match(read('public/js/catalogTableCore.js'), /export function schemePickOptions/);
assert.match(html, /id="adjImportBox"/);
assert.match(html, /Công cụ Admin|Batch TT16/);
assert.doesNotMatch(html, /name="bulkKind"/);
assert.doesNotMatch(html, /Nhập hàng loạt và quản trị/);
assert.match(read('docs/ui-spec.md'), /schemePickOptions|sổ tay ∪ GIS/);
assert.match(read('docs/ui-spec.md'), /Công cụ Admin|Batch TT16|stageOrPublish|entry-architecture/);
assert.match(read('docs/entry-architecture.md'), /Ma trận cửa/);
assert.match(read('docs/entry-architecture.md'), /#hoSoBox/);
assert.match(read('docs/entry-architecture.md'), /#adjImportBox/);
assert.match(read('docs/entry-architecture.md'), /importCadBatch/);
assert.match(read('docs/entry-architecture.md'), /stageOrPublish/);
assert.match(read('docs/entry-architecture.md'), /PR2\+|funnel P|submitInfraPoint/);
assert.match(read('public/js/schemeIngest.js'), /ingestSchemeFile|ingestKhFile/);
assert.match(read('public/js/stampUi.js'), /stampPendingBoxHtml|cad-stamp-table|cad-stamp-plus|Cần ghép thủ công/);
assert.match(read('public/js/stampUi.js'), /data-stamp-why|data-stamp-plus|cad-stamp-why|cad-stamp-ok|data-stamp-ok/);
assert.match(read('public/js/stampUi.js'), /stampHatchCompareHtml|Diện tích tem:|Diện tích hatch:|Đánh giá: khớp/);
assert.match(read('public/js/entryFlows.js'), /stampHatchCompareHtml|cad-stamp-cmp/);
assert.match(css, /\.cad-stamp-cmp|\.cad-stamp-verdict/);
assert.match(read('public/js/landStamp.js'), /assignKeysOf|stampPendingWhy|stampAreaVsLots|lotMissingStampAttrs/);
assert.match(read('public/js/entryFlows.js'), /toggleStampLot|startStampAssignMode|confirmStampOk|stamp-pick-pulse|lotMissingStampAttrs/);
assert.match(css, /cad-stamp-table|cad-stamp-plus\.is-on|stamp-pick-blink|stamp-lot-pick|cad-stamp-ok/);
assert.match(read('public/js/entryFlows.js'), /stageOrPublish/);
assert.match(read('public/js/entryFlows.js'), /focusHoSoSupplement|ingestSchemeFile/);
assert.match(read('public/js/drawingReaders.js'), /normalizeBoundaryFeatures|closeLineToPolygon/);
assert.match(read('public/js/entryFlows.js'), /hasRanhPolygon|areaInputError|AREA_TOL|hoAreaHa/);
assert.match(read('public/js/entryFlows.js'), /ranh-moi|#ef4444|LOT_PREVIEW_Z|previewHalo/);
assert.match(read('public/js/entryFlows.js'), /_mau: 'lo'|focusStampOnMap|landColor|focusStamp|projectKhBest|inHueBbox/);
assert.match(read('public/js/entryFlows.js'), /bindStampLotPick|lotIndexAt|booleanPointInPolygon|setStampLotPickCursor/);
assert.match(read('public/js/entryFlows.js'), /reuseProject|patchStampAssignChrome|replaceStampBox/);
assert.match(read('public/js/landStamp.js'), /suggestStampLotKeys|suggestPendingStampHints|STAMP_HINT_GAP_M/);
assert.match(read('public/js/landStamp.js'), /_on:\s*on|Tem nằm trên hatch|không nhảy/);
assert.match(read('public/js/landStamp.js'), /q3PairScore|Q3_DIST_WEIGHT|lotsSameLayer|STAMP_MULTI_AROUND_M|Pass 1 \(Q3\)/);
assert.match(read('public/js/landStamp.js'), /cùng một layer|lotAroundStamp|area\+multi/);
assert.match(read('public/js/landStamp.js'), /stampTyped|không fallback lệch loại|pref\.length >= 3/);
assert.match(read('public/js/landStamp.js'), /learnStampLayerMap|stampCodePrefix|layerRules/);
assert.match(read('public/js/entryFlows.js'), /learnStampLayerMap|layerRules/);
assert.match(read('public/js/entryFlows.js'), /stampHints|dashArray: '6 5'|#3b82f6|cad-slot-pair|suggestStampLotKeys/);
assert.match(read('public/js/entryFlows.js'), /userOnly:\s*true|paintStampMarkers\(bag,\s*\{\s*light:\s*true/);
assert.match(read('public/js/landStamp.js'), /stampInLotBbox|centroidDistM|STAMP_AUTO_AREA_TOL|STAMP_NEAR_AUTO_M|growKeysFromSeed|preferAssign/);
assert.match(read('public/js/landStamp.js'), /plan\.floors|plan\.coverage|plan\.far/);
assert.match(read('public/js/mapEngine.js'), /qh-admin-changed|landNeedsStampDot|stampGapDot|#ef4444|lotMissingStampAttrs/);
assert.match(read('public/js/entryFlows.js'), /requestAnimationFrame|featBboxRough|rebuildLotLayerIndex/);
assert.match(css, /\.cad-slot-pair[\s\S]*?2fr[\s\S]*?1fr/);
assert.doesNotMatch(read('public/js/entryFlows.js'), /label for="hoCrs">Hệ tọa độ\$\{tipHtml/);
assert.match(css, /\.entry-help[\s\S]*?width:\s*14px/);
assert.match(read('public/js/entryFlows.js'), /Đang lưu hồ sơ|setStatus|btn\.disabled/);
assert.doesNotMatch(read('public/js/entryFlows.js'), /fillColor: '#fdba74'/);
assert.match(read('public/js/entryFlows.js'), /function viewMap|getViewMode\(\) === 'QH'|planMap/);
assert.match(read('public/js/entryFlows.js'), /LOT_PREVIEW_Z = 635|projectFocusPane/);
assert.match(read('public/js/entryFlows.js'), /syncPlanViewToEntryLevel|FACET_TO_MAP_LEVEL|qh:axis-tab/);
assert.match(read('public/js/entryFlows.js'), /QHPK:\s*'qhpk'|setLevel\(mapLv/);
assert.match(read('public/js/entrySteps.js'), /requiredNew/);
assert.match(read('docs/ui-spec.md'), /polyline hở|lệch hơn 1%|#ef4444/);
assert.match(read('docs/ui-spec.md'), /\.entry-form|\.entry-help|CHỌN LOẠI DỮ LIỆU ĐỀ XUẤT/);
assert.match(css, /\.entry-form|\.entry-row-3|\.entry-help-q|\.float-head-actions/);
assert.match(css, /#tabAdd\.propose-sheet[\s\S]*?width:\s*min\(var\(--right-w\)/);
assert.match(css, /#tabAdd\.propose-sheet[\s\S]*?font-size:\s*var\(--axis-fs-row\)/);
assert.doesNotMatch(css, /#tabAdd\.propose-sheet[^{]*\{[^}]*440px/);
assert.match(html, /id="entryKindSelect"/);
assert.match(html, /id="entryFormSelect"/);
assert.match(html, /id="entryPickRow"/);
assert.match(read('public/js/entryFlows.js'), /entryKindSelect|entryFormSelect|paintEntryPicks|data-draw-fmt|drawFmt/);
assert.match(read('public/js/entryFlows.js'), /hoso-shell|hoso-foot|hoso-draw/);
assert.match(css, /\.entry-pick-row|\.hoso-shell|\.entry-fmt|\.entry-steps::-webkit-scrollbar/);
assert.match(css, /body\.propose-open\s+\.install-app|#tabAdd\.propose-sheet\s+\.float-head-title/);
assert.match(read('public/js/app.js'), /propose-open/);
{
  const saveFn = read('public/js/entryFlows.js').match(/async function saveHoSo\([\s\S]*?\n\}/);
  assert.ok(saveFn, 'saveHoSo');
  assert.doesNotMatch(saveFn[0], /downloadHoSo\s*\(/);
  assert.match(saveFn[0], /Đăng nhập Google|signedIn\s*\(/);
}
assert.match(read('public/js/entryFlows.js'), /function tipHtml|entry-help-q|hoDanSoHt|hoCapacityInlineHtml/);
assert.match(read('public/js/entryFlows.js'), /hoNewMetaHtml[\s\S]*entry-row-name-level[\s\S]*hoDanSoQh/);
assert.doesNotMatch(read('public/js/entryFlows.js'), /label for="hoAreaHa">Diện tích \(ha\)\$\{tipHtml/);
assert.doesNotMatch(read('public/js/entryFlows.js'), /hoAreaMeasured|areaTip/);
assert.doesNotMatch(read('public/js/entryFlows.js'), /hoAreaHa[\s\S]{0,200}Chưa có ranh/);
assert.doesNotMatch(read('public/js/entryFlows.js'), /entry-note">Đồ án mới:/);
assert.match(html, /CHỌN LOẠI DỮ LIỆU ĐỀ XUẤT/);
assert.match(html, /id="entryOfficer"/);
assert.match(html, /id="qhModeHelp"/);
assert.match(html, /id="flowHtxh"[\s\S]*?class="entry-form"/);
assert.match(read('public/js/entrySteps.js'), /base, \.\.\.nets|draw === 'network'/);
assert.match(read('public/js/adjustImport.js'), /prefillAdjustHandoff/);
assert.match(read('public/js/localAdjust.js'), /handoffToAdjustImport|prefillAdjustHandoff/);
assert.match(read('public/js/catalogTable.js'), /offerCatalogSchemeEntry/);
assert.match(html, /id="cad-dxf-slots"|class="cad-dxf-slots"/);
assert.match(html, /cad-batch-advanced|Batch nâng cao/);
assert.match(read('public/js/congSuatUi.js'), /data-cs-host|data-cs-scheme/);
assert.match(read('public/js/chuyenNganh.js'), /qhc-hue-2045/);
assert.match(read('docs/ui-spec.md'), /chưa đủ dữ liệu/);
assert.match(read('public/data/htkt/cong-suat.json'), /"maDoAn": "qhc-hue-2045"/);
assert.match(read('public/data/htkt/cong-suat.json'), /"giaTri": 600000/);
assert.match(read('public/data/htkt/qd-108-htkt.json'), /chua-du-du-lieu/);
assert.match(read('docs/ui-spec.md'), /Tổng hợp đường ống/);
assert.match(read('docs/ui-spec.md'), /dữ liệu tự tổng hợp/);

assert.match(cn, /tong-hop-duong-ong/);
assert.match(cn, /\/gcs\//);
assert.doesNotMatch(cn, /isPointWork|pointCatalog/);
assert.match(read('public/js/xahoiList.js'), /SOCIAL_TYPES/);
assert.match(read('docs/ui-spec.md'), /Ba droplist cùng kiểu HTKT/);
assert.match(read('docs/ui-spec.md'), /Bản đồ nhiệt mức độ đáp ứng hạ tầng/);
assert.match(read('docs/ui-spec.md'), /Trạng thái điểm:.*Đã phê duyệt|Giả lập bán kính chung/);
assert.equal(/export const SHELL_V = '([^']+)'/.exec(read('public/js/gbaVersion.js'))[1], shellV);
assert.match(read('public/css/style.css'), /--bottom-h:\s*25vh/);
assert.doesNotMatch(read('public/css/style.css'), /--bottom-h:\s*max\(20vh,\s*190px\)/);
assert.match(read('docs/ui-spec.md'), /cao đúng 1\/4 khung nhìn/);
assert.match(read('public/js/uiComponents.js'), /Thu về 1\/4 màn hình/);
assert.match(read('public/js/app.js'), /mapArea[\s\S]*invalidateSize/);
assert.match(read('public/js/overview.js'), /id="ovStats"/);
assert.match(read('public/js/overview.js'), /get\('intro'\) === '0'/);
assert.match(read('public/js/overview.js'), /shouldAutoOpenOverview\(\)/);
assert.match(read('public/js/overview.js'), /if \(shouldAutoOpenOverview\(\)\) openOverview\(\)/);
assert.match(read('docs/ui-spec.md'), /Mỗi lần mở trang hộp tự hiện/);
assert.doesNotMatch(read('public/js/maplibre/boot.js'), /qhhue_intro_off/);
assert.doesNotMatch(read('public/js/maplibre/toolbarWire.js'), /qhhue_intro_off/);
assert.doesNotMatch(read('public/js/maplibre/wireBoot.js'), /qhhue_intro_off/);
assert.match(read('public/js/overview.js'), /id="ovContribute"/);
assert.match(read('public/js/overview.js'), /Đóng góp &amp; Tích hợp dữ liệu QH-Hue/);
assert.match(read('public/js/overview.js'), /data-ov-contribute/);
assert.match(read('public/js/overview.js'), /Đồ án quy hoạch/);
assert.match(read('public/js/overview.js'), /QĐ phê duyệt/);
assert.match(read('public/js/overview.js'), /Quy định quản lý/);
assert.match(read('public/js/overview.js'), /Thuyết minh/);
assert.match(read('public/js/overview.js'), /Lớp dữ liệu/);
assert.match(read('public/js/overview.js'), /Lớp bản đồ nền/);
assert.match(read('public/js/overview.js'), /cập nhật đến/);
assert.match(html, /id="btnDataContribute"/);
assert.match(read('public/js/app.js'), /initDataContribute\(\)/);
assert.match(read('public/js/dataContribute.js'), /openDataContribute/);
assert.match(read('docs/ui-spec.md'), /Tích hợp dữ liệu/);
assert.match(read('docs/ui-spec.md'), /#ovContribute/);
assert.match(css, /\.ov-contribute/);
assert.match(css, /\.dc-dialog/);
assert.match(css, /\.dc-progress\[hidden\]/);
assert.match(css, /\.dc-done\[hidden\]/);
assert.match(css, /\.dc-send-msg\[hidden\]/);
assert.match(read('public/js/dataContribute.js'), /id="dcSendMsg"/);
assert.match(read('public/js/dataContribute.js'), /setSendMsg/);
assert.match(css, /\.app-toast\s*\{[^}]*z-index:\s*9600/);
assert.match(read('public/js/introStats.js'), /applySoTaySheetRows/);
assert.match(read('public/js/introStats.js'), /getSoTayCatalog/);
assert.match(read('public/js/introStats.js'), /countDecisionStore/);
assert.match(read('public/js/introStats.js'), /basemapIds/);
assert.match(read('public/js/introStats.js'), /getLayers/);
assert.match(read('public/css/style.css'), /\.ov-stats-grid/);
assert.match(read('docs/ui-spec.md'), /#ovStats/);
assert.doesNotMatch(read('public/js/introStats.js'), /doAn:\s*\d{2,}/);
assert.match(read('docs/ui-spec.md'), /Mỗi lúc chỉ một cấp bật/);
assert.match(read('docs/ui-spec.md'), /Không mục «Dữ liệu hiện trạng»/);
assert.match(read('docs/ui-spec.md'), /Thửa đất địa chính 2016 và Công trình vi phạm chỉ ở Lớp nền/);
assert.match(read('docs/ui-spec.md'), /Hành lang bảo vệ nguồn nước cũng nằm trong Lớp nền/);
assert.match(read('docs/ui-spec.md'), /#chk_nguon_nuoc/);
assert.match(read('docs/ui-spec.md'), /Bản đồ phân lô/);
assert.doesNotMatch(read('docs/ui-spec.md'), /chk_qh_phanlo/);
assert.match(read('docs/ui-spec.md'), /Lớp môi trường/);
assert.match(read('docs/ui-spec.md'), /#fde68a/);
assert.doesNotMatch(read('docs/ui-spec.md'), /viền đứt|bật được nhiều cấp|bật cùng lúc/);
const stateSrc = read('public/js/state.js');
assert.match(stateSrc, /WARD_BOUNDARY_LINE_STYLE = \{[^}]*color: '#fde68a'/);
assert.match(stateSrc, /WARD_BOUNDARY_OUTLINE_STYLE = \{[^}]*color: '#1e293b'/);
assert.doesNotMatch(stateSrc, /WARD_BOUNDARY_SHADOW_STYLE/);
assert.match(read('public/js/mapEngine.js'), /wardRole = 'outline'/);
assert.doesNotMatch(read('public/js/mapEngine.js'), /WARD_BOUNDARY_SHADOW_STYLE/);

const synth = JSON.parse(read('public/data/htkt/synth.json'));
assert.equal(synth.label, 'dữ liệu tự tổng hợp');
assert.deepEqual(synth.snapM, SNAP_TOLERANCE_M);
assert.equal(synth.qhpkHook.status, 'pending');
assert.equal(synth.qhpkHook.id, 'qhpk-htkt');
assert.deepEqual(synth.qhpkHook.layers, []);
assert.ok(synth.qhpkHook.parents.every(slug => slug.startsWith('qhpk-')));
assert.ok(synth.gcs.some(row => row.scheme === 'qhc-chan-may' && row.sector === 'giao-thong' && row.featureCount === 773));
assert.ok(synth.gcs.some(row => String(row.file).includes('binh-thanh') && row.featureCount === 12872));
const index = JSON.parse(read('public/data/chuyen-nganh/index.json'));
const catalogFiles = new Set((index.layers || []).map(layer => layer.file));
for (const row of synth.synth) {
  assert.equal(row.label, 'dữ liệu tự tổng hợp');
  assert.ok(row.files.length > 0, row.scheme);
  for (const file of row.files) {
    assert.equal(catalogFiles.has(file), true, file);
    assert.equal(/cot[-_ ]?den/.test(file), false, file);
  }
}
assert.equal(synth.cotDenHidden, 7);
for (const id of ['qhc-phong-dien', 'qhc-quang-dien', 'qhc-a-luoi', 'qhc-phu-ho', 'qhc-phu-vinh', 'qhc-phu-vang', 'qhc-hung-loc']) {
  assert.ok(synth.synth.some(row => row.scheme === id || (row.aliases || []).includes(id)), id);
}

const manifest = JSON.parse(read('public/manifest.webmanifest'));
assert.equal(manifest.display, 'fullscreen');
assert.deepEqual(manifest.display_override, ['fullscreen', 'standalone']);
assert.equal(manifest.start_url, '/');
assert.equal(manifest.scope, '/');
assert.equal(manifest.orientation, 'landscape');
assert.match(manifest.name, /Sở Xây dựng/);
assert.match(manifest.name, /Bản đồ quy hoạch TP Huế/);
assert.equal(manifest.short_name, 'QH TP Huế');
assert.equal(manifest.theme_color, '#0f172a');
assert.equal(manifest.background_color, '#0f172a');
for (const [size, purpose] of [['192x192', 'any'], ['512x512', 'any'], ['192x192', 'maskable'], ['512x512', 'maskable']]) {
  const icon = manifest.icons.find((item) => item.sizes === size && item.purpose === purpose);
  assert.ok(icon, `${size} ${purpose}`);
  assert.equal(icon.type, 'image/png');
  assert.match(icon.src, /^\/icons\/icon.*\.png$/);
  assert.doesNotMatch(icon.src, /\?/);
  const buf = fs.readFileSync(new URL(`../public${icon.src}`, import.meta.url));
  assert.equal(buf.subarray(0, 8).toString('hex'), '89504e470d0a1a0a', icon.src);
  const w = buf.readUInt32BE(16);
  const h = buf.readUInt32BE(20);
  assert.equal(`${w}x${h}`, size, icon.src);
}
const any192 = fs.readFileSync(new URL('../public/icons/icon-192.png', import.meta.url));
const mask192 = fs.readFileSync(new URL('../public/icons/icon-maskable-192.png', import.meta.url));
assert.equal(any192.equals(mask192), false);
assert.match(html, /rel="manifest" href="\/manifest\.webmanifest\?v=20261114"/);
assert.match(html, /apple-mobile-web-app-capable" content="yes"/);
assert.match(html, /apple-touch-icon" href="\/icons\/apple-touch-icon\.png"/);
assert.match(html, /id="btnInstallApp"/);
assert.match(html, /Cài ứng dụng/);
assert.match(html, /id="installGuide"/);
assert.match(html, /Thêm vào Màn hình chính/);
assert.match(html, /id="installGuide"[\s\S]*\/icons\/apple-touch-icon\.png/);
assert.match(html, /Chia sẻ/);
assert.match(html, /register\('\/sw\.js', \{ scope: '\/'/);
assert.match(read('public/js/app.js'), /register\('\/sw\.js', \{ scope: '\/'/);
const mobileJs = read('public/js/mobileShell.js');
assert.match(mobileJs, /screen\.orientation\.lock\(orient\)/);
assert.match(mobileJs, /engage\('landscape'\)/);
assert.match(mobileJs, /beforeinstallprompt/);
assert.match(mobileJs, /classList\.toggle\('is-portrait'/);
assert.match(mobileJs, /classList\.toggle\('is-landscape'/);
assert.match(mobileJs, /classList\.toggle\('is-phone'/);
assert.match(mobileJs, /matchMedia\('\(orientation: landscape\)'\)/);
assert.match(mobileJs, /function deviceLandscape/);
assert.match(mobileJs, /btnInstallApp/);
assert.match(mobileJs, /Thêm vào Màn hình chính/);
assert.doesNotMatch(mobileJs, /qh_mobile_fs_offer/);
assert.doesNotMatch(mobileJs, /không khóa được/);
assert.doesNotMatch(mobileJs, /Mở toàn màn hình để khóa/);
assert.doesNotMatch(mobileJs, /requestFullscreen|webkitRequestFullscreen|enterFullscreen|showToast|mobileFs|mobile-fs/);
assert.match(mobileJs, /const land = deviceLandscape\(\)/);
assert.doesNotMatch(mobileJs, /is-turned|wantLandscape|rotate\(90deg\)/);
assert.doesNotMatch(html, /id="mobileFs"|class="mobile-fs"|Mở toàn màn hình để khóa/);
assert.doesNotMatch(css, /\.mobile-fs/);
assert.match(read('public/sw.js'), /addEventListener\('fetch'/);
assert.doesNotMatch(css, /is-turned/);
assert.match(css, /html\.is-phone\.is-landscape/);
assert.match(read('docs/ui-spec.md'), /không xoay khung bằng CSS/);
assert.doesNotMatch(read('docs/ui-spec.md'), /is-turned/);
assert.match(css, /--vv-w/);
assert.match(css, /height:\s*100dvh/);
assert.match(css, /--phone-dock-h:\s*48px/);
const side = css.slice(css.indexOf('/* phone-side-sheet */'), css.indexOf('/* phone-side-sheet-end */'));
assert.ok(side.includes('min-height'), 'thiếu khối phone-side-sheet');
assert.match(side, /width:\s*var\(--phone-panel-w\)/);
assert.match(side, /translateX\(calc\(-100% - 16px\)\)/);
assert.match(side, /min-height:\s*var\(--tb-btn\)/);
const dockLand = css.slice(css.indexOf('/* dock-landscape */'), css.indexOf('/* dock-landscape-end */'));
assert.match(dockLand, /orientation:\s*landscape/);
assert.match(dockLand, /white-space:\s*normal/);
assert.match(dockLand, /text-overflow:\s*clip/);
const orientFollow = css.slice(css.indexOf('/* orient-follow:'), css.indexOf('/* orient-follow-end */'));
assert.match(orientFollow, /is-landscape \.axis-dock button span\s*\{[^}]*white-space:\s*normal/);
assert.match(read('docs/ui-spec.md'), /sheet góc trái/);
assert.match(read('docs/ui-spec.md'), /không cắt bằng dấu ba chấm/);
assert.match(read('docs/ui-spec.md'), /Xoay màn hình/);
assert.match(read('docs/ui-spec.md'), /`orientation` landscape/);
assert.match(read('docs/ui-spec.md'), /Safari iOS bỏ qua/);
assert.match(read('public/_headers'), /application\/manifest\+json/);
const beforeTools = html.slice(0, html.indexOf('class="map-toolbar"'));
assert.doesNotMatch(beforeTools, /id="btnOverview"/);
const toolbar = html.slice(html.indexOf('class="map-toolbar"'), html.indexOf('id="printPreview"'));
const toolIds = [...toolbar.matchAll(/id="(btn[^"]+)"/g)].map((m) => m[1]);
assert.equal(toolIds[0], 'btnWhatsNew');
assert.equal(toolIds[1], 'btnOverview');
assert.match(html, /id="whatsNewPanel"/);
assert.match(html, /id="whatsNewDot"/);
assert.match(html, /id="i-bell"/);
assert.match(html, /id="whatsNewClose"[^>]*aria-label="Đóng"/);
assert.match(read('public/js/app.js'), /initWhatsNew\(\)/);
assert.match(read('public/js/whatsNew.js'), /qhhue_whats_new_seen/);
assert.match(read('public/data/whats-new.json'), /"id": "qhc10-pmtiles"/);
assert.match(read('public/data/whats-new.json'), /"id": "toolbar-merge"/);
assert.match(read('docs/ui-spec.md'), /#btnWhatsNew/);
assert.match(read('docs/ui-spec.md'), /Không tự mở panel/);
assert.match(read('docs/ui-spec.md'), /và N cải tiến khác/);
assert.match(read('docs/ui-spec.md'), /không đè sheet Lớp dữ liệu/);
assert.match(css, /\.wn-list[\s\S]*scrollbar-width:\s*thin/);
assert.match(css, /\.wn-list::-webkit-scrollbar\s*\{\s*width:\s*5px/);
assert.match(css, /\.whats-new-panel\s*\{[^}]*font-size:\s*12\.5px/);
assert.match(css, /html\.is-phone\.is-landscape \.whats-new-panel\s*\{[^}]*font-size:\s*13px/);
assert.match(read('AGENTS.md'), /whats-new\.json/);
assert.match(read('.cursor/rules/modules.mdc'), /whatsNew\.js/);
assert.ok(toolIds.indexOf('btnZoomWindow') === toolIds.indexOf('btnToggleCompare') + 1, 'Zoom theo khung đứng sau Chia đôi');
assert.ok(toolIds.indexOf('btnLocateGPS') === toolIds.indexOf('btnZoomWindow') + 1, 'Định vị đứng sau Zoom theo khung (chỉ hiện phone)');
assert.equal(toolIds[2], 'btnBizMenu');
assert.ok(toolIds.includes('btnViewMenu') && toolIds.includes('btnExportMenu'));
assert.ok(toolIds.includes('btnMeasurePick'));
assert.match(html, /id="bizChooser"/);
assert.match(html, /id="viewChooser"/);
assert.match(html, /id="exportChooser"/);
assert.match(html, /Lát cắt địa hình/);
assert.doesNotMatch(html, /Lát cắt \(sắp có\)/);
assert.match(html, /id="btnInspectMode"[^>]*\bhidden\b/);
assert.match(read('public/js/toolbarMenus.js'), /wireToolbarGroupMenus/);
assert.match(read('public/js/app.js'), /wireProposeSheet\(\)/);
assert.match(read('docs/ui-spec.md'), /#btnBizMenu/);
assert.match(read('docs/ui-spec.md'), /#btnZoomWindow/);
assert.match(read('public/js/zoomWindow.js'), /zoomToFitBox/);
assert.match(read('public/js/app.js'), /initZoomWindow\(\[map, planMap\]\)/);
assert.equal(toolIds.at(-1), 'btnRotateScreen');
assert.ok(toolIds.includes('btnFullscreen'), 'có #btnFullscreen trên toolbar');
assert.ok(toolIds.indexOf('btnExpandBottomPanel') < toolIds.indexOf('btnFullscreen'));
assert.ok(toolIds.indexOf('btnFullscreen') < toolIds.indexOf('btnRotateScreen'));
assert.ok(!toolIds.includes('btnFaq'), 'FAQ không còn nút riêng trên rail');
assert.match(html, /id="faqPanel"/, 'vẫn có #faqPanel');
assert.match(read('public/js/overview.js'), /data-ov-faq|openFaqPanel/, 'Hỏi đáp nằm trong Giới thiệu');
assert.match(read('public/js/faqPanel.js'), /export async function openFaqPanel/);
assert.match(html, /id="btnRotateScreen"[^>]*title="Xoay màn hình"/);
assert.match(html, /id="i-rotate"/);
assert.match(html, /class="tb-scroll"[\s\S]*id="btnExpandBottomPanel"[\s\S]*<\/div>\s*<button type="button" class="ui-btn-format" id="btnFullscreen"[\s\S]*<button type="button" class="ui-btn-format tb-rotate" id="btnRotateScreen"/);
assert.match(read('public/js/fullscreenToggle.js'), /requestFullscreen/);
assert.match(read('public/js/app.js'), /initFullscreenToggle/);
assert.match(css, /tb-locate-phone/, 'CSS ẩn Định vị trên desktop');
assert.match(html, /Chia đôi màn hình/);
assert.match(html, /Zoom theo khung/);
assert.match(html, /id="btnFullscreen"[^>]*title="Toàn màn hình"/);
assert.match(css, /\.tb-rotate\s*\{[^}]*display:\s*none/);
assert.match(css, /\.tb-scroll\s*\{[^}]*display:\s*contents/);
const phoneScroll = css.slice(css.indexOf('/* phone-tool-scroll */'), css.indexOf('/* phone-tool-scroll-end */'));
assert.ok(phoneScroll.includes('overflow-y'), 'thiếu vùng cuộn cột nút điện thoại');
assert.match(phoneScroll, /\.tb-scroll\s*\{[^}]*overflow-y:\s*auto/);
assert.match(phoneScroll, /\.tb-rotate\s*\{[^}]*display:\s*inline-flex/);
assert.match(read('docs/ui-spec.md'), /luôn nằm trong khung nhìn/);
assert.match(mobileJs, /btnRotateScreen/);
assert.match(mobileJs, /screen\.orientation\.unlock/);
assert.match(mobileJs, /toggleLandscape/);
assert.match(css, /--phone-panel-w:\s*min\(300px,\s*33\.33vw\)/, 'panel điện thoại ngang ≤ 1/3 màn hình');
assert.match(css, /max-width:\s*33\.33vw/, 'right-panel max-width 33.33vw');
assert.match(css, /max-height:\s*33\.33dvh/, 'panel dọc ≤ 1/3 chiều cao');
assert.match(css, /html\.is-phone \.decision-notice/, 'decision-notice chừa lề phải trên phone');

assert.match(read('public/js/mapLevel.js'), /DEFAULT_LEVEL = 'qhc25'/);
assert.match(read('public/js/basemap.js'), /let current = 'google'/);
assert.match(read('public/js/basemap.js'), /localStorage\.removeItem\(STORE_KEY\)/);
assert.doesNotMatch(read('public/js/basemap.js'), /localStorage\.setItem\(STORE_KEY/);
assert.match(html, /<option value="google" selected>/);
assert.doesNotMatch(html, /<option value="positron" selected>/);
assert.match(html, /id="chk_bound"[^>]*checked/);
assert.match(html, /viewport-fit=cover/);
assert.match(read('public/js/app.js'), /Sau khi gắn trục và link chia sẻ/);
assert.match(read('public/js/app.js'), /if \(!hasSharedCamera\(\)\) centerOnCity\(\{ animate: false \}\)/);
assert.match(read('public/js/mapEngine.js'), /CITY_FRAME_SLACK = 0\.16/);
assert.match(read('public/js/mapEngine.js'), /REGION_PAD_KM = 100/);
assert.match(read('public/js/mapEngine.js'), /cityFrameZoom\(L\.latLngBounds\(MAP_BOUNDS\)/);
assert.match(read('public/js/mapEngine.js'), /map\.options\.zoomSnap = 0/);
assert.match(read('public/js/app.js'), /setLevel\(DEFAULT_LEVEL, \{ keepView: true \}\)/);
assert.match(read('public/js/qhc2045Layer.js'), /export function initQhc2045Layer\(\)[\s\S]*syncQhc\(\);\s*\}/);
assert.match(read('public/js/chuyenNganh.js'), /axis: 'quyhoach'/);
assert.match(read('public/js/chuyenNganh.js'), /setLevel\('qhc25', \{ keepView: true \}\)/);
assert.match(read('public/js/chuyenNganh.js'), /QHC25_SCHEME = 'qhc-hue-2045'/);
assert.match(read('public/js/chuyenNganh.js'), /function paintQhc25Htkt\(/);
assert.match(read('public/js/chuyenNganh.js'), /Bản đồ hiện trạng tỷ lệ 1\/25\.000/);
assert.match(read('public/js/chuyenNganh.js'), /Bản đồ quy hoạch tỷ lệ 1\/25\.000/);
assert.match(read('public/js/app.js'), /initQhc25Scale/);
assert.match(read('public/js/qhc25Scale.js'), /Quy mô dân số/);
assert.match(read('public/js/projectBrief.js'), /data-brief-help/);
assert.match(read('docs/ui-spec.md'), /qhcScaleBriefHtml/);
assert.match(read('public/js/chuyenNganh.js'), /localStorage\.removeItem\(STORE_KEY\)/);
assert.doesNotMatch(read('public/js/chuyenNganh.js'), /function applySavedLayers|function readSaved|localStorage\.setItem\(STORE_KEY/);
assert.match(read('docs/bon-truc.md'), /Không khôi phục lớp/);
assert.match(css, /33dvh/);
assert.match(css, /body:not\(\.right-collapsed\)\s*\{\s*--phone-axis-w:\s*0px/);
assert.match(css, /body\.right-collapsed\s*\{\s*--info-left:\s*var\(--phone-tool-left\);/);
assert.match(read('docs/ui-spec.md'), /kể cả khi panel trục đang thu/);
assert.match(css, /--safe-top:\s*env\(safe-area-inset-top/);
assert.match(css, /--safe-bottom:\s*env\(safe-area-inset-bottom/);
assert.match(css, /--phone-axis-w:\s*56px/);
assert.match(css, /\.axis-dock button\s*\{[^}]*width:\s*54px/);
assert.match(css, /body\.right-collapsed \.axis-dock\s*\{[^}]*padding:\s*2px/);
const rail = css.slice(css.indexOf('/* phone-axis-rail */'), css.indexOf('/* phone-axis-rail-end */'));
assert.ok(rail.includes('flex-direction'), 'thiếu cột trục điện thoại');
assert.match(rail, /flex-direction:\s*column/);
assert.match(rail, /left:\s*max\(4px,\s*var\(--safe-left\)\)/);
assert.match(rail, /flex:\s*1 1 0/);
assert.doesNotMatch(rail, /flex-direction:\s*row/);
assert.match(side, /var\(--phone-axis-w\)/);
assert.doesNotMatch(css, /\.ov-launch\s*\{[^}]*position:\s*fixed/);
assert.match(read('public/js/mapContext.js'), /LONG_MS = 1500/);
assert.match(read('public/js/mapContext.js'), /_qhLong/);
assert.match(read('public/js/mapContext.js'), /pointermove/);
assert.match(mobileJs, /Không vào chế độ toàn màn hình của trình duyệt/);
assert.match(mobileJs, /display-mode: standalone/);
assert.match(read('docs/ui-spec.md'), /không xin toàn màn hình và không thông báo/);
assert.match(read('docs/ui-spec.md'), /không hiện thông báo, banner hay hộp thoại/);
assert.match(read('docs/ui-spec.md'), /Google vệ tinh/);
assert.match(read('docs/ui-spec.md'), /1,5 giây/);
assert.match(read('docs/ui-spec.md'), /viewport-fit=cover/);
assert.match(read('docs/ui-spec.md'), /không nằm ở đáy/);
assert.match(read('docs/ui-spec.md'), /không nút nổi riêng|Không nút nổi riêng/);

const printDock = html.slice(html.indexOf('class="print-dock"'), html.indexOf('id="axisDock"'));
assert.match(printDock, /id="printTitle"/);
assert.match(printDock, /id="printNote"/);
assert.match(printDock, /id="printShowGrid"/);
assert.match(printDock, /id="printMapBanner"/);
assert.match(printDock, /id="printShowHatch"/);
assert.doesNotMatch(printDock, /id="printShowHatch"[^>]*checked/);
assert.match(read('docs/ui-spec.md'), /#printShowGrid/);
assert.match(read('docs/ui-spec.md'), /#printMapBanner/);
assert.match(read('docs/ui-spec.md'), /#printShowHatch/);
assert.match(css, /\.pa3-map-banner b[\s\S]*max-width:\s*66\.666%/);
assert.match(printDock, /data-paper="a3"/);
assert.match(printDock, /data-paper="2a0"/);
assert.match(printDock, /data-paper="4a0"/);
assert.doesNotMatch(printDock, /data-paper="a4"/);
assert.doesNotMatch(printDock, /Ghi chú dưới/);
assert.match(css, /\.print-dock\s*\{[^}]*right:\s*calc\(12px \+ var\(--tb-btn\) \+ 10px\)/);
assert.match(css, /body\.print-preview-on[\s\S]*?\.axis-dock/);
assert.match(css, /\.print-max-guide/);
assert.match(html, /id="printMaxGuide"/);
assert.match(read('public/js/printLayout.js'), /function chromeScale/);
assert.match(read('public/js/printLayout.js'), /STAGE_HATCH_MAX_GAIN/);
assert.match(read('public/js/printLayout.js'), /function stageGain/);
assert.match(read('public/js/printLayout.js'), /hatchScaleForFrame|setPrintHatchScale|HATCH_TARGET_CELL_MM/);
assert.match(read('public/js/printLayout.js'), /materializeRaster|underlayRasters/);
assert.match(read('public/js/tt16Symbols.js'), /setPrintHatchScale|printHatchScale/);
assert.match(read('public/js/printLayout.js'), /function applyPrintChrome/);
assert.match(read('public/js/printLayout.js'), /print-preview-on/);
assert.match(read('public/js/printLayout.js'), /id: '2a0'/);
assert.match(read('public/js/printLayout.js'), /id: '4a0'/);
assert.doesNotMatch(read('public/js/printLayout.js'), /id: 'a4'/);
assert.match(read('docs/ui-spec.md'), /printMaxGuide|print-preview-on/);
assert.match(read('public/js/printVector.js'), /STROKE_K_CAP/);
assert.match(read('docs/ui-spec.md'), /2A0, 4A0 \(không A4\)/);
assert.match(read('docs/ui-spec.md'), /chromeScale/);
assert.match(read('docs/ui-spec.md'), /STROKE_K_CAP/);
assert.match(read('docs/ui-spec.md'), /setPrintHatchScale|underlayRasters/);

{
  const tt16 = await import('../public/js/tt16Symbols.js');
  const dvo = tt16.TT16_STYLES[tt16.landPatternKey('HT_DAT_DD_Donvio')].color;
  const htk = tt16.TT16_STYLES[tt16.landPatternKey('Hạ tầng kỹ thuật khác ngoài đô thị')].color;
  ['Phát triển dân cư đô thị', 'Đất dân cư đô thị hiện trạng'].forEach(n => {
    assert.equal(tt16.TT16_STYLES[tt16.landPatternKey(n)].color, dvo, n);
    assert.equal(tt16.landPatternKey(n), tt16.landPatternKey('HT_DAT_DD_Donvio'), n);
    assert.equal(tt16.landAliasName(n), n);
  });
  const port = 'Xây dựng cảng Chân Mây và hậu cần cảng';
  assert.equal(tt16.TT16_STYLES[tt16.landPatternKey(port)].color, htk);
  assert.equal(tt16.landAliasName(port), port);
  const aliasTo = {
    'Đất cảng chân mây và hậu cần cảng': 'HTK', 'Đất cơ sở hạ tầng': 'HTK', 'Đất công trình bưu chính viễn thông': 'HTK',
    'Đất sản xuất kinh doanh': '9-TM', 'Đất trồng trọt': 'NN', 'Đất trồng trọt khác': 'NN', 'Đất hoa màu': 'NN',
    'Đất rừng': 'RSX', 'Đất lâm nghiệp': 'RSX', 'Nước mặt': 'HO'
  };
  Object.entries(aliasTo).forEach(([n, k]) => {
    assert.equal(tt16.landPatternKey(n), k, n);
    assert.equal(tt16.landAliasName(n), n, n);
  });
  assert.equal(tt16.landPatternKey('Đất khác'), '');
  assert.equal(tt16.landAliasName('HT_DAT_DD_Donvio'), '');
  // Popup: lotTypeLabel; % thửa / đo: landStatLabel (tách pending); lotPopup vẫn dùng landAliasName.
  assert.match(read('public/js/mapEngine.js'), /lotTypeLabel/);
  assert.match(read('public/js/lotPopup.js'), /landAliasName/);
  assert.match(read('public/js/lotPopup.js'), /export function lotTypeLabel/);
  assert.match(read('public/js/lotPopup.js'), /export function landStatLabel/);
  assert.match(read('public/js/projectLayer.js'), /lotTypeLabel/);
  assert.match(read('public/js/planLandStats.js'), /landStatLabel/);
  assert.match(read('docs/ui-spec.md'), /landAliasName|Chân Mây.*mượn màu/);
}

// Dashboard thống kê hạ tầng và quy hoạch (#planDashModal): nút mở ở bảng B (trước flip) và Giới thiệu, giữ nguyên thứ tự nút lõi.
{
  assert.match(html, /id="btnOpenPlanDashboard"/);
  assert.match(html, /id="planDashModal"/);
  assert.match(html, /id="pdAgeList"/);
  assert.match(html, /id="pdAgeHeadline"/);
  assert.match(html, /DASHBOARD THỐNG KÊ HẠ TẦNG &amp; QUY HOẠCH HUẾ/);
  assert.match(html, /data-pd-tab="overview"/);
  assert.match(html, /data-pd-tab="A"/);
  assert.match(html, /data-pd-tab="B"/);
  assert.match(html, /data-pd-tab="C"/);
  assert.match(html, /data-pd-tab="D"/);
  assert.match(html, /data-pd-tab="E"/);
  assert.match(html, /data-pd-tab="F"/);
  assert.match(html, /id="pdBChips"/);
  assert.match(html, /data-pd-pane="overview"/);
  assert.match(html, /data-pd-pane="axisA"/);
  assert.match(html, /data-pd-pane="axisC"/);
  assert.match(html, /data-pd-pane="axisD"/);
  assert.match(html, /data-pd-pane="axisE"/);
  assert.match(html, /id="pdBtnOpenAxis"/);
  assert.ok(html.indexOf('id="btnOpenPlanDashboard"') < html.indexOf('id="btnCatalogFlipChart"'));
  assert.match(read('public/js/overview.js'), /id="btnOverviewPlanDashboard"/);
  assert.match(read('docs/ui-spec.md'), /planDashModal|btnOpenPlanDashboard|Dashboard thống kê/);
  assert.match(read('docs/ui-spec.md'), /Tổng quan.*A\. Đô thị.*B\. Quy hoạch/s);
  assert.match(read('docs/ui-spec.md'), /chồng lấn ranh|pdAgeList/);
  assert.match(read('public/js/planningDashboardCore.js'), /coverRatioPct|isPlanOverFiveYears|coverOverlapNote/);
  assert.match(read('public/js/planningDashboardCore.js'), /summarizeAxisA|summarizeAxisC|summarizeAxisD|summarizeAxisE/);
  assert.match(read('public/js/overviewDemo.js'), /qh:axis-tab/);
  assert.doesNotMatch(read('public/js/overviewDemo.js'), /\[data-main-tab=/);
  assert.doesNotMatch(read('public/js/qhpkCover.js'), /Math\.min\(covered,\s*total\)/);
}

// Panel dưới lõi (không được xoá) + MapLibre phải boot (app.js return sớm không bỏ wiring).
{
  const appJs = read('public/js/app.js');
  assert.match(html, /id="bottomPanel"/);
  assert.match(html, /id="btnExpandBottomPanel"/);
  assert.match(html, /id="infraPieChart"/);
  assert.match(html, /id="infraChart"/);
  assert.match(html, /id="statTableBody"/);
  assert.match(html, /id="catalogTableHost"/);
  assert.match(html, /id="bottomAxisHosts"/);
  assert.match(html, /id="btnOpenPlanDashboard"/);
  assert.match(html, /id="planDashModal"/);
  assert.match(html, /CƠ CẤU ĐẤT HẠ TẦNG/);
  assert.match(html, /BẢNG TỔNG HỢP HẠ TẦNG/);
  assert.match(html, /Độ phủ/);
  assert.match(appJs, /function bootBottomPanelMapLibre/);
  assert.match(appJs, /function wireBottomPanelChrome/);
  // void (không await): tránh chặn tryBootMapLibre khi ward-stats/GEE chậm — test-engine-flag.
  assert.match(appJs, /void bootBottomPanelMapLibre\(\)/);
  assert.match(appJs, /initBottomPanelEvents\(\)/);
  assert.match(appJs, /initCatalogTable\(\)/);
  assert.match(appJs, /initBottomDockAxis\(\)/);
  assert.match(appJs, /initOverview\(\)/);
  assert.match(appJs, /renderBottomPanel/);
  assert.match(appJs, /ensureWardStats/);
  assert.match(read('public/js/bottomDockAxis.js'), /qh:axis-shown/);
  assert.match(read('public/js/mapEngine.js'), /fitWardBoundsGl|geomBboxGl/);
  assert.match(read('public/js/mapEngine.js'), /MapLibre không có L\.map: vẫn cập nhật pie/);
  assert.match(read('.cursor/rules/modules.mdc'), /bootBottomPanelMapLibre|wireBottomPanelChrome/);
  assert.match(read('.cursor/rules/modules.mdc'), /bottomPanel.*infraPieChart|infraPieChart.*bottomPanel|#bottomPanel/);
  assert.match(read('.cursor/rules/modules.mdc'), /bottomDockAxis\.js/);
}

console.log('core ui ok');

// Smoke MapLibre: mở panel dưới — tab/pie/biểu đồ/catalog/dashboard không rỗng.
if (process.env.CORE_UI_SKIP_BROWSER === '1') {
  console.log('core ui browser skipped');
} else {
  const http = await import('node:http');
  const path = await import('node:path');
  const { pathToFileURL, fileURLToPath } = await import('node:url');
  const { createRequire } = await import('node:module');
  const pubDir = new URL('../public/', import.meta.url);
  const rootDir = new URL('..', import.meta.url);
  const TYPES = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.mjs': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.json': 'application/json',
    '.png': 'image/png',
    '.svg': 'image/svg+xml',
    '.woff2': 'font/woff2',
    '.pmtiles': 'application/octet-stream',
    '.pbf': 'application/x-protobuf'
  };
  const sampleWard = {
    data: [{
      Ten_Phuong: 'Phường Thuận Hóa',
      Dan_So_Vector: 12000,
      Dan_So_QH: 15000,
      Dien_Tich_Km2: 2.4,
      Cov_HT: { '1-CV': 40 },
      Cov_QH: { '1-CV': 55 },
      Scale_HT: { '1-CV': 80 },
      Scale_QH: { '1-CV': 90 }
    }],
    network: null
  };
  const pubPath = fileURLToPath(pubDir);
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    if (url.pathname.startsWith('/api/')) {
      res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
      if (url.searchParams.get('action') === 'getWardStats') {
        res.end(JSON.stringify(sampleWard));
        return;
      }
      res.end('{}');
      return;
    }
    if (url.pathname.startsWith('/gcs/')) {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end('{}');
      return;
    }
    let rel = decodeURIComponent(url.pathname);
    if (rel.endsWith('/')) rel += 'index.html';
    const file = path.normalize(path.join(pubPath, rel));
    if (!file.startsWith(pubPath) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      res.writeHead(404);
      res.end('nf');
      return;
    }
    res.writeHead(200, { 'content-type': TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  let chromium;
  try {
    try {
      ({ chromium } = await import('playwright-core'));
    } catch {
      const cand = path.join(fileURLToPath(rootDir), '../QH-Hue/.cache/playwright-core/node_modules/playwright-core/index.js');
      if (fs.existsSync(cand)) ({ chromium } = await import(pathToFileURL(cand).href));
      else ({ chromium } = createRequire(path.join(fileURLToPath(rootDir), 'package.json'))('playwright-core'));
    }
  } catch (err) {
    server.close();
    throw new Error(`core-ui browser: thiếu playwright-core (${err.message})`);
  }
  // CI (qhc-outlines) cài Google Chrome hệ thống, không tải Playwright browser
  // — cùng kiểu test-qhc-outlines / test-title-layout / test-bottom-dock.
  const localApp = process.env.LOCALAPPDATA || '';
  const pwRoot = path.join(localApp, 'ms-playwright');
  const chromeDirs = fs.existsSync(pwRoot)
    ? fs.readdirSync(pwRoot).filter((d) => /^chromium-\d+/.test(d)).sort()
    : [];
  const lastChrome = chromeDirs.at(-1);
  const exeCandidates = [
    process.env.CHROME_PATH,
    process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
    '/usr/bin/google-chrome-stable',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    ...(lastChrome ? [
      path.join(pwRoot, lastChrome, 'chrome-win64', 'chrome.exe'),
      path.join(pwRoot, lastChrome, 'chrome-win', 'chrome.exe')
    ] : []),
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe'
  ].filter(Boolean);
  const exePath = exeCandidates.find((p) => fs.existsSync(p));
  assert.ok(exePath, `core-ui browser: thiếu Chrome (đã thử ${exeCandidates.slice(0, 5).join(', ')}…)`);
  // Khớp test-qhc-outlines / test-bottom-dock: Chrome hệ thống + --no-sandbox.
  const browser = await chromium.launch({
    headless: true,
    executablePath: exePath,
    args: ['--no-sandbox', '--disable-dev-shm-usage']
  });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  page.on('pageerror', (e) => console.warn('[core-ui pageerror]', e.message || e));
  await page.addInitScript(() => {
    try { localStorage.setItem('qhhue_intro_off', '1'); } catch { /* */ }
  });
  // Panel wire độc lập map load (app.js bootBottomPanel trước tryBootMapLibre).
  await page.goto(`${base}/?engine=maplibre&intro=0`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  const dumpFlags = () => page.evaluate(() => ({
    engine: window.__qhMapEngine,
    preferred: window.__qhMapEnginePreferred,
    wired: !!window.__qhBottomPanelWired,
    hasMap: !!window.__maplibreProto?.map,
    tableLen: (document.getElementById('statTableBody')?.innerText || '').trim().length
  }));
  try {
    await page.waitForFunction(() => window.__qhBottomPanelWired === true, null, { timeout: 60000 });
  } catch (err) {
    const diag = await dumpFlags().catch(() => ({}));
    console.error('core-ui fail flags:', diag);
    await browser.close();
    server.close();
    throw new Error(
      `wireBottomPanel timeout — __qhMapEngine=${JSON.stringify(diag.engine)} __qhBottomPanelWired=${JSON.stringify(diag.wired)} (${err.message})`
    );
  }
  try {
    await page.waitForFunction(
      () => (document.getElementById('statTableBody')?.innerText || '').trim().length > 0,
      null,
      { timeout: 60000 }
    );
  } catch (err) {
    const diag = await dumpFlags().catch(() => ({}));
    console.error('core-ui fail flags:', diag);
    await browser.close();
    server.close();
    throw new Error(
      `bảng tổng hợp timeout — __qhMapEngine=${JSON.stringify(diag.engine)} __qhBottomPanelWired=${JSON.stringify(diag.wired)} (${err.message})`
    );
  }
  await page.evaluate(() => {
    document.querySelectorAll('.ov-root, #overviewPanel, #whatsNewPanel').forEach((el) => {
      el.hidden = true;
      el.style.display = 'none';
    });
    document.getElementById('btnCloseOverview')?.click();
    document.getElementById('whatsNewClose')?.click();
  });
  await page.evaluate(() => document.getElementById('btnExpandBottomPanel')?.click());
  await page.waitForFunction(() => !document.body.classList.contains('bottom-collapsed'), null, { timeout: 15000 });
  await page.waitForTimeout(800);
  const snap = await page.evaluate(async () => {
    const engine = window.__qhMapEngine;
    const preferred = window.__qhMapEnginePreferred;
    const wired = !!window.__qhBottomPanelWired;
    const part1 = document.getElementById('bpPart1Title')?.textContent || '';
    const part2 = document.getElementById('bpPart2Title')?.textContent || '';
    const legend = (document.getElementById('pieLegendDetails')?.innerText || '').trim();
    const tableText = (document.getElementById('statTableBody')?.innerText || '').trim();
    const chart = document.getElementById('infraChart');
    const pie = document.getElementById('infraPieChart');
    const catalogBtn = document.getElementById('btnOpenCatalogPlan');
    const dashBtn = document.getElementById('btnOpenPlanDashboard');
    document.body.classList.remove('bottom-collapsed');
    let catalogRows = 0;
    let dashVisible = false;
    let catalogOpen = false;
    try {
      document.dispatchEvent(new CustomEvent('qh:axis-tab', {
        detail: { id: 'quyhoach', openPanel: true, keepCamera: true }
      }));
      await new Promise((r) => setTimeout(r, 400));
      catalogBtn?.click();
      await new Promise((r) => setTimeout(r, 1000));
      catalogRows = document.querySelectorAll('#catalogTableBody tr').length;
      const host = document.getElementById('catalogTableHost');
      catalogOpen = !!(host && !host.hidden);
      dashBtn?.click();
      await new Promise((r) => setTimeout(r, 800));
      const modal = document.getElementById('planDashModal');
      dashVisible = !!(modal && !modal.hidden);
      document.getElementById('btnPlanDashClose')?.click();
      document.getElementById('btnCatalogClose')?.click();
    } catch (err) {
      return {
        engine, preferred, wired, part1, part2, legendLen: legend.length, tableLen: tableText.length,
        tableText: tableText.slice(0, 160), hasChart: !!chart, hasPie: !!pie,
        catalogOpen, catalogRows, dashVisible,
        hasCatalogBtn: !!catalogBtn, hasDashBtn: !!dashBtn, err: String(err)
      };
    }
    return {
      engine, preferred, wired, part1, part2, legendLen: legend.length, tableLen: tableText.length,
      tableText: tableText.slice(0, 160), hasChart: !!chart, hasPie: !!pie,
      catalogOpen, catalogRows, dashVisible,
      hasCatalogBtn: !!catalogBtn, hasDashBtn: !!dashBtn
    };
  });
  await browser.close();
  server.close();
  console.log('core-ui flags:', { engine: snap.engine, preferred: snap.preferred, wired: snap.wired });
  assert.equal(snap.wired, true, `wireBottomPanelChrome — __qhMapEngine=${snap.engine} __qhBottomPanelWired=${snap.wired}`);
  assert.ok(
    snap.engine === 'maplibre' || snap.engine === 'leaflet',
    `__qhMapEngine chưa set trên CI: ${JSON.stringify(snap.engine)} (wired=${snap.wired})`
  );
  assert.equal(snap.preferred, 'maplibre', `preferred phải maplibre, got ${snap.preferred}`);
  assert.match(snap.part1, /CƠ CẤU ĐẤT HẠ TẦNG/);
  assert.match(snap.part2, /BẢNG TỔNG HỢP HẠ TẦNG/);
  assert.ok(snap.hasPie && snap.hasChart, 'thiếu canvas pie/biểu đồ hạ tầng');
  assert.ok(snap.tableLen > 0, `bảng tổng hợp rỗng: ${snap.tableText || '(empty)'}`);
  assert.ok(snap.hasCatalogBtn, 'thiếu nút danh sách đồ án');
  assert.ok(snap.hasDashBtn, 'thiếu nút Dashboard');
  assert.ok(snap.catalogOpen, 'không mở được catalogTableHost');
  console.log('core ui maplibre bottom-panel ok', {
    engine: snap.engine, tableLen: snap.tableLen, legendLen: snap.legendLen,
    catalogRows: snap.catalogRows, dashVisible: snap.dashVisible
  });
}
