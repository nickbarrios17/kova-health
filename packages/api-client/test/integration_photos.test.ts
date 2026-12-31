/** Fotos de progreso contra la pila LOCAL. Se saltea sin SUPABASE_URL / SUPABASE_ANON_KEY. */
import { createClient } from '@supabase/supabase-js';
import { newId } from '@kova/domain';
import { describe, expect, it } from 'vitest';
import { createKovaClient, type KovaClient } from '../src/index.js';

const URL = process.env.SUPABASE_URL;
const ANON = process.env.SUPABASE_ANON_KEY;
const SECRET = process.env.SUPABASE_SERVICE_ROLE_KEY;
const PASSWORD = 'test-pass-1234';
const jpeg = () => new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 0xff, 0xd9]).buffer;

async function newUser(tag: string): Promise<KovaClient> {
  const c = createKovaClient({ url: URL!, anonKey: ANON!, retry: { baseDelayMs: 50 } });
  const email = `it-${tag}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@kova.test`;
  await c.auth.signUp(email, PASSWORD);
  await c.auth.signIn(email, PASSWORD);
  return c;
}

describe.skipIf(!URL || !ANON || !SECRET)('Fotos de progreso (pila local)', () => {
  it('sube, lista con enlace firmado, aísla, borra, y la cuenta borrada no deja archivos', async () => {
    const [a, b] = await Promise.all([newUser('pha'), newUser('phb')]);
    const admin = createClient(URL!, SECRET!, { auth: { persistSession: false } }).storage.from('progress-photos');
    const me = (await a.supabase.auth.getUser()).data.user!.id;
    try {
      const [p1, p2] = [newId(), newId()];
      await a.photos.add({ id: p1, taken_on: '2026-12-01', pose: 'front', jpeg: jpeg() });
      await a.photos.add({ id: p2, taken_on: '2026-12-31', pose: 'front', jpeg: jpeg() });
      const list = await a.photos.list();
      expect(list.map((p) => p.id)).toEqual([p2, p1]);
      const res = await fetch(list[0]!.url!);
      expect(res.status).toBe(200);
      expect(new Uint8Array(await res.arrayBuffer())).toEqual(new Uint8Array(jpeg()));
      // Sin firma no se ve.
      expect((await fetch(`${URL}/storage/v1/object/public/progress-photos/${me}/${p1}`)).status).not.toBe(200);

      expect(await b.photos.list()).toEqual([]);
      expect((await b.supabase.storage.from('progress-photos').createSignedUrl(`${me}/${p1}`, 60)).error).toBeTruthy();
      await b.supabase.storage.from('progress-photos').remove([`${me}/${p1}`]);
      expect((await admin.list(me)).data).toHaveLength(2);

      // Un archivo que no sube no deja la fila.
      await expect(a.photos.add({ id: newId(), taken_on: '2026-12-31', pose: 'side', jpeg: new ArrayBuffer(11 * 1024 * 1024) })).rejects.toBeTruthy();
      expect(await a.photos.list()).toHaveLength(2);

      // El recordatorio ve la última foto y solo las mediciones propias.
      const m = (local_date: string, value: number) => ({ id: newId(), metric: 'weight_kg' as const, value, measured_at: `${local_date}T12:00:00Z`, time_zone: 'UTC', source: 'manual' as const });
      await a.body.record([m('2026-12-31', 80)]);
      const r = await a.photos.reminderData('2026-12-31');
      expect(r).toMatchObject({ lastPhoto: '2026-12-31', rows: [{ metric: 'weight_kg', local_date: '2026-12-31', value: 80 }] });
      expect(await b.photos.reminderData('2026-12-31')).toMatchObject({ lastPhoto: null, rows: [] });

      // El perfil derecho va aparte del izquierdo.
      const der = newId();
      await a.photos.add({ id: der, taken_on: '2026-12-30', pose: 'side_right', jpeg: jpeg() });
      expect((await a.photos.list()).find((p) => p.id === der)?.pose).toBe('side_right');
      await a.photos.remove(der);

      await a.photos.remove(p1);
      expect((await a.photos.list()).map((p) => p.id)).toEqual([p2]);
      expect((await admin.list(me)).data!.map((f) => f.name)).toEqual([p2]);
    } finally {
      await Promise.allSettled([a.account.delete(), b.account.delete()]);
    }
    expect((await admin.list(me)).data).toEqual([]);
  }, 30_000);
});
