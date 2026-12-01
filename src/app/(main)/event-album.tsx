import { Image } from 'expo-image';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActionSheetIOS, ActivityIndicator, Alert, Platform, Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import * as Device from 'expo-device';
import { Text } from '@/components/ui/Text';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon } from '@/components/Icon';
import { AlbumViewer } from '@/components/events/AlbumViewer';
import { EventsHeader } from '@/components/events/EventsHeader';
import { ScreenState } from '@/components/events/ScreenState';
import { Segmented } from '@/components/events/Segmented';
import { PillButton } from '@/components/ui/PillButton';
import { useAuth } from '@/lib/auth';
import { D, F } from '@/lib/design';
import { consentLabel } from '@/lib/eventFormat';
import { fetchAlbum, fetchEvent, filterAlbum, type AlbumPhoto, type EventSummary } from '@/lib/events';
import { photoSource } from '@/lib/photos';
import { addAlbumPhotoFromAsset, pickAlbumAsset, type AlbumPhotoSource } from '@/lib/uploadAlbumPhoto';

type Filter = 'all' | 'mine' | 'near';

type PendingTile = { localId: string; uri: string };

function chooseAlbumSource(): Promise<AlbumPhotoSource | null> {
  const showCamera = Device.isDevice;
  return new Promise((resolve) => {
    let done = false;
    const finish = (v: AlbumPhotoSource | null) => {
      if (done) return;
      done = true;
      resolve(v);
    };
    if (Platform.OS === 'ios') {
      const options = showCamera ? ['Камера', 'Из галереи', 'Отмена'] : ['Из галереи', 'Отмена'];
      ActionSheetIOS.showActionSheetWithOptions(
        { options, cancelButtonIndex: options.length - 1, userInterfaceStyle: 'light' },
        (i) => {
          if (i === undefined || i === options.length - 1) return finish(null);
          if (showCamera) finish(i === 0 ? 'camera' : 'gallery');
          else finish('gallery');
        },
      );
      return;
    }
    Alert.alert(
      'Добавить фото',
      undefined,
      [
        ...(showCamera ? [{ text: 'Камера', onPress: () => finish('camera') }] : []),
        { text: 'Из галереи', onPress: () => finish('gallery') },
        { text: 'Отмена', style: 'cancel' as const, onPress: () => finish(null) },
      ],
      { cancelable: true, onDismiss: () => finish(null) },
    );
  });
}


