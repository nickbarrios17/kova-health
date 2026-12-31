-- Conector MCP como entrenador (docs/mcp.md): Claude puede corregir comidas, rutinas y series.
--
-- Las tablas siguen cerradas para los tokens OAuth (políticas oauth_no_*). Lo único que se abre son
-- las funciones connector_* de este archivo, y solo si la persona prendió «Dejar que Claude edite»
-- en la app (connector_settings; el conector no lo puede prender). Cada cambio queda en
-- connector_changes con el antes y el después, y se deshace con connector_undo.

create table public.connector_settings (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  can_edit boolean not null default false,
  updated_at timestamptz not null default now()
);
create trigger connector_settings_updated_at before update on public.connector_settings
  for each row execute function private.set_updated_at();
create trigger connector_settings_owner_immutable before update on public.connector_settings
  for each row execute function private.prevent_owner_change('user_id');

create table public.connector_changes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  target text not null check (target in ('meal_item', 'routine', 'set')),
  target_id uuid not null,
  title text not null check (char_length(title) <= 160),
  reason text check (reason is null or char_length(reason) <= 300),
  before jsonb, -- null: el cambio lo creó
  after jsonb not null,
  created_at timestamptz not null default clock_timestamp(),
  undone_at timestamptz
);
create index connector_changes_user_idx on public.connector_changes (user_id, created_at desc);

alter table public.connector_settings enable row level security;
alter table public.connector_changes enable row level security;
create policy connector_settings_select_own on public.connector_settings for select to authenticated using (user_id = (select auth.uid()));
create policy connector_settings_insert_own on public.connector_settings for insert to authenticated with check (user_id = (select auth.uid()));
create policy connector_settings_update_own on public.connector_settings for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy connector_changes_select_own on public.connector_changes for select to authenticated using (user_id = (select auth.uid()));
revoke all on public.connector_settings, public.connector_changes from anon, authenticated;
grant select, insert on public.connector_settings to authenticated;
grant update (can_edit, updated_at) on public.connector_settings to authenticated;
grant select on public.connector_changes to authenticated; -- solo escriben las funciones de abajo

do $$
declare t text;
begin
  foreach t in array array['connector_settings', 'connector_changes'] loop
    execute format('create policy oauth_no_insert on public.%I as restrictive for insert to authenticated with check (not (select private.is_oauth()))', t);
    execute format('create policy oauth_no_update on public.%I as restrictive for update to authenticated using (not (select private.is_oauth())) with check (not (select private.is_oauth()))', t);
    execute format('create policy oauth_no_delete on public.%I as restrictive for delete to authenticated using (not (select private.is_oauth()))', t);
  end loop;
end $$;

-- ── Ayudas internas (sin permiso de ejecución para nadie) ───────────────────

-- Quién llama, si puede editar. Una app conectada necesita el permiso prendido.
create function private.assert_connector_edit() returns uuid
language plpgsql stable security definer set search_path = '' as $$
declare uid uuid := (select auth.uid());
begin
  if uid is null then raise exception 'NOT_FOUND' using errcode = 'VD404'; end if;
  if private.is_oauth() and not exists (select 1 from public.connector_settings s where s.user_id = uid and s.can_edit) then
    raise exception 'CONNECTOR_READ_ONLY' using errcode = '42501', detail = 'connector edits are off';
  end if;
  return uid;
end $$;

