// Общие стили старых компонентов (menu, CircleButton, Mosaic, Avatar)
import { D } from './design';
// G15: бирюзовая палитра первой версии заменена токенами «Слоёв времени» (design.ts). Имена ключей оставлены.
export const colors = {
  teal: D.sunBtn,
  tealMid: D.sun,
  tealLight: D.sunSoft,
  tealPale: D.paper2,
  red: D.sunBtn,
  orange: D.sun,
  bg: D.paper,
  card: D.white,
  text: D.ink,
  muted: D.ink60,
  border: D.line,
  dark: D.night,
  white: D.white,
};

export const shadow = {
  shadowColor: '#000',
  shadowOpacity: 0.18,
  shadowRadius: 8,
  shadowOffset: { width: 0, height: 3 },
  elevation: 5,
};

export const radius = { sm: 8, md: 12, lg: 20, pill: 999 };
