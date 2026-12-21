// Danh sách điểm HTXH trên bản đồ MapLibre theo khung nhìn HT / QH — khớp Leaflet renderGroupedPoints:
// bản đồ chính = hiện trạng (rawDataList); xem QH không chia đôi = kịch bản quy hoạch (getPlanScenarioList);
// chia đôi: bên trái (#map chính) là hiện trạng, bên phải là quy hoạch.
import { state, getPlanScenarioList } from '../state.js';
import { getViewMode, isSplitOn } from '../planMap.js';

export function htPointsForView() {
  try {
    if (!isSplitOn() && getViewMode() === 'QH') return getPlanScenarioList();
  } catch { /* planMap chưa sẵn sàng → hiện trạng */ }
  return state.rawDataList || [];
}
