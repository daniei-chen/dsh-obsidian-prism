// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { applyDraftToComposer, findComposerInput } from '../src/theme/client/runtime/prism-api.ts'

/**
 * Composer draft application across both host element kinds.
 *
 * DeepSeek Harness renders the composer as a contenteditable `div[role="textbox"]`;
 * earlier hosts render a `<textarea>`. These cases pin the element lookup order and the
 * two write paths without booting the plugin, so no unrelated controller observes them.
 */
describe('composer draft application', () => {
  afterEach(() => {
    document.body.innerHTML = ''
    Object.defineProperty(document, 'execCommand', { configurable: true, writable: true, value: undefined })
  })

  it('prefers a textarea when the host renders one', () => {
    const card = document.createElement('div')
    card.setAttribute('data-composer-card', '')
    const textarea = document.createElement('textarea')
    card.appendChild(textarea)
    document.body.appendChild(card)

    expect(findComposerInput(document)).toBe(textarea)
    expect(applyDraftToComposer('hello', document, true)).toBe(true)
    expect(textarea.value).toBe('hello')
    expect(document.activeElement).toBe(textarea)
  })

  it('writes into a contenteditable composer when no textarea exists', () => {
    const card = document.createElement('div')
    card.setAttribute('data-composer-card', '')
    const editable = document.createElement('div')
    editable.setAttribute('contenteditable', 'true')
    editable.setAttribute('role', 'textbox')
    card.appendChild(editable)
    document.body.appendChild(card)

    expect(findComposerInput(document)).toBe(editable)
    expect(applyDraftToComposer('draft text', document, true)).toBe(true)
    expect(editable.textContent).toBe('draft text')
  })

  it('keeps the native composer ahead of an open configuration textarea when applying a draft', () => {
    document.body.innerHTML = '<div role="dialog"><textarea>Keep my JSON draft</textarea></div><div data-composer-card><div contenteditable="true" role="textbox"></div></div>'
    const config = document.querySelector('textarea')!
    const editor = document.querySelector<HTMLElement>('[data-composer-card] [contenteditable]')!
    expect(findComposerInput(document)).toBe(editor)
    expect(applyDraftToComposer('Native conversation draft', document, true)).toBe(true)
    expect(editor.textContent).toBe('Native conversation draft')
    expect(config.value).toBe('Keep my JSON draft')
    expect(document.activeElement).toBe(editor)
  })

  it('leaves the host framework to commit when insertText is accepted', () => {
    const card = document.createElement('div')
    card.setAttribute('data-composer-card', '')
    const editable = document.createElement('div')
    editable.setAttribute('contenteditable', 'true')
    card.appendChild(editable)
    document.body.appendChild(card)

    Object.defineProperty(document, 'execCommand', { configurable: true, writable: true, value: () => true })

    expect(applyDraftToComposer('via exec', document, false)).toBe(true)
    // The accepted edit commits asynchronously, so Prism must not overwrite the DOM itself.
    expect(editable.textContent).toBe('')
  })

  it('leaves a matching draft untouched', () => {
    const card = document.createElement('div')
    card.setAttribute('data-composer-card', '')
    const editable = document.createElement('div')
    editable.setAttribute('contenteditable', 'true')
    editable.textContent = 'same'
    card.appendChild(editable)
    document.body.appendChild(card)

    const events: string[] = []
    editable.addEventListener('input', () => { events.push('input') })

    expect(applyDraftToComposer('same', document, false)).toBe(true)
    expect(editable.textContent).toBe('same')
    expect(events).toEqual([])
  })

  it('falls back to a detached role=textbox and reports a missing composer', () => {
    expect(findComposerInput(document)).toBeNull()
    expect(applyDraftToComposer('nowhere', document, false)).toBe(false)

    // Outside a composer card only the contenteditable role combination is accepted.
    const loose = document.createElement('div')
    loose.setAttribute('role', 'textbox')
    loose.setAttribute('contenteditable', 'true')
    document.body.appendChild(loose)

    expect(findComposerInput(document)).toBe(loose)
  })

  it('ignores editable regions that are not the conversation composer', () => {
    const unrelated = document.createElement('div')
    unrelated.setAttribute('contenteditable', 'true')
    document.body.appendChild(unrelated)

    expect(findComposerInput(document)).toBeNull()
  })
})
