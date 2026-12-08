import { describe, expect, it } from 'vitest'
import { createChatInstructionSection } from '../src/theme/host/chat-instructions.ts'
import { normalizePrismOrganization, removePrismGroup, sanitizeChatInstructions, snapshotChatInstructions } from '../src/theme/shared/organization.ts'
import { defaultChatTools } from '../src/theme/shared/chat-tools.ts'

describe('native immutable Chat instructions', () => {
  it('migrates old projects without enabling a policy or retrofitting existing sessions', () => {
    const state = normalizePrismOrganization({ chatProjects: [{ id: 'c1', name: 'Old project', workspace: 'w1' }], chatSessions: { s1: 'c1' } })
    expect(state.chatProjects[0]!.kind).toBe('pure')
    expect(state.chatPolicy).toEqual({ pure: { instructionsEnabled: false, instructions: '', tools: defaultChatTools('pure') }, spark: { instructionsEnabled: false, instructions: '', tools: defaultChatTools('spark') } })
    expect(state.sessionInstructions).toEqual({})
  })
  it('preserves line breaks and literal variables, strips control bytes and caps at the upstream 8000 characters', () => {
    expect(sanitizeChatInstructions('Line 1\r\n\t{{model}}\u0000\u0007\rLine 2')).toBe('Line 1\n\t{{model}}\nLine 2')
    expect(sanitizeChatInstructions('x'.repeat(9000))).toHaveLength(8000)
    expect(sanitizeChatInstructions(null)).toBe('')
    const state = normalizePrismOrganization(JSON.parse('{"sessionInstructions":{"__proto__":{"instructions":"bad"},"s1":{"instructions":"ok"}}}'))
    expect(Object.keys(state.sessionInstructions)).toEqual(['s1'])
  })
  it('takes independent enabled snapshots that survive policy edits, theme switches, reload and project removal', () => {
    const state = normalizePrismOrganization({ chatProjects: [{ id: 'c1', name: 'Project', workspace: 'w1' }],
      chatPolicy: { pure: { instructionsEnabled: true, instructions: 'Keep {{model}} literal.' }, spark: { instructionsEnabled: true, instructions: 'Plan the task.' } },
    })
    state.sessionInstructions.s1 = snapshotChatInstructions(state, 'pure')
    state.sessionInstructions.s2 = snapshotChatInstructions(state, 'spark')
    state.chatSessions.s1 = 'c1'
    state.chatPolicy.pure.instructions = 'New instruction.'
    state.chatPolicy.spark.instructionsEnabled = false
    state.sessionInstructions.s3 = snapshotChatInstructions(state, 'spark')
    const restored = removePrismGroup(normalizePrismOrganization(JSON.stringify(state)), 'chatProject', 'c1')
    let serialized = JSON.stringify(restored)
    const section = createChatInstructionSection(() => serialized)
    const prompt = (id: string) => section.text({ agent: { session: { id } } })
    expect(section.interpolate).toBe(false)
    expect(prompt('s1')).toBe('Keep {{model}} literal.')
    expect(prompt('s2')).toBe('Plan the task.')
    expect(prompt('s3')).toBe('')
    expect(prompt('unrelated-code-session')).toBe('')
    expect(section.text({})).toBe('')
    serialized = JSON.stringify({ ...restored, mode: 'code', chatPolicy: { pure: { instructionsEnabled: false, instructions: 'Changed again' } } })
    expect(prompt('s1')).toBe('Keep {{model}} literal.')
    expect(prompt('s2')).toBe('Plan the task.')
  })
})
