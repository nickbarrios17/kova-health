/** Fotos de progreso (docs/fotos.md): privadas, solo del dueño. */
import type { SupabaseClient } from '@supabase/supabase-js';

/** `side` es el perfil izquierdo. */
export type PhotoPose = 'front' | 'side' | 'side_right' | 'back';
export interface ProgressPhoto {
  id: string;
  taken_on: string;
  pose: PhotoPose;
  /** Enlace firmado, vence en una hora; null si el archivo no está. */
  url: string | null;
}

interface Deps {
  sb: SupabaseClient;
  call: <R extends { data: unknown; error: unknown }>(p: PromiseLike<R>) => Promise<NonNullable<R['data']>>;
  uid: () => Promise<string>;
}

export function createPhotos({ sb, call, uid }: Deps) {
  const bucket = () => sb.storage.from('progress-photos');
  const removeRow = (id: string) => call(sb.from('progress_photos').delete().eq('id', id).select('id'));
  return {
    /** Más nuevas primero. */
    list: async (): Promise<ProgressPhoto[]> => {
      const me = await uid();
      const rows = (await call(sb.from('progress_photos').select('id, taken_on, pose')
        .order('taken_on', { ascending: false }).order('created_at', { ascending: false }))) as Array<Omit<ProgressPhoto, 'url'>>;
      if (!rows.length) return [];
      const urls = await call(bucket().createSignedUrls(rows.map((r) => `${me}/${r.id}`), 3600));
      const byPath = new Map(urls.map((u) => [u.path, u.error ? null : u.signedUrl]));
      return rows.map((r) => ({ ...r, url: byPath.get(`${me}/${r.id}`) ?? null }));
    },
    /** `jpeg` ya viene comprimido y sin EXIF. */
    add: async (p: { id: string; taken_on: string; pose: PhotoPose; jpeg: ArrayBuffer }) => {
      const me = await uid();
      await call(sb.from('progress_photos').insert({ id: p.id, taken_on: p.taken_on, pose: p.pose }).select('id'));
      try {
        await call(bucket().upload(`${me}/${p.id}`, p.jpeg, { contentType: 'image/jpeg' }));
      } catch (e) {
        await removeRow(p.id).catch(() => undefined);
        throw e;
      }
    },
    remove: async (id: string) => {
      await call(bucket().remove([`${await uid()}/${id}`]));
      await removeRow(id);
    },
  };
}
