-- Límite de peticiones, administración sin aplicaciones conectadas y sesiones que caducan.
begin;
create extension if not exists pgtap with schema extensions;
select plan(17);

insert into auth.users (id, instance_id, aud, role, email) values
  ('35353535-3535-4535-8535-353535353535', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'seg@test.local');
insert into private.admins (user_id) values ('35353535-3535-4535-8535-353535353535');

-- ── Límite ──────────────────────────────────────────────────────────────────
select is(public.take_rate_limit('{u:1,ip:1}', '{2,3}', '{60,60}'), 0, 'primer pedido');
select is(public.take_rate_limit('{u:1,ip:1}', '{2,3}', '{60,60}'), 0, 'segundo pedido');
select cmp_ok(public.take_rate_limit('{u:1,ip:1}', '{2,3}', '{60,60}'), '>', 0, 'el tercero pasa el límite de la persona');
select cmp_ok(public.take_rate_limit('{u:2,ip:1}', '{2,3}', '{60,60}'), '>', 0, 'otra cuenta desde la misma IP choca con el límite de la IP');
select is(public.take_rate_limit('{u:3,ip:3}', '{2,3}', '{60,60}'), 0, 'otra persona en otra IP sigue');
update private.rate_limits set window_start = now() - interval '61 seconds' where key in ('u:1', 'ip:1');
select is(public.take_rate_limit('{u:1,ip:1}', '{2,3}', '{60,60}'), 0, 'pasada la ventana vuelve a dejar');
select throws_ok($$ select public.take_rate_limit('{a,b}', '{1}', '{60,60}') $$, 'VD005', null, 'pide un límite por clave');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"35353535-3535-4535-8535-353535353535","role":"authenticated"}', true);
select throws_ok($$ select public.take_rate_limit('{u:1}', '{99}', '{60}') $$, '42501', null, 'una persona no toca los límites');
select throws_ok($$ select * from private.rate_limits $$, '42501', null, 'ni los lee');
select throws_ok($$ select private.expire_sessions() $$, '42501', null, 'ni cierra sesiones ajenas');

-- ── Administración ──────────────────────────────────────────────────────────
select ok(public.am_i_admin(), 'en la app es administrador');
select set_config('request.jwt.claims', '{"sub":"35353535-3535-4535-8535-353535353535","role":"authenticated","client_id":"c1a1d3e0-0000-4000-8000-000000000001"}', true);
select ok(not public.am_i_admin(), 'con el token de una aplicación conectada no');
select throws_ok($$ select * from public.admin_users() $$, '42501', null, 'la aplicación conectada no lista cuentas');
select throws_ok($$ select * from public.admin_reports() $$, '42501', null, 'ni lee los reportes de todos');
reset role;

-- ── Sesiones ────────────────────────────────────────────────────────────────
insert into auth.sessions (id, user_id, created_at, updated_at, refreshed_at) values
  ('35000000-0000-4000-8000-000000000001', '35353535-3535-4535-8535-353535353535', now() - interval '90 days', now() - interval '61 days', (now() - interval '61 days') at time zone 'utc'),
  ('35000000-0000-4000-8000-000000000002', '35353535-3535-4535-8535-353535353535', now() - interval '90 days', now() - interval '61 days', (now() - interval '2 days') at time zone 'utc');
select private.expire_sessions();
select is((select array_agg(id::text) from auth.sessions where user_id = '35353535-3535-4535-8535-353535353535'),
  array['35000000-0000-4000-8000-000000000002'], 'cierra solo la que nadie usó en 60 días');
select is((select count(*) from cron.job where jobname = 'kova-expire-sessions' and active), 1::bigint, 'corre todos los días');
select ok(not has_function_privilege('anon', 'public.take_rate_limit(text[],integer[],integer[])', 'execute'), 'anon tampoco');

select * from finish();
rollback;
