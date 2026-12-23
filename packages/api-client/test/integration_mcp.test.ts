/**
 * Conector MCP (plan-mcp-kova.md, etapa 1) contra la pila LOCAL con `supabase functions serve
 * --env-file supabase/functions/test.env`. Se saltea sin SUPABASE_URL / SUPABASE_ANON_KEY /
 * SUPABASE_SERVICE_ROLE_KEY. La service role solo se usa acá para crear los dos usuarios de prueba
 * con los ids fijos que habilita test.env; la función nunca la usa.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { newId } from '@kova/domain';
import { createKovaClient, type KovaClient } from '../src/index.js';

const URL = process.env.SUPABASE_URL;
const ANON = process.env.SUPABASE_ANON_KEY;
const SERVICE = process.env.SUPABASE_SERVICE_ROLE_KEY;
const run = Boolean(URL && ANON && SERVICE);
const PASSWORD = 'test-pass-1234';
const ID_A = '00000000-0000-4000-8000-0000000c0a01';
const ID_B = '00000000-0000-4000-8000-0000000c0b01';

async function admin(path: string, init: RequestInit) {
  return fetch(`${URL}/auth/v1/admin/${path}`, {
    ...init,
    headers: { apikey: SERVICE!, Authorization: `Bearer ${SERVICE}`, 'Content-Type': 'application/json' },
  });
}

async function fixedUser(id: string, tag: string): Promise<{ c: KovaClient; token: string }> {
  await admin(`users/${id}`, { method: 'DELETE' });
  const email = `it-mcp-${tag}-${Date.now()}@kova.test`;
  const r = await admin('users', { method: 'POST', body: JSON.stringify({ id, email, password: PASSWORD, email_confirm: true }) });
  if (!r.ok) throw new Error(`createUser ${r.status}`);
  const c = createKovaClient({ url: URL!, anonKey: ANON! });
  const s = await c.auth.signIn(email, PASSWORD);
  return { c, token: (s as { session: { access_token: string } }).session.access_token };
}

let rpcId = 0;
async function mcp(token: string | null, method: string, params: Record<string, unknown> = {}) {
  const res = await fetch(`${URL}/functions/v1/mcp`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
      'MCP-Protocol-Version': '2025-06-18',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: ++rpcId, method, params }),
  });
  const text = await res.text();
  const dataLine = text.split('\n').find((l) => l.startsWith('data: '));
  let body: any = null;
  try {
    body = JSON.parse(dataLine ? dataLine.slice(6) : text);
  } catch {
    body = text;
  }
  return { status: res.status, body };
}
const call = async (token: string, name: string, args: Record<string, unknown> = {}) => {
  const r = await mcp(token, 'tools/call', { name, arguments: args });
  expect(r.status).toBe(200);
  const res = r.body.result;
  expect(res.isError ?? false).toBe(false);
  return JSON.parse(res.content[0].text);
};

describe.skipIf(!run)('Conector MCP (pila local)', () => {
  let a: { c: KovaClient; token: string };
  let b: { c: KovaClient; token: string };
  let stranger: KovaClient;
  let strangerToken: string;
  const day = '2025-10-25';

  beforeAll(async () => {
    a = await fixedUser(ID_A, 'a');
    b = await fixedUser(ID_B, 'b');
    stranger = createKovaClient({ url: URL!, anonKey: ANON! });
    const email = `it-mcp-x-${Date.now()}@kova.test`;
    await stranger.auth.signUp(email, PASSWORD);
    const s = await stranger.auth.signIn(email, PASSWORD);
    strangerToken = (s as { session: { access_token: string } }).session.access_token;
    for (const [u, kg] of [[a, 71.5], [b, 92.3]] as const) {
      await u.c.profile.updatePreferences({ time_zone: 'America/Argentina/Buenos_Aires' });
      await u.c.body.record([{ id: newId(), metric: 'weight_kg', value: kg, measured_at: `${day}T12:00:00Z` }]);
    }
  });

  afterAll(async () => {
    for (const id of [ID_A, ID_B]) await admin(`users/${id}`, { method: 'DELETE' }).catch(() => undefined);
    await stranger?.account.delete().catch(() => undefined);
  });

  it('sin token o con un token inválido responde 401', async () => {
    expect((await mcp(null, 'tools/list')).status).toBe(401);
    expect((await mcp('no-es-un-token', 'tools/list')).status).toBe(401);
  });

  it('una cuenta fuera de MCP_ALLOWED_USER_IDS queda afuera', async () => {
    expect((await mcp(strangerToken, 'tools/list')).status).toBe(403);
  });

  it('lista las 7 herramientas, todas de solo lectura', async () => {
    const r = await mcp(a.token, 'tools/list');
    expect(r.status).toBe(200);
    const tools = r.body.result.tools as Array<{ name: string; annotations?: { readOnlyHint?: boolean } }>;
    expect(tools.map((t) => t.name).sort()).toEqual(
      ['entrenamientos', 'historial_ejercicio', 'meta_del_dia', 'preferencias', 'resumen', 'rutinas', 'tendencia_corporal'],
    );
    expect(tools.every((t) => t.annotations?.readOnlyHint === true)).toBe(true);
  });

  it('cada usuario ve solo sus datos', async () => {
    const ta = await call(a.token, 'tendencia_corporal', { desde: '2025-10-01' });
    const tb = await call(b.token, 'tendencia_corporal', { desde: '2025-10-01' });
    expect(ta.peso_kg.map((x: { valor: number }) => x.valor)).toEqual([71.5]);
    expect(tb.peso_kg.map((x: { valor: number }) => x.valor)).toEqual([92.3]);
    const ra = await call(a.token, 'resumen', { desde: day, hasta: day });
    expect(ra).toHaveLength(1);
    expect(ra[0].peso_kg).toBe(71.5);
  });

  it('lo que falta sale como null, no como cero', async () => {
    const [d] = await call(a.token, 'resumen', { desde: day, hasta: day });
    expect(d.kcal).toBeNull();
    expect(d.pasos).toBeNull();
    expect(d.habitos_hechos).toBeNull();
    expect(await call(a.token, 'preferencias')).toBeNull();
    expect((await call(a.token, 'meta_del_dia', { fecha: day })).meta).toBeNull();
  });

  it('rechaza rangos de más de 93 días', async () => {
    const r = await mcp(a.token, 'tools/call', { name: 'resumen', arguments: { desde: '2025-01-01', hasta: '2025-12-31' } });
    expect(r.body.result.isError).toBe(true);
  });
});
