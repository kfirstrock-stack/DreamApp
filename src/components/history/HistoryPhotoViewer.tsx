import { useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';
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
  story?: string | null;
  storySource?: string | null;
};

type Props = {
  pages: HistoryViewerPage[];
  index: number;
  colored: boolean;
  onToggleColor: () => void;
  onClose: (index: number) => void;
};

/** Полный экран стопки: свайп листает в порядке шторки, щипок — масштаб, свайп вниз закрывает. */
export function HistoryPhotoViewer({ pages, index, colored, onToggleColor, onClose }: Props) {
  const { width, height } = useWindowDimensions();
  const [page, setPage] = useState(Math.min(Math.max(index, 0), Math.max(0, pages.length - 1)));
  const [storyPage, setStoryPage] = useState<number | null>(null);
  const storyOpen = storyPage === page;
  const scale = useSharedValue(1);
  const saved = useSharedValue(1);
  const tx = useSharedValue(0);
  const ty = useSharedValue(0);
  const stx = useSharedValue(0);
  const sty = useSharedValue(0);
  const dismiss = useSharedValue(0);
  const current = pages[page];
  const urls = current ? (colored && current.canColor ? current.colorUrls : current.urls) : [];

  const resetZoom = () => {
    scale.value = 1;
    saved.value = 1;
    tx.value = 0;
    ty.value = 0;
    stx.value = 0;
    sty.value = 0;
    dismiss.value = 0;
  };

  const go = (dir: number) => {
    setPage((i) => {
      const next = Math.min(pages.length - 1, Math.max(0, i + dir));
      return next;
    });
  };

  useEffect(() => {
    resetZoom();
    // Смена снимка сбрасывает масштаб этого кадра.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page]);

  const gesture = useMemo(() => {
    const pinch = Gesture.Pinch()
      .onUpdate((e) => {
        scale.value = Math.min(5, Math.max(1, saved.value * e.scale));
      })
      .onEnd(() => {
        saved.value = scale.value;
      });
    const pan = Gesture.Pan()
      .onUpdate((e) => {
        if (saved.value > 1.05) {
          tx.value = stx.value + e.translationX;
          ty.value = sty.value + e.translationY;
          return;
        }
        if (Math.abs(e.translationX) > Math.abs(e.translationY)) {
          tx.value = e.translationX;
          return;
        }
        dismiss.value = Math.max(0, e.translationY);
      })
      .onEnd((e) => {
        if (saved.value <= 1.05 && Math.abs(e.translationX) > 56 && Math.abs(e.translationX) > Math.abs(e.translationY)) {
          scheduleOnRN(go, e.translationX < 0 ? 1 : -1);
          tx.value = withTiming(0, { duration: 140 });
          return;
        }
        if (saved.value <= 1.05 && (e.translationY > 90 || e.velocityY > 800)) {
          scheduleOnRN(onClose, page);
          return;
        }
        dismiss.value = withTiming(0, { duration: 160 });
        tx.value = withTiming(0, { duration: 140 });
        if (saved.value > 1.05) {
          const mx = (width * (scale.value - 1)) / 2;
          const my = (height * (scale.value - 1)) / 2;
          const cx = Math.min(mx, Math.max(-mx, tx.value));
          const cy = Math.min(my, Math.max(-my, ty.value));
          tx.value = withTiming(cx, { duration: 160 });
          ty.value = withTiming(cy, { duration: 160 });
          stx.value = cx;
          sty.value = cy;
        }
      });
    return Gesture.Simultaneous(pinch, pan);
  }, [height, onClose, page, width]);

  const imgStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: tx.value }, { translateY: ty.value + dismiss.value }, { scale: scale.value }],
    opacity: 1 - Math.min(0.45, dismiss.value / 420),
  }));

  if (!current) return null;

  return (
    <View style={styles.wrap}>
      <GestureDetector gesture={gesture}>
        <Animated.View style={[styles.stage, imgStyle]}>
          <HistoryImage urls={urls} style={StyleSheet.absoluteFill} contentFit="contain" recyclingKey={`${current.id}-${colored ? 'c' : 'o'}`} />
        </Animated.View>
      </GestureDetector>
      {!!current.story && (
        <Pressable
          onPress={() => setStoryPage((v) => (v === page ? null : page))}
          style={styles.story}
          accessibilityRole="button"
          accessibilityLabel={storyOpen ? 'Свернуть рассказ о снимке' : 'Показать рассказ о снимке'}
        >
          <Text style={styles.storyText} numberOfLines={storyOpen ? 8 : 2}>
            {current.story}
          </Text>
          <Text style={styles.storyMore}>{storyOpen ? 'Свернуть' : 'Ещё'}</Text>
          {!!current.storySource && <Text style={styles.storySource}>{current.storySource}</Text>}
        </Pressable>
      )}
      <View pointerEvents="box-none" style={styles.top}>
        <Text style={styles.counter}>
          {page + 1} / {pages.length}
        </Text>
        {current.canColor ? (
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
  story: { paddingHorizontal: 20, paddingTop: 10, paddingBottom: 22, backgroundColor: D.night },
  storyText: { fontFamily: F.sans, fontSize: 15, lineHeight: 21, color: D.paper },
  storyMore: { fontFamily: F.sansSemi, fontSize: 14, color: D.paper, marginTop: 4 },
  storySource: { fontFamily: F.sans, fontSize: 12, lineHeight: 16, color: 'rgba(244,239,230,0.72)', marginTop: 4 },
  top: { position: 'absolute', top: 54, left: 20, right: 20, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  counter: { fontFamily: F.mono, fontSize: 14, color: D.paper },
  colorBtn: { minHeight: 44, paddingHorizontal: 14, borderRadius: 999, backgroundColor: 'rgba(244,239,230,0.16)', justifyContent: 'center' },
  colorText: { fontFamily: F.sansSemi, fontSize: 14, color: D.paper },
});
