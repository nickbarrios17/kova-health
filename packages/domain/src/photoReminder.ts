/**
 * Recordatorio de fotos de progreso (docs/fotos.md): cuándo toca y qué dice. Se programa en el teléfono
 * con lo último que vio la app, así que una cifra solo va si las mediciones son recientes.
 */
import type { WeightGoal } from './energy.js';
import { addDays, nf } from './format.js';
import type { WeightUnit } from './units.js';

export const PHOTO_FIRST_DAYS = 28;
export const PHOTO_REPEAT_DAYS = 14;
export const PHOTO_HOUR = 10;
/** Cuántos se dejan programados. Sin abrir la app, después de estos paran solos. */
const AHEAD = 3;

export type PhotoMetric = 'weight_kg' | 'body_fat_pct' | 'muscle_mass_kg';
export interface PhotoReminderData {
  /** Fecha de la última foto; null si nunca sacó. */
  lastPhoto: string | null;
  goal: WeightGoal | null;
  rows: Array<{ metric: PhotoMetric; local_date: string; value: number }>;
}
export interface PhotoReminder { date: string; title: string; body: string }

/** Menos que esto es la variación normal de un día a otro. */
const NOISE: Record<PhotoMetric, number> = { weight_kg: 0.5, body_fat_pct: 0.5, muscle_mass_kg: 0.3 };
const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);
const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;

/** Cuánto cambió desde la foto: el promedio de esa semana contra el de la última. null si no se puede decir. */
function change(rows: PhotoReminderData['rows'], metric: PhotoMetric, photo: string, on: string): number | null {
  const mine = rows.filter((r) => r.metric === metric && r.local_date <= on);
  const last = mine.reduce((a, r) => (r.local_date > a ? r.local_date : a), '');
  if (!last || daysBetween(photo, last) < 14 || daysBetween(last, on) > 14) return null;
  const before = mine.filter((r) => Math.abs(daysBetween(photo, r.local_date)) <= 7);
  if (!before.length) return null;
  const now = mine.filter((r) => r.local_date >= addDays(last, -6) && daysBetween(photo, r.local_date) > 7);
  const d = mean(now.map((r) => r.value)) - mean(before.map((r) => r.value));
  return Math.abs(d) >= NOISE[metric] ? d : null;
}

function changesText(p: PhotoReminderData, on: string, unit: WeightUnit): string {
  const kg = (n: number) => nf(Math.abs(n) * (unit === 'lb' ? 2.20462 : 1), 1) + ' ' + unit;
  const get = (m: PhotoMetric) => change(p.rows, m, p.lastPhoto!, on) ?? 0;
  const weight = get('weight_kg'), fat = get('body_fat_pct'), muscle = get('muscle_mass_kg');
  const down: string[] = [], up: string[] = [];
  // Solo lo que va para donde la persona quiere: subir de peso se dice si esa es la meta, y bajar si no.
  if (weight < 0 && p.goal !== 'gain') down.push(kg(weight));
  if (weight > 0 && p.goal === 'gain') up.push(kg(weight));
  if (fat < 0) down.push(nf(-fat, 1) + (nf(-fat, 1) === '1' ? ' punto' : ' puntos') + ' de grasa corporal');
  if (muscle > 0) up.push(kg(muscle) + ' de masa muscular');
  return [down.length ? 'bajaste ' + down.join(' y ') : '', up.length ? 'subiste ' + up.join(' y ') : ''].filter(Boolean).join(', y ');
}

/** Los próximos avisos: a las 4 semanas de la última foto y después cada 2. `hourNow` con decimales. */
export function planPhotoReminders(p: PhotoReminderData, today: string, hourNow: number, unit: WeightUnit = 'kg'): PhotoReminder[] {
  if (!p.lastPhoto) return [];
  const first = hourNow < PHOTO_HOUR ? today : addDays(today, 1);
  const k = Math.max(0, Math.ceil((daysBetween(p.lastPhoto, first) - PHOTO_FIRST_DAYS) / PHOTO_REPEAT_DAYS));
  return Array.from({ length: AHEAD }, (_, i) => {
    const days = PHOTO_FIRST_DAYS + (k + i) * PHOTO_REPEAT_DAYS;
    const date = addDays(p.lastPhoto!, days);
    const text = changesText(p, date, unit);
    return {
      date,
      title: 'Hace ' + days / 7 + ' semanas que no subís una foto',
      body: text ? 'Desde la última ' + text + '. Sacate otra y mirá los cambios.' : 'Sacate otra y comparala con la última.',
    };
  });
}
