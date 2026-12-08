/** Native system-prompt section for immutable, profile-owned Chat session snapshots. */
import { normalizePrismOrganization } from '../shared/organization.ts'

/** Parse at most once per configuration change; never interpolate user instruction text. */
export function createChatInstructionSection(read: () => string) {
  let previous: string | undefined
  let organization = normalizePrismOrganization({})
  return {
    name: 'prism:chat-session-instructions', order: 10300, interpolate: false,
    text(context: { agent?: { session?: { id: string } } }): string {
      const serialized = read()
      if (serialized !== previous) { organization = normalizePrismOrganization(serialized); previous = serialized }
      const id = context.agent?.session?.id
      return id ? organization.sessionInstructions[id]?.instructions ?? '' : ''
    },
  }
}
