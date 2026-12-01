import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Switch, View } from 'react-native';
import { Text, TextInput } from '@/components/ui/Text';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { EventDateTimeField } from '@/components/events/EventDateTimeField';
import { EventsHeader } from '@/components/events/EventsHeader';
import { PillButton } from '@/components/ui/PillButton';
import { useAuth } from '@/lib/auth';
import { D, F } from '@/lib/design';
import { createEvent, type EventVisibility } from '@/lib/events';

const VIS: { value: EventVisibility; label: string; hint: string }[] = [
  { value: 'open', label: 'Открытое', hint: 'Войти можно по ссылке без ключа' },
  { value: 'closed', label: 'По ключу', hint: 'Нужен ключ из ссылки или QR' },
  { value: 'test', label: 'Тестовое', hint: 'Закрытое, для проверки. Снимки только участникам' },
];

export default function EventCreateScreen() {
  const insets = useSafeAreaInsets();
  const { session } = useAuth();
  const defaults = useMemo(() => {
    const start = new Date();
    start.setMinutes(0, 0, 0);
    const end = new Date(start.getTime() + 4 * 60 * 60 * 1000);
    return { start, end };
  }, []);
  const [title, setTitle] = useState('');
  const [place, setPlace] = useState('');
  const [starts, setStarts] = useState(defaults.start);
  const [ends, setEnds] = useState(defaults.end);
  const [visibility, setVisibility] = useState<EventVisibility>('closed');
  const [adultsOnly, setAdultsOnly] = useState(false);
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    if (!session) return router.push('/sign-in');
    const name = title.trim();
    if (!name) return Alert.alert('Название', 'Напишите, как называется событие.');
    if (ends.getTime() < starts.getTime()) return Alert.alert('Дата', 'Окончание не может быть раньше начала.');
    if (ends.getTime() === starts.getTime()) return Alert.alert('Дата', 'Окончание должно быть позже начала.');
    setBusy(true);
    try {
      const { event } = await createEvent({
        title: name,
        place_name: place.trim() || null,
        starts_at: starts.toISOString(),
        ends_at: ends.toISOString(),
        visibility,
        adults_only: adultsOnly,
      });
      router.replace({ pathname: '/event/[id]', params: { id: event.id } });
    } catch (e) {
      Alert.alert('Не получилось создать', e instanceof Error ? e.message : 'Попробуйте ещё раз.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <KeyboardAvoidingView style={styles.root} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingTop: insets.top + 9, paddingBottom: Math.max(insets.bottom, 16) + 32 }}
      >
        <EventsHeader title="Новое событие" />
        <View style={styles.body}>
          <Text style={styles.label}>НАЗВАНИЕ</Text>
          <TextInput
            value={title}
            onChangeText={setTitle}
            placeholder="Например, День рождения Ани"
            style={styles.input}
            placeholderTextColor={D.ink60}
          />

          <Text style={[styles.label, styles.next]}>МЕСТО</Text>
          <TextInput
            value={place}
            onChangeText={setPlace}
            placeholder="Город или площадка"
            style={styles.input}
            placeholderTextColor={D.ink60}
          />

          <View style={styles.next}>
            <EventDateTimeField
              label="НАЧАЛО"
              value={starts}
              onChange={(d) => {
                setStarts(d);
                if (d.getTime() >= ends.getTime()) setEnds(new Date(d.getTime() + 60 * 60 * 1000));
              }}
            />
          </View>
          <View style={styles.next}>
            <EventDateTimeField
              label="ОКОНЧАНИЕ"
              value={ends}
              minimumDate={starts}
              onChange={(d) => {
                if (d.getTime() < starts.getTime()) {
                  Alert.alert('Дата', 'Окончание не может быть раньше начала.');
                  return;
                }
                setEnds(d);
              }}
            />
          </View>

          <Text style={[styles.label, styles.next]}>КТО МОЖЕТ ВОЙТИ</Text>
          <View style={styles.chips}>
            {VIS.map((v) => {
              const on = v.value === visibility;
              return (
                <Pressable
                  key={v.value}
                  onPress={() => setVisibility(v.value)}
                  style={[styles.chip, on && styles.chipOn]}
                  accessibilityRole="button"
                  accessibilityState={{ selected: on }}
                >
                  <Text style={[styles.chipText, on && styles.chipTextOn]}>{v.label}</Text>
                </Pressable>
              );
            })}
          </View>
          <Text style={styles.hint}>{VIS.find((v) => v.value === visibility)?.hint}</Text>

          <Pressable
            onPress={() => setAdultsOnly((v) => !v)}
            style={styles.toggleRow}
            accessibilityRole="switch"
            accessibilityState={{ checked: adultsOnly }}
            accessibilityLabel="Только для взрослых"
          >
            <View style={{ flex: 1 }}>
              <Text style={styles.toggleTitle}>Только для взрослых</Text>
              <Text style={styles.hint}>
                Для событий 18+ согласие родителей не запрашивается. Если на снимке может быть ребёнок — не включайте.
              </Text>
            </View>
            <Switch
              value={adultsOnly}
              onValueChange={setAdultsOnly}
              trackColor={{ false: D.ink60, true: D.sunBtn }}
              thumbColor={D.white}
              ios_backgroundColor={D.ink60}
              accessible={false}
              importantForAccessibility="no"
            />
          </Pressable>

          <View style={{ height: 24 }} />
          <PillButton title="Создать событие" onPress={submit} loading={busy} disabled={busy} />
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: D.paper },
  body: { paddingHorizontal: 24, marginTop: 24 },
  label: { fontFamily: F.mono, fontSize: 11, letterSpacing: 0.66, color: D.ink60, marginBottom: 10 },
  next: { marginTop: 22 },
  input: {
    backgroundColor: D.white,
    borderRadius: 16,
    paddingHorizontal: 16,
    paddingVertical: 14,
    fontFamily: F.sans,
    fontSize: 16,
    color: D.ink,
  },
  hint: { marginTop: 8, fontFamily: F.sans, fontSize: 13, lineHeight: 18, color: D.ink60 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { paddingHorizontal: 14, paddingVertical: 10, borderRadius: 999, backgroundColor: D.paper2 },
  chipOn: { backgroundColor: D.ink },
  chipText: { fontFamily: F.sansSemi, fontSize: 14, color: D.ink },
  chipTextOn: { color: D.white },
  toggleRow: { flexDirection: 'row', alignItems: 'center', gap: 16, marginTop: 28 },
  toggleTitle: { fontFamily: F.sansSemi, fontSize: 16, color: D.ink },
});
