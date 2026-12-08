import { describe, expect, it } from 'vitest'
import { movePrismChatSession, normalizePrismOrganization, removePrismGroup } from '../src/theme/shared/organization.ts'

describe('native project partitions and separate Chat state', () => {
  it('normalizes bounded upstream-compatible partitions without prototype keys or orphan assignments', () => {
    const state = normalizePrismOrganization(JSON.stringify({ partitions: [{ id: 'a', name: 'Work' }, { id: 'a', name: 'Duplicate' }],
      projectToPartition: { project1: 'a', orphan: 'missing', ['__proto__']: 'a' }, expandedProjects: { project1: false },
      chatProjects: [{ id: 'chat1', name: 'Read', workspace: 'w1', permission: 'danger-full-access' }], chatSessions: { s1: 'chat1', s2: 'missing' },
    }))
    expect(state.partitions).toHaveLength(1)
    expect(Object.keys(state.projectToPartition)).toEqual(['project1'])
    expect(state.expandedProjects.project1).toBe(false)
    expect(state.chatProjects[0].permission).toBe('read-only')
    expect(state.chatSessions).toEqual({ s1: 'chat1' })
  })
  it('removes only grouping metadata and preserves project/session identities on folder removal', () => {
    const state = normalizePrismOrganization({ partitions: [{ id: 'a', name: 'A' }], projectToPartition: { p1: 'a' },
      folders: [{ id: 'folder1', name: 'F' }], chatProjects: [{ id: 'c1', name: 'C', workspace: 'w1', folder: 'folder1' }],
      chatSessions: { s1: 'c1' }, selectedChatProject: 'c1',
    })
    const noFolder = removePrismGroup(state, 'folder', 'folder1')
    expect(noFolder.chatProjects[0]).toMatchObject({ id: 'c1', workspace: 'w1', folder: '' })
    expect(noFolder.chatSessions.s1).toBe('c1')
    const noPartition = removePrismGroup(noFolder, 'partition', 'a')
    expect(noPartition.projectToPartition).toEqual({})
    const noChat = removePrismGroup(noPartition, 'chatProject', 'c1')
    expect(noChat.chatSessions).toEqual({})
    expect(noChat.selectedChatProject).toBe('')
    expect(state.chatSessions.s1).toBe('c1')
  })
  it('moves an existing Chat session while preserving its frozen instruction and permission snapshot', () => {
    const state = normalizePrismOrganization({
      chatProjects: [
        { id: 'first', name: 'First', workspace: 'w1', folder: '', permission: 'read-only', kind: 'pure' },
        { id: 'second', name: 'Second', workspace: 'w1', folder: '', permission: 'workspace-write', kind: 'spark' },
      ],
      chatSessions: { session1: 'first' },
      sessionInstructions: { session1: { mode: 'pure', instructions: 'frozen', permissions: { sandbox: 'read-only', initialized: true } } },
    })
    const moved = movePrismChatSession(state, 'session1', 'second')
    expect(moved.chatSessions.session1).toBe('second')
    expect(moved.sessionInstructions.session1).toEqual(state.sessionInstructions.session1)
    expect(movePrismChatSession(state, 'missing', 'second').chatSessions).toEqual({ session1: 'first' })
    expect(movePrismChatSession(state, 'session1', 'missing').chatSessions).toEqual({ session1: 'first' })
    expect(movePrismChatSession(state, 'session1', '').chatSessions).toEqual({})
  })
})
