-- 0006: удаление фото альбома — сначала строки, потом файл.
-- RPC больше не рассчитывает, что клиент уже стёр объект в storage:
--   1) проверяет права, снимает строку альбома;
--   2) photos удаляет только если photo_id больше нигде в альбомах не используется;
--   3) возвращает jsonb {remove, storage_path} — клиент вызывает storage.remove
--      только если remove = true.
-- Если RPC падает, файл на месте. Если файл общий для двух альбомов — не трогаем.
--
-- Прямой DELETE FROM storage.objects запрещён (protect_delete), поэтому файл
-- уходит через Storage API. Чтобы организатор мог удалить чужой файл уже после
-- снятия строк, RPC кладёт одноразовое разрешение в private.album_storage_reaps;
-- storage-политика смотрит в эту таблицу (а не в уже удалённую связь альбома).
--
-- Политику «event_album_photos: organizer deletes» снимаем: клиент не делает
-- прямой DELETE, а она оставляла бы сироты в photos.
--
-- search_path = '' , все имена квалифицированы.
-- Идемпотентно, для теста и прода.

create table if not exists private.album_storage_reaps (
  bucket_id text not null,
  object_name text not null,
  allowed_user_id uuid not null,
  created_at timestamp with time zone not null default pg_catalog.now(),
  primary key (bucket_id, object_name, allowed_user_id)
);

alter table private.album_storage_reaps enable row level security;

drop policy if exists "album_storage_reaps: own pending" on private.album_storage_reaps;
create policy "album_storage_reaps: own pending"
  on private.album_storage_reaps for select to authenticated
  using (allowed_user_id = (select auth.uid()));

revoke all on table private.album_storage_reaps from public, anon;
grant select on table private.album_storage_reaps to authenticated;

drop policy if exists "event_album_photos: organizer deletes" on public.event_album_photos;

drop policy if exists "event organizer deletes album files" on storage.objects;
drop policy if exists "album storage reaps: delete allowed" on storage.objects;
create policy "album storage reaps: delete allowed"
  on storage.objects for delete to authenticated
  using (
    bucket_id in ('photos', 'photos-private')
    and exists (
      select 1
      from private.album_storage_reaps r
      where r.bucket_id = bucket_id
        and r.object_name = name
        and r.allowed_user_id = (select auth.uid())
        and r.created_at > pg_catalog.now() - interval '1 day'
    )
  );

drop function if exists public.delete_event_album_photo(uuid);

create function public.delete_event_album_photo(p_album_photo_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_row public.event_album_photos%rowtype;
  v_photo public.photos%rowtype;
  v_organizer uuid;
  v_others integer;
  v_bucket text;
  v_name text;
begin
  if v_uid is null then
    raise exception 'not authenticated';
  end if;

  select * into v_row
  from public.event_album_photos
  where id = p_album_photo_id
  for update;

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
  where id = v_row.photo_id
  for update;

  select count(*) into v_others
  from public.event_album_photos
  where photo_id = v_row.photo_id
    and id is distinct from v_row.id;

  delete from public.event_album_photos where id = v_row.id;

  if v_photo.id is not null and v_others = 0 then
    delete from public.photos where id = v_photo.id;

    if v_photo.storage_path is not null
       and v_photo.storage_path not like 'demo://%'
       and v_photo.storage_path not like 'http%' then
      if pg_catalog.left(v_photo.storage_path, 5) = 'priv/' then
        v_bucket := 'photos-private';
        v_name := pg_catalog.substr(v_photo.storage_path, 6);
      else
        v_bucket := 'photos';
        v_name := v_photo.storage_path;
      end if;

      insert into private.album_storage_reaps (bucket_id, object_name, allowed_user_id)
      values (v_bucket, v_name, v_uid)
      on conflict (bucket_id, object_name, allowed_user_id) do update
        set created_at = pg_catalog.now();

      return pg_catalog.jsonb_build_object(
        'remove', true,
        'storage_path', v_photo.storage_path
      );
    end if;
  end if;

  return pg_catalog.jsonb_build_object('remove', false, 'storage_path', null);
end;
$$;

revoke all on function public.delete_event_album_photo(uuid) from public, anon;
grant execute on function public.delete_event_album_photo(uuid) to authenticated;
