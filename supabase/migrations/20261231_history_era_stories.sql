-- Описания места по эпохам и короткий рассказ к каждому архивному снимку.
-- Только чтение для приложения. Тексты заполняются отдельно из Википедии и подписей снимков.

create table if not exists public.history_place_eras (
  place_key text not null references public.history_places (place_key) on update cascade on delete cascade,
  era text not null,
  history_ru text not null,
  history_url text,
  history_source text,
  primary key (place_key, era)
);

create table if not exists public.history_item_stories (
  item_id text primary key references public.history_items (id) on update cascade on delete cascade,
  story_ru text not null,
  source_note text
);

create index if not exists history_place_eras_place_idx on public.history_place_eras (place_key);

alter table public.history_place_eras enable row level security;
alter table public.history_item_stories enable row level security;

drop policy if exists "history place eras are public" on public.history_place_eras;
create policy "history place eras are public"
  on public.history_place_eras for select
  to anon, authenticated
  using (true);

drop policy if exists "history item stories are public" on public.history_item_stories;
create policy "history item stories are public"
  on public.history_item_stories for select
  to anon, authenticated
  using (true);

grant select on public.history_place_eras to anon, authenticated;
grant select on public.history_item_stories to anon, authenticated;
