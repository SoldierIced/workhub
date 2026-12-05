import type { webSessionEn } from './webSession.en'

/** Spanish copy of the phone's session screens. */
export const webSessionEs: Record<keyof typeof webSessionEn, string> = {
  'web.sessionView.close': 'Cerrar sesión',
  'web.sessionView.closeConfirm': '¿Cerrar esta sesión? También termina en la computadora.',
  'web.sessionView.closeYes': 'Cerrar',
  'web.sessionView.changesMenu': 'Cambios',
  'web.sessionView.strip': 'Lo que tiene en marcha la sesión',
  'web.sessionView.stage': 'Etapa {current} de {total}',
  'web.sessionView.changes.one': '{count} cambio',
  'web.sessionView.changes.other': '{count} cambios',
  'web.sessionView.agents.one': '{count} agente',
  'web.sessionView.agents.other': '{count} agentes',
  'web.sessionView.tasks.one': '{count} en segundo plano',
  'web.sessionView.tasks.other': '{count} en segundo plano',
  'web.sessionView.steps': 'Etapas',
  'web.sessionView.stepCurrent': 'En curso',
  'web.sessionView.stepDone': 'Hecha',
  'web.sessionView.boardAgents': 'Agentes',
  'web.sessionView.working.one': '{count} trabajando',
  'web.sessionView.working.other': '{count} trabajando',
  'web.sessionView.boardOnDesktop': 'El tablero completo, con su registro y sus tablas, está en la computadora.',
  'web.sessionView.allChanges': 'Ver todos los cambios',
  'web.sessionView.moreFiles.one': '{count} archivo más en la pantalla Cambios',
  'web.sessionView.moreFiles.other': '{count} archivos más en la pantalla Cambios'
}
