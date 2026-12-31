-- Seguridad (docs/seguridad.md):
-- 1. Límite de peticiones por persona y por IP para las Edge Functions.
-- 2. Los tokens de aplicaciones conectadas (OAuth) nunca son de administrador, tampoco para leer.
-- 3. Las sesiones sin uso caducan en el servidor.

-- ── 1. Límite de peticiones ─────────────────────────────────────────────────
create table private.rate_limits (
  key text primary key check (char_length(key) <= 200),
  window_start timestamptz not null default now(),
  window_s integer not null check (window_s > 0),
  hits integer not null default 1
);
alter table private.rate_limits enable row level security;
revoke all on private.rate_limits from public, anon, authenticated;

-- Suma un pedido a cada clave en un solo paso (dos pedidos a la vez no se pisan). Devuelve 0 si está
-- permitido, o cuántos segundos faltan. Solo la llaman las Edge Functions, con la clave secreta.
create function private.take_rate_limit(p_keys text[], p_limits integer[], p_windows integer[]) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_wait integer := 0;
  i integer;
  r private.rate_limits;
begin
  if coalesce(cardinality(p_keys), 0) = 0 or cardinality(p_keys) is distinct from cardinality(p_limits)
     or cardinality(p_keys) is distinct from cardinality(p_windows) then
    raise exception 'INVALID_INPUT' using errcode = 'VD005', detail = 'one limit and one window per key';
  end if;
  -- Siempre en el mismo orden, para que dos pedidos con las mismas claves no se traben entre sí.
  for i in select g from generate_subscripts(p_keys, 1) g order by p_keys[g] loop
    insert into private.rate_limits as l (key, window_s) values (p_keys[i], p_windows[i])
    on conflict (key) do update set
      hits = case when l.window_start + make_interval(secs => l.window_s) <= now() then 1 else l.hits + 1 end,
      window_start = case when l.window_start + make_interval(secs => l.window_s) <= now() then now() else l.window_start end,
      window_s = excluded.window_s
    returning * into r;
    if r.hits > p_limits[i] then
      v_wait := greatest(v_wait, ceil(extract(epoch from r.window_start + make_interval(secs => r.window_s) - now()))::integer, 1);
    end if;
  end loop;
  return v_wait;
end $$;
create function public.take_rate_limit(p_keys text[], p_limits integer[], p_windows integer[]) returns integer
language sql security invoker set search_path = '' as $$ select private.take_rate_limit(p_keys, p_limits, p_windows) $$;
revoke all on function private.take_rate_limit(text[], integer[], integer[]), public.take_rate_limit(text[], integer[], integer[]) from public, anon, authenticated;
grant usage on schema private to service_role;
grant execute on function private.take_rate_limit(text[], integer[], integer[]), public.take_rate_limit(text[], integer[], integer[]) to service_role;

-- ── 2. Administración: nunca con el token de una aplicación conectada ───────
create or replace function private.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select not private.is_oauth() and exists (select 1 from private.admins where user_id = (select auth.uid()));
$$;

-- ── 3. Sesiones que caducan ─────────────────────────────────────────────────
-- El token de acceso dura 1 hora y se renueva solo mientras se usa. Una sesión que nadie renovó en
-- 60 días se cierra en el servidor: el token de renovación guardado en ese aparato deja de servir.
create function private.expire_sessions() returns integer
language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  delete from auth.sessions s
  where greatest(s.created_at, s.updated_at, s.refreshed_at at time zone 'utc') < now() - interval '60 days';
  get diagnostics n = row_count;
  delete from private.rate_limits where window_start + make_interval(secs => window_s) < now() - interval '1 day';
  return n;
end $$;
revoke all on function private.expire_sessions() from public, anon, authenticated;

create extension if not exists pg_cron;
select cron.schedule('kova-expire-sessions', '17 6 * * *', 'select private.expire_sessions()');
