-- Conector como entrenador: solo con permiso, solo lo propio, con registro y deshacer.
begin;
create extension if not exists pgtap with schema extensions;
select plan(32);

insert into auth.users (id, instance_id, aud, role, email) values
  ('33333333-3333-4333-8333-333333333330', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'cc-a@test.local'),
  ('33333333-3333-4333-8333-333333333331', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'cc-b@test.local');
create function pg_temp.login(who text, oauth boolean) returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_strip_nulls(jsonb_build_object('sub', '33333333-3333-4333-8333-33333333333' || who, 'role', 'authenticated',
    'client_id', case when oauth then 'c1a1d3e0-0000-4000-8000-000000000001' end))::text, true) $$;
create temp table ex as select id, slug from public.exercises where owner_id is null and slug in ('press-banca', 'prensa');
create temp table ch (k text, id uuid);
grant select on ex to authenticated; grant select, insert on ch to authenticated;

set local role authenticated;
select pg_temp.login('0', false);
select public.log_food('33000000-0000-4000-8000-000000000001', current_date, 'lunch', 1, p_name => 'Milanesa', p_kcal => 900, p_protein_g => 40, p_carbs_g => 50, p_fat_g => 60, p_estimated => true);
select public.save_routine('33000000-0000-4000-8000-000000000002', 'Pecho', (select jsonb_agg(jsonb_build_object('exercise_id', id, 'target_sets', 3, 'target_reps_min', 8, 'target_reps_max', 10, 'notes', 'lento')) from ex where slug = 'press-banca'), '{1,4}', 'mi nota');
select public.start_session('33000000-0000-4000-8000-000000000003', '33000000-0000-4000-8000-000000000002');
select public.record_set('33000000-0000-4000-8000-000000000004', (select id from public.workout_session_exercises where session_id = '33000000-0000-4000-8000-000000000003'), 0::smallint, 600, 8::smallint);

-- Sin permiso, el conector no cambia nada ni se lo puede dar solo.
select pg_temp.login('0', true);
select throws_ok($$ select public.connector_edit_meal_item('33000000-0000-4000-8000-000000000001', '{"kcal": 600}') $$, '42501', 'CONNECTOR_READ_ONLY', 'sin permiso no edita');
select throws_ok($$ insert into public.connector_settings (can_edit) values (true) $$, '42501', null, 'el conector no se da permiso');
select pg_temp.login('0', false);
select lives_ok($$ insert into public.connector_settings (can_edit) values (true) $$, 'la persona lo prende en la app');
select pg_temp.login('0', true);
update public.connector_settings set can_edit = false;
select is((select can_edit from public.connector_settings), true, 'el conector no toca el permiso');

-- Las tablas siguen cerradas aunque haya permiso.
update public.meal_items set deleted_at = now();
select is((select count(*) from public.meal_items where deleted_at is null), 1::bigint, 'por fuera de las funciones no escribe');
select throws_ok($$ insert into public.water_logs (local_date, ml) values (current_date, 250) $$, '42501', null, 'ni en otras tablas');
select throws_ok($$ insert into public.connector_changes (user_id, target, target_id, title, after) values (auth.uid(), 'set', gen_random_uuid(), 'x', '{}') $$, '42501', null, 'ni inventa registros');

