import { StyleSheet, View } from 'react-native';
import { Text } from '@/components/ui/Text';
import { RoundButton } from '@/components/ui/RoundButton';
import { router } from 'expo-router';
import { D, F } from '@/lib/design';
import type { ReactNode } from 'react';

export function EventsHeader({ title, right }: { title: string; right?: ReactNode }) {
  return (
    <View style={styles.head}>
      <RoundButton icon="back" label="Назад" onPress={() => router.back()} />
      <Text style={styles.title} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>
        {title}
      </Text>
      {right ?? <View style={{ width: 46 }} />}
    </View>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16 },
  title: { flex: 1, fontFamily: F.serif, fontSize: 28, lineHeight: 36, color: D.ink },
});
