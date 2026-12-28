/**
 * Metas del año en el teléfono (docs/metas.md): carga, marcado que responde al instante y sigue en la
 * cola sin señal, y lo que comparten la tarjeta de Hoy y la pantalla Metas.
 */
import { goalsYear, KovaError, localDate, newId, yearState, type YearGoal, type YearState } from '@kova/domain';
import { Barbell, BookOpen, Brain, Drop, Egg, Flag, Heart, MoonStars, Moon, PersonSimpleTaiChi, PhoneSlash, Ruler, SneakerMove, type Icon } from 'phosphor-react-native';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { kova, outbox } from './client';
import { useSession } from './session';

/** Nombre guardado (kebab-case de Phosphor) → ícono. */
export const GOAL_ICONS: Record<string, Icon> = {
  barbell: Barbell, egg: Egg, 'sneaker-move': SneakerMove, ruler: Ruler, 'book-open': BookOpen, 'moon-stars': MoonStars,
  'person-simple-tai-chi': PersonSimpleTaiChi, brain: Brain, drop: Drop, 'phone-slash': PhoneSlash, heart: Heart, flag: Flag, moon: Moon,
};
export const goalIcon = (g: { icon: string | null }): Icon => GOAL_ICONS[g.icon ?? ''] ?? Flag;

interface Mark { habitId: string; date: string; done: boolean }
const key = (habitId: string, date: string) => habitId + '|' + date;

/** Los días guardados con las marcas de este teléfono que todavía no llegaron al servidor. */
function withMarks(goals: YearGoal[], marks: Map<string, Mark>): YearGoal[] {
  if (!marks.size) return goals;
  return goals.map((g) => {
    const mine = [...marks.values()].filter((m) => m.habitId === g.habitId);
    if (!mine.length) return g;
    const days = g.days.filter((x) => !mine.some((m) => m.date === x.d));
    for (const m of mine) if (m.done) days.push({ d: m.date, v: 1, t: 1, ok: true });
    return { ...g, days };
  });
}

/** Lo último que llegó, para volver a la pantalla sin señal. Solo en memoria y de esa cuenta. */
let lastLoad: { user: string; year: number; goals: YearGoal[] } | null = null;

export interface YearGoals {
  today: string;
  year: number;
  /** Todas las del año, incluidas las que ya terminaron (cuentan en las semanas cerradas). */
  goals: YearGoal[] | null;
  state: YearState | null;
  loading: boolean;
  error: string | null;
  reload: () => void;
  mark: (g: YearGoal, date: string, done: boolean) => Promise<void>;
}

export function useYearGoals(refreshKey?: unknown): YearGoals {
  const { prefs, deviceId } = useSession();
  const today = localDate(new Date(), prefs!.time_zone);
  const year = goalsYear(today);
  const [saved, setSaved] = useState<YearGoal[] | null>(null);
  const [marks, setMarks] = useState<Map<string, Mark>>(new Map());
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [tick, setTick] = useState(0);
  const busy = useRef(new Set<string>());
  const reload = useCallback(() => setTick((t) => t + 1), []);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    (async () => {
      const user = (await kova.supabase.auth.getSession()).data.session?.user.id ?? '';
      let list: YearGoal[];
      let failed: unknown = null;
      try {
        list = await kova.yearGoals.list(year, today);
        lastLoad = { user, year, goals: list };
      } catch (e) {
        if (lastLoad?.user !== user || lastLoad.year !== year) throw e;
        list = lastLoad.goals;
        // Sin señal se sigue con lo último: el aviso ya lo da la sincronización.
        if (!(e instanceof KovaError && e.code === 'NETWORK')) failed = e;
      }
      // Lo que sigue en la cola se ve como hecho.
      const waiting = new Map<string, Mark>();
      for (const e of await outbox.entries()) {
        if (e.status !== 'pending' || e.op.kind !== 'log_habit') continue;
        const { habit_id: habitId, local_date: date } = e.op.input;
        waiting.set(key(habitId, date), { habitId, date, done: true });
      }
      if (!alive) return;
      setSaved(list);
      setMarks((m) => new Map([...waiting, ...[...m].filter(([k]) => busy.current.has(k))]));
      setError(failed ? (failed instanceof KovaError ? failed.message : 'Algo salió mal.') : null);
    })()
      .catch((e: unknown) => alive && setError(e instanceof KovaError ? e.message : 'Algo salió mal.'))
      .finally(() => alive && setLoading(false));
    return () => { alive = false; };
  }, [year, today, tick, refreshKey]);

  const goals = useMemo(() => (saved ? withMarks(saved, marks) : null), [saved, marks]);
  const state = useMemo(() => (goals ? yearState(goals, year, today) : null), [goals, year, today]);

  const mark = useCallback(async (g: YearGoal, date: string, done: boolean) => {
    const habitId = g.habitId;
    if (!habitId) return;
    const k = key(habitId, date);
    if (busy.current.has(k)) return; // un segundo toque mientras se guarda no hace nada
    busy.current.add(k);
    setMarks((m) => new Map(m).set(k, { habitId, date, done }));
    try {
      if (done) {
        await outbox.enqueue({ kind: 'log_habit', input: { id: newId(), habit_id: habitId, local_date: date, device_id: deviceId } });
        await outbox.flush();
      } else {
        await outbox.flush();
        const queued = (await outbox.entries()).some((e) => e.status === 'pending' && e.op.kind === 'log_habit' && e.op.input.habit_id === habitId && e.op.input.local_date === date);
        if (queued) throw new KovaError('NETWORK', 'Sin conexión. Podés desmarcarlo cuando vuelva la señal.');
        await kova.habits.unlogDay(habitId, date);
      }
    } catch (e) {
      busy.current.delete(k); // al recargar vuelve a verse lo guardado y lo que sigue en la cola
      reload();
      throw e;
    }
    busy.current.delete(k);
    reload();
  }, [deviceId, reload]);

  return { today, year, goals, state, loading, error, reload, mark };
}
