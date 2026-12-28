import { describe, expect, it } from 'vitest';
import { addDays } from '../src/format.js';
import { changeFrom, firstMonday, goalStart, goalsYear, waistTrend, weekMessage, yearState, yearWeeks, type YearGoal } from '../src/yearGoals.js';

const W = yearWeeks(2027);
/** Una meta con `done[i]` días cumplidos en la semana i. */
const goal = (id: string, planned: number, done: number[], over: Partial<YearGoal> = {}): YearGoal => ({
  id, source: 'habit', name: id, icon: null, habitId: null, startDate: W[0]!, endDate: null, startValue: null, goalValue: null,
  reward: null, rewardWeeks: null, targets: [{ from: W[0]!, daysPerWeek: planned, targetValue: null }],
  days: done.flatMap((n, i) => Array.from({ length: n }, (_, k) => ({ d: addDays(W[i]!, k), v: 1, t: 1, ok: true }))), ...over,
});
/** Lunes de la semana n: las n anteriores ya cerraron. */
const after = (n: number) => W[n]!;

describe('calendario', () => {
  it('2027 tiene 52 semanas desde el lunes 4 de enero', () => {
    expect(firstMonday(2027)).toBe('2027-01-04');
    expect(W).toHaveLength(52);
    expect(W[51]).toBe('2027-12-27');
    expect(yearWeeks(2026)).toHaveLength(53);
  });
  it('el año de metas sigue la semana ISO', () => {
    expect(goalsYear('2026-12-27')).toBe(2027); // la primera edición se arma antes
    expect(goalsYear('2028-01-02')).toBe(2027);
    expect(goalsYear('2028-01-03')).toBe(2028);
  });
  it('desde cuándo cuenta una meta nueva', () => {
    expect(goalStart('habit', 2027, '2026-12-27')).toBe('2027-01-04');
    expect(goalStart('workouts', 2027, '2027-01-20')).toBe('2027-01-04'); // automática en enero
    expect(goalStart('habit', 2027, '2027-01-20')).toBe('2027-01-25');
    expect(goalStart('habit', 2027, '2027-01-25')).toBe('2027-01-25'); // hoy es lunes
    expect(goalStart('workouts', 2027, '2027-06-09')).toBe('2027-06-14');
    expect(goalStart('workouts', 2027, '2027-01-20', true)).toBe('2027-01-25'); // ya hubo una igual
  });
  it('los cambios rigen desde el lunes siguiente', () => {
    expect(changeFrom('2027-01-04', '2027-01-06')).toBe('2027-01-11');
    expect(changeFrom('2027-01-04', '2026-12-27')).toBe('2027-01-04');
  });
});

describe('semana', () => {
  it('promedia las metas con tope en 100 %', () => {
    const s = yearState([goal('a', 3, [5]), goal('b', 4, [2])], 2027, addDays(W[0]!, 6));
    expect(s.current).toMatchObject({ avg: 0.75, color: 'yellow' });
    expect(s.current!.goals[0]).toMatchObject({ done: 5, planned: 3, pct: 1 });
  });
  it('70 % justo alcanza y 69 no', () => {
    const at = (a: number, b: number, c: number) => yearState([goal('a', 5, [a]), goal('b', 5, [b]), goal('c', 6, [c])], 2027, after(1));
    expect(at(5, 3, 3).weeks[0]!.avg).toBe(0.7);
    expect(at(5, 3, 3).streak).toBe(1);
    expect(at(5, 2, 3).streak).toBe(0);
  });
  it('la semana en curso es violeta y no roja', () => {
    expect(yearState([goal('a', 3, [1])], 2027, W[0]!).current!.color).toBe('violet');
    expect(yearState([goal('a', 3, [1])], 2027, after(1)).weeks[0]!.color).toBe('red');
  });
  it('un día repetido cuenta una vez y uno sin cumplir no cuenta', () => {
    const g = goal('a', 2, []);
    g.days = [{ d: W[0]!, v: 1, t: 1, ok: true }, { d: W[0]!, v: 1, t: 1, ok: true }, { d: addDays(W[0]!, 1), v: 1, t: 2, ok: false }];
    expect(yearState([g], 2027, W[0]!).current!.goals[0]!.done).toBe(1);
  });
  it('una meta que empieza después no baja las semanas anteriores', () => {
    const late = goal('b', 5, [], { startDate: W[1]! });
    const s = yearState([goal('a', 3, [3, 3]), late], 2027, after(2));
    expect(s.weeks[0]!.avg).toBe(1);
    expect(s.weeks[1]!.avg).toBe(0.5);
  });
  it('una meta quitada deja de contar desde su lunes', () => {
    const s = yearState([goal('a', 3, [3, 3]), goal('b', 5, [5], { endDate: W[1]! })], 2027, after(2));
    expect(s.weeks.slice(0, 2).map((w) => w.avg)).toEqual([1, 1]);
  });
  it('cambiar los días no reescribe lo cerrado', () => {
    const g = goal('a', 3, [3, 3]);
    g.targets.push({ from: W[1]!, daysPerWeek: 6, targetValue: null });
    expect(yearState([g], 2027, after(2)).weeks.slice(0, 2).map((w) => w.avg)).toEqual([1, 0.5]);
  });
  it('la cintura pide una medición por semana', () => {
    expect(yearState([goal('w', 5, [1], { source: 'waist' })], 2027, after(1)).weeks[0]!.avg).toBe(1);
  });
});

