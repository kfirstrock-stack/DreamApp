// Android: react-native-maps рисует Google Maps и без API-ключа падает при первом показе карты
// (IllegalStateException: API key not found) — приложение закрывается сразу на старте.
// В Expo Go ключ свой, там карта работает. В собственной сборке без ключа показываем заглушку.
import Constants, { ExecutionEnvironment } from 'expo-constants';
import { makeMapFallback } from './MapFallback';

export type { Region } from './MapFallback';

const inExpoGo = Constants.executionEnvironment === ExecutionEnvironment.StoreClient;
const hasKey = Boolean(Constants.expoConfig?.extra?.androidMapsKey);

const AppMap = inExpoGo || hasKey
  ? require('react-native-maps').default
  : makeMapFallback({
      title: 'Карта в этой сборке пока недоступна',
      sub: 'Остальные экраны работают, карту включим в следующей сборке.',
    });

export default AppMap;
