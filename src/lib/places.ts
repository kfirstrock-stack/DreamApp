// B4 · поиск места: места из базы (по подписям снимков) + геокодер Photon (OpenStreetMap)
import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from './supabase';

export type Place = { key: string; name: string; city: string | null; lat: number; lng: number; count: number | null; lngDelta?: number };
export type Recent = { name: string; lat: number; lng: number; at: number };
export type Popular = { name: string; lat: number; lng: number; count: number; cover: string; takenAt: string };

const norm = (s: string) => s.trim().toLowerCase().replace(/ё/g, 'е');

/** «1 284» — тысячи через неразрывный пробел */
export const thousands = (n: number) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');

// Город для мест из базы: подписи снимков хранят только название места
const cityCache = new Map<string, string | null>();
async function cityOf(lat: number, lng: number) {
  const k = `${lat.toFixed(3)},${lng.toFixed(3)}`;
  if (cityCache.has(k)) return cityCache.get(k)!;
  let city: string | null = null;
  try {
    // обратный геокодер Photon: без разрешения на геопозицию
    const res = await fetch(`https://photon.komoot.io/reverse?lat=${lat}&lon=${lng}&limit=1`, { headers: { Accept: 'application/json' } });
    const p = (await res.json())?.features?.[0]?.properties;
    city = p?.city ?? p?.county ?? p?.state ?? null;
  } catch {}
  cityCache.set(k, city);
  return city;
}

/** Центр Санкт-Петербурга: поиск города не должен вставать в Финский залив. */
const SPB_CENTER = { lat: 59.939, lng: 30.3158 };
const SPB_NAMES = new Set(['санкт-петербург', 'saint petersburg', 'st petersburg', 'st. petersburg', 'петербург', 'ленинград', 'петроград', 'питер']);

const placeNorm = (s: string) => s.trim().toLowerCase().replace(/ё/g, 'е').replace(/\./g, '');

function isSpbName(name: string) {
  return SPB_NAMES.has(placeNorm(name));
}

/** Photon отдаёт [lng, lat]. Если широта и долгота перепутаны, для этой долготы широта оказывается около 30. */
function readLatLng(a: unknown, b: unknown): { lat: number; lng: number } | null {
  const x = Number(a);
  const y = Number(b);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  let lng = x;
  let lat = y;
  if (Math.abs(lat) > 90 && Math.abs(lng) <= 90) {
    lat = x;
    lng = y;
  } else if (lat > 19 && lat < 42 && lng > 48 && lng < 72) {
    lat = x;
    lng = y;
  }
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  return { lat, lng };
}

/** extent Photon: [minLon, maxLat, maxLon, minLat]. */
function extentCenter(extent: unknown): { lat: number; lng: number } | null {
  if (!Array.isArray(extent) || extent.length < 4) return null;
  const minLon = Number(extent[0]);
  const maxLat = Number(extent[1]);
  const maxLon = Number(extent[2]);
  const minLat = Number(extent[3]);
  if (![minLon, maxLat, maxLon, minLat].every(Number.isFinite)) return null;
  return { lat: (maxLat + minLat) / 2, lng: (minLon + maxLon) / 2 };
}

function insideExtent(lat: number, lng: number, extent: unknown) {
  if (!Array.isArray(extent) || extent.length < 4) return true;
  const minLon = Number(extent[0]);
  const maxLat = Number(extent[1]);
  const maxLon = Number(extent[2]);
  const minLat = Number(extent[3]);
  return lng >= minLon && lng <= maxLon && lat >= minLat && lat <= maxLat;
}

function cityFocus(name: string, osmValue: string, lat: number, lng: number, extent: unknown): { lat: number; lng: number; lngDelta?: number } {
  const cityLike = osmValue === 'city' || osmValue === 'town' || osmValue === 'state' || osmValue === 'municipality';
  if (isSpbName(name) && cityLike) return { ...SPB_CENTER, lngDelta: 0.18 };
  if (!cityLike) return { lat, lng };
  const center = extentCenter(extent);
  if (center && !insideExtent(lat, lng, extent)) return { ...center, lngDelta: 0.12 };
  if (osmValue === 'state' && center) return { ...center, lngDelta: 0.16 };
  return { lat, lng, lngDelta: osmValue === 'city' || osmValue === 'town' ? 0.08 : undefined };
}

const osmRank = (value: string) => (value === 'city' || value === 'town' ? 0 : value === 'municipality' ? 1 : value === 'state' ? 3 : 2);

async function photonSearch(q: string, near: { lat: number; lng: number }, signal: AbortSignal): Promise<Place[]> {
  const url = `https://photon.komoot.io/api/?q=${encodeURIComponent(q)}&lat=${near.lat}&lon=${near.lng}&limit=8`;
  const ctrl = new AbortController();
  const stop = () => ctrl.abort();
  signal.addEventListener('abort', stop);
  const timer = setTimeout(stop, 2200);
  let res: Response;
  try {
    res = await fetch(url, { signal: ctrl.signal, headers: { Accept: 'application/json' } });
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', stop);
  }
  if (!res.ok) return [];
  const json = await res.json();
  const ranked: { rank: number; place: Place }[] = [];
  for (const f of json?.features ?? []) {
    const p = f.properties ?? {};
    const coords = f.geometry?.coordinates ?? [];
    const parsed = readLatLng(coords[0], coords[1]);
    if (!p.name || !parsed) continue;
    const osmValue = String(p.osm_value ?? p.type ?? '');
    const focus = cityFocus(String(p.name), osmValue, parsed.lat, parsed.lng, p.extent);
    const city = p.city ?? (osmValue === 'city' || osmValue === 'town' ? p.state : p.county) ?? p.state ?? null;
    ranked.push({
      rank: osmRank(osmValue),
      place: {
        key: `osm:${p.osm_type}${p.osm_id}`,
        name: p.name,
        city: city === p.name ? p.country ?? null : city,
        lat: focus.lat,
        lng: focus.lng,
        count: null,
        lngDelta: focus.lngDelta,
      },
    });
  }
  ranked.sort((a, b) => a.rank - b.rank);
  return ranked.map((r) => r.place);
}

