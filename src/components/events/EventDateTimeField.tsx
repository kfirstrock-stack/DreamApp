import DateTimePicker, { type DateTimePickerEvent } from '@react-native-community/datetimepicker';
import { useState } from 'react';
import { Platform, Pressable, StyleSheet, View } from 'react-native';
import { Text } from '@/components/ui/Text';
import { D, F } from '@/lib/design';

const pad = (n: number) => String(n).padStart(2, '0');
const MONTHS = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];

function formatRu(d: Date): string {
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}, ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function merge(base: Date, next: Date, mode: 'date' | 'time'): Date {
  const d = new Date(base);
  if (mode === 'date') {
    d.setFullYear(next.getFullYear(), next.getMonth(), next.getDate());
  } else {
    d.setHours(next.getHours(), next.getMinutes(), 0, 0);
  }
  return d;
}

export function EventDateTimeField({
  label,
  value,
  onChange,
  minimumDate,
}: {
  label: string;
  value: Date;
  onChange: (d: Date) => void;
  minimumDate?: Date;
}) {
  const [androidMode, setAndroidMode] = useState<null | 'date' | 'time'>(null);

  const onIos = (mode: 'date' | 'time') => (_e: DateTimePickerEvent, date?: Date) => {
    if (!date) return;
    onChange(merge(value, date, mode));
  };

  const onAndroid = (event: DateTimePickerEvent, date?: Date) => {
    if (event.type === 'dismissed' || !androidMode) {
      setAndroidMode(null);
      return;
    }
    if (!date) {
      setAndroidMode(null);
      return;
    }
    const next = merge(value, date, androidMode);
    if (androidMode === 'date') {
      onChange(next);
      setAndroidMode('time');
      return;
    }
    onChange(next);
    setAndroidMode(null);
  };

  return (
    <View>
      <Text style={styles.label}>{label}</Text>
      {Platform.OS === 'ios' ? (
        <View style={styles.iosRow}>
          <DateTimePicker
            value={value}
            mode="date"
            display="compact"
            locale="ru-RU"
            themeVariant="light"
            accentColor={D.sunBtn}
            minimumDate={minimumDate}
            onChange={onIos('date')}
            accessibilityLabel={`${label}, дата`}
          />
          <DateTimePicker
            value={value}
            mode="time"
            display="compact"
            locale="ru-RU"
            themeVariant="light"
            accentColor={D.sunBtn}
            onChange={onIos('time')}
            accessibilityLabel={`${label}, время`}
          />
        </View>
      ) : (
        <>
          <Pressable
            onPress={() => setAndroidMode('date')}
            style={styles.androidRow}
            accessibilityRole="button"
            accessibilityLabel={`${label}: ${formatRu(value)}`}
          >
            <Text style={styles.androidValue}>{formatRu(value)}</Text>
          </Pressable>
          {androidMode ? (
            <DateTimePicker
              value={value}
              mode={androidMode}
              display="default"
              is24Hour
              minimumDate={androidMode === 'date' ? minimumDate : undefined}
              onChange={onAndroid}
            />
          ) : null}
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  label: { fontFamily: F.mono, fontSize: 11, letterSpacing: 0.66, color: D.ink60, marginBottom: 10 },
  iosRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: D.white,
    borderRadius: 16,
    paddingHorizontal: 12,
    paddingVertical: 8,
    minHeight: 52,
  },
  androidRow: {
    backgroundColor: D.white,
    borderRadius: 16,
    paddingHorizontal: 16,
    paddingVertical: 14,
    minHeight: 52,
    justifyContent: 'center',
  },
  androidValue: { fontFamily: F.sans, fontSize: 16, color: D.ink },
});
