-- У рассказа к снимку рядом с текстом хранятся источник и адрес страницы.
alter table public.history_item_stories
  add column if not exists story_url text;

comment on column public.history_item_stories.source_note is 'Источник рассказа';
comment on column public.history_item_stories.story_url is 'Адрес страницы источника';
