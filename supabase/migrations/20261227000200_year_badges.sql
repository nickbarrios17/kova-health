-- Metas del año, etapa 2 (docs/metas.md): insignias y recompensas. Las reglas están en
-- packages/domain/src/yearGoals.ts; acá se guarda lo ganado, que no se quita aunque después cambie un dato.

create table public.year_badges (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  year smallint not null check (year between 2026 and 2100),
  badge text not null check (badge ~ '^[a-z0-9-]{1,30}$'),
  earned_on date not null,
  seen_at timestamptz, -- cuándo se cerró el aviso
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, year, badge) -- una sola vez, aunque la ganen dos teléfonos a la par
);
create index year_badges_user_sync_idx on public.year_badges (user_id, updated_at, id);
create trigger year_badges_updated_at before update on public.year_badges for each row execute function private.set_updated_at();
create trigger year_badges_owner_immutable before update on public.year_badges for each row execute function private.prevent_owner_change('user_id');
alter table public.year_badges enable row level security;
create policy year_badges_select_own on public.year_badges for select to authenticated using (user_id = (select auth.uid()));
create policy year_badges_insert_own on public.year_badges for insert to authenticated with check (user_id = (select auth.uid()));
create policy year_badges_update_own on public.year_badges for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy year_badges_delete_own on public.year_badges for delete to authenticated using (user_id = (select auth.uid()));
create policy oauth_no_insert on public.year_badges as restrictive for insert to authenticated with check (not (select private.is_oauth()));
create policy oauth_no_update on public.year_badges as restrictive for update to authenticated using (not (select private.is_oauth())) with check (not (select private.is_oauth()));
create policy oauth_no_delete on public.year_badges as restrictive for delete to authenticated using (not (select private.is_oauth()));
revoke all on public.year_badges from anon, authenticated;
grant select, insert, update, delete on public.year_badges to authenticated;

alter table public.year_goals
  add column reward_since date,               -- desde cuándo se gana esta recompensa
  add column reward_unlocked_at timestamptz,
  add column reward_seen_at timestamptz,
  add column reward_claimed_at timestamptz,
  add check (reward_claimed_at is null or reward_unlocked_at is not null);
update public.year_goals set reward_since = start_date where reward is not null;

create or replace function public.save_year_goal(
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
  new_reward text := nullif(btrim(p_reward), '');
begin
  select * into g from public.year_goals where id = p_id for update;
  if not found then
    if p_source = 'habit' then
      hab_from := least(p_today, p_start_date); -- se puede marcar desde hoy, aunque cuente desde el lunes
      perform public.save_habit(p_habit_id, p_name, hab_from, p_icon => p_icon,
        p_frequency => 'weekly', p_times_per_week => p_days_per_week);
    end if;
    insert into public.year_goals (id, year, source, name, icon, habit_id, start_date, start_value, goal_value,
      reward, reward_weeks, reward_since, position)
    values (p_id, p_year, p_source, btrim(p_name), p_icon, case when p_source = 'habit' then p_habit_id end, p_start_date,
      p_start_value, p_goal_value, new_reward, p_reward_weeks, case when new_reward is not null then p_today end,
      (select least(count(*), 999) from public.year_goals x where x.year = p_year and x.deleted_at is null))
    returning * into g;
    insert into public.year_goal_targets (goal_id, effective_from, days_per_week, target_value)
    values (p_id, p_start_date, p_days_per_week, p_target_value);
    return g;
  end if;

  if g.deleted_at is not null then
    raise exception 'NOT_FOUND' using errcode = 'VD404';
  end if;
  update public.year_goals set name = btrim(p_name), icon = p_icon where id = p_id returning * into g;
  -- Una recompensa ya ganada y sin usar no se toca. Otra recompensa (u otro objetivo) se gana desde hoy.
  if g.reward_unlocked_at is null or g.reward_claimed_at is not null then
    if (new_reward, p_reward_weeks, p_goal_value) is distinct from (g.reward, g.reward_weeks, g.goal_value) then
      update public.year_goals set reward = new_reward, reward_weeks = p_reward_weeks, goal_value = p_goal_value,
        reward_since = case when new_reward is not null then p_today end,
        reward_unlocked_at = null, reward_seen_at = null, reward_claimed_at = null
      where id = p_id returning * into g;
    end if;
  elsif g.goal_value is distinct from p_goal_value then
    update public.year_goals set goal_value = p_goal_value where id = p_id returning * into g;
  end if;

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

-- ── year_workout_count ───────────────────────────────────────────────────────
-- Entrenos del período (Kova + reloj, sin duplicar): la misma cuenta que daily_summaries, que llega
-- hasta 93 días por llamada.
create function public.year_workout_count(p_from date, p_to date) returns integer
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
  return (
    select count(*) from public.session_summaries ss
    where ss.user_id = uid and ss.status = 'completed' and ss.local_date between p_from and p_to
  ) + (
    select count(*) from public.health_observations o
    where o.user_id = uid and o.metric = 'exercise_session' and o.deleted_at is null
      and o.local_date between p_from and p_to
      and private.counts_as_workout(o.value, o.details)
      and not exists (
        select 1 from public.workout_sessions ws
        where ws.user_id = uid and ws.status = 'completed' and ws.deleted_at is null
          and ws.started_at < o.end_at and coalesce(ws.ended_at, ws.started_at) > o.start_at)
  );
end $$;

-- ── award_year_goals ─────────────────────────────────────────────────────────
-- Guarda lo ganado. Repetirla no cambia nada: ni la fecha ni el aviso ya visto.
-- p_badges: [{"badge": "w1", "on": "2027-01-10"}]
create function public.award_year_goals(p_year smallint, p_badges jsonb, p_rewards uuid[]) returns void
language plpgsql security invoker set search_path = '' as $$
begin
  if jsonb_typeof(p_badges) <> 'array' or jsonb_array_length(p_badges) > 50 then
    raise exception 'INVALID_INPUT' using errcode = 'VD005', detail = 'badges must be an array of at most 50';
  end if;
  insert into public.year_badges (year, badge, earned_on)
  select p_year, b.badge, b."on" from jsonb_to_recordset(p_badges) as b(badge text, "on" date)
  on conflict (user_id, year, badge) do nothing;
  update public.year_goals set reward_unlocked_at = now()
  where id = any (p_rewards) and year = p_year and deleted_at is null and reward is not null and reward_unlocked_at is null;
end $$;

revoke all on function public.year_workout_count(date, date) from public, anon;
grant execute on function public.year_workout_count(date, date) to authenticated;
revoke all on function public.award_year_goals(smallint, jsonb, uuid[]) from public, anon;
grant execute on function public.award_year_goals(smallint, jsonb, uuid[]) to authenticated;

-- La exportación de datos suma las insignias (el resto no cambia).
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
    'year_goal_targets', (select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) from public.year_goal_targets x where x.user_id = uid),
    'year_badges', (select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) from public.year_badges x where x.user_id = uid)
  );
end $$;
