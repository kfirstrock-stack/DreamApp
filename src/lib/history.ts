import { supabase } from './supabase';
import type { Bounds } from './types';

/** Эпохи архива — те же строки, что в history_items.era, в хронологическом порядке */
export const HISTORY_ERAS = [
  'Империя до 1917',
  'Революция и 1920-е',
  '1930-е',
  'Блокада 1941–1944',
  'Послевоенный Ленинград',
  '1960–80-е',
  '1990-е',
  '2000-е',
  '2010-е',
  '2020-е',
] as const;

export type HistoryEra = (typeof HISTORY_ERAS)[number];

/** Лёгкая строка маркера: одна точка, представитель — самый ранний снимок */
export type HistoryPin = {
  id: string;
  lat: number;
  lon: number;
  year: number | null;
  year_from: number;
  year_to: number;
  year_label: string;
  era: string | null;
  title_ru: string;
  thumb_url: string | null;
  image_url: string | null;
  original_url: string | null;
  color_url: string | null;
  place_key: string | null;
  place_name_ru: string | null;
  event_key: string | null;
  coord_precision: string | null;
  point_count: number;
  item_ids: string[];
};

export type HistoryPlaceEra = {
  era: string;
  history_ru: string;
  history_url: string | null;
  history_source: string | null;
};

export type HistoryPlace = {
  place_key: string;
  name_ru: string;
  history_ru: string | null;
  history_url: string | null;
  history_source: string | null;
  eras?: HistoryPlaceEra[];
};

export type HistoryEvent = {
  event_key: string;
  name_ru: string;
  history_ru: string | null;
  history_url: string | null;
  history_source: string | null;
};

export type HistoryAlbum = {
  album_id: string;
  type: 'place' | 'event';
  place_key: string | null;
  event_key: string | null;
  title_ru: string;
  intro_ru: string | null;
  intro_source_url: string | null;
  intro_license: string | null;
  cover_item_id: string | null;
  item_count: number | null;
  year_min: number | null;
  year_max: number | null;
};

export type HistoryItem = {
  id: string;
  place_key: string | null;
  event_key: string | null;
  place_name_ru: string | null;
  title_ru: string;
  description_ru: string | null;
  year: number | null;
  year_from: number;
  year_to: number;
  year_label: string;
  era: string | null;
  lat: number;
  lon: number;
  thumb_url: string | null;
  image_url: string | null;
  original_url: string | null;
  color_url: string | null;
  hidden: boolean;
  source_page_url: string | null;
  width: number | null;
  height: number | null;
  author: string | null;
  license: string | null;
  attribution_text: string | null;
  place: HistoryPlace | null;
  event: HistoryEvent | null;
  story_ru: string | null;
  story_source: string | null;
  story_url: string | null;
};

const pinCache = new Map<string, HistoryPin[]>();
const itemCache = new Map<string, HistoryItem>();
const placeCache = new Map<string, HistoryPlace>();
const eventCache = new Map<string, HistoryEvent>();
const albumCache = new Map<string, HistoryAlbum[]>();
const albumItemsCache = new Map<string, string[]>();

const pinKey = (b: Bounds, eras: string[] | null, limit: number) =>
  `${b.minLat.toFixed(3)}|${b.minLng.toFixed(3)}|${b.maxLat.toFixed(3)}|${b.maxLng.toFixed(3)}|${(eras ?? []).join(',')}|${limit}`;

const ITEM_SELECT =
  'id,place_key,event_key,place_name_ru,title_ru,description_ru,year,year_from,year_to,year_label,era,lat,lon,thumb_url,original_url,source_page_url,width,height,author,license,attribution_text';
const ITEM_SELECT_HIDDEN = `${ITEM_SELECT},hidden`;
const ITEM_SELECT_NEW = `${ITEM_SELECT_HIDDEN},image_url,color_url`;

/** Годы эпохи — запасной фильтр, если RPC ещё не отсёк чужие снимки. */
const ERA_YEARS: Record<string, readonly [number, number]> = {
  'Империя до 1917': [1, 1916],
  'Революция и 1920-е': [1917, 1929],
  '1930-е': [1930, 1939],
  'Блокада 1941–1944': [1941, 1944],
  'Послевоенный Ленинград': [1945, 1959],
  '1960–80-е': [1960, 1989],
  '1990-е': [1990, 1999],
  '2000-е': [2000, 2009],
  '2010-е': [2010, 2019],
  '2020-е': [2020, 2100],
};

