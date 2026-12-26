-- Glimika / DreamApp — слой «Ожившая история» Петербурга (архивные фото Викисклада).
-- Подготовлено 26.12.2026 для ТЕСТОВОГО проекта glimika-test (wmyinjftktwvjvcvclph).
-- Только добавление: существующие таблицы (photos, events, альбомы событий и т. д.) не меняются.
-- Архивные снимки НЕ кладутся в public.photos.
-- Данные загружаются отдельно скриптом import/build_import.py (пачки INSERT ... ON CONFLICT).
-- Картинки не хранятся: thumb_url / original_url — прямые ссылки на Wikimedia Commons.

-- -----------------------------------------------------------------------------
-- Места. place_key — ключ места из выгрузки (129 мест-районов/ансамблей).
-- У 369 снимков place_key пустой: для них место = конкретный объект,
-- ключ 'wd:<wikidata>' (или 'name:<md5>' если нет и Викиданных).
-- Если внутри place_key справка относится к другому объекту (2 снимка в shuvalov),
-- снимок привязывается к месту этого объекта.
-- -----------------------------------------------------------------------------
create table if not exists public.history_places (
  place_key text primary key,
  source_place_key text,            -- исходный place_key выгрузки (null, если его не было)
  name_ru text not null,            -- самое частое place_name_ru среди снимков места
  history_ru text,
  history_url text,
  history_source text,
  history_generic boolean not null default false,
  wikidata text,
  ruwiki text,
  lat double precision,
  lon double precision,
  item_count integer not null default 0
);

-- -----------------------------------------------------------------------------
-- Исторические события (блокада, 1917 год и т. п.). С пользовательской public.events не связаны.
-- -----------------------------------------------------------------------------
create table if not exists public.history_events (
  event_key text primary key,
  name_ru text not null,
  history_ru text,
  history_url text,
  history_source text,
  item_count integer not null default 0
);

-- -----------------------------------------------------------------------------
-- Архивные снимки. id = 'commons-<pageid>'.
-- -----------------------------------------------------------------------------
create table if not exists public.history_items (
  id text primary key,
  place_key text references public.history_places (place_key) on update cascade on delete set null,
  event_key text references public.history_events (event_key) on update cascade on delete set null,
  place_name_ru text,               -- конкретное место съёмки, как в выгрузке
  title_ru text not null,
  description_ru text,
  year integer,                     -- null, если точный год неизвестен (1 068 снимков)
  year_from integer not null,
  year_to integer not null,
  year_label text not null,
  date_source text,
  decade integer,
  period5 text,
  era text,
  lat double precision not null,
  lon double precision not null,
  location extensions.geography(Point, 4326) generated always as ((extensions.st_setsrid(extensions.st_makepoint(lon, lat), 4326))::extensions.geography) stored,
  coord_precision text,
  thumb_url text,
  original_url text,
  source text,
  source_page_url text,
  width integer,
  height integer,
  author text,
  license text,
  attribution_text text,
  -- на будущее: раскраска и карта глубины
  color_url text,
  depth_url text,
  constraint history_items_years_check check (year_from <= year_to),
  constraint history_items_coord_precision_check check (coord_precision is null or coord_precision in ('exact', 'landmark'))
);

create index if not exists history_items_location_idx on public.history_items using gist (location);
create index if not exists history_items_lat_lon_idx on public.history_items (lat, lon);
create index if not exists history_items_era_idx on public.history_items (era);
create index if not exists history_items_years_idx on public.history_items (year_from, year_to);
create index if not exists history_items_place_key_idx on public.history_items (place_key);
create index if not exists history_items_event_key_idx on public.history_items (event_key);

-- -----------------------------------------------------------------------------
-- Альбомы истории: 77 по местам и 4 по событиям.
-- -----------------------------------------------------------------------------
create table if not exists public.history_albums (
  album_id text primary key,
  type text not null,
  place_key text references public.history_places (place_key) on update cascade on delete set null,
  event_key text references public.history_events (event_key) on update cascade on delete set null,
  title_ru text not null,
  intro_ru text,
  intro_source_url text,
  intro_license text,
  lat double precision,
  lon double precision,
  cover_item_id text references public.history_items (id) on update cascade on delete set null,
  item_count integer,
  available_items integer,
  periods_covered text[],
  year_min integer,
  year_max integer,
  constraint history_albums_type_check check (type in ('place', 'event'))
);

create index if not exists history_albums_place_key_idx on public.history_albums (place_key);
create index if not exists history_albums_event_key_idx on public.history_albums (event_key);
create index if not exists history_albums_cover_item_id_idx on public.history_albums (cover_item_id);

create table if not exists public.history_album_items (
  album_id text not null references public.history_albums (album_id) on update cascade on delete cascade,
  item_id text not null references public.history_items (id) on update cascade on delete cascade,
  position integer not null,
  primary key (album_id, item_id)
);

