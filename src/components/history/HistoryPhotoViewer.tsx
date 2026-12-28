import { useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, Pressable, StyleSheet, View, useWindowDimensions, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';
import { Text } from '@/components/ui/Text';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { D, F } from '@/lib/design';
import { HistoryImage } from '@/components/history/HistoryImage';

export type HistoryViewerPage = {
  id: string;
  urls: string[];
  colorUrls: string[];
  canColor: boolean;
};

type Props = {
  pages: HistoryViewerPage[];
  index: number;
  colored: boolean;
  onToggleColor: () => void;
  onClose: (index: number) => void;
};

function ZoomPage({
  page,
  colored,
  width,
  height,
  active,
  onClose,
  onZoom,
}: {
  page: HistoryViewerPage;
  colored: boolean;
  width: number;
  height: number;
  active: boolean;
  onClose: () => void;
  onZoom: (zoomed: boolean) => void;
}) {
  const scale = useSharedValue(1);
  const saved = useSharedValue(1);
  const tx = useSharedValue(0);
  const ty = useSharedValue(0);
  const stx = useSharedValue(0);
  const sty = useSharedValue(0);
  const dismiss = useSharedValue(0);
  const urls = colored && page.canColor ? page.colorUrls : page.urls;

  useEffect(() => {
    if (active) return;
    scale.value = 1;
    saved.value = 1;
    tx.value = 0;
    ty.value = 0;
    stx.value = 0;
    sty.value = 0;
    dismiss.value = 0;
  }, [active, dismiss, saved, scale, stx, sty, tx, ty]);

  const gesture = useMemo(() => {
    const pinch = Gesture.Pinch()
      .onUpdate((e) => {
        scale.value = Math.min(5, Math.max(1, saved.value * e.scale));
      })
      .onEnd(() => {
        saved.value = scale.value;
        scheduleOnRN(onZoom, scale.value > 1.05);
      });
    const dismissPan = Gesture.Pan()
      .activeOffsetY([-18, 18])
      .failOffsetX([-22, 22])
      .onUpdate((e) => {
        if (saved.value <= 1.05) dismiss.value = Math.max(0, e.translationY);
      })
      .onEnd((e) => {
        if (saved.value <= 1.05 && (e.translationY > 90 || e.velocityY > 800)) {
          scheduleOnRN(onClose);
          return;
        }
        dismiss.value = withTiming(0, { duration: 160 });
      });
    const zoomPan = Gesture.Pan()
      .manualActivation(true)
      .onTouchesMove((_e, state) => {
        if (saved.value > 1.05) state.activate();
        else state.fail();
      })
      .onUpdate((e) => {
        tx.value = stx.value + e.translationX;
        ty.value = sty.value + e.translationY;
      })
      .onEnd(() => {
        const mx = (width * (scale.value - 1)) / 2;
        const my = (height * (scale.value - 1)) / 2;
        const cx = Math.min(mx, Math.max(-mx, tx.value));
        const cy = Math.min(my, Math.max(-my, ty.value));
        tx.value = withTiming(cx, { duration: 160 });
        ty.value = withTiming(cy, { duration: 160 });
        stx.value = cx;
        sty.value = cy;
      });
    return Gesture.Simultaneous(pinch, dismissPan, zoomPan);
  }, [height, onClose, onZoom, width]);

  const imgStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: tx.value }, { translateY: ty.value + dismiss.value }, { scale: scale.value }],
    opacity: 1 - Math.min(0.45, dismiss.value / 420),
  }));

  return (
    <View style={{ width, height }}>
      <GestureDetector gesture={gesture}>
        <Animated.View style={[styles.stage, imgStyle]}>
          <HistoryImage urls={urls} style={StyleSheet.absoluteFill} contentFit="contain" recyclingKey={`${page.id}-${colored ? 'c' : 'o'}`} />
        </Animated.View>
      </GestureDetector>
    </View>
  );
}

/** Полный экран стопки: листание в порядке шторки, щипок на каждом снимке, свайп вниз закрывает. */
export function HistoryPhotoViewer({ pages, index, colored, onToggleColor, onClose }: Props) {
  const { width, height } = useWindowDimensions();
  const [page, setPage] = useState(index);
  const [zoomed, setZoomed] = useState(false);
  const listRef = useRef<FlatList<HistoryViewerPage>>(null);
  const pageRef = useRef(index);
  pageRef.current = page;

  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const i = Math.round(e.nativeEvent.contentOffset.x / width);
    if (i !== page && i >= 0 && i < pages.length) {
      setPage(i);
      setZoomed(false);
    }
  };

  const current = pages[page];

  return (
    <View style={styles.wrap}>
      <FlatList
        ref={listRef}
        data={pages}
        keyExtractor={(it) => it.id}
        horizontal
        pagingEnabled
        scrollEnabled={!zoomed}
        initialScrollIndex={Math.min(index, Math.max(0, pages.length - 1))}
        getItemLayout={(_, i) => ({ length: width, offset: width * i, index: i })}
        showsHorizontalScrollIndicator={false}
        onScroll={onScroll}
        scrollEventThrottle={16}
        onMomentumScrollEnd={onScroll}
        renderItem={({ item, index: i }) => (
          <ZoomPage
            page={item}
            colored={colored}
            width={width}
            height={height}
            active={i === page}
            onClose={() => onClose(pageRef.current)}
            onZoom={setZoomed}
          />
        )}
      />
      <View pointerEvents="box-none" style={styles.top}>
        <Text style={styles.counter}>
          {page + 1} / {pages.length}
        </Text>
        {current?.canColor ? (
          <Pressable onPress={onToggleColor} style={styles.colorBtn} accessibilityRole="button" accessibilityLabel={colored ? 'Показать оригинал' : 'Раскрасить'}>
            <Text style={styles.colorText}>{colored ? 'Оригинал' : 'Раскрасить'}</Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { ...StyleSheet.absoluteFill, backgroundColor: D.night, zIndex: 40 },
  stage: { flex: 1 },
  top: { position: 'absolute', top: 54, left: 20, right: 20, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  counter: { fontFamily: F.mono, fontSize: 14, color: D.paper },
  colorBtn: { minHeight: 44, paddingHorizontal: 14, borderRadius: 999, backgroundColor: 'rgba(244,239,230,0.16)', justifyContent: 'center' },
  colorText: { fontFamily: F.sansSemi, fontSize: 14, color: D.paper },
});
