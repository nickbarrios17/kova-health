/** Metas → «Avisos y widgets» (docs/metas.md): qué recordatorios llegan, a qué hora, y los widgets. */
import { anyReminder, NO_REMINDERS, REMINDER_HOURS, type ReminderPrefs } from '@kova/domain';
import { ArrowLeft, Bell, CaretRight, Minus, Plus, SquaresFour } from 'phosphor-react-native';
import { useCallback, useEffect, useState } from 'react';
import { AppState, Linking, Pressable, ScrollView, View } from 'react-native';
import { allowed, loadReminders, saveReminders } from '../avisos';
import { useBack } from '../back';
import { kova } from '../client';
import { c } from '../theme';
import { Button, Card, ErrorNote, IconButton, Notice, Row, T } from '../ui';
import { pinWidget, type WidgetName } from '../widgets';

const KINDS: Array<[Exclude<keyof ReminderPrefs, 'hour'>, string, string]> = [
  ['day', 'Recordatorio diario', 'Para las metas que marcás vos'],
  ['risk', 'Racha en riesgo', 'El jueves, si todavía no llegás al 70 %'],
  ['rev', 'Semana de revancha', 'Cuando tenés una racha para recuperar'],
  ['sun', 'Resumen del domingo', 'Cómo viene cerrando tu semana'],
];
const LIST: Array<[WidgetName, string, string]> = [
  ['KovaRacha', 'Racha', 'Tus semanas seguidas'],
  ['KovaSemana', 'Esta semana', 'Cuánto llevás de la semana'],
  ['KovaHoy', 'Metas de hoy', 'Marcá tus metas sin abrir la app'],
  ['KovaAnio', 'Mi año', 'El año, semana por semana'],
];

const userId = async () => (await kova.supabase.auth.getSession()).data.session?.user.id ?? null;

function useReminders() {
  const [prefs, setPrefs] = useState<ReminderPrefs | null>(null);
  const [ok, setOk] = useState(true);
  const load = useCallback(() => {
    userId().then(async (u) => { if (u) setPrefs(await loadReminders(u)); setOk(await allowed()); }).catch(() => setPrefs(NO_REMINDERS));
  }, []);
  useEffect(() => {
    load();
    // Al volver de los ajustes del teléfono.
    const sub = AppState.addEventListener('change', (s) => s === 'active' && load());
    return () => sub.remove();
  }, [load]);
  return { prefs, ok, setPrefs, setOk };
}

/** Las dos entradas, al pie de Metas. */
export function AvisosCard({ onOpen }: { onOpen: (v: 'avisos' | 'widgets') => void }) {
  const { prefs, ok } = useReminders();
  const n = prefs ? KINDS.filter(([k]) => prefs[k]).length : 0;
  const sum = !n ? 'Apagados' : !ok ? 'Bloqueados en tu teléfono' : (n === 1 ? '1 aviso activo' : n + ' avisos activos') + ', a las ' + prefs!.hour + ':00';
  const item = (v: 'avisos' | 'widgets', Ic: typeof Bell, title: string, text: string) => (
    <Pressable onPress={() => onOpen(v)} accessibilityRole="button" style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 52 }}>
      <Ic size={20} color={c.a400} />
      <View style={{ flex: 1 }}><T size={15} w="medium">{title}</T><T size={13} color={c.n400}>{text}</T></View>
      <CaretRight size={16} color={c.n500} />
    </Pressable>
  );
  return (
    <>
      <T size={17} w="semibold" accessibilityRole="header">Avisos y widgets</T>
      <Card style={{ padding: 14, gap: 4 }}>
        {item('avisos', Bell, 'Recordatorios', sum)}
        {item('widgets', SquaresFour, 'Widgets', 'Tus metas en el inicio del teléfono')}
      </Card>
    </>
  );
}

