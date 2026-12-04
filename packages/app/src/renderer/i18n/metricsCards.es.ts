import type { metricsCardsEn } from './metricsCards.en'

/** Spanish copy of the metric cards (neutral). Same keys as `metricsCardsEn`. */
export const metricsCardsEs: Record<keyof typeof metricsCardsEn, string> = {
  // La celda
  'metrics.cell.drag': 'Arrastrar para mover {name}. Alt + las flechas también la mueven.',
  'metrics.cell.ask': 'Preguntarle a Claude por {name}',
  'metrics.cell.menu': 'Más acciones de {name}',
  'metrics.cell.collapse': 'Contraer {name}',
  'metrics.cell.expandHint': 'Ver el detalle de {name}',
  'metrics.cell.typical': 'típico {value}',
  'metrics.trend.pickHint': 'Haz clic en un día para mirarlo.',
  'metrics.cell.weekBefore': 'semana anterior {value}',
  'metrics.cell.moved': '{name} pasó a la posición {position} de {total}',
  'metrics.cell.section': 'Métricas',
  'metrics.cell.resetOrder': 'Restablecer orden',
  'metrics.cell.resetOrderHint': 'Volver al orden del archivo de métricas',
  'metrics.cell.imagePartial': 'La sección es más alta que la ventana, así que la imagen muestra la parte visible en pantalla.',

  // El menú
  'metrics.cell.menu.chart': 'Gráfico',
  'metrics.cell.menu.bars': 'Barras',
  'metrics.cell.menu.line': 'Línea',
  'metrics.cell.menu.area': 'Área',
  'metrics.cell.menu.earlier': 'Mover antes',
  'metrics.cell.menu.later': 'Mover después',

  // La celda expandida
  'metrics.cell.askClaude': 'Preguntarle a Claude',
  'metrics.cell.askHint': 'Abre un chat con un borrador sobre esta métrica. No se envía nada hasta que lo envíes.',
  'metrics.cell.stats': 'Números',
  'metrics.cell.stat.lastDay': 'Último día completo ({day})',
  'metrics.cell.stat.typical': 'Día típico',
  'metrics.cell.stat.change': 'Cambio',
  'metrics.cell.stat.goal': 'Objetivo',
  'metrics.cell.stat.lowest': 'Mínimo de {count} días',
  'metrics.cell.stat.highest': 'Máximo de {count} días',
  'metrics.cell.stat.average': 'Promedio de {count} días',
  'metrics.cell.neverReadDetail': 'Esta métrica todavía no se leyó. Actualiza para leerla de su fuente.',
  'metrics.cell.causes.title': 'Posibles causas',
  'metrics.cell.causes.none': 'No se destaca nada más en lo que está guardado.',
  'metrics.cell.readLogs': 'Leer los logs de ese día',
  'metrics.cell.readLogsHint': 'Abre ese día con las fuentes de logs del archivo de métricas',
  'metrics.cell.details': 'Detalles',

  // El borrador de «Preguntarle a Claude»
  'metricsAsk.intro': 'Explica la métrica «{label}» ({id}, {source}).',
  'metricsAsk.lastDay': 'Su último día completo, {day}:',
  'metricsAsk.goal': 'Su objetivo: {goal}.',
  'metricsAsk.status': 'Su estado: {status} ({reasons}).',
  'metricsAsk.causes': 'Lo que puede explicarlo, según lo que está guardado:',
  'metricsAsk.noCauses': 'No se destaca nada más en lo que está guardado.',
  'metricsAsk.ask':
    'Explica por qué la métrica está donde está y qué conviene vigilar. Con las herramientas que tienes, revisa los logs del backend de ese día, las campañas que salieron y los eventos de la app. Indica qué está confirmado y qué es una suposición.'
}
