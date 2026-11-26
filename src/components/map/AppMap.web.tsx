// Заглушка карты для веба: react-native-maps не попадает в веб-бандл.
import { makeMapFallback } from './MapFallback';

export type { Region } from './MapFallback';

export default makeMapFallback({
  title: 'Карта на вебе пока недоступна',
  sub: 'Откройте Glimika в Expo Go на телефоне.',
});
