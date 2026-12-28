/**
 * Metas del año en el teléfono (docs/metas.md): carga, marcado que responde al instante y sigue en la
 * cola sin señal, y lo que comparten la tarjeta de Hoy y la pantalla Metas.
 */
import { addDays, FIRST_GOALS_YEAR, firstMonday, goalsYear, KovaError, localDate, newId, yearAwards, yearState, type BadgeKey, type YearGoal, type YearState } from '@kova/domain';
import { Barbell, BookOpen, Brain, Drop, Egg, Flag, Heart, MoonStars, Moon, PersonSimpleTaiChi, PhoneSlash, Ruler, SneakerMove, type Icon } from 'phosphor-react-native';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { kova, outbox } from './client';
import { noteMark, saveSnapshot } from './metasFuera';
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
let lastLoad: ({ user: string; year: number } & Loaded) | null = null;

type SavedBadge = { badge: BadgeKey; earned_on: string; seen_at: string | null };
interface Loaded { goals: YearGoal[]; badges: SavedBadge[]; workouts: number }
/** Lo ganado que todavía no se avisó. */
export interface Unseen { year: number; badges: BadgeKey[]; rewards: YearGoal[] }

/** Trae un año y guarda lo que se ganó y todavía no estaba (solo con lo que ya llegó al servidor). */
async function loadYear(year: number, today: string): Promise<Loaded> {
  const [goals, badges, workouts] = await Promise.all([
    kova.yearGoals.list(year, today), kova.yearGoals.badges(year), kova.yearGoals.workoutCount(year, today),
  ]);
  if (!goals.length) return { goals, badges, workouts };
  const won = yearAwards(goals, yearState(goals, year, today), workouts, today);
  const fresh = won.badges.filter((b) => !badges.some((x) => x.badge === b.badge));
  if (!fresh.length && !won.rewards.length) return { goals, badges, workouts };
  await kova.yearGoals.award(year, { badges: fresh, rewards: won.rewards });
  return {
    goals: goals.map((g) => (won.rewards.includes(g.id) ? { ...g, rewardUnlocked: true } : g)),
    badges: await kova.yearGoals.badges(year), workouts,
  };
}

/** Las marcas de este teléfono que siguen en la cola: se ven como hechas. */
async function waitingMarks(): Promise<Map<string, Mark>> {
  const out = new Map<string, Mark>();
  for (const e of await outbox.entries()) {
    if (e.status !== 'pending' || e.op.kind !== 'log_habit') continue;
    const { habit_id: habitId, local_date: date } = e.op.input;
    out.set(key(habitId, date), { habitId, date, done: true });
  }
  return out;
}

/** Las metas del servidor más lo que sigue en la cola, para los avisos y los widgets. */
export async function freshGoals(year: number, today: string): Promise<YearGoal[]> {
  // Antes y después: una marca puede terminar de enviarse mientras llega la respuesta.
  const before = await waitingMarks();
  const { goals } = await loadYear(year, today);
  return withMarks(goals, new Map([...before, ...(await waitingMarks())]));
}

const unseenOf = (year: number, l: Loaded): Unseen | null => {
  const badges = l.badges.filter((b) => !b.seen_at).map((b) => b.badge), rewards = l.goals.filter((g) => g.rewardUnlocked && !g.rewardSeen);
  return badges.length || rewards.length ? { year, badges, rewards } : null;
};
/** Avisos ya cerrados: una carga que venía en camino no los vuelve a mostrar. */
const closed = new Set<string>();
const unseenKey = (user: string, year: number, id: string) => user + '|' + year + '|' + id;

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
  badges: SavedBadge[] | null;
  workouts: number;
  unseen: Unseen | null;
  dismiss: () => void;
}

export function useYearGoals(refreshKey?: unknown): YearGoals {
  const { prefs, deviceId } = useSession();
  const timeZone = prefs!.time_zone;
  const today = localDate(new Date(), timeZone);
  const year = goalsYear(today);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [unseen, setUnseen] = useState<(Unseen & { user: string }) | null>(null);
  const saved = loaded?.goals ?? null;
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
      let data: Loaded;
      let news: Unseen | null = null;
      let failed: unknown = null, fromServer = false;
      const queued = await waitingMarks();
      try {
        data = await loadYear(year, today);
        lastLoad = { user, year, ...data };
        fromServer = true;
        news = unseenOf(year, data);
        // La última semana del año cierra cuando ya empezó el siguiente: en enero también se mira el anterior.
        if (!news && year > FIRST_GOALS_YEAR && today < addDays(firstMonday(year), 28)) {
          news = unseenOf(year - 1, await loadYear(year - 1, today).catch(() => ({ goals: [], badges: [], workouts: 0 })));
        }
      } catch (e) {
        if (lastLoad?.user !== user || lastLoad.year !== year) throw e;
        data = lastLoad;
        // Sin señal se sigue con lo último: el aviso ya lo da la sincronización.
        if (!(e instanceof KovaError && e.code === 'NETWORK')) failed = e;
      }
      // Lo que sigue en la cola se ve como hecho.
      const waiting = new Map([...queued, ...(await waitingMarks())]);
      if (!alive) return;
      if (user && fromServer) saveSnapshot({ user, timeZone, year, goals: withMarks(data.goals, waiting) }).catch(() => undefined);
      setLoaded(data);
      if (news) {
        const y = news.year, open = (id: string) => !closed.has(unseenKey(user, y, id));
        const badges = news.badges.filter(open), rewards = news.rewards.filter((g) => open(g.id));
        setUnseen(badges.length || rewards.length ? { user, year: y, badges, rewards } : null);
      }
      setMarks((m) => new Map([...waiting, ...[...m].filter(([k]) => busy.current.has(k))]));
      setError(failed ? (failed instanceof KovaError ? failed.message : 'Algo salió mal.') : null);
    })()
      .catch((e: unknown) => alive && setError(e instanceof KovaError ? e.message : 'Algo salió mal.'))
      .finally(() => alive && setLoading(false));
    return () => { alive = false; };
  }, [year, today, timeZone, tick, refreshKey]);

  // Al volver a la app: pudo marcarse algo desde un aviso o un widget.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => s === 'active' && reload());
    return () => sub.remove();
  }, [reload]);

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
    noteMark(habitId, date, done).catch(() => undefined);
    reload();
  }, [deviceId, reload]);

  const dismiss = useCallback(() => {
    if (!unseen) return;
    const rewards = unseen.rewards.map((g) => g.id);
    for (const id of [...unseen.badges, ...rewards]) closed.add(unseenKey(unseen.user, unseen.year, id));
    setUnseen(null);
    // Si no llega a guardarse, el aviso vuelve a salir otro día: mejor eso que perderlo.
    kova.yearGoals.seen(unseen.year, unseen.badges, rewards).catch(() => undefined);
  }, [unseen]);

  return { today, year, goals, state, loading, error, reload, mark, badges: loaded?.badges ?? null, workouts: loaded?.workouts ?? 0, unseen, dismiss };
}
