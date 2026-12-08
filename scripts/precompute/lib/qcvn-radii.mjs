/**
 * Đọc bán kính QCVN từ bảng app hiện có (config/constants.js) — không invent giá trị.
 */
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '../../..');
const require = createRequire(import.meta.url);
const constants = require(path.join(root, 'config/constants.js'));

/** Bảng bán kính tĩnh để ghi vào artifact (đối chiếu). */
export function qcvnRadiusTable() {
  const urban = {};
  for (const [k, v] of Object.entries(constants.urbanInfraConfig || {})) {
    urban[k] = { label: v.label, radius: v.radius, minSize: v.minSize };
  }
  const unit = {};
  for (const [k, v] of Object.entries(constants.unitInfraConfig || {})) {
    unit[k] = { label: v.label, radius: v.radius, minSize: v.minSize };
  }
  const network = {};
  for (const [k, v] of Object.entries(constants.networkConfig || {})) {
    network[k] = { label: v.label, radius: v.radius };
  }
  const parks = (constants.PARK_TIERS || []).map(t => ({
    key: t.key, label: t.label, minArea: t.minArea, radius: t.radius, urban: t.urban
  }));
  return {
    source: 'config/constants.js',
    standardRadius: 'constants.standardRadius(item, profile)',
    defaultRadius: 'constants.defaultRadius(item)',
    ruralUnitRadius: 2000,
    ruralUnitCodes: ['3-MN', '4-TH', '5-THCS', '7-YT', '8-VH', '9-TM'],
    codesToCheck: constants.CODES_TO_CHECK || [],
    urban,
    unit,
    network,
    parks,
    isochrone: constants.ISOCHRONE_CONFIG || null
  };
}

export function radiusForItem(item, profile) {
  const p = profile || constants.wardProfile(item && item.ward);
  return constants.standardRadius(item, p);
}

export function wardProfile(name) {
  return constants.wardProfile(name);
}

export function isApproved(status) {
  return constants.isApprovedStatus(status);
}

export { constants };
