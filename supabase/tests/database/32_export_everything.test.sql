-- La exportación trae todas las tablas con datos de la persona, y solo los suyos.
begin;
create extension if not exists pgtap with schema extensions;
select plan(7);

-- Guarda para el futuro: una tabla nueva de public es de catálogo (va en esta lista) o se exporta.
select is((
  select coalesce(string_agg(c.relname, ', ' order by c.relname), '')
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind in ('r', 'p')
    and not exists (select 1 from pg_attribute a where a.attrelid = c.oid and a.attname = 'user_id' and not a.attisdropped)
    and c.relname not in (
      'entitlements', 'equipment_types', 'muscle_groups', 'off_products', 'safety_cells', 'safety_meta', 'safety_partidos', -- catálogos
      'profiles', 'exercises', 'exercise_muscles', 'exercise_equipment', 'foods', 'food_portions', 'people_links', 'people_invites', 'households') -- escritas en la función
), '', 'toda tabla sin user_id es de catálogo o está escrita en export_my_data');

insert into auth.users (id, instance_id, aud, role, email) values
  ('32323232-3232-4232-8232-323232323230', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'exp-a@test.local'),
  ('32323232-3232-4232-8232-323232323231', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'exp-b@test.local');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"32323232-3232-4232-8232-323232323231","role":"authenticated"}', true);
insert into public.water_logs (local_date, ml) values ('2026-12-30', 999);
select set_config('request.jwt.claims', '{"sub":"32323232-3232-4232-8232-323232323230","role":"authenticated"}', true);
insert into public.water_logs (local_date, ml) values ('2026-12-30', 250);
insert into public.pantry_items (name) values ('Arroz');
create temp table e as select public.export_my_data() as d;

select is((select d ->> 'format' from e), 'vida-export/4', 'versión del formato');
select ok((select d ?& array['water_logs', 'food_preferences', 'meal_plans', 'meal_plan_items', 'meal_events', 'pantry_items',
  'shopping_lists', 'shopping_items', 'bike_routes', 'feedback_reports', 'people_links', 'households', 'year_goals', 'workout_sets'] from e),
  'incluye las tablas que faltaban');
select is((select d #>> '{water_logs,0,ml}' from e), '250', 'trae lo suyo');
select is((select jsonb_array_length(d -> 'water_logs') from e), 1, 'y nada de otra persona');
select is((select d #>> '{pantry_items,0,name}' from e), 'Arroz', 'la despensa sale');
reset role;
set local role anon;
select throws_ok($$ select public.export_my_data() $$, '42501', null, 'sin sesión no se exporta');

select * from finish();
rollback;
