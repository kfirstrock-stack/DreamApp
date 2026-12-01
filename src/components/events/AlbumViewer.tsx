import { Image } from 'expo-image';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, FlatList, Modal, Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';
import { Text } from '@/components/ui/Text';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { scheduleOnRN } from 'react-native-worklets';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon } from '@/components/Icon';
import { RoundButton } from '@/components/ui/RoundButton';
import { D, F } from '@/lib/design';
import { consentLabel } from '@/lib/eventFormat';
import { deleteEventAlbumPhoto, type AlbumPhoto } from '@/lib/events';
import { photoSource } from '@/lib/photos';

const VIEWABILITY = { itemVisiblePercentThreshold: 60 };

export function AlbumViewer({
  photos,
  index,
  uid,
  isOrganizer,
  onClose,
  onChangeIndex,
  onDeleted,
  onConsent,
}: {
  photos: AlbumPhoto[];
  index: number;
  uid?: string;
  isOrganizer: boolean;
  onClose: () => void;
  onChangeIndex: (i: number) => void;
  onDeleted: (id: string) => void;
  onConsent: (p: AlbumPhoto) => void;
}) {
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const list = useRef<FlatList<AlbumPhoto>>(null);
  const [zoomed, setZoomed] = useState(false);
  const [busy, setBusy] = useState(false);
  const cur = photos[index];

  useEffect(() => {
    const t = setTimeout(() => {
      if (index >= 0 && index < photos.length) list.current?.scrollToIndex({ index, animated: false });
    }, 0);
    return () => clearTimeout(t);
  }, [width, height, index, photos.length]);

  const onViewable = useCallback(
    ({ viewableItems }: { viewableItems: Array<{ index?: number | null }> }) => {
      const i = viewableItems[0]?.index;
      if (typeof i === 'number' && i !== index) onChangeIndex(i);
    },
    [index, onChangeIndex],
  );
  const viewability = useRef({ viewabilityConfig: VIEWABILITY, onViewableItemsChanged: onViewable });
  viewability.current.onViewableItemsChanged = onViewable;

  if (!cur) return null;

  const mine = cur.author_id === uid;
  const canDelete = mine || isOrganizer;
  const canConsent =
    mine &&
    (cur.may_include_child ||
      cur.consent_state === 'pending' ||
      cur.consent_state === 'needed' ||
      cur.consent_state === 'denied' ||
      cur.consent_state === 'withdrawn');

  const confirmDelete = () => {
    Alert.alert('Удалить фото?', mine ? 'Снимок пропадёт из альбома и хранилища.' : 'Снимок участника пропадёт из альбома и хранилища.', [
      { text: 'Отмена', style: 'cancel' },
      {
        text: 'Удалить',
        style: 'destructive',
        onPress: async () => {
          setBusy(true);
          try {
            await deleteEventAlbumPhoto(cur.id, cur.photo?.storage_path);
            onDeleted(cur.id);
          } catch (e) {
            Alert.alert('Не получилось удалить', e instanceof Error ? e.message : 'Попробуйте ещё раз.');
          } finally {
            setBusy(false);
          }
        },
      },
    ]);
  };

  return (
    <Modal visible animationType="fade" presentationStyle="fullScreen" onRequestClose={onClose} statusBarTranslucent>
      <StatusBar style="light" />
      <View style={styles.root}>
        <FlatList
          ref={list}
          data={photos}
          keyExtractor={(p) => p.id}
          horizontal
          pagingEnabled
          scrollEnabled={!zoomed}
          showsHorizontalScrollIndicator={false}
          initialScrollIndex={index}
          getItemLayout={(_, i) => ({ length: width, offset: width * i, index: i })}
          onViewableItemsChanged={viewability.current.onViewableItemsChanged}
          viewabilityConfig={viewability.current.viewabilityConfig}
          renderItem={({ item }) => (
            <ZoomableImage
              uri={item.photo ? photoSource(item.photo.storage_path) : null}
              width={width}
              height={height}
              onZoomChange={setZoomed}
            />
          )}
        />

        <View style={[styles.top, { paddingTop: insets.top + 8 }]} pointerEvents="box-none">
          <RoundButton icon="close" label="Закрыть" onPress={onClose} />
          <View style={{ flex: 1 }} />
          {canDelete ? <RoundButton icon="trash" label="Удалить" onPress={busy ? undefined : confirmDelete} /> : null}
        </View>

        <View style={[styles.bottom, { paddingBottom: Math.max(insets.bottom, 16) }]} pointerEvents="box-none">
          {cur.consent_state !== 'not_required' && cur.consent_state !== 'granted' ? (
            <Text style={styles.meta}>{consentLabel(cur.consent_state)}</Text>
          ) : null}
          {canConsent ? (
            <Pressable onPress={() => onConsent(cur)} style={styles.consent} accessibilityRole="button">
              <Text style={styles.consentText}>Согласие родителей</Text>
            </Pressable>
          ) : null}
          {busy ? <ActivityIndicator color={D.white} style={{ marginTop: 12 }} /> : null}
        </View>
      </View>
    </Modal>
  );
}

