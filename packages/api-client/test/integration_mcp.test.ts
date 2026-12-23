/**
 * Conector MCP (plan-mcp-kova.md, etapa 1) contra la pila LOCAL con `supabase functions serve
 * --env-file supabase/functions/test.env`. Se saltea sin SUPABASE_URL / SUPABASE_ANON_KEY /
 * SUPABASE_SERVICE_ROLE_KEY. La service role solo se usa acá para crear los dos usuarios de prueba
 * con los ids fijos que habilita test.env; la función nunca la usa.
 */
import { createHash, randomBytes } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addDays, localDate, newId } from '@kova/domain';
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
  const TZ = 'America/Argentina/Buenos_Aires';
  const today = localDate(new Date(), TZ);
  const day = addDays(today, -10);

  beforeAll(async () => {
    a = await fixedUser(ID_A, 'a');
    b = await fixedUser(ID_B, 'b');
    stranger = createKovaClient({ url: URL!, anonKey: ANON! });
    const email = `it-mcp-x-${Date.now()}@kova.test`;
    await stranger.auth.signUp(email, PASSWORD);
    const s = await stranger.auth.signIn(email, PASSWORD);
    strangerToken = (s as { session: { access_token: string } }).session.access_token;
    for (const [u, kg] of [[a, 71.5], [b, 92.3]] as const) {
      await u.c.profile.updatePreferences({ time_zone: TZ });
      await u.c.body.record([{ id: newId(), metric: 'weight_kg', value: kg, measured_at: `${day}T12:00:00Z` }]);
    }
  });

  afterAll(async () => {
    for (const id of [ID_A, ID_B]) await admin(`users/${id}`, { method: 'DELETE' }).catch(() => undefined);
    await stranger?.account.delete().catch(() => undefined);
  });

  it('sin token o con un token inválido responde 401 y dice dónde loguearse', async () => {
    for (const t of [null, 'no-es-un-token']) {
      const res = await fetch(`${URL}/functions/v1/mcp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', ...(t ? { Authorization: `Bearer ${t}` } : {}) },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }),
      });
      expect(res.status).toBe(401);
      expect(res.headers.get('www-authenticate')).toContain(`resource_metadata="${URL}/functions/v1/mcp/.well-known/oauth-protected-resource"`);
    }
  });

  it('publica los metadatos del recurso protegido sin token', async () => {
    const res = await fetch(`${URL}/functions/v1/mcp/.well-known/oauth-protected-resource`);
    expect(res.status).toBe(200);
    const m = await res.json();
    expect(m.resource).toBe(`${URL}/functions/v1/mcp`);
    expect(m.authorization_servers).toEqual([`${URL}/auth/v1`]);
  });

  it('flujo OAuth completo: cliente, consentimiento, token y conector', async () => {
    const redirect = 'https://claude.ai/api/mcp/auth_callback';
    const created = await (await admin('oauth/clients', {
      method: 'POST',
      body: JSON.stringify({ client_name: 'Prueba MCP', redirect_uris: [redirect], client_type: 'confidential', token_endpoint_auth_method: 'client_secret_post' }),
    })).json();
    expect(created.client_id).toBeTruthy();
    try {
      const verifier = randomBytes(32).toString('base64url');
      const challenge = createHash('sha256').update(verifier).digest('base64url');
      const q = new URLSearchParams({
        response_type: 'code', client_id: created.client_id, redirect_uri: redirect, state: 'abc123',
        code_challenge: challenge, code_challenge_method: 'S256', scope: 'email',
      });
      const authz = await fetch(`${URL}/auth/v1/oauth/authorize?${q}`, { redirect: 'manual' });
      expect(authz.status).toBeGreaterThanOrEqual(300);
      const consent = new globalThis.URL(authz.headers.get('location')!);
      expect(consent.pathname).toBe('/oauth/consent');
      const authorizationId = consent.searchParams.get('authorization_id')!;

      const details = await a.c.supabase.auth.oauth.getAuthorizationDetails(authorizationId);
      expect(details.error).toBeNull();
      expect(details.data && 'authorization_id' in details.data && details.data.client.name).toBe('Prueba MCP');
      expect(details.data && 'authorization_id' in details.data && details.data.redirect_uri).toBe(redirect);

      const approved = await a.c.supabase.auth.oauth.approveAuthorization(authorizationId);
      expect(approved.error).toBeNull();
      const back = new globalThis.URL(approved.data!.redirect_url);
      expect(`${back.origin}${back.pathname}`).toBe(redirect);
      expect(back.searchParams.get('state')).toBe('abc123');

      const tokenRes = await fetch(`${URL}/auth/v1/oauth/token`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          grant_type: 'authorization_code', code: back.searchParams.get('code')!, redirect_uri: redirect,
          code_verifier: verifier, client_id: created.client_id, client_secret: created.client_secret,
        }),
      });
      expect(tokenRes.status).toBe(200);
      const tok = await tokenRes.json();
      expect(tok.refresh_token).toBeTruthy();
      const claims = JSON.parse(Buffer.from(tok.access_token.split('.')[1], 'base64url').toString());
      expect(claims.client_id).toBe(created.client_id);
      expect(claims.sub).toBe(ID_A);

      const t = await call(tok.access_token, 'tendencia_corporal', { desde: addDays(today, -30) });
      expect(t.peso_kg.map((x: { valor: number }) => x.valor)).toEqual([71.5]);
    } finally {
      await admin(`oauth/clients/${created.client_id}`, { method: 'DELETE' });
    }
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
    const ta = await call(a.token, 'tendencia_corporal', { desde: addDays(today, -30) });
    const tb = await call(b.token, 'tendencia_corporal', { desde: addDays(today, -30) });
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
    expect(await call(a.token, 'meta_del_dia')).toEqual({ fecha: today, meta: null, nota: 'No hay plan de comidas cargado.' });
  });

  it('rechaza rangos de más de 93 días y «desde» de más de 366 días para atrás', async () => {
    const r = await mcp(a.token, 'tools/call', { name: 'resumen', arguments: { desde: addDays(today, -120), hasta: today } });
    expect(r.body.result.isError).toBe(true);
    for (const name of ['tendencia_corporal', 'historial_ejercicio']) {
      const old = await mcp(a.token, 'tools/call', { name, arguments: { ejercicio: 'Peso muerto', desde: addDays(today, -400) } });
      expect(old.body.result.isError).toBe(true);
      expect(old.body.result.content[0].text).toContain('366');
    }
  });

  it('trae más de 1000 filas (pagina)', async () => {
    // 1100 pesos de B, uno por hora en los últimos ~46 días; más el de beforeAll.
    const start = Date.parse(`${addDays(today, -60)}T12:00:00Z`);
    const rows = Array.from({ length: 1100 }, (_, i) => ({
      id: newId(), metric: 'weight_kg' as const, value: 80 + (i % 10) / 10, measured_at: new Date(start + i * 3_600_000).toISOString(),
    }));
    for (let i = 0; i < rows.length; i += 500) await b.c.body.record(rows.slice(i, i + 500));
    const t = await call(b.token, 'tendencia_corporal', { desde: addDays(today, -61) });
    expect(t.peso_kg).toHaveLength(1101);
    expect(new Set(t.peso_kg.map((x: { fecha: string; valor: number }) => `${x.fecha}|${x.valor}`)).size).toBeGreaterThan(1);
  }, 60_000);
});
