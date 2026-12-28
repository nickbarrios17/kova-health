/** En el navegador no hay recordatorios (docs/web-celular.md). */
import { NO_REMINDERS, type ReminderPrefs } from '@kova/domain';
export const remindersAvailable = false;
export async function loadReminders(_user: string): Promise<ReminderPrefs> { return NO_REMINDERS; }
export async function saveReminders(_user: string, _p: ReminderPrefs): Promise<void> { /* nada */ }
export async function allowed(_ask = false): Promise<boolean> { return false; }
export function onOpenReminder(_open: () => void): () => void { return () => undefined; }
