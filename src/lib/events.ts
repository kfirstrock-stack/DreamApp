import { removeStoredPhoto } from '@/lib/photos';
import { supabase } from '@/lib/supabase';
import type { Photo } from '@/lib/types';
import { newConsentToken, newJoinKey, newPublicId, saveJoinKey, sha256hex } from '@/lib/eventLinks';

export type EventVisibility = 'open' | 'closed' | 'test';
export type ConsentState = 'not_required' | 'needed' | 'pending' | 'granted' | 'denied' | 'withdrawn';
export type ConsentStatus = 'pending' | 'granted' | 'declined' | 'withdrawn';

export type EventRow = {
  id: string;
  public_id: string;
  organizer_id: string;
  title: string;
  place_name: string | null;
  place_lat: number | null;
  place_lng: number | null;
  starts_at: string;
  ends_at: string;
  visibility: EventVisibility;
  adults_only: boolean;
  created_at: string;
};

export type EventSummary = EventRow & {
  role: 'organizer' | 'participant';
  member_count: number;
  photo_count: number;
};

export type AlbumPhoto = {
  id: string;
  album_id: string;
  event_id: string;
  photo_id: string;
  author_id: string;
  may_include_child: boolean;
  consent_state: ConsentState;
  added_at: string;
  photo?: Photo;
};

export type GuardianConsent = {
  id: string;
  album_photo_id: string;
  event_id: string;
  guardian_user_id: string | null;
  guardian_name: string | null;
  status: ConsentStatus;
  requested_at: string;
  decided_at: string | null;
  withdrawn_at: string | null;
};

function raise(err: { message: string } | null): never {
  throw new Error(err?.message || 'Неизвестная ошибка');
}

export async function fetchMyEvents(): Promise<EventSummary[]> {
  const { data: sess } = await supabase.auth.getSession();
  const uid = sess.session?.user.id;
  if (!uid) return [];

  const { data: memberships, error: mErr } = await supabase
    .from('event_members')
    .select('event_id, role')
    .eq('user_id', uid)
    .order('joined_at', { ascending: false });
  if (mErr) raise(mErr);
  const rows = memberships ?? [];

  // Организатор видит свои события даже если строка event_members по какой-то причине не подтянулась.
  const { data: organized, error: oErr } = await supabase.from('events').select('id').eq('organizer_id', uid);
  if (oErr) raise(oErr);

  const roleBy = new Map(rows.map((r) => [r.event_id, r.role as 'organizer' | 'participant']));
  for (const o of organized ?? []) roleBy.set(o.id, 'organizer');

  const ids = [...new Set([...rows.map((r) => r.event_id), ...(organized ?? []).map((o) => o.id)])];
  if (!ids.length) return [];

  const { data: events, error } = await supabase.from('events').select('*').in('id', ids);
  if (error) raise(error);

  const { data: members } = await supabase.from('event_members').select('event_id').in('event_id', ids);
  const { data: photos } = await supabase.from('event_album_photos').select('event_id').in('event_id', ids);

  const memberCount = new Map<string, number>();
  for (const m of members ?? []) memberCount.set(m.event_id, (memberCount.get(m.event_id) ?? 0) + 1);
  const photoCount = new Map<string, number>();
  for (const p of photos ?? []) photoCount.set(p.event_id, (photoCount.get(p.event_id) ?? 0) + 1);

  const list = (events ?? []) as EventRow[];
  list.sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id));
  return list.map((e) => ({
    ...e,
    role: roleBy.get(e.id) ?? 'participant',
    member_count: memberCount.get(e.id) ?? 0,
    photo_count: photoCount.get(e.id) ?? 0,
  }));
}

export async function fetchEvent(id: string): Promise<EventSummary | null> {
  const { data, error } = await supabase.from('events').select('*').eq('id', id).maybeSingle();
  if (error) raise(error);
  if (!data) return null;
  const { count: members } = await supabase
    .from('event_members')
    .select('*', { count: 'exact', head: true })
    .eq('event_id', id);
  const { count: photos } = await supabase
    .from('event_album_photos')
    .select('*', { count: 'exact', head: true })
    .eq('event_id', id);
  const { data: sess } = await supabase.auth.getSession();
  const uid = sess.session?.user.id;
  const { data: mem } = uid
    ? await supabase.from('event_members').select('role').eq('event_id', id).eq('user_id', uid).maybeSingle()
    : { data: null };
  return {
    ...(data as EventRow),
    role: (mem?.role as 'organizer' | 'participant') ?? 'participant',
    member_count: members ?? 0,
    photo_count: photos ?? 0,
  };
}

