-- La exportación («Descargar mis datos») incluye todas las tablas con datos de la persona.
--
-- Antes era una lista escrita a mano y cada tabla nueva se quedaba afuera. Ahora toma sola toda
-- tabla de public que tenga user_id; las que se relacionan de otra forma van escritas acá.
-- Corre con los permisos de quien llama (security invoker): RLS sigue mandando, y además se filtra
-- por user_id, así que lo que otra persona te comparte (alumnos, amigos, hogar) no sale.
create or replace function public.export_my_data() returns jsonb
language plpgsql stable security invoker set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  out jsonb;
  t record;
  rows jsonb;
begin
  if uid is null then
    raise exception 'NOT_FOUND' using errcode = 'VD404';
  end if;
  out := jsonb_build_object(
    'format', 'vida-export/4',
    'exported_at', now(),
    'user_id', uid,
    'profile', (select to_jsonb(p) from public.profiles p where p.id = uid),
    'preferences', (select to_jsonb(p) from public.user_preferences p where p.user_id = uid),
    'exercises', (
      select coalesce(jsonb_agg(to_jsonb(x) || jsonb_build_object(
        'muscles', (select coalesce(jsonb_agg(to_jsonb(m)), '[]'::jsonb) from public.exercise_muscles m where m.exercise_id = x.id),
        'equipment', (select coalesce(jsonb_agg(to_jsonb(q)), '[]'::jsonb) from public.exercise_equipment q where q.exercise_id = x.id))), '[]'::jsonb)
      from public.exercises x where x.owner_id = uid),
    'foods', (
      select coalesce(jsonb_agg(to_jsonb(f) || jsonb_build_object(
        'portions', (select coalesce(jsonb_agg(to_jsonb(p)), '[]'::jsonb) from public.food_portions p where p.food_id = f.id))), '[]'::jsonb)
      from public.foods f where f.owner_id = uid),
    'people_links', (select coalesce(jsonb_agg(to_jsonb(l)), '[]'::jsonb) from public.people_links l where uid in (l.owner_id, l.viewer_id)),
    'people_invites', (select coalesce(jsonb_agg(to_jsonb(i)), '[]'::jsonb) from public.people_invites i where i.inviter_id = uid),
    'households', (
      select coalesce(jsonb_agg(to_jsonb(h)), '[]'::jsonb) from public.households h
      where h.id in (select m.household_id from public.household_members m where m.user_id = uid))
  );
  for t in
    select c.relname::text as name
    from pg_catalog.pg_class c
    join pg_catalog.pg_namespace n on n.oid = c.relnamespace
    join pg_catalog.pg_attribute a on a.attrelid = c.oid and a.attname = 'user_id' and not a.attisdropped
    where n.nspname = 'public' and c.relkind in ('r', 'p') and not c.relispartition
      and c.relname <> 'user_preferences' -- ya está arriba, como 'preferences'
    order by c.relname
  loop
    execute format('select coalesce(jsonb_agg(to_jsonb(x)), ''[]''::jsonb) from public.%I x where x.user_id = $1', t.name)
      into rows using uid;
    out := out || jsonb_build_object(t.name, rows);
  end loop;
  return out;
end $$;
