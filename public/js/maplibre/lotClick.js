import { bindLandCardTabs } from '../lotPopup.js';
import { PROTO_PLANS } from './plans.js';
import { featurePriority, planningQueryLayers } from './planning.js';
import { QH756_PICK_LAYERS } from './qh756Pick.js';
import { protoLotPopupHtml } from './lotPopupHtml.js';
import { bindMapLibreGesture } from './gesture.js';
import { isZoomWindowGlOn } from './zoomWindowGl.js';
import { trafficWashOn } from '../trafficWash.js';
import { isMapClickLocked } from './sketchSession.js';
import { adjustHitAt, adjustLotFeatureAt } from './adjustGl.js';

let selected = null; // { source, id, sourceLayer }

function featureStateRef(source, id, sourceLayer) {
  // GeoJSON source không được kèm sourceLayer — MapLibre throw.
  const ref = { source, id };
  if (sourceLayer) ref.sourceLayer = sourceLayer;
  return ref;
}

function clearSelection(map) {
  if (!selected || !map) return;
  try {
    map.setFeatureState(
      featureStateRef(selected.source, selected.id, selected.sourceLayer),
      { selected: false }
    );
  } catch { /* source đã gỡ */ }
  selected = null;
}

function pickTopFeature(features, plans) {
  if (!features?.length) return null;
  let best = features[0];
  let bestScore = featurePriority(best, plans);
  for (let i = 1; i < features.length; i += 1) {
    const f = features[i];
    const score = featurePriority(f, plans);
    if (score > bestScore) {
      best = f;
      bestScore = score;
    }
  }
  return best;
}

function ensurePopupHost() {
  let host = document.getElementById('maplibreLotPopup');
  if (host) return host;
  host = document.createElement('div');
  host.id = 'maplibreLotPopup';
  host.className = 'land-lot-popup';
  host.style.cssText = [
    'position:absolute', 'z-index:5000', 'max-width:min(360px,92vw)',
    'pointer-events:auto', 'display:none'
  ].join(';');
  const mapEl = document.getElementById('map') || document.body;
  mapEl.style.position = mapEl.style.position || 'relative';
  mapEl.appendChild(host);
  return host;
}

function placePopup(host, point) {
  const pad = 12;
  const w = host.offsetWidth || 280;
  const h = host.offsetHeight || 200;
  const mapEl = document.getElementById('map');
  const mw = mapEl?.clientWidth || window.innerWidth;
  const mh = mapEl?.clientHeight || window.innerHeight;
  let left = point.x + pad;
  let top = point.y + pad;
  if (left + w > mw - 8) left = Math.max(8, point.x - w - pad);
  if (top + h > mh - 8) top = Math.max(8, point.y - h - pad);
  host.style.left = `${Math.round(left)}px`;
  host.style.top = `${Math.round(top)}px`;
  host.style.display = 'block';
}

export function bindLotClick(map, plans = PROTO_PLANS) {
  const host = ensurePopupHost();
  const layers = () => {
    const base = typeof planningQueryLayers === 'function' ? planningQueryLayers() : [];
    const qh756 = Array.isArray(QH756_PICK_LAYERS) ? QH756_PICK_LAYERS : [];
    return [...new Set([...base, ...qh756])].filter((id) => map.getLayer(id));
  };
  const gesture = bindMapLibreGesture(map);

  const onClick = (e) => {
    if (isMapClickLocked()) return;
    if (gesture.isDragClick()) return;
    // Nét ranh điều chỉnh: hồ sơ nhận click. Lô điều chỉnh: lots/index chọn như lô thường.
    if (adjustHitAt(map, e.point)) return;
    if (adjustLotFeatureAt(map, e.point)) return;
    if (isZoomWindowGlOn()) return;
    // Khi lớp giao thông đang bật (nền bị làm mờ), khóa chọn lô nền.
    if (trafficWashOn()) return;
    const feats = map.queryRenderedFeatures(e.point, { layers: layers() });
    const top = pickTopFeature(feats, plans);
    clearSelection(map);
    if (!top) {
      host.style.display = 'none';
      host.innerHTML = '';
      return;
    }
    const slug = String(top.source || '').replace(/^plan-/, '');
    const id = top.id ?? top.properties?.id ?? top.properties?.i;
    // Chỉ vector tile mới có source-layer; GeoJSON (CAD preview, axis…) để null.
    const sourceLayer = top.sourceLayer || top.layer?.['source-layer'] || null;
    if (id != null && top.source) {
      selected = { source: top.source, id, sourceLayer };
      try {
        map.setFeatureState(
          featureStateRef(top.source, id, sourceLayer),
          { selected: true }
        );
      } catch { /* */ }
    }
    const meta = plans.find((p) => p.slug === slug) || { slug, name: slug, level: 'qhpk' };
    host.innerHTML = protoLotPopupHtml(top.properties || {}, meta);
    bindLandCardTabs(host);
    placePopup(host, e.point);
  };

  map.on('click', onClick);
  map.getCanvas().addEventListener('mouseleave', () => {
    map.getCanvas().style.cursor = '';
  });

  return {
    clear() {
      clearSelection(map);
      host.style.display = 'none';
      host.innerHTML = '';
    },
    host,
    gesture
  };
}
