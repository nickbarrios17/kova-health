// Herramientas de solo lectura del conector MCP (plan-mcp-kova.md). Todo pasa por el cliente de
// Supabase del que llama, con RLS: nunca service_role. Nada de acá escribe: eso está en coach.ts.
// Los datos que faltan salen como null, no como cero. Las unidades van en el nombre del campo.
import type { SupabaseClient } from '@supabase/supabase-js';
import type { KovaClient } from '@kova/api-client';
import { addDays, localDate } from '@kova/domain';

export const MAX_DIAS = 93;
/** Hasta cuánto para atrás puede ir «desde» en historial_ejercicio y tendencia_corporal. */
export const MAX_DIAS_ATRAS = 366;
/** PostgREST corta en max_rows (1000): las consultas largas se piden por páginas. */
const PAGINA = 1000;
const MAX_FILAS = 20_000;
export const ZONA_POR_DEFECTO = 'America/Argentina/Buenos_Aires';

export type Row = Record<string, unknown>;
export const num = (v: unknown): number | null => (v == null ? null : Number(v));
const days = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);

/** Error que se le muestra a Claude tal cual (sin datos de salud). */
export class ErrorDeEntrada extends Error {}

export async function rows(p: PromiseLike<{ data: unknown; error: { message: string } | null }>): Promise<Row[]> {
  const { data, error } = await p;
  if (error) throw new Error('No se pudieron leer los datos.');
  return (data ?? []) as Row[];
}

type Res = { data: unknown; error: { message: string } | null };
/** Trae todas las filas por páginas. La consulta tiene que tener un orden estable (con desempate por id). */
export async function todas(pagina: (desde: number, hasta: number) => PromiseLike<Res>): Promise<Row[]> {
  const out: Row[] = [];
  for (let i = 0; ; i += PAGINA) {
    const r = await rows(pagina(i, i + PAGINA - 1));
    out.push(...r);
    if (r.length < PAGINA) return out;
    if (out.length >= MAX_FILAS) throw new ErrorDeEntrada('Son demasiados datos: acortá el rango.');
  }
}

export function rango(desde: string, hasta: string): void {
  if (hasta < desde) throw new ErrorDeEntrada('«hasta» tiene que ser igual o posterior a «desde».');
  if (days(desde, hasta) > MAX_DIAS - 1) throw new ErrorDeEntrada(`El rango máximo es de ${MAX_DIAS} días.`);
}

