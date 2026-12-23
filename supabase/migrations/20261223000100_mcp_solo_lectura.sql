-- Conector MCP, etapa 4 (docs/mcp.md): los tokens que Supabase Auth emite para aplicaciones
-- conectadas por OAuth (traen el claim client_id) son de solo lectura.
--
-- 1. Políticas RLS RESTRICTIVE en todas las tablas de public: sin insert, update ni delete
--    cuando el JWT trae client_id. Las apps de Kova (sin client_id) no cambian.
-- 2. Las funciones security definer que escriben se saltean RLS: arrancan con
--    private.assert_not_oauth(). Los cuerpos son los vigentes, sin otros cambios.
-- 3. Storage no tiene políticas para usuarios: nadie escribe ahí con un token de usuario.
-- El test 29_mcp_solo_lectura.test.sql avisa si una tabla nueva o una función nueva se olvida esto.

create or replace function private.is_oauth()
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce(auth.jwt() ->> 'client_id', '') <> ''
$$;

create or replace function private.assert_not_oauth()
returns void
language plpgsql
stable
set search_path = ''
as $$
begin
  if private.is_oauth() then
    raise exception 'Las aplicaciones conectadas tienen acceso de solo lectura.' using errcode = '42501';
  end if;
end;
$$;

grant execute on function private.is_oauth() to authenticated, anon;
grant execute on function private.assert_not_oauth() to authenticated, anon;

do $$
declare
  t record;
begin
  for t in
    select c.relname
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind in ('r', 'p') and c.relrowsecurity
  loop
    execute format('drop policy if exists oauth_no_insert on public.%I', t.relname);
    execute format('drop policy if exists oauth_no_update on public.%I', t.relname);
    execute format('drop policy if exists oauth_no_delete on public.%I', t.relname);
    execute format('create policy oauth_no_insert on public.%I as restrictive for insert to authenticated with check (not (select private.is_oauth()))', t.relname);
    execute format('create policy oauth_no_update on public.%I as restrictive for update to authenticated using (not (select private.is_oauth())) with check (not (select private.is_oauth()))', t.relname);
    execute format('create policy oauth_no_delete on public.%I as restrictive for delete to authenticated using (not (select private.is_oauth()))', t.relname);
  end loop;
end;
$$;

CREATE OR REPLACE FUNCTION private.accept_invite(p_code text)
 RETURNS people_links
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  uid uuid := (select auth.uid());
  inv public.people_invites;
  r public.people_links;
begin
  perform private.assert_not_oauth();
  if uid is null then raise exception 'NOT_FOUND' using errcode = 'VD404'; end if;
  select * into inv from public.people_invites where code = upper(btrim(p_code)) for update;
  if not found or inv.used_at is not null or inv.expires_at <= now() then
    raise exception 'INVITE_INVALID' using errcode = 'VD006';
  end if;
  if inv.inviter_id = uid then
    raise exception 'INVALID_INPUT' using errcode = 'VD005', detail = 'own invitation';
  end if;

  if inv.kind = 'coach' then
    if exists (select 1 from public.people_links where owner_id = uid and kind = 'coach' and ended_at is null) then
      raise exception 'ALREADY_HAS_COACH' using errcode = 'VD007';
    end if;
    -- An existing friend link with the same person becomes the coach link.
    update public.people_links set ended_at = now()
    where viewer_id = inv.inviter_id and owner_id = uid and ended_at is null;
    insert into public.people_links (viewer_id, owner_id, kind) values (inv.inviter_id, uid, 'coach') returning * into r;
  else
    insert into public.people_links (viewer_id, owner_id, kind)
    select inv.inviter_id, uid, 'friend'
    where not exists (select 1 from public.people_links where viewer_id = inv.inviter_id and owner_id = uid and ended_at is null);
    insert into public.people_links (viewer_id, owner_id, kind)
    select uid, inv.inviter_id, 'friend'
    where not exists (select 1 from public.people_links where viewer_id = uid and owner_id = inv.inviter_id and ended_at is null);
    select * into r from public.people_links
    where viewer_id = inv.inviter_id and owner_id = uid and ended_at is null;
  end if;

  update public.people_invites set used_at = now(), used_by = uid where code = inv.code;
  return r;
end $function$;

