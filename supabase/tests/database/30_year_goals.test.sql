-- Metas del año: qué día cuenta en cada tipo, cambios desde el lunes, cierre y aislamiento.
begin;
create extension if not exists pgtap with schema extensions;
select plan(24);

insert into auth.users (id, instance_id, aud, role, email) values
  ('30303030-3030-4030-8030-303030303030', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'metas-a@test.local'),
  ('30303030-3030-4030-8030-303030303031', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'metas-b@test.local');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"30303030-3030-4030-8030-303030303030","role":"authenticated"}', true);

-- 2027-01-04 es lunes.
select lives_ok($$ select public.save_year_goal('a0000000-0000-4000-8000-000000000001', 2027::smallint, 'workouts', 'Entrenar', '2027-01-04', '2027-01-04', 3::smallint, '2026-12-27') $$, 'meta de entrenos');
select lives_ok($$ select public.save_year_goal('a0000000-0000-4000-8000-000000000002', 2027::smallint, 'steps', 'Caminar', '2027-01-04', '2027-01-04', 5::smallint, '2026-12-27', p_target_value => 8000) $$, 'meta de pasos');
select lives_ok($$ select public.save_year_goal('a0000000-0000-4000-8000-000000000003', 2027::smallint, 'protein', 'Proteína', '2027-01-04', '2027-01-04', 5::smallint, '2026-12-27') $$, 'meta de proteína');
select lives_ok($$ select public.save_year_goal('a0000000-0000-4000-8000-000000000004', 2027::smallint, 'waist', 'Cintura', '2027-01-04', '2027-01-04', 1::smallint, '2026-12-27', p_start_value => 92, p_goal_value => 86) $$, 'meta de cintura');
select lives_ok($$ select public.save_year_goal('a0000000-0000-4000-8000-000000000005', 2027::smallint, 'habit', 'Leer', '2027-01-04', '2027-01-04', 4::smallint, '2026-12-27', p_icon => 'book-open', p_habit_id => 'b0000000-0000-4000-8000-000000000005', p_reward => 'Un libro', p_reward_weeks => 4::smallint) $$, 'meta manual');
select results_eq($$ select h.start_date, s.frequency::text, s.times_per_week from public.habits h join public.habit_schedules s on s.habit_id = h.id where h.id = 'b0000000-0000-4000-8000-000000000005' $$,
  $$ values ('2026-12-27'::date, 'weekly', 4::smallint) $$, 'la meta manual crea su hábito semanal, que se marca desde hoy');
select lives_ok($$ select public.save_year_goal('a0000000-0000-4000-8000-000000000001', 2027::smallint, 'workouts', 'Entrenar', '2027-01-04', '2027-01-04', 3::smallint, '2026-12-27') $$, 'reintentar el alta no duplica');
select is((select count(*) from public.year_goal_targets where goal_id = 'a0000000-0000-4000-8000-000000000001'), 1::bigint, 'sigue con un solo objetivo');
select throws_ok($$ select public.save_year_goal('a0000000-0000-4000-8000-000000000009', 2027::smallint, 'steps', 'Otra', '2027-01-04', '2027-01-04', 5::smallint, '2026-12-27', p_target_value => 9000) $$, '23505', null, 'una sola meta activa de cada tipo automático');
select throws_ok($$ select public.save_year_goal('a0000000-0000-4000-8000-000000000010', 2027::smallint, 'habit', 'Martes', '2027-01-05', '2027-01-05', 5::smallint, '2026-12-27', p_habit_id => 'b0000000-0000-4000-8000-000000000010') $$, '23514', null, 'las metas empiezan un lunes');

-- Datos de la primera semana.
insert into public.health_observations (metric, value, start_at, end_at, time_zone, local_date, source, source_app, external_id, details) values
  ('steps', 8000, '2027-01-04T12:00Z', '2027-01-04T13:00Z', 'UTC', '2027-01-04', 'health_connect', 'reloj', 's1', '{}'),
  ('steps', 7000, '2027-01-04T12:00Z', '2027-01-04T13:00Z', 'UTC', '2027-01-04', 'health_connect', 'celu', 's2', '{}'),
  ('steps', 7999, '2027-01-05T12:00Z', '2027-01-05T13:00Z', 'UTC', '2027-01-05', 'health_connect', 'reloj', 's3', '{}'),
  ('steps', 9000, '2027-01-12T12:00Z', '2027-01-12T13:00Z', 'UTC', '2027-01-12', 'health_connect', 'reloj', 's4', '{}'),
  ('exercise_session', 40, '2027-01-04T18:00Z', '2027-01-04T18:40Z', 'UTC', '2027-01-04', 'health_connect', 'reloj', 'w1', '{}'),
  ('exercise_session', 30, '2027-01-04T20:00Z', '2027-01-04T20:30Z', 'UTC', '2027-01-04', 'health_connect', 'reloj', 'w2', '{}'),
  ('exercise_session', 30, '2027-01-06T20:00Z', '2027-01-06T20:30Z', 'UTC', '2027-01-06', 'health_connect', 'reloj', 'w3', '{"auto": true}');
