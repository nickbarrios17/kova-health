/**
 * Los cuatro widgets de las metas (docs/metas.md): racha, semana, metas de hoy y año. Se dibujan con la
 * copia del teléfono (metasFuera.ts). Los nombres tienen que ser los de app.json.
 */
import { goalActive, pctInt, weekStart, yearState, type WeekColor, type YearGoal } from '@kova/domain';
import * as Application from 'expo-application';
import { FlexWidget, OverlapWidget, requestPinWidget, requestWidgetUpdate, SvgWidget, TextWidget, type WidgetInfo } from 'react-native-android-widget';
import { snapshotToday, usable, type Snapshot } from './metasFuera';
import { c } from './theme';

export const WIDGETS = ['KovaRacha', 'KovaSemana', 'KovaHoy', 'KovaAnio'] as const;
export type WidgetName = (typeof WIDGETS)[number];
export const MARK = 'MARCAR';

const REG = 'Inter_400Regular', SEMI = 'Inter_600SemiBold';
const COLOR: Record<WeekColor, string> = { none: c.chartEmpty, violet: c.accent, green: c.ok, yellow: c.warn, red: c.crit };
const URI = (Application.applicationId?.endsWith('.prueba') ? 'kovahealthprueba' : 'kovahealth') + '://metas';
const OPEN = { clickAction: 'OPEN_URI', clickActionData: { uri: URI } } as const;

// Con width y height: sin eso la librería lo dibuja en un cuadrado y lo achica.
const svg = (w: number, h: number, body: string) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${body}</svg>`;
const DONE = svg(24, 24, `<circle cx="12" cy="12" r="11" fill="${c.ok}"/><path d="M7 12.5l3.4 3.4L17 9.2" fill="none" stroke="${c.bg}" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>`);
const TODO = svg(24, 24, `<circle cx="12" cy="12" r="10" fill="none" stroke="${c.a400}" stroke-width="2"/>`);
const AUTO = svg(24, 24, `<circle cx="12" cy="12" r="4" fill="${c.n600}"/>`);

const Text = ({ t, size = 13, color = c.text, semi, lines = 1 }: { t: string; size?: number; color?: string; semi?: boolean; lines?: number }) => (
  <TextWidget text={t} maxLines={lines} truncate="END" style={{ fontSize: size, color: color as `#${string}`, fontFamily: semi ? SEMI : REG }} />
);

function Box({ children, label, center }: { children: React.ReactNode; label: string; center?: boolean }) {
  return (
    <FlexWidget {...OPEN} accessibilityLabel={label}
      style={{ width: 'match_parent', height: 'match_parent', backgroundColor: c.bg, borderRadius: 24, padding: 14, flexDirection: 'column', justifyContent: 'space-between', alignItems: center ? 'center' : 'flex-start' }}>
      {children}
    </FlexWidget>
  );
}

