/**
 * The metrics file of the demo (`npm run demo`, `WORKHUB_DEMO_HEALTH=1`): synthetic names only, one
 * metric per query type plus a ratio, splits and a log source (told as a story) to look into a day,
 * the sources a person is looked up in, goals, a view with a funnel (its drop explained by the
 * results of a payment check, one of them the payments that went on) and campaign markers. The demo reads it from a synthetic provider, so no
 * connection is looked up and nothing leaves the machine.
 */
import type { MetricsDocument } from '@workhub/core'

export const DEMO_METRICS_DOCUMENT: MetricsDocument = {
  format: 'workhub.metrics',
  version: 1,
  metrics: [
    {
      id: 'demo.signups',
      label: 'Sign-ups',
      description: 'New accounts created in the app that day.',
      goal: { min: 2500, max: 3600 },
      connection: 'demo-analytics',
      query: { type: 'mixpanel.event', event: 'Signed Up', count: 'total' },
      direction: 'downIsBad',
      expectDaily: true,
      breakdowns: ['$os', '$app_version_string'],
      logs: ['demo.backend']
    },
    {
      id: 'demo.funnel',
      label: 'Sign-up funnel',
      description: 'Share of people who finish sign-up once they start it.',
      goal: { min: 60, max: 80 },
      connection: 'demo-analytics',
      query: { type: 'mixpanel.funnel', funnelId: '1001' },
      direction: 'downIsBad',
      logs: ['demo.backend']
    },
    {
      id: 'demo.push',
      label: 'Welcome push delivered',
      description: 'People the welcome push reached, once each.',
      goal: { min: 600 },
      connection: 'demo-engage',
      query: { type: 'moengage.campaign', campaignId: 'welcome', stat: 'delivered', count: 'unique' },
      direction: 'downIsBad'
    },
    {
      id: 'demo.orders',
      label: 'Orders created',
      description: 'Orders the backend saved, whatever the app showed.',
      connection: 'demo-elastic',
      query: { type: 'elastic.count', index: 'orders-*', query: 'event.action:"order.created"', timeField: '@timestamp' },
      direction: 'downIsBad',
      expectDaily: true,
      breakdowns: ['service.name'],
      logs: ['demo.backend']
    },
    {
      id: 'demo.checks',
      label: 'Payment checks',
      description: 'Every payment the backend checked before an order, by its result.',
      connection: 'demo-elastic',
      query: { type: 'elastic.count', index: 'payments-*', query: 'event.action:"payment.checked"', timeField: '@timestamp' },
      direction: 'downIsBad',
      breakdowns: ['payment.result']
    },
    {
      id: 'demo.logins',
      label: 'Logins',
      description: 'People who signed in to the app that day.',
      connection: 'demo-analytics',
      query: { type: 'mixpanel.event', event: 'Logged In', count: 'unique' },
      direction: 'downIsBad',
      expectDaily: true
    },
    {
      id: 'demo.carts',
      label: 'Carts opened',
      description: 'Times a customer opened their cart.',
      connection: 'demo-analytics',
      query: { type: 'mixpanel.event', event: 'Cart Opened', count: 'total' },
      direction: 'downIsBad',
      expectDaily: true
    },
    {
      id: 'demo.pay-tapped',
      label: 'Pay tapped',
      description: 'Times a customer tapped the pay button.',
      connection: 'demo-analytics',
      query: { type: 'mixpanel.event', event: 'Pay Tapped', count: 'total' },
      direction: 'downIsBad'
    },
    {
      id: 'demo.refunds',
      label: 'Refunds issued',
      description: 'Refunds the backend recorded.',
      connection: 'demo-elastic',
      query: { type: 'elastic.count', index: 'refunds-*', query: 'event.action:"refund.issued"', timeField: '@timestamp' },
      direction: 'upIsBad'
    },
    { id: 'demo.push-per-order', label: 'Pushes per order', query: { type: 'ratio', numerator: 'demo.push', denominator: 'demo.orders', over100: true }, direction: 'downIsBad' },
    {
      id: 'demo.promo',
      label: 'Promo push sent',
      description: 'The weekend promotion going out: a marker on the days it was sent.',
      connection: 'demo-engage',
      query: { type: 'moengage.campaign', campaignId: 'promo-weekend', stat: 'sent', count: 'total' },
      direction: 'downIsBad'
    }
  ],
  logs: [
    {
      id: 'demo.backend',
      label: 'Backend errors',
      connection: 'demo-elastic',
      index: 'logs-*',
      query: 'log.level:error',
      timeField: '@timestamp',
      messageField: 'message',
      levelField: 'log.level',
      groupField: 'error.type',
      userField: 'user.id',
      fields: ['service.name', 'trace.id'],
      story: 'Checkout stopped: {error.type} in {service.name}',
      valueLabels: { 'error.type': { TimeoutError: 'the payment gateway did not answer', PaymentDeclined: 'the card was declined' } },
      fieldLabels: { 'service.name': 'Service', 'trace.id': 'Trace' }
    }
  ],
  users: [
    { type: 'mixpanel.user', connection: 'demo-analytics', label: 'App events' },
    { type: 'moengage.user', connection: 'demo-engage', label: 'Campaign profile' }
  ],
  views: [
    {
      id: 'demo.onboarding',
      label: 'Onboarding',
      group: 'Growth',
      description: 'Sign-ups, the welcome push and the orders that follow, in the order a new customer meets them.',
      link: 'https://dashboards.example.com/onboarding',
      metrics: ['demo.signups', 'demo.funnel', 'demo.push', 'demo.orders'],
      logs: ['demo.backend'],
      flowMap: 'checkout',
      // A sentence template: this view tells its day as one sentence; the Checkout view has none and shows insight rows.
      summary:
        '{day}, {demo.orders} orders were placed, {demo.orders:delta} than a typical day. {demo.funnel:per100} people finished sign-up, {demo.funnel:goal}, and the top reason an order was lost is {reason} ({reason:share} of the loss).',
      funnel: {
        steps: [
          { metric: 'demo.signups', label: 'Signed up' },
          { metric: 'demo.push', label: 'Got the welcome push' },
          { metric: 'demo.orders', label: 'Placed an order' }
        ],
        reasons: [
          {
            step: 3,
            metric: 'demo.checks',
            by: 'payment.result',
            labels: { approved: 'Approved', declined: 'Card declined', timeout: 'Bank did not answer', over_limit: 'Over the card limit', blocked: 'Store blocked' },
            pass: 'approved'
          }
        ]
      },
      markers: ['demo.promo'],
      // The same people through the steps (Mixpanel's funnel), and two saved reports as they are.
      peopleFunnel: {
        connection: 'demo-analytics',
        steps: [
          { event: 'Signed Up', label: 'Signed up' },
          { event: 'Cart Opened', label: 'Opened the cart' },
          { event: 'Order Placed', label: 'Placed an order' }
        ],
        savedReports: [
          { id: '1001', label: 'Checkout conversion' },
          { id: '1002', label: 'Registration steps' }
        ]
      }
    },
    { id: 'demo.engagement', label: 'Engagement', group: 'Growth', description: 'Who comes back to the app: logins and the welcome push that brings them.', metrics: ['demo.logins', 'demo.push'] },
    { id: 'demo.campaigns', label: 'Campaigns', group: 'Growth', description: 'The weekend promotion and how many orders follow it.', metrics: ['demo.promo', 'demo.orders'], markers: ['demo.promo'] },
    {
      id: 'demo.checkout',
      label: 'Checkout',
      group: 'Payments',
      description: 'From the cart to the saved order, with the payment check in between.',
      metrics: ['demo.carts', 'demo.pay-tapped', 'demo.checks', 'demo.orders'],
      logs: ['demo.backend'],
      funnel: { steps: [{ metric: 'demo.carts', label: 'Opened the cart' }, { metric: 'demo.pay-tapped', label: 'Pay tapped' }, { metric: 'demo.checks', label: 'Payment checked' }, { metric: 'demo.orders', label: 'Order saved' }], reasons: [] }
    },
    { id: 'demo.payment-checks', label: 'Payment checks', group: 'Payments', description: 'Every payment the backend checked, by its result.', metrics: ['demo.checks'] },
    { id: 'demo.refunds-view', label: 'Refunds', group: 'Payments', description: 'Refunds issued against the orders created.', metrics: ['demo.refunds', 'demo.orders'] },
    { id: 'demo.ratios', label: 'Ratios', metrics: ['demo.push-per-order'] }
  ]
}

export const DEMO_METRICS_TEXT = JSON.stringify(DEMO_METRICS_DOCUMENT, null, 2)