export function eraYearRange(eras: string[] | null): { from: number | null; to: number | null } {
  if (!eras?.length) return { from: null, to: null };
  let from = Infinity;
  let to = -Infinity;
  for (const era of eras) {
    const span = ERA_YEARS[era];
    if (!span) continue;
    from = Math.min(from, span[0]);
    to = Math.max(to, span[1]);
  }
  if (!Number.isFinite(from) || !Number.isFinite(to)) return { from: null, to: null };
  return { from, to };
}

function missingColumn(error: { message?: string } | null, column: string) {
  return !!error?.message && error.message.includes(column);
}

function asIds(value: unknown): string[] {
  if (Array.isArray(value)) return value.map(String);
  return [];
}

function flattenPin(row: Record<string, unknown>): HistoryPin {
  return {
    id: String(row.id),
    lat: Number(row.lat),
    lon: Number(row.lon),
    year: row.year == null ? null : Number(row.year),
    year_from: Number(row.year_from),
    year_to: Number(row.year_to),
    year_label: String(row.year_label ?? ''),
    era: row.era == null ? null : String(row.era),
    title_ru: String(row.title_ru ?? ''),
    thumb_url: row.thumb_url == null ? null : String(row.thumb_url),
    image_url: row.image_url == null ? null : String(row.image_url),
    original_url: row.original_url == null ? null : String(row.original_url),
    color_url: row.color_url == null ? null : String(row.color_url),
    place_key: row.place_key == null ? null : String(row.place_key),
    place_name_ru: row.place_name_ru == null ? null : String(row.place_name_ru),
    event_key: row.event_key == null ? null : String(row.event_key),
    coord_precision: row.coord_precision == null ? null : String(row.coord_precision),
    point_count: Number(row.point_count ?? 1),
    item_ids: asIds(row.item_ids),
  };
}

/** Архивные точки в видимой области. p_grouped=true — стопка на координату, снимки по годам. */
export async function fetchHistoryInView(b: Bounds, eras: string[] | null = null, limit = 1000): Promise<HistoryPin[]> {
  const key = pinKey(b, eras, limit);
  const hit = pinCache.get(key);
  if (hit) return hit;
  const years = eraYearRange(eras);
  const { data, error } = await supabase.rpc('history_in_view', {
    min_lat: b.minLat,
    min_lng: b.minLng,
    max_lat: b.maxLat,
    max_lng: b.maxLng,
    p_year_from: years.from,
    p_year_to: years.to,
    p_eras: eras && eras.length ? eras : null,
    max_rows: limit,
    p_grouped: true,
  });
  if (error) throw error;
  const selected = eras && eras.length ? new Set(eras) : null;
  const list = await attachHistoryOriginals(
    ((data ?? []) as Record<string, unknown>[])
      .map(flattenPin)
      .filter((pin) => !selected || (pin.era != null && selected.has(pin.era))),
  );
  pinCache.set(key, list);
  return list;
}

export function cachedHistoryPins(b: Bounds, eras: string[] | null, limit = 1000) {
  return pinCache.get(pinKey(b, eras, limit));
}

async function fetchPlaceEras(keys: string[]): Promise<Map<string, HistoryPlaceEra[]>> {
  const map = new Map<string, HistoryPlaceEra[]>();
  if (!keys.length) return map;
  const { data, error } = await supabase
    .from('history_place_eras')
    .select('place_key,era,history_ru,history_url,history_source')
    .in('place_key', keys);
  if (error) return map;
  for (const row of (data ?? []) as (HistoryPlaceEra & { place_key: string })[]) {
    const list = map.get(row.place_key) ?? [];
    list.push({ era: row.era, history_ru: row.history_ru, history_url: row.history_url, history_source: row.history_source });
    map.set(row.place_key, list);
  }
  return map;
}