insert into public.habit_logs (habit_id, local_date) values ('b0000000-0000-4000-8000-000000000005', '2027-01-04'), ('b0000000-0000-4000-8000-000000000005', '2027-01-04');
insert into public.body_measurements (metric, value, measured_at, time_zone, local_date) values ('waist_cm', 91.5, '2027-01-07T10:00Z', 'UTC', '2027-01-07');
insert into public.nutrition_goals (effective_from, kcal, protein_g, carbs_g, fat_g) values ('2026-12-01', 2500, 150, 250, 80);

select lives_ok($$ select public.log_food('c0000000-0000-4000-8000-000000000001', '2027-01-04', 'lunch', 1, p_name => 'Justo', p_kcal => 900, p_protein_g => 135, p_carbs_g => 50, p_fat_g => 10),
  public.log_food('c0000000-0000-4000-8000-000000000002', '2027-01-05', 'lunch', 1, p_name => 'Casi', p_kcal => 900, p_protein_g => 134, p_carbs_g => 50, p_fat_g => 10) $$, 'comidas');

create function pg_temp.ok_days(p_goal uuid) returns text language sql as $$
  select coalesce(string_agg(e->>'d', ',' order by e->>'d'), '') from public.year_goal_days(2027::smallint, '2026-12-28', '2027-01-31') x, jsonb_array_elements(x.days) e
  where x.goal_id = p_goal and (e->>'ok')::boolean $$;
select is(pg_temp.ok_days('a0000000-0000-4000-8000-000000000002'), '2027-01-04,2027-01-12', 'pasos: llega con la fuente mayor, sin sumar celular y reloj');
select is(pg_temp.ok_days('a0000000-0000-4000-8000-000000000001'), '2027-01-04', 'dos entrenos en un día son un día; un trayecto automático no cuenta');
select is(pg_temp.ok_days('a0000000-0000-4000-8000-000000000005'), '2027-01-04', 'marcar dos veces es un día');
select is(pg_temp.ok_days('a0000000-0000-4000-8000-000000000004'), '2027-01-07', 'cintura: cuenta medirse');

select is(pg_temp.ok_days('a0000000-0000-4000-8000-000000000003'), '2027-01-04', 'proteína: 90 % de 150 g cuenta, 134 g no');

-- Más pasos desde el lunes 11: la semana cerrada no cambia y el 12 (9000) ya no alcanza.
select lives_ok($$ select public.save_year_goal('a0000000-0000-4000-8000-000000000002', 2027::smallint, 'steps', 'Caminar más', '2027-01-04', '2027-01-11', 5::smallint, '2027-01-06', p_target_value => 10000) $$, 'cambia el objetivo desde el lunes');
select is(pg_temp.ok_days('a0000000-0000-4000-8000-000000000002'), '2027-01-04', 'lo cerrado se juzga con el objetivo de esa semana');

-- Quitar: la empezada termina el lunes; la que no empezó se borra. El hábito se archiva.
select is((select end_date from public.end_year_goal('a0000000-0000-4000-8000-000000000005', '2027-01-11')), '2027-01-11'::date, 'quitar una meta rige desde el lunes');
select isnt((select archived_at from public.habits where id = 'b0000000-0000-4000-8000-000000000005'), null, 'su hábito se archiva');
select isnt((select deleted_at from public.end_year_goal('a0000000-0000-4000-8000-000000000004', '2027-01-04')), null, 'si no había empezado, se borra');
select ok((select public.export_my_data() ?& array['year_goals', 'year_goal_targets']), 'la exportación incluye las metas');

-- Otra persona no ve ni toca nada.
select set_config('request.jwt.claims', '{"sub":"30303030-3030-4030-8030-303030303031","role":"authenticated"}', true);
select is((select count(*) from public.year_goals) + (select count(*) from public.year_goal_targets) + (select count(*) from public.year_goal_days(2027::smallint, '2027-01-04', '2027-01-31')), 0::bigint, 'B no ve las metas de A');
select throws_ok($$ select public.end_year_goal('a0000000-0000-4000-8000-000000000001', '2027-01-11') $$, 'VD404', null, 'B no cierra una meta de A');

select * from finish();
rollback;
