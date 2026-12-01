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

function eventCountLabel(n: number): string {
  const n10 = n % 10;
  const n100 = n % 100;
  if (n10 === 1 && n100 !== 11) return `${n} событие`;
  if (n10 >= 2 && n10 <= 4 && (n100 < 12 || n100 > 14)) return `${n} события`;
  return `${n} событий`;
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
  const countText = eventCountLabel(count);
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [styles.card, pressed && { opacity: 0.85 }]}
      accessibilityRole="button"
      accessibilityLabel={empty ? 'Мои события. Создать или войти по QR' : `Мои события, ${countText}`}
    >
      <View style={styles.copy}>
        <Text style={styles.title}>Мои события</Text>
        <Text style={styles.meta} numberOfLines={1}>
          {events == null ? 'Загружаем…' : subtitle(events)}
        </Text>
      </View>
      {!empty && (
        <View style={styles.count} accessibilityElementsHidden importantForAccessibility="no">
          <Text style={styles.countText}>{countText}</Text>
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
  count: {
    paddingHorizontal: 10,
    height: 24,
    borderRadius: 999,
    backgroundColor: D.paper2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  countText: { fontFamily: F.sansSemi, fontSize: 13, lineHeight: 16, color: D.ink },
});
