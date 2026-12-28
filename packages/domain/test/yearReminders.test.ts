import { describe, expect, it } from 'vitest';
import { addDays } from '../src/format.js';
import { yearState, yearWeeks, type YearGoal } from '../src/yearGoals.js';
import { clampHour, NO_REMINDERS, pendingMarks, planReminders, weekGap, type ReminderPrefs } from '../src/yearReminders.js';

const W = yearWeeks(2027);
const goal = (id: string, planned: number, done: number[], over: Partial<YearGoal> = {}): YearGoal => ({
  id, source: 'habit', name: id, icon: null, habitId: 'h-' + id, startDate: W[0]!, endDate: null, startValue: null, goalValue: null,
  reward: null, rewardWeeks: null, rewardSince: null, rewardUnlocked: false, rewardSeen: false, rewardClaimed: false, targets: [{ from: W[0]!, daysPerWeek: planned, targetValue: null }],
  days: done.flatMap((n, i) => Array.from({ length: n }, (_, k) => ({ d: addDays(W[i]!, k), v: 1, t: 1, ok: true }))), ...over,
});
const auto = (id: string, planned: number, done: number[]) => goal(id, planned, done, { source: 'workouts', habitId: null });
const only = (p: Partial<ReminderPrefs>): ReminderPrefs => ({ ...NO_REMINDERS, ...p });
const ALL = only({ day: true, risk: true, rev: true, sun: true });
const plan = (g: YearGoal[], today: string, p: ReminderPrefs, hour = 10, sent = false) => planReminders(g, 2027, today, hour, p, sent);
const day = (w: number, d: number) => addDays(W[w]!, d);

describe('recordatorios: cuándo', () => {
  it('apagados no programan nada', () => expect(plan([goal('Leer', 4, [0])], day(0, 0), NO_REMINDERS)).toEqual([]));
  it('como mucho uno por día y siempre entre las 8 y las 21', () => {
    const r = plan([goal('Leer', 7, [7, 0]), auto('Entrenar', 3, [3, 0])], day(1, 0), { ...ALL, hour: 23 });
    expect(new Set(r.map((x) => x.date)).size).toBe(r.length);
    expect(r.every((x) => x.hour === 21)).toBe(true);
    expect([clampHour(3), clampHour(8), clampHour(NaN)]).toEqual([8, 8, 20]);
  });
  it('hoy no, si la hora ya pasó o ya salió uno', () => {
    const g = [goal('Leer', 7, [0])], t = day(0, 0), p = only({ day: true });
    expect(plan(g, t, p, 19.9)[0]!.date).toBe(t);
    expect(plan(g, t, p, 20)[0]!.date).toBe(addDays(t, 1));
    expect(plan(g, t, p, 10, true)[0]!.date).toBe(addDays(t, 1));
  });
  it('antes del 4 de enero no hay avisos de esos días', () => {
    const r = plan([goal('Leer', 4, [])], '2026-12-28', only({ day: true }));
    expect(r[0]!.date).toBe('2027-01-04');
  });
  it('no sigue con las metas del año cuando terminó', () => {
    const r = plan([goal('Leer', 7, [])], day(51, 4), only({ day: true }));
    expect(r.map((x) => x.date)).toEqual([day(51, 4), day(51, 5), day(51, 6)]);
  });
});

describe('recordatorio diario', () => {
  it('solo metas manuales sin marcar, y no con la semana ya completa', () => {
    const t = day(0, 2);
    const g = [goal('Leer', 4, [2]), goal('Meditar', 7, [3]), goal('Agua', 2, [2]), auto('Entrenar', 3, [0])];
    expect(pendingMarks(g, t).map((m) => m.name)).toEqual(['Leer']);
    const [r] = plan(g, t, only({ day: true }));
    expect(r).toMatchObject({ kind: 'day', title: 'Leer', body: '¿Ya lo hiciste hoy? Llevás 2 de 4.' });
  });
  it('la cifra solo va si es de hoy', () => {
    const r = plan([goal('Leer', 4, [1])], day(0, 1), only({ day: true }));
    expect(r[1]!.body).toBe('¿Ya lo hiciste hoy?');
  });
  it('varias en un solo aviso', () => {
    const [r] = plan([goal('Leer', 4, [0]), goal('Meditar', 4, [0]), goal('Agua', 4, [0])], day(0, 0), only({ day: true }));
    expect(r).toMatchObject({ title: 'Tus metas de hoy', body: '¿Ya hiciste Leer, Meditar y Agua?' });
    expect(r!.marks).toHaveLength(3);
  });
});

