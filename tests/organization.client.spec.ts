import { describe, expect, it } from 'vitest'
import { activePartitionParents, bucketChatTimeGroup, comparePartitionRows, comparePrismChatRows, createPrismChatSelection, defaultPrismChatPolicy, editPrismChatSelection, editPrismPartition, groupPrismChatRows, partitionMembership, partitionPage, partitionRelativeTime, planPrismChatBatchMoves, planPrismChatMoves, prismChatMoveActivityLookup, movePrismChatSession, movePrismChatSessions, normalizePrismOrganization, removePrismGroup, snapshotChatInstructions } from '../src/theme/shared/organization.ts'
import { defaultChatTools } from '../src/theme/shared/chat-tools.ts'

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
  it('moves multiple admitted Chat sessions in one Prism state update without rewriting any frozen snapshot', () => {
    const state = normalizePrismOrganization({
      chatProjects: [
        { id: 'first', name: 'First', workspace: 'w1', folder: '', permission: 'read-only', kind: 'pure' },
        { id: 'second', name: 'Second', workspace: 'w1', folder: '', permission: 'workspace-write', kind: 'spark' },
      ],
      chatSessions: { session1: 'first', session2: 'first', session3: 'second' },
      sessionInstructions: {
        session1: { mode: 'pure', instructions: 'frozen one', permissions: { sandbox: 'read-only', initialized: true } },
        session2: { mode: 'pure', instructions: 'frozen two', permissions: { sandbox: 'read-only', initialized: true } },
        session3: { mode: 'spark', instructions: 'frozen three', permissions: { sandbox: 'workspace-write', initialized: true } },
      },
    })
    const snapshots = structuredClone(state.sessionInstructions)
    const moved = movePrismChatSessions(state, ['session1', 'session2', 'missing', 'session1'], 'second')
    expect(moved.chatSessions).toEqual({ session1: 'second', session2: 'second', session3: 'second' })
    expect(moved.sessionInstructions).toEqual(snapshots)
    expect(state.chatSessions).toEqual({ session1: 'first', session2: 'first', session3: 'second' })
    const invalid = movePrismChatSessions(state, ['session1', 'session2'], 'missing')
    expect(invalid.chatSessions).toEqual(state.chatSessions)
    expect(invalid.sessionInstructions).toEqual(snapshots)
    const ungrouped = movePrismChatSessions(state, ['session1', 'session3'], '')
    expect(ungrouped.chatSessions).toEqual({ session2: 'first' })
    expect(ungrouped.sessionInstructions).toEqual(snapshots)
  })
})

