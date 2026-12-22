/**
 * Puts a live session that the server does not have back in the outbox (docs/sync.md). If its
 * start_session was refused (or discarded), every set of it fails with NOT_FOUND; the phone still has
 * the whole session, so it can be sent again. All ids are the client's own: resending never duplicates.
 */
import type { RecordSetInput, StartSessionInput } from '@kova/domain';
import type { Outbox, OutboxEntry } from './outbox.js';

export interface SessionRef {
  id: string;
  exercises: Array<{ id: string }>;
}

/** The failed operations that belong to this session. */
export function failedOfSession(entries: OutboxEntry[], s: SessionRef): OutboxEntry[] {
  const exIds = new Set(s.exercises.map((x) => x.id));
  return entries.filter(({ status, op }) =>
    status === 'failed'
    && (((op.kind === 'start_session' || op.kind === 'transition_session') && op.input.id === s.id)
      || (op.kind === 'record_set' && exIds.has(op.input.session_exercise_id))));
}

export type SessionTrouble =
  /** Another session is open on the server: the person has to choose. */
  | 'conflict'
  /** The server does not know this session (or something it refers to): send it again. */
  | 'missing'
  | null;

export function sessionTrouble(entries: OutboxEntry[], s: SessionRef): SessionTrouble {
  const failed = failedOfSession(entries, s);
  if (failed.some((e) => e.op.kind === 'start_session' && e.error === 'ACTIVE_SESSION_EXISTS')) return 'conflict';
  return failed.some((e) => e.error === 'NOT_FOUND') ? 'missing' : null;
}

/**
 * Queues the start, every done set and the failed pauses/resumes, in that order, and only then drops
 * the failed entries they replace (a crash in between leaves repeats, which are harmless, never a gap).
 */
export async function resendSession(outbox: Outbox, start: StartSessionInput, sets: RecordSetInput[]): Promise<void> {
  const old = failedOfSession(await outbox.entries(), { id: start.id, exercises: (start.exercises ?? []).flatMap((x) => (x.id ? [{ id: x.id }] : [])) });
  await outbox.enqueue({ kind: 'start_session', input: start });
  for (const input of sets) await outbox.enqueue({ kind: 'record_set', input });
  for (const e of old) if (e.op.kind === 'transition_session') await outbox.enqueue(e.op);
  for (const e of old) await outbox.discard(e.id);
}
