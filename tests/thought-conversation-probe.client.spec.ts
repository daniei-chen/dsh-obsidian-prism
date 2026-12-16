// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { probeThoughtConversation } from '../src/theme/client/runtime/thought-conversation-probe.ts'

function probe(markup: string) {
  document.body.innerHTML = markup
  return probeThoughtConversation(document)
}

beforeEach(() => {
  document.body.innerHTML = ''
})

afterEach(() => {
  document.body.innerHTML = ''
})

describe('thought conversation probe', () => {
  it('returns the empty state for a missing document or no active conversation', () => {
    expect(probeThoughtConversation(undefined)).toEqual({
      hasActiveConversation: false, hasActivity: false, hasThoughtBody: false, noThoughtBody: false,
    })
    expect(probe(`
      <section data-conversation-content data-content-phase="inactive">
        <div data-assistant-markdown>History answer</div>
      </section>
    `)).toEqual({
      hasActiveConversation: false, hasActivity: false, hasThoughtBody: false, noThoughtBody: false,
    })
  })

  it('requires visible assistant or process activity before reporting a missing thought body', () => {
    expect(probe('<main data-conversation-content data-content-phase="active"></main>')).toEqual({
      hasActiveConversation: true, hasActivity: false, hasThoughtBody: false, noThoughtBody: false,
    })
    expect(probe(`
      <main data-conversation-content data-content-phase="active">
        <div data-chat-flow-kind="user"><div data-message-bubble>Question only</div></div>
      </main>
    `)).toEqual({
      hasActiveConversation: true, hasActivity: false, hasThoughtBody: false, noThoughtBody: false,
    })
  })

  it.each([
    '<div data-assistant-markdown>Answer</div>',
    '<div data-chat-group-part="response">Answer</div>',
    '<div data-chat-group-part="process">Worked</div>',
    '<div data-chat-flow-kind="assistant">Answer</div>',
    '<div data-chat-flow-kind="assistant-step">Answer</div>',
    '<div data-chat-flow-kind="turn-process"><button data-turn-process="1">Worked</button></div>',
    '<button data-turn-process="1">Worked</button>',
    '<div data-step-process-body="true">Worked</div>',
  ])('detects activity without a thought body: %s', activity => {
    expect(probe(`
      <main data-conversation-content data-content-phase="active">${activity}</main>
    `)).toEqual({
      hasActiveConversation: true, hasActivity: true, hasThoughtBody: false, noThoughtBody: true,
    })
  })

  it.each([
    '<div data-variant="think">Thought</div>',
    '<div data-testid="reasoning-row">Thought</div>',
    '<div data-reasoning-content>Thought</div>',
  ])('treats a visible thought body as expandable content: %s', thought => {
    expect(probe(`
      <main data-conversation-content data-content-phase="active">
        <div data-chat-flow-kind="assistant-step" data-chat-group-part="response">
          <div data-assistant-markdown>Answer</div>
          ${thought}
        </div>
      </main>
    `)).toEqual({
      hasActiveConversation: true, hasActivity: true, hasThoughtBody: true, noThoughtBody: false,
    })
  })

  it('ignores hidden, aria-hidden, inert, and inactive conversation regions', () => {
    expect(probe(`
      <main data-conversation-content data-content-phase="active" hidden>
        <div data-assistant-markdown>Hidden pane</div>
      </main>
    `).hasActiveConversation).toBe(false)

    expect(probe(`
      <main data-conversation-content data-content-phase="active" aria-hidden="true">
        <div data-assistant-markdown>Hidden pane</div>
      </main>
    `).hasActiveConversation).toBe(false)

    expect(probe(`
      <section inert>
        <main data-conversation-content data-content-phase="active">
          <div data-assistant-markdown>Inert pane</div>
        </main>
      </section>
    `).hasActiveConversation).toBe(false)

    expect(probe(`
      <main data-conversation-content data-content-phase="active">
        <div data-content-phase="inactive">
          <div data-assistant-markdown>Nested inactive content</div>
        </div>
        <div style="display: none" data-turn-process="1">Hidden process</div>
      </main>
    `)).toEqual({
      hasActiveConversation: true, hasActivity: false, hasThoughtBody: false, noThoughtBody: false,
    })
  })

  it('does not count hidden activity or a hidden thought body', () => {
    expect(probe(`
      <main data-conversation-content data-content-phase="active">
        <div data-chat-group-part="response">
          <div data-assistant-markdown>Visible answer</div>
          <div hidden data-reasoning-content>Hidden thought</div>
          <div aria-hidden="true" data-variant="think">Hidden thought</div>
        </div>
      </main>
    `)).toEqual({
      hasActiveConversation: true, hasActivity: true, hasThoughtBody: false, noThoughtBody: true,
    })

    expect(probe(`
      <main data-conversation-content data-content-phase="active">
        <div hidden data-assistant-markdown>Hidden answer</div>
        <div aria-hidden="true" data-turn-process="1">Hidden process</div>
      </main>
    `)).toEqual({
      hasActiveConversation: true, hasActivity: false, hasThoughtBody: false, noThoughtBody: false,
    })
  })
})
