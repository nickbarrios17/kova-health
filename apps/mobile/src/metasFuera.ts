/**
 * Las metas fuera de la app (docs/metas.md, etapa 3): una copia de lo último que se vio, guardada en el
 * teléfono, de la que salen los avisos y los widgets aunque la app esté cerrada o sin señal.
 * Marcar desde ahí usa la misma cola de envíos que la app.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { goalsYear, localDate, newId, type YearGoal } from '@kova/domain';
import { kova, outbox } from './client';
import { DEVICE_KEY } from './deviceKey';

const KEY = 'kova:metas';
export interface Snapshot { user: string; timeZone: string; year: number; savedAt: string; goals: YearGoal[] }

type Listener = (s: Snapshot | null) => Promise<void>;
const listeners = new Set<Listener>();
/** Avisos y widgets se enteran acá de cada cambio. */
export const onSnapshot = (l: Listener) => { listeners.add(l); };

// De a un cambio por vez: dos marcas seguidas leerían la misma copia y una se perdería.
let lock: Promise<unknown> = Promise.resolve();
function change<T>(fn: () => Promise<T>): Promise<T> {
  const run = lock.then(fn);
  lock = run.catch(() => undefined);
  return run;
}

export async function loadSnapshot(): Promise<Snapshot | null> {
  try { return JSON.parse((await AsyncStorage.getItem(KEY)) ?? 'null') as Snapshot | null; } catch { return null; }
}

/** Avisa a todos con la copia vigente. Que uno falle no frena al resto. */
export async function publish(): Promise<void> {
  const s = await loadSnapshot();
  await Promise.all([...listeners].map((l) => l(s).catch((e) => console.warn('[kova] metas fuera de la app:', String(e).slice(0, 200)))));
}

export async function saveSnapshot(s: Omit<Snapshot, 'savedAt'>): Promise<void> {
  await change(() => AsyncStorage.setItem(KEY, JSON.stringify({ ...s, savedAt: new Date().toISOString() } satisfies Snapshot)));
  await publish();
}

/** Al cerrar sesión: nada de esa cuenta queda en avisos ni widgets. */
export async function clearSnapshot(): Promise<void> {
  await change(() => AsyncStorage.removeItem(KEY));
  await publish();
}

export const snapshotToday = (s: Snapshot) => localDate(new Date(), s.timeZone);
/** La copia sirve para hoy: es del año de metas en curso. */
export const usable = (s: Snapshot | null): s is Snapshot => !!s && s.goals.length > 0 && goalsYear(snapshotToday(s)) === s.year;

const withDay = (goals: YearGoal[], habitId: string, date: string, done: boolean) => goals.map((g) => {
  if (g.habitId !== habitId) return g;
  const days = g.days.filter((x) => x.d !== date);
  if (done) days.push({ d: date, v: 1, t: 1, ok: true });
  return { ...g, days };
});

/** Una marca hecha en la app se refleja en la copia. */
export async function noteMark(habitId: string, date: string, done: boolean): Promise<void> {
  await change(async () => {
    const s = await loadSnapshot();
    if (s) await AsyncStorage.setItem(KEY, JSON.stringify({ ...s, goals: withDay(s.goals, habitId, date, done) }));
  });
  await publish();
}

/** Envía la cola solo con la sesión de esa cuenta a mano: sin ella el servidor rechazaría la marca y se perdería. */
export async function flushFor(user: string): Promise<void> {
  const { data } = await kova.supabase.auth.getSession();
  if (data.session?.user.id === user) await outbox.flush();
}

/** Marca hábitos como hechos desde un aviso o un widget. Lo que ya estaba marcado no se repite. */
export async function markOutside(habitIds: string[], date: string): Promise<void> {
  const user = await change(async () => {
    const s = await loadSnapshot();
    if (!s) return null;
    const device = await AsyncStorage.getItem(DEVICE_KEY);
    let goals = s.goals;
    for (const id of habitIds) {
      const g = goals.find((x) => x.habitId === id);
      if (!g || g.days.some((x) => x.ok && x.d === date)) continue;
      await outbox.enqueue({ kind: 'log_habit', input: { id: newId(), habit_id: id, local_date: date, device_id: device } });
      goals = withDay(goals, id, date, true);
    }
    if (goals !== s.goals) await AsyncStorage.setItem(KEY, JSON.stringify({ ...s, goals }));
    return s.user;
  });
  if (!user) return;
  await publish();
  await flushFor(user).catch(() => undefined); // sin señal queda en la cola
}
