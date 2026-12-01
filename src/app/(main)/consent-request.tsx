import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, Pressable, ScrollView, Share, StyleSheet, View } from 'react-native';
import { Text, TextInput } from '@/components/ui/Text';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { EventsHeader } from '@/components/events/EventsHeader';
import { ScreenState } from '@/components/events/ScreenState';
import { PillButton } from '@/components/ui/PillButton';
import { useAuth } from '@/lib/auth';
import { D, F } from '@/lib/design';
import { consentLabel } from '@/lib/eventFormat';
import { consentUrl, loadConsentToken, saveConsentToken } from '@/lib/eventLinks';
import { fetchConsents, requestGuardianConsent, type GuardianConsent } from '@/lib/events';

export default function ConsentRequestScreen() {
  const insets = useSafeAreaInsets();
  const { eventId, albumPhotoId } = useLocalSearchParams<{ eventId: string; albumPhotoId: string }>();
  const { session } = useAuth();
  const [rows, setRows] = useState<GuardianConsent[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [contact, setContact] = useState('');
  const [busy, setBusy] = useState(false);
  const [links, setLinks] = useState<Record<string, string>>({});

  const load = useCallback(() => {
    if (!albumPhotoId) return;
    setError(null);
    fetchConsents(albumPhotoId)
      .then(async (list) => {
        setRows(list);
        const next: Record<string, string> = {};
        for (const c of list) {
          const t = await loadConsentToken(c.id);
          if (t) next[c.id] = t;
        }
        setLinks(next);
      })
      .catch((err: unknown) => {
        setError(err instanceof Error ? err.message : 'Не получилось загрузить согласия');
        setRows([]);
      });
  }, [albumPhotoId]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const add = async () => {
    if (!session) return router.push('/sign-in');
    if (!eventId || !albumPhotoId) return;
    if (!name.trim() || !contact.trim()) {
      return Alert.alert('Родитель или опекун', 'Укажите имя и контакт, чтобы отправить запрос.');
    }
    setBusy(true);
    try {
      const { consent, token } = await requestGuardianConsent({
        albumPhotoId,
        eventId,
        name: name.trim(),
        contact: contact.trim(),
      });
      await saveConsentToken(consent.id, token);
      setName('');
      setContact('');
      setLinks((prev) => ({ ...prev, [consent.id]: token }));
      load();
    } catch (e) {
      Alert.alert('Не получилось отправить', e instanceof Error ? e.message : 'Попробуйте ещё раз.');
    } finally {
      setBusy(false);
    }
  };

  const shareLink = async (consentId: string) => {
    const token = links[consentId];
    if (!token) return Alert.alert('Ссылка', 'Ссылка хранится только на этом устройстве. Отправьте новый запрос, если её нет.');
    const url = consentUrl(token);
    try {
      await Share.share({ message: `Пожалуйста, откройте ссылку и решите, можно ли показать снимок:\n${url}` });
    } catch {}
  };

  return (
    <KeyboardAvoidingView style={styles.root} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingTop: insets.top + 9, paddingBottom: Math.max(insets.bottom, 16) + 32 }}
      >
        <EventsHeader title="Согласие родителей" />
        <View style={styles.body}>
          <Text style={styles.lead}>
            Снимок с ребёнком увидят другие участники только когда согласие даст каждый указанный родитель или опекун.
            Согласия организатора недостаточно.
          </Text>

          {rows == null && !error ? <ScreenState kind="loading" message="Загружаем запросы" /> : null}
          {error ? <ScreenState kind="error" message={error} onRetry={load} /> : null}
          {rows && rows.length === 0 && !error ? (
            <ScreenState kind="empty" message="Пока нет запросов. Добавьте родителей или опекунов ниже." />
          ) : null}

          {rows && rows.length > 0 ? (
            <View style={styles.list}>
              {rows.map((c) => (
                <View key={c.id} style={styles.card}>
                  <Text style={styles.name}>{c.guardian_name || 'Родитель или опекун'}</Text>
                  <Text style={styles.status}>{consentLabel(c.status)}</Text>
                  {c.status === 'pending' && links[c.id] ? (
                    <Pressable onPress={() => shareLink(c.id)} style={styles.linkBtn} accessibilityRole="button">
                      <Text style={styles.linkText}>Поделиться ссылкой</Text>
                    </Pressable>
                  ) : null}
                  {c.status === 'pending' && !links[c.id] ? (
                    <Text style={styles.hint}>Ссылка была создана на другом устройстве и здесь недоступна.</Text>
                  ) : null}
                </View>
              ))}
            </View>
          ) : null}

          <Text style={[styles.label, { marginTop: 24 }]}>ИМЯ</Text>
          <TextInput value={name} onChangeText={setName} placeholder="Анна" placeholderTextColor={D.ink60} style={styles.input} />
          <Text style={[styles.label, { marginTop: 18 }]}>КОНТАКТ</Text>
          <TextInput
            value={contact}
            onChangeText={setContact}
            autoCapitalize="none"
            keyboardType="email-address"
            placeholder="email или телефон"
            placeholderTextColor={D.ink60}
            style={styles.input}
          />
          <Text style={styles.hint}>Контакт хранится только как хеш. Ссылку отправьте сами — мы не шлём письма или SMS.</Text>
          <View style={{ height: 16 }} />
          <PillButton title="Запросить у родителей" onPress={add} loading={busy} disabled={busy} />
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: D.paper },
  body: { paddingHorizontal: 24, marginTop: 20 },
  lead: { fontFamily: F.sans, fontSize: 15, lineHeight: 22, color: D.ink60, marginBottom: 16 },
  list: { gap: 10 },
  card: { backgroundColor: D.white, borderRadius: 20, padding: 16, gap: 4 },
  name: { fontFamily: F.sansSemi, fontSize: 16, color: D.ink },
  status: { fontFamily: F.sans, fontSize: 13, lineHeight: 18, color: D.ink60 },
  linkBtn: { marginTop: 8, alignSelf: 'flex-start', paddingVertical: 6 },
  linkText: { fontFamily: F.sansSemi, fontSize: 15, color: D.sunBtn },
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
  hint: { marginTop: 8, fontFamily: F.sans, fontSize: 13, lineHeight: 18, color: D.ink60 },
});