describe('racha y revancha', () => {
  const run = (weeks: number[], n = weeks.length) => yearState([goal('a', 4, weeks)], 2027, after(n));
  it('suma semanas cerradas; la que está en curso no suma ni corta', () => {
    expect(run([4, 3, 4]).streak).toBe(3);
    expect(run([4, 3, 4, 0], 3).streak).toBe(3);
  });
  it('una semana floja pausa la racha y la siguiente al 100 % la recupera', () => {
    const p = run([4, 4, 1]);
    expect(p).toMatchObject({ streak: 0, paused: 2 });
    const s = run([4, 4, 1, 4]);
    expect(s).toMatchObject({ streak: 3, paused: 0, best: 3 });
    expect(s.weeks[2]!.recovered).toBe(true);
    expect(s.goalStreaks.a).toBe(3); // también la de la meta
  });
  it('la revancha con menos de 100 % no recupera', () => {
    expect(run([4, 4, 1, 3])).toMatchObject({ streak: 1, paused: 0 }); // 75 %: empieza de nuevo
    expect(run([4, 4, 1, 1])).toMatchObject({ streak: 0, paused: 0 });
  });
  it('hay una por mes', () => {
    expect(run([4, 1, 4]).streak).toBe(2);
    expect(run([1, 4, 1])).toMatchObject({ paused: 1 }); // la primera no tenía racha: no gastó la revancha
    expect(run([4, 1, 4, 1])).toMatchObject({ streak: 0, paused: 2 }); // se jugaron el 18/1 y el 1/2
    const two = yearState([goal('a', 4, [4, 4, 4, 4, 1, 4, 1])], 2027, after(7)); // la del 8/2 ya se usó; la del 22/2 no se da
    expect(two).toMatchObject({ streak: 0, paused: 0 });
  });
  it('sin racha no hay nada que recuperar', () => {
    expect(run([1])).toMatchObject({ streak: 0, paused: 0 });
  });
  it('un dato que llega tarde salva la semana cerrada', () => {
    const g = goal('a', 4, [4, 2]);
    expect(yearState([g], 2027, after(2)).streak).toBe(0);
    g.days.push({ d: addDays(W[1]!, 5), v: 1, t: 1, ok: true });
    expect(yearState([g], 2027, after(2)).streak).toBe(2);
  });
  it('una semana sin metas no corta', () => {
    const a = goal('a', 4, [4], { endDate: W[1]! }), b = goal('b', 4, [0, 0, 4], { startDate: W[2]! });
    expect(yearState([a, b], 2027, after(3)).streak).toBe(2);
  });
  it('año completo', () => {
    const s = yearState([goal('a', 4, Array(52).fill(4))], 2027, firstMonday(2028));
    expect(s).toMatchObject({ streak: 52, best: 52, current: null });
  });
});

describe('días seguidos, cintura y mensajes', () => {
  it('hoy sin cumplir no corta; ayer sí; la cintura no suma', () => {
    const g = goal('a', 7, [3]);
    expect(yearState([g], 2027, addDays(W[0]!, 3)).dayRun).toBe(3);
    expect(yearState([g], 2027, addDays(W[0]!, 4))).toMatchObject({ dayRun: 0, bestDayRun: 3 });
    expect(yearState([goal('w', 1, [3], { source: 'waist' })], 2027, W[0]!).dayRun).toBe(0);
  });
  it('tendencia de 28 días', () => {
    const d = (x: string, v: number) => ({ d: x, v, t: null, ok: true });
    expect(waistTrend([d('2027-01-01', 99), d('2027-02-01', 90), d('2027-02-08', 89)], '2027-02-10')).toEqual({ avg: 89.5, n: 2, last: 89 });
    expect(waistTrend([], '2027-02-10')).toBeNull();
  });
  it('mensajes', () => {
    const m = (w: number[], day = 0) => weekMessage(yearState([goal('a', 4, w)], 2027, addDays(W[w.length - 1]!, day)));
    expect(m([2], 6)).toBe('Vas 50 %. Con 70 % la semana suma');
    expect(m([4, 2], 6)).toBe('Vas 50 %. Con 70 % seguís la racha');
    expect(m([4, 3], 6)).toBe('Vas 75 %. Racha a salvo');
    expect(m([4, 1, 3], 6)).toBe('Vas 75 %. Necesitás 100 % para recuperarla');
    expect(m([4, 4], 6)).toBe('Semana completa');
  });
});
