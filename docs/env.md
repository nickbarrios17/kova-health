# Environment variables

| Name | Where | Secret? | Purpose |
| --- | --- | --- | --- |
| `SUPABASE_URL` | web, mobile, watch, tests | no | Project API URL (`http://127.0.0.1:54321` locally) |
| `SUPABASE_ANON_KEY` | web, mobile, watch, tests | no (public; RLS protects data) | Client API key |
| `SUPABASE_SERVICE_ROLE_KEY` | **Edge Functions only** (injected automatically by Supabase) | **yes** | Privileged admin operations (`delete-account`). Never in a client bundle, never committed. |
| `MAILPIT_URL` | integration tests | no | Local email inbox (`http://127.0.0.1:54324`) for password-recovery tests |
| `EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_ANON_KEY` | `apps/mobile/.env` (gitignored) | no | Embedded in the mobile app at build time |
| `SUPABASE_URL`, `SUPABASE_ANON_KEY` | `apps/watch/secrets.properties` (gitignored) | no | Embedded in the watch app as BuildConfig fields |
| `SUPABASE_DB_PASSWORD` | `supabase/.env.remote` (gitignored) | **yes** | `supabase db push` to the cloud project; never in apps |
| `KOVA_CXX_DIR` | shell, at `expo prebuild` time | no | Short CMake staging dir on Windows (docs/android.md) |

Los nombres `…ANON_KEY` y `…SERVICE_ROLE_KEY` se mantienen aunque ahora guarden las claves nuevas (`sb_publishable_…` y `sb_secret_…`): cambiarlos obligaría a tocar GitHub, Vercel, el reloj y las compilaciones a la vez.

## Claves nuevas de Supabase

Supabase va a retirar las claves `anon` y `service_role` a principios de 2027 (sin fecha exacta: [guía oficial](https://supabase.com/docs/guides/getting-started/migrating-to-new-api-keys)). El código acepta las dos: las Edge Functions leen primero las nuevas (`supabase/functions/_shared/keys.ts`) y los workflows mandan una clave `sb_…` solo en `apikey`. El CI corre todos los tests de integración con las nuevas.

Por entorno, primero **prueba** y después **oficial**:

1. En el panel, Settings → API Keys: si no hay claves «Publishable and secret», crearlas. No afecta a las viejas.
2. Desplegar las cinco Edge Functions.
3. `.\scripts\migrar-claves.ps1 prueba` (u `oficial`): guarda las claves en GitHub y Vercel sin mostrarlas.
4. Publicar: el workflow «Mobile release» de esa rama (sale por aire) y un despliegue nuevo de la web.
5. Revisar que anden la app, la web, «Keep Supabase awake» y «Copiar mis datos a Prueba».
6. Solo oficial: poner la clave pública nueva en `apps/watch/secrets.properties` y `apps/mobile/.env`, y reinstalar la app del reloj. **El reloj no se actualiza por aire**: si las viejas se apagan antes, deja de sincronizar.
7. Cuando todos los teléfonos tengan la versión nueva, desactivar las viejas en el mismo panel. Se puede volver atrás. No tocar la clave JWT heredada (HS256).

`config.toml` necesita la CLI de Supabase 3.8 o más nueva: usá `npx supabase@3.8.0 …`, o actualizá la instalada con `scoop update supabase`. `setup-releases.ps1` y `setup-staging.ps1` todavía guardan las claves viejas: si volvés a correrlos, corré después `migrar-claves.ps1`.

Local values come from `supabase status`. Copy `.env.example` to `.env.local`, which is gitignored.

Framework prefixes for Phase 5: Next.js exposes `NEXT_PUBLIC_SUPABASE_URL` / `NEXT_PUBLIC_SUPABASE_ANON_KEY`, and Expo exposes `EXPO_PUBLIC_…`. **Only the URL and anon key** may get those prefixes.
