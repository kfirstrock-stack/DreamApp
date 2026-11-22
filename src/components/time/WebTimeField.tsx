// Веб: нативный time-input вместо колеса (скролл, выделение текста и рассинхрон слота).
import { createElement } from 'react';
import { StyleSheet, View } from 'react-native';
import { D, F } from '@/lib/design';

export const TIME_SLOT_MIN = 15;
const pad = (n: number) => String(n).padStart(2, '0');

export function slotToHm(slot: number, slotMin = TIME_SLOT_MIN) {
  const mins = Math.max(0, Math.min((24 * 60) / slotMin - 1, slot)) * slotMin;
  return `${pad(Math.floor(mins / 60))}:${pad(mins % 60)}`;
}

export function hmToSlot(value: string, slotMin = TIME_SLOT_MIN) {
  const [h, m] = value.split(':').map((x) => parseInt(x, 10));
  if (!Number.isFinite(h) || !Number.isFinite(m)) return 0;
  const max = (24 * 60) / slotMin - 1;
  return Math.max(0, Math.min(max, Math.round((h * 60 + m) / slotMin)));
}

/** Поле времени с шагом 15 минут, выглядит как плашка колеса. */
export function WebTimeField({ slot, onChange, slotMin = TIME_SLOT_MIN }: { slot: number; onChange: (slot: number) => void; slotMin?: number }) {
  return (
    <View style={styles.wrap}>
      {createElement('input', {
        type: 'time',
        step: slotMin * 60,
        value: slotToHm(slot, slotMin),
        'aria-label': 'Время',
        onChange: (e: { target: { value: string } }) => {
          if (e.target.value) onChange(hmToSlot(e.target.value, slotMin));
        },
        style: {
          width: '100%',
          height: 56,
          margin: 0,
          border: 'none',
          borderRadius: 16,
          backgroundColor: 'transparent',
          color: D.ink,
          fontFamily: `${F.mono}, "JetBrains Mono", ui-monospace, monospace`,
          fontSize: 30,
          lineHeight: '56px',
          textAlign: 'center',
          outline: 'none',
          colorScheme: 'light',
        },
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    height: 56,
    borderRadius: 16,
    backgroundColor: D.paper,
    overflow: 'hidden',
    justifyContent: 'center',
  },
});
