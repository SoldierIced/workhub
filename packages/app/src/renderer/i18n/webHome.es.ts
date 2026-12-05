import type { webHomeEn } from './webHome.en'

/** Spanish copy of the phone's Inicio (Home) screen. */
export const webHomeEs: Record<keyof typeof webHomeEn, string> = {
  'web.homeView.title': 'Inicio',
  'web.homeView.subtitle': '{date} · {desktop}',
  'web.homeView.newSession': 'Nueva sesión',
  'web.homeView.new': 'Nueva',
  'web.homeView.environments': 'Entornos',
  'web.homeView.environmentOpen': '{name}: {state}. Abrir Salud',
  'web.homeView.openScreen': 'Abrir {screen}',
  'web.homeView.needs.title': 'Te necesita',
  'web.homeView.needs.count.one': '{count} sesión',
  'web.homeView.needs.count.other': '{count} sesiones',
  'web.homeView.needs.empty': 'Nada te está esperando.',
  'web.homeView.needs.emptyWorking.one': 'Nada te está esperando. {count} sesión está trabajando.',
  'web.homeView.needs.emptyWorking.other': 'Nada te está esperando. {count} sesiones están trabajando.',
  'web.homeView.needs.row': '{name}. {action}',
  'web.homeView.alerts.title': 'Alertas',
  'web.homeView.alerts.count.one': '{count} alta de {open}',
  'web.homeView.alerts.count.other': '{count} altas de {open}',
  'web.homeView.alerts.none': 'No hay alertas altas.',
  'web.homeView.alerts.row': '{name}, {change}. Abrir la alerta',
  'web.homeView.meetings.title': 'Reuniones',
  'web.homeView.meetings.failed': 'No se pudieron leer tus calendarios.',
  'web.homeView.meetings.row': '{title}, {when}',
  'web.homeView.milestones.row': '{name}: {status}',
  'web.homeView.percent': '{n} %',
  'web.homeView.loading': 'Cargando…',
  'web.homeView.failed': 'No se pudo leer: {error}',
  'web.homeView.healthUnsupported': 'La computadora tiene una versión anterior de Workhub: actualízala para ver Salud aquí.',
  'web.homeView.empty': 'No hay nada que resumir aquí',
  'web.homeView.emptyHint': 'Este celular no puede abrir las pantallas que resume Inicio. Cambia lo que puede hacer en Ajustes, en la computadora.'
}
