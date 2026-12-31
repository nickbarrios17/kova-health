/** Fotos de progreso (docs/fotos.md): guardar por ángulo y comparar dos fechas lado a lado. Privadas. */
import { dayMonth, KovaError, localDate, newId } from '@kova/domain';
import type { ProgressPhoto } from '@kova/api-client';
import { ArrowLeft, Camera, Image as ImageIcon, LockSimple, Trash } from 'phosphor-react-native';
import { useCallback, useEffect, useState } from 'react';
import { AppState, Image, Linking, Platform, Pressable, RefreshControl, ScrollView, View } from 'react-native';
import { useBack } from '../back';
import { kova } from '../client';
import { allowed } from '../avisos';
import { photoReminderOn, refreshPhotoReminder, setPhotoReminder } from '../fotosAviso';
import { elegirFotos, type FotoElegida } from '../fotoProgreso';
import { useReportTarget } from '../report';
import { useSession } from '../session';
import { c, rad } from '../theme';
import { Button, Card, Chip, Confirm, Empty, ErrorNote, Loading, Notice, Row, Seg, SwitchRow, T } from '../ui';
import { useAsync } from '../useAsync';

type Pose = ProgressPhoto['pose'];
const POSES: Array<[Pose, string]> = [['front', 'Frente'], ['side', 'Perfil izq.'], ['side_right', 'Perfil der.'], ['back', 'Espalda']];
const when = (d: string) => dayMonth(d) + ' ' + d.slice(0, 4);
const short = (d: string) => Number(d.slice(8)) + '/' + Number(d.slice(5, 7)) + '/' + d.slice(2, 4);

export function Fotos({ onClose }: { onClose: () => void }) {
  const { prefs } = useSession();
  useReportTarget('progreso');
  const q = useAsync(() => kova.photos.list(), []);
  const [pose, setPose] = useState<Pose>('front');
  // Qué se compara; sin elegir, la primera contra la última.
  const [picked, setPicked] = useState<{ before?: string; after?: string }>({});
  const [side, setSide] = useState<'before' | 'after'>('after');
  const [removing, setRemoving] = useState<ProgressPhoto | null>(null);
  const [busy, setBusy] = useState<null | 'camera' | 'gallery' | 'save' | 'remove'>(null);
  // Varias elegidas a la vez: se marca el ángulo de cada una antes de guardarlas.
  const [batch, setBatch] = useState<Array<FotoElegida & { id: string; pose: Pose }>>([]);
  useBack(true, () => { if (!batch.length) onClose(); else if (busy == null) setBatch([]); });
  const [error, setError] = useState<string | null>(null);

  const act = async (kind: NonNullable<typeof busy>, fn: () => Promise<unknown>) => {
    setBusy(kind);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(e instanceof KovaError
        ? e.code === 'RATE_LIMITED' ? 'Llegaste al máximo de 300 fotos. Borrá alguna para sumar otra.' : e.code === 'NETWORK' ? 'Sin conexión. Probá de nuevo cuando vuelva.' : e.message
        : 'Algo salió mal. Probá de nuevo.');
    } finally {
      setBusy(null);
    }
  };
  const changed = () => {
    setPicked({});
    q.reload();
    refreshPhotoReminder(prefs!.time_zone, prefs!.weight_unit).catch(() => undefined);
  };
  const add = (fromCamera: boolean) => act(fromCamera ? 'camera' : 'gallery', async () => {
    const fotos = await elegirFotos(fromCamera);
    if (!fotos.length) return;
    // El primer ángulo es el que está abierto; los demás siguen en orden.
    const first = POSES.findIndex(([k]) => k === pose);
    const items = fotos.map((f, i) => ({ ...f, id: newId(), pose: POSES[(first + i) % POSES.length]![0] }));
    if (items.length > 1) setBatch(items);
    else await save(items);
  });
  const save = async (items: typeof batch) => {
    const taken_on = localDate(new Date(), prefs!.time_zone);
    try {
      for (const { id, pose: p, jpeg } of items) {
        await kova.photos.add({ id, taken_on, pose: p, jpeg });
        // Si una falla, quedan en pantalla solo las que faltan.
        setBatch((b) => b.filter((x) => x.id !== id));
      }
    } finally {
      changed();
    }
  };
  const remove = (p: ProgressPhoto) => act('remove', async () => {
    setRemoving(null);
    await kova.photos.remove(p.id);
    changed();
  });

  const list = (q.data ?? []).filter((p) => p.pose === pose);
  const before = list.find((p) => p.id === picked.before) ?? list.at(-1);
  const after = list.find((p) => p.id === picked.after) ?? list[0];

  if (batch.length) {
    return (
      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 32, gap: 16 }}>
        <T size={22} w="medium">¿Qué ángulo es cada una?</T>
        {batch.map((f, i) => (
          <Row key={f.id} style={{ gap: 12 }}>
            <Image source={{ uri: f.uri }} resizeMode="cover" accessibilityLabel={'Foto ' + (i + 1)} style={{ width: 72, height: 96, borderRadius: rad.card, backgroundColor: c.surface }} />
            <View style={{ flex: 1, gap: 4 }}>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                {POSES.map(([k, label]) => (
                  <Chip key={k} label={label} selected={f.pose === k} disabled={busy != null} accessibilityLabel={'Foto ' + (i + 1) + ': ' + label}
                    onPress={() => setBatch((b) => b.map((x) => (x.id === f.id ? { ...x, pose: k } : x)))} />
                ))}
              </View>
              <Pressable onPress={() => setBatch((b) => b.filter((x) => x.id !== f.id))} disabled={busy != null} hitSlop={6} accessibilityRole="button" accessibilityLabel={'Quitar la foto ' + (i + 1)} style={{ alignSelf: 'flex-start', paddingVertical: 6 }}>
                <T size={13} color={c.n400}>Quitar</T>
              </Pressable>
            </View>
          </Row>
        ))}
        {error ? <Notice tone="warn" text={error} /> : null}
        <Row style={{ gap: 8 }}>
          <Button variant="secondary" label="Cancelar" disabled={busy != null} onPress={() => { setBatch([]); setError(null); }} style={{ flex: 1 }} />
          <Button label={batch.length === 1 ? 'Guardar foto' : 'Guardar ' + batch.length + ' fotos'} busy={busy === 'save'} disabled={busy != null} onPress={() => act('save', () => save(batch))} style={{ flex: 1 }} />
        </Row>
      </ScrollView>
    );
  }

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
        <Button variant={Platform.OS === 'web' ? 'primary' : 'secondary'} label="Elegir fotos" icon={ImageIcon} busy={busy === 'gallery'} disabled={busy != null} onPress={() => add(false)} style={{ flex: 1 }} />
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
      {Platform.OS === 'android' && q.data?.length ? <Aviso /> : null}
      <Confirm visible={removing != null} title="¿Borrar esta foto?" destructive confirmLabel="Borrar"
        message={removing ? 'La del ' + when(removing.taken_on) + '. No se puede recuperar.' : ''}
        onConfirm={() => removing && remove(removing)} onCancel={() => setRemoving(null)} />
    </ScrollView>
  );
}

