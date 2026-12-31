# Seguridad

Qué protege a Kova y dónde está. Las reglas de acceso a los datos viven en la base (RLS); la web y las apps nunca deciden permisos.

| Tema | Dónde |
| --- | --- |
| Cabeceras (CSP, HSTS, sin marcos ajenos) | `apps/web/securityHeaders.mjs` |
| Dominios permitidos (CORS), tamaño del pedido, límites y errores | `supabase/functions/_shared/http.ts` |
| Límites en la base y cierre de sesiones sin uso | `supabase/migrations/20261231000400_seguridad.sql` |
| A dónde se vuelve después del login | `packages/domain/src/internalPath.ts` |
| Claves | `docs/env.md` |

## Límites

Por persona: IA 10 por minuto y 40 por día; códigos de barras 30 por minuto y 500 por día; rutas 15 por minuto y 200 por día; búsqueda de lugares 60 por minuto y 500 por día; borrar la cuenta 10 por hora. Por IP: IA 30, códigos 90 y bici 180 por minuto. La IP se guarda como hash y se borra al otro día. El conector de Claude tiene su propio límite (300 cambios por día, `docs/mcp.md`).

## Sesiones

El acceso dura 1 hora y se renueva mientras se usa. Todos los días a las 06:17 UTC se cierran en el servidor las que nadie usó en 60 días (`private.expire_sessions`).

## Si agregás…

- **Un dominio de la web:** sumalo a `BY_PROJECT` en `_shared/http.ts`; si no, las funciones no responden desde ahí. Las vistas previas de otras ramas no están permitidas a propósito.
- **Un servicio externo en la web o el mapa:** sumalo a `securityHeaders.mjs`; si no, el navegador lo bloquea. El mapa y el modelo 3D heredan esa política.
- **Una versión nueva de una librería del mapa:** recalculá su hash en `packages/domain/src/cyclingMap.ts`.
- **Una Edge Function:** usá `handler`, `requireUser`, `readJson` y `takeLimits`.

## Límites conocidos

- La CSP permite scripts escritos en la página (`'unsafe-inline'`): las páginas son estáticas y Next pone los suyos sin nonce. Sí bloquea scripts y envíos a otros dominios.
- La API de Supabase (REST y Auth) responde a cualquier origen y no se puede cambiar; ahí protegen la sesión y RLS.
- `npm audit` deja avisos en `react-native-svg` (css-select) y `@expo/fingerprint` (minimatch): no tienen versión corregida compatible con Expo 58. Procesan archivos propios, no datos de otras personas.