export async function fetchEventByPublicId(publicId: string): Promise<EventRow | null> {
  const { data, error } = await supabase.from('events').select('*').eq('public_id', publicId).maybeSingle();
  if (error) raise(error);
  return (data as EventRow) ?? null;
}

export async function createEvent(input: {
  title: string;
  place_name?: string | null;
  place_lat?: number | null;
  place_lng?: number | null;
  starts_at: string;
  ends_at: string;
  visibility: EventVisibility;
  adults_only: boolean;
}): Promise<{ event: EventRow; joinKey: string | null }> {
  const { data: sess } = await supabase.auth.getSession();
  const uid = sess.session?.user.id;
  if (!uid) throw new Error('Нужно войти в аккаунт');

  const public_id = newPublicId();
  const joinKey = input.visibility === 'open' ? null : newJoinKey();
  const join_key_hash = joinKey ? await sha256hex(joinKey) : null;

  const { data, error } = await supabase
    .from('events')
    .insert({
      public_id,
      organizer_id: uid,
      title: input.title.trim(),
      place_name: input.place_name || null,
      place_lat: input.place_lat ?? null,
      place_lng: input.place_lng ?? null,
      starts_at: input.starts_at,
      ends_at: input.ends_at,
      visibility: input.visibility,
      adults_only: input.adults_only,
      join_key_hash,
    })
    .select('*')
    .single();
  if (error) raise(error);
  const event = data as EventRow;
  if (joinKey) await saveJoinKey(event.id, joinKey);
  return { event, joinKey };
}

export async function rotateJoinKey(eventId: string): Promise<string> {
  const key = newJoinKey();
  const join_key_hash = await sha256hex(key);
  const { error } = await supabase
    .from('events')
    .update({ join_key_hash, join_key_rotated_at: new Date().toISOString() })
    .eq('id', eventId);
  if (error) raise(error);
  await saveJoinKey(eventId, key);
  return key;
}

export async function joinEvent(publicId: string, joinKey?: string | null): Promise<string> {
  const { data, error } = await supabase.rpc('join_event', {
    p_public_id: publicId,
    p_join_key: joinKey ?? null,
  });
  if (error) raise(error);
  return data as string;
}

export async function fetchAlbum(eventId: string): Promise<{ albumId: string; photos: AlbumPhoto[] }> {
  const { data: album, error: aErr } = await supabase
    .from('event_albums')
    .select('id')
    .eq('event_id', eventId)
    .maybeSingle();
  if (aErr) raise(aErr);
  if (!album) return { albumId: '', photos: [] };

  const { data: rows, error } = await supabase
    .from('event_album_photos')
    .select('*')
    .eq('album_id', album.id)
    .order('added_at', { ascending: false });
  if (error) raise(error);
  const list = (rows ?? []) as AlbumPhoto[];
  const photoIds = list.map((r) => r.photo_id);
  if (!photoIds.length) return { albumId: album.id, photos: list };

  const { data: photos } = await supabase
    .from('photos')
    .select('id, user_id, storage_path, width, height, taken_at, lat, lng, place_name, caption, like_count, hidden, private')
    .in('id', photoIds);

  const byId = new Map<string, Photo>();
  for (const row of (photos ?? []) as Omit<Photo, 'author_username' | 'author_name' | 'author_avatar'>[]) {
    byId.set(row.id, { ...row, author_username: null, author_name: null, author_avatar: null });
  }
  const authors = [...new Set((photos ?? []).map((p) => (p as Photo).user_id))];
  if (authors.length) {
    const { data: profiles } = await supabase
      .from('profiles')
      .select('id, username, display_name, avatar_url')
      .in('id', authors);
    const prof = new Map((profiles ?? []).map((r) => [r.id as string, r]));
    for (const photo of byId.values()) {
      const pr = prof.get(photo.user_id);
      if (!pr) continue;
      photo.author_username = pr.username ?? null;
      photo.author_name = pr.display_name ?? null;
      photo.author_avatar = pr.avatar_url ?? null;
    }
  }
  return { albumId: album.id, photos: list.map((r) => ({ ...r, photo: byId.get(r.photo_id) })) };
}

