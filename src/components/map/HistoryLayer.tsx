import { memo, useEffect } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Text } from '@/components/ui/Text';
import Animated, { useAnimatedStyle, type SharedValue } from 'react-native-reanimated';
import { D, F } from '@/lib/design';
import { project, type MapRegion } from '@/lib/geo';
import { historyOriginalUrls, type HistoryPin } from '@/lib/history';
import { HistoryImage, prefetchHistoryUrls } from '@/components/history/HistoryImage';

export const HISTORY_PIN = 54;
const STACK = 58;
const PAPER = '#E8D3A8';
const SEPIA = 'rgba(112, 66, 20, 0.38)';
const INK = '#5A3A1A';

type Props = {
  pins: HistoryPin[];
  region: SharedValue<MapRegion>;
  width: number;
  height: number;
  onPress: (pin: HistoryPin) => void;
};

type PinProps = HistoryPin & {
  region: SharedValue<MapRegion>;
  width: number;
  height: number;
  onPress: (pin: HistoryPin) => void;
};

const HistoryMarker = memo(function HistoryMarker({
  id, lat, lon, year_label, title_ru, thumb_url, point_count, item_ids, region, width, height, onPress, ...rest
}: PinProps) {
  const pin: HistoryPin = { id, lat, lon, year_label, title_ru, thumb_url, point_count, item_ids, ...rest };
  const thumbs = historyOriginalUrls(pin, 'thumb');
  const stack = point_count > 1;
  const pos = useAnimatedStyle(() => {
    const p = project(lat, lon, region.value, width, height);
    const off = p.x < -80 || p.y < -80 || p.x > width + 80 || p.y > height + 80;
    return {
      opacity: off ? 0 : 1,
      transform: [{ translateX: p.x - HISTORY_PIN / 2 }, { translateY: p.y - HISTORY_PIN / 2 }],
    };
  });

  return (
    <Animated.View style={[styles.pin, pos]} pointerEvents="box-none">
      <Pressable
        onPress={() => onPress(pin)}
        hitSlop={8}
        accessibilityRole="button"
        accessibilityLabel={`${title_ru}, ${year_label}${stack ? `, стопка, ${point_count} фото` : ''}`}
      >
        {stack && (
          <>
            <View style={[styles.frame, styles.back, styles.backA]} />
            <View style={[styles.frame, styles.back, styles.backB]} />
          </>
        )}
        <View style={[styles.frame, stack && styles.stackFrame]}>
          {thumbs.length ? (
            <HistoryImage urls={thumbs} style={styles.img} contentFit="cover" recyclingKey={id} />
          ) : (
            <View style={[styles.img, { backgroundColor: PAPER }]} />
          )}
          <View pointerEvents="none" style={styles.sepia} />
        </View>
        {stack && (
          <View style={styles.badge}>
            <Text style={styles.badgeText} maxFontSizeMultiplier={1.3}>
              {point_count}
            </Text>
          </View>
        )}
        <View style={[styles.chip, stack && { marginTop: 8 }]}>
          <Text style={styles.chipText} maxFontSizeMultiplier={1.3} numberOfLines={1}>
            {year_label}
          </Text>
        </View>
      </Pressable>
    </Animated.View>
  );
});

/** Архивные маркеры поверх карты: сепия, год, стопка. Позиции считает project(), как у MomentLayer. */
export function HistoryLayer({ pins, region, width, height, onPress }: Props) {
  useEffect(() => {
    prefetchHistoryUrls(pins.slice(0, 80).flatMap((p) => historyOriginalUrls(p, 'thumb').slice(0, 1)));
  }, [pins]);
  return (
    <View style={styles.layer} pointerEvents="box-none">
      {pins.map((p) => (
        <HistoryMarker key={p.id} {...p} region={region} width={width} height={height} onPress={onPress} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  layer: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 },
  pin: { position: 'absolute', left: 0, top: 0, width: HISTORY_PIN, alignItems: 'center' },
  frame: {
    width: HISTORY_PIN,
    height: HISTORY_PIN,
    borderRadius: 14,
    borderWidth: 3,
    borderColor: PAPER,
    overflow: 'hidden',
    backgroundColor: PAPER,
    shadowColor: '#17120D',
    shadowOpacity: 0.22,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 5 },
    elevation: 5,
  },
  back: { position: 'absolute', top: 0, left: (HISTORY_PIN - STACK) / 2, width: STACK, height: STACK, backgroundColor: '#D9C49A' },
  backA: { transform: [{ translateX: -10 }, { translateY: 8 }, { rotate: '9deg' }] },
  backB: { transform: [{ translateX: 7 }, { translateY: -9 }, { rotate: '-7deg' }] },
  stackFrame: { width: STACK, height: STACK, marginHorizontal: (HISTORY_PIN - STACK) / 2, borderWidth: 3.5 },
  img: { width: '100%', height: '100%' },
  sepia: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: SEPIA },
  badge: {
    position: 'absolute',
    top: -6,
    right: -10,
    minWidth: 22,
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 999,
    backgroundColor: INK,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: { fontFamily: F.mono, fontSize: 11, color: D.paper },
  chip: {
    alignSelf: 'center',
    marginTop: 4,
    maxWidth: 88,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 999,
    backgroundColor: INK,
  },
  chipText: { fontFamily: F.mono, fontSize: 11, color: D.paper },
});
