// Deletes the caller's account. Privileged: uses the service role, which exists only in the
// function environment (injected by Supabase) and never in clients.
// All user data is removed by `on delete cascade` from auth.users; the photos in Storage do not
// cascade, so they go first: if that fails, nothing else is deleted and the person can retry.
import { createClient } from 'npm:@supabase/supabase-js@2.45.4';
import { publicKey, secretKey } from '../_shared/keys.ts';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });


// Las aplicaciones conectadas por OAuth (su token trae el claim client_id) son de solo lectura
// (docs/mcp.md). Se mira después de getUser(), que ya validó el token con Supabase Auth.
function isOAuthToken(authorization: string): boolean {
  try {
    const part = authorization.replace(/^Bearer\s+/i, '').split('.')[1] ?? '';
    const b64 = part.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(part.length / 4) * 4, '=');
    const claims = JSON.parse(atob(b64));
    return typeof claims.client_id === 'string' && claims.client_id !== '';
  } catch {
    return false;
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json(405, { code: 'METHOD_NOT_ALLOWED', message: 'Use POST' });

  const authorization = req.headers.get('Authorization');
  if (!authorization) return json(401, { code: 'UNAUTHENTICATED', message: 'Missing credentials' });

  let body: { confirm?: unknown } = {};
  try {
    body = await req.json();
  } catch {
    // handled below
  }
  if (body.confirm !== 'DELETE') {
    return json(400, { code: 'INVALID_INPUT', message: 'Body must be {"confirm":"DELETE"}' });
  }

  const url = Deno.env.get('SUPABASE_URL');
  const anonKey = publicKey();
  const serviceKey = secretKey();
  if (!url || !anonKey || !serviceKey) return json(500, { code: 'INTERNAL', message: 'Server misconfigured' });

  // Identify the caller from their own JWT; never from the request body.
  const asUser = createClient(url, anonKey, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false },
  });
  const { data, error } = await asUser.auth.getUser();
  if (error || !data.user) return json(401, { code: 'UNAUTHENTICATED', message: 'Invalid session' });
  if (isOAuthToken(authorization)) return json(403, { code: 'FORBIDDEN', message: 'Connected apps are read-only' });

  const admin = createClient(url, serviceKey, { auth: { persistSession: false } });
  const photos = admin.storage.from('progress-photos');
  for (let i = 0; i < 50; i++) {
    const { data: files, error: listError } = await photos.list(data.user.id, { limit: 100 });
    // Un proyecto sin el bucket todavía no tiene fotos que borrar.
    if (listError && /bucket not found/i.test(listError.message)) break;
    const { error: removeError } = listError || !files?.length ? { error: listError } : await photos.remove(files.map((f) => `${data.user.id}/${f.name}`));
    if (removeError) {
      console.error('delete-account: photos failed', removeError.message);
      return json(500, { code: 'INTERNAL', message: 'Could not delete account' });
    }
    if (!files?.length) break;
  }
  const { error: deleteError } = await admin.auth.admin.deleteUser(data.user.id);
  if (deleteError) {
    console.error('delete-account failed', deleteError.message);
    return json(500, { code: 'INTERNAL', message: 'Could not delete account' });
  }
  return json(200, { deleted: true });
});
