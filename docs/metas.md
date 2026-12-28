# Metas 2027: plan

Estado: las tres etapas hechas. Salen a la oficial con el lanzamiento del 28/12/2026. El mockup está en `design/prototypes/metas-2027/index.html`.

## Qué se construye

Cada persona elige sus metas del año, con una racha general por semana, insignias y recompensas que escribe ella misma. Se ve en una tarjeta de **Hoy** y en **Progreso → Metas 2027**.

## Reglas

| Tema | Regla |
|---|---|
| Semana | De lunes a domingo, en la zona horaria del usuario. 2027 tiene 52 semanas: la primera empieza el lunes 4 de enero |
| Avance de una meta | Días cumplidos ÷ días planeados, con tope en 100 %. Si planeaste 3 días, esos 3 son el 100 % |
| Avance de la semana | Promedio simple de todas las metas activas |
| Racha | Una sola. Sigue si la semana cierra en 70 % o más |
| Colores | Verde 100 %, amarillo 70 a 99 %, rojo menos de 70 %. La semana en curso queda violeta hasta llegar al 70 % |
| Revancha | Si la semana cierra abajo del 70 %, la siguiente al 100 % recupera la racha. Una por mes |
| Semanas seguidas de una meta | Dato secundario. Desbloquean su recompensa a las 4, 8 o 12 semanas |
| Cintura | Opcional. Cuenta por medirse una vez por semana; la recompensa sale al llegar al objetivo con la tendencia de 4 semanas |
| Días seguidos | Días con al menos una meta cumplida. Solo para insignias |

Casos que el mockup no muestra:

- **Meta creada a mitad de semana:** empieza a contar el lunes siguiente. Lo que se haga antes se ve, pero no puede cortar la racha.
- **Meta automática creada en enero:** cuenta desde el lunes 4, porque los datos ya estaban. Desde febrero, desde el lunes siguiente: si no, una meta creada en junio traería meses en rojo. Tampoco cuenta para atrás si ya hubo una igual en el año.
- **Cambiar o quitar una meta:** rige desde el lunes siguiente. Las semanas cerradas no se reescriben, igual que hoy con los hábitos.
- **Dos entrenos el mismo día:** cuentan como un día.
- **Datos que llegan tarde** (el reloj sincroniza el lunes): la semana cerrada se recalcula y la racha puede salvarse.
- **Insignias y recompensas ganadas:** no se quitan, aunque después se borre un dato.
- **Proteína:** el día cuenta al llegar al 90 % de la meta de proteína de ese día.

## Sobre qué se apoya

| Meta | De dónde sale | ¿Ya existe? |
|---|---|---|
| Entrenar | `daily_summaries.workouts_completed` (Kova y reloj, sin duplicar) | Sí |
| Proteína | `daily_summaries.protein_g` contra `protein_goal_g` | Sí |
| Pasos | `daily_summaries.steps` | Sí |
| Cintura | `body_measurements` | Sí |
| Manual | `habits`, `habit_schedules` y `habit_logs` | Sí. La base ya acepta hábitos semanales; la app hoy solo crea diarios |

Una meta manual es un hábito semanal enlazado. Se marca una vez y se ve en los dos lados, también sin conexión, porque los hábitos ya usan la cola de envíos.

La racha, los colores y la revancha **se calculan, no se guardan**. Así no quedan mal cuando un dato llega tarde.

## Etapa 1: metas, racha y semáforo

Llega por actualización automática (OTA).

1. **Base de datos**, una migración:
   - `year_goals`: año, tipo, hábito enlazado, objetivo, recompensa y orden.
   - `year_goal_targets`: días por semana con fecha desde la que rigen.
   - `year_goal_days(año)`: por meta y día, si se cumplió y si hay datos. `daily_summaries` llega hasta 93 días, así que el año necesita su propia consulta.
   - RLS por usuario y las políticas de solo lectura para OAuth. El test `29_mcp_solo_lectura` falla si faltan.
2. **Dominio** (`packages/domain/src/yearGoals.ts`): avance, promedio, racha, revancha y días seguidos, como funciones puras con tests de cada regla y cada caso de arriba.
3. **App:** tarjeta en Hoy, pestaña Metas 2027, crear y editar, detalle de la meta y detalle de la semana.
4. **Alrededor:** `scripts/sync-my-data.mjs` (copia a Prueba), `export_my_data`, novedades y guía de uso.

**Listo cuando:** con datos reales en Prueba, la app da la misma racha que un cálculo a mano de esas semanas, y una meta manual marcada sin conexión se sincroniza.

## Etapa 2: insignias y recompensas

También llega por OTA.

1. **Base de datos:** `year_badges` (una fila por insignia ganada) y las fechas de recompensa desbloqueada y usada.
2. **App:** las 15 insignias, el aviso de celebración y «Ya me lo di».
3. Si se ganan varias juntas, se muestran en un solo aviso.

**Listo cuando:** cada insignia se desbloquea una sola vez, aunque se use la app en dos dispositivos.

## Etapa 3: recordatorios y widgets

