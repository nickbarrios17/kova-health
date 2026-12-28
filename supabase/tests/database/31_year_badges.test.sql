-- Insignias y recompensas: se ganan una vez, no se pierden y son de cada persona.
begin;
create extension if not exists pgtap with schema extensions;
select plan(19);

insert into auth.users (id, instance_id, aud, role, email) values
  ('31313131-3131-4131-8131-313131313130', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'insignias-a@test.local'),
  ('31313131-3131-4131-8131-313131313131', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'insignias-b@test.local');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"31313131-3131-4131-8131-313131313130","role":"authenticated"}', true);

create function pg_temp.save(p_reward text, p_weeks int, p_today date) returns public.year_goals language sql as $$
  select public.save_year_goal('a1000000-0000-4000-8000-000000000001', 2027::smallint, 'habit', 'Leer', '2027-01-04', '2027-01-04', 4::smallint, p_today,
    p_habit_id => 'b1000000-0000-4000-8000-000000000001', p_reward => p_reward, p_reward_weeks => p_weeks::smallint) $$;
create function pg_temp.goal() returns public.year_goals language sql as $$
  select * from public.year_goals where id = 'a1000000-0000-4000-8000-000000000001' $$;

select is((pg_temp.save('Un libro', 4, '2026-12-27')).reward_since, '2026-12-27'::date, 'la recompensa se gana desde que se escribe');
select lives_ok($$ select public.award_year_goals(2027::smallint, '[{"badge":"w1","on":"2027-01-10"}]', '{}') $$, 'gana una insignia');
update public.year_badges set seen_at = now() where badge = 'w1';
select lives_ok($$ select public.award_year_goals(2027::smallint, '[{"badge":"w1","on":"2027-03-01"},{"badge":"m1","on":"2027-01-31"}]', '{}') $$, 'otro teléfono la gana otra vez');
select results_eq($$ select badge, earned_on, seen_at is not null from public.year_badges order by badge desc $$,
  $$ values ('w1', '2027-01-10'::date, true), ('m1', '2027-01-31'::date, false) $$, 'queda una sola, con su fecha y sin volver a avisar');

select is((pg_temp.save('Un libro nuevo', 4, '2027-01-20')).reward_since, '2027-01-20'::date, 'otra recompensa empieza de nuevo');
select is((pg_temp.save('Un libro nuevo', 4, '2027-01-25')).reward_since, '2027-01-20'::date, 'guardar sin cambiarla no la reinicia');
select throws_ok($$ update public.year_goals set reward_claimed_at = now() where id = 'a1000000-0000-4000-8000-000000000001' $$, '23514', null, 'no se usa una recompensa sin ganarla');
select lives_ok($$ select public.award_year_goals(2027::smallint, '[]', '{a1000000-0000-4000-8000-000000000001}') $$, 'gana la recompensa');
select isnt((pg_temp.goal()).reward_unlocked_at, null, 'queda desbloqueada');
select is((pg_temp.save('Otra cosa', 12, '2027-02-10')).reward, 'Un libro nuevo', 'ganada y sin usar, no se cambia');
update public.year_goals set reward_claimed_at = now() where id = 'a1000000-0000-4000-8000-000000000001';
select isnt((pg_temp.save('Un libro nuevo', 4, '2027-02-11')).reward_claimed_at, null, 'editar otra cosa no la reinicia');
select is((pg_temp.save('Auriculares', 8, '2027-02-12')).reward_unlocked_at, null, 'después de usarla se puede poner otra');

insert into public.health_observations (metric, value, start_at, end_at, time_zone, local_date, source, source_app, external_id, details) values
  ('exercise_session', 40, '2027-01-04T18:00Z', '2027-01-04T18:40Z', 'UTC', '2027-01-04', 'health_connect', 'reloj', 'bw1', '{}'),
  ('exercise_session', 30, '2027-01-04T20:00Z', '2027-01-04T20:30Z', 'UTC', '2027-01-04', 'health_connect', 'reloj', 'bw2', '{}'),
  ('exercise_session', 30, '2027-01-06T20:00Z', '2027-01-06T20:30Z', 'UTC', '2027-01-06', 'health_connect', 'reloj', 'bw3', '{"auto": true}');
select is(public.year_workout_count('2027-01-04', '2027-12-31'), 2, 'cuenta sesiones, sin los trayectos automáticos');
select is(public.year_workout_count('2027-01-04', '2027-03-31'), (select sum(workouts_completed)::int from public.daily_summaries('2027-01-04', '2027-03-31')), 'la misma cuenta que el resumen diario');
select ok(public.export_my_data() ? 'year_badges', 'la exportación incluye las insignias');

select set_config('request.jwt.claims', '{"sub":"31313131-3131-4131-8131-313131313130","role":"authenticated","client_id":"c1a1d3e0-0000-4000-8000-000000000001"}', true);
select throws_ok($$ select public.award_year_goals(2027::smallint, '[{"badge":"p1","on":"2027-01-10"}]', '{}') $$, '42501', null, 'una aplicación conectada no da insignias');

select set_config('request.jwt.claims', '{"sub":"31313131-3131-4131-8131-313131313131","role":"authenticated"}', true);
select is((select count(*) from public.year_badges), 0::bigint, 'B no ve las insignias de A');
select lives_ok($$ select public.award_year_goals(2027::smallint, '[{"badge":"w1","on":"2027-01-10"}]', '{a1000000-0000-4000-8000-000000000001}') $$, 'B gana la suya');
select set_config('request.jwt.claims', '{"sub":"31313131-3131-4131-8131-313131313130","role":"authenticated"}', true);
select is((pg_temp.goal()).reward_unlocked_at, null, 'B no desbloquea la recompensa de A');

select * from finish();
rollback;
