/**
 * Khôi phục tính năng Leaflet trên MapLibre: kiểm tra từng nhóm theo nguồn.
 * Không mở trình duyệt, không gọi API production.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

const app = read('public/js/app.js');
const host = read('public/js/maplibre/hostGl.js');
const admin = read('public/js/maplibre/adminHostGl.js');
const roads = read('public/js/customRoads.js');
const pop = read('public/js/popEdits.js');
const review = read('public/js/reviewQueue.js');
const sdd = read('public/js/schemeSddScan.js');
const parcel = read('public/js/parcelInfra.js');
const buildup = read('public/js/lotBuildup.js');
const lotOver = read('public/js/lotOver.js');
const shape = read('public/js/lotShapeEdit.js');
const edit = read('public/js/lotEdit.js');
const csd = read('public/js/csdProof.js');
const engine = read('public/js/mapEngine.js');
const island = read('public/js/islandFlags.js');
const qhc25 = read('public/js/qhc25Scale.js');
const qhcLayer = read('public/js/qhc2045Layer.js');
const sketch = read('public/js/maplibre/toolbarWire.js');
const tools = read('public/js/maplibre/tools/index.js');
const ctx = read('public/js/mapContext.js');
const lots = read('public/js/maplibre/lots/index.js');
const parcelCard = read('public/js/maplibre/lots/parcel.js');
const gba = read('public/js/gbaLayer.js');
const bldg = read('public/js/bldgDraw.js');
const lock = read('public/js/maplibre/sketchSession.js');
const stamp = read('public/js/landStamp.js');

assert.match(host, /export function mlReady/);
assert.match(admin, /export function initStampDotsGl/);
assert.match(admin, /lotMissingStampAttrs/);
assert.match(admin, /lotCode: props\.lotCode \|\| props\.ky_hieu/);
assert.doesNotMatch(admin, /lotCode: props\.n \|\| props\.ky_hieu/);
assert.match(stamp, /return !code && !floors && !cov && !far/);

// Boot MapLibre gắn lại phiên admin và các init từng bỏ qua.
assert.match(app, /restoreAdminSession\(\)/);
assert.match(app, /initSchemeSddScan\(\)/);
assert.match(app, /initWardCheck\(/);
assert.match(app, /initOsmImport\(/);
assert.match(app, /initParcelInfraImport\(/);
assert.match(app, /initLotEdit\(/);
assert.match(app, /initWardRoads\(\)/);
assert.match(app, /initCustomRoads\(\)/);
assert.match(app, /initPopEdits\(\)/);
assert.match(app, /initQhReview\(/);
assert.match(app, /initReviewQueue\(\)/);
assert.match(app, /initLotBuildup\(\)/);
assert.match(app, /initLotOver\(\)/);
assert.match(app, /initParcelInfra\(\)/);
assert.match(app, /initGbaLayer\(\)/);
assert.match(app, /initQhc25Scale\(\)/);
assert.match(app, /initStampDotsGl\(\)/);
assert.match(app, /addIslandFlagsGl\(\)/);
assert.match(app, /pickCoordinate/);
assert.match(app, /getWardFromPoint/);

// Từng tính năng: nhánh MapLibre khi map Leaflet = null.
assert.match(roads, /!map && mlReady\(\)/);
assert.match(pop, /!map && mlReady\(\)/);
assert.match(review, /showReviewPreviewGl/);
assert.match(sdd, /paintSddScansGl/);
assert.match(parcel, /paintParcelInfraGl/);
assert.match(buildup, /__maplibrePaintBuildup/);
assert.match(lotOver, /markLotOverGl/);
assert.match(shape, /__maplibreStartShapeEdit/);
assert.match(edit, /glMap/);
assert.match(csd, /__maplibrePaintCsdProof/);
assert.match(engine, /__maplibreInfra/);
assert.match(engine, /showIsochrone/);
assert.match(island, /addIslandFlagsGl/);
assert.match(qhc25, /data-qhc-info="25"/);
assert.match(qhcLayer, /data-qhc-info="10"/);
assert.match(lots, /attachAdminLotEdit/);
assert.match(lots, /popup\._map = map/);
assert.match(lots, /attachLotBuildup/);
assert.match(buildup, /addEventListener\('click', run, true\)/);
assert.match(parcelCard, /attachLotBuildup/);
assert.match(parcelCard, /data-lot-buildup-run/);
assert.match(parcelCard, /mountParcelAssign/);
assert.match(engine, /mapPixelSize/);
assert.match(sketch, /btnSketchClone/);
assert.match(sketch, /btnSketchTelex/);
assert.match(sketch, /btnSketchToInvest/);
assert.match(sketch, /syncSketchInvestBtn/);
assert.doesNotMatch(sketch, /lockSketchButtons/);
assert.match(tools, /densifySpline/);
assert.match(tools, /kind: kindKey === 'arrow'/);
assert.match(tools, /arrowHeadPts/);
assert.match(ctx, /cloneSelectionToSketchGl/);
assert.match(lock, /adminDrawMode \|\| state\.lotShapeEdit \|\| state\.isPickMode \|\| state\.gbaFloorEdit/);
assert.match(gba, /mlReady\(\)/);
assert.match(gba, /openGlHtmlPopup/);
assert.match(bldg, /paintBldgDraftGl/);
assert.match(bldg, /handleBldgDrawClick/);

console.log('test-maplibre-restore: ok');
