# Conector MCP (solo lectura)

Permite que Claude consulte los datos de Kova de una cuenta habilitada. Edge Function `mcp`.

- **Solo lectura**, con el token del usuario y RLS. Nunca `service_role`.
- **Solo entran** los ids del secreto `MCP_ALLOWED_USER_IDS` (separados por coma). Si está vacío, no entra nadie.
- No se loguean datos de salud ni tokens. Lo que falta sale como `null`.

## Herramientas

| Herramienta | Entrada | Lee |
| --- | --- | --- |
| `resumen` | desde, hasta (máx. 93 días) | RPC `daily_summaries` |
| `meta_del_dia` | — (solo hoy) | `energy.today` de `@kova/api-client` (el mismo número que la app) |
| `entrenamientos` | desde, hasta (máx. 93 días) | `session_summaries` + `exercise_history` |
| `historial_ejercicio` | ejercicio, desde (máx. 366 días atrás) | `exercise_history` |
| `tendencia_corporal` | desde (máx. 366 días atrás) | `body_measurements` (peso, cintura, cuello, % grasa) |
| `rutinas` | — | `routines`, `routine_exercises` |
| `preferencias` | — | `food_preferences` |

Las fechas son locales, en la zona de `user_preferences.time_zone` (o Buenos Aires si no hay).

- `meta_del_dia` es solo para hoy: `energy.today` usa el peso y el perfil actuales, así que para otro día daría un número que la app nunca mostró. Para días pasados, `resumen` trae la meta del plan (`meta_plan_kcal`).
- Las consultas que pueden pasar de 1000 filas (el `max_rows` de PostgREST) se piden por páginas, con orden estable; el tope es 20.000 filas por consulta.
- El build usa la versión de `@supabase/supabase-js` del `package-lock.json`.

## Código generado

La CLI de Supabase no resuelve los imports `.js` → `.ts` de los paquetes de Kova. Por eso la fuente está en
`supabase/functions-src/mcp/` y `supabase/functions/mcp/index.ts` es un archivo generado con esbuild:

```
node scripts/build-functions.mjs          # regenera
node scripts/build-functions.mjs --check  # lo que corre el CI
```

## Probar en local

```
supabase start
supabase functions serve --env-file supabase/functions/test.env
npx -y @modelcontextprotocol/inspector   # Streamable HTTP → http://127.0.0.1:54321/functions/v1/mcp, header Authorization: Bearer <token>
```

`test.env` habilita solo los dos usuarios fijos que crea `packages/api-client/test/integration_mcp.test.ts`.

Pendiente (ver el plan): login OAuth para Claude, deploy a Prueba y bloquear escrituras con el token del conector.