async function fetchPlaces(keys: string[]): Promise<Map<string, HistoryPlace>> {
  const missing = keys.filter((k) => k && !placeCache.has(k));
  if (missing.length) {
    const { data, error } = await supabase
      .from('history_places')
      .select('place_key,name_ru,history_ru,history_url,history_source')
      .in('place_key', missing);
    if (error) throw error;
    const eras = await fetchPlaceEras(missing);
    for (const row of (data ?? []) as HistoryPlace[]) {
      placeCache.set(row.place_key, { ...row, eras: eras.get(row.place_key) ?? [] });
    }
  }
  const map = new Map<string, HistoryPlace>();
  for (const k of keys) {
    const p = placeCache.get(k);
    if (p) map.set(k, p);
  }
  return map;
}

async function fetchEvents(keys: string[]): Promise<Map<string, HistoryEvent>> {
  const missing = keys.filter((k) => k && !eventCache.has(k));
  if (missing.length) {
    const { data, error } = await supabase
      .from('history_events')
      .select('event_key,name_ru,history_ru,history_url,history_source')
      .in('event_key', missing);
    if (error) throw error;
    for (const row of (data ?? []) as HistoryEvent[]) eventCache.set(row.event_key, row);
  }
  const map = new Map<string, HistoryEvent>();
  for (const k of keys) {
    const e = eventCache.get(k);
    if (e) map.set(k, e);
  }
  return map;
}

async function fetchStories(ids: string[]): Promise<Map<string, { story_ru: string; source_note: string | null; story_url: string | null }>> {
  const map = new Map<string, { story_ru: string; source_note: string | null; story_url: string | null }>();
  if (!ids.length) return map;
  const { data, error } = await supabase.from('history_item_stories').select('item_id,story_ru,source_note,story_url').in('item_id', ids);
  if (error) return map;
  for (const row of (data ?? []) as { item_id: string; story_ru: string; source_note: string | null; story_url: string | null }[]) {
    map.set(row.item_id, { story_ru: row.story_ru, source_note: row.source_note, story_url: row.story_url });
  }
  return map;
}

/** Текст места для эпохи снимка. Если своего текста нет — ближайшая эпоха и пометка. */
export function historyForEra(place: HistoryPlace | null | undefined, era: string | null | undefined) {
  if (!place) return null;
  const eras = place.eras ?? [];
  const exact = era ? eras.find((row) => row.era === era) : undefined;
  if (exact) return { text: exact.history_ru, note: null as string | null, url: exact.history_url, source: exact.history_source };
  if (era && eras.length) {
    const order = HISTORY_ERAS as readonly string[];
    const want = order.indexOf(era);
    let best = eras[0];
    let bestDist = Infinity;
    for (const row of eras) {
      const at = order.indexOf(row.era);
      const dist = want < 0 || at < 0 ? 99 : Math.abs(at - want);
      if (dist < bestDist) {
        best = row;
        bestDist = dist;
      }
    }
    return {
      text: best.history_ru,
      note: `Для эпохи «${era}» отдельного текста нет. Ниже — сведения о периоде «${best.era}».`,
      url: best.history_url,
      source: best.history_source,
    };
  }
  if (!place.history_ru) return null;
  return { text: place.history_ru, note: null as string | null, url: place.history_url, source: place.history_source };
}

function attach(row: Omit<HistoryItem, 'place' | 'event'>, places: Map<string, HistoryPlace>, events: Map<string, HistoryEvent>): HistoryItem {
  const item: HistoryItem = {
    ...row,
    place: row.place_key ? places.get(row.place_key) ?? null : null,
    event: row.event_key ? events.get(row.event_key) ?? null : null,
  };
  itemCache.set(item.id, item);
  return item;
}

