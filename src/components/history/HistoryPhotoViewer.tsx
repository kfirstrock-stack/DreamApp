import { Image } from 'expo-image';
import { useMemo } from 'react';
import { StyleSheet, View, useWindowDimensions } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { D } from '@/lib/design';

type Props = {
  uri: string;
  onClose: () => void;
};

/** Полный экран архивного снимка: щипок — масштаб, свайп вниз — закрыть. */
export function HistoryPhotoViewer({ uri, onClose }: Props) {
  const { width, height } = useWindowDimensions();
  const scale = useSharedValue(1);
  const saved = useSharedValue(1);
  const tx = useSharedValue(0);
  const ty = useSharedValue(0);
  const stx = useSharedValue(0);
  const sty = useSharedValue(0);
  const dismiss = useSharedValue(0);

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
        dismiss.value = Math.max(0, e.translationY);
      })
      .onEnd((e) => {
        if (saved.value <= 1.05 && (e.translationY > 90 || e.velocityY > 800)) {
          scheduleOnRN(onClose);
          return;
        }
        dismiss.value = withTiming(0, { duration: 160 });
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
  }, [height, onClose, width]);

  const imgStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: tx.value }, { translateY: ty.value + dismiss.value }, { scale: scale.value }],
    opacity: 1 - Math.min(0.45, dismiss.value / 420),
  }));

  return (
    <View style={styles.wrap}>
      <GestureDetector gesture={gesture}>
        <Animated.View style={[styles.stage, imgStyle]}>
          <Image source={{ uri }} style={StyleSheet.absoluteFill} contentFit="contain" cachePolicy="memory-disk" />
        </Animated.View>
      </GestureDetector>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { ...StyleSheet.absoluteFill, backgroundColor: D.night, zIndex: 40 },
  stage: { flex: 1 },
});
