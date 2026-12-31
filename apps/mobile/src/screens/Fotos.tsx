/** Fotos de progreso (docs/fotos.md): guardar por ángulo y comparar dos fechas lado a lado. Privadas. */
import { dayMonth, KovaError, localDate, newId } from '@kova/domain';
import type { ProgressPhoto } from '@kova/api-client';
import { ArrowLeft, Camera, Image as ImageIcon, LockSimple, Trash } from 'phosphor-react-native';
import { useState } from 'react';
import { Image, Platform, Pressable, RefreshControl, ScrollView, View } from 'react-native';
import { useBack } from '../back';
import { kova } from '../client';
import { elegirFoto } from '../fotoProgreso';
import { useReportTarget } from '../report';
import { useSession } from '../session';
import { c, rad } from '../theme';
import { Button, Confirm, Empty, ErrorNote, Loading, Notice, Row, Seg, T } from '../ui';
import { useAsync } from '../useAsync';

type Pose = ProgressPhoto['pose'];
const POSES: Array<[Pose, string]> = [['front', 'Frente'], ['side', 'Perfil'], ['back', 'Espalda']];
const when = (d: string) => dayMonth(d) + ' ' + d.slice(0, 4);
const short = (d: string) => Number(d.slice(8)) + '/' + Number(d.slice(5, 7)) + '/' + d.slice(2, 4);

