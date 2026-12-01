// Формат ссылок и QR: https://glimika.app/e/{public_id}?k={join_key}
// public_id — 12 символов Crockford Base32; join_key — 8. В базе только SHA-256 хеш ключа.
import * as Crypto from 'expo-crypto';
import AsyncStorage from '@react-native-async-storage/async-storage';

export const EVENT_HOST = 'https://glimika.app';
const ALPHABET = '0123456789abcdefghjkmnpqrstvwxyz';

export function randomCrockford(length: number): string {
  const bytes = new Uint8Array(length);
  if (typeof globalThis.crypto?.getRandomValues === 'function') {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < length; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  let out = '';
  for (let i = 0; i < length; i++) out += ALPHABET[bytes[i] % ALPHABET.length];
  return out;
}

export function newPublicId(): string {
  return randomCrockford(12);
}

export function newJoinKey(): string {
  return randomCrockford(8);
}

export async function sha256hex(input: string): Promise<string> {
  return Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, input);
}

export function eventUrl(publicId: string, joinKey?: string | null): string {
  const base = `${EVENT_HOST}/e/${publicId}`;
  return joinKey ? `${base}?k=${joinKey}` : base;
}

export function consentUrl(token: string): string {
  return `${EVENT_HOST}/c/${token}`;
}

export function newConsentToken(): string {
  return randomCrockford(16);
}

const joinKeyStorage = (eventId: string) => `event_join_key:${eventId}`;

export async function saveJoinKey(eventId: string, key: string): Promise<void> {
  await AsyncStorage.setItem(joinKeyStorage(eventId), key);
}

export async function loadJoinKey(eventId: string): Promise<string | null> {
  return AsyncStorage.getItem(joinKeyStorage(eventId));
}

export type ParsedEventLink = { kind: 'event'; publicId: string; joinKey: string | null } | { kind: 'consent'; token: string } | null;

export function parseGlimikaLink(url: string): ParsedEventLink {
  try {
    const u = new URL(url);
    const host = u.hostname.replace(/^www\./, '');
    const isApp = host === 'glimika.app' || u.protocol === 'dreamapp:';
    if (!isApp && u.protocol !== 'https:' && u.protocol !== 'dreamapp:') return null;
    const parts = u.pathname.split('/').filter(Boolean);
    // dreamapp:///e/xxx or /e/xxx
    const i = parts.findIndex((p) => p === 'e' || p === 'c');
    if (i < 0) return null;
    if (parts[i] === 'e' && parts[i + 1]) {
      return { kind: 'event', publicId: parts[i + 1].toLowerCase(), joinKey: u.searchParams.get('k') };
    }
    if (parts[i] === 'c' && parts[i + 1]) {
      return { kind: 'consent', token: parts[i + 1].toLowerCase() };
    }
    return null;
  } catch {
    return null;
  }
}

const consentTokenStorage = (consentId: string) => `consent_token:${consentId}`;

export async function saveConsentToken(consentId: string, token: string): Promise<void> {
  await AsyncStorage.setItem(consentTokenStorage(consentId), token);
}

export async function loadConsentToken(consentId: string): Promise<string | null> {
  return AsyncStorage.getItem(consentTokenStorage(consentId));
}