/** Места по запросу: сначала из базы (там, где снимали), затем из геокодера; у каждого — сколько здесь фото */
export async function searchPlaces(q: string, near: { lat: number; lng: number }, signal: AbortSignal): Promise<Place[]> {
  const [db, osm] = await Promise.all([
    supabase
      .rpc('search_places', { q, near_lat: near.lat, near_lng: near.lng, max_rows: 5 })
      .then(({ data }) =>
        ((data ?? []) as { place_name: string; lat: number; lng: number; photo_count: number }[]).map((r) => ({
          key: `db:${r.place_name}`,
          name: r.place_name,
          city: null as string | null,
          lat: isSpbName(r.place_name) ? SPB_CENTER.lat : r.lat,
          lng: isSpbName(r.place_name) ? SPB_CENTER.lng : r.lng,
          count: Number(r.photo_count),
          lngDelta: isSpbName(r.place_name) ? 0.18 : undefined,
        })),
      ),
    photonSearch(q, near, signal).catch(() => [] as Place[]),
  ]);
  const seen = new Set(db.map((p) => norm(p.name)));
  const list: Place[] = [...db];
  for (const p of osm) {
    const k = `${norm(p.name)}|${norm(p.city ?? '')}`;
    if (seen.has(norm(p.name)) || seen.has(k)) continue;
    seen.add(k);
    list.push(p);
    if (list.length >= 6) break;
  }
  // Геокодер с устройства может не ответить. Город всё равно должен открываться в своём центре.
  if (isSpbName(q)) {
    const city: Place = {
      key: 'city:spb',
      name: 'Санкт-Петербург',
      city: 'Россия',
      lat: SPB_CENTER.lat,
      lng: SPB_CENTER.lng,
      count: null,
      lngDelta: 0.18,
    };
    const rest = list.filter((p) => !isSpbName(p.name));
    list.length = 0;
    list.push(city, ...rest);
  }
  await Promise.all(
    list.map(async (p) => {
      if (p.city == null) p.city = await cityOf(p.lat, p.lng);
      if (p.count == null) {
        const { data } = await supabase.rpc('photo_count_near', { lat: p.lat, lng: p.lng, radius_m: 150 });
        p.count = Number(data ?? 0);
      }
    }),
  );
  return list.slice(0, 6);
}

/** «Популярно сегодня»: места вокруг карты (~30 км), где сегодня больше всего снимали */
export async function popularToday(near: { lat: number; lng: number }): Promise<Popular[]> {
  const now = new Date();
  const from = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const { data, error } = await supabase.rpc('popular_places', {
    near_lat: near.lat,
    near_lng: near.lng,
    radius_m: 30000,
    from_ts: from.toISOString(),
    to_ts: now.toISOString(),
    max_rows: 6,
  });
  if (error) throw error;
  return ((data ?? []) as any[]).map((r) => ({
    name: r.place_name,
    lat: r.lat,
    lng: r.lng,
    count: Number(r.photo_count),
    cover: r.cover_path,
    takenAt: r.cover_taken_at,
  }));
}

// Недавние — хранятся на телефоне
const RECENT_KEY = 'dreamapp.search.recent';
export async function loadRecent(): Promise<Recent[]> {
  try {
    return JSON.parse((await AsyncStorage.getItem(RECENT_KEY)) ?? '[]');
  } catch {
    return [];
  }
}
export async function saveRecent(r: Omit<Recent, 'at'>) {
  const list = (await loadRecent()).filter((x) => norm(x.name) !== norm(r.name));
  list.unshift({ ...r, at: Date.now() });
  await AsyncStorage.setItem(RECENT_KEY, JSON.stringify(list.slice(0, 5))).catch(() => {});
}

/** «сегодня» · «вчера» · «3 дня назад» */
export function agoDays(at: number) {
  const d0 = new Date();
  const today = new Date(d0.getFullYear(), d0.getMonth(), d0.getDate()).getTime();
  const d = new Date(at);
  const day = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const n = Math.round((today - day) / 86400000);
  if (n <= 0) return 'сегодня';
  if (n === 1) return 'вчера';
  const m10 = n % 10, m100 = n % 100;
  const w = m10 === 1 && m100 !== 11 ? 'день' : m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14) ? 'дня' : 'дней';
  return `${n} ${w} назад`;
}

/** Адрес точки для C3/C4: «Исаакиевская площадь, 4» и короткое название места */
export async function reverseAddress(lat: number, lng: number): Promise<{ address: string | null; place: string | null }> {
  try {
    const res = await fetch(`https://photon.komoot.io/reverse?lat=${lat}&lon=${lng}&limit=1`, { headers: { Accept: 'application/json' } });
    const p = (await res.json())?.features?.[0]?.properties;
    if (!p) return { address: null, place: null };
    const street = p.street ? (p.housenumber ? `${p.street}, ${p.housenumber}` : p.street) : null;
    const named = p.name && p.osm_key !== 'building' ? p.name : null;
    const address = p.housenumber && (p.street || named) ? `${p.street ?? named}, ${p.housenumber}` : street ?? named ?? p.city ?? null;
    return { address, place: named ?? p.street ?? p.district ?? p.city ?? null };
  } catch {
    return { address: null, place: null };
  }
}
