/**
 * Pure DOM probe for the active Harness conversation.
 *
 * It reports whether a visible active conversation contains assistant/process
 * activity but no expandable thought body. It never mutates the DOM, makes
 * network requests, or changes translation routing.
 */

/** Active Harness conversation pane. */
export const ACTIVE_CONVERSATION_SELECTOR = '[data-conversation-content][data-content-phase="active"]'

/** Harness response and process markers that prove conversation activity. */
export const CONVERSATION_ACTIVITY_SELECTOR = [
  '[data-assistant-markdown]',
  '[data-chat-group-part="response"]',
  '[data-chat-group-part="process"]',
  '[data-chat-flow-kind^="assistant"]',
  '[data-chat-flow-kind="turn-process"]',
  '[data-turn-process]',
  '[data-step-process-body]',
].join(', ')

/** Mirrors `THOUGHT_SELECTOR` in `thought-translator.ts`. */
export const THOUGHT_BODY_SELECTOR = '[data-variant="think"], [data-testid="reasoning-row"], [data-reasoning-content]'

export interface ThoughtConversationProbeState {
  hasActiveConversation: boolean
  hasActivity: boolean
  hasThoughtBody: boolean
  noThoughtBody: boolean
}

function isVisibleConversationNode(element: Element): boolean {
  for (let node: Element | null = element; node !== null; node = node.parentElement) {
    if (node.hasAttribute('hidden') || node.hasAttribute('inert')) return false
    const ariaHidden = node.getAttribute('aria-hidden')
    if (ariaHidden !== null && ariaHidden.trim().toLowerCase() === 'true') return false
    const phase = node.getAttribute('data-content-phase')
    if (phase !== null && phase !== 'active') return false
    const style = (node as HTMLElement).style
    if (style !== undefined && (style.display === 'none' || style.visibility === 'hidden')) return false
  }
  return true
}

/** Probe the visible active Harness conversation for activity and thought bodies. */
export function probeThoughtConversation(
  doc: Pick<Document, 'querySelectorAll'> | null | undefined,
): ThoughtConversationProbeState {
  if (doc === null || doc === undefined || typeof doc.querySelectorAll !== 'function') {
    return { hasActiveConversation: false, hasActivity: false, hasThoughtBody: false, noThoughtBody: false }
  }

  const conversations = Array.from(doc.querySelectorAll<HTMLElement>(ACTIVE_CONVERSATION_SELECTOR))
    .filter(isVisibleConversationNode)
  if (conversations.length === 0) {
    return { hasActiveConversation: false, hasActivity: false, hasThoughtBody: false, noThoughtBody: false }
  }

  let hasActivity = false
  let hasThoughtBody = false
  for (const conversation of conversations) {
    if (!hasActivity) {
      hasActivity = Array.from(conversation.querySelectorAll<HTMLElement>(CONVERSATION_ACTIVITY_SELECTOR))
        .some(isVisibleConversationNode)
    }
    if (!hasThoughtBody) {
      hasThoughtBody = Array.from(conversation.querySelectorAll<HTMLElement>(THOUGHT_BODY_SELECTOR))
        .some(isVisibleConversationNode)
    }
    if (hasActivity && hasThoughtBody) break
  }

  return {
    hasActiveConversation: true,
    hasActivity,
    hasThoughtBody,
    noThoughtBody: hasActivity && !hasThoughtBody,
  }
}
