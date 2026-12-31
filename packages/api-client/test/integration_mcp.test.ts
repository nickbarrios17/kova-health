/**
 * Conector MCP (plan-mcp-kova.md, etapa 1) contra la pila LOCAL con `supabase functions serve
 * --env-file supabase/functions/test.env`. Se saltea sin SUPABASE_URL / SUPABASE_ANON_KEY /
 * SUPABASE_SERVICE_ROLE_KEY. La service role solo se usa acá para crear los dos usuarios de prueba
 * con los ids fijos que habilita test.env; la función nunca la usa.
 */
import { createHash, randomBytes } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addDays, localDate, newId } from '@kova/domain';
import { createClient } from '@supabase/supabase-js';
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

/** Registra un cliente OAuth de prueba, aprueba como `user` y devuelve sus tokens. */
async function oauthToken(user: KovaClient) {
  const redirect = 'https://claude.ai/api/mcp/auth_callback';
  const created = await (await admin('oauth/clients', {
    method: 'POST',
    body: JSON.stringify({ client_name: 'Prueba MCP', redirect_uris: [redirect], client_type: 'confidential', token_endpoint_auth_method: 'client_secret_post' }),
  })).json();
  const cleanup = async () => { await admin(`oauth/clients/${created.client_id}`, { method: 'DELETE' }); };
  const verifier = randomBytes(32).toString('base64url');
  const challenge = createHash('sha256').update(verifier).digest('base64url');
  const q = new URLSearchParams({
    response_type: 'code', client_id: created.client_id, redirect_uri: redirect, state: 'abc123',
    code_challenge: challenge, code_challenge_method: 'S256', scope: 'email',
  });
  const authz = await fetch(`${URL}/auth/v1/oauth/authorize?${q}`, { redirect: 'manual' });
  const consent = new globalThis.URL(authz.headers.get('location')!);
  expect(consent.pathname).toBe('/oauth/consent');
  const authorizationId = consent.searchParams.get('authorization_id')!;
  const details = await user.supabase.auth.oauth.getAuthorizationDetails(authorizationId);
  expect(details.data && 'authorization_id' in details.data && details.data.redirect_uri).toBe(redirect);
  const approved = await user.supabase.auth.oauth.approveAuthorization(authorizationId);
  const back = new globalThis.URL(approved.data!.redirect_url);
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
  return { access: tok.access_token as string, refresh: tok.refresh_token as string, clientId: created.client_id as string, secret: created.client_secret as string, cleanup };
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
    const o = await oauthToken(a.c);
    try {
      const claims = JSON.parse(Buffer.from(o.access.split('.')[1]!, 'base64url').toString());
      expect(claims.client_id).toBe(o.clientId);
      expect(claims.sub).toBe(ID_A);
      const t = await call(o.access, 'tendencia_corporal', { desde: addDays(today, -30) });
      expect(t.peso_kg.map((x: { valor: number }) => x.valor)).toEqual([71.5]);
    } finally {
      await o.cleanup();
    }
  });

  it('con un token OAuth no se escribe nada; la app sí', async () => {
    const o = await oauthToken(a.c);
    try {
      const asApp = createClient(URL!, ANON!, { global: { headers: { Authorization: `Bearer ${o.access}` } }, auth: { persistSession: false } });
      const row = { id: newId(), metric: 'weight_kg', value: 70, measured_at: `${day}T15:00:00Z`, time_zone: TZ, local_date: day };
      const ins = await asApp.from('body_measurements').insert(row);
      expect(ins.error?.code).toBe('42501');
      const rpc = await asApp.rpc('record_body_measurements', { p_rows: [{ ...row, id: newId() }] });
      expect(rpc.error?.code).toBe('42501');
      const upd = await asApp.from('body_measurements').update({ value: 1 }).eq('metric', 'weight_kg').select();
      expect(upd.data ?? []).toHaveLength(0);
      const del = await asApp.from('body_measurements').delete().eq('metric', 'weight_kg').select();
      expect(del.data ?? []).toHaveLength(0);
      const definer = await asApp.rpc('create_invite', { p_kind: 'friend' });
      expect(definer.error?.code).toBe('42501');
      // Pedidos reales: si el bloqueo fallara, delete-account borraría al usuario y el resto del test lo notaría.
      const bodies: Record<string, unknown> = { 'delete-account': { confirm: 'DELETE' }, 'food-barcode': { code: '7790000000000' }, 'food-ai': { mode: 'text', text: 'una manzana' } };
      for (const [fn, body] of Object.entries(bodies)) {
        const r = await fetch(`${URL}/functions/v1/${fn}`, {
          method: 'POST', headers: { Authorization: `Bearer ${o.access}`, apikey: ANON!, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
        });
        expect(r.status, fn).toBe(403);
      }
      // Sigue leyendo, y nada cambió: la app ve su peso y sigue escribiendo.
      expect((await asApp.from('body_measurements').select('value').eq('metric', 'weight_kg')).data).toEqual([{ value: 71.5 }]);
      const h = await a.c.body.history('weight_kg', 10);
      expect(h.map((x: { value: unknown }) => Number(x.value))).toEqual([71.5]);
      expect(await a.c.body.record([{ id: newId(), metric: 'waist_cm', value: 85, measured_at: `${day}T16:00:00Z` }])).toBe(1);
    } finally {
      await o.cleanup();
    }
  });

  it('con un token OAuth no se cambia la contraseña; un enlace de recuperación sí la cambia', async () => {
    // Cuenta propia: cambiar la contraseña cierra las demás sesiones.
    const u = createKovaClient({ url: URL!, anonKey: ANON! });
    const email = `it-mcp-pw-${Date.now()}@kova.test`;
    await u.auth.signUp(email, PASSWORD);
    await u.auth.signIn(email, PASSWORD);
    const o = await oauthToken(u);
    const put = (token: string, body: unknown) => fetch(`${URL}/auth/v1/user`, {
      method: 'PUT', headers: { apikey: ANON!, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
    try {
      const taken = await put(o.access, { password: 'robada-1234' });
      expect(taken.status).toBeGreaterThanOrEqual(400);
      const wrong = await put(o.access, { password: 'robada-1234', current_password: 'no-es-esta-1' });
      expect(wrong.status).toBeGreaterThanOrEqual(400);
      const c = createKovaClient({ url: URL!, anonKey: ANON! });
      await c.auth.signIn(email, PASSWORD); // sigue siendo la de siempre

      const link = await (await admin('generate_link', { method: 'POST', body: JSON.stringify({ type: 'recovery', email }) })).json();
      const back = createKovaClient({ url: URL!, anonKey: ANON! });
      const v = await back.supabase.auth.verifyOtp({ type: 'recovery', token_hash: link.hashed_token });
      expect(v.error).toBeNull();
      await back.auth.updatePassword('nueva-pass-1234');
      await c.auth.signIn(email, 'nueva-pass-1234');
      await c.account.delete();
    } finally {
      await o.cleanup();
    }
  });

  it('entrenador: sin permiso no cambia nada; con permiso corrige, registra y deshace', async () => {
    const o = await oauthToken(a.c);
    const fails = async (name: string, args: Record<string, unknown>) => {
      const r = await mcp(o.access, 'tools/call', { name, arguments: args });
      expect(r.body.result.isError, name).toBe(true);
      return r.body.result.content[0].text as string;
    };
    try {
      const itemId = newId(), rutinaId = newId();
      await a.c.nutrition.logFood({ id: itemId, local_date: today, slot: 'lunch', quantity: 1, name: 'Milanesa', kcal: 900, protein_g: 40, carbs_g: 50, fat_g: 60, estimated: true });
      const cat = await a.c.exercises.catalog();
      const id = (n: string) => cat.find((e) => e.name === n && e.owner_id == null)!.id;
      await a.c.routines.save({ id: rutinaId, name: 'Pecho', notes: 'me molesta el hombro', schedule_days: [1], items: [
        { exercise_id: id('Press de banca'), target_sets: 4, target_reps_min: 8, target_reps_max: 10, target_rest_s: 90, target_load_kg: 60, notes: 'lento' },
        { exercise_id: id('Extensión de tríceps en polea'), target_sets: 3 },
      ] });
      const ses = await a.c.workouts.start({ id: newId(), routine_id: rutinaId });
      const full = await a.c.workouts.get(ses.id) as { workout_session_exercises: Array<{ id: string }> };
      await a.c.workouts.recordSet({ id: newId(), session_exercise_id: full.workout_session_exercises[0]!.id, set_index: 0, weight_kg: 600, reps: 8, set_type: 'working' });
      await a.c.workouts.transition({ id: ses.id, action: 'complete' });
      await a.c.workouts.updateNotes(ses.id, 'Dormí mal, me costó');

      // Lee con detalle.
      const [almuerzo] = await call(o.access, 'comidas', { desde: today });
      expect(almuerzo).toMatchObject({ fecha: today, comida: 'almuerzo', alimentos: [{ id: itemId, nombre: 'Milanesa', kcal: 900, fuente: 'estimado' }] });
      const com = await call(o.access, 'comentarios');
      expect(com.entrenos).toEqual([{ fecha: today, entreno: 'Pecho', comentario: 'Dormí mal, me costó' }]);
      expect(com.rutinas).toEqual([{ rutina: 'Pecho', comentario: 'me molesta el hombro' }]);
      const [ent] = await call(o.access, 'entrenamientos', { desde: today, con_ids: true });
      expect(ent.comentario).toBe('Dormí mal, me costó');
      const busca = await call(o.access, 'buscar_ejercicio', { musculo: 'pecho', texto: 'mancuernas' });
      expect(busca.ejercicios.map((e: { nombre: string }) => e.nombre)).toContain('Press de banca con mancuernas');

      // Sin permiso, nada se mueve.
      expect(await fails('corregir_comida', { id: itemId, kcal: 600, motivo: 'era al horno' })).toContain('Dejar que Claude edite');
      const direct = createClient(URL!, ANON!, { global: { headers: { Authorization: `Bearer ${o.access}` } }, auth: { persistSession: false } });
      expect((await direct.from('connector_settings').insert({ can_edit: true })).error?.code).toBe('42501');

      await a.c.connector.setCanEdit(true);
      const c1 = await call(o.access, 'corregir_comida', { id: itemId, kcal: 600, motivo: 'era al horno' });
      expect(c1).toMatchObject({ hecho: 'Milanesa: 900 → 600 kcal', antes: { kcal: 900 }, despues: { kcal: 600, data_source: 'estimated' } });
      await call(o.access, 'corregir_serie', { id: ent.ejercicios[0].series[0].id, kg: 60, motivo: 'un cero de más' });
      await call(o.access, 'agregar_comida', { fecha: today, comida: 'cena', nombre: 'Sopa', kcal: 200, proteina_g: 8, carbos_g: 30, grasa_g: 5, motivo: 'se la olvidó' });
      expect(await fails('cambiar_ejercicio', { rutina_id: rutinaId, sacar: 'Press de banca', poner: 'Press inventado', motivo: 'hombro' })).toContain('No hay un ejercicio');
      const c2 = await call(o.access, 'cambiar_ejercicio', { rutina_id: rutinaId, sacar: 'press de banca', poner: 'Press de banca con mancuernas', reps_min: 10, reps_max: 12, motivo: 'cuidar el hombro' });
      expect(c2.hecho).toBe('Pecho: Press de banca → Press de banca con mancuernas');
      const [rut] = await call(o.access, 'rutinas');
      expect(rut.ejercicios).toMatchObject([
        { nombre: 'Press de banca con mancuernas', series: 4, reps_min: 10, reps_max: 12, descanso_s: 90, kg: null, notas: null },
        { nombre: 'Extensión de tríceps en polea', series: 3 },
      ]);
      await call(o.access, 'guardar_rutina', { nombre: 'Pierna', dias: [3], ejercicios: [{ ejercicio: 'prensa de piernas', series: 4, reps_min: 10, reps_max: 12, kg: 100 }], motivo: 'faltaba pierna' });

      // La app ve lo mismo, con el registro, y puede deshacer.
      const day0 = await a.c.nutrition.day(today) as Array<{ slot: string; meal_items: Array<{ name: string; kcal: number }> }>;
      expect(day0.flatMap((m) => m.meal_items.map((i) => [i.name, Number(i.kcal)]))).toEqual(expect.arrayContaining([['Milanesa', 600], ['Sopa', 200]]));
      const cambios = await a.c.connector.changes();
      expect(cambios).toHaveLength(5);
      expect(cambios.at(-1)).toMatchObject({ title: 'Milanesa: 900 → 600 kcal', reason: 'era al horno', undone_at: null });
      await a.c.connector.undo(cambios.at(-1)!.id);
      await call(o.access, 'deshacer_cambio', { cambio_id: c2.cambio_id });
      const back = await call(o.access, 'rutinas');
      expect(back.find((r: { nombre: string }) => r.nombre === 'Pecho').ejercicios[0]).toMatchObject({ nombre: 'Press de banca', kg: 60, notas: 'lento' });
      expect((await call(o.access, 'comidas', { desde: today }))[0].alimentos[0].kcal).toBe(900);

      await a.c.connector.setCanEdit(false);
      expect(await fails('quitar_comida', { id: itemId, motivo: 'prueba' })).toContain('apagada');
    } finally {
      await o.cleanup();
    }
  }, 30_000);

  it('revocar el acceso corta el token y el refresh', async () => {
    const o = await oauthToken(a.c);
    try {
      await call(o.access, 'rutinas');
      const grants = await a.c.supabase.auth.oauth.listGrants();
      expect((grants.data ?? []).some((g) => g.client.id === o.clientId)).toBe(true);
      const rev = await a.c.supabase.auth.oauth.revokeGrant({ clientId: o.clientId });
      expect(rev.error).toBeNull();
      expect((await mcp(o.access, 'tools/list')).status).toBe(401);
      const refreshed = await fetch(`${URL}/auth/v1/oauth/token`, {
        method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: o.refresh, client_id: o.clientId, client_secret: o.secret }),
      });
      expect(refreshed.status).toBeGreaterThanOrEqual(400);
    } finally {
      await o.cleanup();
    }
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
