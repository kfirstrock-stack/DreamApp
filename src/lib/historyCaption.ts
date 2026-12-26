/** Подпись в шторке архива: без повтора названия, места и года. */

const QUOTES = /[«»„“”"'`]/g;
const PUNCT = /[^\p{L}\p{N}]+/gu;

const FILLER = new Set([
  'фотография',
  'фотографии',
  'фотографий',
  'фотохром',
  'фотохромы',
  'фотохромия',
  'фотохромии',
  'фотохромный',
  'фотохромная',
  'фотохромное',
  'фотохромного',
  'автохром',
  'автохрома',
  'дагеротип',
  'дагеротипа',
  'снимок',
  'снимка',
  'снимке',
  'открытка',
  'открытки',
  'стереофотография',
  'стереофотографии',
  'стереопара',
  'литография',
  'гравюра',
  'рисунок',
  'акварель',
  'год',
  'года',
  'году',
  'годов',
  'гг',
  'около',
  'примерно',
  'начало',
  'конец',
  'середина',
  'века',
  'век',
  'в',
  'во',
  'на',
  'и',
  'с',
  'со',
]);

export function normalizeCaption(value: string): string {
  return value
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(QUOTES, '')
    .replace(PUNCT, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

function stripTrailingYear(title: string, yearLabel: string): string {
  const t = normalizeCaption(title);
  const y = normalizeCaption(yearLabel);
  if (y && (t === y || t.endsWith(' ' + y))) return t.slice(0, Math.max(0, t.length - y.length)).trim();
  return t;
}

export function titleEndsWithYear(title: string, yearLabel: string): boolean {
  const t = normalizeCaption(title);
  const y = normalizeCaption(yearLabel);
  return !!y && (t === y || t.endsWith(' ' + y));
}

export function placeRepeatsTitle(place: string | null | undefined, title: string, yearLabel: string): boolean {
  if (!place?.trim()) return false;
  const p = normalizeCaption(place);
  const t = stripTrailingYear(title, yearLabel);
  if (!p || !t) return false;
  return p === t || t.includes(p);
}

function tokens(value: string): string[] {
  const n = normalizeCaption(value);
  return n ? n.split(' ') : [];
}

export function descriptionIsFiller(
  description: string | null | undefined,
  title: string,
  place: string | null | undefined,
  yearLabel: string,
): boolean {
  if (!description?.trim()) return true;
  const known = new Set([...tokens(stripTrailingYear(title, yearLabel)), ...tokens(place ?? ''), ...tokens(yearLabel)]);
  const extra = tokens(description).filter((word) => !known.has(word) && !FILLER.has(word) && !/^\d+$/.test(word));
  return extra.length === 0;
}

export function historyCaption(item: {
  title_ru: string;
  place_name_ru: string | null;
  description_ru: string | null;
  year_label: string;
  place?: { name_ru: string } | null;
}): { showYear: boolean; placeLine: string | null; description: string | null; placeHistoryTitle: string } {
  const showYear = !titleEndsWithYear(item.title_ru, item.year_label);
  const joined = item.place?.name_ru?.trim() || '';
  const nearby = joined || item.place_name_ru?.trim() || '';
  const placeLine = nearby && !placeRepeatsTitle(nearby, item.title_ru, item.year_label) ? `Рядом: ${nearby}` : null;
  const description =
    item.description_ru && !descriptionIsFiller(item.description_ru, item.title_ru, item.place_name_ru, item.year_label)
      ? item.description_ru
      : null;
  const placeHistoryTitle = joined ? `${joined}: история места` : 'История места';
  return { showYear, placeLine, description, placeHistoryTitle };
}