/** Prender el recordatorio. El permiso se pide recién ahí. */
function Aviso() {
  const { prefs } = useSession();
  const [on, setOn] = useState<boolean | null>(null);
  const [ok, setOk] = useState(true);
  const [failed, setFailed] = useState(false);
  const load = useCallback(() => {
    Promise.all([photoReminderOn(), allowed()]).then(([o, a]) => { setOn(o); setOk(a); }).catch(() => setOn(false));
  }, []);
  useEffect(() => {
    load();
    // Al volver de los ajustes del teléfono.
    const sub = AppState.addEventListener('change', (s) => s === 'active' && load());
    return () => sub.remove();
  }, [load]);
  const toggle = async () => {
    const next = !on;
    setFailed(false);
    setOn(next);
    try { setOk(await setPhotoReminder(next, prefs!.time_zone, prefs!.weight_unit)); } catch { setFailed(true); load(); }
  };
  return (
    <Card style={{ gap: 4 }}>
      <SwitchRow name="Recordarme sacar otra" text="A las 4 semanas de la última, con lo que cambió tu peso, grasa y músculo. Se puede leer con el teléfono bloqueado." on={!!on} disabled={on == null} onPress={toggle} />
      {failed ? <Notice tone="warn" text="No pudimos programarlo ahora. Kova Health lo intenta de nuevo la próxima vez que la abras." /> : null}
      {on && !ok ? (
        <>
          <Notice tone="warn" text="Tu teléfono tiene bloqueadas las notificaciones de Kova Health. Hasta que las permitas, no van a llegar." />
          <Button variant="secondary" label="Abrir los ajustes del teléfono" onPress={() => { Linking.openSettings().catch(() => undefined); }} />
        </>
      ) : null}
    </Card>
  );
}

function Photo({ p, ratio, selected }: { p: ProgressPhoto; ratio: number; selected: boolean }) {
  return (
    <View style={{ aspectRatio: ratio, borderRadius: rad.card, overflow: 'hidden', backgroundColor: c.surface, borderWidth: 2, borderColor: selected ? c.accent : 'transparent', alignItems: 'center', justifyContent: 'center' }}>
      {p.url ? <Image source={{ uri: p.url }} resizeMode="cover" style={{ width: '100%', height: '100%' }} /> : <T size={12} color={c.n400}>No disponible</T>}
    </View>
  );
}
