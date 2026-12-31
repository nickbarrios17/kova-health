/**
 * Recordatorio de fotos de progreso (docs/fotos.md): notificaciones locales, apagadas por defecto.
 * Qué dice y cuándo lo decide `planPhotoReminders` (@kova/domain).
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { localDate, PHOTO_HOUR, planPhotoReminders, type WeightUnit } from '@kova/domain';
import * as Notifications from 'expo-notifications';
import { allowed } from './avisos';
import { kova } from './client';

const CHANNEL = 'fotos', PREF = 'kova:fotos-aviso:', ID = 'fotos-';

const userId = async () => (await kova.supabase.auth.getSession()).data.session?.user.id ?? null;
const cancelAll = async () => {
  for (const n of await Notifications.getAllScheduledNotificationsAsync()) {
    if (n.identifier.startsWith(ID)) await Notifications.cancelScheduledNotificationAsync(n.identifier);
  }
};

// De a uno: dos programaciones a la vez se pisarían.
let queue: Promise<unknown> = Promise.resolve();
function oneByOne(fn: () => Promise<void>): Promise<void> {
  const run = queue.then(fn);
  queue = run.catch(() => undefined);
  return run;
}

export async function photoReminderOn(): Promise<boolean> {
  const u = await userId();
  return !!u && (await AsyncStorage.getItem(PREF + u)) === '1';
}

/** Vuelve a programar con las últimas fotos y mediciones. Sin conexión quedan los que había. */
export const refreshPhotoReminder = (timeZone: string, unit: WeightUnit): Promise<void> => oneByOne(async () => {
  const user = await userId();
  if (!user || !(await photoReminderOn())) return cancelAll();
  if (!(await allowed())) return;
  const now = new Date(), today = localDate(now, timeZone);
  const data = await kova.photos.reminderData(today);
  if ((await userId()) !== user) return; // se cerró la sesión mientras tanto
  await Notifications.setNotificationChannelAsync(CHANNEL, { name: 'Fotos de progreso', description: 'Recordatorio para sacarte otra foto', importance: Notifications.AndroidImportance.DEFAULT });
  await cancelAll();
  for (const r of planPhotoReminders(data, today, now.getHours() + now.getMinutes() / 60, unit)) {
    const [y, m, d] = r.date.split('-').map(Number) as [number, number, number];
    await Notifications.scheduleNotificationAsync({
      identifier: ID + r.date,
      content: { title: r.title, body: r.body, data: { fotos: true } },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: new Date(y, m - 1, d, PHOTO_HOUR), channelId: CHANNEL },
    });
  }
});

/** Prende o apaga. Devuelve si el teléfono deja mostrar avisos. */
export async function setPhotoReminder(on: boolean, timeZone: string, unit: WeightUnit): Promise<boolean> {
  const user = await userId();
  if (!user) return true;
  const ok = on ? await allowed(true) : true;
  await AsyncStorage.setItem(PREF + user, on ? '1' : '0');
  await refreshPhotoReminder(timeZone, unit);
  return ok;
}

/** Al cerrar sesión no queda ninguno: dicen datos del cuerpo. */
export const clearPhotoReminders = (): Promise<void> => oneByOne(async () => {
  await cancelAll();
  for (const n of await Notifications.getPresentedNotificationsAsync()) {
    if (n.request.identifier.startsWith(ID)) await Notifications.dismissNotificationAsync(n.request.identifier);
  }
});

/** Tocar el aviso abre las fotos, también cuando eso fue lo que abrió la app. */
export function onOpenPhotoReminder(open: () => void): () => void {
  const take = (r: Notifications.NotificationResponse | null) => {
    if (r?.actionIdentifier !== Notifications.DEFAULT_ACTION_IDENTIFIER || !r.notification.request.content.data?.fotos) return;
    Notifications.clearLastNotificationResponse();
    open();
  };
  take(Notifications.getLastNotificationResponse());
  const sub = Notifications.addNotificationResponseReceivedListener(take);
  return () => sub.remove();
}