/** Полные карточки снимков в том же порядке, что ids (годы стопки). */
export async function fetchHistoryItems(ids: string[]): Promise<HistoryItem[]> {
  if (!ids.length) return [];
  const missing = ids.filter((id) => !itemCache.has(id));
  if (missing.length) {
    let data: unknown[] | null = null;
    let error: { message?: string } | null = null;
    const fresh = await supabase.from('history_items').select(ITEM_SELECT_NEW).in('id', missing).eq('hidden', false);
    if (fresh.error && (missingColumn(fresh.error, 'image_url') || missingColumn(fresh.error, 'color_url'))) {
      const withHidden = await supabase.from('history_items').select(ITEM_SELECT_HIDDEN).in('id', missing).eq('hidden', false);
      if (withHidden.error && missingColumn(withHidden.error, 'hidden')) {
        const legacy = await supabase.from('history_items').select(ITEM_SELECT).in('id', missing);
        data = legacy.data;
        error = legacy.error;
      } else {
        data = withHidden.data;
        error = withHidden.error;
      }
    } else if (fresh.error && missingColumn(fresh.error, 'hidden')) {
      const legacy = await supabase.from('history_items').select(ITEM_SELECT).in('id', missing);
      data = legacy.data;
      error = legacy.error;
    } else {
      data = fresh.data;
      error = fresh.error;
    }
    if (error) throw error;
    const rows = ((data ?? []) as Record<string, unknown>[])
      .filter((row) => row.hidden !== true)
      .map((row) => ({
        ...(row as Omit<HistoryItem, 'place' | 'event'>),
        image_url: row.image_url == null ? null : String(row.image_url),
        color_url: row.color_url == null ? null : String(row.color_url),
        hidden: row.hidden === true,
      }));
    const places = await fetchPlaces([...new Set(rows.map((r) => r.place_key).filter((k): k is string => !!k))]);
    const events = await fetchEvents([...new Set(rows.map((r) => r.event_key).filter((k): k is string => !!k))]);
    const stories = await fetchStories(rows.map((r) => String((r as { id: string }).id)));
    for (const row of rows) {
      const id = String((row as { id: string }).id);
      const story = stories.get(id);
      attach({ ...row, story_ru: story?.story_ru ?? null, story_source: story?.source_note ?? null, story_url: story?.story_url ?? null }, places, events);
    }
  }
  return ids.map((id) => itemCache.get(id)).filter((x): x is HistoryItem => !!x);
}

export function cachedHistoryItem(id: string) {
  return itemCache.get(id);
}

/** Альбомы места и события — чипы в шторке. */
export async function fetchHistoryAlbums(placeKey: string | null, eventKey: string | null): Promise<HistoryAlbum[]> {
  const key = `${placeKey ?? ''}|${eventKey ?? ''}`;
  const hit = albumCache.get(key);
  if (hit) return hit;
  if (!placeKey && !eventKey) return [];
  const select =
    'album_id,type,place_key,event_key,title_ru,intro_ru,intro_source_url,intro_license,cover_item_id,item_count,year_min,year_max';
  const jobs = [];
  if (placeKey) jobs.push(supabase.from('history_albums').select(select).eq('place_key', placeKey));
  if (eventKey) jobs.push(supabase.from('history_albums').select(select).eq('event_key', eventKey));
  const results = await Promise.all(jobs);
  const seen = new Set<string>();
  const list: HistoryAlbum[] = [];
  for (const { data, error } of results) {
    if (error) throw error;
    for (const row of (data ?? []) as HistoryAlbum[]) {
      if (seen.has(row.album_id)) continue;
      seen.add(row.album_id);
      list.push(row);
    }
  }
  list.sort((a, b) => a.type.localeCompare(b.type) || a.title_ru.localeCompare(b.title_ru, 'ru'));
  albumCache.set(key, list);
  return list;
}

/** Снимки альбома по position — для чипа «другие годы». */
export async function fetchHistoryAlbumItemIds(albumId: string): Promise<string[]> {
  const hit = albumItemsCache.get(albumId);
  if (hit) return hit;
  const { data, error } = await supabase.from('history_album_items').select('item_id,position').eq('album_id', albumId).order('position');
  if (error) throw error;
  const ids = ((data ?? []) as { item_id: string }[]).map((r) => r.item_id);
  const visible = await visibleHistoryIds(ids);
  albumItemsCache.set(albumId, visible);
  return visible;
}

/** Прямой запрос снимков: скрытые не показываем, если колонка hidden уже есть. */
async function visibleHistoryIds(ids: string[]): Promise<string[]> {
  if (!ids.length) return [];
  const fresh = await supabase.from('history_items').select('id,hidden').in('id', ids).eq('hidden', false);
  if (fresh.error && missingColumn(fresh.error, 'hidden')) return ids;
  if (fresh.error) throw fresh.error;
  const ok = new Set(((fresh.data ?? []) as { id: string }[]).map((r) => r.id));
  return ids.filter((id) => ok.has(id));
}

type HistoryUrls = {
  thumb_url?: string | null;
  image_url?: string | null;
  original_url?: string | null;
  color_url?: string | null;
};

