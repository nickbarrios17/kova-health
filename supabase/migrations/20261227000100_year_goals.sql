-- Metas del año (docs/metas.md), etapa 1. Solo se guarda lo que la persona decide: qué metas tiene,
-- cuántos días por semana y qué se regala. El avance, la racha, los colores y la revancha se calculan
-- (packages/domain/src/yearGoals.ts) con los datos de siempre, así un dato que llega tarde los corrige.

create table public.year_goals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  year smallint not null check (year between 2026 and 2100),
  -- workouts, protein, steps y waist se miden solas; habit la marca la persona (hábito semanal enlazado).
  source text not null check (source in ('workouts', 'protein', 'steps', 'waist', 'habit')),
  name text not null check (char_length(btrim(name)) between 1 and 80),
  icon text check (icon is null or icon ~ '^[a-z0-9-]{1,40}$'),
  habit_id uuid,
  start_date date not null check (extract(isodow from start_date) = 1), -- primer lunes que cuenta
  end_date date check (extract(isodow from end_date) = 1),              -- primer lunes que ya no cuenta
  start_value numeric(9, 2) check (start_value > 0 and start_value <= 100000), -- cintura al empezar
  goal_value numeric(9, 2) check (goal_value > 0 and goal_value <= 100000),    -- cintura a la que quiere llegar
  reward text check (reward is null or char_length(btrim(reward)) between 1 and 120),
  reward_weeks smallint check (reward_weeks in (4, 8, 12)),
  position smallint not null default 0 check (position between 0 and 999),
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, user_id),
  check ((source = 'habit') = (habit_id is not null)),
  check (end_date is null or end_date > start_date),
  check (source <> 'waist' or goal_value is not null),
  foreign key (habit_id, user_id) references public.habits (id, user_id) on delete cascade
);
create index year_goals_user_sync_idx on public.year_goals (user_id, updated_at, id);
create index year_goals_habit_idx on public.year_goals (habit_id, user_id) where habit_id is not null;
-- Una sola meta activa de cada tipo automático por año.
create unique index year_goals_one_active_idx on public.year_goals (user_id, year, source)
  where source <> 'habit' and deleted_at is null and end_date is null;

-- Días por semana (y pasos por día) con el lunes desde el que rigen: cambiar una meta no reescribe
-- las semanas ya cerradas.
create table public.year_goal_targets (
  id uuid primary key default gen_random_uuid(),
  goal_id uuid not null,
  user_id uuid not null default auth.uid(),
  effective_from date not null check (extract(isodow from effective_from) = 1),
  days_per_week smallint not null check (days_per_week between 1 and 7),
  target_value numeric(9, 2) check (target_value > 0 and target_value <= 100000), -- pasos por día
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (goal_id, effective_from),
  foreign key (goal_id, user_id) references public.year_goals (id, user_id) on delete cascade
);
create index year_goal_targets_user_sync_idx on public.year_goal_targets (user_id, updated_at, id);

