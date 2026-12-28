/** Insignias de las metas del año (docs/metas.md): la grilla, el detalle de una y el aviso al ganarlas. */
import { badgeProgress, newsDate, yearBadges, type BadgeKey, type YearBadge } from '@kova/domain';
import {
  ArrowCounterClockwise, Barbell, CalendarCheck, CalendarStar, CrownSimple, Diamond, Flag, Flame, Gift, Lightning, Medal as MedalIcon, Mountains, Rocket, Star, SunHorizon, type Icon,
} from 'phosphor-react-native';
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { c, rad } from '../theme';
import { Button, Row, Sheet, T } from '../ui';
import type { YearGoals } from '../yearGoals';

const ICON: Record<BadgeKey, Icon> = {
  w1: Flag, m1: Flame, q1: Mountains, half: SunHorizon, yr: CrownSimple, rv: ArrowCounterClockwise,
  p1: Star, p5: MedalIcon, p12: Diamond, d7: CalendarCheck, d30: CalendarStar, d100: Rocket, t25: Barbell, t100: Lightning, gift: Gift,
};
const TONE = { violet: [c.accent, c.a700], gold: [c.warn, '#a87f35'], green: [c.ok, '#3d8f69'] } as const;

/** Medalla hexagonal; gris si todavía no se ganó. */
export function Medal({ badge, on, size = 64 }: { badge: Pick<YearBadge, 'key' | 'tone'>; on: boolean; size?: number }) {
  const [face, edge] = on ? TONE[badge.tone] : [c.raised, c.n800];
  const Ic = ICON[badge.key];
  return (
    <View style={{ width: size, height: (size * 78) / 72, alignItems: 'center', justifyContent: 'center' }}>
      <View style={{ position: 'absolute' }}>
        <Svg width={size} height={(size * 78) / 72} viewBox="0 0 72 78">
          <Path d="M36 5 66 21V57L36 74 6 57V21Z" fill={edge} stroke={edge} strokeWidth={8} strokeLinejoin="round" />
          <Path d="M36 5 66 21V52L36 69 6 52V21Z" fill={face} stroke={face} strokeWidth={6} strokeLinejoin="round" />
        </Svg>
      </View>
      <View style={{ marginBottom: size * 0.05 }}><Ic size={size * 0.42} weight={on ? 'fill' : 'regular'} color={on ? c.bg : c.n600} /></View>
    </View>
  );
}

export function BadgeGrid({ y }: { y: YearGoals }) {
  const [open, setOpen] = useState<YearBadge | null>(null);
  if (!y.badges || !y.state) return null;
  const all = yearBadges(y.year);
  const won = new Map(y.badges.map((b) => [b.badge, b.earned_on]));
  const groups = [...new Set(all.map((b) => b.group))];
  const date = open ? won.get(open.key) : undefined;
  const progress = open && !date ? badgeProgress(open, y.state, y.workouts) : null;
  return (
    <View style={{ gap: 14 }}>
      <Row style={{ justifyContent: 'space-between' }}>
        <T size={17} w="semibold" accessibilityRole="header">Insignias</T>
        <T size={13} color={c.n400}>{all.filter((b) => won.has(b.key)).length} de {all.length}</T>
      </Row>
      {groups.map((g) => (
        <View key={g} style={{ backgroundColor: c.surface, borderRadius: rad.card, padding: 14, gap: 10 }}>
          <T size={13} w="medium" color={c.n400}>{g}</T>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', rowGap: 14 }}>
            {all.filter((b) => b.group === g).map((b) => {
              const on = won.has(b.key);
              return (
                <Pressable key={b.key} onPress={() => setOpen(b)} accessibilityRole="button" accessibilityLabel={b.name + (on ? ', ganada' : ', sin ganar')}
                  style={{ width: '33.33%', alignItems: 'center', gap: 6 }}>
                  <Medal badge={b} on={on} size={56} />
                  <T size={12} color={on ? c.text : c.n400} style={{ textAlign: 'center' }}>{b.name}</T>
                </Pressable>
              );
            })}
          </View>
        </View>
      ))}
      <Sheet visible={!!open} onClose={() => setOpen(null)} title={open?.name ?? ''}>
        {open ? (
          <View style={{ alignItems: 'center', gap: 10 }}>
            <Medal badge={open} on={!!date} size={96} />
            <T size={15} style={{ textAlign: 'center' }}>{date ? open.won : open.how}</T>
            <T size={13} color={c.n400}>{date ? newsDate(date) : progress != null ? 'Vas ' + progress + ' de ' + open.goal : 'Todavía no la ganaste'}</T>
          </View>
        ) : null}
      </Sheet>
    </View>
  );
}

/** Lo ganado que todavía no se vio, todo en un solo aviso. */
export function Celebration({ y }: { y: YearGoals }) {
  const u = y.unseen;
  const defs = u ? yearBadges(u.year) : [];
  const badges = u ? u.badges.map((k) => defs.find((b) => b.key === k)).filter((b): b is YearBadge => !!b) : [];
  const n = badges.length + (u?.rewards.length ?? 0);
  const title = u?.rewards.length ? '¡Te lo ganaste!' : n > 1 ? '¡' + n + ' insignias nuevas!' : '¡Insignia nueva!';
  return (
    <Sheet visible={!!u} onClose={y.dismiss} title={title}>
      {u?.rewards.map((g) => (
        <View key={g.id} style={{ alignItems: 'center', gap: 8, paddingVertical: 6 }}>
          <Medal badge={{ key: 'gift', tone: 'green' }} on size={88} />
          <T size={19} w="semibold" style={{ textAlign: 'center' }}>{g.reward}</T>
          <T size={14} color={c.n300} style={{ textAlign: 'center' }}>Te lo prometiste por «{g.name}» y lo cumpliste. Es tuyo.</T>
        </View>
      ))}
      {badges.length === 1 && !u?.rewards.length ? (
        <View style={{ alignItems: 'center', gap: 8, paddingVertical: 6 }}>
          <Medal badge={badges[0]!} on size={96} />
          <T size={19} w="semibold">{badges[0]!.name}</T>
          <T size={14} color={c.n300} style={{ textAlign: 'center' }}>{badges[0]!.won}</T>
        </View>
      ) : badges.map((b) => (
        <Row key={b.key} style={{ gap: 14 }}>
          <Medal badge={b} on size={48} />
          <View style={{ flex: 1 }}><T size={15} w="medium">{b.name}</T><T size={13} color={c.n400}>{b.won}</T></View>
        </Row>
      ))}
      <Button large label="¡Genial!" onPress={y.dismiss} />
    </Sheet>
  );
}
