/**
 * Recordatorios de las metas (docs/metas.md): notificaciones locales, programadas en el teléfono.
 * Qué toca cada día lo decide `planReminders` (@kova/domain); acá se programan y se atienden sus botones.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { anyReminder, NO_REMINDERS, pendingMarks, planReminders, type ReminderPrefs } from '@kova/domain';
import * as Notifications from 'expo-notifications';
import { loadSnapshot, markOutside, snapshotToday, usable, type Snapshot } from './metasFuera';

const CHANNEL = 'metas', ONE = 'metas-una', MANY = 'metas-varias', DONE = 'hecho', SKIP = 'hoy-no';
const PREFS = 'kova:avisos:', SENT = 'kova:avisos-plan';
const idOf = (date: string) => 'metas-' + date;

export const remindersAvailable = true;

export async function loadReminders(user: string): Promise<ReminderPrefs> {
  try { return { ...NO_REMINDERS, ...JSON.parse((await AsyncStorage.getItem(PREFS + user)) ?? '{}') }; } catch { return NO_REMINDERS; }
}
export async function saveReminders(user: string, p: ReminderPrefs): Promise<void> {
  await AsyncStorage.setItem(PREFS + user, JSON.stringify(p));
  await applyReminders(await loadSnapshot());
}

/** El sistema deja mostrar avisos. `ask`: pedir el permiso si todavía no se pidió. */
export async function allowed(ask = false): Promise<boolean> {
  if (ask) await setup();
  const now = await Notifications.getPermissionsAsync();
  if (now.granted || !ask || !now.canAskAgain) return now.granted;
  return (await Notifications.requestPermissionsAsync()).granted;
}

let ready: Promise<unknown> | null = null;
const setup = () => (ready ??= Promise.all([
  Notifications.setNotificationChannelAsync(CHANNEL, { name: 'Metas', description: 'Recordatorios de tus metas del año', importance: Notifications.AndroidImportance.DEFAULT }),
  Notifications.setNotificationCategoryAsync(ONE, [
    { identifier: DONE, buttonTitle: 'Sí, hecho', options: { opensAppToForeground: false } },
    { identifier: SKIP, buttonTitle: 'Hoy no', options: { opensAppToForeground: false } },
  ]),
  Notifications.setNotificationCategoryAsync(MANY, [
    { identifier: DONE, buttonTitle: 'Hice todas', options: { opensAppToForeground: false } },
    { identifier: SKIP, buttonTitle: 'Hoy no', options: { opensAppToForeground: false } },
  ]),
]).catch((e) => { ready = null; throw e; }));

// De a uno: dos programaciones a la vez se pisarían.
let queue: Promise<unknown> = Promise.resolve();
/** Vuelve a programar los próximos días con la copia vigente. Sin copia, no queda ninguno. */
export function applyReminders(s: Snapshot | null): Promise<void> {
  const run = queue.then(() => apply(s));
  queue = run.catch(() => undefined);
  return run;
}

async function apply(s: Snapshot | null): Promise<void> {
  for (const n of await Notifications.getAllScheduledNotificationsAsync()) {
    if (n.identifier.startsWith('metas-')) await Notifications.cancelScheduledNotificationAsync(n.identifier);
  }
  if (!s) {
    for (const n of await Notifications.getPresentedNotificationsAsync()) {
      if (n.request.identifier.startsWith('metas-')) await Notifications.dismissNotificationAsync(n.request.identifier);
    }
    return;
  }
  if (!usable(s)) return;
  const p = await loadReminders(s.user);
  if (!anyReminder(p)) return;
  const today = snapshotToday(s), now = new Date(), hour = now.getHours() + now.getMinutes() / 60;
  // El de hoy ya hecho en la app: se va de la barra.
  if (!pendingMarks(s.goals, today).length) {
    const shown = (await Notifications.getPresentedNotificationsAsync()).find((n) => n.request.identifier === idOf(today));
    if (shown?.request.content.data?.kind === 'day') await Notifications.dismissNotificationAsync(idOf(today));
  }
  if (!(await allowed())) return;
  await setup();
  // Si hoy ya salió uno, cambiar la hora no manda otro.
  const before = JSON.parse((await AsyncStorage.getItem(SENT)) ?? '{}') as Record<string, number>;
  const sent = before[today] != null && hour >= before[today]!;
  const plan = planReminders(s.goals, s.year, today, hour, p, sent);
  for (const r of plan) {
    const [y, m, d] = r.date.split('-').map(Number) as [number, number, number];
    await Notifications.scheduleNotificationAsync({
      identifier: idOf(r.date),
      content: {
        title: r.title, body: r.body,
        data: { metas: true, kind: r.kind, date: r.date, habits: r.marks.map((x) => x.habitId) },
        ...(r.marks.length ? { categoryIdentifier: r.marks.length === 1 ? ONE : MANY } : {}),
      },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: new Date(y, m - 1, d, r.hour), channelId: CHANNEL },
    });
  }
  await AsyncStorage.setItem(SENT, JSON.stringify({ ...(sent ? { [today]: before[today] } : {}), ...Object.fromEntries(plan.map((r) => [r.date, r.hour])) }));
}

/** Un botón del aviso. Puede llegar dos veces (tarea y app abierta): marcar es idempotente. */
export async function onAction(r: Notifications.NotificationResponse): Promise<void> {
  // Con la app cerrada los datos llegan como texto (`dataString`) y no como objeto.
  const content = r.notification.request.content as { data?: unknown; dataString?: string };
  const data = (content.data ?? JSON.parse(content.dataString ?? 'null')) as { metas?: boolean; date?: string; habits?: string[] } | null;
  if (!data?.metas || r.actionIdentifier === Notifications.DEFAULT_ACTION_IDENTIFIER) return;
  await Notifications.dismissNotificationAsync(r.notification.request.identifier).catch(() => undefined);
  if (r.actionIdentifier === DONE && data.date && data.habits?.length) await markOutside(data.habits, data.date);
}

/** Tocar el aviso abre las metas, también cuando eso fue lo que abrió la app. */
export function onOpenReminder(open: () => void): () => void {
  const take = (r: Notifications.NotificationResponse | null) => {
    if (r?.actionIdentifier !== Notifications.DEFAULT_ACTION_IDENTIFIER || !r.notification.request.content.data?.metas) return;
    Notifications.clearLastNotificationResponse();
    open();
  };
  take(Notifications.getLastNotificationResponse());
  const sub = Notifications.addNotificationResponseReceivedListener(take);
  return () => sub.remove();
}
