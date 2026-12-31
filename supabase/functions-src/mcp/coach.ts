// Herramientas de entrenador (docs/mcp.md): leer con detalle y proponer cambios. Escriben solo por las
// funciones connector_* de la base, que piden el permiso «Dejar que Claude edite», registran el antes
// y el después y se pueden deshacer. El token es siempre el del usuario: nunca la clave secreta.
import type { SupabaseClient } from '@supabase/supabase-js';
import { ErrorDeEntrada, rango, todas, rows, num, type Row } from './tools.ts';

export const TURNOS = { desayuno: 'breakfast', almuerzo: 'lunch', merienda: 'afternoon_snack', cena: 'dinner', colacion: 'snack' } as const;
export type Turno = keyof typeof TURNOS;
const TURNO_DE = Object.fromEntries(Object.entries(TURNOS).map(([es, en]) => [en, es])) as Record<string, Turno>;
const FUENTE: Record<string, string> = { verified: 'verificado', label: 'etiqueta', user: 'cargado a mano', estimated: 'estimado' };

export interface EjercicioRutina {
  ejercicio: string;
  series: number;
  reps_min?: number | null;
  reps_max?: number | null;
  seg?: number | null;
  descanso_s?: number | null;
  kg?: number | null;
  notas?: string | null;
}

const ERRORES: Array<[RegExp, string]> = [
  [/CONNECTOR_READ_ONLY/, 'La edición está apagada. Pedile a la persona que la prenda en la app: Ajustes → Claude como entrenador → Dejar que Claude edite.'],
  [/CHANGED_SINCE/, 'Eso se volvió a cambiar después, así que no lo deshago para no pisar lo nuevo.'],
  [/VERSION_CONFLICT/, 'La rutina cambió mientras tanto. Volvé a leer «rutinas» y probá de nuevo.'],
  [/RATE_LIMITED/, 'Se llegó al tope de cambios por día.'],
  [/NOT_FOUND/, 'No encontré eso en la cuenta (o ya se borró).'],
  [/INVALID_INPUT|check constraint|out of range|invalid input/, 'Algún valor no es válido.'],
];

const sinTildes = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
const definido = (o: Record<string, unknown>) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));

