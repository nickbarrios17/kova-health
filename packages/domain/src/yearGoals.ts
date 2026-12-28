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
  /** Desde cuándo se gana esta recompensa. */
  rewardSince: string | null;
  rewardUnlocked: boolean;
  rewardSeen: boolean;
  rewardClaimed: boolean;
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
  /** Cómo quedó la racha al cerrar cada semana, y la de cada meta (`goals`). */
  closes: Array<{ end: string; streak: number; perfect: number; recovered: boolean; goals: Record<string, number> }>;
  /** El día en que la seguidilla llegó a cada largo: [0] es el primer día cumplido. */
  runDates: string[];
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
  let perfect = 0;
  const closes: YearState['closes'] = [];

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
    perfect = full ? perfect + 1 : 0;
    closes.push({ end: addDays(w.start, 6), streak, perfect, recovered: !!won, goals: goalStreaks });
  });

  const { run, runDates } = dayRuns(goals, year, today);
  return {
    weeks,
    current: weeks.find((w) => w.status === 'current') ?? null,
    streak, best,
    paused: (paused as { streak: number } | null)?.streak ?? 0,
    dayRun: run, bestDayRun: runDates.length,
    goalStreaks, closes, runDates,
  };
}

function dayRuns(goals: YearGoal[], year: number, today: string) {
  const first = firstMonday(year);
  const ok = new Set<string>();
  for (const g of goals) {
    if (g.source === 'waist') continue;
    for (const x of g.days) if (x.ok && x.d >= first && x.d >= g.startDate && (!g.endDate || x.d < g.endDate) && x.d <= today) ok.add(x.d);
  }
  let run = 0;
  const runDates: string[] = [];
  const last = addDays(firstMonday(year + 1), -1);
  for (let d = first; d <= today && d <= last; d = addDays(d, 1)) {
    if (ok.has(d)) { if (++run > runDates.length) runDates.push(d); }
    else if (d !== today) run = 0; // hoy todavía no terminó
  }
  return { run, runDates };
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

// ── Insignias y recompensas ──────────────────────────────────────────────────
export type BadgeKey = 'w1' | 'm1' | 'q1' | 'half' | 'yr' | 'rv' | 'p1' | 'p5' | 'p12' | 'd7' | 'd30' | 'd100' | 't25' | 't100' | 'gift';
export interface YearBadge {
  key: BadgeKey;
  group: 'Rachas' | 'Semanas perfectas' | 'Días seguidos' | 'Entrenos y premios';
  name: string;
  how: string;
  /** Lo mismo, ya ganada. */
  won: string;
  tone: 'violet' | 'gold' | 'green';
  /** Con cuánto se gana, para mostrar «7 de 12». */
  goal?: number;
}
export const yearBadges = (year: number): YearBadge[] => [
  { key: 'w1', group: 'Rachas', name: 'Primera semana', how: 'Cerrá una semana con 70 % o más.', won: 'Cerraste una semana con 70 % o más.', tone: 'violet' },
  { key: 'm1', group: 'Rachas', name: 'Mes firme', how: 'Llegá a 4 semanas seguidas.', won: 'Llegaste a 4 semanas seguidas.', tone: 'violet', goal: 4 },
  { key: 'q1', group: 'Rachas', name: 'Trimestre', how: 'Llegá a 12 semanas seguidas.', won: 'Llegaste a 12 semanas seguidas.', tone: 'violet', goal: 12 },
  { key: 'half', group: 'Rachas', name: 'Medio año', how: 'Llegá a 26 semanas seguidas.', won: 'Llegaste a 26 semanas seguidas.', tone: 'violet', goal: 26 },
  { key: 'yr', group: 'Rachas', name: year + ' entero', how: 'Cerrá la última semana del año con una racha viva.', won: 'Cerraste el año con la racha viva.', tone: 'gold' },
  { key: 'rv', group: 'Rachas', name: 'Revancha', how: 'Recuperá una racha con la semana de revancha.', won: 'Recuperaste tu racha con la semana de revancha.', tone: 'gold' },
  { key: 'p1', group: 'Semanas perfectas', name: 'Semana perfecta', how: 'Cumplí todas tus metas al 100 % en una semana.', won: 'Cumpliste todas tus metas al 100 % en una semana.', tone: 'green' },
  { key: 'p5', group: 'Semanas perfectas', name: '5 perfectas', how: 'Sumá 5 semanas perfectas seguidas.', won: 'Sumaste 5 semanas perfectas seguidas.', tone: 'green', goal: 5 },
  { key: 'p12', group: 'Semanas perfectas', name: '12 perfectas', how: 'Sumá 12 semanas perfectas seguidas.', won: 'Sumaste 12 semanas perfectas seguidas.', tone: 'green', goal: 12 },
  { key: 'd7', group: 'Días seguidos', name: '7 días', how: 'Sumá 7 días seguidos con al menos una meta cumplida.', won: 'Sumaste 7 días seguidos con al menos una meta cumplida.', tone: 'violet', goal: 7 },
  { key: 'd30', group: 'Días seguidos', name: '30 días', how: 'Sumá 30 días seguidos con al menos una meta cumplida.', won: 'Sumaste 30 días seguidos con al menos una meta cumplida.', tone: 'violet', goal: 30 },
  { key: 'd100', group: 'Días seguidos', name: '100 días', how: 'Sumá 100 días seguidos con al menos una meta cumplida.', won: 'Sumaste 100 días seguidos con al menos una meta cumplida.', tone: 'gold', goal: 100 },
  { key: 't25', group: 'Entrenos y premios', name: '25 entrenos', how: 'Sumá 25 entrenos en el año.', won: 'Sumaste 25 entrenos en el año.', tone: 'violet', goal: 25 },
  { key: 't100', group: 'Entrenos y premios', name: '100 entrenos', how: 'Sumá 100 entrenos en el año.', won: 'Sumaste 100 entrenos en el año.', tone: 'violet', goal: 100 },
  { key: 'gift', group: 'Entrenos y premios', name: 'Te lo ganaste', how: 'Desbloqueá tu primera recompensa.', won: 'Desbloqueaste tu primera recompensa.', tone: 'green' },
];

/** Mediciones que pide la recompensa de cintura en 28 días: una sola baja puede ser un error de medida. */
export const WAIST_MIN = 3;

/** La cintura llegó al objetivo: el promedio de 28 días, en alguna medición desde `since`. */
function waistReached(g: YearGoal, since: string, today: string): boolean {
  if (g.goalValue == null) return false;
  const days = g.days.filter((x) => x.d >= g.startDate);
  const up = g.startValue != null && g.startValue < g.goalValue;
  return days.some((x) => {
    if (x.d < since || x.d > today) return false;
    const t = waistTrend(days, x.d);
    return !!t && t.n >= WAIST_MIN && (up ? t.avg >= g.goalValue! : t.avg <= g.goalValue!);
  });
}

/** La recompensa ya se ganó: la racha de la meta llegó en una semana que cerró después de escribirla. */
export function rewardReached(g: YearGoal, state: YearState, today: string): boolean {
  if (!g.reward) return false;
  const since = g.rewardSince ?? g.startDate;
  if (g.source === 'waist') return waistReached(g, since, today);
  return !!g.rewardWeeks && state.closes.some((c) => c.end >= since && (c.goals[g.id] ?? 0) >= g.rewardWeeks!);
}

export interface YearAwards { badges: Array<{ badge: BadgeKey; on: string }>; rewards: string[] }

/** Todo lo que corresponde tener ganado hasta hoy. Lo que ya se guardó no se quita aunque deje de salir acá. */
export function yearAwards(goals: YearGoal[], state: YearState, workouts: number, today: string): YearAwards {
  const badges: YearAwards['badges'] = [];
  const add = (badge: BadgeKey, on: string | undefined) => { if (on) badges.push({ badge, on }); };
  const close = (f: (c: YearState['closes'][number]) => boolean) => state.closes.find(f)?.end;
  for (const [k, n] of [['w1', 1], ['m1', 4], ['q1', 12], ['half', 26]] as const) add(k, close((c) => c.streak >= n));
  const lastWeek = state.weeks[state.weeks.length - 1]!;
  add('yr', close((c) => c.end === addDays(lastWeek.start, 6) && c.streak > 0));
  add('rv', close((c) => c.recovered));
  for (const [k, n] of [['p1', 1], ['p5', 5], ['p12', 12]] as const) add(k, close((c) => c.perfect >= n));
  for (const [k, n] of [['d7', 7], ['d30', 30], ['d100', 100]] as const) add(k, state.runDates[n - 1]);
  for (const [k, n] of [['t25', 25], ['t100', 100]] as const) if (workouts >= n) add(k, today);
  const rewards = goals.filter((g) => !g.rewardUnlocked && rewardReached(g, state, today)).map((g) => g.id);
  if (rewards.length || goals.some((g) => g.rewardUnlocked)) add('gift', today);
  return { badges, rewards };
}

/** Cuánto va de una insignia que se cuenta («7 de 12»). null si no se cuenta. */
export function badgeProgress(b: YearBadge, state: YearState, workouts: number): number | null {
  if (!b.goal) return null;
  const now = b.group === 'Rachas' ? state.streak || state.paused
    : b.group === 'Semanas perfectas' ? state.closes[state.closes.length - 1]?.perfect ?? 0
      : b.group === 'Días seguidos' ? state.dayRun : workouts;
  return Math.min(now, b.goal);
}
