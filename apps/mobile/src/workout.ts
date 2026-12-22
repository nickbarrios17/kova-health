/**
 * Live workout engine. Local state is persisted on every change (recoverable after a crash) and every
 * server write goes through the durable outbox with client UUIDs, so it works offline and retries are
 * safe (docs/sync.md). The server stays authoritative.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { localDate, newId, KovaError } from '@kova/domain';
import { resendSession } from '@kova/api-client';
import { outbox, kova } from './client';

export interface LiveSet {
  id: string;
  w: number | null; // kg
  reps: number | null;
  done: boolean;
  completedAt?: string;
}

export interface LiveExercise {
  id: string; // workout_session_exercises.id (client-generated)
  exercise_id: string;
  name: string;
  rest_s: number;
  prevKg: number | null;
  bestKg: number | null; // for PR detection
  sets: LiveSet[];
  // The routine's targets, for the coach after the session (absent in sessions started before).
  targetMin?: number | null;
  targetMax?: number | null;
  plannedSets?: number;
}

export interface LiveSession {
  id: string;
  name: string;
  startedAt: string;
  pausedAt: string | null;
  pausedS: number;
  cur: number;
  exercises: LiveExercise[];
  restEndsAt: string | null;
  restTotal: number;
  routineId?: string; // absent in sessions started before
  /** Sent without routine and device: the server did not know one of them. */
  noRefs?: boolean;
}

const KEY = 'kova:live-session';

export async function loadLive(): Promise<LiveSession | null> {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as LiveSession) : null;
  } catch {
    return null;
  }
}

export async function saveLive(s: LiveSession | null) {
  if (s) await AsyncStorage.setItem(KEY, JSON.stringify(s));
  else await AsyncStorage.removeItem(KEY);
}

const flush = () => outbox.flush().catch(() => undefined);

export interface RoutineForStart {
  id: string;
  name: string;
  routine_exercises: Array<{
    exercise_id: string; position: number; target_sets: number; target_reps_min: number | null;
    target_reps_max: number | null; target_rest_s: number | null; target_load_kg: number | null;
  }>;
}

/** Builds the snapshot client-side (offline-capable) and queues start_session. */
export async function startFromRoutine(
  routine: RoutineForStart,
  names: Map<string, string>,
  lastKg: Map<string, number>,
  bestKg: Map<string, number>,
  deviceId: string | null,
  timeZone: string,
): Promise<LiveSession> {
  const id = newId();
  const items = [...routine.routine_exercises].sort((a, b) => a.position - b.position);
  const exercises: LiveExercise[] = items.map((it) => {
    const w = lastKg.get(it.exercise_id) ?? (it.target_load_kg != null ? Number(it.target_load_kg) : null);
    return {
      id: newId(),
      exercise_id: it.exercise_id,
      name: names.get(it.exercise_id) ?? 'Ejercicio',
      rest_s: it.target_rest_s ?? 90,
      prevKg: lastKg.get(it.exercise_id) ?? null,
      bestKg: bestKg.get(it.exercise_id) ?? null,
      targetMin: it.target_reps_min, targetMax: it.target_reps_max, plannedSets: it.target_sets,
      sets: Array.from({ length: it.target_sets }, () => ({ id: newId(), w, reps: it.target_reps_min, done: false })),
    };
  });
  const startedAt = new Date().toISOString();
  await outbox.enqueue({
    kind: 'start_session',
    input: {
      id,
      routine_id: routine.id,
      name: routine.name,
      started_at: startedAt,
      time_zone: timeZone,
      device_id: deviceId,
      exercises: exercises.map((e, position) => {
        const src = items[position]!;
        return {
          id: e.id, exercise_id: e.exercise_id, position, planned_sets: src.target_sets,
          planned_reps_min: src.target_reps_min, planned_reps_max: src.target_reps_max,
          planned_rest_s: src.target_rest_s, planned_load_kg: src.target_load_kg != null ? Number(src.target_load_kg) : null,
        };
      }),
    },
  });
  const s: LiveSession = { id, name: routine.name, startedAt, pausedAt: null, pausedS: 0, cur: 0, exercises, restEndsAt: null, restTotal: 0, routineId: routine.id };
  await saveLive(s);
  flush();
  return s;
}

const setInput = (ex: LiveExercise, set: LiveSet, setIdx: number, deviceId: string | null) => ({
  id: set.id, session_exercise_id: ex.id, set_index: setIdx, weight_kg: set.w, reps: set.reps, completed_at: set.completedAt, device_id: deviceId,
});

/** Sends the whole session again, with every done set (the server does not have it: docs/sync.md). */
export async function resendLive(s: LiveSession, deviceId: string | null, timeZone: string): Promise<void> {
  const device = s.noRefs ? null : deviceId;
  await resendSession(
    outbox,
    {
      id: s.id, routine_id: s.noRefs ? null : s.routineId ?? null, name: s.name, started_at: s.startedAt, time_zone: timeZone, device_id: device,
      exercises: s.exercises.map((e, position) => ({
        id: e.id, exercise_id: e.exercise_id, position, planned_sets: e.plannedSets ?? null,
        planned_reps_min: e.targetMin ?? null, planned_reps_max: e.targetMax ?? null, planned_rest_s: e.rest_s,
      })),
    },
    s.exercises.flatMap((e) => e.sets.flatMap((x, j) => (x.done ? [setInput(e, x, j, device)] : []))),
  );
  await outbox.flush();
}

/**
 * Marks a set done in two steps, so the screen can change at once: `next` is the session with the set
 * done and the rest timer running; `persist` queues the set for the server (call it before saving
 * `next`, so a crash in between never leaves a set shown as done that was never queued).
 */
