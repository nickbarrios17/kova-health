/**
 * Recordatorios de las metas del año (docs/metas.md, etapa 3): qué aviso toca cada día, con qué texto
 * y qué metas se pueden marcar desde ahí. Se programan en el teléfono con lo último que vio la app,
 * así que una cifra solo se dice si los datos son de ese mismo día.
 */
import { addDays } from './format.js';
import { weekStart } from './habits.js';
import { firstMonday, goalActive, pctInt, plannedDays, STREAK_MIN, yearState, type YearGoal, type YearWeek } from './yearGoals.js';

export interface ReminderPrefs {
  /** Las metas que marca la persona. */
  day: boolean;
  /** El jueves, si la semana todavía no llega al 70 %. */
  risk: boolean;
  /** Cuando hay una racha para recuperar. */
  rev: boolean;
  /** Resumen del domingo. */
  sun: boolean;
  hour: number;
}
export const NO_REMINDERS: ReminderPrefs = { day: false, risk: false, rev: false, sun: false, hour: 20 };
/** Nada entre las 22 y las 8. */
export const REMINDER_HOURS = { min: 8, max: 21 } as const;
export const clampHour = (h: number) => Math.min(REMINDER_HOURS.max, Math.max(REMINDER_HOURS.min, Math.round(h) || NO_REMINDERS.hour));
export const anyReminder = (p: ReminderPrefs) => p.day || p.risk || p.rev || p.sun;

export interface ReminderMark { goalId: string; habitId: string; name: string }
export interface Reminder {
  date: string;
  hour: number;
  kind: 'day' | 'risk' | 'rev' | 'sun';
  title: string;
  body: string;
  /** Metas manuales sin marcar ese día: el botón del aviso las marca. */
  marks: ReminderMark[];
}

/** Días que se dejan programados. Sin abrir la app en este tiempo, los avisos paran solos. */
export const REMINDER_DAYS = 14;

const okOn = (g: YearGoal, d: string) => g.days.some((x) => x.ok && x.d === d);
const listNames = (names: string[]) => (names.length < 2 ? names.join('') : names.slice(0, -1).join(', ') + ' y ' + names[names.length - 1]);
const weeksText = (n: number) => n + (n === 1 ? ' semana' : ' semanas');

/**
 * Lo mínimo que falta para que la semana llegue a `min` (0..1): días por meta. null si ya no se puede
 * con los días que quedan (hoy cuenta si esa meta no se cumplió hoy).
 */
export function weekGap(goals: YearGoal[], week: YearWeek, today: string, min: number): Array<{ goal: YearGoal; days: number }> | null {
  const left = 7 - Math.round((Date.parse(today) - Date.parse(week.start)) / 864e5);
  const rows = week.goals.map((w) => {
    const goal = goals.find((g) => g.id === w.goalId)!;
    const open = left - (okOn(goal, today) ? 1 : 0);
    return { goal, w, days: 0, max: Math.min(Math.max(0, w.planned - w.done), open) };
  });
  const avg = () => rows.reduce((a, r) => a + Math.min(1, (r.w.done + r.days) / r.w.planned), 0) / rows.length;
  while (avg() < min - 1e-9) {
    // El día que más suma: el de la meta con menos días planeados.
    const next = rows.filter((r) => r.days < r.max).sort((a, b) => a.w.planned - b.w.planned)[0];
    if (!next) return null;
    next.days++;
  }
  return rows.filter((r) => r.days).map(({ goal, days }) => ({ goal, days }));
}

const gapText = (gap: Array<{ goal: YearGoal; days: number }>) =>
  listNames(gap.map(({ goal, days }) => goal.name + (goal.source === 'waist' ? '' : ' ' + days + (days === 1 ? ' día' : ' días'))));

/** Las metas manuales que ese día quedan por hacer. Con la semana ya completa no se insiste. */
export function pendingMarks(goals: YearGoal[], date: string): ReminderMark[] {
  const monday = weekStart(date);
  return goals
    .filter((g) => g.habitId && goalActive(g, monday) && !okOn(g, date))
    .filter((g) => g.days.filter((x) => x.ok && x.d >= monday && x.d <= date).length < plannedDays(g, monday))
    .map((g) => ({ goalId: g.id, habitId: g.habitId!, name: g.name }));
}

