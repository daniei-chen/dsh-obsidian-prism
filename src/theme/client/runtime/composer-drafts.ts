// SPDX-License-Identifier: GPL-3.0-only
// Empty-draft behavior adapted from RMvdesi's Obsidian Prism Ch25.

/** Subset published by NativeDraftPublisher. Older action faces can lack span editing. */
interface DraftContext {
  sessionId: string
  input: {
    draft: string
    draftRev?: number
    phase: string
    attachmentIds: readonly unknown[]
    occurrences: readonly unknown[]
  }
  inputActions: {
    setDraft(text: string): void
    insertText?(text: string, span: { start: number; end: number; draftRev: number }): boolean
  }
}

const INVISIBLE = /[\u0000\u200B-\u200D\u2060\uFEFF]/u
const VISIBLE = /[^\s\u0000\u200B-\u200D\u2060\uFEFF]/u
const DELETION = /^delete(?:ByCut|Content|EntireSoftLine|(?:Content|Word|SoftLine|HardLine)(?:Backward|Forward))$/u
const EXCLUDED = [
  '[hidden]', '[inert]', '[aria-hidden="true"]', '[aria-disabled="true"]', '[aria-readonly="true"]',
  'aside', '[data-sidebar-chat]', '[data-resource-pane]', '[data-side-panel-focus-scope="true"]',
  '[role="dialog"]', '[aria-modal="true"]', '[data-composer-overlay]', '[data-composer-composing]',
  '[data-testid="side-question-panel"]', '[data-testid="subagent-tab-conversation"]', '[data-ag-owned="1"]',
].join(',')

function editable(editor: Element, state: DraftContext): boolean {
  const { sessionId, input } = state
  const content = editor.closest('[data-conversation-content]')
  return Boolean(!editor.ownerDocument.hidden && sessionId && content?.getAttribute('data-conversation-session') === sessionId
    && content.matches('[data-content-phase="active"], [data-content-phase="hero"]')
    && editor.matches('[data-composer-card] [data-composer-input][contenteditable="true"][data-phase="plain"]')
    && !editor.closest(EXCLUDED) && !editor.querySelector('[data-composer-quote], [data-composer-chip], [data-composer-command], [data-lexical-decorator]')
    && input.phase === 'plain' && input.attachmentIds.length === 0 && input.occurrences.length === 0)
}

/**
 * A zero-width remainder hides the placeholder and can keep Send enabled. Only
 * finish a user's deletion. Harness owns persistence, undo and submission.
 */
export class ComposerDraftsController {
  private enabled = false
  private destroyed = false
  private pending?: ReturnType<typeof setTimeout>

  constructor(private readonly doc: Document, private readonly read: () => DraftContext | undefined) {}

  setEnabled(enabled: boolean): void {
    if (this.destroyed || this.enabled === enabled) return
    this.enabled = enabled
    this.cancel()
    for (const type of ['keydown', 'beforeinput', 'cut', 'compositionstart', 'blur']) {
      if (enabled) this.doc.addEventListener(type, this.onEdit, true)
      else this.doc.removeEventListener(type, this.onEdit, true)
    }
  }

  destroy(): void {
    this.setEnabled(false)
    this.destroyed = true
  }

  private cancel(): void {
    if (this.pending !== undefined) clearTimeout(this.pending)
    this.pending = undefined
  }

  private readonly onEdit = (event: Event): void => {
    this.cancel()
    if (event.type === 'keydown') {
      const key = event as KeyboardEvent
      if (key.isComposing || key.keyCode === 229 || (key.key !== 'Backspace' && key.key !== 'Delete')) return
    } else if (event.type === 'beforeinput') {
      const edit = event as InputEvent
      if (edit.isComposing || !DELETION.test(edit.inputType)) return
    } else if (event.type !== 'cut') return

    const editor = this.doc.activeElement
    if (!editor || editor !== event.target || !editor.hasAttribute('data-composer-input')) return
    const state = this.read()
    const rev = state?.input.draftRev
    if (!state || rev === undefined || !Number.isSafeInteger(rev) || typeof state.inputActions.insertText !== 'function'
      || !INVISIBLE.test(state.input.draft) || !VISIBLE.test(state.input.draft)
      || !editable(editor, state)) return
    const { sessionId, inputActions } = state
    const length = state.input.draft.length
    // Lexical may commit during the key command or the default beforeinput action.
    // Let its update and React's layout publisher finish before reading the result.
    this.pending = setTimeout(() => {
      this.pending = undefined
      const next = this.read()
      if (!next || next.sessionId !== sessionId || next.inputActions !== inputActions
        || next.input.draftRev !== rev + 1 || this.doc.activeElement !== editor || !editor.isConnected
        || !editable(editor, next)) return
      const { draft, draftRev } = next.input
      // Preserve deliberate indentation, multiline drafts and joiners in visible text.
      if (draft.length >= length || !INVISIBLE.test(draft) || VISIBLE.test(draft) || VISIBLE.test(editor.textContent)) return
      // No chips: clipboard and detect coordinates agree. The native action rejects a
      // later revision or a frozen editor. A refusal must never fall back to setDraft.
      inputActions.insertText?.('', { start: 0, end: draft.length, draftRev })
    }, 0)
  }
}
