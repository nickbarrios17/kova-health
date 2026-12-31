import { describe, expect, it, vi } from 'vitest';
import { allowedOrigins, clientIp, corsHeaders, handler, HttpError, readJson, requireUser, takeLimits } from '../../../supabase/functions/_shared/http.js';

const PROD = 'https://oxfucatgikqbwowtgkow.supabase.co', TEST = 'https://nvegmmpovtytrmdhgvlh.supabase.co', LOCAL = 'http://kong:8000';
const WEB = 'https://kova-health.vercel.app';
const env = (n: string) => (n === 'SUPABASE_URL' ? PROD : undefined);
const post = (body: string, headers: Record<string, string> = {}) => new Request('https://f.example/x', { method: 'POST', body, headers });
const token = (claims: object) => 'Bearer x.' + btoa(JSON.stringify(claims)) + '.y';

describe('CORS de las Edge Functions', () => {
  it('solo mis dominios, cada proyecto con los suyos', () => {
    expect(corsHeaders(WEB, PROD)['Access-Control-Allow-Origin']).toBe(WEB);
    for (const [o, u] of [['https://evil.example', PROD], ['http://localhost:3000', PROD], [WEB, TEST], [null, PROD], ['null', PROD], [WEB + '.evil.example', PROD]] as const) {
      expect(corsHeaders(o, u)).not.toHaveProperty('Access-Control-Allow-Origin');
    }
    expect(corsHeaders('http://localhost:3000', LOCAL)['Access-Control-Allow-Origin']).toBe('http://localhost:3000');
    expect(allowedOrigins('https://otro.supabase.co')).toEqual([]);
    expect(allowedOrigins('')).toEqual([]);
  });
});

describe('readJson', () => {
  it('lee un objeto y rechaza lo demás', async () => {
    expect(await readJson(post('{"a":1}'), 100)).toEqual({ a: 1 });
    for (const bad of ['', 'x', '[]', 'null', '3']) await expect(readJson(post(bad), 100)).rejects.toMatchObject({ status: 400 });
  });
  it('corta un cuerpo grande, aunque mienta el tamaño', async () => {
    await expect(readJson(post('{"a":"' + 'x'.repeat(200) + '"}'), 100)).rejects.toMatchObject({ status: 413 });
    await expect(readJson(post('{"a":"' + 'x'.repeat(200) + '"}', { 'content-length': '5' }), 100)).rejects.toMatchObject({ status: 413 });
  });
});

describe('requireUser', () => {
  const ok = async () => ({ data: { user: { id: 'u1' } }, error: null });
  it('pide sesión y deja afuera a las aplicaciones conectadas', async () => {
    expect(await requireUser(token({ sub: 'u1' }), ok)).toBe('u1');
    await expect(requireUser(null, ok)).rejects.toMatchObject({ status: 401 });
    await expect(requireUser(token({}), async () => ({ data: { user: null }, error: 'x' }))).rejects.toMatchObject({ status: 401 });
    await expect(requireUser(token({ client_id: 'claude' }), ok)).rejects.toMatchObject({ status: 403 });
  });
});

describe('takeLimits', () => {
  const lim = [{ name: 'a', max: 2, seconds: 60 }];
  it('suma por persona y por IP, sin guardar la IP', async () => {
    const rpc = vi.fn(async () => ({ data: 0, error: null }));
    await takeLimits({ rpc }, post('{}', { 'cf-connecting-ip': '203.0.113.7' }), 'u1', lim, lim, 'sal');
    const args = (rpc.mock.calls[0] as unknown as [string, { p_keys: string[] }])[1];
    expect(args.p_keys[0]).toBe('u:u1:a');
    expect(args.p_keys[1]).toMatch(/^ip:[0-9a-f]{24}:a$/);
    expect(JSON.stringify(args)).not.toContain('203.0.113.7');
  });
  it('responde 429 con la espera, y deja pasar si la base falla', async () => {
    await expect(takeLimits({ rpc: async () => ({ data: 12, error: null }) }, post('{}'), 'u1', lim)).rejects.toMatchObject({ status: 429, headers: { 'Retry-After': '12' } });
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await expect(takeLimits({ rpc: async () => ({ data: null, error: { message: 'x' } }) }, post('{}'), 'u1', lim)).resolves.toBeUndefined();
    log.mockRestore();
  });
  it('le cree a Cloudflare antes que a x-forwarded-for', () => {
    expect(clientIp(new Headers({ 'x-forwarded-for': '1.1.1.1, 2.2.2.2', 'cf-connecting-ip': '3.3.3.3' }))).toBe('3.3.3.3');
  });
});

describe('handler', () => {
  it('no cuenta detalles de un error inesperado', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const res = await handler('t', async () => { throw new Error('relation "secreta" does not exist'); }, env)(post('{}', { Origin: WEB }));
    expect(res.status).toBe(500);
    expect(await res.text()).not.toContain('secreta');
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe(WEB);
    log.mockRestore();
  });
  it('devuelve los errores previstos y solo acepta POST', async () => {
    const h = handler('t', async () => { throw new HttpError(429, 'RATE_LIMITED', 'x', { 'Retry-After': '3' }); }, env);
    const res = await h(post('{}'));
    expect([res.status, res.headers.get('Retry-After')]).toEqual([429, '3']);
    expect((await h(new Request('https://f.example/x'))).status).toBe(405);
    expect((await h(new Request('https://f.example/x', { method: 'OPTIONS' }))).status).toBe(200);
  });
});
