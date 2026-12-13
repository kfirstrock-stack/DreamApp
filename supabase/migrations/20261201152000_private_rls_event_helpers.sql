-- 0003: RLS-хелперы событий в схему private (не в Data API).
-- Идемпотентно. Работает и на тесте (где уже могли выдать GRANT EXECUTE
-- на public.is_event_member / is_event_organizer / album_photo_visible_to_members),
-- и на проде, где этих GRANT нет и создание события падает с
-- «permission denied for function is_event_member» (INSERT … RETURNING
-- проверяет SELECT-политику, которая вызывает хелпер).
--
-- 0002 отозвал EXECUTE у authenticated на public-хелперах из-за Advisors 0028/0029.
-- Правильный ответ — не держать SECURITY DEFINER RPC в public, а перенести
-- функции в неэкспонируемую схему и перенаправить политики.

create schema if not exists private;

revoke all on schema private from public, anon;
grant usage on schema private to authenticated;

create or replace function private.is_event_member(eid uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.event_members m
    where m.event_id = eid
      and m.user_id = auth.uid()
  );
$$;

create or replace function private.is_event_organizer(eid uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.events e
    where e.id = eid
      and e.organizer_id = auth.uid()
  );
$$;

create or replace function private.album_photo_visible_to_members(p_album_photo_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.event_album_photos p
    where p.id = p_album_photo_id
      and p.consent_state in ('not_required', 'granted')
  );
$$;

revoke all on function private.is_event_member(uuid) from public, anon;
revoke all on function private.is_event_organizer(uuid) from public, anon;
revoke all on function private.album_photo_visible_to_members(uuid) from public, anon;
grant execute on function private.is_event_member(uuid) to authenticated;
grant execute on function private.is_event_organizer(uuid) to authenticated;
grant execute on function private.album_photo_visible_to_members(uuid) to authenticated;

-- Политики: сначала снять старые (ссылаются на public.*), потом создать с private.*.
drop policy if exists "events: members read" on public.events;
create policy "events: members read"
  on public.events for select to authenticated
  using (
    organizer_id = (select auth.uid())
    or private.is_event_member(id)
    or visibility = 'open'
  );

drop policy if exists "event_members: members read roster" on public.event_members;
create policy "event_members: members read roster"
  on public.event_members for select to authenticated
  using (private.is_event_member(event_id));

drop policy if exists "event_members: organizer removes others" on public.event_members;
create policy "event_members: organizer removes others"
  on public.event_members for delete to authenticated
  using (
    private.is_event_organizer(event_id)
    and user_id <> (select auth.uid())
  );

drop policy if exists "event_albums: members read" on public.event_albums;
create policy "event_albums: members read"
  on public.event_albums for select to authenticated
  using (private.is_event_member(event_id));

drop policy if exists "event_album_photos: members read visible" on public.event_album_photos;
create policy "event_album_photos: members read visible"
  on public.event_album_photos for select to authenticated
  using (
    private.is_event_member(event_id)
    and consent_state in ('not_required', 'granted')
  );

drop policy if exists "event_album_photos: author inserts own" on public.event_album_photos;
create policy "event_album_photos: author inserts own"
  on public.event_album_photos for insert to authenticated
  with check (
    author_id = (select auth.uid())
    and private.is_event_member(event_id)
    and exists (
      select 1 from public.photos ph
      where ph.id = photo_id and ph.user_id = (select auth.uid())
    )
    and exists (
      select 1 from public.event_albums a
      where a.id = album_id and a.event_id = event_album_photos.event_id
    )
  );

drop policy if exists "photo_consents: author or organizer or guardian reads" on public.photo_consents;
create policy "photo_consents: author or organizer or guardian reads"
  on public.photo_consents for select to authenticated
  using (
    requested_by = (select auth.uid())
    or guardian_user_id = (select auth.uid())
    or private.is_event_organizer(event_id)
    or exists (
      select 1 from public.event_album_photos p
      where p.id = album_photo_id
        and p.author_id = (select auth.uid())
    )
  );

-- Старые public-версии больше не нужны; DROP снимает и тестовые GRANT.
drop function if exists public.is_event_member(uuid);
drop function if exists public.is_event_organizer(uuid);
drop function if exists public.album_photo_visible_to_members(uuid);
