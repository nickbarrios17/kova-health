/** Claude como entrenador (docs/mcp.md): el permiso para editar y cada cambio que hizo, con su deshacer. */
import { dayMonth, KovaError, localDate } from '@kova/domain';
import type { ConnectorChange } from '@kova/api-client';
import { ArrowLeft, ArrowUUpLeft } from 'phosphor-react-native';
import { useState } from 'react';
import { Pressable, RefreshControl, ScrollView, Switch, View } from 'react-native';
import { useBack } from '../back';
import { kova } from '../client';
import { useReportTarget } from '../report';
import { useSession } from '../session';
import { c } from '../theme';
import { Button, Card, Confirm, Empty, ErrorNote, Loading, Notice, Row, T } from '../ui';
import { useAsync } from '../useAsync';

export function Entrenador({ onClose }: { onClose: () => void }) {
  const { prefs } = useSession();
  useBack(true, onClose);
  useReportTarget('ajustes');
  const q = useAsync(async () => {
    const [canEdit, changes] = await Promise.all([kova.connector.canEdit(), kova.connector.changes()]);
    return { canEdit, changes };
  }, []);
  const [asking, setAsking] = useState<ConnectorChange | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const toggle = async (on: boolean) => {
    setBusy('permiso');
    setError(null);
    try {
      await kova.connector.setCanEdit(on);
    } catch (e) {
      setError(e instanceof KovaError ? e.message : 'Algo salió mal.');
    } finally {
      setBusy(null);
      q.reload();
    }
  };
  const undo = async (ch: ConnectorChange) => {
    setAsking(null);
    setBusy(ch.id);
    setError(null);
    try {
      await kova.connector.undo(ch.id);
    } catch (e) {
      setError(e instanceof KovaError && e.code === 'VERSION_CONFLICT'
        ? 'Eso se cambió de nuevo después. Para no pisar lo nuevo no lo deshacemos: editalo a mano.'
        : e instanceof KovaError ? e.message : 'Algo salió mal.');
    } finally {
      setBusy(null);
      q.reload();
    }
  };

  return (
    <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 32, gap: 16 }} refreshControl={<RefreshControl refreshing={q.loading} onRefresh={q.reload} tintColor={c.accent} />}>
      <Row style={{ gap: 4 }}>
        <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Volver" style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center', marginLeft: -10 }}>
          <ArrowLeft size={22} color={c.text} />
        </Pressable>
        <T size={22} w="medium" style={{ flex: 1 }}>Claude como entrenador</T>
      </Row>
      {error ? <Notice tone="warn" text={error} /> : null}
      {q.loading && !q.data ? <Loading /> : q.error ? <ErrorNote message={q.error} onRetry={q.reload} /> : (
        <>
          <Card>
            <Row style={{ gap: 12 }}>
              <View style={{ flex: 1, gap: 4 }}>
                <T size={15} w="medium">Dejar que Claude edite</T>
                <T size={13} color={c.n400}>Puede corregir comidas, cambiar ejercicios y rutinas, y arreglar series mal anotadas. Apagado, solo lee.</T>
              </View>
              <Switch value={q.data!.canEdit} onValueChange={toggle} disabled={busy === 'permiso'} accessibilityLabel="Dejar que Claude edite"
                trackColor={{ false: c.track, true: c.a700 }} thumbColor={q.data!.canEdit ? c.a300 : c.n400} />
            </Row>
          </Card>
          <T size={16} w="medium" style={{ marginTop: 8 }}>Cambios</T>
          {q.data!.changes.length === 0 ? (
            <Empty title="Todavía no hay cambios">Cuando Claude corrija algo, lo vas a ver acá con el motivo y vas a poder deshacerlo.</Empty>
          ) : (
            <Card style={{ gap: 0, paddingVertical: 4 }}>
              {q.data!.changes.map((ch, i) => (
                <Row key={ch.id} style={{ gap: 8, paddingVertical: 12, borderTopWidth: i ? 1 : 0, borderTopColor: c.borderSubtle }}>
                  <View style={{ flex: 1, gap: 2, opacity: ch.undone_at ? 0.6 : 1 }}>
                    <T size={14} w="medium">{ch.title}</T>
                    {ch.reason ? <T size={13} color={c.n300}>{ch.reason}</T> : null}
                    <T size={12} color={c.n400}>{dayMonth(localDate(new Date(ch.created_at), prefs!.time_zone))}{ch.undone_at ? ' · Deshecho' : ''}</T>
                  </View>
                  {ch.undone_at ? null : (
                    <Button variant="ghost" label="Deshacer" icon={ArrowUUpLeft} busy={busy === ch.id} accessibilityLabel={'Deshacer: ' + ch.title} onPress={() => setAsking(ch)} />
                  )}
                </Row>
              ))}
            </Card>
          )}
        </>
      )}
      <Confirm visible={asking != null} title="¿Deshacer este cambio?" message={(asking?.title ?? '') + '. Vuelve a como estaba antes.'}
        confirmLabel="Deshacer" onConfirm={() => asking && undo(asking)} onCancel={() => setAsking(null)} />
    </ScrollView>
  );
}
