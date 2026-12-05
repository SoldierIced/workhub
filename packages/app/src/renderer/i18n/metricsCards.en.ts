/** English copy of the metric cards of Health → Metrics: the compact cell, its menu, the expanded detail and the "Ask Claude" draft. */
export const metricsCardsEn = {
  // The cell
  'metrics.cell.drag': 'Drag to move {name}. Alt + arrow keys also move it.',
  'metrics.cell.ask': 'Ask Claude about {name}',
  'metrics.cell.menu': 'More actions for {name}',
  'metrics.cell.expandHint': 'Show the details of {name}',
  // The side sheet a metric opens in
  'metrics.sheet.label': 'Metric {name}',
  'metrics.cell.typical': 'typical {value}',
  'metrics.trend.pickHint': 'Click a day to look into it.',
  'metrics.cell.weekBefore': 'week before {value}',
  'metrics.cell.moved': '{name} moved to position {position} of {total}',
  'metrics.cell.section': 'Metrics',
  'metrics.cell.resetOrder': 'Reset order',
  'metrics.cell.resetOrderHint': 'Go back to the order of the metrics file',
  'metrics.cell.imagePartial': 'The section is taller than the window, so the picture shows the part on screen.',

  // The menu
  'metrics.cell.menu.chart': 'Chart',
  'metrics.cell.menu.bars': 'Bars',
  'metrics.cell.menu.line': 'Line',
  'metrics.cell.menu.area': 'Area',
  'metrics.cell.menu.earlier': 'Move earlier',
  'metrics.cell.menu.later': 'Move later',

  // The expanded cell
  'metrics.cell.askClaude': 'Ask Claude',
  'metrics.cell.askHint': 'Opens a chat with a draft about this metric. Nothing is sent until you send it.',
  'metrics.cell.stats': 'Numbers',
  'metrics.cell.stat.lastDay': 'Last complete day ({day})',
  'metrics.cell.stat.typical': 'Typical day',
  'metrics.cell.stat.change': 'Change',
  'metrics.cell.stat.goal': 'Goal',
  'metrics.cell.stat.lowest': 'Lowest of {count} days',
  'metrics.cell.stat.highest': 'Highest of {count} days',
  'metrics.cell.stat.average': 'Average of {count} days',
  'metrics.cell.neverReadDetail': 'This metric has not been read yet. Refresh to read it from its source.',
  'metrics.cell.causes.title': 'Possible causes',
  'metrics.cell.causes.none': 'Nothing else stands out in what is stored.',
  'metrics.cell.readLogs': 'Read the logs of that day',
  'metrics.cell.readLogsHint': 'Opens that day with the log sources of the metrics file',
  'metrics.cell.details': 'Details',

  // The "Ask Claude" draft
  'metricsAsk.intro': 'Explain the metric «{label}» ({id}, {source}).',
  'metricsAsk.lastDay': 'Its last complete day, {day}:',
  'metricsAsk.goal': 'Its goal: {goal}.',
  'metricsAsk.status': 'Its status: {status} ({reasons}).',
  'metricsAsk.causes': 'What may explain it, from what is stored:',
  'metricsAsk.noCauses': 'Nothing else stands out in what is stored.',
  'metricsAsk.ask':
    'Explain why this metric is where it is and what to watch. With the tools you have, check the backend logs of that day, the campaigns that went out and the app events. Say what is confirmed and what is a guess.'
}
