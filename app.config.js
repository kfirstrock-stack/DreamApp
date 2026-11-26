// Динамическая часть конфига поверх app.json.
// Ключ Google Maps для Android берётся из переменной окружения EAS (GOOGLE_MAPS_API_KEY).
// Без ключа нативная карта react-native-maps на Android падает при старте,
// поэтому в такой сборке AppMap.android.tsx показывает заглушку вместо карты.
module.exports = ({ config }) => {
  const key = process.env.GOOGLE_MAPS_API_KEY;
  return {
    ...config,
    plugins: [
      ...(config.plugins ?? []),
      ...(key ? [['react-native-maps', { androidGoogleMapsApiKey: key }]] : []),
    ],
    extra: { ...config.extra, androidMapsKey: Boolean(key) },
  };
};