create index if not exists history_album_items_item_id_idx on public.history_album_items (item_id);

-- -----------------------------------------------------------------------------
-- RLS: чтение всем, записи через API нет (пишет только service role при импорте).
-- -----------------------------------------------------------------------------
alter table public.history_places enable row level security;
alter table public.history_events enable row level security;
alter table public.history_items enable row level security;
alter table public.history_albums enable row level security;
alter table public.history_album_items enable row level security;

drop policy if exists "history places are public" on public.history_places;
create policy "history places are public" on public.history_places for select to anon, authenticated using (true);
drop policy if exists "history events are public" on public.history_events;
create policy "history events are public" on public.history_events for select to anon, authenticated using (true);
drop policy if exists "history items are public" on public.history_items;
create policy "history items are public" on public.history_items for select to anon, authenticated using (true);
drop policy if exists "history albums are public" on public.history_albums;
create policy "history albums are public" on public.history_albums for select to anon, authenticated using (true);
drop policy if exists "history album items are public" on public.history_album_items;
create policy "history album items are public" on public.history_album_items for select to anon, authenticated using (true);

-- Права: только SELECT для anon/authenticated (по умолчанию в проекте новые таблицы получают все права).
revoke all on public.history_places, public.history_events, public.history_items, public.history_albums, public.history_album_items from anon, authenticated;
grant select on public.history_places, public.history_events, public.history_items, public.history_albums, public.history_album_items to anon, authenticated;

-- -----------------------------------------------------------------------------
-- history_in_view: архивные снимки в видимой области карты, по образцу photos_in_view.
-- Порядок параметров области как у photos_in_view: min_lat, min_lng, max_lat, max_lng.
-- Фильтр по годам — пересечение отрезков: снимок подходит, если year_to >= p_year_from
-- и year_from <= p_year_to. p_eras — список эпох (era), null = все.
-- p_grouped = false: строка на снимок, point_count = сколько подходящих снимков в той же точке.
-- p_grouped = true:  строка на точку (стопка): представитель — самый ранний снимок,
--                    item_ids — все снимки точки по годам, point_count = их число.
-- max_rows ограничивает число возвращаемых строк (снимков или точек), потолок 5000.
-- Лёгкие поля для маркеров; полная карточка со справками читается по id из таблиц.
-- -----------------------------------------------------------------------------
create or replace function public.history_in_view(
  min_lat double precision,
  min_lng double precision,
  max_lat double precision,
  max_lng double precision,
  p_year_from integer default null,
  p_year_to integer default null,
  p_eras text[] default null,
  max_rows integer default 1000,
  p_grouped boolean default false
)
returns table (
  id text,
  lat double precision,
  lon double precision,
  year integer,
  year_from integer,
  year_to integer,
  year_label text,
  era text,
  title_ru text,
  thumb_url text,
  place_key text,
  place_name_ru text,
  event_key text,
  coord_precision text,
  point_count integer,
  item_ids text[]
)
language sql
stable
security invoker
set search_path = ''
as $$
  with f as (
    select i.id, i.lat, i.lon, i.year, i.year_from, i.year_to, i.year_label, i.era,
           i.title_ru, i.thumb_url, i.place_key, i.place_name_ru, i.event_key, i.coord_precision
    from public.history_items i
    where i.location operator(extensions.&&)
          extensions.st_makeenvelope(min_lng, min_lat, max_lng, max_lat, 4326)::extensions.geography
      and (p_year_from is null or i.year_to >= p_year_from)
      and (p_year_to is null or i.year_from <= p_year_to)
      and (p_eras is null or i.era = any (p_eras))
  ),
  w as (
    select f.*,
           (count(*) over (partition by f.lat, f.lon))::integer as point_count,
           array_agg(f.id) over (partition by f.lat, f.lon order by f.year_from, f.year_to, f.id
                            rows between unbounded preceding and unbounded following) as item_ids,
           row_number() over (partition by f.lat, f.lon order by f.year_from, f.year_to, f.id) as rn
    from f
  )
  select w.id, w.lat, w.lon, w.year, w.year_from, w.year_to, w.year_label, w.era,
         w.title_ru, w.thumb_url, w.place_key, w.place_name_ru, w.event_key, w.coord_precision,
         w.point_count,
         case when p_grouped then w.item_ids else array[w.id] end as item_ids
  from w
  where not p_grouped or w.rn = 1
  order by w.year_from, w.year_to, w.id
  limit least(greatest(coalesce(max_rows, 1000), 1), 5000);
$$;

revoke all on function public.history_in_view(double precision, double precision, double precision, double precision, integer, integer, text[], integer, boolean) from public;
grant execute on function public.history_in_view(double precision, double precision, double precision, double precision, integer, integer, text[], integer, boolean) to anon, authenticated, service_role;
