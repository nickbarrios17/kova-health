/** En el navegador no hay recordatorios (docs/web-celular.md). */
import type { WeightUnit } from '@kova/domain';
export async function photoReminderOn(): Promise<boolean> { return false; }
export async function refreshPhotoReminder(_timeZone: string, _unit: WeightUnit): Promise<void> { /* nada */ }
export async function setPhotoReminder(_on: boolean, _timeZone: string, _unit: WeightUnit): Promise<boolean> { return false; }
export async function clearPhotoReminders(): Promise<void> { /* nada */ }
export function onOpenPhotoReminder(_open: () => void): () => void { return () => undefined; }