/** Lo que muestra un widget para esta copia y este tamaño. */
export function widgetView(name: string, info: Pick<WidgetInfo, 'width' | 'height'>, s: Snapshot | null) {
  if (!usable(s)) {
    return (
      <Box label="Kova Health. Abrí la app para ver tus metas">
        <Text t="Metas" color={c.n400} />
        <Text t="Abrí Kova Health para ver tus metas" size={14} lines={3} />
      </Box>
    );
  }
  const today = snapshotToday(s), st = yearState(s.goals, s.year, today);
  const avg = st.current?.avg ?? null, pct = avg == null ? 0 : pctInt(avg);
  const color = COLOR[st.current?.color ?? 'none'];
  const small = Math.min(info.width, info.height);

  if (name === 'KovaRacha') {
    const n = st.paused || st.streak, unit = st.paused ? 'en pausa' : n === 1 ? 'semana' : 'semanas';
    return (
      <Box label={'Racha: ' + n + ' ' + (st.paused ? 'semanas, en pausa' : unit)}>
        <Text t="Racha" color={c.n400} />
        <FlexWidget style={{ flexDirection: 'column' }}>
          <Text t={String(n)} size={Math.max(32, Math.min(56, small * 0.36))} semi />
          <Text t={unit} color={st.paused ? c.warn : c.n400} />
        </FlexWidget>
      </Box>
    );
  }

  if (name === 'KovaSemana') {
    const d = Math.max(56, Math.min(130, small - 58)), end = (pct / 100) * 2 * Math.PI;
    const ring = svg(72, 72, `<circle cx="36" cy="36" r="30" fill="none" stroke="${c.chartEmpty}" stroke-width="7"/>`
      // Un arco desde arriba: el circle de Android no arranca donde dice la norma, así que no sirve stroke-dasharray.
      + (pct >= 100 ? `<circle cx="36" cy="36" r="30" fill="none" stroke="${color}" stroke-width="7"/>`
        : pct ? `<path d="M36 6 A30 30 0 ${pct > 50 ? 1 : 0} 1 ${36 + 30 * Math.sin(end)} ${36 - 30 * Math.cos(end)}" fill="none" stroke="${color}" stroke-width="7" stroke-linecap="round"/>` : ''));
    return (
      <Box center label={avg == null ? 'Sin metas esta semana' : 'Esta semana: ' + pct + ' por ciento'}>
        <Text t="Esta semana" color={c.n400} />
        <OverlapWidget style={{ width: d, height: d }}>
          <SvgWidget svg={ring} style={{ width: d, height: d }} />
          <FlexWidget style={{ width: d, height: d, alignItems: 'center', justifyContent: 'center' }}>
            <Text t={avg == null ? '—' : pct + ' %'} size={d * 0.2} semi />
          </FlexWidget>
        </OverlapWidget>
      </Box>
    );
  }

  if (name === 'KovaAnio') {
    const cols = 13, rows = Math.ceil(st.weeks.length / cols), cw = Math.max(80, info.width - 28), ch = Math.max(40, info.height - 60), gap = 4;
    const w = (cw - gap * (cols - 1)) / cols, h = (ch - gap * (rows - 1)) / rows;
    const cells = st.weeks.map((x, i) => {
      const now = x.status === 'current', o = now ? 1 : 0;
      return `<rect x="${(i % cols) * (w + gap) + o}" y="${Math.floor(i / cols) * (h + gap) + o}" width="${w - 2 * o}" height="${h - 2 * o}" rx="4" fill="${COLOR[x.color]}"${x.status === 'future' ? ' fill-opacity="0.5"' : ''}${now ? ` stroke="${c.text}" stroke-width="2"` : ''}/>`;
    }).join('');
    const at = st.weeks.findIndex((x) => x.status === 'current');
    const where = at < 0 ? 'Empieza el 4 de enero' : 'Semana ' + (at + 1) + ' de ' + st.weeks.length;
    return (
      <Box label={'Mi ' + s.year + '. ' + where}>
        <FlexWidget style={{ width: 'match_parent', flexDirection: 'row', justifyContent: 'space-between' }}>
          <Text t={'Mi ' + s.year} color={c.n400} />
          <Text t={where} color={c.n400} />
        </FlexWidget>
        <SvgWidget svg={svg(cw, ch, cells)} style={{ width: cw, height: ch }} />
      </Box>
    );
  }

  // Metas de hoy
  const monday = weekStart(today);
  const active = s.goals.filter((g) => goalActive(g, monday));
  const room = Math.max(1, Math.floor((info.height - 48) / 40));
  // Si no entran todas, primero las que se marcan desde acá.
  const list = active.length > room ? [...active].sort((a, b) => Number(!a.habitId) - Number(!b.habitId)).slice(0, room) : active;
  const row = (g: YearGoal) => {
    const done = g.days.some((x) => x.ok && x.d === today), w = st.current?.goals.find((x) => x.goalId === g.id);
    const count = w ? w.done + ' de ' + w.planned : '';
    const mark = g.habitId && !done;
    return (
      <FlexWidget key={g.id} {...(mark ? { clickAction: MARK, clickActionData: { habitId: g.habitId, date: today } } : OPEN)}
        accessibilityLabel={g.name + (done ? ', hecho hoy. ' : mark ? ', marcar como hecho hoy. ' : '. ') + count}
        style={{ width: 'match_parent', height: 40, flexDirection: 'row', alignItems: 'center', flexGap: 10 }}>
        <SvgWidget svg={done ? DONE : g.habitId ? TODO : AUTO} style={{ width: 24, height: 24 }} />
        <FlexWidget style={{ flex: 1 }}><Text t={g.name} size={15} /></FlexWidget>
        <Text t={count} color={c.n400} />
      </FlexWidget>
    );
  };
  return (
    <FlexWidget {...OPEN} accessibilityLabel="Metas de hoy"
      style={{ width: 'match_parent', height: 'match_parent', backgroundColor: c.bg, borderRadius: 24, paddingHorizontal: 14, paddingVertical: 12, flexDirection: 'column' }}>
      <FlexWidget style={{ width: 'match_parent', flexDirection: 'row', justifyContent: 'space-between' }}>
        <Text t="Metas de hoy" color={c.n400} />
        {active.length > list.length ? <Text t={'+' + (active.length - list.length) + ' más'} color={c.a300} /> : null}
      </FlexWidget>
      {list.length ? list.map(row) : <Text t="Tus metas empiezan el lunes." size={14} lines={2} />}
    </FlexWidget>
  );
}

/** Redibuja los que estén puestos en el inicio. */
export async function updateWidgets(s: Snapshot | null): Promise<void> {
  await Promise.all(WIDGETS.map((widgetName) => requestWidgetUpdate({ widgetName, renderWidget: (info) => widgetView(widgetName, info, s) })));
}

/** Le pide al inicio del teléfono agregar uno. false: hay que hacerlo a mano. */
export const pinWidget = (widgetName: WidgetName) => requestPinWidget({ widgetName }).catch(() => false);
