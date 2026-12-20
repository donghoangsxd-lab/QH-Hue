import { geeApi } from './api.js';
import { withDataVersion } from './dataManifest.js';
import { emptyYear, parseStore } from './theoDoiDoThiCore.js';

let catalogPromise = null;

export function loadTheoDoiCatalog() {
  if (!catalogPromise) {
    const url = withDataVersion('data/theo-doi-do-thi.json');
    catalogPromise = fetch(url).then((res) => {
      if (!res.ok) throw new Error('Không đọc được danh mục theo dõi đô thị');
      return res.json();
    }).catch((err) => {
      catalogPromise = null;
      throw err;
    });
  }
  return catalogPromise;
}

export async function loadTheoDoiStore(fresh) {
  const q = fresh ? 'action=getTheoDoiDoThi&fresh=1' : 'action=getTheoDoiDoThi';
  const res = await fetch(geeApi(q));
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.error) throw new Error(data.message || 'Không đọc được số liệu theo dõi');
  return data;
}

export function yearOf(store, nam, hueMin) {
  const pack = store && store.years && store.years[String(nam)];
  return pack || emptyYear(nam, hueMin);
}

export { parseStore };