-- Comidas.
insert into ch select 'kcal', (public.connector_edit_meal_item('33000000-0000-4000-8000-000000000001', '{"kcal": 600, "fat_g": 30}', false, 'Era al horno')).id;
select is((select row(kcal, protein_g, fat_g, data_source)::text from public.meal_items where id = '33000000-0000-4000-8000-000000000001'), '(600.0,40.00,30.00,user)', 'corrige calorías y grasa, el resto queda');
select is((select row(title, reason, (before ->> 'kcal')::numeric, (after ->> 'kcal')::numeric)::text from public.connector_changes), '("Milanesa: 900 → 600 kcal","Era al horno",900.0,600.0)', 'queda registrado con el antes y el después');
insert into ch select 'qty', (public.connector_edit_meal_item('33000000-0000-4000-8000-000000000001', '{"quantity": 0.5}')).id;
select is((select row(quantity, kcal, protein_g, data_source)::text from public.meal_items where id = '33000000-0000-4000-8000-000000000001'), '(0.50,300.0,20.00,user)', 'cambiar la cantidad escala los valores');
select throws_ok($$ select public.connector_undo((select id from ch where k = 'kcal')) $$, 'VD002', 'CHANGED_SINCE', 'no deshace por encima de un cambio posterior');
select lives_ok($$ select public.connector_undo((select id from ch where k = 'qty')) $$, 'deshace el último');
select lives_ok($$ select public.connector_undo((select id from ch where k = 'kcal')) $$, 'y después el anterior');
select is((select row(quantity, kcal, fat_g, data_source)::text from public.meal_items where id = '33000000-0000-4000-8000-000000000001'), '(1.00,900.0,60.00,estimated)', 'queda como al principio');
select throws_ok($$ select public.connector_edit_meal_item('33000000-0000-4000-8000-000000000001', '{"color": 1}') $$, 'VD005', null, 'un cambio vacío no pasa');
select throws_ok($$ select public.connector_edit_meal_item('33000000-0000-4000-8000-000000000001', '{"quantity": -1}') $$, 'VD005', null, 'ni una cantidad negativa');
insert into ch select 'add', (public.connector_add_meal_item(current_date, 'dinner', 'Sopa', 200, 8, 30, 5)).id;
select is((select kcal from public.meal_items where name = 'Sopa' and deleted_at is null), 200.0, 'agrega una comida');
select public.connector_undo((select id from ch where k = 'add'));
select is((select count(*) from public.meal_items where name = 'Sopa' and deleted_at is null), 0::bigint, 'deshacer un agregado lo quita');
insert into ch select 'del', (public.connector_remove_meal_item('33000000-0000-4000-8000-000000000001')).id;
select is((select count(*) from public.meal_items where deleted_at is null), 0::bigint, 'quita una comida');
select public.connector_undo((select id from ch where k = 'del'));
select is((select kcal from public.meal_items where deleted_at is null), 900.0, 'y la devuelve');

-- Series.
insert into ch select 'set', (public.connector_edit_set('33000000-0000-4000-8000-000000000004', '{"weight_kg": 60}')).id;
select is((select row(weight_kg, reps)::text from public.workout_sets), '(60.00,8)', 'corrige el peso de una serie');
select is((select title from public.connector_changes where id = (select id from ch where k = 'set')), 'Press de banca: 600 kg × 8 → 60 kg × 8', 'el registro dice qué cambió');
select public.connector_undo((select id from ch where k = 'set'));
select is((select weight_kg from public.workout_sets), 600.00, 'y lo deshace');

-- Rutinas.
select throws_ok($$ select public.connector_save_routine('33000000-0000-4000-8000-000000000002', 99, 'Pecho', (select jsonb_agg(jsonb_build_object('exercise_id', id, 'target_sets', 4)) from ex)) $$,
  'VD002', 'VERSION_CONFLICT', 'no pisa una rutina que cambió');
insert into ch select 'rut', (public.connector_save_routine('33000000-0000-4000-8000-000000000002', (select version from public.routines), 'Pecho y piernas',
  (select jsonb_agg(jsonb_build_object('exercise_id', id, 'target_sets', 4) order by slug desc) from ex), '{2}', 'nueva')).id;
select is((select count(*) from public.routine_exercises), 2::bigint, 'cambia los ejercicios');
select public.connector_undo((select id from ch where k = 'rut'));
select is((select r.name || '|' || r.notes || '|' || r.schedule_days::text || '|' || string_agg(x.target_sets || x.notes, ',') from public.routines r join public.routine_exercises x on x.routine_id = r.id group by r.id),
  'Pecho|mi nota|{1,4}|3lento', 'deshacer devuelve nombre, nota, días y ejercicios');
select throws_ok($$ select public.connector_save_routine(gen_random_uuid(), null, 'X', '[{"exercise_id":"00000000-0000-4000-8000-00000000dead","target_sets":3}]') $$, 'VD404', null, 'un ejercicio que no existe no entra');

-- Otra persona no toca nada, ni con permiso.
select pg_temp.login('1', false);
insert into public.connector_settings (can_edit) values (true);
select pg_temp.login('1', true);
select throws_ok($$ select public.connector_edit_meal_item('33000000-0000-4000-8000-000000000001', '{"kcal": 1}') $$, 'VD404', null, 'B no edita comidas de A');
select throws_ok($$ select public.connector_edit_set('33000000-0000-4000-8000-000000000004', '{"reps": 1}') $$, 'VD404', null, 'ni series');
select throws_ok($$ select public.connector_save_routine('33000000-0000-4000-8000-000000000002', 1, 'X', (select jsonb_agg(jsonb_build_object('exercise_id', id, 'target_sets', 4)) from ex)) $$, 'VD404', null, 'ni rutinas');
select throws_ok($$ select public.connector_undo((select id from ch where k = 'rut')) $$, 'VD404', null, 'ni deshace cambios ajenos');
select is((select count(*) from public.connector_changes), 0::bigint, 'ni ve el registro de A');

select * from finish();
rollback;
