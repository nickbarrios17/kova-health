/**
 * Metas del año (docs/metas.md): racha general por semana, semáforo del año y las metas de la semana.
 * `MetasCard` va en Hoy; `MetasView`, en Progreso y al abrir la tarjeta.
 */
import {
  addDays, changeFrom, dayTarget, goalActive, goalStart, KovaError, newId, newsDate, nf, pctInt, shortDate, waistTrend, weekMessage, weekStart, WAIST_MIN,
  type WeekColor, type YearGoal, type YearGoalSource, type YearState,
} from '@kova/domain';
import {
  ArrowCounterClockwise, ArrowLeft, CaretLeft, CaretRight, Check, Flag, Gift, PencilSimple, Plus, Trash, type Icon,
} from 'phosphor-react-native';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Keyboard, Platform, Pressable, RefreshControl, ScrollView, View } from 'react-native';
import { useBack } from '../back';
import { kova, outbox } from '../client';
import { useReportTarget } from '../report';
import { useSession } from '../session';
import { c, rad } from '../theme';
import { Banner, Button, Card, Chip, Confirm, Empty, ErrorNote, Field, IconButton, Loading, Row, Sheet, T } from '../ui';
import { goalIcon, useYearGoals, type YearGoals } from '../yearGoals';
import { AvisosCard, Recordatorios, Widgets } from './Avisos';
import { BadgeGrid, Celebration } from './Insignias';

const COLOR: Record<WeekColor, string> = { none: c.chartEmpty, violet: c.accent, green: c.ok, yellow: c.warn, red: c.crit };
const COLOR_NAME: Record<WeekColor, string> = { none: 'sin metas', violet: 'en curso', green: 'verde', yellow: 'amarilla', red: 'roja' };
const weeksWord = (n: number) => n + (n === 1 ? ' semana' : ' semanas');
const daysWord = (n: number) => n + (n === 1 ? ' día' : ' días');
/** «lunes 4 de enero». */
const longDate = (d: string) => newsDate(d).toLowerCase();
const message = (e: unknown) => (e instanceof KovaError ? e.message : 'Algo salió mal.');
const isAuto = (g: YearGoal) => g.source !== 'habit';
const toClaim = (g: YearGoal) => !!g.reward && g.rewardUnlocked && !g.rewardClaimed;
/** Las que siguen, y las que terminaron con una recompensa sin usar. */
const current = (goals: YearGoal[], today: string) => goals.filter((g) => !g.endDate || g.endDate > today || toClaim(g));

/** Racha, mensaje de la semana y barra con la marca del 70 %. */
function Streak({ state, first }: { state: YearState; first: string | null }) {
  const n = state.paused || state.streak;
  const avg = state.current?.avg ?? null;
  return (
    <View style={{ gap: 12 }}>
      <Row style={{ gap: 12 }}>
        <T size={40} w="semibold" style={{ lineHeight: 44 }}>{n}</T>
        <View style={{ flex: 1 }}>
          <T size={15} w="medium">{state.paused ? 'Racha en pausa' : n === 1 ? 'semana seguida' : 'semanas seguidas'}</T>
          <T size={13} color={c.a300}>{avg != null ? weekMessage(state) : first ? 'Empieza el ' + longDate(first) : 'Sin metas esta semana'}</T>
        </View>
      </Row>
      {avg != null ? (
        <View accessible accessibilityLabel={'Semana al ' + pctInt(avg) + ' por ciento'} style={{ height: 8, borderRadius: 4, backgroundColor: c.track }}>
          <View style={{ width: `${pctInt(avg)}%`, height: 8, borderRadius: 4, backgroundColor: COLOR[state.current!.color] }} />
          <View style={{ position: 'absolute', left: '70%', top: -3, width: 2, height: 14, backgroundColor: c.a300 }} />
        </View>
      ) : null}
      {state.paused ? (
        <Row style={{ alignItems: 'flex-start' }}>
          <ArrowCounterClockwise size={16} color={c.warn} />
          <T size={13} color={c.n300} style={{ flex: 1 }}>Semana de revancha: completala al 100 % y recuperás tu racha de {weeksWord(state.paused)}.</T>
        </Row>
      ) : null}
    </View>
  );
}

