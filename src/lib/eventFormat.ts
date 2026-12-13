const MONTHS = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];

const pad = (n: number) => String(n).padStart(2, '0');

export function formatLocalInput(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function parseLocalInput(s: string): Date | null {
  const m = s.trim().match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{1,2}):(\d{2})$/);
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]));
  return Number.isNaN(d.getTime()) ? null : d;
}

export function formatWhen(startsAt: string, endsAt?: string | null): string {
  const a = new Date(startsAt);
  if (Number.isNaN(a.getTime())) return '';
  const left = `${a.getDate()} ${MONTHS[a.getMonth()]}, ${pad(a.getHours())}:${pad(a.getMinutes())}`;
  if (!endsAt) return left;
  const b = new Date(endsAt);
  if (Number.isNaN(b.getTime())) return left;
  const sameDay = a.toDateString() === b.toDateString();
  if (sameDay) return `${left} – ${pad(b.getHours())}:${pad(b.getMinutes())}`;
  return `${left} – ${b.getDate()} ${MONTHS[b.getMonth()]}, ${pad(b.getHours())}:${pad(b.getMinutes())}`;
}

export function visibilityLabel(v: string): string {
  if (v === 'open') return 'Открытое';
  if (v === 'test') return 'Тестовое';
  return 'По ключу';
}

export function consentLabel(s: string): string {
  switch (s) {
    case 'pending':
      return 'Ожидает согласия';
    case 'granted':
      return 'Согласие дано';
    case 'declined':
    case 'denied':
      return 'Отклонено';
    case 'withdrawn':
      return 'Отозвано';
    case 'not_required':
      return 'Согласие не требуется';
    case 'needed':
      return 'Нужно согласие родителей';
    default:
      return s;
  }
}
