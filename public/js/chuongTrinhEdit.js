// Vị trí CTPTNO do admin gắn: cùng kiểu invest_edits (JSON trên bucket, ghi qua API trục F).
import { state } from './state.js';
import { geeApi, gcsUrl } from './api.js';
import { showToast } from './utils.js';

let pendingKey = '';

export function armCtptnoSketch(key) {
  pendingKey = String(key || '');
  state.sketchTool = 'polygon';
  showToast('Vẽ đa giác trên bản đồ, rồi bấm Ghi ở phác thảo. Ranh vào CTPTNO, không tạo dự án mới.');
}

export function ctptnoSketchArmed() {
  return !!pendingKey;
}

export function takeCtptnoSketch() {
  const key = pendingKey;
  pendingKey = '';
  return key;
}

export async function loadCtptnoEdits() {
  try {
    const res = await fetch(gcsUrl('ctptno_edits.json'));
    if (!res.ok) return [];
    const data = await res.json();
    return Array.isArray(data?.items) ? data.items : [];
  } catch {
    return [];
  }
}

export async function saveCtptnoEdit(body) {
  const res = await fetch(geeApi('action=saveCtptnoEdit'), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${state.authToken || ''}`
    },
    body: JSON.stringify(body)
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.success) throw new Error(data.message || 'Không lưu được vị trí');
  return data;
}