export function markSetDone(s: LiveSession, exIdx: number, setIdx: number, deviceId: string | null): { next: LiveSession; persist: () => Promise<void> } {
  const ex = s.exercises[exIdx]!;
  const set = ex.sets[setIdx]!;
  if (set.reps == null || set.reps < 0) throw new KovaError('INVALID_INPUT', 'Indicá las repeticiones.');
  const completedAt = new Date().toISOString();
  const next = patchSet(s, exIdx, setIdx, { done: true, completedAt });
  next.restEndsAt = new Date(Date.now() + ex.rest_s * 1000).toISOString();
  next.restTotal = ex.rest_s;
  const input = setInput(ex, { ...set, completedAt }, setIdx, s.noRefs ? null : deviceId);
  return {
    next,
    persist: async () => {
      await outbox.enqueue({ kind: 'record_set', input });
      flush();
    },
  };
}

/** Undoes a done set on the server: it may still be queued, so flush first, then soft-delete. */
export async function unrecordSet(setId: string): Promise<void> {
  await outbox.flush().catch(() => undefined);
  await kova.workouts.deleteSet(setId);
}

/** The session with that set no longer done; re-recording needs a new id (the old one is a tombstone). */
export function setUndone(s: LiveSession, exIdx: number, setIdx: number): LiveSession {
  return patchSet(s, exIdx, setIdx, { done: false, completedAt: undefined, id: newId() });
}

export function patchSet(s: LiveSession, exIdx: number, setIdx: number, patch: Partial<LiveSet>): LiveSession {
  return {
    ...s,
    exercises: s.exercises.map((e, i) => (i !== exIdx ? e : { ...e, sets: e.sets.map((x, j) => (j === setIdx ? { ...x, ...patch } : x)) })),
  };
}

/**
 * Sets one field and carries it forward to the later, not-yet-done sets of the same exercise that
 * were still empty or still held the previous value, so a load typed once applies to the rest.
 */
export function fillForward(s: LiveSession, exIdx: number, setIdx: number, field: 'w' | 'reps', value: number | null): LiveSession {
  const sets = s.exercises[exIdx]!.sets;
  const prev = sets[setIdx]![field];
  return {
    ...s,
    exercises: s.exercises.map((e, i) => (i !== exIdx ? e : {
      ...e,
      sets: e.sets.map((x, j) => (j === setIdx || (j > setIdx && !x.done && value != null && (x[field] == null || x[field] === prev)) ? { ...x, [field]: value } : x)),
    })),
  };
}

export function addSet(s: LiveSession, exIdx: number): LiveSession {
  const ex = s.exercises[exIdx]!;
  const last = ex.sets[ex.sets.length - 1];
  return { ...s, exercises: s.exercises.map((e, i) => (i !== exIdx ? e : { ...e, sets: [...e.sets, { id: newId(), w: last?.w ?? null, reps: last?.reps ?? null, done: false }] })) };
}

export async function transition(s: LiveSession, action: 'pause' | 'resume' | 'complete' | 'abandon'): Promise<LiveSession | null> {
  const at = new Date().toISOString();
  await outbox.enqueue({ kind: 'transition_session', input: { id: s.id, action, at } });
  flush();
  if (action === 'complete' || action === 'abandon') {
    await saveLive(null);
    return null;
  }
  const next =
    action === 'pause'
      ? { ...s, pausedAt: at, restEndsAt: null }
      : { ...s, pausedAt: null, pausedS: s.pausedS + (s.pausedAt ? Math.max(0, (Date.now() - Date.parse(s.pausedAt)) / 1000) : 0) };
  await saveLive(next);
  return next;
}

export function elapsedS(s: LiveSession, now = Date.now()) {
  const end = s.pausedAt ? Date.parse(s.pausedAt) : now;
  return Math.max(0, (end - Date.parse(s.startedAt)) / 1000 - s.pausedS);
}

export interface Summary {
  name: string;
  durationS: number;
  volumeKg: number;
  sets: number;
  rows: Array<{ name: string; topKg: number | null; reps: number | null; pr: boolean }>;
  date: string;
  sessionId: string;
  /** Every exercise with its done sets and targets, for the coach. */
  detail: Array<{ exerciseId: string; name: string; sets: Array<{ kg: number | null; reps: number | null }>; targetMin: number | null; targetMax: number | null; plannedSets: number | null }>;
}

export function summarize(s: LiveSession, timeZone: string): Summary {
  let volume = 0, sets = 0;
  const rows = s.exercises.map((e) => {
    const done = e.sets.filter((x) => x.done);
    done.forEach((x) => { volume += (x.w ?? 0) * (x.reps ?? 0); sets++; });
    const top = done.reduce<LiveSet | null>((m, x) => (x.w != null && (!m || x.w > (m.w ?? -1)) ? x : m), null);
    return { name: e.name, topKg: top?.w ?? null, reps: top?.reps ?? null, pr: top?.w != null && e.bestKg != null && top.w > e.bestKg };
  });
  const detail = s.exercises.map((e) => ({
    exerciseId: e.exercise_id, name: e.name, sets: e.sets.filter((x) => x.done).map((x) => ({ kg: x.w, reps: x.reps })),
    targetMin: e.targetMin ?? null, targetMax: e.targetMax ?? null, plannedSets: e.plannedSets ?? null,
  }));
  return { name: s.name, durationS: elapsedS(s), volumeKg: volume, sets, rows, date: localDate(new Date(), timeZone), sessionId: s.id, detail };
}
