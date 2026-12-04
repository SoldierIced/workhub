import { describe, expect, it } from 'vitest'
import { durationParts, formatMinutes } from '../src/shared/duration'
import { healthAlertWords, trayText } from '../src/main/tray-text'
import { translate, type Locale } from '../src/renderer/i18n/translate'

const words = (locale: Locale) => (minutes: number) => formatMinutes(minutes, (key, params) => translate(locale, key, params))

describe('formatMinutes', () => {
  const en = words('en')

  it('keeps minutes under an hour', () => {
    expect(en(0)).toBe('0 min')
    expect(en(45)).toBe('45 min')
    expect(en(59.6)).toBe('1 h')
  })

  it('gives hours, with their minutes only under three hours', () => {
    expect(en(60)).toBe('1 h')
    expect(en(90)).toBe('1 h 30 min')
    expect(en(125)).toBe('2 h 5 min')
    expect(en(180)).toBe('3 h')
    expect(en(1245)).toBe('20 h')
  })

  it('gives days, with their hours only under a week', () => {
    expect(en(1440)).toBe('1 d')
    expect(en(1560)).toBe('1 d 2 h')
    expect(en(3000)).toBe('2 d 2 h')
    expect(en(9 * 1440 + 300)).toBe('9 d')
  })

  it('never says a negative or a broken span', () => {
    expect(en(-5)).toBe('0 min')
    expect(en(Number.NaN)).toBe('0 min')
    expect(durationParts(1560)).toEqual([
      { key: 'duration.days', count: 1 },
      { key: 'duration.hours', count: 2 }
    ])
  })

  it('reads in Spanish too, and words the silent-service notification with it', () => {
    expect(words('es')(1560)).toBe('1 d 2 h')
    const t = trayText('es').t
    const alert = { kind: 'stoppedReporting', subject: 'billing', environmentId: 'prod', environmentName: 'Production', silentMinutes: 1245 } as Parameters<typeof healthAlertWords>[0]
    expect(healthAlertWords(alert, t).body).toBe('Sin métricas del agente desde hace 20 h.')
    expect(healthAlertWords(alert, trayText('en').t).body).toBe('No agent metrics for 20 h.')
  })
})
