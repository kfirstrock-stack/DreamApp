import * as WebBrowser from 'expo-web-browser';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  useWindowDimensions,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';
import { Text } from '@/components/ui/Text';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { SheetGrab } from '@/components/ui/SheetGrab';
import { D, F, SHEET_SPRING } from '@/lib/design';
import {
  fetchHistoryAlbumItemIds,
  fetchHistoryAlbums,
  fetchHistoryItems,
  historyColorUrls,
  historyHasColor,
  historyForEra,
  historyOriginalUrls,
  type HistoryAlbum,
  type HistoryItem,
} from '@/lib/history';
import { historyAttributionLine } from '@/lib/historyAttribution';
import { historyCaption } from '@/lib/historyCaption';
import { HistoryPhotoViewer } from '@/components/history/HistoryPhotoViewer';
import { HistoryImage, prefetchHistoryUrls } from '@/components/history/HistoryImage';

type Props = {
  itemIds: string[];
  startId?: string;
  onClose: () => void;
};

const openUrl = (url: string | null | undefined) => {
  if (!url) return;
  WebBrowser.openBrowserAsync(url).catch(() => {});
};

export function HistorySheet({ itemIds, startId, onClose }: Props) {
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const wide = width > 632;
  const pageW = wide ? 600 : width;
  const [ids, setIds] = useState(itemIds);
  const [pointIds] = useState(itemIds);
  const [items, setItems] = useState<HistoryItem[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [index, setIndex] = useState(() => Math.max(0, itemIds.indexOf(startId ?? itemIds[0] ?? '')));
  const [albums, setAlbums] = useState<HistoryAlbum[]>([]);
  const [albumId, setAlbumId] = useState<string | null>(null);
  const listRef = useRef<FlatList<HistoryItem>>(null);
  const [viewer, setViewer] = useState(false);
  const [colored, setColored] = useState(false);
  const [storyOpenId, setStoryOpenId] = useState<string | null>(null);
  const [placeOpenId, setPlaceOpenId] = useState<string | null>(null);

  const y = useSharedValue(height);
  const shade = useSharedValue(0);
  const closing = useSharedValue(false);

  useEffect(() => {
    y.value = withSpring(0, SHEET_SPRING);
    shade.value = withTiming(1, { duration: 180 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const load = useCallback(async (nextIds: string[], keepId?: string) => {
    setFailed(false);
    setItems(null);
    try {
      const list = await fetchHistoryItems(nextIds);
      setItems(list);
      prefetchHistoryUrls(list.flatMap((it) => historyOriginalUrls(it, 'sheet').slice(0, 1)));
      const i = Math.max(0, list.findIndex((x) => x.id === (keepId ?? nextIds[0])));
      setIndex(i === -1 ? 0 : i);
      requestAnimationFrame(() => listRef.current?.scrollToIndex({ index: i === -1 ? 0 : i, animated: false }));
    } catch {
      setFailed(true);
      setItems([]);
    }
  }, []);

  useEffect(() => {
    load(ids, startId);
  }, [ids, load, startId]);

  const current = items?.[index] ?? null;
  const caption = current ? historyCaption(current) : null;

  useEffect(() => {
    if (!current) {
      setAlbums([]);
      return;
    }
    let cancelled = false;
    fetchHistoryAlbums(current.place_key, current.event_key)
      .then((list) => {
        if (!cancelled) setAlbums(list);
      })
      .catch(() => {
        if (!cancelled) setAlbums([]);
      });
    return () => {
      cancelled = true;
    };
  }, [current?.place_key, current?.event_key]);

  const close = (then?: () => void) => {
    if (closing.value) return;
    closing.value = true;
    shade.value = withTiming(0, { duration: 200 });
    y.value = withTiming(height, { duration: 220 });
    setTimeout(then ?? onClose, 230);
  };
  const closeBySwipe = () => close();

  const pan = Gesture.Pan()
    .activeOffsetY(8)
    .failOffsetX([-24, 24])
    .onUpdate((e) => {
      if (!closing.value) y.value = Math.max(0, e.translationY);
    })
    .onEnd((e) => {
      if (e.translationY > 90 || e.velocityY > 700) scheduleOnRN(closeBySwipe);
      else y.value = withSpring(0, SHEET_SPRING);
    });
  const sheetStyle = useAnimatedStyle(() => ({ transform: [{ translateY: y.value }] }));
  const dimStyle = useAnimatedStyle(() => ({ opacity: shade.value }));

  const onPage = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const i = Math.round(e.nativeEvent.contentOffset.x / photoW);
    if (i !== index && i >= 0 && i < (items?.length ?? 0)) setIndex(i);
  };

  const pickAlbum = async (album: HistoryAlbum) => {
    if (albumId === album.album_id) {
      setAlbumId(null);
      setIds(pointIds);
      return;
    }
    try {
      const next = await fetchHistoryAlbumItemIds(album.album_id);
      if (!next.length) return;
      setAlbumId(album.album_id);
      setIds(next);
    } catch {
      setFailed(true);
    }
  };

  const landscape = width > height;
  const photoW = pageW - 48;
  // Кадр одной пропорции: высота шторки не прыгает при листании.
  const photoH = Math.min(landscape ? 168 : wide ? 280 : 300, Math.round(photoW * 0.75));
  const sheetH = Math.min(height - insets.top - 24, Math.round(height * (landscape ? 0.92 : 0.86)));
  const attrLine = current ? historyAttributionLine(current) : '';
  const canColor = !!current && historyHasColor(current);
  const placeHistory = historyForEra(current?.place, current?.era);
  const story = current?.story_ru?.trim() || null;
  const storyOpen = !!current && storyOpenId === current.id;
  const placeOpen = !!current && placeOpenId === current.id;
  const sheetUrls = (item: HistoryItem) => (colored && historyHasColor(item) ? historyColorUrls(item, 'sheet') : historyOriginalUrls(item, 'sheet'));

  return (
    <View style={styles.wrap}>
      <Animated.View style={[StyleSheet.absoluteFill, styles.dim, dimStyle]}>
        <Pressable style={StyleSheet.absoluteFill} onPress={() => close()} accessibilityLabel="Закрыть" />
      </Animated.View>
      <GestureDetector gesture={pan}>
        <Animated.View
          style={[
            styles.sheet,
            { paddingBottom: Math.max(insets.bottom, 16) + 12, height: sheetH },
            wide && { width: 600, alignSelf: 'center' },
            sheetStyle,
          ]}
        >
          <SheetGrab />
          {items == null ? (
            <View style={styles.wait}>
              <ActivityIndicator color={D.ink60} />
            </View>
          ) : failed || !items.length ? (
            <View style={styles.wait}>
              <Text style={styles.muted}>Не получилось загрузить архивный снимок. Проверьте интернет.</Text>
              <Pressable onPress={() => load(ids, current?.id)} style={styles.retry} accessibilityRole="button">
                <Text style={styles.retryText}>Повторить</Text>
              </Pressable>
            </View>
          ) : (
            <>
              <View style={[styles.pager, { height: photoH, marginHorizontal: 24, marginBottom: 24 }]}>
                <FlatList
                  ref={listRef}
                  data={items}
                  keyExtractor={(it) => it.id}
                  horizontal
                  pagingEnabled
                  snapToInterval={photoW}
                  decelerationRate="fast"
                  disableIntervalMomentum
                  style={{ width: photoW, height: photoH }}
                  showsHorizontalScrollIndicator={false}
                  onScroll={onPage}
                  scrollEventThrottle={16}
                  onScrollEndDrag={onPage}
                  onMomentumScrollEnd={onPage}
                  getItemLayout={(_, i) => ({ length: photoW, offset: photoW * i, index: i })}
                  initialScrollIndex={Math.min(index, Math.max(0, items.length - 1))}
                  renderItem={({ item }) => {
                    const urls = sheetUrls(item);
                    return (
                      <Pressable
                        onPress={() => setViewer(true)}
                        style={{ width: photoW, height: photoH }}
                        accessibilityRole="imagebutton"
                        accessibilityLabel="Открыть снимок целиком"
                      >
                        <View style={[styles.photoFrame, { width: photoW, height: photoH }]}>
                          {urls.length ? (
                            <>
                              <HistoryImage urls={urls} style={styles.photoBlur} contentFit="cover" blurRadius={28} recyclingKey={`${item.id}-blur`} />
                              <HistoryImage urls={urls} style={styles.photo} contentFit="contain" recyclingKey={item.id} />
                            </>
                          ) : null}
                        </View>
                      </Pressable>
                    );
                  }}
                />
                {canColor ? (
                  <Pressable
                    onPress={() => setColored((v) => !v)}
                    style={styles.colorBtn}
                    accessibilityRole="button"
                    accessibilityLabel={colored ? 'Показать оригинал' : 'Раскрасить'}
                  >
                    <Text style={styles.colorText}>{colored ? 'Оригинал' : 'Раскрасить'}</Text>
                  </Pressable>
                ) : null}
              </View>
              <ScrollView style={styles.scroll} contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
                {(caption?.showYear || items.length > 1) && (
                  <Text style={styles.kicker}>
                    {caption?.showYear ? current?.year_label : ''}
                    {caption?.showYear && items.length > 1 ? '  ·  ' : ''}
                    {items.length > 1 ? `${index + 1} / ${items.length}` : ''}
                  </Text>
                )}
                <Text style={styles.title}>{current?.title_ru}</Text>
                {!!caption?.placeLine && <Text style={styles.place}>{caption.placeLine}</Text>}
                {!!story && (
                  <Pressable onPress={() => setStoryOpenId((id) => (id === current?.id ? null : current?.id ?? null))} accessibilityRole="button" accessibilityLabel={storyOpen ? 'Свернуть рассказ о снимке' : 'Показать рассказ о снимке'}>
                    <Text style={styles.block} selectable numberOfLines={storyOpen ? undefined : 3}>
                      {story}
                    </Text>
                    <Text style={styles.more}>{storyOpen ? 'Свернуть' : 'Ещё'}</Text>
                  </Pressable>
                )}
                {!!story && !!current?.story_source && (
                  <Pressable onPress={() => openUrl(current.story_url)} disabled={!current.story_url} hitSlop={8} style={styles.sourceHit}>
                    <Text style={styles.sourceLine}>{current.story_source}</Text>
                  </Pressable>
                )}
                {!story && !!caption?.description && (
                  <Text style={styles.block} selectable>
                    {caption.description}
                  </Text>
                )}
                {!!placeHistory && (
                  <View style={styles.section}>
                    <Text style={styles.sectionTitle}>
                      {caption?.placeHistoryTitle ?? 'История места'}
                      {current?.era ? ` · ${current.era}` : ''}
                    </Text>
                    {!!placeHistory.note && <Text style={styles.note}>{placeHistory.note}</Text>}
                    <Pressable onPress={() => setPlaceOpenId((id) => (id === current?.id ? null : current?.id ?? null))} accessibilityRole="button" accessibilityLabel={placeOpen ? 'Свернуть историю места' : 'Показать историю места'}>
                      <Text style={styles.block} selectable numberOfLines={placeOpen ? undefined : 4}>
                        {placeHistory.text}
                      </Text>
                      <Text style={styles.more}>{placeOpen ? 'Свернуть' : 'Ещё'}</Text>
                    </Pressable>
                    {!!placeHistory.url && (
                      <Pressable onPress={() => openUrl(placeHistory.url)} hitSlop={8} style={styles.linkHit}>
                        <Text style={styles.link}>{placeHistory.source ?? 'Источник'}</Text>
                      </Pressable>
                    )}
                  </View>
                )}
                {!!current?.event && (
                  <View style={styles.section}>
                    <Text style={styles.sectionTitle}>{current.event.name_ru}</Text>
                    {!!current.event.history_ru && (
                      <Text style={styles.block} selectable>
                        {current.event.history_ru}
                      </Text>
                    )}
                    {!!current.event.history_url && (
                      <Pressable onPress={() => openUrl(current.event?.history_url)} hitSlop={8} style={styles.linkHit}>
                        <Text style={styles.link}>Источник события</Text>
                      </Pressable>
                    )}
                  </View>
                )}
                {albums.length > 0 && (
                  <View style={styles.section}>
                    <Text style={styles.sectionTitle}>Альбомы</Text>
                    <View style={styles.chips}>
                      {albumId && (
                        <Pressable onPress={() => { setAlbumId(null); setIds(pointIds); }} style={styles.albumChip} accessibilityRole="button">
                          <Text style={styles.albumChipText}>Снимки этой точки</Text>
                        </Pressable>
                      )}
                      {albums.map((a) => {
                        const on = albumId === a.album_id;
                        return (
                          <Pressable
                            key={a.album_id}
                            onPress={() => pickAlbum(a)}
                            style={[styles.albumChip, on && styles.albumChipOn]}
                            accessibilityRole="button"
                            accessibilityState={{ selected: on }}
                          >
                            <Text style={[styles.albumChipText, on && { color: D.white }]}>{a.title_ru}</Text>
                          </Pressable>
                        );
                      })}
                    </View>
                  </View>
                )}
                <View style={styles.attr}>
                  {!!attrLine && (
                    <Text style={styles.attrLine} selectable>
                      {attrLine}
                    </Text>
                  )}
                  <Pressable
                    onPress={() => openUrl(current?.source_page_url)}
                    disabled={!current?.source_page_url}
                    hitSlop={8}
                    style={styles.linkHit}
                    accessibilityRole="link"
                    accessibilityLabel="Wikimedia Commons"
                  >
                    <Text style={styles.link}>Wikimedia Commons</Text>
                  </Pressable>
                </View>
              </ScrollView>
            </>
          )}
        </Animated.View>
      </GestureDetector>
      {viewer && items?.length ? (
        <HistoryPhotoViewer
          pages={items.map((it) => ({
            id: it.id,
            urls: historyOriginalUrls(it, 'full'),
            colorUrls: historyColorUrls(it, 'full'),
            canColor: historyHasColor(it),
            story: it.story_ru,
            storySource: it.story_source,
            storyUrl: it.story_url,
          }))}
          index={index}
          colored={colored}
          onToggleColor={() => setColored((v) => !v)}
          onClose={(next) => {
            setViewer(false);
            setIndex(next);
            requestAnimationFrame(() => listRef.current?.scrollToIndex({ index: next, animated: false }));
          }}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, justifyContent: 'flex-end', zIndex: 3200, elevation: 55 },
  dim: { backgroundColor: 'rgba(22,19,15,0.45)' },
  sheet: { backgroundColor: D.paper, borderTopLeftRadius: 28, borderTopRightRadius: 28, paddingTop: 10, overflow: 'hidden' },
  wait: { minHeight: 180, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 24, gap: 16 },
  muted: { fontFamily: F.sans, fontSize: 14, lineHeight: 20, color: D.ink60, textAlign: 'center' },
  retry: { minHeight: 44, paddingHorizontal: 16, justifyContent: 'center' },
  retryText: { fontFamily: F.sansSemi, fontSize: 15, color: D.ink },
  pager: { marginTop: 12, borderRadius: 18, overflow: 'hidden', backgroundColor: '#E8D3A8' },
  photoFrame: { overflow: 'hidden', backgroundColor: '#E8D3A8' },
  photoBlur: { ...StyleSheet.absoluteFill, transform: [{ scale: 1.08 }] },
  photo: { width: '100%', height: '100%' },
  colorBtn: {
    position: 'absolute',
    right: 8,
    bottom: 8,
    minHeight: 44,
    paddingHorizontal: 12,
    borderRadius: 999,
    backgroundColor: 'rgba(244,239,230,0.92)',
    justifyContent: 'center',
  },
  colorText: { fontFamily: F.sansSemi, fontSize: 14, color: D.ink },
  scroll: { flex: 1 },
  body: { paddingHorizontal: 24, paddingTop: 0, paddingBottom: 12, gap: 8 },
  kicker: { fontFamily: F.mono, fontSize: 12, color: D.ink60, letterSpacing: 0.4 },
  title: { fontFamily: F.serif, fontSize: 24, lineHeight: 30, color: D.ink },
  place: { fontFamily: F.sansMedium, fontSize: 14, color: D.ink60 },
  block: { fontFamily: F.sans, fontSize: 15, lineHeight: 22, color: D.ink },
  section: { marginTop: 8, gap: 6 },
  sectionTitle: { fontFamily: F.sansSemi, fontSize: 15, color: D.ink },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  albumChip: {
    minHeight: 44,
    paddingHorizontal: 14,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: D.line,
    backgroundColor: D.white,
    justifyContent: 'center',
  },
  albumChipOn: { backgroundColor: D.ink, borderColor: D.ink },
  albumChipText: { fontFamily: F.sansMedium, fontSize: 13, color: D.ink },
  attr: { marginTop: 12, paddingTop: 12, borderTopWidth: 1, borderTopColor: D.line, gap: 4 },
  attrLine: { fontFamily: F.sans, fontSize: 13, lineHeight: 18, color: D.ink60 },
  linkHit: { minHeight: 44, justifyContent: 'center' },
  link: { fontFamily: F.sansSemi, fontSize: 14, color: D.sunBtn, textDecorationLine: 'underline' },
  more: { fontFamily: F.sansSemi, fontSize: 14, color: D.ink, marginTop: 4 },
  note: { fontFamily: F.sans, fontSize: 13, lineHeight: 18, color: D.ink60 },
  sourceHit: { minHeight: 44, justifyContent: 'center' },
  sourceLine: { fontFamily: F.sans, fontSize: 12, lineHeight: 16, color: D.ink60 },
});
