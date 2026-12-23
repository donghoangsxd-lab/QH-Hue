/** ID nguồn / lớp — slot «Công cụ vẽ/đo» (§6), trên cùng trước slot-tools. */

export const TOOLS_SLOT = 'slot-tools';

export const SRC = Object.freeze({
  features: 'tools-features',
  draft: 'tools-draft',
  handles: 'tools-handles',
  snap: 'tools-snap'
});

export const LAYER = Object.freeze({
  fill: 'tools-fill',
  line: 'tools-line',
  lineDash: 'tools-line-dash',
  lineHalo: 'tools-line-halo',
  point: 'tools-point',
  draftFill: 'tools-draft-fill',
  draftLine: 'tools-draft-line',
  draftPoint: 'tools-draft-point',
  handle: 'tools-handle',
  handleMid: 'tools-handle-mid',
  snap: 'tools-snap-mark'
});

/** Khớp mapEngine.js MEASURE_* */
export const MEASURE_DUP_PX = 4;
export const MEASURE_CLOSE_PX = 10;
export const MEASURE_HIT_PX = 12;
export const VERTEX_HIT_PX = 16;
export const SELECT_HIT_PX = 18;

export const DEFAULT_SKETCH_COLOR = '#f43f5e';
export const MEASURE_COLOR = '#38bdf8';
export const PROFILE_COLOR = '#fb923c';
export const HOUSE_COLOR = '#fbbf24';
export const HANDLE_COLOR = '#f8fafc';
export const SNAP_COLOR = '#a3e635';

export const EMPTY_FC = Object.freeze({ type: 'FeatureCollection', features: [] });

/** Tên công cụ public → normalize */
export const TOOL_ALIASES = Object.freeze({
  distance: 'measure-distance',
  'measure-distance': 'measure-distance',
  measureDistance: 'measure-distance',
  profile: 'measure-profile',
  'measure-profile': 'measure-profile',
  measureProfile: 'measure-profile',
  area: 'measure-area',
  'measure-area': 'measure-area',
  measureArea: 'measure-area',
  point: 'sketch-point',
  'sketch-point': 'sketch-point',
  line: 'sketch-line',
  polyline: 'sketch-line',
  'sketch-line': 'sketch-line',
  polygon: 'sketch-polygon',
  'sketch-polygon': 'sketch-polygon',
  circle: 'sketch-circle',
  'sketch-circle': 'sketch-circle',
  text: 'sketch-text',
  'sketch-text': 'sketch-text',
  select: 'select',
  'edit-select': 'select',
  house: 'draw-house',
  'draw-house': 'draw-house',
  've-nha': 'draw-house',
  edit: 'edit-vertices',
  'edit-vertices': 'edit-vertices',
  handles: 'edit-vertices',
  // Palette Leaflet: spline/arrow tạm map đường (chưa densify/mũi trên GL)
  spline: 'sketch-line',
  arrow: 'sketch-line'
});

export const DRAW_TOOLS = new Set([
  'measure-distance',
  'measure-area',
  'measure-profile',
  'sketch-point',
  'sketch-line',
  'sketch-polygon',
  'sketch-circle',
  'draw-house'
]);

export const SESSION_TOOLS = new Set([
  ...DRAW_TOOLS,
  'sketch-text',
  'select',
  'edit-vertices'
]);

export const DEFAULT_SNAP_TOLERANCE_M = 2;
