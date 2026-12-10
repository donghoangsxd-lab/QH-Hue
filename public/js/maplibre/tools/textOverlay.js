/**
 * Chữ phác thảo trên MapLibre: marker HTML + editor textarea (khớp UX Leaflet).
 */
import { textHtml, TEXT_SIZES } from './sketchModel.js';

function placeAt(map, el, lngLat) {
  const p = map.project([lngLat.lng, lngLat.lat]);
  el.style.left = `${p.x}px`;
  el.style.top = `${p.y}px`;
}

/**
 * @param {object} map
 * @param {object} hooks
 * @param {(id: string) => void} [hooks.onSelect]
 * @param {(id: string, text: string) => void} [hooks.onCommitEdit]
 * @param {(id: string) => void} [hooks.onDelete]
 */
export function createTextOverlay(map, hooks = {}) {
  const host = document.createElement('div');
  host.className = 'maplibre-sketch-texts';
  host.style.cssText = 'position:absolute;inset:0;pointer-events:none;z-index:4;overflow:hidden;';
  const container = map.getContainer();
  container.style.position = container.style.position || 'relative';
  container.appendChild(host);

  /** @type {Map<string, { el: HTMLElement, item: object }>} */
  const markers = new Map();
  let editor = null;

  function closeEditor(commit) {
    if (!editor) return;
    const ed = editor;
    editor = null;
    const text = (ed.ta.value || '').replace(/\s+$/, '');
    ed.ta.remove();
    if (commit && text.trim()) {
      if (ed.itemId) hooks.onCommitEdit?.(ed.itemId, text);
      else hooks.onPlace?.(ed.lngLat, text, ed.style);
    } else if (!commit) {
      hooks.onCancelPlace?.();
    }
  }

  function openEditor(lngLat, opts = {}) {
    closeEditor(false);
    const ta = document.createElement('textarea');
    ta.className = 'sketch-text-editor maplibre-sketch-text-editor';
    ta.value = opts.text || '';
    ta.rows = 1;
    const sizePx = opts.sizePx || 16;
    const color = opts.color || '#22d3ee';
    ta.style.color = color;
    ta.style.fontSize = `${sizePx}px`;
    ta.style.fontWeight = opts.bold ? '700' : '400';
    ta.style.fontStyle = opts.italic ? 'italic' : 'normal';
    ta.style.textDecoration = opts.underline ? 'underline' : 'none';
    ta.style.pointerEvents = 'auto';
    host.appendChild(ta);
    placeAt(map, ta, lngLat);
    editor = {
      ta,
      lngLat: { ...lngLat },
      itemId: opts.itemId || null,
      style: {
        color,
        sizePx,
        bold: !!opts.bold,
        italic: !!opts.italic,
        underline: !!opts.underline
      }
    };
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
    ta.addEventListener('blur', () => {
      // Trì hoãn để click nút palette không mất nội dung
      setTimeout(() => {
        if (editor?.ta === ta) closeEditor(true);
      }, 120);
    });
    setTimeout(() => {
      ta.focus();
      ta.setSelectionRange(ta.value.length, ta.value.length);
    }, 0);
    return ta;
  }

  function sync(items, selectedId) {
    const texts = (items || []).filter((it) => it.tool === 'text');
    const keep = new Set(texts.map((it) => it.id));
    for (const [id, row] of markers) {
      if (!keep.has(id)) {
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
          e.stopPropagation();
          hooks.onSelect?.(it.id);
        });
        el.addEventListener('dblclick', (e) => {
          e.stopPropagation();
          e.preventDefault();
          const p = it.pts?.[0];
          if (!p) return;
          openEditor(p, {
            itemId: it.id,
            text: it.text,
            color: it.color,
            sizePx: it.sizePx,
            bold: it.bold,
            italic: it.italic,
            underline: it.underline
          });
        });
        host.appendChild(el);
        row = { el, item: it };
        markers.set(it.id, row);
      }
      row.item = it;
      const bodyClass = [
        'sketch-text-body',
        selectedId === it.id ? 'sketch-picked' : '',
        selectedId === it.id ? 'sketch-edge' : ''
      ].filter(Boolean).join(' ');
      row.el.innerHTML = textHtml(it.text, it.color || '#22d3ee', it.sizePx || 16, it)
        .replace('class="sketch-text-body"', `class="${bodyClass}"`);
      const p = it.pts?.[0];
      if (p) placeAt(map, row.el, p);
    }
    if (editor?.lngLat) placeAt(map, editor.ta, editor.lngLat);
  }

  function onMove() {
    for (const [, row] of markers) {
      const p = row.item?.pts?.[0];
      if (p) placeAt(map, row.el, p);
    }
    if (editor?.lngLat) placeAt(map, editor.ta, editor.lngLat);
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
    TEXT_SIZES,
    destroy() {
      closeEditor(false);
      map.off('move', onMove);
      map.off('zoom', onMove);
      map.off('rotate', onMove);
      map.off('pitch', onMove);
      markers.clear();
      host.remove();
    }
  };
}
