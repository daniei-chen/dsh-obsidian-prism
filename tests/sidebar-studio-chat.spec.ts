import { describe, expect, it } from 'vitest'
import { planPrismChatContainerRemoval } from '../src/theme/shared/organization.ts'
import {
  editPrismChatMetadata, normalizePrismChatMetadata, planPrismChatBatchArchive,
  projectPrismChatAnnotations, sanitizePrismChatTitle, selectPrismBackgroundBadge,
} from '../src/theme/shared/sidebar-studio-chat.ts'
import { normalizePrismOrganization } from '../src/theme/shared/organization.ts'

const idle = () => ({ running: false, verified: true })

describe('Prism sidebar-studio Chat annotations', () => {
  it('normalizes sparse metadata with the upstream title and archive constraints', () => {
    const metadata = normalizePrismChatMetadata({
      a: { pinned: true, titleOverride: '  Renamed  ' },
      b: { archived: true, pinned: true },
      c: { titleOverride: 'bad\u0001title' },
      ['__proto__']: { pinned: true },
    })
    expect(metadata).toEqual({ a: { pinned: true, titleOverride: 'Renamed' }, b: { archived: true } })
    expect(sanitizePrismChatTitle('x'.repeat(120))).toBe('x'.repeat(120))
    expect(sanitizePrismChatTitle('x'.repeat(121))).toBe('')
  })

  it('projects local titles over native titles and clears pins whenever either side archived', () => {
    expect(projectPrismChatAnnotations({ title: 'Native', pinned: true }, { titleOverride: 'Local' })).toMatchObject({
      title: 'Local', pinned: true, archived: false,
    })
    expect(projectPrismChatAnnotations({ title: 'Native', pinned: true, archived: true }, { pinned: true })).toMatchObject({
      title: 'Native', pinned: false, archived: true,
    })
    const archived = editPrismChatMetadata({ session: { pinned: true } }, { kind: 'archive', id: 'session', archived: true })
    expect(archived.metadata.session).toEqual({ archived: true })
    expect(editPrismChatMetadata(archived.metadata, { kind: 'archive', id: 'session', archived: false }).metadata).toEqual({})
  })

  it('archives a batch with deterministic partial skips for running and unverified rows', () => {
    const plan = planPrismChatBatchArchive({}, ['one', 'two', 'three', 'one'], id => ({
      assigned: true,
      verified: id !== 'three',
      running: id === 'two',
    }))
    expect(plan.ok).toBe(true)
    expect(plan.archivedIds).toEqual(['one'])
    expect(plan.skipped.map(item => [item.id, item.reason])).toEqual([['two', 'running'], ['three', 'unverified']])
    expect(planPrismChatBatchArchive({}, Array.from({ length: 101 }, (_, i) => String(i)), idle).fault).toBe('batch-limit')
  })

  it('orders the inactive-mode badge by blocked, earliest start and ID with a twelve-item preview', () => {
    const badge = selectPrismBackgroundBadge('chat', [
      { id: 'r-late', title: 'Late', status: 'running', statusStartedAt: 20, mode: 'code' },
      { id: 'r-early', title: 'Early', status: 'running', statusStartedAt: 10, mode: 'code' },
      { id: 'blocked', title: 'Blocked', status: 'blocked', statusStartedAt: 90, mode: 'code' },
      ...Array.from({ length: 12 }, (_, i) => ({ id: `chat-${i}`, title: `Chat ${i}`, status: 'running' as const, statusStartedAt: i, mode: 'chat' as const })),
    ])
    expect(badge).toMatchObject({ targetMode: 'code', status: 'blocked', count: 3, blockedCount: 1, runningCount: 2 })
    expect(badge?.primary.id).toBe('blocked')
    expect(badge?.items).toHaveLength(3)
  })
})

describe('Prism folder and project removal policies', () => {
  const state = () => normalizePrismOrganization({
    folders: [{ id: 'folder', name: 'Folder' }],
    chatProjects: [
      { id: 'pure', name: 'Pure', workspace: 'w', folder: 'folder', kind: 'pure' },
      { id: 'spark', name: 'Spark', workspace: 'w', folder: '', kind: 'spark' },
    ],
    chatSessions: { one: 'pure', two: 'spark' },
    sessionInstructions: {
      one: { mode: 'pure', instructions: '', permissions: { sandbox: 'read-only', initialized: true } },
      two: { mode: 'spark', instructions: '', permissions: { sandbox: 'workspace-write', initialized: true } },
    },
  })

  it('moves folder projects to the Pure root or archives their sessions without deleting identities', () => {
    const moved = planPrismChatContainerRemoval(state(), 'folder', 'folder', 'move-to-root', idle)
    expect(moved.ok).toBe(true)
    expect(moved.state.folders).toEqual([])
    expect(moved.state.chatProjects.find(item => item.id === 'pure')?.folder).toBe('')
    expect(moved.state.chatSessions.one).toBe('pure')
    expect(moved.state.sessionInstructions.one).toEqual(state().sessionInstructions.one)

    const archived = planPrismChatContainerRemoval(state(), 'folder', 'folder', 'archive', idle)
    expect(archived.state.chatMetadata.one).toEqual({ archived: true })
    expect(archived.state.chatSessions.one).toBe('pure')
  })

  it('preflights Spark unlink against native activity and otherwise unbinds to Pure root', () => {
    const blocked = planPrismChatContainerRemoval(state(), 'chatProject', 'spark', 'move-to-root', () => ({ running: true, verified: true }))
    expect(blocked).toMatchObject({ ok: false, fault: { sessionId: 'two', reason: 'running' } })
    expect(blocked.state.chatSessions.two).toBe('spark')
    const moved = planPrismChatContainerRemoval(state(), 'chatProject', 'spark', 'move-to-root', idle)
    expect(moved.ok).toBe(true)
    expect(moved.state.chatProjects.some(item => item.id === 'spark')).toBe(false)
    expect(moved.state.chatSessions.two).toBeUndefined()
    expect(moved.state.sessionInstructions.two).toEqual(state().sessionInstructions.two)
  })
})
