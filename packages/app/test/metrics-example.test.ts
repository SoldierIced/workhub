import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { parseMetricsDocument } from '@workhub/core'

describe('the metrics file example the docs ship', () => {
  it('is a valid metrics file with one metric of each kind, and a campaign marker', () => {
    const example = parseMetricsDocument(JSON.parse(readFileSync(join(__dirname, '..', '..', '..', 'docs', 'examples', 'metrics', 'shop.json'), 'utf8')))
    expect(example).toMatchObject({ ok: true })
    if (example.ok) expect(example.document.metrics.map((m) => m.query.type)).toEqual(['mixpanel.event', 'mixpanel.funnel', 'mixpanel.report', 'moengage.campaign', 'elastic.count', 'ratio', 'moengage.campaign'])
    if (example.ok) expect(example.document.views?.map((v) => v.id)).toEqual(['checkout'])
    if (example.ok) expect(example.document.users?.find((u) => u.type === 'moengage.user')?.idFrom).toBe('customer_id')
    // What makes it readable for people who did not set it up.
    if (example.ok) expect(example.document.views?.[0]).toMatchObject({ funnel: { steps: [{}, {}, {}], reasons: [{ step: 2 }] }, markers: ['promo.push.sent'] })
    if (example.ok) expect(example.document.logs?.[0]?.story).toContain('{error.type}')
  })
})
