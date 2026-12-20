/**
 * Dòng thời tiết Thành phố Huế — góc trên phải bản đồ.
 * Gọi thẳng từ trình duyệt tới open-meteo.com (không qua server/Worker).
 * Cache localStorage 30 phút. Lỗi/timeout 5 giây → ẩn, không log đỏ.
 */

const LAT = 16.4637;
const LNG = 107.5909;
const CACHE_KEY = 'qh_weather_v1';
const CACHE_TTL = 30 * 60 * 1000; // 30 phút
const FETCH_TIMEOUT = 5000;
const API_URL =
  `https://api.open-meteo.com/v1/forecast?latitude=${LAT}&longitude=${LNG}` +
  `&current=temperature_2m` +
  `&daily=relative_humidity_2m_min,relative_humidity_2m_max,precipitation_probability_max` +
  `&timezone=Asia%2FBangkok&forecast_days=1`;

/** Ngày hiện tại dd/mm/yyyy giờ VN (Asia/Bangkok = UTC+7) */
function todayVN() {
  const now = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Bangkok' }));
  const d = String(now.getDate()).padStart(2, '0');
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const y = now.getFullYear();
  return `${d}/${m}/${y}`;
}

function readCache() {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const { ts, data } = JSON.parse(raw);
    if (Date.now() - ts > CACHE_TTL) return null;
    return data;
  } catch { return null; }
}

function writeCache(data) {
  try { localStorage.setItem(CACHE_KEY, JSON.stringify({ ts: Date.now(), data })); } catch { /* bỏ qua */ }
}

async function fetchWeather() {
  const cached = readCache();
  if (cached) return cached;
  const ctrl = new AbortController();
  const tid = setTimeout(() => ctrl.abort(), FETCH_TIMEOUT);
  try {
    const res = await fetch(API_URL, { signal: ctrl.signal });
    clearTimeout(tid);
    if (!res.ok) return null;
    const json = await res.json();
    const temp = Math.round(json?.current?.temperature_2m ?? 0);
    const humMin = json?.daily?.relative_humidity_2m_min?.[0] ?? 0;
    const humMax = json?.daily?.relative_humidity_2m_max?.[0] ?? 0;
    const rain = json?.daily?.precipitation_probability_max?.[0] ?? 0;
    const data = { temp, humMin, humMax, rain };
    writeCache(data);
    return data;
  } catch {
    clearTimeout(tid);
    return null;
  }
}

function renderText(el, data) {
  const date = todayVN();
  const { temp, humMin, humMax, rain } = data;
  el.querySelector('.wl-date').textContent = `Thành phố Huế ${date}`;
  el.querySelector('.wl-temp').textContent = `${temp}°C`;
  el.querySelector('.wl-hum').textContent = `${humMin}% – ${humMax}%`;
  el.querySelector('.wl-rain').textContent = `${rain}%`;
}

function phoneUiNow() {
  try {
    return window.matchMedia('(max-width: 840px), ((pointer: coarse) and (max-height: 560px) and (max-width: 1400px))').matches;
  } catch {
    return (window.innerWidth || 0) <= 840;
  }
}

export async function initWeatherLine() {
  const el = document.getElementById('weatherLine');
  if (!el) return;
  // Điện thoại: không hiện dòng thời tiết, không gọi Open-Meteo.
  if (phoneUiNow()) {
    el.hidden = true;
    return;
  }
  try {
    const data = await fetchWeather();
    if (!data) { el.hidden = true; return; }
    renderText(el, data);
    el.hidden = false;
  } catch {
    el.hidden = true;
  }
}
