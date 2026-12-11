/**
 * Feature-state hover / selected (promoteId) + tập chọn nhiều lô.
 */

import { featureStableId, lotPickLevel } from './pick.js';
import { areaM2FromProps } from './area.js';

const SOURCE_LAYER_DEFAULT = 'lots';

export function createSelectionStore({
  map,
  sourceLayer = SOURCE_LAYER_DEFAULT,
  plans = []
} = {}) {
  /** @type {{ source: string, id: string|number }[]} */
  let selected = [];
  /** @type {{ source: string, id: string|number }|null} */
  let hovered = null;
  let pickLevel = null;
  let pickEpoch = 0;
  let lastKey = '';
  let lastAt = 0;

  function stateRef(source, id, featSourceLayer) {
    // GeoJSON (QHC25 vision): không có source-layer. Vector tile: 'lots'.
    const sl = featSourceLayer == null || featSourceLayer === ''
      ? null
      : featSourceLayer;
    if (sl) return { source, sourceLayer: sl, id };
    // Nguồn GeoJSON / không có source-layer — bỏ khóa sourceLayer (tránh setFeatureState chết).
    if (sourceLayer && source !== 'axis-qhc25-vision' && !String(source).includes('qhc25-vision')) {
      return { source, sourceLayer, id };
    }
    return { source, id };
  }

  function setState(ref, patch) {
    if (!map || !ref?.source || ref.id == null) return;
    try {
      map.setFeatureState(stateRef(ref.source, ref.id, ref.sourceLayer), patch);
    } catch { /* source đã gỡ / id không promote */ }
  }

  function clearHover() {
    if (!hovered) return;
    setState(hovered, { hover: false });
    hovered = null;
  }

  function setHover(feat) {
    const source = feat?.source;
    const id = feat?.id ?? feat?.properties?.i ?? feat?.properties?.id;
    if (source == null || id == null) {
      clearHover();
      return;
    }
    const sl = feat?.sourceLayer || feat?.layer?.['source-layer'] || null;
    if (hovered && hovered.source === source && hovered.id === id) return;
    clearHover();
    hovered = { source, id, sourceLayer: sl };
    setState(hovered, { hover: true });
  }

  function clearSelectedStates() {
    for (const ref of selected) setState(ref, { selected: false });
  }

  function applySelectedStates() {
    for (const ref of selected) setState(ref, { selected: true });
  }

  function clearAll() {
    clearHover();
    clearSelectedStates();
    selected = [];
    pickLevel = null;
  }

  function featRef(feat) {
    const source = feat?.source;
    const id = feat?.id ?? feat?.properties?.i ?? feat?.properties?.id;
    if (source == null || id == null) return null;
    const sl = feat?.sourceLayer || feat?.layer?.['source-layer'] || null;
    return {
      source,
      id,
      sourceLayer: sl,
      key: featureStableId(feat),
      feat,
      level: lotPickLevel(feat, plans)
    };
  }

  function isDebounced(key) {
    const now = (typeof performance !== 'undefined' ? performance.now() : Date.now());
    if (key && key === lastKey && now - lastAt < 150) return true;
    lastKey = key;
    lastAt = now;
    return false;
  }

  function isMultiPick(event, level) {
    const oe = event?.originalEvent || event;
    if (oe?.shiftKey) return true;
    if (selected.length < 2 || !pickLevel) return false;
    return level === pickLevel;
  }

  /**
   * @returns {'single'|'multi'|'empty'}
   */
  function applyClick(feat, event) {
    if (!feat) {
      pickEpoch += 1;
      clearAll();
      return 'empty';
    }
    const ref = featRef(feat);
    if (!ref) {
      pickEpoch += 1;
      clearAll();
      return 'empty';
    }
    if (isDebounced(ref.key)) return selected.length >= 2 ? 'multi' : 'single';

    if (isMultiPick(event, ref.level)) {
      pickEpoch += 1;
      if (pickLevel && pickLevel !== ref.level) {
        clearSelectedStates();
        selected = [];
      }
      pickLevel = ref.level;
      const i = selected.findIndex((x) => x.key === ref.key);
      if (i >= 0) {
        setState(selected[i], { selected: false });
        selected.splice(i, 1);
      } else {
        selected.push({ ...ref, key: ref.key });
        setState(ref, { selected: true });
      }
      if (!selected.length) {
        pickLevel = null;
        return 'empty';
      }
      return selected.length >= 2 ? 'multi' : 'single';
    }

    pickEpoch += 1;
    clearSelectedStates();
    selected = [{ ...ref, key: ref.key }];
    pickLevel = ref.level;
    applySelectedStates();
    return 'single';
  }

  function selectedLots() {
    return selected.map((row) => {
      const props = row.feat?.properties || {};
      return {
        key: row.key,
        source: row.source,
        id: row.id,
        level: row.level,
        props,
        feat: row.feat,
        areaM2: areaM2FromProps(props)
      };
    });
  }

  /** Cập nhật geometry/props đã ghép đủ mảnh tile (giữ cùng key/id). */
  function replaceFeats(feats) {
    const list = Array.isArray(feats) ? feats : [];
    for (const feat of list) {
      const ref = featRef(feat);
      if (!ref) continue;
      const i = selected.findIndex((x) => x.key === ref.key);
      if (i < 0) continue;
      selected[i] = { ...selected[i], ...ref, key: selected[i].key };
    }
  }

  return {
    clearAll,
    clearHover,
    setHover,
    applyClick,
    selectedLots,
    replaceFeats,
    get pickLevel() { return pickLevel; },
    get pickEpoch() { return pickEpoch; },
    get count() { return selected.length; }
  };
}
