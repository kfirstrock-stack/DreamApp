import { memo, useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Text } from '@/components/ui/Text';
import Animated, { useAnimatedStyle, type SharedValue } from 'react-native-reanimated';
import { D, F } from '@/lib/design';
import { project, type MapRegion } from '@/lib/geo';
import { fetchHistoryItems, historyOriginalUrls, type HistoryItem, type HistoryPin } from '@/lib/history';
import { HistoryImage, prefetchHistoryUrls } from '@/components/history/HistoryImage';

export const HISTORY_PIN = 54;
const STACK = 58;
const PAPER = '#E8D3A8';
const SEPIA = 'rgba(112, 66, 20, 0.38)';
const INK = '#5A3A1A';
const CLUSTER_FROM = 0.045;

type Cluster = { kind: 'cluster'; id: string; lat: number; lon: number; count: number; pins: HistoryPin[] };
type Shown = HistoryPin | Cluster;

type Props = {
  pins: HistoryPin[];
  region: SharedValue<MapRegion>;
  longitudeDelta: number;
  width: number;
  height: number;
  onPress: (pin: HistoryPin) => void;
  onCluster: (lat: number, lon: number) => void;
};

type PinProps = HistoryPin & {
  region: SharedValue<MapRegion>;
  width: number;
  height: number;
  onPress: (pin: HistoryPin) => void;
};

function isCluster(item: Shown): item is Cluster {
  return 'kind' in item && item.kind === 'cluster';
}

/** На мелком масштабе соседние точки собираются в один маркер. */
function clusterPins(pins: HistoryPin[], lngDelta: number): Shown[] {
  if (lngDelta <= CLUSTER_FROM || pins.length < 2) return pins;
  const cell = lngDelta / 7;
  const groups = new Map<string, HistoryPin[]>();
  for (const pin of pins) {
    const key = `${Math.floor(pin.lat / cell)}:${Math.floor(pin.lon / cell)}`;
    const group = groups.get(key);
    if (group) group.push(pin);
    else groups.set(key, [pin]);
  }
  const shown: Shown[] = [];
  for (const [key, group] of groups) {
    if (group.length === 1) {
      shown.push(group[0]);
      continue;
    }
    const lat = group.reduce((sum, pin) => sum + pin.lat, 0) / group.length;
    const lon = group.reduce((sum, pin) => sum + pin.lon, 0) / group.length;
    const count = group.reduce((sum, pin) => sum + Math.max(1, pin.point_count), 0);
    shown.push({ kind: 'cluster', id: `c:${key}`, lat, lon, count, pins: group });
  }
  return shown;
}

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

const ClusterMarker = memo(function ClusterMarker({
  cluster, region, width, height, onPress,
}: {
  cluster: Cluster;
  region: SharedValue<MapRegion>;
  width: number;
  height: number;
  onPress: (cluster: Cluster) => void;
}) {
  const pos = useAnimatedStyle(() => {
    const p = project(cluster.lat, cluster.lon, region.value, width, height);
    const off = p.x < -80 || p.y < -80 || p.x > width + 80 || p.y > height + 80;
    return {
      opacity: off ? 0 : 1,
      transform: [{ translateX: p.x - 28 }, { translateY: p.y - 28 }],
    };
  });
  return (
    <Animated.View style={[styles.cluster, pos]} pointerEvents="box-none">
      <Pressable
        onPress={() => onPress(cluster)}
        hitSlop={8}
        accessibilityRole="button"
        accessibilityLabel={`Архив, ${cluster.count} снимков`}
        style={styles.clusterBtn}
      >
        <Text style={styles.clusterText} maxFontSizeMultiplier={1.3}>
          {cluster.count}
        </Text>
      </Pressable>
    </Animated.View>
  );
});

function Spider({
  pin, items, region, width, height, onPick, onClose,
}: {
  pin: HistoryPin;
  items: HistoryItem[];
  region: SharedValue<MapRegion>;
  width: number;
  height: number;
  onPick: (item: HistoryItem) => void;
  onClose: () => void;
}) {
  const shown = items.slice(0, 8);
  return (
    <View style={styles.spider} pointerEvents="box-none">
      <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Свернуть стопку" />
      {shown.map((item, i) => (
        <SpiderThumb
          key={item.id}
          item={item}
          index={i}
          total={shown.length}
          lat={pin.lat}
          lon={pin.lon}
          region={region}
          width={width}
          height={height}
          onPick={onPick}
        />
      ))}
    </View>
  );
}

