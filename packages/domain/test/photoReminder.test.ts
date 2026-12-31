import { describe, expect, it } from 'vitest';
import { addDays } from '../src/format.js';
import { planPhotoReminders, type PhotoMetric, type PhotoReminderData } from '../src/photoReminder.js';

const P = '2027-01-01';
const at = (metric: PhotoMetric, day: number, value: number) => ({ metric, local_date: addDays(P, day), value });
const data = (rows: PhotoReminderData['rows'], over: Partial<PhotoReminderData> = {}): PhotoReminderData => ({ lastPhoto: P, goal: 'lose', rows, ...over });
const body = (d: PhotoReminderData, day = 28, unit: 'kg' | 'lb' = 'kg') => planPhotoReminders(d, addDays(P, day), 8, unit)[0]!.body;

describe('recordatorio de fotos: cuándo', () => {
  it('a las 4 semanas y después cada 2', () => {
    const r = planPhotoReminders(data([]), P, 8);
    expect(r.map((x) => x.date)).toEqual([28, 42, 56].map((n) => addDays(P, n)));
    expect(r.map((x) => x.title)).toEqual([4, 6, 8].map((n) => 'Hace ' + n + ' semanas que no subís una foto'));
  });
  it('hoy solo si no pasó la hora, y nunca para atrás', () => {
    expect(planPhotoReminders(data([]), addDays(P, 28), 9.9)[0]!.date).toBe(addDays(P, 28));
    expect(planPhotoReminders(data([]), addDays(P, 28), 10)[0]!.date).toBe(addDays(P, 42));
    expect(planPhotoReminders(data([]), addDays(P, 100), 8)[0]!.date).toBe(addDays(P, 112));
  });
  it('sin fotos no hay aviso', () => expect(planPhotoReminders(data([], { lastPhoto: null }), P, 8)).toEqual([]));
});

describe('recordatorio de fotos: los cambios', () => {
  const full = [at('weight_kg', 0, 82), at('weight_kg', 27, 80.2), at('body_fat_pct', 0, 22), at('body_fat_pct', 27, 20.8), at('muscle_mass_kg', 0, 35), at('muscle_mass_kg', 27, 35.6)];
  it('peso, grasa y músculo', () => {
    expect(body(data(full))).toBe('Desde la última bajaste 1,8 kg y 1,2 puntos de grasa corporal, y subiste 0,6 kg de masa muscular. Sacate otra y mirá los cambios.');
    expect(body(data(full.slice(0, 2)), 28, 'lb')).toContain('bajaste 4 lb.');
  });
  it('compara promedios, no un día suelto', () => {
    expect(body(data([at('weight_kg', -1, 81), at('weight_kg', 1, 83), at('weight_kg', 25, 79), at('weight_kg', 27, 81)]))).toContain('bajaste 2 kg.');
  });
  const none = 'Sacate otra y comparala con la última.';
  it('no dice la variación normal ni lo que va al revés de la meta', () => {
    expect(body(data([at('weight_kg', 0, 80), at('weight_kg', 27, 79.7)]))).toBe(none);
    const up = [at('weight_kg', 0, 80), at('weight_kg', 27, 82)], down = [at('weight_kg', 0, 80), at('weight_kg', 27, 78)];
    expect(body(data(up))).toBe(none);
    expect(body(data(up, { goal: 'gain' }))).toContain('subiste 2 kg.');
    expect(body(data(down, { goal: 'gain' }))).toBe(none);
    expect(body(data([at('body_fat_pct', 0, 20), at('body_fat_pct', 27, 22), at('muscle_mass_kg', 0, 35), at('muscle_mass_kg', 27, 34)]))).toBe(none);
  });
  it('sin medición cerca de la foto, o con la última vieja, va sin cifras', () => {
    expect(body(data([at('weight_kg', 10, 82), at('weight_kg', 27, 80)]))).toBe(none);
    const r = planPhotoReminders(data([at('weight_kg', 0, 82), at('weight_kg', 27, 80)]), addDays(P, 27), 8);
    expect(r.map((x) => x.body === none)).toEqual([false, true, true]);
  });
});
