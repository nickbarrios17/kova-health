-- Watch sessions that are not workouts: Samsung Health records some activities by itself (a short bike
-- ride from home to work, a walk), and Health Connect passes them on as exercise sessions. They no
-- longer count as workouts nor add their calories: a session counts only if it was not recorded
-- automatically by the watch (details.auto, from Health Connect's recording method) and lasted at least
-- 10 minutes (sessions imported before details.auto existed are judged by their length alone).
-- The same rule is packages/domain/src/watch.ts countsAsWorkout.

create function private.counts_as_workout(p_minutes numeric, p_details jsonb)
returns boolean language sql immutable set search_path = '' as $$
  select coalesce(p_details->>'auto', 'false') <> 'true' and p_minutes >= 10;
$$;
revoke all on function private.counts_as_workout(numeric, jsonb) from public;
grant execute on function private.counts_as_workout(numeric, jsonb) to authenticated;

create or replace function public.daily_summaries(p_from date, p_to date)
returns table (
  local_date date,
  calc_version smallint,
  workouts_completed integer,
  workout_active_s integer,
  workout_volume_kg numeric,
  kcal numeric,
  protein_g numeric,
  carbs_g numeric,
  fat_g numeric,
  nutrition_items integer,
  nutrition_has_unverified boolean,
  kcal_goal numeric,
  protein_goal_g numeric,
  carbs_goal_g numeric,
  fat_goal_g numeric,
  habits_scheduled integer,
  habits_completed integer,
  weight_kg numeric,
  steps integer,
  sleep_min numeric,
  resting_hr_bpm numeric,
  hrv_rmssd_ms numeric,
  mood numeric,
  watch_workouts integer,
  watch_active_s integer,
  watch_kcal numeric,
  watch_unmeasured_s integer
)
language plpgsql stable security invoker set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
begin
  if uid is null then
    raise exception 'NOT_FOUND' using errcode = 'VD404';
  end if;
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 92 then
    raise exception 'INVALID_INPUT' using errcode = 'VD005', detail = 'range must be 0..92 days';
  end if;

  return query
  with days as (
    select g.ts::date as day
    from generate_series(p_from::timestamp, p_to::timestamp, interval '1 day') as g(ts)
  ),
  habit as (
    select hd.local_date as day,
           count(*) filter (where hd.frequency = 'daily' and hd.scheduled)::integer as scheduled,
           count(*) filter (where hd.frequency = 'daily' and hd.scheduled and hd.completed)::integer as completed
    from public.habit_days(p_from, p_to) hd
    group by hd.local_date
  )
  select
    d.day,
    2::smallint,
    coalesce(w.n, 0) + coalesce(wx.n, 0),
    coalesce(w.active_s, 0),
    coalesce(w.volume, 0),
    nd.kcal, nd.protein_g, nd.carbs_g, nd.fat_g,
    coalesce(nd.items, 0)::integer,
    coalesce(nd.has_unverified_values, false),
    ng.kcal, ng.protein_g, ng.carbs_g, ng.fat_g,
    coalesce(hb.scheduled, 0),
    coalesce(hb.completed, 0),
    wt.value,
    st.total::integer,
    sl.total,
    rhr.avg_value,
    hrv.avg_value,
    md.value,
    coalesce(wx.n, 0),
    coalesce(wx.active_s, 0),
    wx.kcal,
    coalesce(wx.unmeasured_s, 0)
  from days d
  -- Workouts: completed sessions of that day (plus the watch's own, below: workouts_completed counts both).
  left join lateral (
    select count(*)::integer as n, sum(ss.active_duration_s)::integer as active_s, sum(ss.volume_kg) as volume
    from public.session_summaries ss
    where ss.user_id = uid and ss.local_date = d.day and ss.status = 'completed'
  ) w on true
  -- Nutrition totals and the goal in force that day.
  left join public.nutrition_daily nd on nd.user_id = uid and nd.local_date = d.day
  left join lateral (
    select g.* from public.nutrition_goals g
    where g.user_id = uid and g.effective_from <= d.day
    order by g.effective_from desc limit 1
  ) ng on true
  left join habit hb on hb.day = d.day
  -- Weight: last measurement of the day.
  left join lateral (
    select bm.value from public.body_measurements bm
    where bm.user_id = uid and bm.metric = 'weight_kg' and bm.local_date = d.day and bm.deleted_at is null
    order by bm.measured_at desc limit 1
  ) wt on true
  -- Steps and sleep: summed per source, then the largest source total is used, so the phone and
  -- the watch reporting the same walk are not double-counted.
  left join lateral (
    select max(t.s) as total from (
      select sum(o.value) as s from public.health_observations o
      where o.user_id = uid and o.metric = 'steps' and o.local_date = d.day and o.deleted_at is null
      group by o.source, o.source_app
    ) t
  ) st on true
  left join lateral (
    select max(t.s) as total from (
      select sum(o.value) as s from public.health_observations o
      where o.user_id = uid and o.metric = 'sleep_session' and o.local_date = d.day and o.deleted_at is null
      group by o.source, o.source_app
    ) t
  ) sl on true
  left join lateral (
    select round(avg(o.value), 1) as avg_value from public.health_observations o
    where o.user_id = uid and o.metric = 'resting_hr_bpm' and o.local_date = d.day and o.deleted_at is null
  ) rhr on true
  left join lateral (
    select round(avg(o.value), 1) as avg_value from public.health_observations o
    where o.user_id = uid and o.metric = 'hrv_rmssd_ms' and o.local_date = d.day and o.deleted_at is null
  ) hrv on true
  -- Mood: the latest check-in of the day.
  left join lateral (
    select o.value from public.health_observations o
    where o.user_id = uid and o.metric = 'mood' and o.local_date = d.day and o.deleted_at is null
    order by o.start_at desc limit 1
  ) md on true
  -- Workouts from the watch's own app (Health Connect), minus the ones that overlap a Kova session
  -- (the same workout recorded twice). kcal: the active calories the watch measured; sessions without
  -- them are counted in unmeasured_s and estimated by the client from their minutes.
  left join lateral (
    select count(*)::integer as n, sum(o.value * 60)::integer as active_s,
           sum((o.details->>'kcal')::numeric) as kcal,
           coalesce(sum(o.value * 60) filter (where o.details->>'kcal' is null), 0)::integer as unmeasured_s
    from public.health_observations o
    where o.user_id = uid and o.metric = 'exercise_session' and o.local_date = d.day and o.deleted_at is null
      and private.counts_as_workout(o.value, o.details)
      and not exists (
        select 1 from public.workout_sessions ws
        where ws.user_id = uid and ws.status = 'completed' and ws.deleted_at is null
          and ws.started_at < o.end_at and coalesce(ws.ended_at, ws.started_at) > o.start_at)
  ) wx on true
  order by d.day;
end $$;

revoke all on function public.daily_summaries(date, date) from public, anon;
grant execute on function public.daily_summaries(date, date) to authenticated;
