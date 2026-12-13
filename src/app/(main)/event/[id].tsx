import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { Alert, Pressable, ScrollView, Share, StyleSheet, View } from 'react-native';
import { Text } from '@/components/ui/Text';
import { useFocusEffect } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import QRCode from 'react-native-qrcode-svg';
import { EventsHeader } from '@/components/events/EventsHeader';
import { ScreenState } from '@/components/events/ScreenState';
import { PillButton } from '@/components/ui/PillButton';
import { useAuth } from '@/lib/auth';
import { D, F } from '@/lib/design';
import { formatWhen, visibilityLabel } from '@/lib/eventFormat';
import { eventUrl, loadJoinKey } from '@/lib/eventLinks';
import { fetchEvent, rotateJoinKey, type EventSummary } from '@/lib/events';

export default function EventPage() {
  const insets = useSafeAreaInsets();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { session } = useAuth();
  const [event, setEvent] = useState<EventSummary | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [joinKey, setJoinKey] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    if (!id) return;
    setError(null);
    fetchEvent(id)
      .then(async (e) => {
        setEvent(e);
        if (e) setJoinKey(await loadJoinKey(e.id));
      })
      .catch((err: unknown) => {
        setError(err instanceof Error ? err.message : 'Не получилось открыть событие');
        setEvent(null);
      });
  }, [id]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const isOrg = event?.role === 'organizer' && event.organizer_id === session?.user.id;
  const needsKey = event && event.visibility !== 'open';
  const url = event ? eventUrl(event.public_id, needsKey ? joinKey : null) : '';
  const publicUrl = event ? eventUrl(event.public_id) : '';

  const share = async () => {
    if (!url) return;
    try {
      await Share.share({ message: `${event?.title ?? 'Событие'}\n${url}` });
    } catch {}
  };

  const rotate = () => {
    if (!event) return;
    Alert.alert('Новый ключ', 'Старая ссылка с ключом перестанет работать.', [
      { text: 'Отмена', style: 'cancel' },
      {
        text: 'Обновить',
        style: 'destructive',
        onPress: async () => {
          setBusy(true);
          try {
            const key = await rotateJoinKey(event.id);
            setJoinKey(key);
          } catch (e) {
            Alert.alert('Не получилось', e instanceof Error ? e.message : 'Попробуйте ещё раз.');
          } finally {
            setBusy(false);
          }
        },
      },
    ]);
  };

  return (
    <View style={styles.root}>
      <ScrollView contentContainerStyle={{ paddingTop: insets.top + 9, paddingBottom: Math.max(insets.bottom, 16) + 32 }}>
        <EventsHeader title={event?.title ?? 'Событие'} />
        {event === undefined && !error ? <ScreenState kind="loading" message="Открываем событие" /> : null}
        {error ? <ScreenState kind="error" message={error} onRetry={load} /> : null}
        {event === null && !error ? <ScreenState kind="empty" message="Событие не найдено или у вас нет доступа." /> : null}

        {event ? (
          <View style={styles.body}>
            <Text style={styles.meta}>{formatWhen(event.starts_at, event.ends_at)}</Text>
            {event.place_name ? <Text style={styles.meta}>{event.place_name}</Text> : null}
            <Text style={styles.meta}>
              {visibilityLabel(event.visibility)}
              {event.adults_only ? ' · только для взрослых' : ''}
              {` · ${event.member_count} участников · ${event.photo_count} фото`}
            </Text>

            <View style={styles.qrWrap}>
              {needsKey && isOrg && !joinKey ? (
                <Text style={styles.warn}>
                  Ключ хранится только на этом устройстве. Если его нет — обновите ключ, тогда появится полная ссылка для QR.
                </Text>
              ) : (
                <View style={styles.qrCard}>
                  <QRCode value={url || publicUrl} size={200} backgroundColor={D.white} color={D.ink} />
                </View>
              )}
              <Text style={styles.url} selectable>
                {needsKey && isOrg && !joinKey ? publicUrl : url || publicUrl}
              </Text>
            </View>

            <PillButton title="Поделиться" onPress={share} icon="share" />
            <View style={{ height: 12 }} />
            <PillButton
              title="Альбом события"
              kind="secondary"
              onPress={() => router.push({ pathname: '/event-album', params: { eventId: event.id } })}
            />

            {isOrg && needsKey ? (
              <Pressable onPress={rotate} disabled={busy} style={styles.rotate} accessibilityRole="button">
                <Text style={styles.rotateText}>{busy ? 'Обновляем ключ…' : 'Обновить ключ входа'}</Text>
              </Pressable>
            ) : null}

            {event.visibility === 'test' ? (
              <Text style={styles.note}>
                Тестовый режим: снимки видят только участники, в общую ленту они не попадают.
              </Text>
            ) : null}
          </View>
        ) : null}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: D.paper },
  body: { paddingHorizontal: 24, marginTop: 20 },
  meta: { fontFamily: F.sans, fontSize: 15, lineHeight: 22, color: D.ink60 },
  qrWrap: { alignItems: 'center', marginTop: 28, marginBottom: 24, gap: 16 },
  qrCard: { backgroundColor: D.white, borderRadius: 24, padding: 20 },
  url: { fontFamily: F.mono, fontSize: 12, lineHeight: 18, color: D.ink60, textAlign: 'center' },
  warn: { fontFamily: F.sans, fontSize: 15, lineHeight: 22, color: D.ink60, textAlign: 'center' },
  rotate: { alignSelf: 'center', marginTop: 20, paddingVertical: 12 },
  rotateText: { fontFamily: F.sansSemi, fontSize: 15, color: D.ink60 },
  note: { marginTop: 20, fontFamily: F.sans, fontSize: 13, lineHeight: 18, color: D.ink60, textAlign: 'center' },
});