function Screen({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  useBack(true, onClose);
  return (
    <ScrollView disableScrollViewPanResponder contentContainerStyle={{ padding: 16, paddingBottom: 32, gap: 14 }}>
      <Row style={{ gap: 4 }}>
        <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Volver" style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center', marginLeft: -10 }}>
          <ArrowLeft size={22} color={c.text} />
        </Pressable>
        <T size={22} w="medium" accessibilityRole="header">{title}</T>
      </Row>
      {children}
    </ScrollView>
  );
}

export function Recordatorios({ onClose }: { onClose: () => void }) {
  const { prefs, ok, setPrefs, setOk } = useReminders();
  const [error, setError] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const save = async (next: ReminderPrefs, ask: boolean) => {
    const before = prefs!;
    setError(null);
    setPrefs(next);
    try {
      // El permiso se pide recién al prender el primero.
      if (ask) { setAsking(true); setOk(await allowed(true)); setAsking(false); }
      const u = await userId();
      if (u) await saveReminders(u, next);
    } catch {
      setAsking(false);
      setPrefs(before);
      setError('No se pudo guardar. Intentalo de nuevo.');
    }
  };
  return (
    <Screen title="Recordatorios" onClose={onClose}>
      {error ? <ErrorNote message={error} /> : null}
      {prefs && anyReminder(prefs) && !ok && !asking ? (
        <Card>
          <Notice tone="warn" text="Tu teléfono tiene bloqueadas las notificaciones de Kova Health. Hasta que las permitas, no van a llegar." />
          <Button variant="secondary" label="Abrir los ajustes del teléfono" onPress={() => { Linking.openSettings().catch(() => undefined); }} />
        </Card>
      ) : null}
      <Card style={{ gap: 4 }}>
        {KINDS.map(([k, name, text]) => {
          const on = !!prefs?.[k];
          return (
            <Pressable key={k} disabled={!prefs} onPress={() => save({ ...prefs!, [k]: !on }, !on)} accessibilityRole="switch" accessibilityState={{ checked: on }} accessibilityLabel={name + '. ' + text}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 60 }}>
              <View style={{ flex: 1 }}><T size={15} w="medium">{name}</T><T size={13} color={c.n400}>{text}</T></View>
              <View style={{ width: 46, height: 28, borderRadius: 14, padding: 3, backgroundColor: on ? c.accent : c.chartEmpty, alignItems: on ? 'flex-end' : 'flex-start' }}>
                <View style={{ width: 22, height: 22, borderRadius: 11, backgroundColor: on ? c.bg : c.n400 }} />
              </View>
            </Pressable>
          );
        })}
      </Card>
      {prefs && anyReminder(prefs) ? (
        <Card>
          <Row style={{ justifyContent: 'space-between' }}>
            <T size={15} w="medium">Hora</T>
            <Row>
              <IconButton icon={Minus} label="Una hora antes" filled onPress={() => { if (prefs.hour > REMINDER_HOURS.min) save({ ...prefs, hour: prefs.hour - 1 }, false); }} />
              <T size={17} w="semibold" style={{ minWidth: 60, textAlign: 'center' }}>{prefs.hour}:00</T>
              <IconButton icon={Plus} label="Una hora después" filled onPress={() => { if (prefs.hour < REMINDER_HOURS.max) save({ ...prefs, hour: prefs.hour + 1 }, false); }} />
            </Row>
          </Row>
        </Card>
      ) : null}
      <T size={13} color={c.n400}>Como mucho uno por día, y nunca entre las 22 y las 8. Si ya cumpliste, ese día no te avisamos. Android puede demorarlos hasta una hora para cuidar la batería.</T>
      <T size={13} color={c.n400}>Se arman con lo último que vio la app. Si pasás 14 días sin abrirla, dejan de llegar.</T>
    </Screen>
  );
}

export function Widgets({ onClose }: { onClose: () => void }) {
  const [manual, setManual] = useState(false);
  return (
    <Screen title="Widgets" onClose={onClose}>
      {manual ? <Notice text="Tu inicio no deja agregarlos desde acá. Mantené apretado un lugar vacío del inicio, tocá «Widgets» y buscá Kova Health." /> : null}
      {LIST.map(([k, name, text]) => (
        <Card key={k} style={{ padding: 14 }}>
          <Row>
            <View style={{ flex: 1 }}><T size={15} w="medium">{name}</T><T size={13} color={c.n400}>{text}</T></View>
            <Button variant="secondary" label="Agregar" onPress={() => { pinWidget(k).then((done) => setManual(!done)).catch(() => setManual(true)); }} />
          </Row>
        </Card>
      ))}
      <T size={13} color={c.n400}>Se actualizan al usar la app y, cada tanto, solos. Podés cambiarles el tamaño manteniéndolos apretados.</T>
    </Screen>
  );
}
