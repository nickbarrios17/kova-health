-- Fotos de progreso: solo del dueño, nunca para aplicaciones conectadas.
begin;
create extension if not exists pgtap with schema extensions;
select plan(12);
insert into auth.users (id, instance_id, aud, role, email) values
  ('34343434-3434-4434-8434-343434343430', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'ph-a@test.local'),
  ('34343434-3434-4434-8434-343434343431', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'ph-b@test.local');
create function pg_temp.login(who text, oauth boolean) returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_strip_nulls(jsonb_build_object('sub', '34343434-3434-4434-8434-34343434343' || who, 'role', 'authenticated',
    'client_id', case when oauth then 'c1a1d3e0-0000-4000-8000-000000000001' end))::text, true) $$;
select ok((select not public from storage.buckets where id = 'progress-photos'), 'el bucket es privado');

set local role authenticated;
select pg_temp.login('0', false);
select lives_ok($$ insert into public.progress_photos (id, taken_on, pose) values ('34000000-0000-4000-8000-000000000001', '2026-12-31', 'front') $$, 'A guarda la fila');
select throws_ok($$ insert into storage.objects (bucket_id, name) values ('progress-photos', '34343434-3434-4434-8434-343434343430/34000000-0000-4000-8000-000000000002') $$, '42501', null, 'sin fila no hay archivo');
select lives_ok($$ insert into storage.objects (bucket_id, name) values ('progress-photos', '34343434-3434-4434-8434-343434343430/34000000-0000-4000-8000-000000000001') $$, 'con la fila, sí');
select is((select count(*) from storage.objects where bucket_id = 'progress-photos'), 1::bigint, 'A ve su archivo');

select pg_temp.login('0', true);
select is((select count(*) from public.progress_photos), 0::bigint, 'el conector no ve las filas');
select is((select count(*) from storage.objects where bucket_id = 'progress-photos'), 0::bigint, 'ni los archivos');
select throws_ok($$ insert into public.progress_photos (taken_on, pose) values ('2026-12-31', 'front') $$, '42501', null, 'ni guarda');

select pg_temp.login('1', false);
select is((select count(*) from public.progress_photos), 0::bigint, 'B no ve las filas de A');
select is((select count(*) from storage.objects where bucket_id = 'progress-photos'), 0::bigint, 'ni los archivos');
select throws_ok($$ insert into storage.objects (bucket_id, name) values ('progress-photos', '34343434-3434-4434-8434-343434343430/34000000-0000-4000-8000-000000000001') $$, '42501', null, 'ni sube a la carpeta de A');

select pg_temp.login('0', false);
insert into public.progress_photos (taken_on, pose) select '2026-01-01', 'side' from generate_series(1, 299);
select throws_ok($$ insert into public.progress_photos (taken_on, pose) values ('2026-01-01', 'side') $$, 'VD429', null, 'tope de 300');
select * from finish();
rollback;