/** Marca de hoy de una meta manual. */
function CheckBox({ name, done, onPress, disabled }: { name: string; done: boolean; onPress: () => void; disabled?: boolean }) {
  return (
    <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: done, disabled: !!disabled }} accessibilityLabel={name + ', hoy'} onPress={onPress} disabled={disabled}
      style={{ width: 44, height: 44, borderRadius: rad.control, borderWidth: 1, borderColor: done ? c.accent : c.divider, backgroundColor: done ? c.accent : 'transparent', alignItems: 'center', justifyContent: 'center' }}>
      <Check size={18} weight="bold" color={done ? c.bg : c.n400} />
    </Pressable>
  );
}

const doneOn = (g: YearGoal, d: string) => g.days.some((x) => x.ok && x.d === d);

/** Lo de hoy en una meta que se mide sola: «7.200 de 8.000 pasos». */
function todayText(g: YearGoal, today: string): string {
  const x = g.days.find((y) => y.d === today);
  const target = x?.t ?? dayTarget(g, weekStart(today));
  switch (g.source) {
    case 'workouts': return x?.ok ? 'Hoy ya entrenaste' : 'Hoy todavía no entrenaste';
    case 'protein': return !x ? 'Hoy sin comidas registradas' : target ? 'Hoy ' + nf(x.v ?? 0, 0) + ' de ' + nf(target, 0) + ' g' : 'Calculá tu plan en Comida para medirla';
    case 'steps': return x ? 'Hoy ' + nf(x.v ?? 0, 0) + ' de ' + nf(target ?? 0, 0) + ' pasos' : 'Hoy sin pasos todavía';
    case 'waist': return 'Medite una vez por semana';
    default: return x?.ok ? 'Hoy hecho' : 'Hoy pendiente';
  }
}

// ── Hoy ──────────────────────────────────────────────────────────────────────
export function MetasCard({ refreshKey, onOpen }: { refreshKey: unknown; onOpen: () => void }) {
  const y = useYearGoals(refreshKey);
  const [error, setError] = useState<string | null>(null);
  // Al marcar aparece el aviso de sincronización y la tarjeta baja: un segundo toque caería en «abrir».
  const markedAt = useRef(0);
  if (!y.goals || !y.state) return null; // Hoy no se frena por esto
  const list = current(y.goals, y.today);
  const manual = list.filter((g) => g.habitId && goalActive(g, weekStart(y.today)));
  const first = list.length ? list.map((g) => g.startDate).sort()[0]! : null;
  return (
    <View style={{ padding: 18, borderRadius: rad.sheet, backgroundColor: c.surface, gap: 14 }}>
      <Pressable onPress={() => { if (Date.now() - markedAt.current > 700) onOpen(); }} accessibilityRole="button" accessibilityLabel={'Metas ' + y.year + ', abrir'} style={{ gap: 12 }}>
        <Row>
          <Flag size={18} color={c.a400} />
          <T size={15} w="semibold" style={{ flex: 1 }}>Metas {y.year}</T>
          <CaretRight size={16} color={c.n500} />
        </Row>
        {list.length ? <Streak state={y.state} first={first} /> : <T size={14} color={c.n400}>Elegí qué querés sostener este año y seguí tu racha semana a semana.</T>}
      </Pressable>
      {manual.map((g) => {
        const done = doneOn(g, y.today);
        return (
          <Row key={g.id}>
            <CheckBox name={g.name} done={done} onPress={() => { markedAt.current = Date.now(); setError(null); y.mark(g, y.today, !done).catch((e) => setError(message(e))); }} />
            <T size={14} style={{ flex: 1 }}>{g.name}</T>
          </Row>
        );
      })}
      {error ? <ErrorNote message={error} /> : null}
      <Celebration y={y} />
    </View>
  );
}

// ── Pantalla ─────────────────────────────────────────────────────────────────
/** Al abrir la tarjeta de Hoy: la misma vista con su encabezado. */
export function Metas({ onClose }: { onClose: () => void }) {
  useBack(true, onClose);
  return <MetasView onClose={onClose} />;
}