function SpiderThumb({
  item, index, total, lat, lon, region, width, height, onPick,
}: {
  item: HistoryItem;
  index: number;
  total: number;
  lat: number;
  lon: number;
  region: SharedValue<MapRegion>;
  width: number;
  height: number;
  onPick: (item: HistoryItem) => void;
}) {
  const urls = historyOriginalUrls(item, 'thumb');
  const pos = useAnimatedStyle(() => {
    const p = project(lat, lon, region.value, width, height);
    const angle = -Math.PI / 2 + (index * 2 * Math.PI) / Math.max(total, 1);
    const radius = total <= 1 ? 0 : 78;
    return {
      transform: [
        { translateX: p.x + Math.cos(angle) * radius - 22 },
        { translateY: p.y + Math.sin(angle) * radius - 22 },
      ],
    };
  });
  return (
    <Animated.View style={[styles.spiderThumb, pos]}>
      <Pressable
        onPress={() => onPick(item)}
        accessibilityRole="button"
        accessibilityLabel={`${item.title_ru}, ${item.year_label}`}
        style={styles.spiderBtn}
      >
        {urls.length ? <HistoryImage urls={urls} style={styles.img} contentFit="cover" recyclingKey={item.id} /> : null}
        <View pointerEvents="none" style={styles.sepia} />
      </Pressable>
    </Animated.View>
  );
}

/** Архивные маркеры поверх карты: сепия, год, стопка. Позиции считает project(), как у MomentLayer. */
export function HistoryLayer({ pins, region, longitudeDelta, width, height, onPress, onCluster }: Props) {
  const shown = useMemo(() => clusterPins(pins, longitudeDelta), [pins, longitudeDelta]);
  const [spider, setSpider] = useState<{ pin: HistoryPin; items: HistoryItem[]; delta: number } | null>(null);
  const spiderOpen =
    spider && spider.delta === longitudeDelta && pins.some((pin) => pin.id === spider.pin.id) ? spider : null;

  useEffect(() => {
    prefetchHistoryUrls(pins.slice(0, 80).flatMap((p) => historyOriginalUrls(p, 'thumb').slice(0, 1)));
  }, [pins]);

  const openPin = (pin: HistoryPin) => {
    if (pin.point_count <= 1 || pin.item_ids.length <= 1) {
      onPress(pin);
      return;
    }
    fetchHistoryItems(pin.item_ids)
      .then((items) => {
        if (items.length <= 1) onPress(pin);
        else {
          prefetchHistoryUrls(items.flatMap((item) => historyOriginalUrls(item, 'thumb').slice(0, 1)));
          setSpider({ pin, items, delta: longitudeDelta });
        }
      })
      .catch(() => onPress(pin));
  };

  return (
    <View style={styles.layer} pointerEvents="box-none">
      {shown.map((item) =>
        isCluster(item) ? (
          <ClusterMarker
            key={item.id}
            cluster={item}
            region={region}
            width={width}
            height={height}
            onPress={(cluster) => onCluster(cluster.lat, cluster.lon)}
          />
        ) : (
          <HistoryMarker key={item.id} {...item} region={region} width={width} height={height} onPress={openPin} />
        ),
      )}
      {spiderOpen ? (
        <Spider
          pin={spiderOpen.pin}
          items={spiderOpen.items}
          region={region}
          width={width}
          height={height}
          onClose={() => setSpider(null)}
          onPick={(picked) => {
            setSpider(null);
            onPress({ ...spiderOpen.pin, id: picked.id });
          }}
        />
      ) : null}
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
  cluster: { position: 'absolute', left: 0, top: 0, width: 56, height: 56 },
  clusterBtn: {
    width: 56,
    height: 56,
    borderRadius: 28,
    borderWidth: 3,
    borderColor: PAPER,
    backgroundColor: INK,
    alignItems: 'center',
    justifyContent: 'center',
  },
  clusterText: { fontFamily: F.mono, fontSize: 14, color: D.paper },
  spider: { ...StyleSheet.absoluteFill, zIndex: 4 },
  spiderThumb: { position: 'absolute', left: 0, top: 0, width: 44, height: 44 },
  spiderBtn: {
    width: 44,
    height: 44,
    borderRadius: 12,
    borderWidth: 2,
    borderColor: PAPER,
    overflow: 'hidden',
    backgroundColor: PAPER,
  },
});
