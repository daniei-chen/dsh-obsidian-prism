// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { isAssistantTranscriptChurn, isTranscriptBodyChurn, isTranscriptTextChurn } from '../src/theme/client/runtime/mutation-scope.ts'

afterEach(() => {
  document.body.replaceChildren()
  vi.restoreAllMocks()
})

describe('conversation mutation scope', () => {
  it('recognizes the shipped native renderer without suppressing native approvals or toolbars', async () => {
    document.body.innerHTML = '<main data-conversation-content><div data-chat-group-part="response"><div data-slot="conversation.chat.node"><div data-streaming="true"><p>before</p></div></div><div data-turn-tail></div></div><div data-approval-key="native"></div></main>'
    const paragraph = document.querySelector('p')!
    const records: MutationRecord[] = []
    const observer = new MutationObserver(batch => records.push(...batch))
    observer.observe(document.body, { childList: true, subtree: true, characterData: true })
    paragraph.firstChild!.textContent = 'streamed native text'
    paragraph.append(document.createTextNode(' more'))
    document.querySelector('[data-turn-tail]')!.append(document.createElement('button'))
    document.querySelector('[data-approval-key]')!.append(document.createElement('button'))
    await Promise.resolve()
    observer.disconnect()
    expect(records.map(isTranscriptTextChurn)).toEqual([true, true, false, false])
    expect(records.map(isTranscriptBodyChurn)).toEqual([false, true, false, false])
  })

  it('classifies streamed assistant chunks without discarding user-send or composer changes', async () => {
    document.body.innerHTML = '<main data-conversation-content><div data-assistant-markdown></div><div data-composer-card></div></main>'
    const transcript = document.querySelector('[data-assistant-markdown]')!
    const composer = document.querySelector('[data-composer-card]')!
    const records: MutationRecord[] = []
    const observer = new MutationObserver(batch => records.push(...batch))
    observer.observe(document.body, { childList: true, subtree: true, characterData: true })

    const reply = document.createElement('span')
    reply.textContent = 'streamed reply'
    transcript.append(reply)
    const userTurn = document.createElement('div')
    userTurn.setAttribute('data-user-message', '')
    transcript.append(userTurn)
    const attachment = document.createElement('span')
    composer.append(attachment)
    await Promise.resolve()
    observer.disconnect()

    expect(records).toHaveLength(3)
    expect(isTranscriptBodyChurn(records[0]!)).toBe(true)
    expect(isAssistantTranscriptChurn(records[0]!)).toBe(true)
    expect(isTranscriptTextChurn(records[0]!)).toBe(true)
    expect(isAssistantTranscriptChurn(records[1]!)).toBe(false)
    expect(isTranscriptBodyChurn(records[2]!)).toBe(false)
    expect(isTranscriptTextChurn(records[2]!)).toBe(false)
  })

  it('does not suppress nested route/composer mounts or user-authored draft text', async () => {
    document.body.innerHTML = '<main data-conversation-content><div data-composer-card><div contenteditable="true"></div></div></main>'
    const conversation = document.querySelector('[data-conversation-content]')!
    const composer = document.querySelector('[contenteditable]')!
    const draft = document.createTextNode('draft')
    composer.append(draft)
    const records: MutationRecord[] = []
    const observer = new MutationObserver(batch => records.push(...batch))
    observer.observe(document.body, { childList: true, subtree: true, characterData: true })

    const nextRoute = document.createElement('section')
    nextRoute.innerHTML = '<section data-conversation-content><div data-composer-card></div></section>'
    conversation.append(nextRoute)
    draft.data = 'edited draft'
    await Promise.resolve()
    observer.disconnect()

    expect(records.every(record => !isTranscriptBodyChurn(record))).toBe(true)
    const draftMutation = records.find(record => record.type === 'characterData')
    expect(draftMutation).toBeDefined()
    expect(isTranscriptTextChurn(draftMutation!)).toBe(false)
  })
})