/** `header`: lo que va arriba cuando vive dentro de Progreso. */
export function MetasView({ header, onClose }: { header?: ReactNode; onClose?: () => void }) {
  const y = useYearGoals();
  const [detail, setDetail] = useState<string | null>(null);
  const [form, setForm] = useState<YearGoal | 'new' | null>(null);
  const [week, setWeek] = useState<number | null>(null);
  const [outside, setOutside] = useState<'avisos' | 'widgets' | null>(null);
  const [error, setError] = useState<string | null>(null);
  useReportTarget('progreso');

  if (outside === 'avisos') return <Recordatorios onClose={() => setOutside(null)} />;
  if (outside === 'widgets') return <Widgets onClose={() => setOutside(null)} />;
  const open = y.goals?.find((g) => g.id === detail);
  if (open && y.state) {
    return (
      <>
        <Detail g={open} y={y} state={y.state} onClose={() => setDetail(null)} onEdit={() => setForm(open)} />
        <GoalForm key={'f' + (form ? 1 : 0)} value={form} y={y} onClose={() => setForm(null)} />
        <Celebration y={y} />
      </>
    );
  }

  const goals = y.goals ?? [], list = current(goals, y.today);
  const top = header ?? (
    <Row style={{ gap: 4 }}>
      <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Volver" style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center', marginLeft: -10 }}>
        <ArrowLeft size={22} color={c.text} />
      </Pressable>
      <T size={22} w="medium" accessibilityRole="header">Metas {y.year}</T>
    </Row>
  );
  const scroll = { padding: 16, paddingBottom: 32, gap: 14 } as const;
  if (!y.goals || !y.state) {
    return <ScrollView contentContainerStyle={scroll}>{top}{y.error ? <ErrorNote message={y.error} onRetry={y.reload} /> : <Loading />}</ScrollView>;
  }
  const st = y.state;
  const anyWeek = st.weeks.some((w) => w.avg != null);
  const first = list.length ? list.map((g) => g.startDate).sort()[0]! : null;

  return (
    <ScrollView keyboardShouldPersistTaps="handled" disableScrollViewPanResponder contentContainerStyle={scroll}
      refreshControl={<RefreshControl refreshing={y.loading} onRefresh={y.reload} tintColor={c.accent} />}>
      {top}
      {y.error ? <ErrorNote message={y.error} onRetry={y.reload} /> : null}
      {error ? <ErrorNote message={error} /> : null}

      {!goals.length ? (
        <Empty icon={Flag} title={'¿Qué querés sostener en ' + y.year + '?'}>
          Elegí tus metas y cuántos días por semana. La racha sigue si el promedio de todas llega al 70 %.
        </Empty>
      ) : (
        <View style={{ padding: 18, borderRadius: rad.sheet, backgroundColor: c.surface, gap: 16 }}>
          <Streak state={st} first={first} />
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -2 }}>
            {st.weeks.map((w, i) => (
              <Pressable key={w.start} disabled={w.avg == null} onPress={() => setWeek(i)} accessibilityRole="button"
                accessibilityLabel={'Semana del ' + shortDate(w.start) + ', ' + (w.avg == null ? 'sin datos' : COLOR_NAME[w.color] + ', ' + pctInt(w.avg) + ' por ciento')}
                style={{ width: '7.69%' /* 13 por fila: con 100/13 Android pasa la última a otra línea */, height: 28, padding: 2 }}>
                <View style={{ flex: 1, borderRadius: 5, backgroundColor: COLOR[w.color], opacity: w.status === 'future' ? 0.5 : 1, borderWidth: w.status === 'current' || w.recovered ? 2 : 0, borderColor: w.recovered ? c.a400 : c.text }} />
              </Pressable>
            ))}
          </View>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: 14, rowGap: 4 }}>
            {([['green', '100 %'], ['yellow', '70 a 99 %'], ['red', 'Menos de 70 %'], ['violet', 'En curso']] as const).map(([k, l]) => (
              <Row key={k} style={{ gap: 6 }}><View style={{ width: 10, height: 10, borderRadius: 3, backgroundColor: COLOR[k] }} /><T size={12} color={c.n400}>{l}</T></Row>
            ))}
          </View>
          {anyWeek ? <T size={12} color={c.n400}>Tocá una semana para ver el detalle. Tu mejor racha: {weeksWord(st.best)}.</T> : null}
        </View>
      )}

      {list.length ? <T size={17} w="semibold" accessibilityRole="header">{st.current?.avg != null ? 'Esta semana' : 'Tus metas'}</T> : null}
      {list.map((g) => {
        const Ic = goalIcon(g);
        const w = st.current?.goals.find((x) => x.goalId === g.id);
        const run = st.goalStreaks[g.id] ?? 0;
        const done = doneOn(g, y.today);
        const line = g.endDate ? (g.endDate > y.today ? 'Termina el ' : 'Terminó el ') + longDate(addDays(g.endDate, -1))
          : w ? w.done + ' de ' + daysWord(w.planned) + (g.source === 'waist' ? ' de medición' : '') : 'Empieza el ' + longDate(g.startDate);
        return (
          <Card key={g.id} style={{ padding: 14 }}>
            <Row style={{ gap: 12 }}>
              <Pressable onPress={() => setDetail(g.id)} accessibilityRole="button" accessibilityLabel={g.name + ', ' + line + ', ver detalle'} style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 44 }}>
                <Ic size={22} color={c.a400} />
                <View style={{ flex: 1 }}>
                  <T size={15} w="medium">{g.name}</T>
                  <T size={13} color={w && w.pct >= 1 ? c.ok : c.n400}>{line}{run ? ' · ' + weeksWord(run) + (run === 1 ? ' seguida' : ' seguidas') : ''}</T>
                  {toClaim(g) ? <T size={12} w="medium" color={c.ok}>Tenés una recompensa para darte</T> : null}
                  {isAuto(g) && w ? <T size={12} color={c.n500}>{todayText(g, y.today)}</T> : null}
                </View>
                {isAuto(g) ? <CaretRight size={16} color={c.n500} /> : null}
              </Pressable>
              {g.habitId && !(g.endDate && g.endDate <= y.today) ? <CheckBox name={g.name} done={done} onPress={() => { setError(null); y.mark(g, y.today, !done).catch((e) => setError(message(e))); }} /> : null}
            </Row>
          </Card>
        );
      })}
      <Button variant={list.length ? 'secondary' : 'primary'} icon={Plus} label="Agregar una meta" onPress={() => setForm('new')} />
      {goals.length ? <BadgeGrid y={y} /> : null}
      {goals.length && Platform.OS === 'android' ? <AvisosCard onOpen={setOutside} /> : null}

      <GoalForm key={form ? 'open' : 'closed'} value={form} y={y} onClose={() => setForm(null)} />
      <WeekSheet index={week} state={st} goals={goals} onMove={setWeek} onClose={() => setWeek(null)} />
      <Celebration y={y} />
    </ScrollView>
  );
}

