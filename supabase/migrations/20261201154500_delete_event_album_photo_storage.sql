-- 0005: delete_event_album_photo не трогает storage.objects напрямую
-- (триггер storage.protect_delete требует Storage API).
-- Строки альбома и photos по-прежнему снимает RPC; файл удаляет клиент
-- через storage.remove. Политика позволяет организатору удалить файл,
-- пока строка альбома ещё существует (клиент удаляет файл до RPC).
-- Идемпотентно, для теста и прода.

create or replace function public.delete_event_album_photo(p_album_photo_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_row public.event_album_photos%rowtype;
  v_photo public.photos%rowtype;
  v_organizer uuid;
  v_others int;
begin
  if v_uid is null then
    raise exception 'not authenticated';
  end if;

  select * into v_row
  from public.event_album_photos
  where id = p_album_photo_id;

  if not found then
    raise exception 'album photo not found';
  end if;

  select organizer_id into v_organizer
  from public.events
  where id = v_row.event_id;

  if v_row.author_id is distinct from v_uid
     and v_organizer is distinct from v_uid then
    raise exception 'not allowed';
  end if;

  select * into v_photo
  from public.photos
  where id = v_row.photo_id;

  delete from public.event_album_photos where id = v_row.id;

  if v_photo.id is not null then
    select count(*) into v_others
    from public.event_album_photos
    where photo_id = v_photo.id;

    if v_others = 0 then
      delete from public.photos where id = v_photo.id;
    end if;
  end if;
end;
$$;

revoke all on function public.delete_event_album_photo(uuid) from public, anon;
grant execute on function public.delete_event_album_photo(uuid) to authenticated;

drop policy if exists "event organizer deletes album files" on storage.objects;
create policy "event organizer deletes album files"
  on storage.objects for delete to authenticated
  using (
    bucket_id in ('photos', 'photos-private')
    and exists (
      select 1
      from public.photos p
      join public.event_album_photos ap on ap.photo_id = p.id
      join public.events e on e.id = ap.event_id
      where e.organizer_id = (select auth.uid())
        and (
          (bucket_id = 'photos-private' and p.storage_path = 'priv/' || name)
          or (bucket_id = 'photos' and p.storage_path = name)
        )
    )
  );
