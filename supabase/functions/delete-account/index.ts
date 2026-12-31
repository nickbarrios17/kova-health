// Deletes the caller's account. Privileged: uses the service role, which exists only in the
// function environment (injected by Supabase) and never in clients.
// All user data is removed by `on delete cascade` from auth.users; the photos in Storage do not
// cascade, so they go first: if that fails, nothing else is deleted and the person can retry.
import { createClient } from 'npm:@supabase/supabase-js@2.118.0';
import { handler, HttpError, readJson, requireUser, takeLimits } from '../_shared/http.ts';
import { publicKey, secretKey } from '../_shared/keys.ts';

Deno.serve(handler('delete-account', async (req, json) => {
  const authorization = req.headers.get('Authorization');
  const url = Deno.env.get('SUPABASE_URL');
  const anonKey = publicKey();
  const serviceKey = secretKey();
  if (!url || !anonKey || !serviceKey) throw new Error('missing configuration');

  // Identify the caller from their own JWT; never from the request body.
  const asUser = createClient(url, anonKey, {
    global: { headers: { Authorization: authorization ?? '' } },
    auth: { persistSession: false },
  });
  const user = await requireUser(authorization, () => asUser.auth.getUser());
  const body = await readJson(req, 1024);
  if (body.confirm !== 'DELETE') throw new HttpError(400, 'INVALID_INPUT', 'Body must be {"confirm":"DELETE"}');

  const admin = createClient(url, serviceKey, { auth: { persistSession: false } });
  await takeLimits(admin, req, user, [{ name: 'delete', max: 10, seconds: 3600 }]);
  const photos = admin.storage.from('progress-photos');
  for (let i = 0; i < 50; i++) {
    const { data: files, error: listError } = await photos.list(user, { limit: 100 });
    // Un proyecto sin el bucket todavía no tiene fotos que borrar.
    if (listError && /bucket not found/i.test(listError.message)) break;
    const { error: removeError } = listError || !files?.length ? { error: listError } : await photos.remove(files.map((f) => `${user}/${f.name}`));
    if (removeError) {
      console.error('delete-account: photos failed', removeError.message);
      return json(500, { code: 'INTERNAL', message: 'Could not delete account' });
    }
    if (!files?.length) break;
  }
  const { error: deleteError } = await admin.auth.admin.deleteUser(user);
  if (deleteError) {
    console.error('delete-account failed', deleteError.message);
    return json(500, { code: 'INTERNAL', message: 'Could not delete account' });
  }
  return json(200, { deleted: true });
}));