function WeekSheet({ index, state, goals, onMove, onClose }: { index: number | null; state: YearState; goals: YearGoal[]; onMove: (i: number) => void; onClose: () => void }) {
  const w = index == null ? null : state.weeks[index];
  const has = (i: number) => state.weeks[i]?.avg != null;
  return (
    <Sheet visible={!!w} onClose={onClose} title={w ? 'Semana del ' + shortDate(w.start) + ' al ' + shortDate(addDays(w.start, 6)) : ''}>
      {w && w.avg != null && index != null ? (
        <>
          <Row style={{ gap: 10 }}>
            <View style={{ width: 14, height: 14, borderRadius: 4, backgroundColor: COLOR[w.color] }} />
            <T size={22} w="semibold" style={{ flex: 1 }}>{pctInt(w.avg)} %</T>
            {has(index - 1) ? <IconButton icon={CaretLeft} label="Semana anterior" onPress={() => onMove(index - 1)} /> : null}
            {has(index + 1) ? <IconButton icon={CaretRight} label="Semana siguiente" onPress={() => onMove(index + 1)} /> : null}
          </Row>
          {w.goals.map((r) => {
            const g = goals.find((x) => x.id === r.goalId)!;
            const Ic = goalIcon(g);
            return (
              <Row key={r.goalId} style={{ gap: 10, minHeight: 32 }}>
                <Ic size={18} color={c.a400} />
                <T size={14} style={{ flex: 1 }}>{g.name}</T>
                <T size={14} w="medium" color={r.pct >= 1 ? c.ok : c.n300}>{r.done} de {r.planned}</T>
              </Row>
            );
          })}
          {w.goals.length > 1 ? <T size={13} color={c.n400}>El {pctInt(w.avg)} % es el promedio de tus {w.goals.length} metas.</T> : null}
          {w.recovered ? <T size={13} color={c.a400}>Recuperaste esta semana con la revancha.</T> : null}
        </>
      ) : null}
    </Sheet>
  );
}

// ── Detalle ──────────────────────────────────────────────────────────────────
const WD = ['L', 'M', 'M', 'J', 'V', 'S', 'D'];
const WD_LONG = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'];

