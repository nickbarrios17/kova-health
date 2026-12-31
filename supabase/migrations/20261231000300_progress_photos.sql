-- Fotos de progreso (docs/fotos.md): privadas, solo de quien las saca.
--
-- La fila dice cuándo y desde qué ángulo; el archivo está en el bucket privado progress-photos, en
-- <user_id>/<id>. Ni los coaches, ni los amigos, ni las aplicaciones conectadas (OAuth) las ven.

create table public.progress_photos (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  taken_on date not null check (taken_on between date '2000-01-01' and date '2100-01-01'),
  pose text not null check (pose in ('front', 'side', 'back')),
  created_at timestamptz not null default now()
);
create index progress_photos_user_idx on public.progress_photos (user_id, taken_on desc);

-- Tope por cuenta: el archivo solo se puede subir si existe su fila, así que esto también limita Storage.
create function private.limit_progress_photos() returns trigger
language plpgsql set search_path = '' as $$
begin
  if (select count(*) from public.progress_photos p where p.user_id = new.user_id) >= 300 then
    raise exception 'RATE_LIMITED' using errcode = 'VD429', detail = 'photo limit';
  end if;
  return new;
end $$;
create trigger progress_photos_limit before insert on public.progress_photos
  for each row execute function private.limit_progress_photos();

alter table public.progress_photos enable row level security;
create policy progress_photos_select_own on public.progress_photos for select to authenticated using (user_id = (select auth.uid()));
create policy progress_photos_insert_own on public.progress_photos for insert to authenticated with check (user_id = (select auth.uid()));
create policy progress_photos_delete_own on public.progress_photos for delete to authenticated using (user_id = (select auth.uid()));
create policy oauth_no_select on public.progress_photos as restrictive for select to authenticated using (not (select private.is_oauth()));
create policy oauth_no_insert on public.progress_photos as restrictive for insert to authenticated with check (not (select private.is_oauth()));
create policy oauth_no_update on public.progress_photos as restrictive for update to authenticated
  using (not (select private.is_oauth())) with check (not (select private.is_oauth()));
create policy oauth_no_delete on public.progress_photos as restrictive for delete to authenticated using (not (select private.is_oauth()));
revoke all on public.progress_photos from anon, authenticated;
grant select, delete on public.progress_photos to authenticated;
grant insert (id, taken_on, pose) on public.progress_photos to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('progress-photos', 'progress-photos', false, 10485760, array['image/jpeg'])
on conflict (id) do update set public = excluded.public, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

create policy progress_photos_read on storage.objects for select to authenticated using (
  bucket_id = 'progress-photos' and (storage.foldername(name))[1] = (select auth.uid())::text and not (select private.is_oauth()));
create policy progress_photos_upload on storage.objects for insert to authenticated with check (
  bucket_id = 'progress-photos' and not (select private.is_oauth())
  and exists (select 1 from public.progress_photos p where p.user_id = (select auth.uid()) and objects.name = p.user_id::text || '/' || p.id::text));
create policy progress_photos_remove on storage.objects for delete to authenticated using (
  bucket_id = 'progress-photos' and (storage.foldername(name))[1] = (select auth.uid())::text and not (select private.is_oauth()));
