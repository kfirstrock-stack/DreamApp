-- Применено 1 декабря 2026 к тестовому проекту wmyinjftktwvjvcvclph
-- и к прод xxuzjmjkgfjxmdqehvap после явного согласия владельца.
-- Файл в репозитории — документация уже накатанной схемы, не инструкция «накатить ещё раз».
--
-- =============================================================================
-- Glimika / DreamApp — события, альбомы, согласия
-- Черновик миграции. 1 декабря 2026.
--
-- НЕ ПРИМЕНЯТЬ ни к одной базе, пока это явно не поручат.
-- Особенно запрещено трогать прод: xxuzjmjkgfjxmdqehvap.
-- Если когда-нибудь применять — только к тестовому проекту wmyinjftktwvjvcvclph,
-- отдельной командой и после ревью.
--
-- Эта миграция ДОБАВЛЯЕТ слой событий поверх существующей схемы
-- (public.profiles, public.photos и политики карты/совпадений).
-- Она не переписывает ядро карты и не удаляет текущие политики photos.
-- Снимки тестовых событий и скрытые детские кадры должны оставаться
-- с photos.private = true, чтобы действующая политика
-- "photos are public unless private" не выкладывала их на карту.
--
-- Формат ссылок и QR — см. LINKS.md в этой же папке:
--   https://glimika.app/e/{public_id}
--   https://glimika.app/e/{public_id}?k={join_key}   -- closed / test
--   https://glimika.app/c/{consent_token}            -- запрос согласия
-- =============================================================================

-- -----------------------------------------------------------------------------
-- События
-- visibility:
--   open   — достаточно канонической ссылки
--   closed — нужен join_key
--   test   — нужен join_key; ничего не публикуется во внешний поиск и на карту
-- adults_only = true — родительский поток согласия не запускается
-- -----------------------------------------------------------------------------
create table if not exists public.events (
  id uuid primary key default gen_random_uuid(),
  public_id text not null,
  organizer_id uuid not null references public.profiles (id) on delete restrict,
  title text not null,
  place_name text,
  place_lat double precision,
  place_lng double precision,
  starts_at timestamp with time zone not null,
  ends_at timestamp with time zone not null,
  visibility text not null default 'closed',
  adults_only boolean not null default false,
  join_key_hash text,
  join_key_rotated_at timestamp with time zone,
  created_at timestamp with time zone not null default now(),
  updated_at timestamp with time zone not null default now(),
  constraint events_public_id_key unique (public_id),
  constraint events_public_id_format
    check (public_id ~ '^[0-9a-hjkmnp-tv-z]{12}$'),
  constraint events_title_len
    check (char_length(title) between 1 and 120),
  constraint events_place_name_len
    check (place_name is null or char_length(place_name) <= 160),
  constraint events_visibility_check
    check (visibility = any (array['open'::text, 'closed'::text, 'test'::text])),
  constraint events_dates_check
    check (ends_at >= starts_at),
  constraint events_lat_check
    check (place_lat is null or (place_lat >= -90 and place_lat <= 90)),
  constraint events_lng_check
    check (place_lng is null or (place_lng >= -180 and place_lng <= 180)),
  constraint events_join_key_required
    check (visibility = 'open' or join_key_hash is not null)
);

create index if not exists events_organizer_idx
  on public.events (organizer_id, starts_at desc);
create index if not exists events_starts_idx
  on public.events (starts_at desc);

