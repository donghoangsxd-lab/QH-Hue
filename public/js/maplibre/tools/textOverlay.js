/**
 * Chữ phác thảo trên MapLibre: marker HTML + editor textarea (khớp UX Leaflet).
 * Hỗ trợ khóa cỡ theo tỷ lệ bản đồ + khung box/callout + kéo tip/box (chuột phải ≥5px hoặc chuột trái).
 */
import {
  textHtml,
  TEXT_SIZES,
  textDisplayPx,
  normalizeBoxStyle,
  normalizePointerLngLat,
  defaultPointerLngLat,
  classifyTextRightClickTarget,
  buildCalloutBubblePath,
  DEFAULT_BOX_FILL,
  DEFAULT_BOX_OPACITY,
  TEXT_RIGHT_DRAG_THRESHOLD_PX,
  rightClickDragPastThreshold,
} from './sketchModel.js';

function placeAt(map, el, lngLat) {
  const p = map.project([lngLat.lng, lngLat.lat]);
  el.style.left = `${p.x}px`;
  el.style.top = `${p.y}px`;
}

function currentZoom(map) {
  try {
    return map.getZoom();
  } catch {
    return 0;
  }
}

function boxFillCss(item) {
  if (item?.boxFill) return item.boxFill;
  const op = item?.boxOpacity != null ? +item.boxOpacity : DEFAULT_BOX_OPACITY;
  if (Number.isFinite(op) && op !== DEFAULT_BOX_OPACITY) {
    return `rgba(255,255,255,${Math.max(0, Math.min(1, op))})`;
  }
  return DEFAULT_BOX_FILL;
}

/**
 * @param {object} map
 * @param {object} hooks
 */
