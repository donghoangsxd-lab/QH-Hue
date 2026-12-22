/**
 * Chữ phác thảo trên MapLibre: marker HTML + editor textarea (khớp UX Leaflet).
 * Hỗ trợ khóa cỡ theo tỷ lệ bản đồ + khung box/callout + kéo chuột phải tip/box.
 */
import {
  textHtml,
  TEXT_SIZES,
  textDisplayPx,
  isTextScaleWithMap,
  normalizeBoxStyle,
  normalizePointerLngLat,
  defaultPointerLngLat,
  classifyTextRightClickTarget,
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

/** Điểm neo stem trên cạnh hộp gần tip (tọa độ px tương đối tâm hộp). */
function nearestBoxEdgePoint(halfW, halfH, tipDx, tipDy) {
  const x = tipDx;
  const y = tipDy;
  const candidates = [
    { x: Math.max(-halfW, Math.min(halfW, x)), y: -halfH },
    { x: Math.max(-halfW, Math.min(halfW, x)), y: halfH },
    { x: -halfW, y: Math.max(-halfH, Math.min(halfH, y)) },
    { x: halfW, y: Math.max(-halfH, Math.min(halfH, y)) }
  ];
  let best = candidates[0];
  let bestD = Infinity;
  for (const c of candidates) {
    const d = (c.x - x) ** 2 + (c.y - y) ** 2;
    if (d < bestD) {
      bestD = d;
      best = c;
    }
  }
  return best;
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

  /** @type {Map<string, { el: HTMLElement, tipEl: HTMLElement|null, stemEl: SVGElement|null, item: object }>} */
  const markers = new Map();
  let editor = null;
  /** @type {{ id: string, mode: 'tip'|'box', pointerId?: number }|null} */
  let frameDrag = null;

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
    if (commit) hooks.onFrameDragEnd?.(drag.id);
    else hooks.onFrameDragCancel?.(drag.id);
  }

  function onFrameKey(e) {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      endFrameDrag(false);
    }
  }

  function onFramePointerMove(e) {
    if (!frameDrag) return;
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
    // Kết thúc rõ ràng bằng chuột trái (hoặc touch); bỏ qua thả nút phải vừa mở drag.
    if (e.type === 'pointerup' || e.type === 'pointercancel') {
      if (e.button === 2) return;
      if (e.button != null && e.button !== 0 && e.pointerType === 'mouse') return;
    }
    e.preventDefault();
    e.stopPropagation();
    endFrameDrag(true);
  }

  /**
   * Bắt đầu kéo tip hoặc box bằng chuột phải (gọi từ tools/index contextmenu).
   */
  function beginRightClickDrag(id, mode, ev) {
    if (!id || (mode !== 'tip' && mode !== 'box')) return false;
    endFrameDrag(false);
    frameDrag = { id, mode, pointerId: ev?.pointerId };
    host.classList.add('sketch-text-frame-dragging');
    map.dragPan?.disable?.();
    window.addEventListener('pointermove', onFramePointerMove, true);
    window.addEventListener('pointerup', onFramePointerUp, true);
    window.addEventListener('pointercancel', onFramePointerUp, true);
    window.addEventListener('keydown', onFrameKey, true);
    hooks.onFrameDragStart?.(id, mode);
    return true;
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
    // Đồng bộ UI tạo mới (#sketchTextBoxStyle): cho phép thêm/sửa/đổi/bỏ khung khi sửa chữ đã có.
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

  function ensureCalloutChrome(row) {
    if (!row.tipEl) {
      const tip = document.createElement('button');
      tip.type = 'button';
      tip.className = 'sketch-text-tip-handle';
      tip.dataset.sketchTextHit = 'tip';
      tip.setAttribute('aria-label', 'Đầu mũi nhọn callout — chuột phải để kéo');
      tip.title = 'Chuột phải: kéo đầu mũi nhọn';
      tip.style.cssText = 'position:absolute;width:14px;height:14px;margin:0;padding:0;border-radius:50%;border:2px solid #0f172a;background:#38bdf8;box-shadow:0 0 0 2px #fff;transform:translate(-50%,-50%);pointer-events:auto;cursor:crosshair;z-index:2;';
      tip.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        e.stopPropagation();
      });
      host.appendChild(tip);
      row.tipEl = tip;
    }
    if (!row.stemEl) {
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg.classList.add('sketch-text-callout-stem');
      svg.setAttribute('aria-hidden', 'true');
      svg.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;overflow:visible;z-index:1;';
      const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      path.setAttribute('fill', 'rgba(255,255,255,0.92)');
      path.setAttribute('stroke', 'rgba(15,23,42,0.75)');
      path.setAttribute('stroke-width', '1.5');
      svg.appendChild(path);
      host.appendChild(svg);
      row.stemEl = svg;
      row.stemPath = path;
    }
  }

  function clearCalloutChrome(row) {
    row.tipEl?.remove();
    row.stemEl?.remove();
    row.tipEl = null;
    row.stemEl = null;
    row.stemPath = null;
  }

  function paintMarker(row, selectedId) {
    const it = row.item;
    const zoom = currentZoom(map);
    const displayPx = textDisplayPx(it, zoom);
    const bodyClass = [
      'sketch-text-body',
      selectedId === it.id ? 'sketch-picked' : '',
      selectedId === it.id ? 'sketch-edge' : ''
    ].filter(Boolean).join(' ');
    row.el.innerHTML = textHtml(it.text, it.color || '#22d3ee', displayPx, it)
      .replace(/class="sketch-text-body"/g, `class="${bodyClass}"`);
    row.el.dataset.sketchId = it.id;
    row.el.dataset.boxStyle = normalizeBoxStyle(it.boxStyle);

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
        // Stem: tam giác từ cạnh hộp tới tip
        const tp = map.project([p.lng, p.lat]);
        const tipP = map.project([tip.lng, tip.lat]);
        const dx = tipP.x - tp.x;
        const dy = tipP.y - tp.y;
        const halfW = Math.max(18, row.el.offsetWidth / 2);
        const halfH = Math.max(10, row.el.offsetHeight / 2);
        const edge = nearestBoxEdgePoint(halfW, halfH, dx, dy);
        const baseHalf = Math.max(6, Math.min(14, displayPx * 0.45));
        // Vector vuông góc với hướng tip
        const len = Math.hypot(dx - edge.x, dy - edge.y) || 1;
        const ux = (dx - edge.x) / len;
        const uy = (dy - edge.y) / len;
        const px = -uy * baseHalf;
        const py = ux * baseHalf;
        const x0 = tp.x + edge.x + px;
        const y0 = tp.y + edge.y + py;
        const x1 = tp.x + edge.x - px;
        const y1 = tp.y + edge.y - py;
        row.stemPath.setAttribute(
          'd',
          `M ${x0} ${y0} L ${tipP.x} ${tipP.y} L ${x1} ${y1} Z`
        );
        row.stemEl.style.display = '';
      }
    } else {
      clearCalloutChrome(row);
    }
  }

  function sync(items, selectedId) {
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
        el.style.cssText = 'position:absolute;transform:translate(-50%,-50%);pointer-events:auto;cursor:pointer;';
        el.dataset.sketchId = it.id;
        el.addEventListener('click', (e) => {
          if (frameDrag) {
            e.preventDefault();
            e.stopPropagation();
            endFrameDrag(true);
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
          // Capture-phase tools handler ưu tiên; vẫn chặn menu trình duyệt nếu bubble tới đây.
          e.preventDefault();
        });
        host.appendChild(el);
        row = { el, tipEl: null, stemEl: null, stemPath: null, item: it };
        markers.set(it.id, row);
      }
      row.item = it;
      paintMarker(row, selectedId);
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
      paintMarker(row, hooks.getSelectedId?.() ?? null);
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
    isEditing: () => !!editor,
    isFrameDragging: () => !!frameDrag,
    beginRightClickDrag,
    endFrameDrag,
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

