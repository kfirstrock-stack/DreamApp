import * as ImagePicker from 'expo-image-picker';
import * as Location from 'expo-location';
import { Alert, Linking } from 'react-native';
import { draftFromPicker } from '@/lib/draft';
import { addPhotoToAlbum, type AlbumPhoto } from '@/lib/events';
import { currentPosition } from '@/lib/location';
import { newPublishKey, uploadPhoto } from '@/lib/photos';

export type AlbumPhotoSource = 'camera' | 'gallery';

async function pickAsset(source: AlbumPhotoSource): Promise<ImagePicker.ImagePickerAsset | null> {
  if (source === 'camera') {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) {
      Alert.alert('Нет доступа к камере', 'Разрешите Glimika пользоваться камерой в настройках — или выберите фото из галереи.', [
        { text: 'Отмена', style: 'cancel' },
        { text: 'Открыть настройки', onPress: () => Linking.openSettings() },
      ]);
      return null;
    }
    const res = await ImagePicker.launchCameraAsync({
      mediaTypes: ['images'],
      exif: true,
      quality: 1,
      base64: true,
    });
    if (res.canceled || !res.assets[0]) return null;
    return res.assets[0];
  }

  const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!perm.granted) {
    Alert.alert('Нужен доступ к фотоплёнке', 'Разрешите Glimika доступ к фото в настройках телефона.', [
      { text: 'Отмена', style: 'cancel' },
      { text: 'Открыть настройки', onPress: () => Linking.openSettings() },
    ]);
    return null;
  }
  const res = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images'],
    exif: true,
    quality: 1,
    base64: true,
    allowsMultipleSelection: false,
  });
  if (res.canceled || !res.assets[0]) return null;
  return res.assets[0];
}

/** Снимок в альбом события всегда private: тест и детские фото не попадают в общую ленту. */
export async function pickAndAddAlbumPhoto(input: {
  userId: string;
  eventId: string;
  albumId: string;
  mayIncludeChild: boolean;
  fallback: { lat: number | null; lng: number | null; placeName: string | null };
  source: AlbumPhotoSource;
}): Promise<AlbumPhoto> {
  const asset = await pickAsset(input.source);
  if (!asset) throw new Error('CANCELLED');
  const fromCamera = input.source === 'camera';
  const draft = draftFromPicker(asset, fromCamera);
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
