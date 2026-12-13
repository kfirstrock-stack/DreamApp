import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, ScrollView, StyleSheet, View } from 'react-native';
import { Text, TextInput } from '@/components/ui/Text';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { EventsHeader } from '@/components/events/EventsHeader';
import { ScreenState } from '@/components/events/ScreenState';
import { PillButton } from '@/components/ui/PillButton';
import { useAuth } from '@/lib/auth';
import { D, F } from '@/lib/design';
import { consentLabel } from '@/lib/eventFormat';
import { parseGlimikaLink } from '@/lib/eventLinks';
import { decidePhotoConsent } from '@/lib/events';

export default function ConsentDecideScreen() {
  const insets = useSafeAreaInsets();
  const { session, ready } = useAuth();
  const params = useLocalSearchParams<{ token?: string; url?: string }>();
  const initial = params.token || (params.url ? parseGlimikaLink(String(params.url)) : null);
  const fromLink = typeof initial === 'object' && initial && initial.kind === 'consent' ? initial.token : '';
  const [token, setToken] = useState(typeof initial === 'string' ? String(initial) : fromLink);
  const [status, setStatus] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const decide = async (decision: 'granted' | 'declined' | 'withdrawn') => {
    if (!session) return router.push('/sign-in');
    const raw = token.trim();
    const parsed = parseGlimikaLink(raw);
    const value = parsed?.kind === 'consent' ? parsed.token : raw.replace(/^https?:\/\/glimika\.app\/c\//, '');
    if (!value) return Alert.alert('Ссылка', 'Вставьте ссылку из приглашения.');
    setBusy(true);
    try {
      await decidePhotoConsent(value, decision);
      setStatus(decision);
    } catch (e) {
      Alert.alert('Не получилось', e instanceof Error ? e.message : 'Проверьте ссылку и что вы вошли в аккаунт.');
    } finally {
      setBusy(false);
    }
  };

  if (ready && !session) {
    return (
      <View style={[styles.root, { paddingTop: insets.top + 9 }]}>
        <EventsHeader title="Согласие на снимок" />
        <ScreenState kind="empty" message="Чтобы дать или отозвать согласие, войдите в аккаунт." />
        <View style={{ paddingHorizontal: 24 }}>
          <PillButton title="Войти в аккаунт" onPress={() => router.push('/sign-in')} />
        </View>
      </View>
    );
  }

  return (
    <ScrollView
      style={styles.root}
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={{ paddingTop: insets.top + 9, paddingBottom: Math.max(insets.bottom, 16) + 32 }}
    >
      <EventsHeader title="Согласие на снимок" />
      <View style={styles.body}>
        <Text style={styles.lead}>
          Вы решаете, можно ли показать снимок с ребёнком другим участникам события. Нужно согласие каждого указанного
          родителя или опекуна. Потом согласие можно отозвать.
        </Text>

        {status ? (
          <View style={styles.result}>
            <Text style={styles.resultTitle}>{consentLabel(status)}</Text>
            <Text style={styles.lead}>Спасибо. Автор снимка увидит это решение в альбоме события.</Text>
            <PillButton title="К событиям" kind="secondary" onPress={() => router.replace('/events')} />
          </View>
        ) : (
          <>
            <Text style={styles.label}>ССЫЛКА ИЗ ПРИГЛАШЕНИЯ</Text>
            <TextInput
              value={token}
              onChangeText={setToken}
              autoCapitalize="none"
              autoCorrect={false}
              placeholder="https://glimika.app/c/…"
              placeholderTextColor={D.ink60}
              style={styles.input}
            />
            <View style={{ height: 20 }} />
            <PillButton title="Дать согласие" onPress={() => decide('granted')} loading={busy} disabled={busy || !token.trim()} />
            <View style={{ height: 12 }} />
            <PillButton title="Отклонить" kind="secondary" onPress={() => decide('declined')} disabled={busy || !token.trim()} />
            <View style={{ height: 12 }} />
            <PillButton title="Отозвать согласие" kind="quiet" onPress={() => decide('withdrawn')} disabled={busy || !token.trim()} />
          </>
        )}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: D.paper },
  body: { paddingHorizontal: 24, marginTop: 20 },
  lead: { fontFamily: F.sans, fontSize: 15, lineHeight: 22, color: D.ink60, marginBottom: 20 },
  label: { fontFamily: F.mono, fontSize: 11, letterSpacing: 0.66, color: D.ink60, marginBottom: 10 },
  input: {
    backgroundColor: D.white,
    borderRadius: 16,
    paddingHorizontal: 16,
    paddingVertical: 14,
    fontFamily: F.sans,
    fontSize: 16,
    color: D.ink,
  },
  result: { gap: 8 },
  resultTitle: { fontFamily: F.serifItalic, fontSize: 26, lineHeight: 34, color: D.ink },
});
