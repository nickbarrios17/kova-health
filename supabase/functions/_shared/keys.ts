// Claves del proyecto dentro de las Edge Functions (docs/env.md).
// Supabase inyecta las claves nuevas como JSON por nombre ({"default":"sb_…"}); las viejas
// (SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY) quedan de respaldo hasta que se desactiven.
type Env = (name: string) => string | undefined;
const deno: Env = (name) => (globalThis as unknown as { Deno: { env: { get: Env } } }).Deno.env.get(name);

function pick(env: Env, plural: string, legacy: string): string {
  try {
    const keys = JSON.parse(env(plural) ?? '{}') as Record<string, unknown>;
    const key = keys.default ?? Object.values(keys)[0];
    if (typeof key === 'string' && key) return key;
  } catch { /* no es JSON: se usa la vieja */ }
  return env(legacy) ?? '';
}

/** Clave pública: identifica a la app; los permisos los da el token del usuario (RLS). */
export const publicKey = (env: Env = deno) => pick(env, 'SUPABASE_PUBLISHABLE_KEYS', 'SUPABASE_ANON_KEY');
/** Clave secreta: se saltea RLS. Solo dentro de las funciones. */
export const secretKey = (env: Env = deno) => pick(env, 'SUPABASE_SECRET_KEYS', 'SUPABASE_SERVICE_ROLE_KEY');
