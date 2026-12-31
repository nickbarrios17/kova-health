/**
 * Lo que corre con la app cerrada (docs/metas.md): los botones de los avisos y los widgets. Se registra
 * al cargar index.ts, porque Android levanta la app sin pantalla para ejecutarlo.
 */
import * as Notifications from 'expo-notifications';
import * as TaskManager from 'expo-task-manager';
import { Platform } from 'react-native';
import { registerWidgetTaskHandler } from 'react-native-android-widget';
import { applyReminders, onAction } from './avisos';
import { clearPhotoReminders } from './fotosAviso';
import { kova } from './client';
import { clearSnapshot, flushFor, loadSnapshot, markOutside, onSnapshot, saveSnapshot, snapshotToday } from './metasFuera';
import { MARK, updateWidgets, widgetView } from './widgets';
import { freshGoals } from './yearGoals';
import { goalsYear } from '@kova/domain';

const TASK = 'kova-avisos';
/** Un widget que se actualiza solo vuelve a pedir los datos si la copia tiene más que esto. */
const OLD_MS = 30 * 60_000;

let refreshing: Promise<void> | null = null;
/** Trae las metas con la app cerrada (los cuatro widgets piden a la vez: alcanza con una). */
const refresh = () => (refreshing ??= (async () => {
  const s = await loadSnapshot();
  if (!s || Date.now() - Date.parse(s.savedAt) < OLD_MS) return;
  await flushFor(s.user);
  const { data } = await kova.supabase.auth.getSession();
  if (data.session?.user.id !== s.user) return;
  const today = snapshotToday(s), year = goalsYear(today);
  await saveSnapshot({ user: s.user, timeZone: s.timeZone, year, goals: await freshGoals(year, today) });
})().catch(() => undefined).finally(() => { refreshing = null; }));

if (Platform.OS === 'android') {
  onSnapshot(updateWidgets);
  onSnapshot(applyReminders);

  registerWidgetTaskHandler(async ({ widgetInfo, widgetAction, clickAction, clickActionData, renderWidget }) => {
    if (widgetAction === 'WIDGET_DELETED') return;
    const s = await loadSnapshot();
    if (widgetAction === 'WIDGET_CLICK' && clickAction === MARK && s) {
      const { habitId, date } = clickActionData as { habitId: string; date: string };
      // Un widget dibujado ayer todavía dice «hoy»: ese toque solo lo pone al día.
      if (date === snapshotToday(s)) await markOutside([habitId], date);
    }
    renderWidget(widgetView(widgetInfo.widgetName, widgetInfo, await loadSnapshot()));
    if (widgetAction === 'WIDGET_UPDATE' || widgetAction === 'WIDGET_ADDED') await refresh();
  });

  Notifications.setNotificationHandler({
    handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: false, shouldSetBadge: false }),
  });
  // Con la app abierta llega por acá; cerrada o en segundo plano, por la tarea.
  Notifications.addNotificationResponseReceivedListener((r) => { onAction(r).catch(() => undefined); });
  TaskManager.defineTask<Notifications.NotificationTaskPayload>(TASK, async ({ data }) => {
    if (data && 'actionIdentifier' in data) await onAction(data);
  });
  Notifications.registerTaskAsync(TASK).catch((e) => console.warn('[kova] tarea de avisos:', String(e).slice(0, 200)));

  kova.supabase.auth.onAuthStateChange((event) => { 
    if (event !== 'SIGNED_OUT') return;
    clearSnapshot().catch(() => undefined);
    clearPhotoReminders().catch(() => undefined);
  });
}