-- Cómo está algo ahora (solo si es de p_uid); null si no existe.
create function private.connector_snapshot(p_uid uuid, p_target text, p_id uuid) returns jsonb
language sql stable set search_path = '' as $$
  select case p_target
    when 'meal_item' then (
      select jsonb_build_object('name', i.name, 'quantity', i.quantity, 'unit', i.unit, 'kcal', i.kcal, 'protein_g', i.protein_g,
        'carbs_g', i.carbs_g, 'fat_g', i.fat_g, 'fiber_g', i.fiber_g, 'data_source', i.data_source,
        'local_date', m.local_date, 'slot', m.slot, 'deleted', i.deleted_at is not null)
      from public.meal_items i join public.meals m on m.id = i.meal_id where i.id = p_id and i.user_id = p_uid)
    when 'set' then (
      select jsonb_build_object('weight_kg', s.weight_kg, 'reps', s.reps, 'duration_s', s.duration_s, 'rpe', s.rpe, 'deleted', s.deleted_at is not null)
      from public.workout_sets s where s.id = p_id and s.user_id = p_uid)
    when 'routine' then (
      select jsonb_build_object('name', r.name, 'notes', r.notes, 'schedule_days', to_jsonb(r.schedule_days), 'deleted', r.deleted_at is not null,
        'items', (select coalesce(jsonb_agg(jsonb_build_object('exercise_id', x.exercise_id, 'target_sets', x.target_sets,
          'target_reps_min', x.target_reps_min, 'target_reps_max', x.target_reps_max, 'target_duration_s', x.target_duration_s,
          'target_rest_s', x.target_rest_s, 'target_load_kg', x.target_load_kg, 'notes', x.notes) order by x.position), '[]'::jsonb)
          from public.routine_exercises x where x.routine_id = r.id))
      from public.routines r where r.id = p_id and r.user_id = p_uid)
  end
$$;

create function private.connector_log(p_uid uuid, p_target text, p_id uuid, p_title text, p_reason text, p_before jsonb) returns public.connector_changes
language plpgsql set search_path = '' as $$
declare c public.connector_changes;
begin
  -- Tope contra un bucle; deshacer no cuenta.
  if (select count(*) from public.connector_changes x where x.user_id = p_uid and x.created_at > now() - interval '1 day') >= 300 then
    raise exception 'RATE_LIMITED' using errcode = 'VD429';
  end if;
  insert into public.connector_changes (user_id, target, target_id, title, reason, before, after)
  values (p_uid, p_target, p_id, left(p_title, 160), left(nullif(btrim(coalesce(p_reason, '')), ''), 300), p_before,
          private.connector_snapshot(p_uid, p_target, p_id))
  returning * into c;
  return c;
end $$;

create function private.connector_write_items(p_uid uuid, p_routine uuid, p_items jsonb) returns void
language plpgsql set search_path = '' as $$
begin
  delete from public.routine_exercises where routine_id = p_routine and user_id = p_uid;
  insert into public.routine_exercises (
    routine_id, user_id, exercise_id, position, target_sets, target_reps_min, target_reps_max,
    target_duration_s, target_rest_s, target_load_kg, notes)
  select p_routine, p_uid, i.exercise_id, (o.ord - 1)::smallint, i.target_sets, i.target_reps_min, i.target_reps_max,
         i.target_duration_s, i.target_rest_s, i.target_load_kg, i.notes
  from jsonb_array_elements(p_items) with ordinality as o(item, ord)
  cross join lateral jsonb_to_record(o.item) as i(
    exercise_id uuid, target_sets smallint, target_reps_min smallint, target_reps_max smallint,
    target_duration_s integer, target_rest_s smallint, target_load_kg numeric, notes text);
end $$;

revoke all on function private.connector_snapshot(uuid, text, uuid), private.connector_log(uuid, text, uuid, text, text, jsonb),
  private.connector_write_items(uuid, uuid, jsonb), private.assert_connector_edit() from public, anon, authenticated;

-- ── Cambios ─────────────────────────────────────────────────────────────────

-- Corrige una comida cargada. Si solo cambia la cantidad, los valores se escalan. p_estimated marca
-- si los números nuevos son una estimación o un dato (etiqueta, balanza).
create function private.connector_edit_meal_item(p_item uuid, p_patch jsonb, p_estimated boolean, p_reason text) returns public.connector_changes
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := private.assert_connector_edit();
  it public.meal_items;
  b jsonb;
  f numeric;