**Necesita instalar un APK nuevo**, porque suma código nativo. Notificaciones y widgets van en la misma versión para instalar una sola vez.

1. **Prueba técnica primero:** un aviso con botón y un widget que marca un hábito, en el emulador y en tu celular. Si la librería de widgets no anda bien con Expo 58, se decide ahí si se escriben en Kotlin.
2. **Notificaciones locales**, programadas en el teléfono, sin servidor: diaria, racha en riesgo, revancha y resumen del domingo. Una por día como máximo, nada entre las 22 y las 8, y permiso pedido recién al activar la primera.
3. **Cuatro widgets:** racha, semana, metas de hoy y año.

**Límite a saber:** los avisos se arman con lo último que vio la app. Si no la abrís en varios días, el texto puede quedar viejo. Por eso el aviso de racha en riesgo dice cifras solo si los datos son del día.

**Listo cuando:** marcar desde el aviso o el widget queda registrado una sola vez, con la app cerrada y también sin conexión.

## Orden y despliegue

Cada etapa va en su rama, con PR a develop, prueba en **Kova Health Prueba** y después master. No se mergea ni se despliega sin tu OK, y la migración de producción la corrés vos.

La etapa 1 no tiene que estar lista el 4 de enero: como todo se calcula con datos ya guardados, las metas automáticas pueden contar desde el 4 aunque se creen unos días después. Las manuales no, porque no hay registro previo.

## Fuera de este plan

- Fotos de progreso.
- Metas compartidas con amigos o con el coach.
- Pantalla en la web de escritorio y en el reloj.
- Metas 2027 en el conector de Claude.

### Reglas de la etapa 2

- Las insignias salen de `yearAwards` cada vez que se cargan las metas. La base guarda cada una una sola vez, y el aviso no vuelve a salir una vez cerrado.
- Las semanas perfectas de «5 perfectas» y «12 perfectas» son seguidas, como en el mockup.
- Una recompensa cuenta desde que se escribe: hace falta que cierre una semana con la racha pedida después de esa fecha. Así, escribirla en junio no la desbloquea por lo hecho en marzo.
- Ganada y sin usar, la recompensa no se puede cambiar. Después de «Ya me lo di» se puede poner otra.
- La de cintura pide 3 mediciones en 28 días: una sola baja puede ser un error de medida.
- La última semana de 2027 cierra el 3 de enero de 2028. Durante enero la app también revisa el año anterior, para que «2027 entero» se pueda ganar.

### Reglas de la etapa 3

**Copia del teléfono.** Cada vez que la app carga las metas guarda una copia. Los avisos y los widgets salen de ahí, así que andan con la app cerrada y sin conexión. Al cerrar sesión se borra la copia, se cancelan los avisos y los widgets piden abrir la app.

**Avisos.** Se programan 14 días y se rehacen cada vez que cambian las metas.

- Una sola hora para todos, entre las 8 y las 21. Si un día tocan varios, sale el más importante.
- El diario es solo para las metas que marcás vos, y no sale si ya están hechas. El de racha en riesgo es el jueves, si vas por debajo del 70 % y todavía se puede llegar. El de revancha es lunes y jueves. El resumen es el domingo.
- Dicen cifras solo si los datos son de ese día.
- No se pide el permiso de alarmas exactas: Android puede demorarlos hasta una hora.

**Marcar desde afuera.** El botón del aviso y el widget usan la misma cola de envíos que la app. Si ese día ya está hecho no hacen nada, así que tocar dos veces no duplica.

**Widgets.** Se redibujan al usar la app, al marcar y cada dos horas. Pasada la medianoche, el de hoy puede tardar hasta dos horas en pasar al día nuevo.

Cosas de las librerías que costaron encontrar:

- Con la app cerrada, los datos del aviso llegan como texto en `dataString` y no como objeto en `data`.
- Un SVG de widget sin `width` y `height` se dibuja en un cuadrado y sale achicado.
- Si Android cerró la app pero sigue en recientes, el enlace del widget se perdía: `plugins/withNewIntent.js` y `src/links.ts` lo guardan.

## Decidido el 27/12/2026

1. Las metas automáticas cuentan desde el lunes 4 de enero aunque se creen después.
2. Un día de proteína cuenta al llegar al 90 % de la meta.
3. La revancha pide el 100 % de todas las metas.

## Dónde está

- Reglas y cálculo: `packages/domain/src/yearGoals.ts` y su test.
- Base: `supabase/migrations/20261227000100_year_goals.sql` y `20261227000200_year_badges.sql`, con sus tests `30_year_goals` y `31_year_badges`.
- App: `apps/mobile/src/screens/Metas.tsx`, `Insignias.tsx` y `apps/mobile/src/yearGoals.ts`.
- Avisos y widgets: `packages/domain/src/yearReminders.ts` (qué aviso toca cada día) y, en `apps/mobile/src`, `metasFuera.ts` (la copia y marcar desde afuera), `avisos.ts`, `widgets.tsx`, `fondo.ts` y `screens/Avisos.tsx`.
