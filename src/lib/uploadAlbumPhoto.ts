import * as ImagePicker from 'expo-image-picker';
import * as Location from 'expo-location';
import { draftFromPicker } from '@/lib/draft';
import { addPhotoToAlbum, type AlbumPhoto } from '@/lib/events';
import { currentPosition } from '@/lib/location';
import { newPublishKey, uploadPhoto } from '@/lib/photos';

/** Снимок в альбом события всегда private: тест и детские фото не попадают в общую ленту. */
export async function pickAndAddAlbumPhoto(input: {
  userId: string;
  eventId: string;
  albumId: string;
  mayIncludeChild: boolean;
  fallback: { lat: number | null; lng: number | null; placeName: string | null };
}): Promise<AlbumPhoto> {
  const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!perm.granted) throw new Error('Нужен доступ к фотоплёнке');
  const res = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images'],
    exif: true,
    quality: 1,
    base64: true,
    allowsMultipleSelection: false,
  });
  if (res.canceled || !res.assets[0]) throw new Error('CANCELLED');
  const draft = draftFromPicker(res.assets[0], false);
  if (!draft.base64) throw new Error('Не получилось прочитать снимок');

  let lat = draft.lat ?? input.fallback.lat;
  let lng = draft.lng ?? input.fallback.lng;
  let locationSource: 'exif' | 'device' | 'manual' = draft.lat != null ? 'exif' : 'manual';
  if (lat == null || lng == null) {
    const here = await currentPosition().catch(() => null);
    if (here?.coords) {
      lat = here.coords.latitude;
      lng = here.coords.longitude;
      locationSource = 'device';
    } else {
      const asked = await Location.requestForegroundPermissionsAsync();
      if (asked.granted) {
        const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
        lat = pos.coords.latitude;
        lng = pos.coords.longitude;
        locationSource = 'device';
      }
    }
  }
  if (lat == null || lng == null) {
    throw new Error('Нужны координаты: включите геолокацию или выберите снимок с местом съёмки');
  }

  const key = newPublishKey(input.userId, draft.mimeType, true);
  const photoId = await uploadPhoto(input.userId, {
    base64: draft.base64,
    mimeType: draft.mimeType,
    width: draft.width,
    height: draft.height,
    takenAt: draft.takenAt ?? new Date(),
    lat,
    lng,
    locationSource,
    placeName: input.fallback.placeName,
    caption: null,
    private: true,
  }, key);

  return addPhotoToAlbum({
    eventId: input.eventId,
    albumId: input.albumId,
    photoId,
    mayIncludeChild: input.mayIncludeChild,
  });
}