export function createTools(sb: SupabaseClient, kova: KovaClient) {
  let zona: Promise<string> | undefined;
  /** Fecha local de hoy en la zona de sus preferencias (o Buenos Aires si no hay). */
  const hoy = async () => {
    zona ??= rows(sb.from('user_preferences').select('time_zone').limit(1)).then((r) => String(r[0]?.time_zone ?? ZONA_POR_DEFECTO));
    return localDate(new Date(), await zona);
  };

  const exerciseNames = async (ids: string[]) => {
    if (!ids.length) return new Map<string, string>();
    const r = await rows(sb.from('exercises').select('id, name').in('id', [...new Set(ids)]));
    return new Map(r.map((e) => [String(e.id), String(e.name)]));
  };

  const desdeValido = async (desde: string) => {
    const min = addDays(await hoy(), -MAX_DIAS_ATRAS);
    if (desde < min) throw new ErrorDeEntrada(`«desde» puede ir hasta ${MAX_DIAS_ATRAS} días para atrás (${min}).`);
  };

  return {
    hoy,

    async resumen(desde: string, hasta: string) {
      rango(desde, hasta);
      const r = await rows(sb.rpc('daily_summaries', { p_from: desde, p_to: hasta }));
      return r.map((d) => {
        const comidas = Number(d.nutrition_items ?? 0);
        const habitos = Number(d.habits_scheduled ?? 0);
        return {
          fecha: d.local_date,
          entrenos: num(d.workouts_completed),
          entreno_min: d.workout_active_s == null ? null : Math.round(Number(d.workout_active_s) / 60),
          volumen_kg: num(d.workout_volume_kg),
          comidas_cargadas: comidas,
          kcal: comidas ? num(d.kcal) : null,
          proteina_g: comidas ? num(d.protein_g) : null,
          carbos_g: comidas ? num(d.carbs_g) : null,
          grasa_g: comidas ? num(d.fat_g) : null,
          comidas_estimadas: comidas ? Boolean(d.nutrition_has_unverified) : null,
          meta_plan_kcal: num(d.kcal_goal),
          habitos_hechos: habitos ? num(d.habits_completed) : null,
          habitos_del_dia: habitos || null,
          peso_kg: num(d.weight_kg),
          pasos: num(d.steps),
          sueno_min: num(d.sleep_min),
          fc_reposo_lpm: num(d.resting_hr_bpm),
          vfc_ms: num(d.hrv_rmssd_ms),
          animo: num(d.mood),
          reloj_entrenos: num(d.watch_workouts),
          reloj_min: d.watch_active_s == null ? null : Math.round(Number(d.watch_active_s) / 60),
          reloj_kcal: num(d.watch_kcal),
        };
      });
    },

    /** Solo hoy: energy.today usa el peso y el perfil actuales, así que para otro día daría un número que la app nunca mostró. */
    async metaDelDia() {
      const fecha = await hoy();
      const e = await kova.energy.today(fecha);
      if (!e) return { fecha, meta: null, nota: 'No hay plan de comidas cargado.' };
      return {
        fecha,
        modo: e.mode === 'dynamic' ? 'dinamica' : 'fija',
        estimada: e.mode === 'dynamic',
        kcal: e.kcal,
        proteina_g: e.proteinG,
        carbos_g: e.carbsG,
        grasa_g: e.fatG,
        plan_base: { kcal: e.plan.kcal, proteina_g: e.plan.proteinG, carbos_g: e.plan.carbsG, grasa_g: e.plan.fatG },
        reposo_kcal: e.rmr?.kcal ?? null,
        reposo_metodo: e.rmr?.method ?? null,
        grasa_corporal_pct: e.bodyFat ? Math.round(e.bodyFat.pct * 10) / 10 : null,
        grasa_corporal_fuente: e.bodyFat?.source ?? null,
      };
    },

    async entrenamientos(desde: string, hasta: string, conIds = false) {
      rango(desde, hasta);
      const ses = await todas((a, b) =>
        sb.from('session_summaries')
          .select('session_id, name, status, local_date, started_at, active_duration_s, working_sets, volume_kg, energy_kcal, energy_is_estimated, pr_count')
          .gte('local_date', desde).lte('local_date', hasta).order('started_at').order('session_id').range(a, b),
      );
      const ids = ses.map((s) => String(s.session_id));
      const sets: Row[] = [];
      // De a 100 sesiones por consulta para no armar URLs enormes; cada tanda, paginada.
      for (let i = 0; i < ids.length; i += 100) {
        const chunk = ids.slice(i, i + 100);
        sets.push(...(await todas((a, b) =>
          sb.from('exercise_history').select('set_id, session_id, exercise_id, set_index, set_type, weight_kg, reps, duration_s, distance_m, rpe')
            .in('session_id', chunk).order('completed_at').order('set_id').range(a, b),
        )));
      }
      const names = await exerciseNames(sets.map((s) => String(s.exercise_id)));
      const notas = new Map<string, unknown>();
      for (let i = 0; i < ids.length; i += 100) {
        for (const n of await rows(sb.from('workout_sessions').select('id, notes').in('id', ids.slice(i, i + 100)).not('notes', 'is', null))) notas.set(String(n.id), n.notes);
      }
      return ses.map((s) => {
        const mine = sets.filter((x) => x.session_id === s.session_id);
        const byEx = new Map<string, Row[]>();
        for (const x of mine) {
          const k = names.get(String(x.exercise_id)) ?? 'Ejercicio';
          byEx.set(k, [...(byEx.get(k) ?? []), x]);
        }
        // Una sesión abandonada suele quedar abierta días: su duración no significa nada.
        const abandonada = s.status === 'abandoned';
        return {
          fecha: s.local_date,
          nombre: s.name,
          estado: s.status,
          ...(abandonada ? { abandonada: true } : {}),
          duracion_min: abandonada || s.active_duration_s == null ? null : Math.round(Number(s.active_duration_s) / 60),
          series_efectivas: num(s.working_sets),
          volumen_kg: num(s.volume_kg),
          kcal: num(s.energy_kcal),
          kcal_estimadas: s.energy_kcal == null ? null : Boolean(s.energy_is_estimated),
          records: num(s.pr_count),
          comentario: notas.get(String(s.session_id)) ?? null,
          ejercicios: [...byEx].map(([nombre, xs]) => ({
            nombre,
            series: xs.map((x) => ({
              ...(conIds ? { id: x.set_id } : {}),
              kg: num(x.weight_kg), reps: num(x.reps), seg: num(x.duration_s), m: num(x.distance_m), rpe: num(x.rpe),
              ...(x.set_type !== 'working' ? { tipo: x.set_type } : {}),
            })),
          })),
        };
      });
    },

    async historialEjercicio(ejercicio: string, desde: string) {
      const q = ejercicio.trim();
      if (!q) throw new ErrorDeEntrada('Decime qué ejercicio.');
      await desdeValido(desde);
      const like = `%${q.replace(/[\\%_]/g, (c) => '\\' + c)}%`;
      const found = await rows(sb.from('exercises').select('id, name').is('archived_at', null).ilike('name', like).limit(20));
      const exact = found.filter((e) => String(e.name).toLowerCase() === q.toLowerCase());
      let pick = exact.length === 1 ? exact : found.length === 1 ? found : [];
      if (!pick.length && found.length > 1) {
        // Entre varios parecidos, si solo uno tiene series en el rango, es ese.
        const ids = new Set<string>();
        for (const e of found) {
          const { count, error } = await sb.from('exercise_history').select('set_id', { count: 'exact', head: true })
            .eq('exercise_id', String(e.id)).gte('local_date', desde);
          if (error) throw new Error('No se pudieron leer los datos.');
          if (count) ids.add(String(e.id));
        }
        if (ids.size === 1) pick = found.filter((e) => ids.has(String(e.id)));
      }
      if (!pick.length) {
        return { ejercicio: null, candidatos: found.map((e) => e.name), nota: found.length ? 'Hay varios, elegí uno.' : 'No encontré ese ejercicio.' };
      }
      const ex = pick[0];
      const h = await todas((a, b) =>
        sb.from('exercise_history').select('set_id, local_date, set_index, set_type, weight_kg, reps, duration_s, rpe, e1rm_kg')
          .eq('exercise_id', String(ex.id)).gte('local_date', desde).order('completed_at').order('set_id').range(a, b),
      );
      const byDay = new Map<string, Row[]>();
      for (const x of h) byDay.set(String(x.local_date), [...(byDay.get(String(x.local_date)) ?? []), x]);
      return {
        ejercicio: ex.name,
        dias: [...byDay].map(([fecha, xs]) => {
          const e1 = xs.map((x) => num(x.e1rm_kg)).filter((v): v is number => v != null);
          return {
            fecha,
            series: xs.map((x) => ({ kg: num(x.weight_kg), reps: num(x.reps), seg: num(x.duration_s), rpe: num(x.rpe) })),
            mejor_1rm_estimado_kg: e1.length ? Math.max(...e1) : null,
          };
        }),
      };
    },

    async tendenciaCorporal(desde: string) {
      await desdeValido(desde);
      const r = await todas((a, b) =>
        sb.from('body_measurements').select('id, metric, value, local_date, source, is_estimated')
          .in('metric', ['weight_kg', 'waist_cm', 'neck_cm', 'body_fat_pct']).is('deleted_at', null)
          .gte('local_date', desde).order('measured_at').order('id').range(a, b),
      );
      const pick = (m: string) =>
        r.filter((x) => x.metric === m).map((x) => ({ fecha: x.local_date, valor: num(x.value), fuente: x.source, ...(x.is_estimated ? { estimado: true } : {}) }));
      return { peso_kg: pick('weight_kg'), cintura_cm: pick('waist_cm'), cuello_cm: pick('neck_cm'), grasa_corporal_pct: pick('body_fat_pct') };
    },

    async rutinas() {
      const rs = await rows(
        sb.from('routines').select('id, name, notes, schedule_days, assigned_by').is('deleted_at', null).is('archived_at', null).order('name'),
      );
      const ids = rs.map((r) => String(r.id));
      const ex = ids.length
        ? await rows(
            sb.from('routine_exercises')
              .select('routine_id, exercise_id, position, target_sets, target_reps_min, target_reps_max, target_duration_s, target_rest_s, target_load_kg, notes')
              .in('routine_id', ids).order('position'),
          )
        : [];
      const names = await exerciseNames(ex.map((e) => String(e.exercise_id)));
      return rs.map((r) => ({
        id: r.id,
        nombre: r.name,
        ...(r.assigned_by ? { de_su_coach: true } : {}),
        notas: r.notes ?? null,
        dias: r.schedule_days ?? null,
        ejercicios: ex.filter((e) => e.routine_id === r.id).map((e) => ({
          nombre: names.get(String(e.exercise_id)) ?? 'Ejercicio',
          series: num(e.target_sets), reps_min: num(e.target_reps_min), reps_max: num(e.target_reps_max),
          seg: num(e.target_duration_s), descanso_s: num(e.target_rest_s), kg: num(e.target_load_kg), notas: e.notes ?? null,
        })),
      }));
    },

    async preferencias() {
      const r = await rows(
        sb.from('food_preferences').select('diet, dislikes, allergies, meals_per_day, cook_minutes, people, budget_week_ars, notes').limit(1),
      );
      const p = r[0];
      if (!p) return null;
      return {
        dieta: p.diet ?? null, no_le_gusta: p.dislikes ?? null, alergias: p.allergies ?? null, comidas_por_dia: num(p.meals_per_day),
        minutos_para_cocinar: num(p.cook_minutes), personas: num(p.people), presupuesto_semana_ars: num(p.budget_week_ars), notas: p.notes ?? null,
      };
    },
  };
}

export { addDays };