function DayRow({ g, monday, today, onMark }: { g: YearGoal; monday: string; today: string; onMark?: (d: string, done: boolean) => void }) {
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
      {WD.map((l, i) => {
        const d = addDays(monday, i), done = doneOn(g, d), future = d > today;
        return (
          <Pressable key={d} disabled={!onMark || future} onPress={() => onMark?.(d, !done)} accessibilityRole={onMark ? 'checkbox' : undefined}
            accessibilityState={{ checked: done, disabled: !onMark || future }} accessibilityLabel={WD_LONG[i] + ' ' + shortDate(d) + (done ? ', hecho' : '')}
            style={{ width: 40, minHeight: 48, alignItems: 'center', justifyContent: 'center', gap: 4 }}>
            <T size={11} color={d === today ? c.a400 : c.n500}>{l}</T>
            <View style={{ width: 28, height: 28, borderRadius: 9, alignItems: 'center', justifyContent: 'center', backgroundColor: done ? c.accent : 'transparent', borderWidth: done ? 0 : 1, borderColor: d === today ? c.a400 : c.divider, opacity: future ? 0.4 : 1 }}>
              {done ? <Check size={15} weight="bold" color={c.bg} /> : null}
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}

function Detail({ g, y, state, onClose, onEdit }: { g: YearGoal; y: YearGoals; state: YearState; onClose: () => void; onEdit: () => void }) {
  const { prefs, deviceId } = useSession();
  const [error, setError] = useState<string | null>(null);
  const [remove, setRemove] = useState(false);
  const [waist, setWaist] = useState('');
  const [busy, setBusy] = useState(false);
  useBack(true, onClose);
  const Ic = goalIcon(g);
  const monday = weekStart(y.today);
  const run = state.goalStreaks[g.id] ?? 0;
  const past = state.weeks.filter((w) => w.status === 'closed').map((w) => ({ w, r: w.goals.find((x) => x.goalId === g.id) })).filter((x) => x.r).slice(-6).reverse();
  const onMark = g.habitId ? (d: string, done: boolean) => { setError(null); y.mark(g, d, done).catch((e) => setError(message(e))); } : undefined;
  const trend = g.source === 'waist' ? waistTrend(g.days, y.today) : null;
  const cm = Number(waist.replace(',', '.'));
  const saveWaist = async () => {
    Keyboard.dismiss(); setError(null); setBusy(true);
    try {
      await outbox.enqueue({ kind: 'record_measurement', input: { id: newId(), metric: 'waist_cm', value: cm, measured_at: new Date().toISOString(), time_zone: prefs!.time_zone, device_id: deviceId } });
      await outbox.flush();
      setWaist(''); y.reload();
    } catch (e) { setError(message(e)); } finally { setBusy(false); }
  };
  const claim = async () => {
    setError(null); setBusy(true);
    try { await kova.yearGoals.claim(g.id); y.reload(); } catch (e) { setError(message(e)); } finally { setBusy(false); }
  };
  const end = async () => {
    setRemove(false); setError(null);
    try { await kova.yearGoals.end(g.id, y.today); onClose(); y.reload(); } catch (e) { setError(message(e)); }
  };
  const from = changeFrom(g.startDate, y.today);

  return (
    <ScrollView keyboardShouldPersistTaps="handled" disableScrollViewPanResponder contentContainerStyle={{ padding: 16, paddingBottom: 32, gap: 14 }}>
      <Row style={{ gap: 4 }}>
        <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Volver" style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center', marginLeft: -10 }}>
          <ArrowLeft size={22} color={c.text} />
        </Pressable>
        <Ic size={20} color={c.a300} />
        <T size={22} w="medium" style={{ flex: 1 }} accessibilityRole="header">{g.name}</T>
      </Row>
      {error ? <ErrorNote message={error} /> : null}
      {g.endDate ? <Banner tone="info" text={(g.endDate > y.today ? 'La quitaste: cuenta hasta el ' : 'La quitaste: contó hasta el ') + longDate(addDays(g.endDate, -1)) + '.'} /> : null}
      {g.startDate > y.today ? <Banner tone="info" text={'Empieza a contar el ' + longDate(g.startDate) + '.'} /> : null}

      <Card>
        <T size={14} w="medium">Esta semana</T>
        <DayRow g={g} monday={monday} today={y.today} onMark={onMark} />
        {onMark && addDays(monday, -1) >= g.startDate ? (
          <><T size={14} w="medium">Semana pasada</T><DayRow g={g} monday={addDays(monday, -7)} today={y.today} onMark={onMark} /></>
        ) : null}
        <T size={12} color={c.n400}>{onMark ? 'Tocá un día para marcarlo o desmarcarlo.' : g.source === 'waist' ? 'Cuenta la semana en la que te medís.' : 'Se mide sola. ' + todayText(g, y.today) + '.'}</T>
        {g.source === 'protein' ? <T size={12} color={c.n400}>El día cuenta al llegar al 90 % de tu meta de proteína.</T> : null}
      </Card>

      {g.source === 'waist' ? (
        <Card>
          <T size={14} w="medium">Cintura</T>
          <T size={24} w="semibold">{trend ? nf(trend.avg) + ' cm' : 'Sin mediciones'}</T>
          <T size={13} color={c.n400}>{trend ? 'Promedio de las últimas 4 semanas (' + (trend.n === 1 ? '1 medición' : trend.n + ' mediciones') + ')' : 'Anotá la primera acá abajo.'}</T>
          <T size={13} color={c.n400}>{(g.startValue ? 'Empezaste en ' + nf(g.startValue) + ' cm. ' : '') + 'Querés llegar a ' + nf(g.goalValue ?? 0) + ' cm.'}</T>
          <Row style={{ alignItems: 'flex-end' }}>
            <View style={{ flex: 1 }}><Field label="Medida de hoy (cm)" value={waist} onChangeText={setWaist} keyboardType="decimal-pad" placeholder="Ej.: 88,5" /></View>
            <Button label="Anotar" onPress={saveWaist} busy={busy} disabled={!(cm >= 10 && cm <= 250)} />
          </Row>
        </Card>
      ) : null}

      {g.reward ? (
        <Card>
          <Row><Gift size={18} color={g.rewardUnlocked ? c.ok : c.a400} weight={g.rewardUnlocked ? 'fill' : 'regular'} /><T size={14} w="medium">Tu recompensa</T></Row>
          <T size={15}>{g.reward}</T>
          {g.rewardClaimed ? <T size={13} color={c.n400}>Ya te la diste.{g.endDate ? '' : ' Editá la meta para poner otra.'}</T> : g.rewardUnlocked ? (
            <><T size={13} color={c.ok}>Desbloqueada. Es tuya.</T><Button label="Ya me lo di" icon={Check} onPress={claim} busy={busy} /></>
          ) : <T size={13} color={c.n400}>{g.source === 'waist' ? 'Al llegar a ' + nf(g.goalValue ?? 0) + ' cm en el promedio de 4 semanas, con ' + WAIST_MIN + ' mediciones o más.' : g.rewardWeeks ? Math.min(run, g.rewardWeeks) + ' de ' + weeksWord(g.rewardWeeks) + ' seguidas de esta meta.' : ''}</T>}
        </Card>
      ) : null}

      {past.length ? (
        <Card>
          <T size={14} w="medium">Últimas semanas</T>
          {past.map(({ w, r }) => (
            <Row key={w.start} style={{ justifyContent: 'space-between' }}>
              <T size={14} color={c.n300}>{shortDate(w.start)} al {shortDate(addDays(w.start, 6))}</T>
              <T size={14} w="medium" color={r!.pct >= 1 ? c.ok : c.n300}>{r!.done} de {r!.planned}</T>
            </Row>
          ))}
        </Card>
      ) : null}

      {!g.endDate ? (
        <View style={{ gap: 8 }}>
          <Button variant="secondary" icon={PencilSimple} label="Editar" onPress={onEdit} />
          <Button variant="text" icon={Trash} label="Quitar esta meta" onPress={() => setRemove(true)} />
        </View>
      ) : null}
      <Confirm visible={remove} title={'¿Quitar «' + g.name + '»?'} destructive confirmLabel="Quitar" onConfirm={end} onCancel={() => setRemove(false)}
        message={g.startDate > y.today ? 'Todavía no empezó, así que se borra.' : 'Deja de contar el ' + longDate(from) + '. Las semanas cerradas quedan como están.'} />
    </ScrollView>
  );
}

// ── Alta y edición ───────────────────────────────────────────────────────────
interface Template { source: YearGoalSource; name: string; icon: string; days: number; hint: string }
const AUTO: Template[] = [
  { source: 'workouts', name: 'Entrenar', icon: 'barbell', days: 3, hint: 'Cuenta lo que entrenás en Kova o con el reloj' },
  { source: 'protein', name: 'Llegar a la proteína', icon: 'egg', days: 5, hint: 'Con las comidas que registrás' },
  { source: 'steps', name: 'Caminar', icon: 'sneaker-move', days: 5, hint: 'Con los pasos del reloj o el celular' },
  { source: 'waist', name: 'Medir la cintura', icon: 'ruler', days: 1, hint: 'Una vez por semana, con un objetivo' },
];
const MANUAL: Template[] = [
  { source: 'habit', name: 'Leer', icon: 'book-open', days: 4, hint: '' },
  { source: 'habit', name: 'Acostarme temprano', icon: 'moon-stars', days: 5, hint: '' },
  { source: 'habit', name: 'Estirar', icon: 'person-simple-tai-chi', days: 3, hint: '' },
  { source: 'habit', name: 'Meditar', icon: 'brain', days: 4, hint: '' },
  { source: 'habit', name: 'Menos pantallas de noche', icon: 'phone-slash', days: 5, hint: '' },
];

function TemplateRow({ t, onPress }: { t: Template; onPress: () => void }) {
  const Ic: Icon = goalIcon(t);
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 52 }}>
      <Ic size={22} color={c.a400} />
      <View style={{ flex: 1 }}><T size={15}>{t.name}</T>{t.hint ? <T size={12} color={c.n400}>{t.hint}</T> : null}</View>
      <CaretRight size={16} color={c.n500} />
    </Pressable>
  );
}

function GoalForm({ value, y, onClose }: { value: YearGoal | 'new' | null; y: YearGoals; onClose: () => void }) {
  const edit = value && value !== 'new' ? value : null;
  const last = edit?.targets[edit.targets.length - 1];
  const [ids] = useState(() => ({ goal: edit?.id ?? newId(), habit: newId() })); // reintentar no duplica
  const [tpl, setTpl] = useState<Template | null>(edit ? { source: edit.source, name: edit.name, icon: edit.icon ?? 'flag', days: last?.daysPerWeek ?? 1, hint: '' } : null);
  const [name, setName] = useState(edit?.name ?? '');
  const [days, setDays] = useState(last?.daysPerWeek ?? 3);
  const [steps, setSteps] = useState(String(last?.targetValue ?? 8000));
  const [startCm, setStartCm] = useState(edit?.startValue ? String(edit.startValue) : '');
  const [goalCm, setGoalCm] = useState(edit?.goalValue ? String(edit.goalValue) : '');
  const locked = !!edit && toClaim(edit); // ganada y sin usar: no se cambia
  const used = !!edit?.rewardClaimed;
  const [reward, setReward] = useState(used ? '' : edit?.reward ?? '');
  const [weeks, setWeeks] = useState<4 | 8 | 12>((edit?.rewardWeeks as 4 | 8 | 12) ?? 4);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const waist = tpl?.source === 'waist';
  useEffect(() => {
    if (!waist || edit) return;
    kova.body.composition().then((b) => b.waist && setStartCm((v) => v || String(b.waist!.value))).catch(() => undefined);
  }, [waist, edit]);

  const pick = (t: Template) => { setTpl(t); setName(t.name); setDays(t.days); };
  const num = (s: string) => Number(s.replace(/\./g, '').replace(',', '.'));
  const cmNum = (s: string) => Number(s.replace(',', '.'));
  const goals = y.goals ?? [];
  const had = !!tpl && tpl.source !== 'habit' && goals.some((g) => g.source === tpl.source);
  const start = tpl ? goalStart(tpl.source, y.year, y.today, had) : y.today;
  const cmOk = (s: string) => cmNum(s) >= 10 && cmNum(s) <= 250;
  const ok = !!tpl && !!name.trim() && (tpl.source !== 'steps' || (num(steps) >= 500 && num(steps) <= 100_000)) && (!waist || (cmOk(goalCm) && (!startCm.trim() || cmOk(startCm))));
  const active = (s: YearGoalSource) => goals.some((g) => g.source === s && !g.endDate);
  const changed = edit && (days !== last?.daysPerWeek || (edit.source === 'steps' && num(steps) !== last?.targetValue));

  const save = async () => {
    Keyboard.dismiss(); setBusy(true); setError(null);
    try {
      await kova.yearGoals.save({
        id: ids.goal, year: y.year, source: tpl!.source, name: name.trim(), icon: tpl!.icon,
        habit_id: tpl!.source === 'habit' ? edit?.habitId ?? ids.habit : null,
        start_date: edit?.startDate ?? start, effective_from: edit ? changeFrom(edit.startDate, y.today) : start, today: y.today,
        days_per_week: waist ? 1 : days, target_value: tpl!.source === 'steps' ? Math.round(num(steps)) : null,
        start_value: waist && startCm.trim() ? cmNum(startCm) : null, goal_value: waist ? cmNum(goalCm) : null,
        // Ya usada y sin escribir otra: se manda la misma, que no cambia nada.
        reward: locked || (used && !reward.trim()) ? edit!.reward : reward.trim() || null,
        reward_weeks: locked || (used && !reward.trim()) ? (edit!.rewardWeeks as 4 | 8 | 12 | null) : reward.trim() && !waist ? weeks : null,
      });
      y.reload(); onClose();
    } catch (e) { setError(message(e)); } finally { setBusy(false); }
  };

  return (
    <Sheet visible={!!value} onClose={onClose} title={edit ? 'Editar meta' : tpl ? 'Nueva meta' : 'Agregar una meta'}>
      {!tpl ? (
        <>
          {AUTO.some((t) => !active(t.source)) ? <T size={13} color={c.n400}>Se miden solas</T> : null}
          {AUTO.filter((t) => !active(t.source)).map((t) => <TemplateRow key={t.source} t={t} onPress={() => pick(t)} />)}
          <T size={13} color={c.n400}>Las marcás vos</T>
          {MANUAL.filter((t) => !goals.some((g) => !g.endDate && g.name === t.name)).map((t) => <TemplateRow key={t.name} t={t} onPress={() => pick(t)} />)}
          <TemplateRow t={{ source: 'habit', name: 'Otra', icon: 'flag', days: 3, hint: 'Escribila como quieras' }} onPress={() => { pick({ source: 'habit', name: '', icon: 'flag', days: 3, hint: '' }); }} />
        </>
      ) : (
        <>
          <Field label="Nombre" value={name} onChangeText={setName} maxLength={80} placeholder="Ej.: Tocar la guitarra" />
          {waist ? (
            <Row style={{ alignItems: 'flex-start' }}>
              {!edit ? <View style={{ flex: 1 }}><Field label="Cintura hoy (cm)" value={startCm} onChangeText={setStartCm} keyboardType="decimal-pad" placeholder="Opcional" /></View> : null}
              <View style={{ flex: 1 }}><Field label="Quiero llegar a (cm)" value={goalCm} onChangeText={setGoalCm} keyboardType="decimal-pad" /></View>
            </Row>
          ) : (
            <View style={{ gap: 8 }}>
              <T size={13} w="medium" color={c.n400}>Días por semana</T>
              <View style={{ flexDirection: 'row', gap: 6 }}>
                {[1, 2, 3, 4, 5, 6, 7].map((n) => (
                  <Pressable key={n} onPress={() => setDays(n)} accessibilityRole="radio" accessibilityState={{ selected: days === n }} accessibilityLabel={daysWord(n)}
                    style={{ flex: 1, height: 44, borderRadius: rad.control, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: days === n ? c.accent : c.divider, backgroundColor: days === n ? c.a700 : 'transparent' }}>
                    <T size={15} w="medium">{n}</T>
                  </Pressable>
                ))}
              </View>
              <T size={12} color={c.n400}>Esos {daysWord(days)} son el 100 % de esta meta.</T>
            </View>
          )}
          {tpl.source === 'steps' ? <Field label="Pasos por día" value={steps} onChangeText={setSteps} keyboardType="number-pad" /> : null}
          {locked ? <T size={13} color={c.n400}>Tu recompensa ya está desbloqueada. Cuando te la des, vas a poder poner otra.</T> : <Field label={used ? 'Próxima recompensa (opcional)' : 'Si llego, me regalo… (opcional)'} value={reward} onChangeText={setReward} maxLength={120} placeholder="Ej.: Unas zapatillas" hint="Solo lo ves vos." />}
          {!locked && reward.trim() && !waist ? (
            <View style={{ gap: 8 }}>
              <T size={13} w="medium" color={c.n400}>Cuando la sostenga</T>
              <Row>{([4, 8, 12] as const).map((n) => <Chip key={n} label={n + ' semanas'} selected={weeks === n} onPress={() => setWeeks(n)} />)}</Row>
            </View>
          ) : null}
          {error ? <ErrorNote message={error} /> : null}
          <T size={13} color={c.n400}>{!edit ? 'Cuenta desde el ' + longDate(start) + '.' : changed ? 'Los días nuevos rigen desde el ' + longDate(changeFrom(edit.startDate, y.today)) + '. Las semanas cerradas no cambian.' : ''}</T>
          <Button large label={edit ? 'Guardar' : 'Crear meta'} onPress={save} busy={busy} disabled={!ok} />
          {!edit ? <Button variant="text" label="Elegir otra" onPress={() => { setTpl(null); setError(null); }} /> : null}
        </>
      )}
    </Sheet>
  );
}
