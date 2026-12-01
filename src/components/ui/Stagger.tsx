// «Лесенка» при переходе (утверждено 12.10): блоки нового экрана доезжают с отставанием — чем ниже i, тем раньше.
// Работает внутри JS-стека (app/(main)); вне его — появление с монтирования.
// Если перехода нет или progress так и не дошёл до 1 (глубокая ссылка, поздняя загрузка списка),
// fallback доводит opacity до 1 и translateX до 0 — иначе строки остаются невидимыми.
// При «Уменьшении движения» — короткое затухание без сдвига.
import { useContext, useEffect, useRef, type ReactNode } from 'react';
import { Animated, type StyleProp, type ViewStyle } from 'react-native';
import { CardAnimationContext } from 'expo-router/js-stack';
import { useReduceMotion } from '@/lib/a11y';

const ONE = new Animated.Value(1);

export function Stagger({ i = 0, children, style }: { i?: number; children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const anim = useContext(CardAnimationContext);
  const reduce = useReduceMotion();
  const fallback = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const t = Animated.timing(fallback, {
      toValue: 1,
      duration: reduce ? 150 : 280,
      delay: reduce ? 0 : i * 40,
      useNativeDriver: true,
    });
    t.start();
    return () => t.stop();
  }, [fallback, i, reduce]);

  if (!anim) {
    const motion = reduce
      ? { opacity: fallback }
      : {
          opacity: fallback,
          transform: [{ translateX: fallback.interpolate({ inputRange: [0, 1], outputRange: [24, 0], extrapolate: 'clamp' as const }) }],
        };
    return <Animated.View style={[style, motion]}>{children}</Animated.View>;
  }

  const W = anim.layouts.screen.width;
  const k = 0.1 + i * 0.09;
  const p = anim.current.progress;
  const cardOp = reduce
    ? p.interpolate({ inputRange: [0, 1], outputRange: [0, 1], extrapolate: 'clamp' as const })
    : p.interpolate({ inputRange: [0, 0.35, 1], outputRange: [0, 0.4, 1], extrapolate: 'clamp' as const });
  // Пока fallback=0, видим карточный переход; когда fallback дошёл до 1 — всегда видно, даже если progress < 1.
  const opacity = Animated.add(fallback, Animated.multiply(cardOp, Animated.subtract(ONE, fallback)));
  const cardX = p.interpolate({ inputRange: [0, 1], outputRange: [W * k, 0], extrapolate: 'clamp' as const });
  const motion = reduce
    ? { opacity }
    : { opacity, transform: [{ translateX: Animated.multiply(cardX, Animated.subtract(ONE, fallback)) }] };
  return <Animated.View style={[style, motion]}>{children}</Animated.View>;
}
