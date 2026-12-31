// Lo común a las Edge Functions que llama la app (docs/seguridad.md): dominios permitidos, tamaño del
// pedido, límite de peticiones y errores sin detalles internos. Sin imports, para poder probarlo con vitest.
type Env = (name: string) => string | undefined;
const deno: Env = (name) => (globalThis as unknown as { Deno: { env: { get: Env } } }).Deno.env.get(name);

const WEB = 'https://kova-health.vercel.app';
const BY_PROJECT: Record<string, string[]> = {
  // Oficial. La segunda es la dirección vieja de la misma web, que todavía funciona.
  oxfucatgikqbwowtgkow: [WEB, 'https://vida-nine-iota.vercel.app'],
  // Prueba.
  nvegmmpovtytrmdhgvlh: ['https://kova-health-git-develop-nickbarrios17s-projects.vercel.app'],
};
const LOCAL = ['http://localhost:3000', 'http://127.0.0.1:3000'];

/** Webs que pueden llamar a las funciones de este proyecto. Las apps del teléfono no mandan Origin. */
export function allowedOrigins(supabaseUrl: string): string[] {
  let host = '';
  try { host = new URL(supabaseUrl).hostname; } catch { return []; }
  if (host.endsWith('.supabase.co')) return BY_PROJECT[host.split('.')[0]!] ?? [];
  return LOCAL;
}

export function corsHeaders(origin: string | null, supabaseUrl: string): Record<string, string> {
  const base = {
    Vary: 'Origin',
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
  };
  return origin && allowedOrigins(supabaseUrl).includes(origin) ? { ...base, 'Access-Control-Allow-Origin': origin } : base;
}

/** Corta el pedido con una respuesta segura: `code` y `message` los ve quien llama. */
export class HttpError extends Error {
  constructor(public status: number, public code: string, message: string, public headers: Record<string, string> = {}) {
    super(message);
  }
}

/** Lee el cuerpo como objeto JSON sin guardar en memoria más de `maxBytes`. */
// deno-lint-ignore no-explicit-any
export async function readJson(req: Request, maxBytes: number): Promise<any> {
  const tooBig = () => new HttpError(413, 'INVALID_INPUT', 'Body too large');
  if (Number(req.headers.get('content-length') ?? 0) > maxBytes) throw tooBig();
  const chunks: Uint8Array[] = [];
  let size = 0;
  if (req.body) {
    const reader = req.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) { await reader.cancel().catch(() => undefined); throw tooBig(); }
      chunks.push(value);
    }
  }
  const all = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) { all.set(c, at); at += c.byteLength; }
  let body: unknown;
  try { body = JSON.parse(new TextDecoder().decode(all)); } catch { throw new HttpError(400, 'INVALID_INPUT', 'Body must be JSON'); }
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new HttpError(400, 'INVALID_INPUT', 'Body must be a JSON object');
  return body;
}

/** Las aplicaciones conectadas por OAuth traen el claim client_id. Usar solo después de getUser(), que valida el token. */
export function isOAuthToken(authorization: string): boolean {
  try {
    const part = authorization.replace(/^Bearer\s+/i, '').split('.')[1] ?? '';
    const b64 = part.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(part.length / 4) * 4, '=');
    const claims = JSON.parse(atob(b64));
    return typeof claims.client_id === 'string' && claims.client_id !== '';
  } catch {
    return false;
  }
}

/** La persona que llama, según su propio token (nunca según el cuerpo). Sin sesión: 401. Aplicación conectada: 403. */
export async function requireUser(
  authorization: string | null,
  getUser: () => Promise<{ data: { user: { id: string } | null }; error: unknown }>,
): Promise<string> {
  if (!authorization) throw new HttpError(401, 'UNAUTHENTICATED', 'Missing credentials');
  const { data, error } = await getUser();
  if (error || !data.user) throw new HttpError(401, 'UNAUTHENTICATED', 'Invalid session');
  if (isOAuthToken(authorization)) throw new HttpError(403, 'FORBIDDEN', 'Las aplicaciones conectadas no pueden usar esta función.');
  return data.user.id;
}

export interface Limit { name: string; max: number; seconds: number }
// deno-lint-ignore no-explicit-any
type Rpc = { rpc: (fn: string, args: Record<string, unknown>) => any };

/** IP de quien llama. Cloudflare pisa cf-connecting-ip, así que no se puede inventar desde afuera. */
export function clientIp(headers: Headers): string | null {
  return headers.get('cf-connecting-ip') ?? headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? null;
}

async function shortHash(text: string): Promise<string> {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
  return Array.from(d.slice(0, 12), (b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Suma el pedido a los límites de la persona y de su IP; pasado alguno, 429. La IP se guarda como hash.
 * Si la base no contesta, deja pasar: el límite cuida los cupos, no reemplaza a los permisos.
 */
export async function takeLimits(admin: Rpc, req: Request, user: string, perUser: Limit[], perIp: Limit[] = [], salt = ''): Promise<void> {
  const ip = perIp.length ? clientIp(req.headers) : null;
  const ipKey = ip ? await shortHash(salt + ip) : null;
  const rows = [
    ...perUser.map((l) => ({ key: `u:${user}:${l.name}`, ...l })),
    ...(ipKey ? perIp.map((l) => ({ key: `ip:${ipKey}:${l.name}`, ...l })) : []),
  ];
  const { data, error } = await admin.rpc('take_rate_limit', {
    p_keys: rows.map((r) => r.key), p_limits: rows.map((r) => r.max), p_windows: rows.map((r) => r.seconds),
  });
  if (error) { console.error('rate limit', error.message); return; }
  if (Number(data) > 0) throw new HttpError(429, 'RATE_LIMITED', 'Too many requests', { 'Retry-After': String(data) });
}

export type Reply = (status: number, body: unknown) => Response;

/** Envuelve una función: CORS, solo POST, y cualquier error inesperado sale como un 500 sin detalles. */
export function handler(name: string, run: (req: Request, json: Reply) => Promise<Response>, env: Env = deno) {
  return async (req: Request): Promise<Response> => {
    const cors = corsHeaders(req.headers.get('Origin'), env('SUPABASE_URL') ?? '');
    const reply = (status: number, body: unknown, extra: Record<string, string> = {}) =>
      new Response(JSON.stringify(body), {
        status, headers: { ...cors, 'Content-Type': 'application/json', 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store', ...extra },
      });
    if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
    try {
      if (req.method !== 'POST') throw new HttpError(405, 'METHOD_NOT_ALLOWED', 'Use POST');
      return await run(req, (status, body) => reply(status, body));
    } catch (e) {
      if (e instanceof HttpError) return reply(e.status, { code: e.code, message: e.message }, e.headers);
      console.error(name, String(e).slice(0, 300));
      return reply(500, { code: 'INTERNAL', message: 'Algo salió mal' });
    }
  };
}