-- -----------------------------------------------------------------------------
-- Участники
-- -----------------------------------------------------------------------------
create table if not exists public.event_members (
  event_id uuid not null references public.events (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  role text not null default 'participant',
  joined_at timestamp with time zone not null default now(),
  primary key (event_id, user_id),
  constraint event_members_role_check
    check (role = any (array['organizer'::text, 'participant'::text]))
);

create index if not exists event_members_user_idx
  on public.event_members (user_id, joined_at desc);

-- Организатор сразу становится участником
create or replace function public.events_add_organizer_member()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.event_members (event_id, user_id, role)
  values (new.id, new.organizer_id, 'organizer')
  on conflict (event_id, user_id) do update set role = 'organizer';
  return new;
end;
$$;

drop trigger if exists events_add_organizer_member on public.events;
create trigger events_add_organizer_member
  after insert on public.events
  for each row
  execute function public.events_add_organizer_member();

-- -----------------------------------------------------------------------------
-- Альбом: один на событие
-- -----------------------------------------------------------------------------
create table if not exists public.event_albums (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events (id) on delete cascade,
  created_at timestamp with time zone not null default now(),
  constraint event_albums_event_id_key unique (event_id)
);

create or replace function public.events_create_album()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.event_albums (event_id) values (new.id);
  return new;
end;
$$;

drop trigger if exists events_create_album on public.events;
create trigger events_create_album
  after insert on public.events
  for each row
  execute function public.events_create_album();

-- -----------------------------------------------------------------------------
-- Снимок в альбоме события (ссылается на существующий public.photos)
--
-- consent_state:
--   not_required — событие только для взрослых, либо автор подтвердил,
--                  что на кадре нет детей
--   needed       — дети возможны, запросы ещё не отправлены
--   pending      — есть открытые запросы, ещё не все дали согласие
--   granted      — согласие дал КАЖДЫЙ указанный родитель/опекун,
--                  никто не отказал и не отозвал
--   denied       — хотя бы один отказал
--   withdrawn    — ранее было granted, затем хотя бы один отозвал
--
-- Согласия организатора недостаточно и оно не заменяет строки photo_consents.
-- По умолчанию строго: may_include_child = true, пока автор не укажет иное
-- и пока событие не adults_only.
-- -----------------------------------------------------------------------------
create table if not exists public.event_album_photos (
  id uuid primary key default gen_random_uuid(),
  album_id uuid not null references public.event_albums (id) on delete cascade,
  event_id uuid not null references public.events (id) on delete cascade,
  photo_id uuid not null references public.photos (id) on delete cascade,
  author_id uuid not null references public.profiles (id) on delete cascade,
  may_include_child boolean not null default true,
  consent_state text not null default 'needed',
  added_at timestamp with time zone not null default now(),
  constraint event_album_photos_unique unique (album_id, photo_id),
  constraint event_album_photos_consent_state_check
    check (consent_state = any (array[
      'not_required'::text,
      'needed'::text,
      'pending'::text,
      'granted'::text,
      'denied'::text,
      'withdrawn'::text
    ]))
);

create index if not exists event_album_photos_event_idx
  on public.event_album_photos (event_id, added_at desc);
create index if not exists event_album_photos_photo_idx
  on public.event_album_photos (photo_id);
create index if not exists event_album_photos_author_idx
  on public.event_album_photos (author_id, added_at desc);

-- Если событие только для взрослых — согласие не требуется
create or replace function public.event_album_photos_default_consent()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_adults boolean;
begin
  select adults_only into v_adults
  from public.events
  where id = new.event_id;

  if v_adults then
    new.may_include_child := false;
    new.consent_state := 'not_required';
  elsif not new.may_include_child then
    new.consent_state := 'not_required';
  elsif new.consent_state is null or new.consent_state = 'needed' then
    new.consent_state := 'needed';
  end if;
  return new;
end;
$$;

drop trigger if exists event_album_photos_default_consent on public.event_album_photos;
create trigger event_album_photos_default_consent
  before insert on public.event_album_photos
  for each row
  execute function public.event_album_photos_default_consent();

-- -----------------------------------------------------------------------------
-- Согласия: одна строка на каждого указанного родителя или опекуна
-- Организатор не является опекуном в силу роли.
-- -----------------------------------------------------------------------------
create table if not exists public.photo_consents (
  id uuid primary key default gen_random_uuid(),
  album_photo_id uuid not null references public.event_album_photos (id) on delete cascade,
  event_id uuid not null references public.events (id) on delete cascade,
  guardian_user_id uuid references public.profiles (id) on delete set null,
  guardian_name text,
  guardian_contact_hash text,
  invite_token_hash text,
  status text not null default 'pending',
  requested_by uuid not null references public.profiles (id),
  requested_at timestamp with time zone not null default now(),
  decided_at timestamp with time zone,
  withdrawn_at timestamp with time zone,
  constraint photo_consents_status_check
    check (status = any (array[
      'pending'::text,
      'granted'::text,
      'declined'::text,
      'withdrawn'::text
    ])),
  constraint photo_consents_has_guardian
    check (guardian_user_id is not null or guardian_contact_hash is not null),
  constraint photo_consents_name_len
    check (guardian_name is null or char_length(guardian_name) <= 80)
);

create unique index if not exists photo_consents_user_uniq
  on public.photo_consents (album_photo_id, guardian_user_id)
  where guardian_user_id is not null;
create unique index if not exists photo_consents_contact_uniq
  on public.photo_consents (album_photo_id, guardian_contact_hash)
  where guardian_contact_hash is not null;
create index if not exists photo_consents_album_photo_idx
  on public.photo_consents (album_photo_id);
create index if not exists photo_consents_guardian_user_idx
  on public.photo_consents (guardian_user_id)
  where guardian_user_id is not null;
create unique index if not exists photo_consents_invite_token_uniq
  on public.photo_consents (invite_token_hash)
  where invite_token_hash is not null;

-- Пересчёт consent_state: видно участникам, только если все указанные
-- опекуны дали согласие и никто не отказал / не отозвал.
create or replace function public.recompute_album_photo_consent(p_album_photo_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_may_child boolean;
  v_adults boolean;
  v_total int;
  v_granted int;
  v_pending int;
  v_declined int;
  v_withdrawn int;
  v_state text;
begin
  select p.may_include_child, e.adults_only
    into v_may_child, v_adults
  from public.event_album_photos p
  join public.events e on e.id = p.event_id
  where p.id = p_album_photo_id;

  if not found then
    return;
  end if;

  if v_adults or not v_may_child then
    update public.event_album_photos
       set consent_state = 'not_required'
     where id = p_album_photo_id;
    return;
  end if;

  select
    count(*),
    count(*) filter (where status = 'granted'),
    count(*) filter (where status = 'pending'),
    count(*) filter (where status = 'declined'),
    count(*) filter (where status = 'withdrawn')
  into v_total, v_granted, v_pending, v_declined, v_withdrawn
  from public.photo_consents
  where album_photo_id = p_album_photo_id;

  if v_total = 0 then
    v_state := 'needed';
  elsif v_declined > 0 then
    v_state := 'denied';
  elsif v_withdrawn > 0 then
    v_state := 'withdrawn';
  elsif v_pending > 0 then
    v_state := 'pending';
  elsif v_granted = v_total then
    v_state := 'granted';
  else
    v_state := 'needed';
  end if;

  update public.event_album_photos
     set consent_state = v_state
   where id = p_album_photo_id;
end;
$$;

create or replace function public.photo_consents_recompute()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
begin
  v_id := coalesce(new.album_photo_id, old.album_photo_id);
  perform public.recompute_album_photo_consent(v_id);
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

drop trigger if exists photo_consents_recompute on public.photo_consents;
create trigger photo_consents_recompute
  after insert or update of status or delete on public.photo_consents
  for each row
  execute function public.photo_consents_recompute();

-- -----------------------------------------------------------------------------
-- Вспомогательные функции для RLS (security definer, без рекурсии политик)
-- -----------------------------------------------------------------------------
create or replace function public.is_event_member(eid uuid)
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

create or replace function public.is_event_organizer(eid uuid)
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

-- Снимок можно показать другим участникам альбома
create or replace function public.album_photo_visible_to_members(p_album_photo_id uuid)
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

-- -----------------------------------------------------------------------------
-- Вступление по ссылке. Ключ сравнивается только по хешу, в лог не пишется.
-- -----------------------------------------------------------------------------
create or replace function public.join_event(p_public_id text, p_join_key text default null)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_event public.events%rowtype;
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'not authenticated';
  end if;

  select * into v_event
  from public.events
  where public_id = p_public_id;

  if not found then
    raise exception 'event not found';
  end if;

  if v_event.visibility in ('closed', 'test') then
    if p_join_key is null
       or v_event.join_key_hash is null
       or encode(extensions.digest(p_join_key, 'sha256'), 'hex') <> v_event.join_key_hash then
      raise exception 'invalid join key';
    end if;
  end if;

  insert into public.event_members (event_id, user_id, role)
  values (v_event.id, v_uid, 'participant')
  on conflict (event_id, user_id) do nothing;

  return v_event.id;
end;
$$;

revoke all on function public.join_event(text, text) from public;
grant execute on function public.join_event(text, text) to authenticated;

-- Решение опекуна по токену приглашения (после входа).
create or replace function public.decide_photo_consent(
  p_consent_token text,
  p_decision text
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_row public.photo_consents%rowtype;
  v_hash text;
begin
  if v_uid is null then
    raise exception 'not authenticated';
  end if;
  if p_decision not in ('granted', 'declined', 'withdrawn') then
    raise exception 'invalid decision';
  end if;

  v_hash := encode(extensions.digest(p_consent_token, 'sha256'), 'hex');

  select * into v_row
  from public.photo_consents
  where invite_token_hash = v_hash
  for update;

  if not found then
    raise exception 'consent request not found';
  end if;

  -- Привязываем аккаунт опекуна при первом решении
  if v_row.guardian_user_id is null then
    update public.photo_consents
       set guardian_user_id = v_uid
     where id = v_row.id
       and guardian_user_id is null;
    v_row.guardian_user_id := v_uid;
  elsif v_row.guardian_user_id <> v_uid then
    raise exception 'not the invited guardian';
  end if;

  if p_decision = 'withdrawn' then
    if v_row.status <> 'granted' then
      raise exception 'can only withdraw a granted consent';
    end if;
    update public.photo_consents
       set status = 'withdrawn',
           withdrawn_at = now()
     where id = v_row.id;
  elsif p_decision in ('granted', 'declined') then
    if v_row.status not in ('pending', 'withdrawn') then
      raise exception 'consent already decided';
    end if;
    update public.photo_consents
       set status = p_decision,
           decided_at = now(),
           withdrawn_at = null
     where id = v_row.id;
  end if;

  return v_row.album_photo_id;
end;
$$;

revoke all on function public.decide_photo_consent(text, text) from public;
grant execute on function public.decide_photo_consent(text, text) to authenticated;

-- -----------------------------------------------------------------------------
-- RLS
-- -----------------------------------------------------------------------------
alter table public.events enable row level security;
alter table public.event_members enable row level security;
alter table public.event_albums enable row level security;
alter table public.event_album_photos enable row level security;
alter table public.photo_consents enable row level security;

-- События: участник видит своё; открытое событие видно любому вошедшему
-- (чтобы открыть экран вступления по канонической ссылке).
-- Закрытые и тестовые без членства не листятся.
create policy "events: members read"
  on public.events for select to authenticated
  using (
    organizer_id = (select auth.uid())
    or public.is_event_member(id)
    or visibility = 'open'
  );

create policy "events: organizer inserts"
  on public.events for insert to authenticated
  with check (organizer_id = (select auth.uid()));

create policy "events: organizer updates"
  on public.events for update to authenticated
  using (organizer_id = (select auth.uid()))
  with check (organizer_id = (select auth.uid()));

create policy "events: organizer deletes"
  on public.events for delete to authenticated
  using (organizer_id = (select auth.uid()));

-- Участники
create policy "event_members: members read roster"
  on public.event_members for select to authenticated
  using (public.is_event_member(event_id));

-- Вступление — через join_event (security definer). Прямой insert только себе
-- как participant на открытое событие; закрытые/тестовые — только RPC.
create policy "event_members: join open as self"
  on public.event_members for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and role = 'participant'
    and exists (
      select 1 from public.events e
      where e.id = event_id and e.visibility = 'open'
    )
  );

create policy "event_members: leave self"
  on public.event_members for delete to authenticated
  using (
    user_id = (select auth.uid())
    and role <> 'organizer'
  );

create policy "event_members: organizer removes others"
  on public.event_members for delete to authenticated
  using (
    public.is_event_organizer(event_id)
    and user_id <> (select auth.uid())
  );

-- Альбом
create policy "event_albums: members read"
  on public.event_albums for select to authenticated
  using (public.is_event_member(event_id));

-- Снимки в альбоме:
-- автор видит свои всегда; остальные участники — только если согласие
-- полное (granted) или не требуется. В тестовом режиме это по-прежнему
-- только участники, не карта и не внешний поиск.
create policy "event_album_photos: author reads own"
  on public.event_album_photos for select to authenticated
  using (author_id = (select auth.uid()));

create policy "event_album_photos: members read visible"
  on public.event_album_photos for select to authenticated
  using (
    public.is_event_member(event_id)
    and consent_state in ('not_required', 'granted')
  );

create policy "event_album_photos: author inserts own"
  on public.event_album_photos for insert to authenticated
  with check (
    author_id = (select auth.uid())
    and public.is_event_member(event_id)
    and exists (
      select 1 from public.photos ph
      where ph.id = photo_id and ph.user_id = (select auth.uid())
    )
    and exists (
      select 1 from public.event_albums a
      where a.id = album_id and a.event_id = event_album_photos.event_id
    )
  );

create policy "event_album_photos: author updates own"
  on public.event_album_photos for update to authenticated
  using (author_id = (select auth.uid()))
  with check (author_id = (select auth.uid()));

create policy "event_album_photos: author deletes own"
  on public.event_album_photos for delete to authenticated
  using (author_id = (select auth.uid()));

-- Согласия:
-- автор снимка и организатор видят статусы; опекун видит свои строки;
-- менять status на granted/declined/withdrawn может только опекун
-- (напрямую или через decide_photo_consent).
create policy "photo_consents: author or organizer or guardian reads"
  on public.photo_consents for select to authenticated
  using (
    requested_by = (select auth.uid())
    or guardian_user_id = (select auth.uid())
    or public.is_event_organizer(event_id)
    or exists (
      select 1 from public.event_album_photos p
      where p.id = album_photo_id
        and p.author_id = (select auth.uid())
    )
  );

create policy "photo_consents: author requests"
  on public.photo_consents for insert to authenticated
  with check (
    requested_by = (select auth.uid())
    and status = 'pending'
    and exists (
      select 1 from public.event_album_photos p
      where p.id = album_photo_id
        and p.author_id = (select auth.uid())
        and p.event_id = photo_consents.event_id
    )
  );

create policy "photo_consents: guardian decides"
  on public.photo_consents for update to authenticated
  using (guardian_user_id = (select auth.uid()))
  with check (guardian_user_id = (select auth.uid()));

-- Автор может удалить ещё не решённый запрос (например, ошибка контакта)
create policy "photo_consents: author deletes pending"
  on public.photo_consents for delete to authenticated
  using (
    requested_by = (select auth.uid())
    and status = 'pending'
  );

-- Заметки на будущее (не в этой миграции):
-- 1) photos_in_view / photos_in_view_v2 стоит дополнительно исключать
--    снимки, привязанные к events.visibility = 'test', даже если кто-то
--    забудет выставить photos.private = true.
-- 2) Хеш join_key и consent_token считать на клиенте или в Edge Function
--    как sha256(hex) в том же виде, что join_event / decide_photo_consent.
-- 3) Не логировать p_join_key и p_consent_token в сыром виде.