begin
  select * into it from public.meal_items where id = p_item and user_id = uid and deleted_at is null for update;
  if not found then raise exception 'NOT_FOUND' using errcode = 'VD404'; end if;
  if p_patch is null or not (p_patch ?| array['name', 'quantity', 'kcal', 'protein_g', 'carbs_g', 'fat_g']) then
    raise exception 'INVALID_INPUT' using errcode = 'VD005', detail = 'nothing to change';
  end if;
  b := private.connector_snapshot(uid, 'meal_item', p_item);
  f := coalesce((p_patch ->> 'quantity')::numeric, it.quantity) / it.quantity;
  if f <= 0 then raise exception 'INVALID_INPUT' using errcode = 'VD005', detail = 'quantity must be positive'; end if;
  update public.meal_items set
    name = coalesce(nullif(btrim(p_patch ->> 'name'), ''), name),
    quantity = coalesce((p_patch ->> 'quantity')::numeric, quantity),
    kcal = round(coalesce((p_patch ->> 'kcal')::numeric, kcal * f), 1),
    protein_g = round(coalesce((p_patch ->> 'protein_g')::numeric, protein_g * f), 2),
    carbs_g = round(coalesce((p_patch ->> 'carbs_g')::numeric, carbs_g * f), 2),
    fat_g = round(coalesce((p_patch ->> 'fat_g')::numeric, fat_g * f), 2),
    fiber_g = round(fiber_g * f, 2),
    data_source = case when p_patch ?| array['kcal', 'protein_g', 'carbs_g', 'fat_g']
      then (case when p_estimated then 'estimated' else 'user' end)::public.nutrition_source else data_source end
  where id = p_item returning * into it;
  return private.connector_log(uid, 'meal_item', p_item, it.name || ': ' || round((b ->> 'kcal')::numeric) || ' → ' || round(it.kcal) || ' kcal', p_reason, b);
end $$;

create function private.connector_add_meal_item(p_local_date date, p_slot public.meal_slot, p_name text, p_kcal numeric,
  p_protein_g numeric, p_carbs_g numeric, p_fat_g numeric, p_estimated boolean, p_reason text) returns public.connector_changes
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := private.assert_connector_edit();
  it public.meal_items;
begin
  if p_local_date not between current_date - 366 and current_date + 1 then
    raise exception 'INVALID_INPUT' using errcode = 'VD005', detail = 'date out of range';
  end if;
  it := public.log_food(p_item_id => gen_random_uuid(), p_local_date => p_local_date, p_slot => p_slot, p_quantity => 1, p_name => p_name,
    p_kcal => p_kcal, p_protein_g => p_protein_g, p_carbs_g => p_carbs_g, p_fat_g => p_fat_g, p_estimated => p_estimated);
  return private.connector_log(uid, 'meal_item', it.id, 'Agregó ' || it.name || ' · ' || round(it.kcal) || ' kcal', p_reason, null);
end $$;

create function private.connector_remove_meal_item(p_item uuid, p_reason text) returns public.connector_changes
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := private.assert_connector_edit();
  b jsonb := private.connector_snapshot(uid, 'meal_item', p_item);
begin
  update public.meal_items set deleted_at = now() where id = p_item and user_id = uid and deleted_at is null;
  if not found then raise exception 'NOT_FOUND' using errcode = 'VD404'; end if;
  return private.connector_log(uid, 'meal_item', p_item, 'Quitó ' || (b ->> 'name') || ' · ' || round((b ->> 'kcal')::numeric) || ' kcal', p_reason, b);
end $$;

-- «60 kg × 8 · RPE 8», para que el registro diga qué cambió.
create function private.connector_set_text(s jsonb) returns text
language sql immutable set search_path = '' as $$
  select coalesce(nullif(concat_ws(' · ',
    nullif(concat_ws(' × ', trim_scale((s ->> 'weight_kg')::numeric) || ' kg', s ->> 'reps'), ''),
    (s ->> 'duration_s') || ' s', 'RPE ' || trim_scale((s ->> 'rpe')::numeric)), ''), 'sin datos')