export default function EventAlbumScreen() {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const { eventId } = useLocalSearchParams<{ eventId: string }>();
  const { session } = useAuth();
  const uid = session?.user.id;
  const [event, setEvent] = useState<EventSummary | null>(null);
  const [albumId, setAlbumId] = useState('');
  const [photos, setPhotos] = useState<AlbumPhoto[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>('all');
  const [childFlag, setChildFlag] = useState(false);
  const [pending, setPending] = useState<PendingTile[]>([]);
  const [viewer, setViewer] = useState<number | null>(null);

  const load = useCallback(() => {
    if (!eventId) return;
    setError(null);
    Promise.all([fetchEvent(eventId), fetchAlbum(eventId)])
      .then(([e, album]) => {
        setEvent(e);
        setAlbumId(album.albumId);
        setPhotos(album.photos);
        if (e?.adults_only) setChildFlag(false);
      })
      .catch((err: unknown) => {
        setError(err instanceof Error ? err.message : 'Не получилось открыть альбом');
        setPhotos([]);
      });
  }, [eventId]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const visible = filterAlbum(photos ?? [], filter, uid, {
    place_lat: event?.place_lat ?? null,
    place_lng: event?.place_lng ?? null,
  });
  const tile = (width - 40 - 16) / 3;

  const add = async () => {
    if (!session) return router.push('/sign-in');
    if (!event || !albumId) return;
    const source = await chooseAlbumSource();
    if (!source) return;
    const asset = await pickAlbumAsset(source);
    if (!asset) return;
    const localId = `pending-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    setPending((list) => [{ localId, uri: asset.uri }, ...list]);
    try {
      const row = await addAlbumPhotoFromAsset({
        userId: session.user.id,
        eventId: event.id,
        albumId,
        mayIncludeChild: !event.adults_only && childFlag,
        fallback: { lat: event.place_lat, lng: event.place_lng, placeName: event.place_name },
        asset,
        fromCamera: source === 'camera',
      });
      setPending((list) => list.filter((x) => x.localId !== localId));
      setPhotos((list) => [row, ...(list ?? []).filter((p) => p.id !== row.id)]);
      if (!event.adults_only && (childFlag || row.consent_state === 'needed' || row.consent_state === 'pending')) {
        router.push({ pathname: '/consent-request', params: { eventId: event.id, albumPhotoId: row.id } });
      }
    } catch (e) {
      setPending((list) => list.filter((x) => x.localId !== localId));
      if (e instanceof Error && e.message === 'CANCELLED') return;
      Alert.alert('Не получилось добавить фото', e instanceof Error ? e.message : 'Попробуйте ещё раз.');
    }
  };

  const openViewer = (id: string) => {
    const i = visible.findIndex((p) => p.id === id);
    if (i >= 0) setViewer(i);
  };

  const onDeleted = (id: string) => {
    const next = (photos ?? []).filter((p) => p.id !== id);
    setPhotos(next);
    const vis = filterAlbum(next, filter, uid, {
      place_lat: event?.place_lat ?? null,
      place_lng: event?.place_lng ?? null,
    });
    if (!vis.length) setViewer(null);
    else setViewer((i) => {
      if (i == null) return null;
      return Math.min(i, vis.length - 1);
    });
  };

  const emptyMsg =
    filter === 'mine'
      ? 'Здесь появятся ваши снимки, когда вы добавите их в альбом.'
      : filter === 'near'
        ? 'Пока нет чужих снимков рядом с местом события.'
        : 'В альбоме пока нет фото. Добавьте первое.';

  return (
    <View style={styles.root}>
      <ScrollView contentContainerStyle={{ paddingTop: insets.top + 9, paddingBottom: Math.max(insets.bottom, 16) + 32 }}>
        <EventsHeader title="Альбом" />
        <View style={styles.body}>
          {event ? (
            <Text style={styles.sub} numberOfLines={1}>
              {event.title}
            </Text>
          ) : null}
          <Segmented
            value={filter}
            options={[
              { value: 'all', label: 'Все' },
              { value: 'mine', label: 'Мои' },
              { value: 'near', label: 'Рядом' },
            ]}
            onChange={setFilter}
          />

          {photos == null && !error ? <ScreenState kind="loading" message="Собираем альбом" /> : null}
          {error ? <ScreenState kind="error" message={error} onRetry={load} /> : null}
          {photos && visible.length === 0 && pending.length === 0 && !error ? <ScreenState kind="empty" message={emptyMsg} /> : null}

          {visible.length > 0 || (pending.length > 0 && filter !== 'near') ? (
            <View style={styles.grid}>
              {filter !== 'near'
                ? pending.map((item) => <PendingAlbumTile key={item.localId} uri={item.uri} size={tile} />)
                : null}
              {visible.map((p) => (
                <AlbumTile
                  key={p.id}
                  p={p}
                  size={tile}
                  onPress={() => openViewer(p.id)}
                />
              ))}
            </View>
          ) : null}

          {event && !event.adults_only ? (
            <Pressable
              onPress={() => setChildFlag((v) => !v)}
              style={styles.flag}
              accessibilityRole="switch"
              accessibilityState={{ checked: childFlag }}
            >
              <View style={[styles.box, childFlag && styles.boxOn]}>{childFlag ? <Icon name="check" size={14} color={D.white} /> : null}</View>
              <Text style={styles.flagText}>На снимке есть ребёнок — запросить согласие родителей</Text>
            </Pressable>
          ) : (
            <Text style={styles.note}>Событие только для взрослых: согласие родителей не запрашивается.</Text>
          )}

          <View style={{ height: 16 }} />
          <PillButton title="Добавить фото" onPress={add} icon="camera" disabled={!albumId} />
        </View>
      </ScrollView>
      {viewer != null && visible[viewer] ? (
        <AlbumViewer
          photos={visible}
          index={viewer}
          uid={uid}
          isOrganizer={event?.role === 'organizer' || event?.organizer_id === uid}
          onClose={() => setViewer(null)}
          onChangeIndex={setViewer}
          onDeleted={onDeleted}
          onConsent={(p) => {
            setViewer(null);
            router.push({ pathname: '/consent-request', params: { eventId: p.event_id, albumPhotoId: p.id } });
          }}
        />
      ) : null}
    </View>
  );
}

function PendingAlbumTile({ uri, size }: { uri: string; size: number }) {
  return (
    <View style={[styles.tile, { width: size, height: size }]} accessibilityLabel="Загружаем фото">
      <Image source={{ uri }} style={StyleSheet.absoluteFill} contentFit="cover" />
      <View style={styles.pendingDim}>
        <ActivityIndicator color={D.white} />
      </View>
    </View>
  );
}

function AlbumTile({ p, size, onPress }: { p: AlbumPhoto; size: number; onPress: () => void }) {
  const blocked = p.consent_state === 'denied' || p.consent_state === 'withdrawn';
  return (
    <Pressable
      onPress={onPress}
      style={[styles.tile, { width: size, height: size }]}
      accessibilityRole="imagebutton"
      accessibilityLabel={consentLabel(p.consent_state)}
    >
      {p.photo ? (
        <Image source={photoSource(p.photo.storage_path)} style={StyleSheet.absoluteFill} contentFit="cover" />
      ) : (
        <View style={[StyleSheet.absoluteFill, { backgroundColor: D.paper2 }]} />
      )}
      {p.consent_state !== 'not_required' && p.consent_state !== 'granted' ? (
        <View style={styles.badge}>
          {blocked ? <Icon name="lock" size={12} color={D.white} /> : <Icon name="alert" size={12} color={D.white} />}
          <Text style={styles.badgeText} numberOfLines={1}>
            {consentLabel(p.consent_state)}
          </Text>
        </View>
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: D.paper },
  body: { paddingHorizontal: 20, marginTop: 16, gap: 16 },
  sub: { fontFamily: F.sans, fontSize: 15, color: D.ink60, marginTop: -8 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  tile: { borderRadius: 12, overflow: 'hidden', backgroundColor: D.paper2 },
  pendingDim: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(15,14,12,0.45)', alignItems: 'center', justifyContent: 'center' },
  badge: {
    position: 'absolute',
    left: 6,
    right: 6,
    bottom: 6,
    backgroundColor: 'rgba(15,14,12,0.72)',
    borderRadius: 8,
    paddingHorizontal: 6,
    paddingVertical: 4,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  badgeText: { flex: 1, fontFamily: F.sans, fontSize: 10, lineHeight: 13, color: D.white },
  flag: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, marginTop: 8 },
  box: {
    width: 24,
    height: 24,
    borderRadius: 6,
    borderWidth: 1.5,
    borderColor: D.ink60,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 1,
  },
  boxOn: { backgroundColor: D.sunBtn, borderColor: D.sunBtn },
  flagText: { flex: 1, fontFamily: F.sans, fontSize: 15, lineHeight: 22, color: D.ink },
  note: { fontFamily: F.sans, fontSize: 13, lineHeight: 18, color: D.ink60 },
});
