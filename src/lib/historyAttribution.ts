/** Подпись автора и лицензии архивного снимка — по-русски, без служебных формул Викисклада. */

const ANON =
  /умер более\s+\d+\s+лет|not specified|unknown author|anonymous|автор неизвестен|неизвестн|photographer is unknown|unknown photographer|unknown photo'?s author|author unknown/i;

export function localizeLicense(license: string | null | undefined): string {
  const raw = (license ?? '').trim();
  if (!raw) return '';
  const key = raw.toLowerCase();
  if (key === 'public domain' || key === 'pd' || key === 'общественное достояние') return 'общественное достояние';
  if (key === 'cc0' || key === 'cc0 1.0') return 'CC0';
  if (key === 'no restrictions') return 'без ограничений';
  return raw;
}

function anonymousAuthor(author: string | null | undefined, attribution: string | null | undefined) {
  const a = (author ?? '').trim();
  const t = (attribution ?? '').trim();
  if (!a) return true;
  return ANON.test(a) || ANON.test(t);
}

/** Одна строка атрибуции для шторки. */
export function historyAttributionLine(item: {
  author?: string | null;
  license?: string | null;
  attribution_text?: string | null;
}): string {
  const license = localizeLicense(item.license);
  if (anonymousAuthor(item.author, item.attribution_text)) {
    return license ? `Автор неизвестен · ${license}` : 'Автор неизвестен';
  }
  const author = (item.author ?? '').trim();
  if (author && license) return `${author} · ${license}`;
  if (author) return author;
  if (license) return license;
  const fallback = (item.attribution_text ?? '').replace(/,?\s*Wikimedia Commons\s*$/i, '').trim();
  return fallback || 'Wikimedia Commons';
}
