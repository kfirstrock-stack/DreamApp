import * as Linking from 'expo-linking';
import { router } from 'expo-router';
import { useEffect } from 'react';
import { parseGlimikaLink } from '@/lib/eventLinks';

function open(url: string | null) {
  if (!url) return;
  const p = parseGlimikaLink(url);
  if (!p) return;
  if (p.kind === 'event') {
    router.push({ pathname: '/event-join', params: { publicId: p.publicId, k: p.joinKey ?? '' } });
  } else if (p.kind === 'consent') {
    router.push({ pathname: '/consent-decide', params: { token: p.token } });
  }
}

/** Слушает https://glimika.app/e/…, /c/… и dreamapp:// — универсальные ссылки на устройство ещё нужно прописать в Apple. */
export function useEventDeepLinks() {
  useEffect(() => {
    Linking.getInitialURL().then((url) => { setTimeout(() => open(url), 400); }).catch(() => {});
    const sub = Linking.addEventListener('url', (e) => open(e.url));
    return () => sub.remove();
  }, []);
}
