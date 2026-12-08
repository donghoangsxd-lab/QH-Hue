/** Phân loại highway OSM → walk/vehicle, bề rộng ước lượng, mã lớp. */

export const CLASS_NAMES = [
  'motorway', 'trunk', 'primary', 'secondary', 'tertiary',
  'residential', 'living_street', 'unclassified', 'service',
  'pedestrian', 'footway', 'path', 'cycleway', 'track',
  'custom_kiet', 'plan_centreline', 'unknown'
];

const CLASS_INDEX = Object.fromEntries(CLASS_NAMES.map((n, i) => [n, i]));

/** Bề rộng mặc định (m) theo lớp — ước lượng khi thiếu width/lanes (không phải QCVN). */
const DEFAULT_WIDTH = {
  motorway: 14, trunk: 12, primary: 10, secondary: 8, tertiary: 7,
  residential: 5, living_street: 4, unclassified: 5, service: 3.5,
  pedestrian: 4, footway: 2, path: 1.5, cycleway: 2.5, track: 3,
  custom_kiet: 3, plan_centreline: 8, unknown: 5
};

const SKIP = /^(construction|proposed|planned|abandoned|disused|razed|raceway|bus_guideway|platform|corridor|elevator|escape|via_ferrata)$/;

const ALLEY_NAME = /^(kiệt|kiet|hẻm|ngõ|ngách)(\s|$)/i;

export function classIndex(name) {
  return CLASS_INDEX[name] ?? CLASS_INDEX.unknown;
}

export function widthOf(tags = {}, clsName) {
  const w = Number(tags.width);
  if (Number.isFinite(w) && w > 0) return w;
  const lanes = Number(tags.lanes);
  if (Number.isFinite(lanes) && lanes > 0) return Math.max(3, lanes * 3.25);
  return DEFAULT_WIDTH[clsName] || DEFAULT_WIDTH.unknown;
}

/**
 * @returns null nếu bỏ qua, hoặc { cls, walk, vehicle, width, oneway }
 */
export function classifyWay(tags = {}) {
  const hw = String(tags.highway || '');
  if (!hw || SKIP.test(hw)) return null;

  const alley = ALLEY_NAME.test(String(tags.name || '').normalize('NFC').trim())
    || tags.service === 'alley';

  let cls = 'unknown';
  let walk = true;
  let vehicle = true;

  if (hw === 'motorway' || hw === 'motorway_link') {
    cls = 'motorway'; walk = tags.foot === 'yes'; vehicle = true;
  } else if (hw === 'trunk' || hw === 'trunk_link') {
    cls = 'trunk';
  } else if (hw === 'primary' || hw === 'primary_link') {
    cls = 'primary';
  } else if (hw === 'secondary' || hw === 'secondary_link') {
    cls = 'secondary';
  } else if (hw === 'tertiary' || hw === 'tertiary_link') {
    cls = 'tertiary';
  } else if (hw === 'residential') {
    cls = alley ? 'custom_kiet' : 'residential';
  } else if (hw === 'living_street') {
    cls = 'living_street';
  } else if (hw === 'unclassified') {
    cls = 'unclassified';
  } else if (hw === 'service') {
    cls = alley ? 'custom_kiet' : 'service';
    if (/^(parking_aisle|driveway)$/.test(tags.service || '') && !alley) return null;
  } else if (hw === 'pedestrian') {
    cls = 'pedestrian'; vehicle = false;
  } else if (hw === 'footway' || hw === 'steps') {
    cls = 'footway'; vehicle = false;
  } else if (hw === 'path') {
    cls = 'path'; vehicle = tags.motor_vehicle === 'yes' || tags.motorcycle === 'yes';
  } else if (hw === 'cycleway') {
    cls = 'cycleway'; vehicle = false; walk = tags.foot !== 'no';
  } else if (hw === 'track') {
    cls = 'track';
  } else {
    cls = 'unknown';
  }

  if (tags.foot === 'no') walk = false;
  if (tags.motor_vehicle === 'no' || tags.access === 'no') vehicle = vehicle && false;
  if (tags.highway === 'path' && tags.bicycle === 'designated') walk = tags.foot !== 'no';

  if (!walk && !vehicle) return null;

  const oneway = tags.oneway === 'yes' || tags.oneway === '1' || tags.oneway === 'true'
    || tags['oneway:motorcar'] === 'yes';

  return {
    cls,
    clsId: classIndex(cls),
    walk,
    vehicle,
    width: widthOf(tags, cls),
    oneway: oneway && vehicle // oneway chỉ áp cho xe; đi bộ vẫn 2 chiều
  };
}

/**
 * Nhóm vẽ roads/v2 (wardRoads.roadDrawGroup): 
 * 1 = trục chính, 2 = đường phố có tên, 0 = kiệt/nhỏ, 3 = xe đạp.
 * Bucket không lưu width/highway thô — suy bề rộng từ nhóm (khớp mặc định classifyWay).
 */
export function classifyGroup(group) {
  const g = Number(group);
  if (g === 1) return { cls: 'primary', clsId: classIndex('primary'), walk: true, vehicle: true, width: 10, oneway: false };
  if (g === 2) return { cls: 'residential', clsId: classIndex('residential'), walk: true, vehicle: true, width: 5, oneway: false };
  if (g === 3) return { cls: 'cycleway', clsId: classIndex('cycleway'), walk: true, vehicle: false, width: 2.5, oneway: false };
  return { cls: 'custom_kiet', clsId: classIndex('custom_kiet'), walk: true, vehicle: true, width: 3, oneway: false };
}

export function classifyCustom(typeOrGroup) {
  // custom.json dùng g (nhóm vẽ); fixture cũ dùng type
  return classifyGroup(typeOrGroup);
}

export function classifyPlanCentreline(props = {}) {
  const bag = `${props.c || ''} ${props.cap || ''} ${props.name || ''}`.toLowerCase();
  let cls = 'plan_centreline';
  let width = 8;
  if (/\bct\b|cao.?toc/.test(bag)) { width = 14; }
  else if (/\bql\b|quoc.?lo/.test(bag)) { width = 12; }
  else if (/\bdt\b|tinh/.test(bag)) { width = 10; }
  else if (/dothi|do thi/.test(bag)) { width = 9; }
  else if (/\bkv\b|khu.?vuc/.test(bag)) { width = 7; }
  return {
    cls,
    clsId: classIndex(cls),
    walk: true,
    vehicle: true,
    width,
    oneway: false
  };
}
