import * as Haptics from 'expo-haptics';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Text } from '@/components/ui/Text';
import { D, F } from '@/lib/design';
import { HISTORY_ERAS } from '@/lib/history';

type Props = {
  selected: string[];
  onChange: (eras: string[]) => void;
};

/** Чипы эпох над шкалой: пустой выбор — все эпохи архива. Шаги 15 мин / час / день / неделя не трогаем. */
export function EraChips({ selected, onChange }: Props) {
  const all = selected.length === 0;
  const toggle = (era: string) => {
    Haptics.selectionAsync().catch(() => {});
    if (selected.includes(era)) onChange(selected.filter((e) => e !== era));
    else onChange([...selected, era]);
  };
  return (
    <View style={styles.wrap}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
        <Pressable
          onPress={() => {
            Haptics.selectionAsync().catch(() => {});
            onChange([]);
          }}
          style={[styles.chip, all && styles.chipOn]}
          accessibilityRole="button"
          accessibilityState={{ selected: all }}
          accessibilityLabel="Все эпохи"
        >
          <Text style={[styles.text, all && styles.textOn]}>Все</Text>
        </Pressable>
        {HISTORY_ERAS.map((era) => {
          const on = selected.includes(era);
          return (
            <Pressable
              key={era}
              onPress={() => toggle(era)}
              style={[styles.chip, on && styles.chipOn]}
              accessibilityRole="button"
              accessibilityState={{ selected: on }}
              accessibilityLabel={era}
            >
              <Text style={[styles.text, on && styles.textOn]} numberOfLines={1}>
                {era}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { paddingBottom: 8 },
  row: { paddingHorizontal: 4, gap: 8, alignItems: 'center' },
  chip: {
    minHeight: 44,
    paddingHorizontal: 14,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: D.line,
    backgroundColor: D.white,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chipOn: { backgroundColor: D.ink, borderColor: D.ink },
  text: { fontFamily: F.sansMedium, fontSize: 13, color: D.ink },
  textOn: { color: D.white },
});
