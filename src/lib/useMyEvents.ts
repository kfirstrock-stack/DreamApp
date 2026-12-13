import { useCallback, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { useAuth } from '@/lib/auth';
import { fetchMyEvents, type EventSummary } from '@/lib/events';

export function useMyEvents() {
  const { session } = useAuth();
  const [events, setEvents] = useState<EventSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(() => {
    if (!session) {
      setEvents([]);
      setError(null);
      return;
    }
    setError(null);
    fetchMyEvents()
      .then((list) => {
        setEvents(list);
        setError(null);
      })
      .catch((e: unknown) => {
        setError(e instanceof Error ? e.message : 'Не получилось загрузить события');
        setEvents((prev) => prev ?? []);
      });
  }, [session]);

  useFocusEffect(
    useCallback(() => {
      reload();
    }, [reload]),
  );

  return { events, error, reload };
}
