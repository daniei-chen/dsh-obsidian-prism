// @vitest-environment jsdom
// SPDX-License-Identifier: GPL-3.0-only
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ComposerDraftsController } from '../src/theme/client/runtime/composer-drafts.ts'

let controller: ComposerDraftsController
beforeEach(() => {
  vi.useFakeTimers()
  vi.spyOn(document, 'hidden', 'get').mockReturnValue(false)
})
afterEach(() => {
  controller.destroy()
  document.body.replaceChildren()
  vi.restoreAllMocks()
  vi.useRealTimers()
})

function fixture(initial = '\u200bx') {
  document.body.innerHTML = `<section data-conversation-content data-conversation-session="one" data-content-phase="active">
    <div data-composer-card><div data-composer-input data-phase="plain" contenteditable="true" role="textbox" tabindex="0"></div></div>
    </section><textarea></textarea>`
  const editor = document.querySelector<HTMLElement>('[data-composer-input]')!
  const root = editor.closest('section')!
  editor.textContent = initial
  editor.focus()
  const actions = { insertText: vi.fn(() => true), setDraft: vi.fn(), submit: vi.fn() }
  const state = {
    sessionId: 'one', inputActions: actions,
    input: { draft: initial, draftRev: 42, phase: 'plain', attachmentIds: [] as string[], occurrences: [] as object[] },
  }
  const read = vi.fn((): typeof state | undefined => state)
  controller = new ComposerDraftsController(document, read)
  controller.setEnabled(true)
  return {
    editor, root, state, actions, read,
    key: (key = 'Backspace', init: KeyboardEventInit = {}) => editor.dispatchEvent(new KeyboardEvent('keydown', { key, ...init })),
    before: (inputType: string, isComposing = false) => editor.dispatchEvent(new InputEvent('beforeinput', { inputType, isComposing })),
    commit(text = '\u200b') {
      state.input = { ...state.input, draft: text, draftRev: state.input.draftRev + 1 }
      editor.textContent = text
      editor.dispatchEvent(new InputEvent('input', { bubbles: true }))
    },
  }
}