CREATE OR REPLACE FUNCTION private.admin_set_admin(p_user uuid, p_admin boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  perform private.assert_not_oauth();
  if not private.is_admin() then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  if p_user = (select auth.uid()) then raise exception 'ADMIN_SELF' using errcode = 'VD008'; end if;
  if not exists (select 1 from auth.users where id = p_user) then raise exception 'NOT_FOUND' using errcode = 'VD404'; end if;
  if p_admin then
    insert into private.admins (user_id) values (p_user) on conflict do nothing;
  else
    delete from private.admins where user_id = p_user;
  end if;
end $function$;

CREATE OR REPLACE FUNCTION private.admin_set_report(p_id uuid, p_status report_status, p_note text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  perform private.assert_not_oauth();
  if not private.is_admin() then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  update public.feedback_reports set status = p_status, admin_note = nullif(btrim(coalesce(p_note, '')), '') where id = p_id;
  if not found then raise exception 'NOT_FOUND' using errcode = 'VD404'; end if;
end $function$;

CREATE OR REPLACE FUNCTION private.admin_set_suspended(p_user uuid, p_suspended boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  perform private.assert_not_oauth();
  if not private.is_admin() then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  if p_user = (select auth.uid()) or exists (select 1 from private.admins where user_id = p_user) then
    raise exception 'ADMIN_SELF' using errcode = 'VD008';
  end if;
  update auth.users set banned_until = case when p_suspended then 'infinity'::timestamptz end where id = p_user;
  if not found then raise exception 'NOT_FOUND' using errcode = 'VD404'; end if;
  if p_suspended then delete from auth.sessions where user_id = p_user; end if;
end $function$;

CREATE OR REPLACE FUNCTION private.coach_create_exercise(p_owner uuid, p_id uuid, p_name text, p_slug text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  perform private.assert_not_oauth();
  perform private.assert_coach_of(p_owner);
  insert into public.exercises (id, owner_id, slug, name) values (p_id, p_owner, p_slug, btrim(p_name))
  on conflict (id) do nothing;
  if not exists (select 1 from public.exercises where id = p_id and owner_id = p_owner) then
    raise exception 'CONFLICT' using errcode = '23505';
  end if;
  return p_id;
end $function$;

CREATE OR REPLACE FUNCTION private.coach_delete_routine(p_owner uuid, p_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  perform private.assert_not_oauth();
  perform private.assert_coach_of(p_owner);
  update public.routines set deleted_at = now() where id = p_id and user_id = p_owner and deleted_at is null;
  if not found then raise exception 'NOT_FOUND' using errcode = 'VD404'; end if;
end $function$;

CREATE OR REPLACE FUNCTION private.coach_save_routine(p_owner uuid, p_id uuid, p_name text, p_items jsonb, p_schedule_days smallint[] DEFAULT '{}'::smallint[], p_notes text DEFAULT NULL::text, p_expected_version integer DEFAULT NULL::integer)
 RETURNS routines
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  r public.routines;
begin
  perform private.assert_not_oauth();
  perform private.assert_coach_of(p_owner);
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) > 50 then
    raise exception 'INVALID_INPUT' using errcode = 'VD005', detail = 'items must be an array of at most 50';
  end if;
  -- Exercises: the catalog or the student's own (never the coach's private ones).
  if exists (
    select 1 from jsonb_array_elements(p_items) it
    left join public.exercises e on e.id = (it ->> 'exercise_id')::uuid
    where e.id is null or (e.owner_id is not null and e.owner_id <> p_owner)) then
    raise exception 'NOT_FOUND' using errcode = 'VD404', detail = 'exercise not found';
  end if;

  select * into r from public.routines where id = p_id for update;
  if not found then
    if p_expected_version is not null then raise exception 'NOT_FOUND' using errcode = 'VD404'; end if;
    insert into public.routines (id, user_id, name, notes, schedule_days, assigned_by)
    values (p_id, p_owner, btrim(p_name), p_notes, coalesce(p_schedule_days, '{}'), (select auth.uid()));
  elsif r.user_id <> p_owner or r.deleted_at is not null then
    raise exception 'NOT_FOUND' using errcode = 'VD404';
  elsif p_expected_version is null then
    return r; -- create retried
  elsif p_expected_version <> r.version then
    raise exception 'VERSION_CONFLICT' using errcode = 'VD002', detail = 'current version ' || r.version;
  end if;

  delete from public.routine_exercises where routine_id = p_id;
  insert into public.routine_exercises (
    routine_id, user_id, exercise_id, position, target_sets, target_reps_min, target_reps_max,
    target_duration_s, target_rest_s, target_load_kg, notes)
  select p_id, p_owner, i.exercise_id, (o.ord - 1)::smallint, i.target_sets, i.target_reps_min, i.target_reps_max,
         i.target_duration_s, i.target_rest_s, i.target_load_kg, i.notes
  from jsonb_array_elements(p_items) with ordinality as o(item, ord)
  cross join lateral jsonb_to_record(o.item) as i(
    exercise_id uuid, target_sets smallint, target_reps_min smallint, target_reps_max smallint,
    target_duration_s integer, target_rest_s smallint, target_load_kg numeric, notes text);

  update public.routines
  set name = btrim(p_name), notes = p_notes, schedule_days = coalesce(p_schedule_days, '{}'), assigned_by = (select auth.uid())
  where id = p_id
  returning * into r;
  return r;
end $function$;

CREATE OR REPLACE FUNCTION private.create_household(p_name text)
 RETURNS households
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare uid uuid := (select auth.uid()); h public.households;
begin
  perform private.assert_not_oauth();
  if uid is null then raise exception 'NOT_FOUND' using errcode = 'VD404'; end if;
  if exists (select 1 from public.household_members where user_id = uid) then
    raise exception 'CONFLICT' using errcode = '23505', detail = 'already in a household';
  end if;
  loop
    begin
      insert into public.households (name, code, created_by) values (btrim(coalesce(nullif(p_name, ''), 'Mi casa')), private.new_household_code(), uid) returning * into h;
      exit;
    exception when unique_violation then
    end;
  end loop;
  insert into public.household_members (household_id, user_id) values (h.id, uid);
  return h;
end $function$;

CREATE OR REPLACE FUNCTION private.create_invite(p_kind link_kind)
 RETURNS people_invites
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  uid uuid := (select auth.uid());
  alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; -- no 0/O, 1/I: easy to dictate
  c text;
  r public.people_invites;
begin
  perform private.assert_not_oauth();
  if uid is null then raise exception 'NOT_FOUND' using errcode = 'VD404'; end if;
  if (select count(*) from public.people_invites where inviter_id = uid and created_at > now() - interval '1 day') >= 20 then
    raise exception 'RATE_LIMITED' using errcode = 'VD429';
  end if;
  loop
    c := (select string_agg(substr(alphabet, 1 + floor(random() * 32)::int, 1), '') from generate_series(1, 6));
    begin
      insert into public.people_invites (code, inviter_id, kind) values (c, uid, p_kind) returning * into r;
      return r;
    exception when unique_violation then
      -- extremely rare: try another code
    end;
  end loop;
end $function$;

CREATE OR REPLACE FUNCTION private.end_link(p_link_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  uid uuid := (select auth.uid());
  l public.people_links;
begin
  perform private.assert_not_oauth();
  select * into l from public.people_links
  where id = p_link_id and ended_at is null and (viewer_id = uid or owner_id = uid);
  if not found then raise exception 'NOT_FOUND' using errcode = 'VD404'; end if;
  update public.people_links set ended_at = now()
  where ended_at is null and (id = l.id or (l.kind = 'friend' and kind = 'friend'
    and viewer_id = l.owner_id and owner_id = l.viewer_id));
end $function$;

CREATE OR REPLACE FUNCTION private.join_household(p_code text)
 RETURNS households
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare uid uuid := (select auth.uid()); h public.households;
begin
  perform private.assert_not_oauth();
  if uid is null then raise exception 'NOT_FOUND' using errcode = 'VD404'; end if;
  select * into h from public.households where code = upper(btrim(p_code));
  if not found then raise exception 'INVITE_INVALID' using errcode = 'VD006'; end if;
  if exists (select 1 from public.household_members where user_id = uid) then
    raise exception 'CONFLICT' using errcode = '23505', detail = 'already in a household';
  end if;
  if (select count(*) from public.household_members where household_id = h.id) >= 8 then
    raise exception 'RATE_LIMITED' using errcode = 'VD429', detail = 'household full';
  end if;
  insert into public.household_members (household_id, user_id) values (h.id, uid);
  -- A fresh code, so the one that was shared cannot be reused.
  update public.households set code = private.new_household_code() where id = h.id returning * into h;
  return h;
end $function$;

CREATE OR REPLACE FUNCTION private.leave_household()
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare uid uuid := (select auth.uid()); hid uuid;
begin
  perform private.assert_not_oauth();
  delete from public.household_members where user_id = uid returning household_id into hid;
  if hid is null then return; end if;
  -- The person's own lists stop being shared; an empty household goes away.
  update public.shopping_lists set household_id = null where user_id = uid and household_id = hid;
  delete from public.households h where h.id = hid and not exists (select 1 from public.household_members m where m.household_id = hid);
end $function$;

CREATE OR REPLACE FUNCTION private.set_link_shares(p_link_id uuid, p_body boolean, p_nutrition boolean, p_health boolean)
 RETURNS people_links
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare r public.people_links;
begin
  perform private.assert_not_oauth();
  update public.people_links
  set share_body = coalesce(p_body, false), share_nutrition = coalesce(p_nutrition, false), share_health = coalesce(p_health, false)
  where id = p_link_id and owner_id = (select auth.uid()) and ended_at is null
  returning * into r;
  if not found then raise exception 'NOT_FOUND' using errcode = 'VD404'; end if;
  return r;
end $function$;