export function Fotos({ onClose }: { onClose: () => void }) {
  const { prefs } = useSession();
  useBack(true, onClose);
  useReportTarget('progreso');
  const q = useAsync(() => kova.photos.list(), []);
  const [pose, setPose] = useState<Pose>('front');
  // Qué se compara; sin elegir, la primera contra la última.
  const [picked, setPicked] = useState<{ before?: string; after?: string }>({});
  const [side, setSide] = useState<'before' | 'after'>('after');
  const [removing, setRemoving] = useState<ProgressPhoto | null>(null);
  const [busy, setBusy] = useState<null | 'camera' | 'gallery' | 'remove'>(null);
  const [error, setError] = useState<string | null>(null);

  const act = async (kind: NonNullable<typeof busy>, fn: () => Promise<unknown>) => {
    setBusy(kind);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(e instanceof KovaError
        ? e.code === 'RATE_LIMITED' ? 'Llegaste al máximo de 300 fotos. Borrá alguna para sumar otra.' : e.message
        : 'Algo salió mal. Probá de nuevo.');
    } finally {
      setBusy(null);
    }
  };
  const add = (fromCamera: boolean) => act(fromCamera ? 'camera' : 'gallery', async () => {
    const jpeg = await elegirFoto(fromCamera);
    if (!jpeg) return;
    await kova.photos.add({ id: newId(), taken_on: localDate(new Date(), prefs!.time_zone), pose, jpeg });
    setPicked({});
    q.reload();
  });
  const remove = (p: ProgressPhoto) => act('remove', async () => {
    setRemoving(null);
    await kova.photos.remove(p.id);
    setPicked({});
    q.reload();
  });

  const list = (q.data ?? []).filter((p) => p.pose === pose);
  const before = list.find((p) => p.id === picked.before) ?? list.at(-1);
  const after = list.find((p) => p.id === picked.after) ?? list[0];

  return (
    <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 32, gap: 16 }} refreshControl={<RefreshControl refreshing={q.loading} onRefresh={q.reload} tintColor={c.accent} />}>
      <Row style={{ gap: 4 }}>
        <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Volver" style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center', marginLeft: -10 }}>
          <ArrowLeft size={22} color={c.text} />
        </Pressable>
        <T size={22} w="medium" style={{ flex: 1 }}>Fotos de progreso</T>
      </Row>
      <Row style={{ gap: 6 }}><LockSimple size={14} color={c.n400} /><T size={13} color={c.n400} style={{ flex: 1 }}>Solo las ves vos: ni tu coach, ni tus amigos, ni Claude.</T></Row>
      <Seg stretch label="Ángulo" options={POSES} value={pose} onChange={(p) => { setPose(p); setPicked({}); }} />
      {error ? <Notice tone="warn" text={error} /> : null}
      <Row style={{ gap: 8 }}>
        {Platform.OS !== 'web' ? <Button label="Sacar foto" icon={Camera} busy={busy === 'camera'} disabled={busy != null} onPress={() => add(true)} style={{ flex: 1 }} /> : null}
        <Button variant={Platform.OS === 'web' ? 'primary' : 'secondary'} label="Elegir foto" icon={ImageIcon} busy={busy === 'gallery'} disabled={busy != null} onPress={() => add(false)} style={{ flex: 1 }} />
      </Row>

      {q.loading && !q.data ? <Loading /> : q.error ? <ErrorNote message={q.error} onRetry={q.reload} /> : !list.length ? (
        <Empty title="Todavía no hay fotos de este ángulo">Sacá una hoy y repetila cada unas semanas, con la misma luz y a la misma distancia.</Empty>
      ) : (
        <>
          {list.length > 1 ? (
            <View style={{ gap: 8 }}>
              <T size={16} w="medium">Antes y después</T>
              <Row style={{ gap: 8, alignItems: 'flex-start' }}>
                {([['before', 'Antes', before!], ['after', 'Después', after!]] as const).map(([k, label, p]) => (
                  <Pressable key={k} onPress={() => setSide(k)} accessibilityRole="button" accessibilityState={{ selected: side === k }}
                    accessibilityLabel={label + ', ' + when(p.taken_on) + '. Tocá para cambiarla'} style={{ flex: 1, gap: 6 }}>
                    <Photo p={p} ratio={3 / 4} selected={side === k} />
                    <T size={13} color={side === k ? c.a300 : c.n300}>{label} · {when(p.taken_on)}</T>
                  </Pressable>
                ))}
              </Row>
              <T size={12} color={c.n400}>Tocá «Antes» o «Después» y elegí abajo la foto que va ahí.</T>
            </View>
          ) : null}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {list.map((p) => (
              <View key={p.id} style={{ width: '31%', gap: 2 }}>
                <Pressable onPress={() => setPicked((x) => ({ ...x, [side]: p.id }))} disabled={list.length < 2} accessibilityRole="button" accessibilityLabel={'Foto del ' + when(p.taken_on)}>
                  <Photo p={p} ratio={3 / 4} selected={list.length > 1 && p.id === (side === 'before' ? before : after)!.id} />
                </Pressable>
                <Row style={{ justifyContent: 'space-between' }}>
                  <T size={12} color={c.n400}>{short(p.taken_on)}</T>
                  <Pressable onPress={() => setRemoving(p)} disabled={busy != null} hitSlop={10} accessibilityRole="button" accessibilityLabel={'Borrar la foto del ' + when(p.taken_on)} style={{ padding: 6 }}>
                    <Trash size={16} color={c.n400} />
                  </Pressable>
                </Row>
              </View>
            ))}
          </View>
        </>
      )}
      <Confirm visible={removing != null} title="¿Borrar esta foto?" destructive confirmLabel="Borrar"
        message={removing ? 'La del ' + when(removing.taken_on) + '. No se puede recuperar.' : ''}
        onConfirm={() => removing && remove(removing)} onCancel={() => setRemoving(null)} />
    </ScrollView>
  );
}

function Photo({ p, ratio, selected }: { p: ProgressPhoto; ratio: number; selected: boolean }) {
  return (
    <View style={{ aspectRatio: ratio, borderRadius: rad.card, overflow: 'hidden', backgroundColor: c.surface, borderWidth: 2, borderColor: selected ? c.accent : 'transparent', alignItems: 'center', justifyContent: 'center' }}>
      {p.url ? <Image source={{ uri: p.url }} resizeMode="cover" style={{ width: '100%', height: '100%' }} /> : <T size={12} color={c.n400}>No disponible</T>}
    </View>
  );
}
