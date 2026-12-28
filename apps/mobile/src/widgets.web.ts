/** En el navegador no hay widgets. */
export type WidgetName = 'KovaRacha' | 'KovaSemana' | 'KovaHoy' | 'KovaAnio';
export const pinWidget = async (_name: WidgetName) => false;
