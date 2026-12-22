import { describe, expect, it } from 'vitest';
import { KovaError, newId, type RecordSetInput, type StartSessionInput } from '@kova/domain';
import { Outbox, type OutboxOp } from '../src/outbox.js';
import { resendSession, sessionTrouble } from '../src/sessionResend.js';

/** The server's rules that matter here (20261026000400_workouts.sql). */
function server() {
  const s = { open: null as string | null, exercises: new Set<string>(), sets: new Map<string, number>(), log: [] as string[] };
  const send = async (op: OutboxOp) => {
    s.log.push(op.kind);
    if (op.kind === 'start_session') {
      if (s.open === op.input.id) return;
      if (s.open) throw new KovaError('ACTIVE_SESSION_EXISTS');
      s.open = op.input.id;
      for (const e of op.input.exercises ?? []) s.exercises.add(e.id!);
    } else if (op.kind === 'record_set') {
      if (!s.exercises.has(op.input.session_exercise_id)) throw new KovaError('NOT_FOUND');
      s.sets.set(op.input.id, op.input.reps!);
    } else if (op.kind === 'transition_session' && s.open !== op.input.id) throw new KovaError('NOT_FOUND');
  };
  return { s, outbox: new Outbox(send) };
}

const exId = newId();
const start: StartSessionInput = { id: newId(), name: 'Pecho', exercises: [{ id: exId, exercise_id: newId(), position: 0 }] };
const live = { id: start.id, exercises: [{ id: exId }] };
const set = (i: number): RecordSetInput => ({ id: newId(), session_exercise_id: exId, set_index: i, weight_kg: 35, reps: 12 });

describe('resendSession', () => {
  it('saves every set, even discarded ones, once the other open session is closed', async () => {
    const { s, outbox } = server();
    s.open = newId(); // a session left open
    const sets = [set(0), set(1), set(2)];
    await outbox.enqueue({ kind: 'start_session', input: start });
    await outbox.flush();
    expect(sessionTrouble(await outbox.entries(), live)).toBe('conflict');

    // The person discards the failed start, and a failed set: every set now fails with NOT_FOUND.
    await outbox.discard((await outbox.entries())[0]!.id);
    for (const input of sets) await outbox.enqueue({ kind: 'record_set', input });
    await outbox.flush();
    expect(sessionTrouble(await outbox.entries(), live)).toBe('missing');
    await outbox.discard((await outbox.entries())[0]!.id);

    // Resending brings the real problem back…
    await resendSession(outbox, start, sets);
    await outbox.flush();
    expect(sessionTrouble(await outbox.entries(), live)).toBe('conflict');
    // …and once it is solved, everything is saved and nothing stays failed.
    s.open = null;
    await resendSession(outbox, start, sets);
    expect(await outbox.flush()).toMatchObject({ failed: 0, pending: 0 });
    expect([...s.sets.keys()]).toEqual(sets.map((x) => x.id));
    expect(sessionTrouble(await outbox.entries(), live)).toBeNull();
  });

  it('replays failed pauses after the start and leaves other failures alone', async () => {
    const { s, outbox } = server();
    const other = await outbox.enqueue({ kind: 'record_set', input: { ...set(0), session_exercise_id: newId() } });
    await outbox.enqueue({ kind: 'transition_session', input: { id: start.id, action: 'pause' } });
    await outbox.flush();
    s.log.length = 0;
    await resendSession(outbox, start, [set(0)]);
    await outbox.flush();
    expect(s.log).toEqual(['start_session', 'record_set', 'transition_session']);
    expect((await outbox.entries()).filter((e) => e.status === 'failed').map((e) => e.id)).toEqual([other.id]);
  });
});