describe('upstream Chat move constraints', () => {
  const idle = () => ({ running: false, verified: true })
  const chatMoveState = () => normalizePrismOrganization({
    chatProjects: [
      { id: 'pureA', name: 'Pure A', workspace: 'w1', folder: '', permission: 'read-only', kind: 'pure' },
      { id: 'pureB', name: 'Pure B', workspace: 'w1', folder: '', permission: 'read-only', kind: 'pure' },
      { id: 'sparkA', name: 'Spark A', workspace: 'w1', folder: '', permission: 'workspace-write', kind: 'spark' },
      { id: 'sparkB', name: 'Spark B', workspace: 'w1', folder: '', permission: 'workspace-write', kind: 'spark' },
    ],
    chatSessions: { pure: 'pureA', spark: 'sparkA' },
    sessionInstructions: {
      pure: { mode: 'pure', instructions: 'frozen pure', permissions: { sandbox: 'read-only', initialized: true } },
      spark: { mode: 'spark', instructions: 'frozen spark', permissions: { sandbox: 'workspace-write', initialized: true } },
      loosePure: { mode: 'pure', instructions: 'frozen loose pure', permissions: { sandbox: 'read-only', initialized: true } },
      looseSpark: { mode: 'spark', instructions: 'frozen loose spark', permissions: { sandbox: 'workspace-write', initialized: true } },
    },
  })

  it('treats the same placement as a no-op and validates targets and admitted sessions', () => {
    const state = chatMoveState()
    let lookups = 0
    const same = planPrismChatMoves(state, ['pure'], 'pureA', () => { lookups += 1; return { running: true, verified: false } })
    expect(same).toMatchObject({ ok: true, movedIds: [], unchangedIds: ['pure'], crossProjectIds: [] })
    expect(same.state.chatSessions).toEqual(state.chatSessions)
    expect(same.state.sessionInstructions).toEqual(state.sessionInstructions)
    expect(lookups).toBe(0)

    const missing = planPrismChatMoves(state, ['legacy'], 'pureB', idle)
    expect(missing).toMatchObject({ ok: false, movedIds: [], fault: { sessionId: 'legacy', reason: 'not-found' } })
    expect(missing.state.chatSessions).toEqual(state.chatSessions)

    const invalid = planPrismChatMoves(state, ['pure'], 'missing', idle)
    expect(invalid).toMatchObject({ ok: false, fault: { reason: 'invalid-target' } })
    expect(invalid.state.chatSessions).toEqual(state.chatSessions)
  })

  it('allows running Pure regrouping while blocking running or unverified cross-project moves', () => {
    const state = chatMoveState()
    const frozen = structuredClone(state.sessionInstructions)
    const running = () => ({ running: true, verified: true })
    const unverified = () => ({ running: false, verified: false })

    const pureToPure = planPrismChatMoves(state, ['pure'], 'pureB', running)
    expect(pureToPure).toMatchObject({ ok: true, movedIds: ['pure'], unchangedIds: [], crossProjectIds: [] })
    expect(pureToPure.state.chatSessions.pure).toBe('pureB')
    expect(pureToPure.state.sessionInstructions).toEqual(frozen)

    const pureToUngrouped = planPrismChatMoves(state, ['pure'], '', running)
    expect(pureToUngrouped.ok).toBe(true)
    expect(pureToUngrouped.state.chatSessions).toEqual({ spark: 'sparkA' })

    const loosePureToPure = planPrismChatMoves(state, ['loosePure'], 'pureB', running)
    expect(loosePureToPure.ok).toBe(true)
    expect(loosePureToPure.state.chatSessions).toEqual({ pure: 'pureA', spark: 'sparkA', loosePure: 'pureB' })

    for (const [session, target] of [['pure', 'sparkA'], ['spark', 'sparkB'], ['spark', 'pureA'], ['spark', ''], ['looseSpark', 'sparkA']] as const) {
      const busy = planPrismChatMoves(state, [session], target, running)
      expect(busy).toMatchObject({ ok: false, movedIds: [], fault: { sessionId: session, reason: 'running' } })
      expect(busy.state.chatSessions).toEqual(state.chatSessions)
      expect(busy.state.sessionInstructions).toEqual(frozen)
      const unknown = planPrismChatMoves(state, [session], target, unverified)
      expect(unknown).toMatchObject({ ok: false, fault: { sessionId: session, reason: 'unverified' } })
      expect(unknown.state.chatSessions).toEqual(state.chatSessions)
    }

    const idleCross = planPrismChatMoves(state, ['pure'], 'sparkA', idle)
    expect(idleCross).toMatchObject({ ok: true, movedIds: ['pure'], crossProjectIds: ['pure'] })
    expect(idleCross.state.chatSessions.pure).toBe('sparkA')
    expect(idleCross.state.sessionInstructions).toEqual(frozen)
  })

  it('preflights a batch atomically and keeps every snapshot intact', () => {
    const state = chatMoveState()
    const frozen = structuredClone(state.sessionInstructions)
    const blocked = planPrismChatMoves(state, ['pure', 'spark'], 'sparkB', id => id === 'spark'
      ? { running: true, verified: true } : { running: false, verified: true })
    expect(blocked).toMatchObject({ ok: false, fault: { sessionId: 'spark', reason: 'running' } })
    expect(blocked.state.chatSessions).toEqual(state.chatSessions)
    expect(blocked.state.sessionInstructions).toEqual(frozen)

    const allowed = planPrismChatMoves(state, ['pure', 'loosePure'], 'pureB', () => ({ running: true, verified: true }))
    expect(allowed).toMatchObject({ ok: true, movedIds: ['pure', 'loosePure'] })
    expect(allowed.state.chatSessions).toEqual({ pure: 'pureB', spark: 'sparkA', loosePure: 'pureB' })
    expect(allowed.state.sessionInstructions).toEqual(frozen)
  })

  it('moves admissible batch rows and reports stale, missing, busy and unverified members', () => {
    const state = chatMoveState()
    const frozen = structuredClone(state.sessionInstructions)
    const plan = planPrismChatBatchMoves(state, [
      { id: 'pure', placement: 'pureA' },
      { id: 'spark', placement: 'sparkA' },
      { id: 'loosePure', placement: 'wrong' },
      { id: 'legacy', placement: '' },
      { id: 'looseSpark', placement: '' },
    ], 'sparkB', id => id === 'spark' ? { running: true, verified: true }
      : id === 'looseSpark' ? { running: false, verified: false }
        : { running: false, verified: true })
    expect(plan).toMatchObject({
      ok: true,
      movedIds: ['pure'],
      unchangedIds: [],
      skippedIds: ['spark', 'loosePure', 'legacy', 'looseSpark'],
      crossProjectIds: ['pure'],
    })
    expect(plan.skipped).toEqual([
      { id: 'spark', reason: 'running' },
      { id: 'loosePure', reason: 'stale' },
      { id: 'legacy', reason: 'not-found' },
      { id: 'looseSpark', reason: 'unverified' },
    ])
    expect(plan.state.chatSessions).toEqual({ pure: 'sparkB', spark: 'sparkA' })
    expect(plan.state.sessionInstructions).toEqual(frozen)
    expect(state.chatSessions).toEqual({ pure: 'pureA', spark: 'sparkA' })

    const invalid = planPrismChatBatchMoves(state, [{ id: 'pure', placement: 'pureA' }], 'missing', idle)
    expect(invalid).toMatchObject({ ok: false, movedIds: [], skippedIds: [], fault: { reason: 'invalid-target' } })
    expect(invalid.state.chatSessions).toEqual(state.chatSessions)
  })

  it('derives verified activity from status precedence, row fallback and declared subagent parents', () => {
    const rows = {
      parent: { running: false },
      child: { parentId: 'parent', origin: 'subagent', running: false },
      fork: { parentId: 'other', running: false },
      overrideIdle: { running: true },
    }
    const lookup = prismChatMoveActivityLookup(rows, new Map([['child', { running: true }], ['overrideIdle', { running: false }]]))
    expect(lookup('missing')).toEqual({ running: false, verified: false })
    expect(lookup('parent')).toEqual({ running: true, verified: true })
    expect(lookup('child')).toEqual({ running: true, verified: true })
    expect(lookup('overrideIdle')).toEqual({ running: false, verified: true })
    const noStatus = prismChatMoveActivityLookup({ row: { running: true }, fork: { parentId: 'absent', running: false } })
    expect(noStatus('row')).toEqual({ running: true, verified: true })
    expect(noStatus('fork')).toEqual({ running: false, verified: true })
  })
})

