import { Image, type ImageProps } from 'expo-image';
import { useEffect, useState } from 'react';
import { type StyleProp, type ImageStyle } from 'react-native';

type Props = {
  urls: string[];
  style?: StyleProp<ImageStyle>;
  contentFit?: ImageProps['contentFit'];
  blurRadius?: number;
  recyclingKey?: string;
  onLoad?: () => void;
};

/** Архивный снимок: при ошибке берём следующий адрес, кэш — память и диск. */
export function HistoryImage({ urls, style, contentFit = 'cover', blurRadius, recyclingKey, onLoad }: Props) {
  const key = urls.join('|');
  const [index, setIndex] = useState(0);
  useEffect(() => {
    setIndex(0);
  }, [key]);
  const uri = urls[index];
  if (!uri) return null;
  return (
    <Image
      source={{ uri, headers: uri.includes('wikimedia.org') ? { 'User-Agent': 'Glimika/1.0 (https://glimika.app)' } : undefined }}
      style={style}
      contentFit={contentFit}
      blurRadius={blurRadius}
      cachePolicy="memory-disk"
      recyclingKey={recyclingKey ? `${recyclingKey}-${index}` : uri}
      onLoad={onLoad}
      onError={() => setIndex((i) => (i + 1 < urls.length ? i + 1 : i))}
    />
  );
}

export function prefetchHistoryUrls(urls: string[]) {
  const unique = [...new Set(urls.filter(Boolean))];
  if (!unique.length) return;
  Image.prefetch(unique, { cachePolicy: 'memory-disk' }).catch(() => false);
}
