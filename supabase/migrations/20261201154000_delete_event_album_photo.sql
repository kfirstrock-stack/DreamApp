-- 0004: удаление фото из альбома события.
-- Автор удаляет своё, организатор — любое. RPC снимает строку альбома,
-- запись photos и объект в storage (организатор иначе упирается в RLS
-- «users delete own photos» / «owner deletes» в storage).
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
  v_bucket text;
  v_name text;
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

  if found and v_photo.id is not null then
    select count(*) into v_others
    from public.event_album_photos
    where photo_id = v_photo.id;

    if v_others = 0 then
      delete from public.photos where id = v_photo.id;

      if v_photo.storage_path is not null
         and v_photo.storage_path not like 'demo://%'
         and v_photo.storage_path not like 'http%' then
        if left(v_photo.storage_path, 5) = 'priv/' then
          v_bucket := 'photos-private';
          v_name := substr(v_photo.storage_path, 6);
        else
          v_bucket := 'photos';
          v_name := v_photo.storage_path;
        end if;
        delete from storage.objects
        where bucket_id = v_bucket
          and name = v_name;
      end if;
    end if;
  end if;
end;
$$;

revoke all on function public.delete_event_album_photo(uuid) from public, anon;
grant execute on function public.delete_event_album_photo(uuid) to authenticated;

drop policy if exists "event_album_photos: organizer deletes" on public.event_album_photos;
create policy "event_album_photos: organizer deletes"
  on public.event_album_photos for delete to authenticated
  using (private.is_event_organizer(event_id));
