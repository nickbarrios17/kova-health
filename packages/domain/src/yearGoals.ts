/**
 * Metas del año (docs/metas.md): avance semanal, racha general, colores y revancha.
 *
 * Nada de esto se guarda: sale de las metas y de los días cumplidos que devuelve `year_goal_days`,
 * así un dato que llega tarde (el reloj sincroniza el lunes) corrige la semana ya cerrada.
 */
import { addDays } from './format.js';
import { weekStart } from './habits.js';

export type YearGoalSource = 'workouts' | 'protein' | 'steps' | 'waist' | 'habit';

/** Un día con datos: d fecha, v valor, t lo que pedía ese día, ok si cuenta. */
export interface YearGoalDay { d: string; v: number | null; t: number | null; ok: boolean }

export interface YearGoalTarget { from: string; daysPerWeek: number; targetValue: number | null }

export interface YearGoal {
  id: string;
  source: YearGoalSource;
  name: string;
  icon: string | null;
  habitId: string | null;
  /** Primer lunes que cuenta. */
  startDate: string;
  /** Primer lunes que ya no cuenta. */
  endDate: string | null;
  startValue: number | null;
  goalValue: number | null;
  reward: string | null;
  rewardWeeks: number | null;
  /** Ordenados por fecha. */
  targets: YearGoalTarget[];
  days: YearGoalDay[];
}

/** Con este promedio la semana cuenta para la racha. */
export const STREAK_MIN = 0.7;
/** La primera edición: antes de su primer lunes ya se muestran y arman las metas de este año. */
export const FIRST_GOALS_YEAR = 2027;
/** Hasta este día, una meta automática nueva cuenta desde la primera semana del año. */
const BACKFILL_UNTIL = '-01-31';

/** Lunes de la primera semana ISO del año (la que contiene el 4 de enero). */
export const firstMonday = (year: number) => weekStart(year + '-01-04');

/** El año de metas que corresponde a un día: el de su semana ISO (el del jueves). */
export const goalsYear = (today: string) => Math.max(FIRST_GOALS_YEAR, Number(addDays(weekStart(today), 3).slice(0, 4)));

/** Los lunes de las 52 o 53 semanas del año. */
export function yearWeeks(year: number): string[] {
  const end = firstMonday(year + 1);
  const out: string[] = [];
  for (let d = firstMonday(year); d < end; d = addDays(d, 7)) out.push(d);
  return out;
}

export const nextMonday = (today: string) => addDays(weekStart(today), 7);

/**
 * Desde qué lunes cuenta una meta nueva. Las automáticas creadas en enero cuentan desde la primera
 * semana, porque los datos ya estaban; las demás, desde el lunes siguiente (o desde hoy si es lunes).
 * `hadSame`: ya hubo una meta de ese tipo este año, así que no se vuelve a contar lo anterior.
 */
export function goalStart(source: YearGoalSource, year: number, today: string, hadSame = false): string {
  const first = firstMonday(year);
  if (today <= first) return first;
  if (source !== 'habit' && !hadSame && today <= year + BACKFILL_UNTIL) return first;
  return weekStart(today) === today && !hadSame ? today : nextMonday(today);
}

/** Desde qué lunes rige un cambio en una meta que ya existe. */
export const changeFrom = (startDate: string, today: string) => (today < startDate ? startDate : nextMonday(today));

export interface GoalWeek { goalId: string; done: number; planned: number; pct: number }
export type WeekColor = 'none' | 'violet' | 'green' | 'yellow' | 'red';
export interface YearWeek {
  start: string;
  status: 'closed' | 'current' | 'future';
  goals: GoalWeek[];
  /** Promedio 0..1; null si esa semana no había metas. */
  avg: number | null;
  color: WeekColor;
  /** Cerró abajo del 70 % y la semana siguiente la recuperó. */
  recovered: boolean;
}

export interface YearState {
  weeks: YearWeek[];
  current: YearWeek | null;
  /** Semanas cerradas seguidas con 70 % o más. */
  streak: number;
  best: number;
  /** Racha en pausa: esta semana al 100 % la recupera. 0 = no hay revancha en juego. */
  paused: number;
  /** Días seguidos con al menos una meta cumplida (sin contar la cintura). */
  dayRun: number;
  bestDayRun: number;
  /** Semanas seguidas de cada meta con su propio 70 %. */
  goalStreaks: Record<string, number>;
}

const targetAt = (g: YearGoal, monday: string): YearGoalTarget | undefined => {
  let out = g.targets[0];
  for (const t of g.targets) if (t.from <= monday) out = t;
  return out;
};

export const goalActive = (g: YearGoal, monday: string) => g.startDate <= monday && (!g.endDate || monday < g.endDate);

/** Días planeados de esa semana. La cintura pide medirse una vez. */
export const plannedDays = (g: YearGoal, monday: string) => (g.source === 'waist' ? 1 : targetAt(g, monday)?.daysPerWeek ?? 1);
export const dayTarget = (g: YearGoal, monday: string) => targetAt(g, monday)?.targetValue ?? null;