do $$
declare t text;
begin
  foreach t in array array['year_goals', 'year_goal_targets'] loop
    execute format('create trigger %1$s_updated_at before update on public.%1$I for each row execute function private.set_updated_at()', t);
    execute format('create trigger %1$s_owner_immutable before update on public.%1$I for each row execute function private.prevent_owner_change(''user_id'')', t);
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy %1$s_select_own on public.%1$I for select to authenticated using (user_id = (select auth.uid()))', t);
    execute format('create policy %1$s_insert_own on public.%1$I for insert to authenticated with check (user_id = (select auth.uid()))', t);
    execute format('create policy %1$s_update_own on public.%1$I for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()))', t);
    execute format('create policy %1$s_delete_own on public.%1$I for delete to authenticated using (user_id = (select auth.uid()))', t);
    -- Las aplicaciones conectadas por OAuth solo leen (docs/mcp.md).
    execute format('create policy oauth_no_insert on public.%I as restrictive for insert to authenticated with check (not (select private.is_oauth()))', t);
    execute format('create policy oauth_no_update on public.%I as restrictive for update to authenticated using (not (select private.is_oauth())) with check (not (select private.is_oauth()))', t);
    execute format('create policy oauth_no_delete on public.%I as restrictive for delete to authenticated using (not (select private.is_oauth()))', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
  end loop;
end $$;

-- ── save_year_goal ───────────────────────────────────────────────────────────
-- Crea la meta (idempotente por p_id) con su hábito si es manual, o la edita. Los días por semana
-- nuevos rigen desde p_effective_from (un lunes); lo anterior queda como estaba.
create function public.save_year_goal(
  p_id uuid,
  p_year smallint,
  p_source text,
  p_name text,
  p_start_date date,
  p_effective_from date,
  p_days_per_week smallint,
  p_today date,
  p_icon text default null,
  p_habit_id uuid default null,
  p_target_value numeric default null,
  p_start_value numeric default null,
  p_goal_value numeric default null,
  p_reward text default null,
  p_reward_weeks smallint default null
) returns public.year_goals
language plpgsql security invoker set search_path = '' as $$
declare
  g public.year_goals;
  last public.year_goal_targets;
  eff date;
  hab_from date;
begin
  select * into g from public.year_goals where id = p_id for update;
  if not found then
    if p_source = 'habit' then
      hab_from := least(p_today, p_start_date); -- se puede marcar desde hoy, aunque cuente desde el lunes
      perform public.save_habit(p_habit_id, p_name, hab_from, p_icon => p_icon,
        p_frequency => 'weekly', p_times_per_week => p_days_per_week);
    end if;
    insert into public.year_goals (id, year, source, name, icon, habit_id, start_date, start_value, goal_value,
      reward, reward_weeks, position)
    values (p_id, p_year, p_source, btrim(p_name), p_icon, case when p_source = 'habit' then p_habit_id end, p_start_date,
      p_start_value, p_goal_value, nullif(btrim(p_reward), ''), p_reward_weeks,
      (select least(count(*), 999) from public.year_goals x where x.year = p_year and x.deleted_at is null))
    returning * into g;
    insert into public.year_goal_targets (goal_id, effective_from, days_per_week, target_value)
    values (p_id, p_start_date, p_days_per_week, p_target_value);
    return g;
  end if;

  if g.deleted_at is not null then
    raise exception 'NOT_FOUND' using errcode = 'VD404';
  end if;
  update public.year_goals set name = btrim(p_name), icon = p_icon, goal_value = p_goal_value,
    reward = nullif(btrim(p_reward), ''), reward_weeks = p_reward_weeks
  where id = p_id returning * into g;

  eff := greatest(p_effective_from, g.start_date);
  select * into last from public.year_goal_targets where goal_id = p_id order by effective_from desc limit 1;
  if last.days_per_week is distinct from p_days_per_week or last.target_value is distinct from p_target_value then
    insert into public.year_goal_targets (goal_id, effective_from, days_per_week, target_value)
    values (p_id, eff, p_days_per_week, p_target_value)
    on conflict (goal_id, effective_from) do update
      set days_per_week = excluded.days_per_week, target_value = excluded.target_value;
  end if;
  if g.habit_id is not null then
    perform public.save_habit(g.habit_id, p_name, greatest(eff, (select h.start_date from public.habits h where h.id = g.habit_id)),
      p_icon => p_icon, p_frequency => 'weekly', p_times_per_week => p_days_per_week);
  end if;
  return g;
end $$;

-- ── end_year_goal ────────────────────────────────────────────────────────────
-- Deja de contar desde p_from (un lunes). Si todavía no había empezado, se borra.
create function public.end_year_goal(p_id uuid, p_from date) returns public.year_goals
language plpgsql security invoker set search_path = '' as $$
declare
  g public.year_goals;
begin
  update public.year_goals
  set end_date = case when p_from > start_date then p_from end,
      deleted_at = case when p_from > start_date then null else now() end
  where id = p_id and deleted_at is null and end_date is null
  returning * into g;
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'VD404';
  end if;
  if g.habit_id is not null then
    update public.habits set archived_at = now() where id = g.habit_id and archived_at is null;
  end if;
  return g;
end $$;

-- ── year_goal_days ───────────────────────────────────────────────────────────
-- Una fila por meta; en `days`, solo los días con datos: d fecha, v valor, t lo que pedía ese día,
-- ok si el día cuenta. Una fila por meta porque la API corta las respuestas en 1000 filas.
-- Mismas reglas que daily_summaries para entrenos (Kova + reloj), pasos (la fuente mayor) y proteína.
create function public.year_goal_days(p_year smallint, p_from date, p_to date)
returns table (goal_id uuid, days jsonb)
language plpgsql stable security invoker set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
begin
  if uid is null then
    raise exception 'NOT_FOUND' using errcode = 'VD404';
  end if;
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 380 then
    raise exception 'INVALID_INPUT' using errcode = 'VD005', detail = 'range must be 0..380 days';
  end if;

  return query
  with g as (
    select x.id, x.source, x.habit_id from public.year_goals x
    where x.user_id = uid and x.year = p_year and x.deleted_at is null
  ),
  workouts as (
    select u.day, sum(u.n) as n from (
      select ss.local_date as day, count(*) as n from public.session_summaries ss
      where ss.user_id = uid and ss.status = 'completed' and ss.local_date between p_from and p_to
      group by ss.local_date
      union all
      select o.local_date, count(*) from public.health_observations o
      where o.user_id = uid and o.metric = 'exercise_session' and o.deleted_at is null
        and o.local_date between p_from and p_to
        and private.counts_as_workout(o.value, o.details)
        and not exists (
          select 1 from public.workout_sessions ws
          where ws.user_id = uid and ws.status = 'completed' and ws.deleted_at is null
            and ws.started_at < o.end_at and coalesce(ws.ended_at, ws.started_at) > o.start_at)
      group by o.local_date
    ) u
    where exists (select 1 from g where g.source = 'workouts')
    group by u.day
  ),
  protein as (
    select nd.local_date as day, nd.protein_g as v, ng.protein_g as t
    from public.nutrition_daily nd
    left join lateral (
      select n.protein_g from public.nutrition_goals n
      where n.user_id = uid and n.effective_from <= nd.local_date
      order by n.effective_from desc limit 1
    ) ng on true
    where nd.user_id = uid and nd.local_date between p_from and p_to
      and exists (select 1 from g where g.source = 'protein')
  ),
  steps as (
    select s.day, max(s.total) as v from (
      select o.local_date as day, sum(o.value) as total from public.health_observations o
      where o.user_id = uid and o.metric = 'steps' and o.deleted_at is null and o.local_date between p_from and p_to
      group by o.local_date, o.source, o.source_app
    ) s
    where exists (select 1 from g where g.source = 'steps')
    group by s.day
  ),
  waist as (
    select distinct on (bm.local_date) bm.local_date as day, bm.value as v from public.body_measurements bm
    where bm.user_id = uid and bm.metric = 'waist_cm' and bm.deleted_at is null and bm.local_date between p_from and p_to
      and exists (select 1 from g where g.source = 'waist')
    order by bm.local_date, bm.measured_at desc
  ),
  rows as (
    select g.id, w.day, w.n::numeric as v, 1::numeric as t, true as ok from g join workouts w on g.source = 'workouts'
    union all
    -- El 90 % de la meta de proteína ya cuenta. Sin meta de proteína no hay con qué comparar.
    select g.id, p.day, round(p.v), round(p.t), coalesce(p.t > 0 and p.v >= p.t * 0.9, false) from g join protein p on g.source = 'protein'
    union all
    select g.id, s.day, s.v, t.target_value, coalesce(s.v >= t.target_value, false)
    from g join steps s on g.source = 'steps'
    left join lateral (
      -- Antes de empezar la meta se compara con el primer objetivo.
      select yt.target_value from public.year_goal_targets yt where yt.goal_id = g.id
      order by (yt.effective_from <= s.day) desc,
        case when yt.effective_from <= s.day then yt.effective_from end desc, yt.effective_from limit 1
    ) t on true
    union all
    select g.id, w.day, w.v, null::numeric, true from g join waist w on g.source = 'waist'
    union all
    select g.id, hl.local_date, sum(hl.value), 1, true
    from g join public.habit_logs hl on hl.habit_id = g.habit_id
    where hl.deleted_at is null and hl.local_date between p_from and p_to
    group by g.id, hl.local_date
  )
  select g.id, coalesce(
    (select jsonb_agg(jsonb_build_object('d', r.day, 'v', r.v, 't', r.t, 'ok', r.ok) order by r.day) from rows r where r.id = g.id),
    '[]'::jsonb)
  from g;
end $$;

revoke all on function public.save_year_goal(uuid, smallint, text, text, date, date, smallint, date, text, uuid, numeric, numeric, numeric, text, smallint) from public, anon;
grant execute on function public.save_year_goal(uuid, smallint, text, text, date, date, smallint, date, text, uuid, numeric, numeric, numeric, text, smallint) to authenticated;
revoke all on function public.end_year_goal(uuid, date) from public, anon;
grant execute on function public.end_year_goal(uuid, date) to authenticated;
revoke all on function public.year_goal_days(smallint, date, date) from public, anon;
grant execute on function public.year_goal_days(smallint, date, date) to authenticated;

-- La exportación de datos suma las metas del año (el resto no cambia).
create or replace function public.export_my_data() returns jsonb
language plpgsql stable security invoker set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  base jsonb;
begin
  if uid is null then
    raise exception 'NOT_FOUND' using errcode = 'VD404';
  end if;
  base := jsonb_build_object(
    'format', 'vida-export/3',
    'exported_at', now(),
    'user_id', uid,
    'profile', (select to_jsonb(p) from public.profiles p where p.id = uid),
    'preferences', (select to_jsonb(p) from public.user_preferences p where p.user_id = uid),
    'exercises', (
      select coalesce(jsonb_agg(to_jsonb(x) || jsonb_build_object(
        'muscles', (select coalesce(jsonb_agg(to_jsonb(m)), '[]'::jsonb) from public.exercise_muscles m where m.exercise_id = x.id),
        'equipment', (select coalesce(jsonb_agg(to_jsonb(q)), '[]'::jsonb) from public.exercise_equipment q where q.exercise_id = x.id))), '[]'::jsonb)
      from public.exercises x where x.owner_id = uid),
    'foods', (select coalesce(jsonb_agg(to_jsonb(f)), '[]'::jsonb) from public.foods f where f.owner_id = uid)
  );
  return base || jsonb_build_object(
    'devices', (select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) from public.devices x where x.user_id = uid),
    'user_entitlements', (select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) from public.user_entitlements x where x.user_id = uid),
    'routines', (select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) from public.routines x where x.user_id = uid),
    'routine_exercises', (select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) from public.routine_exercises x where x.user_id = uid),
    'workout_sessions', (select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) from public.workout_sessions x where x.user_id = uid),
    'workout_session_exercises', (select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) from public.workout_session_exercises x where x.user_id = uid),
    'workout_sets', (select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) from public.workout_sets x where x.user_id = uid),
    'recipes', (select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) from public.recipes x where x.user_id = uid),
    'recipe_ingredients', (select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) from public.recipe_ingredients x where x.user_id = uid),
    'meals', (select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) from public.meals x where x.user_id = uid),
    'meal_items', (select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) from public.meal_items x where x.user_id = uid),
    'nutrition_goals', (select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) from public.nutrition_goals x where x.user_id = uid),
    'habits', (select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) from public.habits x where x.user_id = uid),
    'habit_schedules', (select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) from public.habit_schedules x where x.user_id = uid),
    'habit_logs', (select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) from public.habit_logs x where x.user_id = uid),
    'body_measurements', (select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) from public.body_measurements x where x.user_id = uid),
    'health_observations', (select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) from public.health_observations x where x.user_id = uid),
    'goals', (select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) from public.goals x where x.user_id = uid),
    'shown_insights', (select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) from public.shown_insights x where x.user_id = uid),
    'year_goals', (select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) from public.year_goals x where x.user_id = uid),
    'year_goal_targets', (select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) from public.year_goal_targets x where x.user_id = uid)
  );
end $$;
