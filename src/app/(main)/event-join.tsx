import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, View } from 'react-native';
import { Text, TextInput } from '@/components/ui/Text';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { EventsHeader } from '@/components/events/EventsHeader';
import { ScreenState } from '@/components/events/ScreenState';
import { PillButton } from '@/components/ui/PillButton';
import { useAuth } from '@/lib/auth';
import { D, F } from '@/lib/design';
import { parseGlimikaLink } from '@/lib/eventLinks';
import { joinEvent } from '@/lib/events';

export default function EventJoinScreen() {
  const insets = useSafeAreaInsets();
  const { session, ready } = useAuth();
  const params = useLocalSearchParams<{ publicId?: string; k?: string; url?: string }>();
  const [link, setLink] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (params.url) setLink(String(params.url));
    else if (params.publicId) {
      const k = params.k ? `?k=${params.k}` : '';
      setLink(`https://glimika.app/e/${params.publicId}${k}`);
    }
  }, [params.publicId, params.k, params.url]);

  const submit = async (raw?: string) => {
    if (!session) return router.push('/sign-in');
    const parsed = parseGlimikaLink((raw ?? link).trim()) ?? guess(raw ?? link);
    if (!parsed || parsed.kind !== 'event') {
      return Alert.alert('Ссылка', 'Вставьте ссылку вида https://glimika.app/e/… или отсканируйте QR.');
    }
    setBusy(true);
    try {
      const id = await joinEvent(parsed.publicId, parsed.joinKey);
      router.replace({ pathname: '/event/[id]', params: { id } });
    } catch (e) {
      Alert.alert('Не получилось войти', e instanceof Error ? e.message : 'Проверьте ссылку и ключ.');
    } finally {
      setBusy(false);
    }
  };

  if (ready && !session) {
    return (
      <View style={[styles.root, { paddingTop: insets.top + 9 }]}>
        <EventsHeader title="Войти в событие" />
        <ScreenState kind="empty" message="Чтобы войти по ссылке, сначала войдите в аккаунт." />
        <View style={{ paddingHorizontal: 24 }}>
          <PillButton title="Войти в аккаунт" onPress={() => router.push('/sign-in')} />
        </View>
      </View>
    );
  }

  return (
    <KeyboardAvoidingView style={styles.root} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingTop: insets.top + 9, paddingBottom: Math.max(insets.bottom, 16) + 32 }}
      >
        <EventsHeader title="Войти в событие" />
        <View style={styles.body}>
          <Text style={styles.lead}>
            Вставьте ссылку из приглашения или откройте её с телефона. QR можно отсканировать камерой и перейти в Glimika.
          </Text>
          <Text style={styles.label}>ССЫЛКА ИЛИ КОД</Text>
          <TextInput
            value={link}
            onChangeText={setLink}
            autoCapitalize="none"
            autoCorrect={false}
            placeholder="https://glimika.app/e/…"
            placeholderTextColor={D.ink60}
            style={styles.input}
          />
          <View style={{ height: 20 }} />
          <PillButton title="Войти" onPress={() => submit()} loading={busy} disabled={busy || !link.trim()} />
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function guess(raw: string): { kind: 'event'; publicId: string; joinKey: string | null } | null {
  const t = raw.trim().toLowerCase();
  const m = t.match(/([0-9a-hjkmnp-tv-z]{12})(?:\?k=([0-9a-hjkmnp-tv-z]{8}))?/);
  if (!m) return null;
  return { kind: 'event', publicId: m[1], joinKey: m[2] ?? null };
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: D.paper },
  body: { paddingHorizontal: 24, marginTop: 24 },
  lead: { fontFamily: F.sans, fontSize: 15, lineHeight: 22, color: D.ink60, marginBottom: 24 },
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
});