function ZoomableImage({
  uri,
  width,
  height,
  onZoomChange,
}: {
  uri: ReturnType<typeof photoSource> | null;
  width: number;
  height: number;
  onZoomChange: (z: boolean) => void;
}) {
  const scale = useSharedValue(1);
  const tx = useSharedValue(0);
  const ty = useSharedValue(0);
  const startS = useSharedValue(1);
  const startX = useSharedValue(0);
  const startY = useSharedValue(0);

  const pinch = Gesture.Pinch()
    .onBegin(() => {
      startS.value = scale.value;
    })
    .onUpdate((e) => {
      scale.value = Math.min(4, Math.max(1, startS.value * e.scale));
    })
    .onEnd(() => {
      if (scale.value <= 1.05) {
        scale.value = withTiming(1);
        tx.value = withTiming(0);
        ty.value = withTiming(0);
        scheduleOnRN(onZoomChange, false);
      } else {
        scheduleOnRN(onZoomChange, true);
      }
    });

  const pan = Gesture.Pan()
    .onBegin(() => {
      startX.value = tx.value;
      startY.value = ty.value;
    })
    .onUpdate((e) => {
      if (scale.value <= 1) return;
      tx.value = startX.value + e.translationX;
      ty.value = startY.value + e.translationY;
    });

  const doubleTap = Gesture.Tap()
    .numberOfTaps(2)
    .onEnd(() => {
      if (scale.value > 1) {
        scale.value = withTiming(1);
        tx.value = withTiming(0);
        ty.value = withTiming(0);
        scheduleOnRN(onZoomChange, false);
      } else {
        scale.value = withTiming(2);
        scheduleOnRN(onZoomChange, true);
      }
    });

  const style = useAnimatedStyle(() => ({
    transform: [{ translateX: tx.value }, { translateY: ty.value }, { scale: scale.value }],
  }));

  return (
    <GestureDetector gesture={Gesture.Simultaneous(pinch, pan, doubleTap)}>
      <View style={{ width, height, backgroundColor: D.night, alignItems: 'center', justifyContent: 'center' }}>
        {uri ? (
          <Animated.View style={style}>
            <Image source={uri} style={{ width, height }} contentFit="contain" />
          </Animated.View>
        ) : (
          <View style={{ width, height, backgroundColor: D.night }} />
        )}
      </View>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: D.night },
  top: {
    position: 'absolute',
    left: 16,
    right: 16,
    flexDirection: 'row',
    alignItems: 'center',
    zIndex: 2,
  },
  bottom: { position: 'absolute', left: 16, right: 16, bottom: 0, alignItems: 'center', zIndex: 2, gap: 10 },
  meta: { fontFamily: F.sans, fontSize: 13, lineHeight: 18, color: 'rgba(255,255,255,0.8)', textAlign: 'center' },
  consent: { backgroundColor: D.sunBtn, borderRadius: 999, paddingHorizontal: 18, paddingVertical: 12 },
  consentText: { fontFamily: F.sansSemi, fontSize: 15, color: D.white },
});
