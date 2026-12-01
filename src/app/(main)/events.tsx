import { router } from 'expo-router';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Text } from '@/components/ui/Text';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon } from '@/components/Icon';
import { EventsHeader } from '@/components/events/EventsHeader';
import { ScreenState } from '@/components/events/ScreenState';
import { PillButton } from '@/components/ui/PillButton';
import { Stagger } from '@/components/ui/Stagger';
import { useAuth } from '@/lib/auth';
import { D, F } from '@/lib/design';
import { formatWhen, visibilityLabel } from '@/lib/eventFormat';
import type { EventSummary } from '@/lib/events';
import { useMyEvents } from '@/lib/useMyEvents';

export default function EventsListScreen() {
  const insets = useSafeAreaInsets();
  const { session, ready } = useAuth();
  const { events, error, reload } = useMyEvents();

  if (ready && !session) {
    return (
      <View style={[styles.root, { paddingTop: insets.top + 9 }]}>
        <EventsHeader title="Мои события" />
        <ScreenState kind="empty" message="Войдите, чтобы создавать события и входить по ссылке." />
        <View style={{ paddingHorizontal: 24 }}>
          <PillButton title="Войти" onPress={() => router.push('/sign-in')} />
        </View>
      </View>
    );
  }

  return (
    <View style={styles.root}>
      <ScrollView
        contentContainerStyle={{ paddingTop: insets.top + 9, paddingBottom: Math.max(insets.bottom, 16) + 24 }}
        showsVerticalScrollIndicator={false}
      >
        <EventsHeader title="Мои события" />
        <View style={styles.actions}>
          <PillButton title="Создать" onPress={() => router.push('/event-create')} />
          <View style={{ height: 12 }} />
          <PillButton title="Войти по QR" kind="secondary" onPress={() => router.push('/event-join')} />
        </View>

        {events == null && !error ? <ScreenState kind="loading" message="Собираем ваши события" /> : null}
        {error ? <ScreenState kind="error" message={error} onRetry={reload} /> : null}
        {events && events.length === 0 && !error ? (
          <ScreenState kind="empty" message="Пока нет событий. Создайте своё или войдите по ссылке или QR." />
        ) : null}
        {events && events.length > 0 ? (
          <View style={styles.list}>
            {events.map((e, i) => (
              <Stagger key={e.id} i={i}>
                <EventRow e={e} />
              </Stagger>
            ))}
          </View>
        ) : null}
      </ScrollView>
    </View>
  );
}

function EventRow({ e }: { e: EventSummary }) {
  return (
    <Pressable
      onPress={() => router.push({ pathname: '/event/[id]', params: { id: e.id } })}
      style={({ pressed }) => [styles.card, pressed && { opacity: 0.88 }]}
      accessibilityRole="button"
      accessibilityLabel={e.title}
    >
      <View style={{ flex: 1, gap: 4 }}>
        <Text style={styles.cardTitle} numberOfLines={2}>
          {e.title}
        </Text>
        <Text style={styles.meta} numberOfLines={1}>
          {formatWhen(e.starts_at, e.ends_at)}
        </Text>
        <Text style={styles.meta} numberOfLines={1}>
          {e.place_name ? `${e.place_name} · ` : ''}
          {visibilityLabel(e.visibility)}
          {e.adults_only ? ' · 18+' : ''}
          {` · ${e.member_count} уч.`}
        </Text>
      </View>
      <Icon name="chevR" size={16} color={D.ink} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: D.paper },
  actions: { paddingHorizontal: 24, marginTop: 24, marginBottom: 8 },
  list: { paddingHorizontal: 20, gap: 10, marginTop: 12 },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: D.white,
    borderRadius: 20,
    paddingVertical: 16,
    paddingLeft: 16,
    paddingRight: 14,
    minHeight: 88,
  },
  cardTitle: { fontFamily: F.sansSemi, fontSize: 16, lineHeight: 22, color: D.ink },
  meta: { fontFamily: F.sans, fontSize: 13, lineHeight: 18, color: D.ink60 },
});