function special(goals: YearGoal[], year: number, today: string, date: string, p: ReminderPrefs): Pick<Reminder, 'kind' | 'title' | 'body'> | null {
  const monday = weekStart(date);
  const dow = Math.round((Date.parse(date) - Date.parse(monday)) / 864e5); // 0 = lunes
  const fresh = date === today;
  // De una semana que todavía no empezó no se sabe cómo viene: los textos van sin cifras.
  if (monday !== weekStart(today)) {
    // El lunes próximo, si con lo que se sabe esta semana cierra abajo del 70 % y hay revancha.
    if (p.rev && date === addDays(weekStart(today), 7) && yearState(goals, year, date).paused) {
      return { kind: 'rev', title: 'Semana de revancha', body: 'Con lo último que vio Kova Health, tu racha quedó en pausa. Completá esta semana al 100 % y la recuperás.' };
    }
    return p.sun && dow === 6 && goals.some((g) => goalActive(g, monday))
      ? { kind: 'sun', title: 'Resumen de tu semana', body: 'Abrí Kova Health para ver cómo cierra.' } : null;
  }
  const s = yearState(goals, year, today);
  const week = s.current;
  if (week?.avg == null) return null;
  const n = pctInt(week.avg);
  if (p.rev && s.paused && week.avg < 1 && (dow === 0 || dow === 3) && weekGap(goals, week, date, 1)) {
    return {
      kind: 'rev', title: 'Semana de revancha',
      body: (fresh ? 'Vas ' + n + ' %. ' : '') + 'Completá la semana al 100 % y recuperás tu racha de ' + weeksText(s.paused) + '.',
    };
  }
  if (p.risk && !s.paused && dow === 3 && week.avg < STREAK_MIN) {
    const gap = weekGap(goals, week, date, STREAK_MIN);
    if (gap) {
      return {
        kind: 'risk',
        title: s.streak ? 'Tu racha de ' + weeksText(s.streak) + ' todavía se salva' : 'Esta semana puede arrancar tu racha',
        body: fresh ? 'Vas ' + n + ' %. Para llegar al 70 % te alcanza con: ' + gapText(gap) + '.' : 'Mirá qué te falta para llegar al 70 %.',
      };
    }
  }
  if (p.sun && dow === 6) {
    // Lo cumplido no baja: si ya estaba completa o a salvo, sigue siendo cierto el domingo.
    if (week.avg >= 1) return { kind: 'sun', title: 'Semana completa', body: s.paused ? 'Cumpliste todas tus metas y recuperaste tu racha.' : 'Cumpliste todas tus metas.' };
    if (s.paused) return { kind: 'sun', title: 'Resumen de tu semana', body: fresh ? 'Vas ' + n + ' %. Con 100 % recuperás tu racha de ' + weeksText(s.paused) + '.' : 'Abrí Kova Health para ver cómo cierra.' };
    if (week.avg >= STREAK_MIN) return { kind: 'sun', title: 'Resumen de tu semana', body: (fresh ? 'Vas ' + n + ' %. ' : '') + 'Esta semana ya suma para tu racha.' };
    return { kind: 'sun', title: 'Resumen de tu semana', body: fresh ? 'Vas ' + n + ' %. Con 70 % la semana suma.' : 'Abrí Kova Health para ver cómo cierra.' };
  }
  return null;
}

/**
 * Los avisos de los próximos días, uno por día como mucho.
 * `hourNow`: hora actual con decimales (20,5 = 20:30). `sentToday`: hoy ya salió uno.
 */
export function planReminders(goals: YearGoal[], year: number, today: string, hourNow: number, p: ReminderPrefs, sentToday = false): Reminder[] {
  const hour = clampHour(p.hour);
  const out: Reminder[] = [];
  if (!anyReminder(p)) return out;
  for (let i = 0; i < REMINDER_DAYS; i++) {
    const date = addDays(today, i);
    if (date >= firstMonday(year + 1)) break;
    if (i === 0 && (sentToday || hourNow >= hour)) continue;
    const marks = p.day ? pendingMarks(goals, date) : [];
    const sp = special(goals, year, today, date, p);
    const names = listNames(marks.map((m) => m.name));
    if (sp) {
      out.push({ date, hour, ...sp, body: sp.body + (marks.length ? ' ¿Ya hiciste hoy ' + names + '?' : ''), marks });
    } else if (marks.length) {
      const g = goals.find((x) => x.id === marks[0]!.goalId)!, monday = weekStart(date);
      const done = g.days.filter((x) => x.ok && x.d >= monday && x.d <= date).length;
      out.push({
        date, hour, kind: 'day', marks,
        title: marks.length === 1 ? names : 'Tus metas de hoy',
        body: marks.length > 1 ? '¿Ya hiciste ' + names + '?'
          : '¿Ya lo hiciste hoy?' + (date === today ? ' Llevás ' + done + ' de ' + plannedDays(g, monday) + '.' : ''),
      });
    }
  }
  return out;
}
