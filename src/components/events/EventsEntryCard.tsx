import { Pressable, StyleSheet, View } from 'react-native';
import { Text } from '@/components/ui/Text';
import { Icon } from '@/components/Icon';
import { D, F } from '@/lib/design';
import type { EventSummary } from '@/lib/events';

function subtitle(events: EventSummary[]): string {
  if (!events.length) return 'Создать или войти по QR';
  const title = events[0].title;
  const more = events.length - 1;
  return more > 0 ? `${title} · ещё ${more}` : title;
}

export function EventsEntryCard({
  events,
  onPress,
}: {
  events: EventSummary[] | null;
  onPress: () => void;
}) {
  const count = events?.length ?? 0;
  const empty = !events || count === 0;
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [styles.card, pressed && { opacity: 0.85 }]}
      accessibilityRole="button"
      accessibilityLabel={empty ? 'Мои события. Создать или войти по QR' : `Мои события, ${count}`}
    >
      <View style={styles.copy}>
        <Text style={styles.title}>Мои события</Text>
        <Text style={styles.meta} numberOfLines={1}>
          {events == null ? 'Загружаем…' : subtitle(events)}
        </Text>
      </View>
      {!empty && (
        <View style={styles.badge} accessibilityLabel={`${count} событий`}>
          <Text style={styles.badgeText}>{count}</Text>
        </View>
      )}
      <Icon name="chevR" size={16} color={D.ink} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: D.sunSoft,
    borderRadius: 20,
    paddingVertical: 14,
    paddingLeft: 16,
    paddingRight: 14,
    gap: 10,
    minHeight: 72,
  },
  copy: { flex: 1, gap: 4 },
  title: { fontFamily: F.sansSemi, fontSize: 16, color: D.ink },
  meta: { fontFamily: F.sans, fontSize: 13, lineHeight: 18, color: D.ink60 },
  badge: {
    minWidth: 24,
    height: 24,
    paddingHorizontal: 8,
    borderRadius: 999,
    backgroundColor: D.sunBtn,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: { fontFamily: F.sansSemi, fontSize: 13, lineHeight: 16, color: D.white },
});
