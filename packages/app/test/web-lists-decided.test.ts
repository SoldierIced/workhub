import { describe, expect, it } from 'vitest'
import { webEn } from '../src/renderer/i18n/web.en'
import { webEs } from '../src/renderer/i18n/web.es'
import { criticalityKey } from '../src/web/lists-format'
import { shortDay } from '../src/web/plan-format'
import { PR_LISTS } from '../src/web/pr-pages'

const es = (date: number, options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('es', options).format(date)

describe('everything in Spanish: criticality', () => {
  it('words the starting levels in the phone\'s language, whatever their case', () => {
    expect(criticalityKey('High')).toBe('web.criticality.high')
    expect(criticalityKey('medium')).toBe('web.criticality.medium')
    expect(criticalityKey(' Critical ')).toBe('web.criticality.critical')
    expect(criticalityKey('Low')).toBe('web.criticality.low')
    expect(webEs['web.criticality.high']).toBe('Alta')
    expect(webEs['web.criticality.medium']).toBe('Media')
    expect(webEn['web.criticality.high']).toBe('High')
  })
  it('shows a level the person named themselves as they wrote it', () => {
    expect(criticalityKey('P1')).toBeNull()
    expect(criticalityKey('Blocker')).toBeNull()
  })
})

describe('everything in Spanish: the words of the lists', () => {
  it('has no English product words left in the phone\'s Spanish', () => {
    const left = Object.entries(webEs).filter(([, v]) => /\b(Inbox|Health|flow maps|High|Medium)\b/.test(v))
    expect(left).toEqual([])
  })
  it('calls the inbox «Bandeja», as the Plan tab does', () => {
    expect(webEs['web.plan.waitingInInbox.one']).toContain('Bandeja')
    expect(webEs['web.plan.waitingInInbox.other']).toContain('Bandeja')
    expect(webEs['web.notify.alerts']).toBe('Alertas de Salud y mapas de flujo')
  })
  it('writes the phone\'s Spanish in tú, not voseo', () => {
    const voseo = /\b(abrí|mostrá|escaneá|escanealo|probá|aceptá|cancelá|revisá|conectá|agregá|actualizá|vinculalo|recargala|activalo|encendelo|encendela|descargalo|escribí|escribile|buscá|copiá|pegalo|elegís|querés|podés|tenés|cambiás|aceptás|agregás|vos)\b/i
    expect(Object.entries(webEs).filter(([, v]) => voseo.test(v))).toEqual([])
  })
})

describe('short dates', () => {
  const now = new Date(2026, 11, 5).getTime()
  it('writes a day of this year as «7 dic»', () => {
    expect(shortDay('2026-12-07', now, es)).toBe('7 dic')
  })
  it('adds the year for another year', () => {
    expect(shortDay('2027-01-09', now, es)).toMatch(/9 ene.* 2027/)
  })
})

describe('Pull requests', () => {
  it('lists what waits for my review first, then mine', () => {
    expect(PR_LISTS).toEqual(['toReview', 'mine'])
    expect(webEs['web.prs.toReview']).toBe('Por revisar')
  })
})
