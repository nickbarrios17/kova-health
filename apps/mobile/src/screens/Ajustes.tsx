/** Ajustes: Health Connect, app version and account (moved out of Progreso, which is only progress). */
import { KovaError, localDate } from '@kova/domain';
import { ArrowLeft, Bug, CaretRight, ChatCircleText, Desktop, DownloadSimple, SignOut, Sparkle, Target, Trash, UsersThree } from 'phosphor-react-native';
import { useState } from 'react';
import { Platform, Pressable, ScrollView, View } from 'react-native';
import { useBack } from '../back';
import { kova } from '../client';
import { guardarArchivo } from '../guardarArchivo';
import { NewsSheet, newsDays } from '../NewsSheet';
import { ReportSheet } from '../ReportSheet';
import { useSession } from '../session';
import { c } from '../theme';
import { Button, Card, Confirm, Notice, Row, Seg, T } from '../ui';
import { openDesktop } from '../webLayout';
import { useAsync } from '../useAsync';
import { Entrenador } from './Entrenador';
import { HealthCard } from './HealthCard';
import { Onboarding } from './Onboarding';
import { Personas } from './Personas';
import { VersionCard } from './VersionCard';
import { useReportTarget } from '../report';

export function Ajustes({ onClose }: { onClose: () => void }) {
  const { prefs, setUnit } = useSession();
  const [recalc, setRecalc] = useState(false);
  const [report, setReport] = useState(false);
  useReportTarget('ajustes');
  const [people, setPeople] = useState(false);
  const [trainer, setTrainer] = useState(false);
  // Solo para quien conectó Claude (o alguna vez lo usó): al resto no le dice nada.
  const connected = useAsync(async () => (await kova.connector.connected().catch(() => false)) || (await kova.connector.changes(1)).length > 0, []).data ?? false;
  const [news, setNews] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useBack(!recalc && !people && !trainer, onClose);
  useBack(recalc, () => setRecalc(false));

  const [exporting, setExporting] = useState(false);
  const [exported, setExported] = useState(false);
  const exportData = async () => {
    setExporting(true);
    setError(null);
    setExported(false);
    try {
      const data = await kova.account.export();
      setExported(await guardarArchivo('kova-health-' + localDate(new Date(), prefs!.time_zone) + '.json', JSON.stringify(data, null, 2), 'application/json'));
    } catch (e) {
      setError(e instanceof KovaError ? e.message : 'No se pudo guardar el archivo. Probá con otra carpeta.');
    } finally {
      setExporting(false);
    }
  };

  const [confirmDelete, setConfirmDelete] = useState(false);
  const deleteAccount = () => {
    setConfirmDelete(false);
    kova.account.delete().catch((e) => setError(e instanceof KovaError ? e.message : 'No se pudo borrar la cuenta.'));
  };

  if (recalc) return <Onboarding onCancel={() => setRecalc(false)} />;
  if (people) return <Personas onClose={() => setPeople(false)} />;
  if (trainer) return <Entrenador onClose={() => setTrainer(false)} />;
  return (
    <ScrollView keyboardShouldPersistTaps="handled" disableScrollViewPanResponder contentContainerStyle={{ padding: 16, paddingBottom: 32, gap: 16 }}>
      <Row style={{ gap: 4 }}>
        <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Volver" style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center', marginLeft: -10 }}>
          <ArrowLeft size={22} color={c.text} />
        </Pressable>
        <T size={22} w="medium" style={{ flex: 1 }}>Ajustes</T>
      </Row>
      {error ? <Notice tone="warn" text={error} /> : null}
      <Card>
        <Row style={{ justifyContent: 'space-between' }}>
          <T size={14}>Unidad de peso</T>
          <Seg options={[['kg', 'kg'], ['lb', 'lb']]} value={prefs!.weight_unit} onChange={setUnit} />
        </Row>
      </Card>
      <Card>
        <T size={16} w="medium">¿Algo no anda o se te ocurre una mejora?</T>
        <T size={13} color={c.n400}>Contanos sobre un ejercicio, el modelo 3D, el diseño o un error. Lo leemos todo.</T>
        <Button variant="secondary" label="Reportar un problema" icon={Bug} onPress={() => setReport(true)} />
      </Card>
      <ReportSheet visible={report} onClose={() => setReport(false)} screen="ajustes" />
      <Pressable onPress={() => setPeople(true)} accessibilityRole="button"
        style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 16, borderRadius: 14, backgroundColor: c.surface }}>
        <UsersThree size={20} color={c.a300} />
        <View style={{ flex: 1 }}>
          <T size={15} w="medium">Coach y amigos</T>
          <T size={12} color={c.n400}>Invitá a tu coach, a tus alumnos o a tus amigos</T>
        </View>
        <CaretRight size={16} color={c.n500} />
      </Pressable>
      {connected ? (
        <Pressable onPress={() => setTrainer(true)} accessibilityRole="button"
          style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 16, borderRadius: 14, backgroundColor: c.surface }}>
          <ChatCircleText size={20} color={c.a300} />
          <View style={{ flex: 1 }}>
            <T size={15} w="medium">Claude como entrenador</T>
            <T size={12} color={c.n400}>Qué puede editar y los cambios que hizo</T>
          </View>
          <CaretRight size={16} color={c.n500} />
        </Pressable>
      ) : null}
      <Pressable onPress={() => setNews(true)} accessibilityRole="button"
        style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 16, borderRadius: 14, backgroundColor: c.surface }}>
        <Sparkle size={20} color={c.a300} />
        <View style={{ flex: 1 }}>
          <T size={15} w="medium">Novedades</T>
          <T size={12} color={c.n400}>Lo nuevo de cada actualización</T>
        </View>
        <CaretRight size={16} color={c.n500} />
      </Pressable>
      <NewsSheet visible={news} days={newsDays()} onClose={() => setNews(false)} />
      {/* A browser can't read Health Connect or Apple Health, and the web is always the latest version. */}
      {Platform.OS === 'web' ? null : <HealthCard onSynced={() => undefined} />}
      {Platform.OS === 'web' ? null : <VersionCard />}
      <Card>
        <T size={16} w="medium">Cuenta</T>
        <Button variant="secondary" label="Recalcular mi meta diaria" icon={Target} onPress={() => setRecalc(true)} />
        <Button variant="secondary" label="Descargar mis datos" icon={DownloadSimple} busy={exporting} onPress={exportData} />
        {exported ? <Notice text="Listo: guardamos una copia de todos tus datos en un archivo JSON." /> : null}
        <Button variant="secondary" label="Cerrar sesión" icon={SignOut} onPress={() => kova.auth.signOut()} />
        {Platform.OS === 'web' ? <Button variant="secondary" label="Ver la versión de escritorio" icon={Desktop} onPress={openDesktop} /> : null}
        <View style={{ alignSelf: 'flex-start' }}><Button variant="ghost" label="Borrar mi cuenta y mis datos" icon={Trash} onPress={() => setConfirmDelete(true)} /></View>
      </Card>
      <Confirm visible={confirmDelete} title="Borrar cuenta" destructive confirmLabel="Borrar todo"
        message="Se borrarán para siempre tu cuenta y todos tus datos (entrenamientos, comidas, hábitos, medidas). No se puede deshacer."
        onConfirm={deleteAccount} onCancel={() => setConfirmDelete(false)} />
    </ScrollView>
  );
}