export function createCoachTools(sb: SupabaseClient) {
  const cambiar = async (fn: string, args: Record<string, unknown>) => {
    const { data, error } = await sb.rpc(fn, args);
    if (error) {
      const known = ERRORES.find(([re]) => re.test(error.message ?? ''));
      throw known ? new ErrorDeEntrada(known[1]) : new Error('No se pudo guardar.');
    }
    const c = (Array.isArray(data) ? data[0] : data) as Row;
    return { cambio_id: c.id, hecho: c.title, antes: c.before ?? null, despues: c.after, deshecho: c.undone_at != null };
  };

  /** Todos los ejercicios que ve la persona: el catálogo y los suyos. */
  const catalogo = () => todas((a, b) => sb.from('exercises')
    .select('id, name, owner_id, exercise_muscles(muscle_code, role), exercise_equipment(equipment_code)')
    .is('archived_at', null).order('name').order('id').range(a, b));

  const resolver = (nombre: string, cat: Row[]): Row => {
    const q = sinTildes(nombre);
    const exact = cat.filter((e) => sinTildes(String(e.name)) === q);
    // Mismo nombre en el catálogo y en los propios: gana el propio, que es el que usa.
    if (exact.length) return exact.find((e) => e.owner_id != null) ?? exact[0];
    const parecidos = cat.filter((e) => q.split(/\s+/).every((w) => sinTildes(String(e.name)).includes(w))).slice(0, 8);
    throw new ErrorDeEntrada(`No hay un ejercicio que se llame «${nombre}».` + (parecidos.length ? ` ¿Alguno de estos? ${parecidos.map((e) => e.name).join(', ')}.` : ' Buscalo con «buscar_ejercicio».'));
  };

  const rutina = async (id: string) => {
    const [r] = await rows(sb.from('routines')
      .select('id, name, notes, schedule_days, version, routine_exercises(exercise_id, position, target_sets, target_reps_min, target_reps_max, target_duration_s, target_rest_s, target_load_kg, notes)')
      .eq('id', id).is('deleted_at', null).order('position', { referencedTable: 'routine_exercises' }));
    if (!r) throw new ErrorDeEntrada('No encontré esa rutina. Usá el id que devuelve «rutinas».');
    return r as Row & { routine_exercises: Row[] };
  };
  const item = ({ position: _p, ...x }: Row) => x;

  return {
    async comidas(desde: string, hasta: string) {
      rango(desde, hasta);
      const ms = await todas((a, b) => sb.from('meals').select('id, local_date, slot, notes').is('deleted_at', null)
        .gte('local_date', desde).lte('local_date', hasta).order('local_date').order('id').range(a, b));
      const orden = Object.values(TURNOS) as string[];
      ms.sort((x, y) => String(x.local_date).localeCompare(String(y.local_date)) || orden.indexOf(String(x.slot)) - orden.indexOf(String(y.slot)));
      const items: Row[] = [];
      for (let i = 0; i < ms.length; i += 100) {
        const ids = ms.slice(i, i + 100).map((m) => String(m.id));
        items.push(...(await todas((a, b) => sb.from('meal_items')
          .select('id, meal_id, name, quantity, unit, kcal, protein_g, carbs_g, fat_g, data_source').in('meal_id', ids).is('deleted_at', null)
          .order('logged_at').order('id').range(a, b))));
      }
      return ms.map((m) => ({
        fecha: m.local_date, comida: TURNO_DE[String(m.slot)] ?? m.slot, ...(m.notes ? { nota: m.notes } : {}),
        alimentos: items.filter((x) => x.meal_id === m.id).map((x) => ({
          id: x.id, nombre: x.name, cantidad: num(x.quantity), unidad: x.unit === 'serving' ? 'porción' : x.unit, kcal: num(x.kcal),
          proteina_g: num(x.protein_g), carbos_g: num(x.carbs_g), grasa_g: num(x.fat_g), fuente: FUENTE[String(x.data_source)] ?? x.data_source,
        })),
      })).filter((m) => m.alimentos.length || 'nota' in m);
    },

    /** Lo que la persona escribió: en entrenos, ejercicios, rutinas, comidas, objetivos y reportes. */
    async comentarios(desde: string, hasta: string) {
      rango(desde, hasta);
      const [ses, exs, rut, com, obj, rep] = await Promise.all([
        rows(sb.from('workout_sessions').select('local_date, name, notes, tags').is('deleted_at', null).gte('local_date', desde).lte('local_date', hasta)
          .not('notes', 'is', null).order('local_date', { ascending: false }).limit(200)),
        rows(sb.from('workout_session_exercises').select('notes, exercises(name), workout_sessions!inner(local_date, name)').is('deleted_at', null)
          .not('notes', 'is', null).gte('workout_sessions.local_date', desde).lte('workout_sessions.local_date', hasta).limit(200)),
        rows(sb.from('routines').select('name, notes').is('deleted_at', null).is('archived_at', null).not('notes', 'is', null).limit(100)),
        rows(sb.from('meals').select('local_date, slot, notes').is('deleted_at', null).not('notes', 'is', null)
          .gte('local_date', desde).lte('local_date', hasta).order('local_date', { ascending: false }).limit(200)),
        rows(sb.from('goals').select('kind, notes').eq('status', 'active').not('notes', 'is', null).limit(50)),
        rows(sb.from('feedback_reports').select('created_at, category, message, status, context').gte('created_at', desde).lte('created_at', hasta + 'T23:59:59Z')
          .order('created_at', { ascending: false }).limit(100)),
      ]);
      const uno = (v: unknown) => (Array.isArray(v) ? v[0] : v) as Row | undefined;
      return {
        entrenos: ses.map((s) => ({ fecha: s.local_date, entreno: s.name, comentario: s.notes, ...((s.tags as string[])?.length ? { etiquetas: s.tags } : {}) })),
        ejercicios: exs.map((e) => ({ fecha: uno(e.workout_sessions)?.local_date, entreno: uno(e.workout_sessions)?.name, ejercicio: uno(e.exercises)?.name, comentario: e.notes })),
        rutinas: rut.map((r) => ({ rutina: r.name, comentario: r.notes })),
        comidas: com.map((m) => ({ fecha: m.local_date, comida: TURNO_DE[String(m.slot)] ?? m.slot, comentario: m.notes })),
        objetivos: obj.map((g) => ({ objetivo: g.kind, comentario: g.notes })),
        reportes: rep.map((r) => ({ fecha: String(r.created_at).slice(0, 10), tipo: r.category, estado: r.status, ejercicio: (r.context as Row)?.exercise_name ?? null, comentario: r.message })),
      };
    },

    async buscarEjercicio(texto?: string, musculo?: string) {
      if (!texto?.trim() && !musculo?.trim()) throw new ErrorDeEntrada('Decime un nombre o un músculo.');
      const [cat, grupos] = await Promise.all([catalogo(), rows(sb.from('muscle_groups').select('code, name_es'))]);
      const nombre = new Map(grupos.map((g) => [String(g.code), String(g.name_es)]));
      const m = musculo ? sinTildes(musculo) : null;
      const codigos = m ? new Set(grupos.filter((g) => sinTildes(String(g.name_es)).includes(m) || g.code === m).map((g) => String(g.code))) : null;
      if (codigos && !codigos.size) throw new ErrorDeEntrada(`No conozco ese músculo. Los que hay: ${[...nombre.values()].join(', ')}.`);
      const words = sinTildes(texto ?? '').split(/\s+/).filter(Boolean);
      const found = cat.filter((e) => words.every((w) => sinTildes(String(e.name)).includes(w))
        && (!codigos || (e.exercise_muscles as Row[]).some((x) => x.role === 'primary' && codigos.has(String(x.muscle_code)))));
      return {
        total: found.length,
        ejercicios: found.slice(0, 40).map((e) => ({
          nombre: e.name, ...(e.owner_id != null ? { propio: true } : {}),
          musculos: (e.exercise_muscles as Row[]).filter((x) => x.role === 'primary').map((x) => nombre.get(String(x.muscle_code)) ?? x.muscle_code),
          equipo: (e.exercise_equipment as Row[]).map((x) => x.equipment_code),
        })),
      };
    },

    async cambios() {
      const cs = await rows(sb.from('connector_changes').select('id, title, reason, created_at, undone_at').order('created_at', { ascending: false }).limit(50));
      return cs.map((c) => ({ cambio_id: c.id, fecha: c.created_at, que: c.title, motivo: c.reason ?? null, deshecho: c.undone_at != null }));
    },

    corregirComida: (a: { id: string; nombre?: string; cantidad?: number; kcal?: number; proteina_g?: number; carbos_g?: number; grasa_g?: number; estimado: boolean; motivo: string }) =>
      cambiar('connector_edit_meal_item', {
        p_item: a.id, p_estimated: a.estimado, p_reason: a.motivo,
        p_patch: definido({ name: a.nombre, quantity: a.cantidad, kcal: a.kcal, protein_g: a.proteina_g, carbs_g: a.carbos_g, fat_g: a.grasa_g }),
      }),
    agregarComida: (a: { fecha: string; comida: Turno; nombre: string; kcal: number; proteina_g: number; carbos_g: number; grasa_g: number; estimado: boolean; motivo: string }) =>
      cambiar('connector_add_meal_item', {
        p_local_date: a.fecha, p_slot: TURNOS[a.comida], p_name: a.nombre, p_kcal: a.kcal, p_protein_g: a.proteina_g, p_carbs_g: a.carbos_g, p_fat_g: a.grasa_g,
        p_estimated: a.estimado, p_reason: a.motivo,
      }),
    quitarComida: (id: string, motivo: string) => cambiar('connector_remove_meal_item', { p_item: id, p_reason: motivo }),
    corregirSerie: (a: { id: string; kg?: number; reps?: number; seg?: number; rpe?: number; motivo: string }) =>
      cambiar('connector_edit_set', { p_set: a.id, p_reason: a.motivo, p_patch: definido({ weight_kg: a.kg, reps: a.reps, duration_s: a.seg, rpe: a.rpe }) }),

    /** Cambia un ejercicio por otro en el mismo lugar, con las mismas series y repeticiones salvo que se indiquen otras. */
    async cambiarEjercicio(a: { rutina_id: string; sacar: string; poner: string; series?: number; reps_min?: number; reps_max?: number; kg?: number; motivo: string }) {
      const [r, cat] = await Promise.all([rutina(a.rutina_id), catalogo()]);
      const nuevo = resolver(a.poner, cat);
      const nombres = new Map(cat.map((e) => [String(e.id), String(e.name)]));
      const q = sinTildes(a.sacar);
      const donde = r.routine_exercises.map((x, i) => [sinTildes(nombres.get(String(x.exercise_id)) ?? ''), i] as const);
      const exact = donde.filter(([n]) => n === q);
      const hits = exact.length ? exact : donde.filter(([n]) => n.includes(q));
      if (hits.length !== 1) throw new ErrorDeEntrada(`${hits.length ? 'Hay más de un ejercicio así' : 'Ese ejercicio no está'} en la rutina. Tiene: ${r.routine_exercises.map((x) => nombres.get(String(x.exercise_id)) ?? 'Ejercicio').join(', ')}.`);
      const items = r.routine_exercises.map((x, i) => (i !== hits[0][1] ? item(x) : {
        ...item(x), exercise_id: nuevo.id,
        // El peso y la nota eran del ejercicio que sale.
        target_load_kg: a.kg ?? null, notes: null,
        ...definido({ target_sets: a.series, target_reps_min: a.reps_min, target_reps_max: a.reps_max }),
      }));
      return cambiar('connector_save_routine', {
        p_id: r.id, p_expected_version: r.version, p_name: r.name, p_items: items, p_schedule_days: r.schedule_days, p_notes: r.notes,
        p_title: `${r.name}: ${nombres.get(String(r.routine_exercises[hits[0][1]].exercise_id))} → ${nuevo.name}`, p_reason: a.motivo,
      });
    },

    /** Crea una rutina o reemplaza todos los ejercicios de una que ya existe. */
    async guardarRutina(a: { rutina_id?: string; nombre?: string; dias?: number[]; notas?: string | null; ejercicios: EjercicioRutina[]; motivo: string }) {
      const [r, cat] = await Promise.all([a.rutina_id ? rutina(a.rutina_id) : null, catalogo()]);
      if (!r && !a.nombre) throw new ErrorDeEntrada('Una rutina nueva necesita un nombre.');
      return cambiar('connector_save_routine', {
        p_id: r?.id ?? crypto.randomUUID(), p_expected_version: r?.version ?? null, p_name: a.nombre ?? r!.name, p_schedule_days: a.dias ?? r?.schedule_days ?? [],
        p_notes: a.notas === undefined ? r?.notes ?? null : a.notas, p_reason: a.motivo,
        p_items: a.ejercicios.map((e) => ({
          exercise_id: resolver(e.ejercicio, cat).id, target_sets: e.series, target_reps_min: e.reps_min ?? null, target_reps_max: e.reps_max ?? null,
          target_duration_s: e.seg ?? null, target_rest_s: e.descanso_s ?? null, target_load_kg: e.kg ?? null, notes: e.notas ?? null,
        })),
      });
    },

    deshacer: (id: string) => cambiar('connector_undo', { p_change: id }),
  };
}