export function goalWeek(g: YearGoal, monday: string): GoalWeek {
  const end = addDays(monday, 7);
  const planned = plannedDays(g, monday);
  const done = new Set(g.days.filter((x) => x.ok && x.d >= monday && x.d < end).map((x) => x.d)).size;
  return { goalId: g.id, done, planned, pct: Math.min(1, done / planned) };
}

// 0,7 exacto (por ejemplo 1, 0,5 y 0,6) no puede fallar por un decimal binario.
const round6 = (n: number) => Math.round(n * 1e6) / 1e6;

/** Porcentaje entero para mostrar: hacia abajo, así 69,9 no se lee como 70. */
export const pctInt = (avg: number) => Math.floor(round6(avg * 100));

export function weekColor(avg: number | null, status: YearWeek['status']): WeekColor {
  if (avg == null || status === 'future') return 'none';
  if (avg >= 1) return 'green';
  if (avg >= STREAK_MIN) return 'yellow';
  return status === 'current' ? 'violet' : 'red';
}

export function yearState(goals: YearGoal[], year: number, today: string): YearState {
  const thisMonday = weekStart(today);
  const weeks: YearWeek[] = yearWeeks(year).map((start) => {
    const status = start < thisMonday ? 'closed' : start === thisMonday ? 'current' : 'future';
    const rows = status === 'future' ? [] : goals.filter((g) => goalActive(g, start)).map((g) => goalWeek(g, start));
    const avg = rows.length ? round6(rows.reduce((a, r) => a + r.pct, 0) / rows.length) : null;
    return { start, status, goals: rows, avg, color: weekColor(avg, status), recovered: false };
  });

  let streak = 0, best = 0;
  let paused: { streak: number; week: YearWeek; goals: Record<string, number> } | null = null;
  let usedMonth = ''; // una revancha por mes: el mes del lunes en que se juega
  let goalStreaks: Record<string, number> = {};

  weeks.forEach((w, i) => {
    if (w.status !== 'closed' || w.avg == null) return; // sin metas, la semana no suma ni corta
    const safe = w.avg >= STREAK_MIN, full = w.avg >= 1;
    const before = goalStreaks;
    const won = paused && full ? paused : null;
    goalStreaks = { ...before };
    for (const r of w.goals) {
      const from = won ? Math.max(won.goals[r.goalId] ?? 0, before[r.goalId] ?? 0) : before[r.goalId] ?? 0;
      goalStreaks[r.goalId] = round6(r.pct) >= STREAK_MIN ? from + 1 : 0;
    }
    if (paused) {
      if (won) { won.week.recovered = true; streak = won.streak + 1; } else streak = safe ? 1 : 0;
      paused = null;
    } else if (safe) {
      streak++;
    } else {
      const next = weeks[i + 1];
      if (streak > 0 && next && next.start.slice(0, 7) !== usedMonth) {
        paused = { streak, week: w, goals: before };
        usedMonth = next.start.slice(0, 7);
      }
      streak = 0;
    }
    best = Math.max(best, streak);
  });

  const { run, bestRun } = dayRuns(goals, year, today);
  return {
    weeks,
    current: weeks.find((w) => w.status === 'current') ?? null,
    streak, best,
    paused: (paused as { streak: number } | null)?.streak ?? 0,
    dayRun: run, bestDayRun: bestRun,
    goalStreaks,
  };
}

function dayRuns(goals: YearGoal[], year: number, today: string) {
  const first = firstMonday(year);
  const ok = new Set<string>();
  for (const g of goals) {
    if (g.source === 'waist') continue;
    for (const x of g.days) if (x.ok && x.d >= first && x.d >= g.startDate && (!g.endDate || x.d < g.endDate) && x.d <= today) ok.add(x.d);
  }
  let run = 0, bestRun = 0;
  const last = addDays(firstMonday(year + 1), -1);
  for (let d = first; d <= today && d <= last; d = addDays(d, 1)) {
    if (ok.has(d)) bestRun = Math.max(bestRun, ++run);
    else if (d !== today) run = 0; // hoy todavía no terminó
  }
  return { run, bestRun };
}

/** Tendencia de cintura: promedio de las mediciones de los últimos 28 días. null sin mediciones. */
export function waistTrend(days: YearGoalDay[], today: string): { avg: number; n: number; last: number } | null {
  const from = addDays(today, -27);
  const v = days.filter((x) => x.d >= from && x.d <= today && x.v != null).sort((a, b) => a.d.localeCompare(b.d)).map((x) => x.v!);
  return v.length ? { avg: Math.round((v.reduce((a, b) => a + b, 0) / v.length) * 10) / 10, n: v.length, last: v[v.length - 1]! } : null;
}

/** «Vas 58 %. Con 70 % seguís la racha», según la semana en curso. */
export function weekMessage(s: YearState): string {
  const avg = s.current?.avg;
  if (avg == null) return '';
  const n = pctInt(avg);
  if (avg >= 1) return 'Semana completa';
  if (s.paused) return 'Vas ' + n + ' %. Necesitás 100 % para recuperarla';
  if (avg >= STREAK_MIN) return 'Vas ' + n + ' %. ' + (s.streak ? 'Racha a salvo' : 'Esta semana ya suma');
  return 'Vas ' + n + ' %. ' + (s.streak ? 'Con 70 % seguís la racha' : 'Con 70 % la semana suma');
}