describe('finishing a deletion in the native semantic draft', () => {
  it.each(['\u200b', '\u200c', '\u200d', '\u2060', '\ufeff', '\u0000', ' \n\u200b\t\u2060 '])(
    'clears an invisible remainder %j once, with the committed revision and no DOM replacement', remainder => {
      const f = fixture(remainder + '文')
      f.root.dataset.contentPhase = 'hero'
      f.key()
      f.before('deleteContentBackward')
      f.commit(remainder)
      const node = f.editor.firstChild
      vi.runAllTimers()
      expect(f.actions.insertText).toHaveBeenCalledExactlyOnceWith('', { start: 0, end: remainder.length, draftRev: 43 })
      expect(f.editor.firstChild).toBe(node)
      expect(document.activeElement).toBe(f.editor)
      expect(f.actions.setDraft).not.toHaveBeenCalled()
      expect(f.actions.submit).not.toHaveBeenCalled()
    })

  it.each(['Delete', 'cut', 'deleteByCut', 'deleteWordBackward'])('handles %s without a second input gesture', gesture => {
    const f = fixture('word\u200b')
    if (gesture === 'Delete') f.key(gesture)
    else if (gesture === 'cut') f.editor.dispatchEvent(new Event(gesture))
    else f.before(gesture)
    f.commit()
    vi.runAllTimers()
    expect(f.actions.insertText).toHaveBeenCalledExactlyOnceWith('', { start: 0, end: 1, draftRev: 43 })
  })

  it.each(['', '   ', '\n\t', '👩‍💻', 'می‌روم', '\u200b\n正文', 'a'.repeat(32769) + '\u2060'])(
    'leaves actual emptiness, whitespace and visible text intact (case %#)', remainder => {
      const f = fixture(remainder + '\u200bx')
      f.key()
      f.commit(remainder)
      vi.runAllTimers()
      expect(f.actions.insertText).not.toHaveBeenCalled()
    })

  it('ignores hydration, typing, undo, redo, IME and submit events even if the native value changes', () => {
    const f = fixture()
    for (const event of [() => {}, () => f.key('Enter'), () => f.key('Backspace', { isComposing: true }),
      () => f.key('Delete', { keyCode: 229 }), () => f.before('deleteContentBackward', true),
      () => f.before('insertText'), () => f.before('historyUndo'), () => f.before('historyRedo')]) {
      f.commit('\u200bx')
      event()
      f.commit()
      vi.runAllTimers()
    }
    expect(f.actions.insertText).not.toHaveBeenCalled()
  })

  it.each(['claimed', 'submitting', 'sending', 'adjudicating', 'occurrence', 'attachment', 'quote', 'composition'])(
    'preserves protected content and phases before and after the edit (%s)', protection => {
      const f = fixture()
      function protect() {
        if (protection === 'occurrence') f.state.input.occurrences = [{}]
        else if (protection === 'attachment') f.state.input.attachmentIds = ['image']
        else if (protection === 'quote') f.editor.appendChild(document.createElement('span')).dataset.composerQuote = ''
        else if (protection === 'composition') f.editor.dataset.composerComposing = ''
        else f.state.input.phase = protection
      }
      const plain = { ...f.state.input }
      protect()
      f.key()
      f.state.input = { ...plain }
      delete f.editor.dataset.composerComposing
      f.commit()
      vi.runAllTimers()
      f.commit('\u200bx')
      f.key()
      f.commit()
      protect()
      vi.runAllTimers()
      expect(f.actions.insertText).not.toHaveBeenCalled()
    })

  it.each(['sidebar', 'dialog', 'hidden', 'disabled', 'settling', 'wrong session'])(
    'does not acquire a deletion from a %s composer', scope => {
      const f = fixture()
      if (scope === 'sidebar') f.root.dataset.sidebarChat = ''
      if (scope === 'dialog') f.root.setAttribute('role', 'dialog')
      if (scope === 'hidden') f.root.hidden = true
      if (scope === 'disabled') f.editor.setAttribute('contenteditable', 'false')
      if (scope === 'settling') f.root.dataset.contentPhase = 'settling'
      if (scope === 'wrong session') f.root.dataset.conversationSession = 'two'
      f.key()
      f.commit()
      vi.runAllTimers()
      expect(f.actions.insertText).not.toHaveBeenCalled()
    })

  it.each(['session', 'shell', 'route', 'unmounted', 'unpublished', 'newer edit', 'no commit', 'new text', 'composition', 'focus'])(
    'drops pending edits on %s', change => {
      const f = fixture()
      f.key()
      f.commit()
      switch (change) {
        case 'session': f.root.dataset.conversationSession = f.state.sessionId = 'two'; break
        case 'shell': f.state.inputActions = { ...f.actions }; break
        case 'route': f.root.dataset.conversationSession = 'two'; break
        case 'unmounted': f.editor.remove(); break
        case 'unpublished': f.read.mockReturnValue(undefined); break
        case 'newer edit': f.commit('\u2060'); break
        case 'no commit': f.state.input.draftRev--; break
        case 'new text': f.editor.textContent = '还在输入'; break
        case 'composition': f.editor.dispatchEvent(new CompositionEvent('compositionstart')); break
        case 'focus': document.querySelector('textarea')!.focus(); break
      }
      vi.runAllTimers()
      expect(f.actions.insertText).not.toHaveBeenCalled()
    })

  it('accepts a native revision refusal without a blind overwrite or retry', () => {
    const f = fixture()
    f.actions.insertText.mockReturnValue(false)
    f.key()
    f.commit()
    vi.runAllTimers()
    expect(f.actions.insertText).toHaveBeenCalledTimes(1)
    expect(f.actions.setDraft).not.toHaveBeenCalled()
    expect(f.editor.textContent).toBe('\u200b')
  })

  it('leaves older input faces with no revision or span action to native persistence', () => {
    const f = fixture()
    Reflect.deleteProperty(f.state.input, 'draftRev')
    f.key()
    f.state.input.draftRev = 42
    f.commit()
    vi.runAllTimers()
    expect(f.actions.insertText).not.toHaveBeenCalled()
    f.commit('\u200bx')
    Reflect.deleteProperty(f.actions, 'insertText')
    f.key()
    f.commit()
    vi.runAllTimers()
    expect(f.actions.setDraft).not.toHaveBeenCalled()
  })

  it('cancels pending cleanup across disable, re-enable and permanent teardown', () => {
    const f = fixture()
    f.key()
    f.commit()
    controller.setEnabled(false)
    controller.setEnabled(true)
    vi.runAllTimers()
    f.commit('\u200bx')
    f.key()
    f.commit()
    controller.destroy()
    controller.setEnabled(true)
    f.read.mockClear()
    f.key()
    vi.runAllTimers()
    expect(f.read).not.toHaveBeenCalled()
    expect(f.actions.insertText).not.toHaveBeenCalled()
  })
})
