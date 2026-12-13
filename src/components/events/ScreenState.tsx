import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { Text } from '@/components/ui/Text';
import { PillButton } from '@/components/ui/PillButton';
import { D, F } from '@/lib/design';

export function ScreenState({
  kind,
  message,
  onRetry,
}: {
  kind: 'loading' | 'empty' | 'error';
  message: string;
  onRetry?: () => void;
}) {
  return (
    <View style={styles.box}>
      {kind === 'loading' ? <ActivityIndicator color={D.ink} /> : null}
      <Text style={styles.title}>{kind === 'loading' ? 'Загружаем' : kind === 'error' ? 'Не получилось' : 'Пока пусто'}</Text>
      <Text style={styles.msg}>{message}</Text>
      {kind === 'error' && onRetry ? <PillButton title="Повторить" onPress={onRetry} small /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { paddingVertical: 36, paddingHorizontal: 24, alignItems: 'center', gap: 8 },
  title: { fontFamily: F.serifItalic, fontSize: 22, lineHeight: 32, color: D.ink, textAlign: 'center' },
  msg: { fontFamily: F.sans, fontSize: 15, lineHeight: 22, color: D.ink60, textAlign: 'center' },
});