describe('racha en riesgo', () => {
  const p = only({ risk: true });
  it('el jueves abajo del 70 %, con lo que falta', () => {
    const g = [auto('Entrenar', 3, [3, 1]), auto('Caminar', 5, [5, 2])];
    const [r] = plan(g, day(1, 3), p);
    expect(r).toMatchObject({ date: day(1, 3), title: 'Tu racha de 1 semana todavía se salva', body: 'Vas 36 %. Para llegar al 70 % te alcanza con: Entrenar 2 días.' });
  });
  it('programado antes, va sin cifras', () => {
    const [r] = plan([auto('Entrenar', 3, [3, 0])], day(1, 0), p);
    expect(r).toMatchObject({ date: day(1, 3), body: 'Mirá qué te falta para llegar al 70 %.' });
  });
  it('no sale si ya está a salvo o si ya no se puede', () => {
    expect(plan([auto('Entrenar', 3, [3, 3])], day(1, 3), p)).toEqual([]);
    expect(plan([auto('Caminar', 7, [7, 0])], day(1, 3), p)).toEqual([]); // 4 de 7
  });
  it('lo mínimo que falta respeta los días que quedan', () => {
    const g = [auto('a', 4, [1])], s = yearState(g, 2027, day(0, 0));
    expect(weekGap(g, s.current!, day(0, 0), 0.7)).toMatchObject([{ days: 2 }]);
    const late = yearState(g, 2027, day(0, 5));
    expect(weekGap(g, late.current!, day(0, 5), 0.7)).toMatchObject([{ days: 2 }]);
    expect(weekGap(g, late.current!, day(0, 6), 0.7)).toBeNull();
  });
});

describe('revancha y domingo', () => {
  it('la revancha avisa lunes y jueves, y le gana al riesgo', () => {
    const g = [auto('Entrenar', 3, [3, 3, 0, 0])];
    const r = plan(g, day(3, 0), only({ risk: true, rev: true }));
    expect(r.map((x) => [x.date, x.kind])).toEqual([[day(3, 0), 'rev'], [day(3, 3), 'rev']]);
    expect(r[0]!.body).toBe('Vas 0 %. Completá la semana al 100 % y recuperás tu racha de 2 semanas.');
    expect(r[1]!.body).not.toContain('Vas');
  });
  it('sin abrir la app el lunes, aclara que es con lo último visto', () => {
    const r = plan([auto('Entrenar', 3, [3, 0])], day(1, 5), only({ rev: true }));
    expect(r).toMatchObject([{ date: day(2, 0), kind: 'rev' }]);
    expect(r[0]!.body).toContain('Con lo último que vio');
    expect(plan([auto('Entrenar', 3, [3, 3])], day(1, 5), only({ rev: true }))).toEqual([]);
  });
  it('no avisa una revancha que ya no se puede completar', () => {
    expect(plan([auto('Entrenar', 6, [6, 0, 0])], day(2, 3), only({ rev: true }))).toEqual([]);
  });
  it('domingo: completa, a salvo o sin cifras', () => {
    const p = only({ sun: true });
    expect(plan([auto('a', 3, [3])], day(0, 4), p)[0]).toMatchObject({ date: day(0, 6), title: 'Semana completa' });
    expect(plan([auto('a', 4, [3])], day(0, 6), p)[0]!.body).toBe('Vas 75 %. Esta semana ya suma para tu racha.');
    expect(plan([auto('a', 4, [1])], day(0, 4), p)[0]!.body).toBe('Abrí Kova Health para ver cómo cierra.');
  });
  it('el aviso especial suma las metas sin marcar de ese día', () => {
    const [r] = plan([goal('Leer', 4, [4, 1])], day(1, 3), only({ day: true, risk: true }));
    expect(r!.kind).toBe('risk');
    expect(r!.body).toMatch(/ ¿Ya hiciste hoy Leer\?$/);
    expect(r!.marks).toHaveLength(1);
  });
});
