import type { shellEn } from './shell.en'

/** Spanish copy of the top bar, the command field and the panel that customises the bar. Filled by the visual refresh; keys start with `shell.`. */
export const shellEs: Record<keyof typeof shellEn, string> = {
  'shell.search': 'Buscar o ir a…',
  'shell.sessionsNeedYou.one': '{count} sesión te necesita',
  'shell.sessionsNeedYou.other': '{count} sesiones te necesitan',
  'shell.more': 'Más',
  'shell.moreLabel': 'Más pantallas',
  'shell.moreAlerts.one': 'Más pantallas, {count} pide atención',
  'shell.moreAlerts.other': 'Más pantallas, {count} piden atención',
  'shell.more.overflow': 'No entran en esta ventana',
  'shell.more.off': 'No están en la barra',
  'shell.customize': 'Personalizar la barra…',
  'shell.customize.title': 'Personalizar la barra',
  'shell.customize.hint': 'Arrastra, o {keys}',
  'shell.customize.heading': 'Pantallas, en el orden de la barra',
  'shell.customize.note': 'Inicio queda siempre primero. Lo que apagas se abre con {palette}; en una ventana angosta, lo que no entra pasa a «Más».',
  'shell.customize.show': 'Mostrar {name} en la barra',
  'shell.customize.drag': 'Arrastra para mover {name}',
  'shell.customize.moved': '{name} pasó a la posición {position} de {total}',
  'shell.customize.shown': '{name} se ve en la barra',
  'shell.customize.hidden': '{name} ya no se ve en la barra',
  'shell.customize.reset': 'Restablecer',
  'shell.customize.resetDone': 'La barra volvió al orden de fábrica'
}