$$;
revoke all on function private.connector_set_text(jsonb) from public, anon, authenticated;

create function private.connector_edit_set(p_set uuid, p_patch jsonb, p_reason text) returns public.connector_changes
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := private.assert_connector_edit();
  b jsonb := private.connector_snapshot(uid, 'set', p_set);
  ex text;
begin
  if p_patch is null or not (p_patch ?| array['weight_kg', 'reps', 'duration_s', 'rpe']) then
    raise exception 'INVALID_INPUT' using errcode = 'VD005', detail = 'nothing to change';
  end if;
  update public.workout_sets set
    weight_kg = coalesce((p_patch ->> 'weight_kg')::numeric, weight_kg),
    reps = coalesce((p_patch ->> 'reps')::smallint, reps),
    duration_s = coalesce((p_patch ->> 'duration_s')::integer, duration_s),
    rpe = coalesce((p_patch ->> 'rpe')::numeric, rpe)
  where id = p_set and user_id = uid and deleted_at is null;
  if not found then raise exception 'NOT_FOUND' using errcode = 'VD404'; end if;
  select e.name into ex from public.workout_sets s join public.workout_session_exercises x on x.id = s.session_exercise_id
    join public.exercises e on e.id = x.exercise_id where s.id = p_set;
  return private.connector_log(uid, 'set', p_set, ex || ': ' || private.connector_set_text(b) || ' → ' || private.connector_set_text(private.connector_snapshot(uid, 'set', p_set)), p_reason, b);
end $$;

-- Crea (p_expected_version null) o reemplaza una rutina, con las mismas reglas que save_routine.
create function private.connector_save_routine(p_id uuid, p_expected_version integer, p_name text, p_items jsonb,
  p_schedule_days smallint[], p_notes text, p_title text, p_reason text) returns public.connector_changes
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := private.assert_connector_edit();
  r public.routines;
  b jsonb;
begin
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) not between 1 and 50 then
    raise exception 'INVALID_INPUT' using errcode = 'VD005', detail = 'items must be an array of 1 to 50';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_items) it
    left join public.exercises e on e.id = (it ->> 'exercise_id')::uuid
    where e.id is null or (e.owner_id is not null and e.owner_id <> uid)) then
    raise exception 'NOT_FOUND' using errcode = 'VD404', detail = 'exercise not found';
  end if;
  if p_expected_version is null then
    insert into public.routines (id, user_id, name, notes, schedule_days) values (p_id, uid, btrim(p_name), p_notes, coalesce(p_schedule_days, '{}'));
  else
    select * into r from public.routines where id = p_id and user_id = uid and deleted_at is null for update;
    if not found then raise exception 'NOT_FOUND' using errcode = 'VD404'; end if;
    if r.version <> p_expected_version then
      raise exception 'VERSION_CONFLICT' using errcode = 'VD002', detail = 'current version ' || r.version;
    end if;
    b := private.connector_snapshot(uid, 'routine', p_id);
    update public.routines set name = btrim(p_name), notes = p_notes, schedule_days = coalesce(p_schedule_days, '{}') where id = p_id;
  end if;
  perform private.connector_write_items(uid, p_id, p_items);
  return private.connector_log(uid, 'routine', p_id, coalesce(p_title, case when b is null then 'Creó la rutina ' else 'Cambió la rutina ' end || btrim(p_name)), p_reason, b);
end $$;

-- Vuelve atrás un cambio. Si después se tocó lo mismo a mano, no pisa nada: CHANGED_SINCE.
create function private.connector_undo(p_change uuid) returns public.connector_changes
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := private.assert_connector_edit();
  c public.connector_changes;
  b jsonb;
  gone timestamptz;