export async function addPhotoToAlbum(input: {
  eventId: string;
  albumId: string;
  photoId: string;
  mayIncludeChild: boolean;
}): Promise<AlbumPhoto> {
  const { data: sess } = await supabase.auth.getSession();
  const uid = sess.session?.user.id;
  if (!uid) throw new Error('Нужно войти в аккаунт');
  const { data, error } = await supabase
    .from('event_album_photos')
    .insert({
      album_id: input.albumId,
      event_id: input.eventId,
      photo_id: input.photoId,
      author_id: uid,
      may_include_child: input.mayIncludeChild,
    })
    .select('*')
    .single();
  if (error) raise(error);
  return data as AlbumPhoto;
}

export async function fetchConsents(albumPhotoId: string): Promise<GuardianConsent[]> {
  const { data, error } = await supabase
    .from('photo_consents')
    .select('id, album_photo_id, event_id, guardian_user_id, guardian_name, status, requested_at, decided_at, withdrawn_at')
    .eq('album_photo_id', albumPhotoId)
    .order('requested_at', { ascending: true });
  if (error) raise(error);
  return (data ?? []) as GuardianConsent[];
}

export async function requestGuardianConsent(input: {
  albumPhotoId: string;
  eventId: string;
  name: string;
  contact: string;
}): Promise<{ consent: GuardianConsent; token: string }> {
  const { data: sess } = await supabase.auth.getSession();
  const uid = sess.session?.user.id;
  if (!uid) throw new Error('Нужно войти в аккаунт');
  const token = newConsentToken();
  const contactHash = await sha256hex(input.contact.trim().toLowerCase());
  const tokenHash = await sha256hex(token);
  const { data, error } = await supabase
    .from('photo_consents')
    .insert({
      album_photo_id: input.albumPhotoId,
      event_id: input.eventId,
      guardian_name: input.name.trim() || null,
      guardian_contact_hash: contactHash,
      invite_token_hash: tokenHash,
      status: 'pending',
      requested_by: uid,
    })
    .select('id, album_photo_id, event_id, guardian_user_id, guardian_name, status, requested_at, decided_at, withdrawn_at')
    .single();
  if (error) raise(error);
  return { consent: data as GuardianConsent, token };
}

export async function decidePhotoConsent(token: string, decision: 'granted' | 'declined' | 'withdrawn'): Promise<string> {
  const { data, error } = await supabase.rpc('decide_photo_consent', {
    p_consent_token: token,
    p_decision: decision,
  });
  if (error) raise(error);
  return data as string;
}

export function haversineM(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const R = 6371000;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const s1 = Math.sin(dLat / 2);
  const s2 = Math.sin(dLng / 2);
  const q = s1 * s1 + Math.cos((a.lat * Math.PI) / 180) * Math.cos((b.lat * Math.PI) / 180) * s2 * s2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(q)));
}

export function filterAlbum(
  photos: AlbumPhoto[],
  kind: 'all' | 'mine' | 'near',
  uid: string | undefined,
  event: { place_lat: number | null; place_lng: number | null },
): AlbumPhoto[] {
  if (kind === 'mine') return photos.filter((p) => p.author_id === uid);
  if (kind === 'near') {
    const origin =
      event.place_lat != null && event.place_lng != null
        ? { lat: event.place_lat, lng: event.place_lng }
        : photos.find((p) => p.author_id === uid && p.photo)?.photo;
    if (!origin) return photos.filter((p) => p.author_id !== uid);
    const o = 'lat' in origin ? { lat: origin.lat, lng: origin.lng } : origin;
    return photos.filter((p) => {
      if (!p.photo) return false;
      if (p.author_id === uid) return false;
      return haversineM(o, { lat: p.photo.lat, lng: p.photo.lng }) <= 400;
    });
  }
  return photos;
}

export async function deleteEventAlbumPhoto(albumPhotoId: string): Promise<void> {
  const { data, error } = await supabase.rpc('delete_event_album_photo', { p_album_photo_id: albumPhotoId });
  if (error) raise(error);
  const result = data as { remove?: boolean; storage_path?: string | null } | null;
  // Файл — только после успешного RPC и только если больше ни один альбом его не использует.
  if (result?.remove && result.storage_path) {
    try {
      await removeStoredPhoto(result.storage_path);
    } catch {
      // Строки уже сняты; сирота в storage лучше, чем ряд, ссылающийся на удалённый файл.
    }
  }
}
