import { describe, expect, it } from 'vitest'
import { activePartitionParents, comparePartitionRows, editPrismPartition, partitionMembership, partitionPage, partitionRelativeTime, movePrismChatSession, normalizePrismOrganization, removePrismGroup } from '../src/theme/shared/organization.ts'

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

describe('native project partition mutations', () => {
  const workspaces = [{ workspaceId: 'first' }]
  it('uses one normalized revision for create and assign and rejects stale or duplicate edits without partial writes', () => {
    const state = normalizePrismOrganization({ partitions: [{ id: 'p', name: 'Paper', collapsed: true }], expandedProjects: { first: false } })
    expect(editPrismPartition(state, { kind: 'save', name: ' paper ', workspace: 'first' }, workspaces)).toBe('organizationDuplicate')
    expect(editPrismPartition(state, { kind: 'save', name: 'Code', workspace: 'deleted' }, workspaces)).toBe('organizationWorkspaceMissing')
    expect(state.partitions).toHaveLength(1)
    expect(editPrismPartition(state, { kind: 'save', id: 'p', name: ' PAPER ' }, workspaces)).toBeUndefined()
    expect(state.partitions[0]?.name).toBe('PAPER')
    expect(editPrismPartition(state, { kind: 'save', name: 'Code', workspace: 'first' }, workspaces)).toBeUndefined()
    const code = state.partitions[1]!.id
    expect(state.projectToPartition.first).toBe(code)
    expect(editPrismPartition(state, { kind: 'assign', workspace: 'first', id: 'deleted' }, workspaces)).toBe('organizationStale')
    expect(state.projectToPartition.first).toBe(code)
    expect(editPrismPartition(state, { kind: 'assign', workspace: 'first', id: 'p' }, workspaces)).toBeUndefined()
    expect(state.expandedProjects.first).toBe(false)
    expect(state.partitions[0]?.collapsed).toBe(false)
    expect(editPrismPartition(state, { kind: 'move', id: 'p', delta: -1 }, workspaces)).toBe('organizationStale')
    expect(editPrismPartition(state, { kind: 'move', id: 'p', delta: 1 }, workspaces)).toBeUndefined()
    const reloaded = normalizePrismOrganization(JSON.stringify(state))
    expect(reloaded.partitions.map(p => p.id)).toEqual([code, 'p'])
    expect(reloaded.projectToPartition.first).toBe('p')
  })
  it('does not lose a new assignment or an existing one at the storage limit', () => {
    const state = normalizePrismOrganization({ partitions: [{ id: 'a', name: 'A' }], projectToPartition: Object.fromEntries(Array.from({length:500},(_, i) => [String(i), 'a'])) })
    expect(editPrismPartition(state, { kind: 'save', name: 'B', workspace: 'first' }, workspaces)).toBe('organizationLimit')
    expect(state.partitions).toHaveLength(1)
    expect(editPrismPartition(state, { kind: 'assign', workspace: '1', id: '' }, [{workspaceId:'1'}])).toBeUndefined()
    expect(editPrismPartition(state, { kind: 'save', name: 'B', workspace: 'first' }, workspaces)).toBeUndefined()
    expect(normalizePrismOrganization(state).projectToPartition.first).toBe(state.partitions[1]?.id)
  })
  it('keeps late active rows discoverable without moving sessions in the source list', () => {
    const rows = Array.from({ length: 12 }, (_, i) => ({ id: String(i) }))
    expect(partitionPage(rows, '11').map(row => row.id)).toEqual(['0','1','2','3','4','5','6','11'])
    expect(partitionPage(rows, '3')).toEqual(rows.slice(0, 8))
    expect(rows[7]?.id).toBe('7')
    expect(rows).toHaveLength(12)
  })
  it('uses relative times at minute, hour and day boundaries, tolerating missing and future host values', () => {
    const now = 1800000000000
    expect([0, now + 1, now - 59999, now - 60000, now - 3600000, now - 86400000].map(x => partitionRelativeTime(x, '刚刚', now)))
      .toEqual(['', '刚刚', '刚刚', '1m', '1h', '1d'])
  })
})

describe('native partition sources', () => {
  it('counts only valid distinct project keys against the 500 mapping limit', () => {
    const invalid = Object.fromEntries(Array.from({length:500}, (_,i) => ['missing-' + i, 'gone']))
    const data = normalizePrismOrganization({ partitions:[{id:'p', name:'Test'}],
      projectToPartition:{ ...invalid, ' __proto__ ': 'p', valid:'p' }, expandedProjects:{ ...invalid, ' constructor ': true, valid:false } })
    expect(data.projectToPartition).toEqual({ valid:'p' })
    expect(data.expandedProjects).toEqual({ valid:false })
  })
  it('orders native pins before time, with stable ties and an active late row', () => {
    const rows = Array.from({ length:11 }, (_,i) => ({id:String(i), pinned:i===1, updatedAt:i<10?i:9}))
    expect(partitionPage(rows.sort(comparePartitionRows), '0').map(x => x.id)).toEqual(['1','9','10','8','7','6','5','0'])
  })
  it('propagates only actual active subagents to ancestors, honors live stop and terminates on cycles', () => {
    const active = activePartitionParents({ fork:{parentId:'not-agent',running:true}, a:{parentId:'root',origin:'subagent'},
      b:{parentId:'a',origin:'subagent'},c:{parentId:'idle',origin:'subagent',running:true}, loop:{parentId:'loop',origin:'subagent',running:true} },
      new Map([['b',{running:true}],['c',{running:false}]]))
    expect([...active]).toEqual(['a','root','loop'])
  })
})

it('indexes shared workspace membership once without duplicating sessions or changing native input', () => {
  const ids = ['s2', 's1', 's2']
  const index = partitionMembership([{ workspaceId: 'a', sessionIds: ids }, {workspaceId:'b', sessionIds:['s2']}])
  expect(index.get('s2')).toEqual(['a', 'b'])
  expect(index.get('s1')).toEqual(['a'])
  expect(index.has('other')).toBe(false)
  expect(ids).toEqual(['s2','s1','s2'])
})
