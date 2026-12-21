import { PROMPT_NOT_RECEIVED } from '@workhub/core'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { PROMPT_WITHDRAWN } from '../src/shared/api'
import { promptNeverSent } from '../src/web/prompt-failure'
import { ComposerButtons } from '../src/web/screens/session/ComposerButtons'

const render = (props: Partial<Parameters<typeof ComposerButtons>[0]>) =>
  renderToStaticMarkup(createElement(ComposerButtons, { busy: false, hasText: false, canSend: true, onStop: () => {}, ...props }))

describe("the phone's prompt box buttons", () => {
  it('offer Send beside Stop while the agent works and there is text', () => {
    const html = render({ busy: true, hasText: true })
    expect(html).toContain('aria-label="Stop"')
    expect(html).toMatch(/type="submit" aria-label="Send" class/)
  })

  it('show only Stop while the agent works and the box is empty', () => {
    const html = render({ busy: true })
    expect(html).toContain('aria-label="Stop"')
    expect(html).not.toContain('aria-label="Send"')
  })

  it('show only Send when the agent is idle, off without text or a connection', () => {
    expect(render({ hasText: true })).not.toContain('aria-label="Stop"')
    expect(render({})).toContain('disabled=""')
    expect(render({ hasText: true, canSend: false })).toContain('disabled=""')
  })
})

describe('promptNeverSent', () => {
  it('is true when the message never left the phone or the agent never took it', () => {
    for (const message of ['offline', 'revoked', 'too large to send to the desktop', `${PROMPT_NOT_RECEIVED}: x`, `${PROMPT_WITHDRAWN}: x`])
      expect(promptNeverSent(new Error(message)), message).toBe(true)
  })

  it('is false when the connection dropped while the agent worked: it may have the message', () => {
    expect(promptNeverSent(new Error('disconnected'))).toBe(false)
  })
})
