
// Regression: tắt lớp QH giao thông (chip B.2 sau khi chuyển QHC 1/25.000 → 1/10.000) phải bỏ pha trắng lô MapLibre.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

const planning = read('public/js/maplibre/planning.js');
assert.match(planning, /TRAFFIC_WASH_EVENT/, 'planning.js lắng nghe sự kiện pha trắng giao thông');
assert.match(planning, /window\.addEventListener\(TRAFFIC_WASH_EVENT, \(\) => refreshPlanningWash\(\)\)/);
const restyle = planning.slice(planning.indexOf('function restyleWash()'), planning.indexOf('function restyleWash()') + 260);
assert.match(restyle, /clearSymbologyCache\(map\)/, 'xoá cache feature-state để gán lại màu lô');
assert.match(restyle, /runSync\(\)/, 'gán lại màu lô ngay khi wash đổi');
assert.match(planning, /planningMaps\.delete\(map\)/, 'gỡ map khi destroy');

// Chip B.2 = tab con QHC 1/25.000 trên dải tắt nhanh; tắt cấp QHC25 kèm GT.
const cn = read('public/js/chuyenNganh.js');
assert.match(cn, /id: 'qhc25', n: 2/);
assert.match(cn, /if \(tab\.planKey\) clearPlanLevelLayers\(tab\.planKey\)/);

// Trạng thái wash: bật GT25 → wash bật; tắt hết → wash tắt và phát sự kiện.
globalThis.window = globalThis.window || new EventTarget();
let events = 0;
window.addEventListener('qh:traffic-wash', () => { events++; });
const tw = await import('../public/js/trafficWash.js');
tw.setTrafficFlag('gt25-roads', true);
assert.equal(tw.trafficWashOn(), true);
const washed = tw.washTone('#00ff00');
assert.notEqual(washed, '#00ff00');
tw.setTrafficFlag('gt25-roads', false);
assert.equal(tw.trafficWashOn(), false);
assert.equal(tw.washTone('#00ff00'), '#00ff00');
assert.equal(events, 2, 'phát sự kiện khi bật và khi tắt');

console.log('test-gt-dim-veil-b2: ok');