describe('ephemeral Prism Chat batch selection', () => {
  it('enters, toggles, clears and exits without carrying stale IDs', () => {
    let selection = createPrismChatSelection()
    expect(selection.active).toBe(false)
    expect(editPrismChatSelection(selection, { kind: 'toggle', id: 'a', placement: 'first' })).toBe(selection)
    selection = editPrismChatSelection(selection, { kind: 'enter' })
    expect(selection.active).toBe(true)
    selection = editPrismChatSelection(selection, { kind: 'toggle', id: 'a', placement: 'first' })
    selection = editPrismChatSelection(selection, { kind: 'toggle', id: 'b', placement: '' })
    expect([...selection.selected]).toEqual([['a', 'first'], ['b', '']])
    selection = editPrismChatSelection(selection, { kind: 'toggle', id: 'a', placement: 'first' })
    expect([...selection.selected]).toEqual([['b', '']])
    const cleared = editPrismChatSelection(selection, { kind: 'clear' })
    expect(cleared).toEqual({ active: true, selected: new Map() })
    const exited = editPrismChatSelection(cleared, { kind: 'exit' })
    expect(exited).toEqual({ active: false, selected: new Map() })
    expect(editPrismChatSelection(exited, { kind: 'exit' })).toBe(exited)
  })
  it('prunes IDs absent from current eligibility or moved to another Prism project without mutating prior state', () => {
    let selection = editPrismChatSelection(createPrismChatSelection(), { kind: 'enter' })
    selection = editPrismChatSelection(selection, { kind: 'toggle', id: 'a', placement: 'first' })
    selection = editPrismChatSelection(selection, { kind: 'toggle', id: 'b', placement: 'first' })
    selection = editPrismChatSelection(selection, { kind: 'toggle', id: 'c', placement: '' })
    const eligible = new Map([['b', 'second']])
    const pruned = editPrismChatSelection(selection, { kind: 'prune', eligible })
    expect([...pruned.selected]).toEqual([])
    expect([...selection.selected]).toEqual([['a', 'first'], ['b', 'first'], ['c', '']])
    const unchanged = editPrismChatSelection(selection, { kind: 'prune', eligible: new Map([['a', 'first'], ['b', 'first'], ['c', '']]) })
    expect(unchanged).toBe(selection)
    const partial = editPrismChatSelection(selection, { kind: 'prune', eligible: new Map([['a', 'first'], ['b', 'second']]) })
    expect([...partial.selected]).toEqual([['a', 'first']])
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

describe('upstream Chat time groups and policy defaults', () => {
  it('buckets pinned, local-calendar today/yesterday/7-day and earlier using upstream boundaries', () => {
    const now = new Date(2026, 5, 15, 15, 30, 0).getTime()
    const startToday = new Date(2026, 5, 15).getTime()
    const startYesterday = new Date(2026, 5, 14).getTime()
    const startWeek = new Date(2026, 5, 9).getTime()
    expect(bucketChatTimeGroup({ pinned: true, updatedAt: 0 }, now)).toBe('pinned')
    expect(bucketChatTimeGroup({ pinned: false, updatedAt: Number.NaN }, now)).toBe('earlier')
    expect(bucketChatTimeGroup({ pinned: false, updatedAt: startToday }, now)).toBe('today')
    expect(bucketChatTimeGroup({ pinned: false, updatedAt: startToday - 1 }, now)).toBe('yesterday')
    expect(bucketChatTimeGroup({ pinned: false, updatedAt: startYesterday }, now)).toBe('yesterday')
    expect(bucketChatTimeGroup({ pinned: false, updatedAt: startYesterday - 1 }, now)).toBe('week')
    expect(bucketChatTimeGroup({ pinned: false, updatedAt: startWeek }, now)).toBe('week')
    expect(bucketChatTimeGroup({ pinned: false, updatedAt: startWeek - 1 }, now)).toBe('earlier')
    expect([0, -1, Number.NaN, Number.POSITIVE_INFINITY].map(updatedAt => bucketChatTimeGroup({ pinned: false, updatedAt }, now)))
      .toEqual(['earlier', 'earlier', 'earlier', 'earlier'])
  })

  it('orders non-empty time groups and rows by pinned, updatedAt desc and stable ID without mutating input', () => {
    const now = new Date(2026, 5, 15, 15, 30, 0).getTime()
    const startToday = new Date(2026, 5, 15).getTime()
    const rows = [
      { id: 'older', pinned: false, updatedAt: new Date(2026, 5, 2, 12).getTime() },
      { id: 'yesterday-b', pinned: false, updatedAt: new Date(2026, 5, 14, 12).getTime() },
      { id: 'today-b', pinned: false, updatedAt: startToday + 60000 },
      { id: 'today-a', pinned: false, updatedAt: startToday + 60000 },
      { id: 'pin-old', pinned: true, updatedAt: 1 },
      { id: 'pin-new', pinned: true, updatedAt: new Date(2026, 5, 10).getTime() },
      { id: 'week', pinned: false, updatedAt: new Date(2026, 5, 10, 12).getTime() },
    ]
    const original = structuredClone(rows)
    expect(groupPrismChatRows(rows, now).map(({ group, rows: items }) => [group, items.map(row => row.id)])).toEqual([
      ['pinned', ['pin-new', 'pin-old']],
      ['today', ['today-a', 'today-b']],
      ['yesterday', ['yesterday-b']],
      ['week', ['week']],
      ['earlier', ['older']],
    ])
    expect(rows).toEqual(original)
    expect(groupPrismChatRows([{ id: 'today', pinned: false, updatedAt: startToday }], now).map(({ group }) => group)).toEqual(['today'])
    expect(comparePrismChatRows({ id: 'a', pinned: false, updatedAt: 10 }, { id: 'b', pinned: false, updatedAt: 10 })).toBeLessThan(0)
    expect(comparePrismChatRows({ id: 'a', pinned: true, updatedAt: 1 }, { id: 'b', pinned: false, updatedAt: 999 })).toBeLessThan(0)
    expect(comparePrismChatRows({ id: 'a', pinned: false, updatedAt: 20 }, { id: 'b', pinned: false, updatedAt: 10 })).toBeLessThan(0)
  })

  it('resets a policy mode to upstream defaults without rewriting frozen session snapshots', () => {
    const state = normalizePrismOrganization({
      chatPolicy: {
        pure: {
          instructionsEnabled: true, instructions: 'old pure',
          tools: { ...defaultChatTools('pure'), webSearch: false, zeroTools: true, allowedMcpServers: ['mcp-a'] },
        },
        spark: {
          instructionsEnabled: true, instructions: 'old spark', sandbox: false,
          tools: { ...defaultChatTools('spark'), fileAccess: false, schedule: false, allowedTools: ['bash'], allowedMcpServers: ['mcp-b'] },
        },
      },
      sessionInstructions: {
        frozenSpark: { mode: 'spark', instructions: 'frozen spark', tools: { ...defaultChatTools('spark'), webSearch: false },
          permissions: { sandbox: 'inherit', initialized: true } },
        frozenPure: { mode: 'pure', instructions: 'frozen pure', permissions: { sandbox: 'read-only', initialized: true } },
      },
    })
    const frozen = structuredClone(state.sessionInstructions)
    expect(defaultPrismChatPolicy('pure')).toEqual({ instructionsEnabled: false, instructions: '', tools: defaultChatTools('pure') })
    expect(defaultPrismChatPolicy('spark')).toEqual({ instructionsEnabled: false, instructions: '', sandbox: true, tools: defaultChatTools('spark') })
    const mutable = defaultPrismChatPolicy('spark')
    mutable.tools.allowedTools.push('mutated')
    expect(defaultPrismChatPolicy('spark').tools.allowedTools).toEqual([])
    state.chatPolicy.pure = defaultPrismChatPolicy('pure')
    state.chatPolicy.spark = defaultPrismChatPolicy('spark')
    const persisted = normalizePrismOrganization(JSON.stringify(state))
    expect(persisted.chatPolicy).toEqual({ pure: defaultPrismChatPolicy('pure'), spark: defaultPrismChatPolicy('spark') })
    expect(persisted.sessionInstructions).toEqual(frozen)
    expect(snapshotChatInstructions(persisted, 'spark').permissions).toEqual({ sandbox: 'workspace-write', initialized: false })
    expect(snapshotChatInstructions(persisted, 'pure').tools).toEqual(defaultChatTools('pure'))
  })
})