begin
  select * into c from public.connector_changes where id = p_change and user_id = uid for update;
  if not found then raise exception 'NOT_FOUND' using errcode = 'VD404'; end if;
  if c.undone_at is not null then return c; end if;
  if private.connector_snapshot(uid, c.target, c.target_id) is distinct from c.after then
    raise exception 'CHANGED_SINCE' using errcode = 'VD002';
  end if;
  b := coalesce(c.before, c.after || '{"deleted": true}'::jsonb);
  gone := case when (b ->> 'deleted')::boolean then now() end;
  if c.target = 'meal_item' then
    update public.meal_items set name = b ->> 'name', quantity = (b ->> 'quantity')::numeric, kcal = (b ->> 'kcal')::numeric,
      protein_g = (b ->> 'protein_g')::numeric, carbs_g = (b ->> 'carbs_g')::numeric, fat_g = (b ->> 'fat_g')::numeric,
      fiber_g = (b ->> 'fiber_g')::numeric, data_source = (b ->> 'data_source')::public.nutrition_source, deleted_at = gone
    where id = c.target_id and user_id = uid;
  elsif c.target = 'set' then
    update public.workout_sets set weight_kg = (b ->> 'weight_kg')::numeric, reps = (b ->> 'reps')::smallint,
      duration_s = (b ->> 'duration_s')::integer, rpe = (b ->> 'rpe')::numeric, deleted_at = gone
    where id = c.target_id and user_id = uid;
  else
    update public.routines set name = b ->> 'name', notes = b ->> 'notes', deleted_at = gone,
      schedule_days = array(select v::smallint from jsonb_array_elements_text(b -> 'schedule_days') with ordinality as d(v, o) order by o)
    where id = c.target_id and user_id = uid;
    perform private.connector_write_items(uid, c.target_id, b -> 'items');
  end if;
  update public.connector_changes set undone_at = now() where id = c.id returning * into c;
  return c;
end $$;

-- ── API pública ─────────────────────────────────────────────────────────────
create function public.connector_edit_meal_item(p_item uuid, p_patch jsonb, p_estimated boolean default true, p_reason text default null)
returns public.connector_changes language sql security invoker set search_path = '' as $$ select private.connector_edit_meal_item(p_item, p_patch, p_estimated, p_reason) $$;
create function public.connector_add_meal_item(p_local_date date, p_slot public.meal_slot, p_name text, p_kcal numeric, p_protein_g numeric,
  p_carbs_g numeric, p_fat_g numeric, p_estimated boolean default true, p_reason text default null)
returns public.connector_changes language sql security invoker set search_path = '' as $$
  select private.connector_add_meal_item(p_local_date, p_slot, p_name, p_kcal, p_protein_g, p_carbs_g, p_fat_g, p_estimated, p_reason) $$;
create function public.connector_remove_meal_item(p_item uuid, p_reason text default null)
returns public.connector_changes language sql security invoker set search_path = '' as $$ select private.connector_remove_meal_item(p_item, p_reason) $$;
create function public.connector_edit_set(p_set uuid, p_patch jsonb, p_reason text default null)
returns public.connector_changes language sql security invoker set search_path = '' as $$ select private.connector_edit_set(p_set, p_patch, p_reason) $$;
create function public.connector_save_routine(p_id uuid, p_expected_version integer, p_name text, p_items jsonb, p_schedule_days smallint[] default '{}',
  p_notes text default null, p_title text default null, p_reason text default null)
returns public.connector_changes language sql security invoker set search_path = '' as $$
  select private.connector_save_routine(p_id, p_expected_version, p_name, p_items, p_schedule_days, p_notes, p_title, p_reason) $$;
create function public.connector_undo(p_change uuid)
returns public.connector_changes language sql security invoker set search_path = '' as $$ select private.connector_undo(p_change) $$;

do $$
declare f record;
begin
  for f in
    select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where (n.nspname = 'public' and p.proname like 'connector\_%')
       or (n.nspname = 'private' and p.proname in ('connector_edit_meal_item', 'connector_add_meal_item', 'connector_remove_meal_item',
         'connector_edit_set', 'connector_save_routine', 'connector_undo'))
  loop
    execute format('revoke all on function %s from public, anon', f.sig);
    execute format('grant execute on function %s to authenticated', f.sig);
  end loop;
end $$;
