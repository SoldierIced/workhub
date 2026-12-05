import type { historyEn } from './history.en'

/** Spanish copy of the History screen. Filled by the visual refresh; keys start with `history.`. */
export const historyEs: Record<keyof typeof historyEn, string> = {
  'history.title': 'Historial',
  'history.subtitle': 'Tus sesiones pasadas, por carpeta. Enter o doble clic retoma una.',
  'history.updated': 'Actualizado {time}',
  'history.refreshNow': 'Actualizar',
  'history.moreFor': 'Más acciones de {title}',
  'history.enterKey': 'Enter'
}