export function createTextOverlay(map, hooks = {}) {
  const host = document.createElement('div');
  host.className = 'maplibre-sketch-texts';
  host.style.cssText = 'position:absolute;inset:0;pointer-events:none;z-index:4;overflow:hidden;';
  const container = map.getContainer();
  container.style.position = container.style.position || 'relative';
  container.appendChild(host);

  /** @type {Map<string, { el: HTMLElement, tipEl: HTMLElement|null, stemEl: SVGElement|null, stemPath: SVGPathElement|null, item: object }>} */
  const markers = new Map();
  let editor = null;
  /**
   * @type {{
   *   id: string,
   *   mode: 'tip'|'box',
   *   pointerId?: number,
   *   button: number,
   *   startX: number,
   *   startY: number,
   *   activated: boolean
   * }|null}
   */
  let frameDrag = null;
  /** Sau pointerup chuột phải: true nếu đã kéo ≥ ngưỡng → contextmenu phải bị nuốt. */
  let lastRightDragActivated = false;

  function endFrameDrag(commit) {
    if (!frameDrag) return;
    const drag = frameDrag;
    frameDrag = null;
    host.classList.remove('sketch-text-frame-dragging');
    map.dragPan?.enable?.();
    window.removeEventListener('pointermove', onFramePointerMove, true);
    window.removeEventListener('pointerup', onFramePointerUp, true);
    window.removeEventListener('pointercancel', onFramePointerUp, true);
    window.removeEventListener('keydown', onFrameKey, true);
    if (drag.button === 2) {
      lastRightDragActivated = !!drag.activated;
      // contextmenu thường sau pointerup — giữ cờ đến hết tick hiện tại.
      setTimeout(() => { lastRightDragActivated = false; }, 0);
    }
    if (commit && drag.activated) hooks.onFrameDragEnd?.(drag.id);
    else if (drag.activated) hooks.onFrameDragCancel?.(drag.id);
  }

  function onFrameKey(e) {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      endFrameDrag(false);
    }
  }

  function activateFrameDrag() {
    if (!frameDrag || frameDrag.activated) return;
    frameDrag.activated = true;
    host.classList.add('sketch-text-frame-dragging');
    map.dragPan?.disable?.();
    hooks.onFrameDragStart?.(frameDrag.id, frameDrag.mode);
  }

  function onFramePointerMove(e) {
    if (!frameDrag) return;
    const dx = e.clientX - frameDrag.startX;
    const dy = e.clientY - frameDrag.startY;
    if (!frameDrag.activated) {
      const need = frameDrag.button === 2 ? TEXT_RIGHT_DRAG_THRESHOLD_PX : TEXT_RIGHT_DRAG_THRESHOLD_PX;
      if (!rightClickDragPastThreshold(dx, dy, need)) {
        // Dưới ngưỡng: không dịch vị trí/khung dù 1px.
        return;
      }
      activateFrameDrag();
    }
    e.preventDefault();
    const rect = container.getBoundingClientRect();
    let ll;
    try {
      const u = map.unproject([e.clientX - rect.left, e.clientY - rect.top]);
      ll = { lng: u.lng, lat: u.lat };
    } catch {
      return;
    }
    hooks.onFrameDragMove?.(frameDrag.id, frameDrag.mode, ll);
  }

  function onFramePointerUp(e) {
    if (!frameDrag) return;
    const btn = frameDrag.button;
    if (e.type === 'pointerup' || e.type === 'pointercancel') {
      if (e.type !== 'pointercancel' && e.button !== btn) return;
    }
    e.preventDefault();
    e.stopPropagation();
    const activated = frameDrag.activated;
    endFrameDrag(activated);
  }

  /**
   * Bắt đầu kéo tip/box. Chuột phải: chỉ dịch sau ≥ TEXT_RIGHT_DRAG_THRESHOLD_PX.
   * Chuột trái: cùng ngưỡng để click/dblclick vẫn hoạt động.
   */
  function beginFrameDrag(id, mode, ev, opts = {}) {
    if (!id || (mode !== 'tip' && mode !== 'box')) return false;
    endFrameDrag(false);
    const button = ev?.button != null ? ev.button : 2;
    const threshold = opts.threshold != null
      ? +opts.threshold
      : TEXT_RIGHT_DRAG_THRESHOLD_PX;
    frameDrag = {
      id,
      mode,
      pointerId: ev?.pointerId,
      button,
      startX: ev?.clientX ?? 0,
      startY: ev?.clientY ?? 0,
      activated: threshold <= 0
    };
    if (frameDrag.activated) {
      host.classList.add('sketch-text-frame-dragging');
      map.dragPan?.disable?.();
      hooks.onFrameDragStart?.(id, mode);
    }
    window.addEventListener('pointermove', onFramePointerMove, true);
    window.addEventListener('pointerup', onFramePointerUp, true);
    window.addEventListener('pointercancel', onFramePointerUp, true);
    window.addEventListener('keydown', onFrameKey, true);
    return true;
  }

  /** API cũ — kéo chuột phải tip/box (có ngưỡng). */
  function beginRightClickDrag(id, mode, ev) {
    return beginFrameDrag(id, mode, ev, { threshold: TEXT_RIGHT_DRAG_THRESHOLD_PX });
  }

  function wasRightDragActivated() {
    return !!(lastRightDragActivated || (frameDrag && frameDrag.button === 2 && frameDrag.activated));
  }

  function closeEditor(commit) {
    if (!editor) return;
    const ed = editor;
    editor = null;
    const text = (ed.ta.value || '').replace(/\s+$/, '');
    if (ed.boxSel) {
      ed.style.boxStyle = normalizeBoxStyle(ed.boxSel.value);
    }
    ed.panel?.remove();
    if (!ed.panel) ed.ta.remove();
    if (commit && text.trim()) {
      if (ed.itemId) hooks.onCommitEdit?.(ed.itemId, text, ed.style);
      else hooks.onPlace?.(ed.lngLat, text, ed.style);
    } else if (!commit) {
      hooks.onCancelPlace?.();
    }
  }

  function openEditor(lngLat, opts = {}) {
    closeEditor(false);
    const isEdit = !!opts.itemId;
    const panel = document.createElement('div');
    panel.className = 'sketch-text-edit-panel maplibre-sketch-text-edit-panel';
    panel.style.cssText = 'position:absolute;z-index:1000;display:flex;flex-direction:column;gap:4px;pointer-events:auto;transform:translate(-50%,-50%);';

    let boxSel = null;
    if (isEdit) {
      boxSel = document.createElement('select');
      boxSel.className = 'sketch-text-edit-box-style';
      boxSel.setAttribute('aria-label', 'Kiểu khung chữ');
      boxSel.innerHTML = [
        '<option value="none">Không khung</option>',
        '<option value="box">Khung hộp</option>',
        '<option value="callout">Callout mũi nhọn</option>'
      ].join('');
      boxSel.value = normalizeBoxStyle(opts.boxStyle);
      panel.appendChild(boxSel);
    }

    const ta = document.createElement('textarea');
    ta.className = 'sketch-text-editor maplibre-sketch-text-editor';
    ta.value = opts.text || '';
    ta.rows = 1;
    const sizePx = opts.sizePx || 16;
    const color = opts.color || '#22d3ee';
    const mapLock = !!(opts.scaleWithMap || opts.mapLock);
    const baseZoom = opts.baseZoom != null ? +opts.baseZoom : currentZoom(map);
    let displayPx = sizePx;
    if (mapLock) {
      displayPx = textDisplayPx({
        sizePx,
        scaleWithMap: true,
        mapLock: true,
        baseZoom,
        heightM: opts.heightM,
        pts: [{ lat: lngLat.lat, lng: lngLat.lng }]
      }, currentZoom(map));
    }
    ta.style.color = color;
    ta.style.fontSize = `${displayPx}px`;
    ta.style.fontWeight = opts.bold ? '700' : '400';
    ta.style.fontStyle = opts.italic ? 'italic' : 'normal';
    ta.style.textDecoration = opts.underline ? 'underline' : 'none';
    ta.style.pointerEvents = 'auto';
    ta.style.position = 'relative';
    panel.appendChild(ta);
    host.appendChild(panel);
    placeAt(map, panel, lngLat);
    editor = {
      ta,
      panel,
      boxSel,
      lngLat: { ...lngLat },
      itemId: opts.itemId || null,
      style: {
        color,
        sizePx,
        bold: !!opts.bold,
        italic: !!opts.italic,
        underline: !!opts.underline,
        mapLock,
        scaleWithMap: mapLock,
        baseZoom: mapLock ? baseZoom : undefined,
        heightM: opts.heightM,
        boxStyle: normalizeBoxStyle(opts.boxStyle),
        pointerLngLat: normalizePointerLngLat(opts.pointerLngLat)
      }
    };
    boxSel?.addEventListener('change', () => {
      if (!editor || editor.boxSel !== boxSel) return;
      editor.style.boxStyle = normalizeBoxStyle(boxSel.value);
    });
    ta.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        closeEditor(false);
        return;
      }
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        e.stopPropagation();
        closeEditor(true);
      }
    });
    const maybeCommitOnBlur = () => {
      setTimeout(() => {
        if (editor?.ta !== ta) return;
        const ae = document.activeElement;
        if (editor.panel?.contains(ae)) return;
        closeEditor(true);
      }, 120);
    };
    ta.addEventListener('blur', maybeCommitOnBlur);
    boxSel?.addEventListener('blur', maybeCommitOnBlur);
    setTimeout(() => {
      ta.focus();
      ta.setSelectionRange(ta.value.length, ta.value.length);
    }, 0);
    return ta;
  }

  /** Đổi kiểu ngay trên ô đang gõ, rồi trả con trỏ về ô để blur không ghi chữ sớm. */
  function applyEditorStyle(patch = {}) {
    if (!editor) return;
    const { ta, style, boxSel, lngLat } = editor;
    for (const k of ['color', 'sizePx', 'bold', 'italic', 'underline']) {
      if (patch[k] != null) style[k] = patch[k];
    }
    if (patch.boxStyle != null) {
      style.boxStyle = normalizeBoxStyle(patch.boxStyle);
      if (boxSel) boxSel.value = style.boxStyle;
    }
    if (patch.scaleWithMap != null) {
      style.scaleWithMap = !!patch.scaleWithMap;
      style.mapLock = style.scaleWithMap;
    }
    if (patch.sizePx != null || patch.scaleWithMap != null) {
      style.baseZoom = style.scaleWithMap ? currentZoom(map) : undefined;
      style.heightM = undefined;
    }
    ta.style.color = style.color;
    ta.style.fontWeight = style.bold ? '700' : '400';
    ta.style.fontStyle = style.italic ? 'italic' : 'normal';
    ta.style.textDecoration = style.underline ? 'underline' : 'none';
    ta.style.fontSize = `${style.scaleWithMap
      ? textDisplayPx({ ...style, pts: [lngLat] }, currentZoom(map))
      : style.sizePx}px`;
    ta.focus();
  }

  function ensureCalloutChrome(row) {
    if (!row.stemEl) {
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg.classList.add('sketch-text-callout-bubble');
      svg.setAttribute('aria-hidden', 'true');
      svg.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;overflow:visible;z-index:1;';
      const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      path.setAttribute('fill', DEFAULT_BOX_FILL);
      path.setAttribute('stroke', 'rgba(15,23,42,0.75)');
      path.setAttribute('stroke-width', '1.5');
      path.setAttribute('stroke-linejoin', 'round');
      svg.appendChild(path);
      host.appendChild(svg);
      row.stemEl = svg;
      row.stemPath = path;
    }
    if (!row.tipEl) {
      const tip = document.createElement('button');
      tip.type = 'button';
      tip.className = 'sketch-text-tip-handle';
      tip.dataset.sketchTextHit = 'tip';
      tip.setAttribute('aria-label', 'Đầu mũi nhọn callout — kéo để di chuyển');
      tip.title = 'Kéo: di chuyển mũi nhọn · Chuột phải ngắn: menu';
      tip.style.cssText = 'position:absolute;width:14px;height:14px;margin:0;padding:0;border-radius:50%;border:2px solid #0f172a;background:#38bdf8;box-shadow:0 0 0 2px #fff;transform:translate(-50%,-50%);pointer-events:auto;cursor:crosshair;z-index:2;';
      tip.addEventListener('contextmenu', (e) => {
        e.preventDefault();
      });
      tip.addEventListener('pointerdown', (e) => {
        if (e.button !== 0) return;
        const id = tip.dataset.sketchId;
        if (!id) return;
        e.preventDefault();
        e.stopPropagation();
        hooks.onSelect?.(id);
        beginFrameDrag(id, 'tip', e, { threshold: TEXT_RIGHT_DRAG_THRESHOLD_PX });
      });
      host.appendChild(tip);
      row.tipEl = tip;
    }
  }

  function clearCalloutChrome(row) {
    row.tipEl?.remove();
    row.stemEl?.remove();
    row.tipEl = null;
    row.stemEl = null;
    row.stemPath = null;
  }

  function paintMarker(row, selectedId, hoveredId) {
    const it = row.item;
    const zoom = currentZoom(map);
    const displayPx = textDisplayPx(it, zoom);
    const picked = selectedId === it.id;
    const hovered = !picked && hoveredId === it.id;
    const bodyClass = [
      'sketch-text-body',
      picked ? 'sketch-picked' : '',
      picked ? 'sketch-edge' : '',
      hovered ? 'sketch-hover' : ''
    ].filter(Boolean).join(' ');
    row.el.innerHTML = textHtml(it.text, it.color || '#22d3ee', displayPx, it)
      .replace(/class="sketch-text-body"/g, `class="${bodyClass}"`);
    row.el.dataset.sketchId = it.id;
    row.el.dataset.boxStyle = normalizeBoxStyle(it.boxStyle);
    row.el.classList.toggle('is-hover', hovered);
    row.el.classList.toggle('is-picked', picked);

    const p = it.pts?.[0];
    if (p) placeAt(map, row.el, p);

    const boxStyle = normalizeBoxStyle(it.boxStyle);
    const showChrome = boxStyle === 'callout' && (selectedId === it.id || hooks.showCalloutHandles?.() !== false);
    if (boxStyle === 'callout') {
      ensureCalloutChrome(row);
      let tip = normalizePointerLngLat(it.pointerLngLat);
      if (!tip && p) {
        tip = defaultPointerLngLat(p, it.sizePx);
        it.pointerLngLat = tip;
      }
      if (tip && p) {
        placeAt(map, row.tipEl, tip);
        row.tipEl.dataset.sketchId = it.id;
        row.tipEl.hidden = !(showChrome || selectedId === it.id || host.matches('.maplibre-sketch-texts--editing'));
        const tp = map.project([p.lng, p.lat]);
        const tipP = map.project([tip.lng, tip.lat]);
        const halfW = Math.max(18, row.el.offsetWidth / 2);
        const halfH = Math.max(10, row.el.offsetHeight / 2);
        const baseHalf = Math.max(6, Math.min(14, displayPx * 0.45));
        const d = buildCalloutBubblePath({
          cx: tp.x,
          cy: tp.y,
          halfW,
          halfH,
          tipX: tipP.x,
          tipY: tipP.y,
          radius: 8,
          baseHalf
        });
        row.stemPath.setAttribute('d', d);
        row.stemPath.setAttribute('fill', boxFillCss(it));
        row.stemEl.style.display = '';
      }
    } else {
      clearCalloutChrome(row);
    }
  }

  function sync(items, selectedId, hoveredId) {
    const texts = (items || []).filter((it) => it.tool === 'text');
    const keep = new Set(texts.map((it) => it.id));
    for (const [id, row] of markers) {
      if (!keep.has(id)) {
        clearCalloutChrome(row);
        row.el.remove();
        markers.delete(id);
      }
    }
    for (const it of texts) {
      let row = markers.get(it.id);
      if (!row) {
        const el = document.createElement('div');
        el.className = 'sketch-text maplibre-sketch-text';
        el.style.cssText = 'position:absolute;transform:translate(-50%,-50%);pointer-events:auto;cursor:pointer;z-index:2;';
        el.dataset.sketchId = it.id;
        el.addEventListener('mouseenter', () => {
          hooks.onHover?.(it.id);
        });
        el.addEventListener('mouseleave', () => {
          if (hooks.getHoveredId?.() === it.id) hooks.onHover?.(null);
        });
        el.addEventListener('click', (e) => {
          if (frameDrag?.activated || lastRightDragActivated) {
            e.preventDefault();
            e.stopPropagation();
            return;
          }
          e.stopPropagation();
          hooks.onSelect?.(it.id);
        });
        el.addEventListener('dblclick', (e) => {
          e.stopPropagation();
          e.preventDefault();
          const p = it.pts?.[0];
          if (!p) return;
          const live = markers.get(it.id)?.item || it;
          openEditor(p, {
            itemId: live.id,
            text: live.text,
            color: live.color,
            sizePx: live.sizePx,
            bold: live.bold,
            italic: live.italic,
            underline: live.underline,
            mapLock: live.mapLock,
            scaleWithMap: live.scaleWithMap,
            baseZoom: live.baseZoom,
            heightM: live.heightM,
            boxStyle: live.boxStyle,
            pointerLngLat: live.pointerLngLat
          });
        });
        el.addEventListener('contextmenu', (e) => {
          e.preventDefault();
        });
        el.addEventListener('pointerdown', (e) => {
          if (e.button !== 0) return;
          const hit = classifyTextRightClickTarget(e.target);
          if (hit !== 'box') return;
          const live = markers.get(it.id)?.item || it;
          const style = normalizeBoxStyle(live.boxStyle);
          if (style !== 'box' && style !== 'callout') return;
          // Chuột trái kéo khung/mũi — ngưỡng để click chọn vẫn chạy.
          hooks.onSelect?.(it.id);
          beginFrameDrag(it.id, 'box', e, { threshold: TEXT_RIGHT_DRAG_THRESHOLD_PX });
        });
        host.appendChild(el);
        row = { el, tipEl: null, stemEl: null, stemPath: null, item: it };
        markers.set(it.id, row);
      }
      row.item = it;
      paintMarker(row, selectedId, hoveredId);
    }
    if (editor?.lngLat) {
      placeAt(map, editor.panel || editor.ta, editor.lngLat);
      if (editor.style?.scaleWithMap || editor.style?.mapLock) {
        const px = textDisplayPx({
          ...editor.style,
          pts: [editor.lngLat]
        }, currentZoom(map));
        editor.ta.style.fontSize = `${px}px`;
      }
    }
  }

  function onMove() {
    for (const [, row] of markers) {
      paintMarker(row, hooks.getSelectedId?.() ?? null, hooks.getHoveredId?.() ?? null);
    }
    if (editor?.lngLat) {
      placeAt(map, editor.panel || editor.ta, editor.lngLat);
      if (editor.style?.scaleWithMap || editor.style?.mapLock) {
        const px = textDisplayPx({
          ...editor.style,
          pts: [editor.lngLat]
        }, currentZoom(map));
        editor.ta.style.fontSize = `${px}px`;
      }
    }
  }

  map.on('move', onMove);
  map.on('zoom', onMove);
  map.on('rotate', onMove);
  map.on('pitch', onMove);

  return {
    sync,
    openEditor,
    closeEditor,
    applyEditorStyle,
    isEditing: () => !!editor,
    isFrameDragging: () => !!(frameDrag && frameDrag.activated),
    beginRightClickDrag,
    beginFrameDrag,
    endFrameDrag,
    wasRightDragActivated,
    classifyHit: classifyTextRightClickTarget,
    TEXT_SIZES,
    destroy() {
      endFrameDrag(false);
      closeEditor(false);
      map.off('move', onMove);
      map.off('zoom', onMove);
      map.off('rotate', onMove);
      map.off('pitch', onMove);
      for (const [, row] of markers) {
        clearCalloutChrome(row);
        row.el.remove();
      }
      markers.clear();
      host.remove();
    }
  };
}
