-- Conector MCP, etapa 4: los tokens OAuth (claim client_id) no escriben nada; las apps sí.
begin;
create extension if not exists pgtap with schema extensions;
select plan(16);

-- Guardas para el futuro: una tabla o función nueva tiene que sumarse a esto.
select is((
  select count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind in ('r', 'p') and c.relrowsecurity
    and (select count(*) from pg_policies p where p.schemaname = 'public' and p.tablename = c.relname
         and p.permissive = 'RESTRICTIVE' and p.policyname in ('oauth_no_insert', 'oauth_no_update', 'oauth_no_delete')) <> 3
), 0::bigint, 'toda tabla de public con RLS bloquea insert, update y delete a tokens OAuth');

select is((
  select count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind in ('r', 'p') and not c.relrowsecurity
), 0::bigint, 'no hay tablas de public sin RLS');

select is((
  select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where p.prosecdef and n.nspname in ('public', 'private')
    and has_function_privilege('authenticated', p.oid, 'EXECUTE')
    and p.prosrc ~* '\m(insert|update|delete)\M'
    and p.prosrc !~ 'private\.assert_(not_oauth|connector_edit)\(\)'
), 0::bigint, 'toda función security definer que escribe rechaza tokens OAuth o pide el permiso de edición');

select is((
  select count(*) from pg_policies where schemaname = 'storage' and cmd in ('INSERT', 'UPDATE', 'DELETE', 'ALL')
    and coalesce(qual, '') || coalesce(with_check, '') !~* 'not .*is_oauth\(\)'
), 0::bigint, 'toda política de escritura de Storage deja afuera a los tokens OAuth');

insert into auth.users (id, instance_id, aud, role, email) values
  ('29292929-2929-4929-8929-292929292929', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'mcp@test.local');

-- La app (sin client_id) escribe como siempre.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"29292929-2929-4929-8929-292929292929","role":"authenticated"}', true);
select is(private.is_oauth(), false, 'un token de la app no es OAuth');
select is(public.record_body_measurements(jsonb_build_array(jsonb_build_object(
  'id', '29000000-0000-4000-8000-000000000001', 'metric', 'weight_kg', 'value', 80, 'measured_at', '2026-12-20T12:00:00Z', 'time_zone', 'UTC'))),
  1, 'la app registra un peso por RPC');
select lives_ok($$ insert into public.body_measurements (id, metric, value, measured_at, time_zone, local_date)
  values ('29000000-0000-4000-8000-000000000002', 'waist_cm', 90, '2026-12-20T12:00:00Z', 'UTC', '2026-12-20') $$, 'la app inserta directo');
select lives_ok($$ select public.create_invite('friend') $$, 'la app usa una función security definer que escribe');

-- El mismo usuario con un token OAuth (client_id): lee, pero no escribe nada.
select set_config('request.jwt.claims', '{"sub":"29292929-2929-4929-8929-292929292929","role":"authenticated","client_id":"c1a1d3e0-0000-4000-8000-000000000001"}', true);
select is(private.is_oauth(), true, 'un token con client_id es OAuth');
select is((select count(*) from public.body_measurements where deleted_at is null), 2::bigint, 'con OAuth lee sus datos');
select throws_ok($$ insert into public.body_measurements (id, metric, value, measured_at, time_zone, local_date)
  values ('29000000-0000-4000-8000-000000000003', 'weight_kg', 81, '2026-12-21T12:00:00Z', 'UTC', '2026-12-21') $$,
  '42501', null, 'con OAuth no inserta');
select throws_ok($$ select public.record_body_measurements(jsonb_build_array(jsonb_build_object(
  'id', '29000000-0000-4000-8000-000000000004', 'metric', 'weight_kg', 'value', 82, 'measured_at', '2026-12-22T12:00:00Z', 'time_zone', 'UTC'))) $$,
  '42501', null, 'con OAuth no escribe por RPC');
update public.body_measurements set value = 99 where id = '29000000-0000-4000-8000-000000000001';
delete from public.body_measurements where id = '29000000-0000-4000-8000-000000000002';
select throws_ok($$ select public.create_invite('friend') $$, '42501', null, 'con OAuth no usa funciones security definer que escriben');

-- Lo que intentó cambiar con OAuth sigue igual.
select set_config('request.jwt.claims', '{"sub":"29292929-2929-4929-8929-292929292929","role":"authenticated"}', true);
select is((select value from public.body_measurements where id = '29000000-0000-4000-8000-000000000001'), 80::numeric, 'el update con OAuth no cambió nada');
select is((select count(*) from public.body_measurements where id = '29000000-0000-4000-8000-000000000002'), 1::bigint, 'el delete con OAuth no borró nada');
select lives_ok($$ update public.body_measurements set value = 79 where id = '29000000-0000-4000-8000-000000000001' $$, 'la app sigue actualizando');

select * from finish();
rollback;
