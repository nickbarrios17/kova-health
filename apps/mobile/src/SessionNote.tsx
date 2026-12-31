/** El comentario de un entreno: cómo te sentiste, qué te molestó. Lo ven vos y, si lo conectaste, Claude. */
import { KovaError } from '@kova/domain';
import { ChatText } from 'phosphor-react-native';
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { kova, outbox } from './client';
import { c, rad } from './theme';
import { Button, Field, Row, T } from './ui';
import { useAsync } from './useAsync';

const MAX = 1000;

export function SessionNote({ sessionId }: { sessionId: string }) {
  const q = useAsync(async () => (await kova.workouts.sessionDetails([sessionId]))[0] ?? null, [sessionId]);
  const [text, setText] = useState('');
  const [saved, setSaved] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!q.data) return;
    setSaved(q.data.notes ?? '');
    // Lo que ya empezó a escribir no se pisa.
    setText((t) => t || (q.data!.notes ?? ''));
  }, [q.data]);

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await outbox.flush(); // la sesión recién terminada puede estar en la cola
      const note = text.trim();
      const [now] = await kova.workouts.sessionDetails([sessionId]);
      await kova.workouts.updateNotes(sessionId, note || null, now?.tags ?? []);
      setSaved(note);
      setText(note);
    } catch (e) {
      setError(e instanceof KovaError && e.code === 'NETWORK' ? 'Sin conexión. Probá de nuevo cuando vuelva; el texto sigue acá.' : 'No se pudo guardar. Probá de nuevo.');
    } finally {
      setBusy(false);
    }
  };

  const changed = text.trim() !== saved;
  return (
    <View style={{ padding: 16, borderRadius: rad.card, backgroundColor: c.surface, gap: 10 }}>
      <Row style={{ gap: 8 }}><ChatText size={18} color={c.a400} /><T size={17} w="semibold" accessibilityRole="header">Tu comentario</T></Row>
      <Field label="¿Cómo te fue?" hint="Ej.: dormí mal, me molestó el hombro en el press." value={text} onChangeText={setText} multiline maxLength={MAX}
        error={error} style={{ minHeight: 72, textAlignVertical: 'top' }} />
      {changed ? <Button variant="secondary" label="Guardar comentario" busy={busy} onPress={save} /> : saved ? <T size={12} color={c.ok}>✓ Guardado</T> : null}
    </View>
  );
}