const ORIG_COPY = '/storage/v1/object/public/history/orig/';

function pushUrl(list: string[], url?: string | null) {
  if (url && !list.includes(url)) list.push(url);
}

function isOrigCopy(url?: string | null) {
  return !!url && url.includes(ORIG_COPY);
}

/** Уменьшенная копия оригинала на Викискладе. TIFF и SVG так не открываются. */
export function wikimediaThumb(url: string | null | undefined, width: number): string | null {
  if (!url || !url.includes('wikimedia.org')) return null;
  const file = decodeURIComponent(url.split('/').pop()?.split('?')[0] ?? '');
  if (!file || /\.(tif|tiff|svg)$/i.test(file)) return null;
  return `https://commons.wikimedia.org/w/index.php?title=Special:Redirect/file/${encodeURIComponent(file)}&width=${width}`;
}

/** Оригинал как есть: сначала Storage-копия оригинала, затем сам original_url. Раскраска сюда не входит. */
export function historyOriginalUrls(item: HistoryUrls, size: 'thumb' | 'sheet' | 'full'): string[] {
  const urls: string[] = [];
  if (size === 'thumb' && isOrigCopy(item.thumb_url)) pushUrl(urls, item.thumb_url);
  if (size !== 'full' && isOrigCopy(item.image_url)) pushUrl(urls, item.image_url);
  if (size === 'thumb') pushUrl(urls, wikimediaThumb(item.original_url, 320));
  if (size === 'sheet') pushUrl(urls, wikimediaThumb(item.original_url, 960));
  pushUrl(urls, item.original_url);
  if (size === 'full' && isOrigCopy(item.image_url)) pushUrl(urls, item.image_url);
  // Если оригинал не открылся, показываем запасную копию, чтобы снимок не пропал.
  pushUrl(urls, size === 'thumb' ? item.thumb_url : item.image_url);
  pushUrl(urls, item.image_url);
  pushUrl(urls, item.thumb_url);
  return urls;
}

/** Раскраска только из отдельного color_url. Старые Storage-копии бывают обрезаны и для кнопки не годятся. */
export function historyColorUrls(item: HistoryUrls, _size: 'sheet' | 'full'): string[] {
  const urls: string[] = [];
  pushUrl(urls, item.color_url);
  return urls;
}

export function historyHasColor(item: HistoryUrls) {
  const color = historyColorUrls(item, 'sheet')[0];
  const original = historyOriginalUrls(item, 'sheet')[0];
  return !!color && color !== original;
}

/** Маркер: миниатюра оригинала. */
export function historyThumbUrl(item: HistoryUrls) {
  return historyOriginalUrls(item, 'thumb')[0] ?? null;
}

/** Шторка: оригинал. */
export function historyImageUrl(item: HistoryUrls) {
  return historyOriginalUrls(item, 'sheet')[0] ?? null;
}

/** Полный экран: оригинал. */
export function historyFullUrl(item: HistoryUrls) {
  return historyOriginalUrls(item, 'full')[0] ?? null;
}

/** Дописать original_url и color_url: RPC маркеров их не отдаёт. */
export async function attachHistoryOriginals(pins: HistoryPin[]): Promise<HistoryPin[]> {
  const ids = [...new Set(pins.map((p) => p.id))];
  if (!ids.length) return pins;
  const byId = new Map<string, { original_url: string | null; color_url: string | null; thumb_url: string | null; image_url: string | null }>();
  for (let i = 0; i < ids.length; i += 200) {
    const chunk = ids.slice(i, i + 200);
    const { data, error } = await supabase.from('history_items').select('id,original_url,color_url,thumb_url,image_url').in('id', chunk);
    if (error) throw error;
    for (const row of (data ?? []) as { id: string; original_url: string | null; color_url: string | null; thumb_url: string | null; image_url: string | null }[]) {
      byId.set(row.id, row);
    }
  }
  return pins.map((pin) => {
    const row = byId.get(pin.id);
    if (!row) return pin;
    return {
      ...pin,
      original_url: row.original_url,
      color_url: row.color_url,
      thumb_url: row.thumb_url ?? pin.thumb_url,
      image_url: row.image_url ?? pin.image_url,
    };
  });
}
