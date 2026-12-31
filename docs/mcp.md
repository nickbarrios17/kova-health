# Conector MCP (Claude como entrenador)

Permite que Claude consulte los datos de Kova de una cuenta habilitada y, si la persona lo prende, los corrija. Edge Function `mcp`.

- **Lee** con el token del usuario y RLS. **Edita** solo por las funciones `connector_*` y con el permiso prendido. Nunca `service_role`.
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
| `comidas` | desde, hasta (máx. 93 días) | `meals` + `meal_items`, con id y fuente del número |
| `comentarios` | desde, hasta (máx. 93 días) | notas de entrenos, ejercicios, rutinas, comidas y objetivos, y los reportes propios |
| `buscar_ejercicio` | texto y/o músculo | `exercises` (catálogo y propios) |
| `cambios` | — | `connector_changes` |

Las que escriben (todas piden un motivo, salvo deshacer):

| Herramienta | Qué hace | Función de la base |
| --- | --- | --- |
| `corregir_comida`, `agregar_comida`, `quitar_comida` | Calorías, macros, cantidad o nombre de un alimento | `connector_edit_meal_item`, `connector_add_meal_item`, `connector_remove_meal_item` |
| `cambiar_ejercicio`, `guardar_rutina` | Reemplaza un ejercicio, rehace o crea una rutina | `connector_save_routine` |
| `corregir_serie` | Peso, repeticiones, segundos o RPE | `connector_edit_set` |
| `deshacer_cambio` | Vuelve atrás un cambio | `connector_undo` |

No toca: la meta diaria, el peso, los hábitos, las metas del año, el plan de comidas ni la cuenta.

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

## Login OAuth (etapa 2)

Claude se conecta con el servidor OAuth 2.1 de Supabase Auth (beta):

1. Claude llama a la función sin token y recibe `401` con
   `WWW-Authenticate: Bearer resource_metadata="<url de la función>/.well-known/oauth-protected-resource"`.
2. Ese documento (público) dice que el servidor de autorización es `<proyecto>/auth/v1`.
3. Claude abre `/auth/v1/oauth/authorize` (con PKCE S256). Supabase manda al usuario a la Site URL + `/oauth/consent`.
4. La pantalla [`apps/web/app/oauth/consent/page.tsx`](../apps/web/app/oauth/consent/page.tsx) muestra qué cliente pide acceso, su ID,
   a qué dirección vuelve y con qué cuenta. Sin sesión, pasa por el login y vuelve con el mismo `authorization_id`.
   En el celular no se redirige a `/m`.
5. Al aprobar, Supabase vuelve a Claude con el código; Claude lo cambia por un token que trae el claim `client_id`.

- El cliente de Claude se registra a mano (Authentication → OAuth Apps), confidencial, con redirect
  `https://claude.ai/api/mcp/auth_callback`. El registro dinámico queda apagado. El secreto no se guarda en el repo.
- `MCP_PUBLIC_URL` y `MCP_AUTH_ISSUER` fijan las URLs públicas si `SUPABASE_URL` no sirve (en local es interna).
- En local, `config.toml` activa `[auth.oauth_server]`. En los proyectos se activa desde el panel: nunca `supabase config push`.
- El test de integración recorre el flujo completo: registra un cliente, aprueba, cambia el código y usa el token.

## Permiso de edición

- `connector_settings.can_edit` arranca apagado y se prende en la app (Ajustes → Claude como entrenador). El conector no
  lo puede cambiar: sus políticas también tienen `oauth_no_*`.
- Las tablas siguen cerradas para los tokens OAuth. Cada función `connector_*` arranca con
  `private.assert_connector_edit()`, filtra por dueño y anota en `connector_changes` el antes, el después y el motivo.
- Deshacer compara cómo está ahora con el «después» guardado: si alguien lo volvió a tocar, no pisa nada.
- Tope: 300 cambios por día.
- Las `instructions` del servidor le piden a Claude que avise qué va a cambiar y espere el sí. Eso es una guía, no un
  control: los controles son el permiso, el registro y deshacer.

## Aplicaciones conectadas: tablas cerradas (etapa 4)

El token que recibe Claude es del usuario, así que por fuera de la función podría usar la API directo.
Los tokens OAuth traen el claim `client_id`; con eso se bloquea:

- **Tablas:** cada tabla de `public` tiene políticas RLS `RESTRICTIVE` (`oauth_no_insert`, `oauth_no_update`,
  `oauth_no_delete`) que niegan escribir cuando `private.is_oauth()`. La app (sin `client_id`) no cambia.
- **Funciones `security definer` que escriben** (se saltean RLS): arrancan con `private.assert_not_oauth()`
  (las del entrenador, con `private.assert_connector_edit()`).
- **Storage:** no tiene políticas para usuarios; nadie escribe con un token de usuario.
- **Edge Functions que escriben** (`delete-account`, `food-ai`, `food-barcode`): responden 403 a tokens con `client_id`.
  `bike-route` solo lee.
- `29_mcp_solo_lectura.test.sql` falla si una tabla nueva no tiene las políticas o una función nueva que escribe no
  tiene el chequeo. El test de integración prueba que con un token OAuth real no se escribe nada y la app sí.

**Revocar:** el usuario revoca con `supabase.auth.oauth.revokeGrant({ clientId })` (o el admin borra el cliente).
Borra las sesiones de ese cliente: el token deja de servir en el conector (401) y el refresh falla.

**La API de Auth.** El token también sirve para `PUT /auth/v1/user`, que no pasa por la base. Con **«Require current
password»** prendido (`require_current_password`, en `config.toml` para local) cambiar la contraseña exige la actual, que
el conector no conoce; un enlace de recuperación no la pide. El test de integración lo prueba con un token OAuth real.
En los proyectos se prende a mano: Authentication → Sign In / Providers → Email. El cambio de correo pide confirmación en
los dos correos (`double_confirm_changes`). Lo que queda: cambiar el teléfono o los metadatos (la app no los usa) y
`POST /auth/v1/logout?scope=global`, que cierra las sesiones. Eso no pasa por la base, así que RLS no lo cubre, y
Supabase no tiene un hook previo a actualizar el usuario. El conector nunca llama a esa API; el token lo guarda Claude.
