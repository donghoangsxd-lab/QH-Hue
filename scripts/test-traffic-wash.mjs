import assert from 'node:assert/strict';
import { landParcelStyle, TT16_STYLES, TRAFFIC_LAND_WASH } from '../public/js/tt16Symbols.js';
import {
  mixWhite, noteTrafficLayer, replaceTrafficLayers, setTrafficFlag, trafficWashOn, washFillOpacity
} from '../public/js/trafficWash.js';
import { replaceLayers, setLayerFlag } from '../public/js/facetStore.js';

const raw = TT16_STYLES['O-NO'].color;
const off = landParcelStyle('DAT_O_Nhomnhao', { detailed: false, phase: 'QH', name: 'OHT.1' });
assert.equal(trafficWashOn(), false);
assert.equal(off.fillColor, raw);
assert.equal(off.color, raw);

noteTrafficLayer('chk_gt10', true);
const on = landParcelStyle('DAT_O_Nhomnhao', { detailed: false, phase: 'QH', name: 'OHT.1' });
assert.equal(trafficWashOn(), true);
assert.equal(on.opacity, off.opacity);
assert.equal(on.weight, off.weight);
assert.equal(on.fillColor, mixWhite(raw, TRAFFIC_LAND_WASH));
assert.equal(on.color, mixWhite(raw, TRAFFIC_LAND_WASH));
assert.equal(on.fillOpacity, washFillOpacity(off.fillOpacity));
assert.ok(on.fillOpacity > off.fillOpacity);
assert.ok(1 - on.fillOpacity < 1 - off.fillOpacity);
assert.notEqual(on.fillColor, raw);
assert.equal(TT16_STYLES['O-NO'].color, raw);

setTrafficFlag('gt-child', true);
noteTrafficLayer('chk_gt10', false);
assert.equal(trafficWashOn(), true);
setTrafficFlag('gt-child', false);
assert.equal(trafficWashOn(), false);
const back = landParcelStyle('DAT_O_Nhomnhao', { detailed: false, phase: 'QH', name: 'OHT.1' });
assert.equal(back.fillColor, raw);
assert.equal(back.fillOpacity, off.fillOpacity);

const gtOff = landParcelStyle('DAT_HTKT_DuongGT', { detailed: false, phase: 'QH' });
noteTrafficLayer('chk_gt10', true);
const gtOn = landParcelStyle('DAT_HTKT_DuongGT', { detailed: false, phase: 'QH' });
assert.equal(gtOn.stroke, false);
assert.equal(gtOn.fillOpacity, washFillOpacity(gtOff.fillOpacity));
assert.ok(gtOn.fillOpacity > gtOff.fillOpacity);
assert.equal(gtOn.fillColor, mixWhite(gtOff.fillColor));
noteTrafficLayer('chk_gt10', false);

noteTrafficLayer('chk_gt10', true);
assert.ok(Math.abs(washFillOpacity(0.4) - (1 - 0.6 * 0.45 * 0.45)) < 1e-9);
assert.equal(washFillOpacity(1), 1);
replaceTrafficLayers(['kept']);
assert.equal(trafficWashOn(), true);
replaceTrafficLayers([]);
assert.equal(trafficWashOn(), true);
noteTrafficLayer('chk_gt10', false);
assert.equal(trafficWashOn(), false);

assert.equal(mixWhite('#000000', 0.55), '#8c8c8c');
assert.equal(mixWhite('#ffffff', 0.55), '#ffffff');
assert.equal(mixWhite('red'), 'red');
assert.equal(TRAFFIC_LAND_WASH, 0.55);
assert.equal(washFillOpacity(0.4), 0.4);

replaceLayers([
  { id: 'gt-test', sector: 'giao-thong', kind: 'quy-hoach', level: 'QHPK', scheme: 's', name: 'GT', file: 'a.json' },
  { id: 'nuoc', sector: 'cap-nuoc', kind: 'quy-hoach', level: 'QHPK', scheme: 's', name: 'N', file: 'b.json' }
], 'test');
assert.equal(trafficWashOn(), false);
setLayerFlag('nuoc', true);
assert.equal(trafficWashOn(), false);
setLayerFlag('gt-test', true);
assert.equal(trafficWashOn(), true);
const washed = landParcelStyle('DAT_O_Nhomnhao', { detailed: false, phase: 'QH', name: 'OHT.1' });
assert.equal(washed.fillColor, mixWhite(raw));
assert.equal(washed.fillOpacity, washFillOpacity(off.fillOpacity));
setLayerFlag('gt-test', false);
assert.equal(trafficWashOn(), false);

console.log('test-traffic-wash: ok');
