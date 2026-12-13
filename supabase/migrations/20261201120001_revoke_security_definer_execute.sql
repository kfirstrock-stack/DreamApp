-- Применено 1 декабря 2026 к тестовому проекту wmyinjftktwvjvcvclph
-- и к прод xxuzjmjkgfjxmdqehvap после явного согласия владельца.
-- Файл в репозитории — документация уже накатанной схемы, не инструкция «накатить ещё раз».
--
-- Follow-up to 0001_events_albums_consents.sql
-- Apply only to test project wmyinjftktwvjvcvclph. Never touch prod xxuzjmjkgfjxmdqehvap.
--
-- Advisors 0028/0029: SECURITY DEFINER helpers and triggers were callable via
-- Data API RPC because Postgres grants EXECUTE to PUBLIC by default.
-- Revoke that. join_event / decide_photo_consent stay callable only by
-- authenticated users (they check auth.uid() internally).

revoke all on function public.is_event_member(uuid) from public, anon, authenticated;
revoke all on function public.is_event_organizer(uuid) from public, anon, authenticated;
revoke all on function public.album_photo_visible_to_members(uuid) from public, anon, authenticated;
revoke all on function public.recompute_album_photo_consent(uuid) from public, anon, authenticated;
revoke all on function public.photo_consents_recompute() from public, anon, authenticated;
revoke all on function public.events_add_organizer_member() from public, anon, authenticated;
revoke all on function public.events_create_album() from public, anon, authenticated;
revoke all on function public.event_album_photos_default_consent() from public, anon, authenticated;

revoke all on function public.join_event(text, text) from public, anon;
grant execute on function public.join_event(text, text) to authenticated;

revoke all on function public.decide_photo_consent(text, text) from public, anon;
grant execute on function public.decide_photo_consent(text, text) to authenticated;
