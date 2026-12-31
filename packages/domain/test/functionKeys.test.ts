import { describe, expect, it } from 'vitest';
import { publicKey, secretKey } from '../../../supabase/functions/_shared/keys.js';

const env = (vars: Record<string, string | undefined>) => (name: string) => vars[name];
const old = { SUPABASE_ANON_KEY: 'anon', SUPABASE_SERVICE_ROLE_KEY: 'service' };

describe('claves de las Edge Functions', () => {
  it('usa las nuevas cuando están', () => {
    const e = env({ ...old, SUPABASE_PUBLISHABLE_KEYS: '{"otra":"sb_x","default":"sb_p"}', SUPABASE_SECRET_KEYS: '{"default":"sb_s"}' });
    expect([publicKey(e), secretKey(e)]).toEqual(['sb_p', 'sb_s']);
  });
  it('sin una clave default toma la que haya', () => {
    expect(publicKey(env({ SUPABASE_PUBLISHABLE_KEYS: '{"web":"sb_w"}' }))).toBe('sb_w');
  });
  it('vuelve a las viejas si las nuevas faltan o vienen mal', () => {
    for (const bad of [{}, { SUPABASE_PUBLISHABLE_KEYS: '{}', SUPABASE_SECRET_KEYS: 'roto' }]) {
      const e = env({ ...old, ...bad });
      expect([publicKey(e), secretKey(e)]).toEqual(['anon', 'service']);
    }
    expect(publicKey(env({}))).toBe('');
  });
});
