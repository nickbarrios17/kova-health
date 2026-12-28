/**
 * Enlaces que abren la app (invitaciones, widgets). Si Android la levanta sin pantalla o la recupera de
 * recientes, el enlace llega antes de que haya quien lo escuche: queda guardado hasta que lo haya.
 */
import { Linking } from 'react-native';

let waiting: string | null = null;
let take: ((url: string) => void) | null = null;
Linking.addEventListener('url', ({ url }) => { if (take) take(url); else waiting = url; });

export function onLink(fn: (url: string) => void): () => void {
  take = fn;
  const early = waiting;
  waiting = null;
  if (early) fn(early);
  else Linking.getInitialURL().then((url) => { if (url && take === fn) fn(url); }).catch(() => undefined);
  return () => { if (take === fn) take = null; };
}
