/** Distinguish rendered prose from route, composer and native control changes. */
export const NATIVE_ASSISTANT_PROSE = '[data-chat-group-part="response"] [data-streaming]'
const PROSE = `[data-assistant-markdown], [data-user-bubble], [data-message-bubble], [data-testid="commentable-content"], .md-code-block, ${NATIVE_ASSISTANT_PROSE}`
const CONTROLS = '[data-composer-card], [data-composer-stack], [role="menu"], [role="dialog"], [data-turn-process], [data-chat-running], [data-turn-tail]'

export function mutationElement(record: MutationRecord): Element | null {
  return record.target.nodeType === 1 ? record.target as Element : record.target.parentElement
}

/**
 * Whether a child-list mutation belongs only to rendered conversation content.
 * Route and composer mounts remain observable; streamed message descendants do not
 * cause unrelated document-wide controllers to rescan the entire application.
 * @param record - Native observer record.
 * @returns `true` for transcript-only child-list changes.
 */
export function isTranscriptBodyChurn(record: MutationRecord): boolean {
  if (record.type !== 'childList') return false
  const target = mutationElement(record)
  // Match known message bodies, not the entire conversation: new route wrappers,
  // approval cards, toolbars and composer mounts must still reach the adapters.
  return target !== null && target.closest(PROSE) !== null && target.closest(CONTROLS) === null
}

/** Lexical drafts retain native input ownership; chrome does not need a full scan per keystroke. */
export function isEditorTextChurn(record: MutationRecord): boolean {
  if (record.type !== 'childList' && record.type !== 'characterData') return false
  return mutationElement(record)?.closest('[data-composer-input], textarea, [contenteditable="true"]') != null
}

const EDITOR_ROOT = '[data-composer-input], [data-lexical-editor="true"], [contenteditable="true"], textarea, input'
const EDITOR_CONTROL = 'button, [role="button"], [contenteditable="false"], style, iframe, img'

/** Ordinary editor edits can be omitted by chrome observers while embedded controls remain observable. */
export function isEditorChildListChurn(record: MutationRecord): boolean {
  if (record.type !== 'childList') return false
  const boundary = mutationElement(record)?.closest(`${EDITOR_ROOT}, ${EDITOR_CONTROL}`)
  if (!boundary?.matches(EDITOR_ROOT) || boundary.matches(EDITOR_CONTROL)) return false
  for (const nodes of [record.addedNodes, record.removedNodes]) {
    for (const node of nodes) {
      if (node.nodeType !== 1) continue
      const element = node as Element
      if (element.matches(`${EDITOR_CONTROL}, [data-testid]`) || element.querySelector(EDITOR_CONTROL)) return false
    }
  }
  return true
}

/** User turns still need send choreography; incremental assistant output does not. */
export function isAssistantTranscriptChurn(record: MutationRecord): boolean {
  if (isEditorTextChurn(record)) return true
  if (!isTranscriptBodyChurn(record)) return false
  const userTurn = '[data-user-message], [data-chat-flow-kind="user"]'
  const target = record.target.nodeType === 1
    ? record.target as Element
    : record.target.parentElement
  if (target?.closest(userTurn) !== null) return false
  return ![...record.addedNodes, ...record.removedNodes].some(node =>
    node.nodeType === 1 && (node as Element).matches(userTurn))
}

/** Transcript text belongs to the model/user, never to host chrome localization. */
export function isTranscriptTextChurn(record: MutationRecord): boolean {
  if (record.type === 'characterData') {
    const parent = mutationElement(record)
    return parent !== null && parent.closest(PROSE) !== null && parent.closest(CONTROLS) === null
  }
  return isTranscriptBodyChurn(record)
}
