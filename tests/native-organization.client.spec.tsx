// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { createElement } from 'react'
import { NativeOrganization, createNativeOrganizationStore } from '../src/native-organization.tsx'
import { defaultChatTools } from '../src/theme/shared/chat-tools.ts'
import { defaultPrismChatPolicy, movePrismChatSession, normalizePrismOrganization, removePrismGroup, type PrismOrganization } from '../src/theme/shared/organization.ts'

afterEach(() => {
  cleanup()
  document.body.replaceChildren()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

function observable<T>(initial: T) {
  let snapshot = initial
  const listeners = new Set<() => void>()
  return {
    getSnapshot: () => snapshot,
    subscribe: (listener: () => void) => {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    set(next: T) {
      snapshot = next
      for (const listener of listeners) listener()
    },
  }
}

type SessionRow = { blank?: boolean; title?: string; updatedAt?: number; running?: boolean; parentId?: string; origin?: string }
type SessionSnapshot = { ids: string[]; byId: Record<string, SessionRow> }

type FixtureOptions = {
  updatedAt?: Record<string, number>
  archivedSessionIds?: string[]
  pinnedSessionIds?: string[]
  state?: (next: PrismOrganization) => void
}

function fixture(options: FixtureOptions = {}) {
  const frozenSnapshot = (mode: 'pure' | 'spark', instructions: string, sandbox: 'read-only' | 'workspace-write') => ({
    mode,
    instructions,
    tools: {
      webSearch: true,
      fileAccess: mode === 'spark',
      schedule: mode === 'spark',
      keepUserRules: true,
      zeroTools: false,
      allowedTools: [],
      allowedMcpTools: [],
      allowedMcpServers: [],
    },
    permissions: { sandbox, initialized: true },
  })
  let organizationState = normalizePrismOrganization({
    mode: 'chat',
    chatProjects: [
      { id: 'p1', name: 'Project One', workspace: 'w1', folder: '', permission: 'read-only', kind: 'pure' },
      { id: 'p2', name: 'Project Two', workspace: 'w1', folder: '', permission: 'workspace-write', kind: 'spark' },
    ],
    chatSessions: { s1: 'p1', s2: 'p1', s3: 'p2', legacy: 'p1', pending: 'p1', archived: 'p1' },
    sessionInstructions: {
      s1: frozenSnapshot('pure', 'frozen one', 'read-only'),
      s2: frozenSnapshot('pure', 'frozen two', 'read-only'),
      s3: frozenSnapshot('spark', 'frozen three', 'workspace-write'),
      pending: { mode: 'pure', instructions: 'pending', permissions: { sandbox: 'read-only', initialized: false } },
      archived: frozenSnapshot('pure', 'frozen archived', 'read-only'),
    },
  })
  options.state?.(organizationState)
  const snapshots = structuredClone(organizationState.sessionInstructions)
  const organizationListeners = new Set<() => void>()
  const organization = {
    getSnapshot: () => organizationState,
    subscribe: (listener: () => void) => {
      organizationListeners.add(listener)
      return () => { organizationListeners.delete(listener) }
    },
    mutate: vi.fn(async (change: (next: PrismOrganization) => PrismOrganization | void) => {
      const draft = normalizePrismOrganization(organizationState)
      organizationState = normalizePrismOrganization(change(draft) ?? draft)
      for (const listener of organizationListeners) listener()
    }),
  }
  const publishOrganization = (change: (next: PrismOrganization) => PrismOrganization | void) => {
    const draft = normalizePrismOrganization(organizationState)
    organizationState = normalizePrismOrganization(change(draft) ?? draft)
    for (const listener of organizationListeners) listener()
  }
  const workspaces = observable({
    items: [{ workspaceId: 'w1', title: 'Workspace', path: 'D:/test', sessionIds: ['code'] }],
    archivedSessionIds: options.archivedSessionIds ?? ['archived'],
    pinnedSessionIds: options.pinnedSessionIds ?? ([] as string[]),
  })
  const updatedAt = (id: string, fallback: number) => options.updatedAt?.[id] ?? fallback
  const sessions = observable<SessionSnapshot>({
    ids: ['s1', 's2', 's3', 'legacy', 'pending', 'archived', 'code'],
    byId: {
      s1: { title: 'Alpha', updatedAt: updatedAt('s1', 30), blank: false },
      s2: { title: 'Beta', updatedAt: updatedAt('s2', 20), blank: false },
      s3: { title: 'Gamma', updatedAt: updatedAt('s3', 10), blank: false },
      legacy: { title: 'Legacy Chat', updatedAt: updatedAt('legacy', 5), blank: false },
      pending: { title: 'Pending Chat', updatedAt: updatedAt('pending', 4), blank: false },
      archived: { title: 'Archived Chat', updatedAt: updatedAt('archived', 3), blank: false },
      code: { title: 'Code conversation', updatedAt: updatedAt('code', 2), blank: false },
    },
  })
  const current = observable({ key: 's1' })
  const sessionStatus = observable<ReadonlyMap<string, { running?: boolean; completionUnread?: boolean }>>(new Map())
  const actions = {
    workspaces,
    sessions,
    current,
    sessionStatus,
    open: vi.fn(),
    menu: vi.fn(),
    start: vi.fn(),
    create: vi.fn(),
    confirm: vi.fn(),
  }
  document.body.innerHTML = '<div data-sidebar-list-area></div>'
  const app = {
    settings: { enabled: true, sidebarStudio: 'on', projectPartitions: 'on' },
    localeCode: 'en',
  }
  render(createElement(NativeOrganization, {
    useStore: select => select(app),
    organization,
    actions,
  }))
  return {
    organization,
    actions,
    workspaces,
    sessions,
    snapshots,
    state: () => organizationState,
    publishOrganization,
  }
}

const batchCount = () => document.querySelector('[data-prism-chat-batch-count]')?.textContent

async function enterBatch() {
  fireEvent.click(await screen.findByRole('button', { name: 'Move conversation to project' }))
}

describe('Prism Chat multi-select and batch move', () => {
  it('selects only visible admitted Chat rows, suppresses native open/menu and moves snapshots in one Prism mutation', async () => {
    const f = fixture()
    await enterBatch()
    expect(screen.queryByRole('checkbox', { name: 'Legacy Chat' })).toBeNull()
    expect(screen.queryByRole('checkbox', { name: 'Pending Chat' })).toBeNull()
    expect(screen.queryByRole('checkbox', { name: 'Archived Chat' })).toBeNull()
    expect(screen.queryByRole('checkbox', { name: 'Code conversation' })).toBeNull()
    const legacy = screen.getByRole('button', { name: 'Legacy Chat' })
    expect(legacy.getAttribute('aria-disabled')).toBe('true')
    fireEvent.click(legacy)
    fireEvent.contextMenu(legacy)
    expect(f.actions.open).not.toHaveBeenCalled()
    expect(f.actions.menu).not.toHaveBeenCalled()
    const alpha = screen.getByRole('checkbox', { name: 'Alpha' })
    const beta = screen.getByRole('checkbox', { name: 'Beta' })
    fireEvent.click(alpha)
    fireEvent.click(beta)
    expect(f.actions.open).not.toHaveBeenCalled()
    expect(f.actions.menu).not.toHaveBeenCalled()
    expect(batchCount()).toBe('2')
    fireEvent.contextMenu(alpha)
    fireEvent.keyDown(alpha, { key: 'F10', shiftKey: true })
    expect(f.actions.menu).not.toHaveBeenCalled()
    const bar = document.querySelector<HTMLElement>('[data-prism-chat-batch]')!
    expect(within(bar).getAllByRole('button').map(button => button.textContent)).toEqual([
      'Move conversation to project (2)',
      'Archive (2)',
      'Cancel',
    ])
    expect(bar.textContent).not.toMatch(/delete/i)
    fireEvent.change(within(bar).getByRole('combobox', { name: 'Move conversation to project' }), { target: { value: 'p2' } })
    fireEvent.click(within(bar).getByRole('button', { name: 'Move conversation to project (2)' }))
    await waitFor(() => {
      expect(f.state().chatSessions.s1).toBe('p2')
      expect(f.state().chatSessions.s2).toBe('p2')
    })
    expect(f.organization.mutate).toHaveBeenCalledTimes(1)
    expect(f.state().sessionInstructions).toEqual(f.snapshots)
    expect(f.actions.open).not.toHaveBeenCalled()
    expect(f.actions.menu).not.toHaveBeenCalled()
    await waitFor(() => expect(document.querySelector('[data-prism-chat-batch]')).toBeNull())
    fireEvent.click(screen.getByRole('button', { name: 'Alpha' }))
    fireEvent.contextMenu(screen.getByRole('button', { name: 'Alpha' }))
    expect(f.actions.open).toHaveBeenCalledWith('s1')
    expect(f.actions.menu).toHaveBeenCalledTimes(1)
  })

  it('prunes selections when search filters rows or when a selected row changes Prism project', async () => {
    const f = fixture()
    await enterBatch()
    fireEvent.click(screen.getByRole('checkbox', { name: 'Alpha' }))
    fireEvent.click(screen.getByRole('checkbox', { name: 'Beta' }))
    expect(batchCount()).toBe('2')
    const search = screen.getByRole('textbox', { name: 'Search conversations' })
    fireEvent.change(search, { target: { value: 'Beta' } })
    await waitFor(() => expect(batchCount()).toBe('1'))
    expect(screen.getByRole('checkbox', { name: 'Beta' }).getAttribute('aria-checked')).toBe('true')
    fireEvent.change(search, { target: { value: '' } })
    await waitFor(() => expect(screen.getByRole('checkbox', { name: 'Alpha' }).getAttribute('aria-checked')).toBe('false'))
    expect(batchCount()).toBe('1')
    act(() => f.publishOrganization(next => { next.chatSessions.s2 = 'p2' }))
    await waitFor(() => expect(batchCount()).toBe('0'))
    expect(screen.getByRole('checkbox', { name: 'Beta' }).getAttribute('aria-checked')).toBe('false')
  })

  it('prunes archived, unadmitted, removed-project and removed-session rows', async () => {
    const f = fixture()
    await enterBatch()
    fireEvent.click(screen.getByRole('checkbox', { name: 'Alpha' }))
    act(() => f.workspaces.set({ ...f.workspaces.getSnapshot(), archivedSessionIds: ['archived', 's1'] }))
    await waitFor(() => expect(batchCount()).toBe('0'))
    expect(screen.queryByRole('checkbox', { name: 'Alpha' })).toBeNull()
    act(() => f.workspaces.set({ ...f.workspaces.getSnapshot(), archivedSessionIds: ['archived'] }))
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Alpha' }))
    act(() => f.publishOrganization(next => { next.sessionInstructions.s1!.permissions!.initialized = false }))
    await waitFor(() => expect(batchCount()).toBe('0'))
    expect(screen.queryByRole('checkbox', { name: 'Alpha' })).toBeNull()
    act(() => f.publishOrganization(next => { next.sessionInstructions.s1!.permissions!.initialized = true }))
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Alpha' }))
    act(() => f.publishOrganization(next => removePrismGroup(next, 'chatProject', 'p1')))
    await waitFor(() => expect(batchCount()).toBe('0'))
    expect(screen.getByRole('checkbox', { name: 'Alpha' }).getAttribute('aria-checked')).toBe('false')
    fireEvent.click(screen.getByRole('checkbox', { name: 'Alpha' }))
    act(() => {
      const current = f.sessions.getSnapshot()
      f.sessions.set({
        ids: current.ids.filter(id => id !== 's1'),
        byId: Object.fromEntries(Object.entries(current.byId).filter(([id]) => id !== 's1')),
      })
    })
    await waitFor(() => expect(batchCount()).toBe('0'))
    expect(screen.queryByRole('checkbox', { name: 'Alpha' })).toBeNull()
  })

  it('keeps Escape scoped to the Prism organization and ignores modified or composing keys', async () => {
    const f = fixture()
    await enterBatch()
    const alpha = screen.getByRole('checkbox', { name: 'Alpha' })
    fireEvent.click(alpha)
    fireEvent.keyDown(document.body, { key: 'Escape' })
    fireEvent.keyDown(alpha, { key: 'Escape', ctrlKey: true })
    fireEvent.keyDown(alpha, { key: 'Escape', metaKey: true })
    fireEvent.keyDown(alpha, { key: 'Escape', altKey: true })
    fireEvent.keyDown(alpha, { key: 'Escape', shiftKey: true })
    fireEvent.keyDown(alpha, { key: 'Escape', isComposing: true })
    fireEvent.keyDown(alpha, { key: 'Escape', keyCode: 229 })
    expect(batchCount()).toBe('1')
    fireEvent.keyDown(alpha, { key: 'Escape' })
    await waitFor(() => expect(document.querySelector('[data-prism-chat-batch]')).toBeNull())
    expect(f.actions.open).not.toHaveBeenCalled()
    expect(f.actions.menu).not.toHaveBeenCalled()
  })

  it('retains selection and leaves snapshots unchanged when batch persistence fails', async () => {
    const f = fixture()
    await enterBatch()
    fireEvent.click(screen.getByRole('checkbox', { name: 'Alpha' }))
    const bar = document.querySelector<HTMLElement>('[data-prism-chat-batch]')!
    fireEvent.change(within(bar).getByRole('combobox', { name: 'Move conversation to project' }), { target: { value: 'p2' } })
    f.organization.mutate.mockRejectedValueOnce(new Error('Organization persistence failed'))
    fireEvent.click(within(bar).getByRole('button', { name: 'Move conversation to project (1)' }))
    expect((await screen.findByRole('alert')).textContent).toContain('Organization persistence failed')
    expect(batchCount()).toBe('1')
    expect(screen.getByRole('checkbox', { name: 'Alpha' }).getAttribute('aria-checked')).toBe('true')
    expect(f.state().chatSessions.s1).toBe('p1')
    expect(f.state().sessionInstructions).toEqual(f.snapshots)
  })
})

describe('Prism Chat move constraints', () => {
  it('allows running Pure regrouping while blocking cross-project single moves', async () => {
    const f = fixture({
      state: next => {
        next.chatProjects.push({ id: 'p3', name: 'Project Three', workspace: 'w1', folder: '', permission: 'read-only', kind: 'pure' })
      },
    })
    await screen.findByRole('button', { name: 'Alpha' })
    expect(document.querySelector('[data-prism-chat-session-placement="legacy"] select')).toBeNull()

    act(() => f.actions.sessionStatus.set(new Map([['s1', { running: true }]])))
    const initial = document.querySelector<HTMLSelectElement>('[data-prism-chat-session-placement="s1"] select')!
    const option = (select: HTMLSelectElement, value: string) => [...select.options].find(item => item.value === value)!
    expect(initial.disabled).toBe(false)
    expect(option(initial, '').disabled).toBe(false)
    expect(option(initial, 'p1').disabled).toBe(false)
    expect(option(initial, 'p3').disabled).toBe(false)
    expect(option(initial, 'p2').disabled).toBe(true)

    fireEvent.change(initial, { target: { value: 'p3' } })
    await waitFor(() => expect(f.state().chatSessions.s1).toBe('p3'))
    await waitFor(() => expect(document.querySelector('.prism-organization')?.getAttribute('aria-busy')).toBe('false'))
    expect(f.state().sessionInstructions).toEqual(f.snapshots)

    const moved = document.querySelector<HTMLSelectElement>('[data-prism-chat-session-placement="s1"] select')!
    expect(moved.disabled).toBe(false)
    expect(option(moved, 'p2').disabled).toBe(true)
    fireEvent.change(moved, { target: { value: 'p2' } })
    expect((await screen.findByRole('alert')).textContent).toContain('Cannot move a running conversation across projects')
    expect(f.state().chatSessions.s1).toBe('p3')
    expect(f.state().sessionInstructions).toEqual(f.snapshots)
  })

  it('disables running Spark moves and blocks them defensively', async () => {
    const f = fixture()
    await screen.findByRole('button', { name: 'Alpha' })
    act(() => f.actions.sessionStatus.set(new Map([['s3', { running: true }]])))
    const select = document.querySelector<HTMLSelectElement>('[data-prism-chat-session-placement="s3"] select')!
    const option = (value: string) => [...select.options].find(item => item.value === value)!
    expect(select.disabled).toBe(true)
    expect(option('p2').disabled).toBe(false)
    expect(option('p1').disabled).toBe(true)
    expect(option('').disabled).toBe(true)
    fireEvent.change(select, { target: { value: 'p1' } })
    expect((await screen.findByRole('alert')).textContent).toContain('Cannot move a running conversation across projects')
    expect(f.state().chatSessions.s3).toBe('p2')
    expect(f.state().sessionInstructions).toEqual(f.snapshots)
  })

  it('propagates an active declared subagent into the parent session move barrier', async () => {
    const f = fixture()
    await screen.findByRole('button', { name: 'Alpha' })
    act(() => {
      const snapshot = f.sessions.getSnapshot()
      f.sessions.set({
        ...snapshot,
        byId: { ...snapshot.byId, sub: { parentId: 's1', origin: 'subagent', running: true } },
      })
    })
    await waitFor(() => {
      const select = document.querySelector<HTMLSelectElement>('[data-prism-chat-session-placement="s1"] select')!
      expect([...select.options].find(item => item.value === 'p2')!.disabled).toBe(true)
    })
    fireEvent.change(document.querySelector<HTMLSelectElement>('[data-prism-chat-session-placement="s1"] select')!, { target: { value: 'p2' } })
    expect((await screen.findByRole('alert')).textContent).toContain('Cannot move a running conversation across projects')
    expect(f.state().chatSessions.s1).toBe('p1')
    expect(f.state().sessionInstructions).toEqual(f.snapshots)
  })

  it('rejects a blocked batch without partial moves and allows a running same-space Pure batch', async () => {
    const f = fixture({
      state: next => {
        next.chatProjects.push({ id: 'p3', name: 'Project Three', workspace: 'w1', folder: '', permission: 'read-only', kind: 'pure' })
      },
    })
    await enterBatch()
    fireEvent.click(screen.getByRole('checkbox', { name: 'Beta' }))
    fireEvent.click(screen.getByRole('checkbox', { name: 'Alpha' }))
    expect(batchCount()).toBe('2')
    act(() => f.actions.sessionStatus.set(new Map([['s1', { running: true }]])))
    expect(screen.getByRole('checkbox', { name: /Alpha/ }).getAttribute('aria-checked')).toBe('true')

    const bar = document.querySelector<HTMLElement>('[data-prism-chat-batch]')!
    fireEvent.change(within(bar).getByRole('combobox', { name: 'Move conversation to project' }), { target: { value: 'p2' } })
    fireEvent.click(within(bar).getByRole('button', { name: 'Move conversation to project (2)' }))
    expect((await screen.findByRole('alert')).textContent).toContain('Cannot move a running conversation across projects')
    await waitFor(() => expect(document.querySelector('.prism-organization')?.getAttribute('aria-busy')).toBe('false'))
    expect(batchCount()).toBe('2')
    expect(f.state().chatSessions.s1).toBe('p1')
    expect(f.state().chatSessions.s2).toBe('p1')
    expect(f.state().sessionInstructions).toEqual(f.snapshots)

    const stillOpen = document.querySelector<HTMLElement>('[data-prism-chat-batch]')!
    fireEvent.change(within(stillOpen).getByRole('combobox', { name: 'Move conversation to project' }), { target: { value: 'p3' } })
    fireEvent.click(within(stillOpen).getByRole('button', { name: 'Move conversation to project (2)' }))
    await waitFor(() => {
      expect(f.state().chatSessions.s1).toBe('p3')
      expect(f.state().chatSessions.s2).toBe('p3')
    })
    expect(f.state().sessionInstructions).toEqual(f.snapshots)
    await waitFor(() => expect(document.querySelector('[data-prism-chat-batch]')).toBeNull())
  })
})

describe('Native organization persistence', () => {
  it('skips identical organization writes while persisting real moves', async () => {
    let organizationJson = JSON.stringify(normalizePrismOrganization({
      chatProjects: [{ id: 'p1', name: 'Project One', workspace: 'w1', folder: '', permission: 'read-only', kind: 'pure' }],
      chatSessions: { s1: 'p1' },
      sessionInstructions: { s1: { mode: 'pure', instructions: '', permissions: { sandbox: 'read-only', initialized: true } } },
    }))
    const setField = vi.fn(async (_field: string, value: string) => { organizationJson = value })
    const store = createNativeOrganizationStore({
      getSettings: () => ({ organizationJson }),
      form: { subscribe: () => () => {} },
      setField,
    } as never)
    await store.mutate(next => movePrismChatSession(next, 's1', 'p1'))
    expect(setField).not.toHaveBeenCalled()
    await store.mutate(next => movePrismChatSession(next, 's1', ''))
    expect(setField).toHaveBeenCalledTimes(1)
    expect(JSON.parse(organizationJson).chatSessions).toEqual({})
    store.dispose()
  })
})

describe('Prism Chat time grouping and archived display', () => {
  it('groups active Chat sessions by upstream time buckets in order and omits empty groups', async () => {
    const now = Date.now()
    const calendar = new Date(now)
    const today = now + 60_000
    const yesterday = new Date(calendar.getFullYear(), calendar.getMonth(), calendar.getDate() - 1, 12).getTime()
    const week = new Date(calendar.getFullYear(), calendar.getMonth(), calendar.getDate() - 3, 12).getTime()
    const earlier = new Date(calendar.getFullYear(), calendar.getMonth(), calendar.getDate() - 10, 12).getTime()
    fixture({
      updatedAt: { s1: earlier, s2: today, legacy: yesterday, s3: week },
      pinnedSessionIds: ['s1'],
    })
    await waitFor(() => expect(document.querySelector('[data-prism-org-project="p1"]')).not.toBeNull())
    const p1 = document.querySelector<HTMLElement>('[data-prism-org-project="p1"]')!
    expect([...p1.querySelectorAll<HTMLElement>('[data-prism-chat-time-group]')].map(node => [node.dataset.prismChatTimeGroup, node.textContent])).toEqual([
      ['pinned', 'Pinned'],
      ['today', 'Today'],
      ['yesterday', 'Yesterday'],
    ])
    expect([...p1.querySelectorAll<HTMLElement>('[data-prism-org-session]')].map(node => node.dataset.prismOrgSession)).toEqual(['s1', 's2', 'legacy'])
    const p2 = document.querySelector<HTMLElement>('[data-prism-org-project="p2"]')!
    expect([...p2.querySelectorAll<HTMLElement>('[data-prism-chat-time-group]')].map(node => [node.dataset.prismChatTimeGroup, node.textContent])).toEqual([
      ['week', 'Past 7 days'],
    ])
    expect([...p2.querySelectorAll<HTMLElement>('[data-prism-org-session]')].map(node => node.dataset.prismOrgSession)).toEqual(['s3'])
  })

  it('folds archived sessions by default, filters them by search and keeps them out of batch selection', async () => {
    const f = fixture({ archivedSessionIds: ['archived', 'code'] })
    await screen.findByRole('button', { name: 'Alpha' })
    const toggle = screen.getByRole('button', { name: /^Archived/ })
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    expect(document.querySelector('[data-prism-chat-archived-count]')?.textContent).toBe('1')
    expect(document.querySelector('[data-prism-chat-archived-row="archived"]')).toBeNull()
    expect(document.querySelector('[data-prism-org-project="p1"] [data-prism-org-session="archived"]')).toBeNull()

    fireEvent.click(toggle)
    expect(toggle.getAttribute('aria-expanded')).toBe('true')
    expect(document.querySelector('[data-prism-chat-archived-row="archived"]')).not.toBeNull()
    expect(document.querySelector('[data-prism-chat-archived-row="code"]')).toBeNull()
    const archivedRow = screen.getByRole('button', { name: 'Archived Chat' })
    fireEvent.click(archivedRow)
    expect(f.actions.open).toHaveBeenCalledWith('archived')
    fireEvent.contextMenu(archivedRow)
    expect(f.actions.menu).toHaveBeenCalledWith({ kind: 'session', value: { sessionId: 'archived', displayTitle: 'Archived Chat' } }, expect.anything())

    const search = screen.getByRole('textbox', { name: 'Search conversations' })
    fireEvent.change(search, { target: { value: 'Alpha' } })
    await waitFor(() => expect(document.querySelector('[data-prism-chat-archived-count]')?.textContent).toBe('0'))
    expect(document.querySelector('[data-prism-chat-archived-row="archived"]')).toBeNull()
    fireEvent.change(search, { target: { value: 'Archived' } })
    await waitFor(() => expect(document.querySelector('[data-prism-chat-archived-count]')?.textContent).toBe('1'))
    expect(document.querySelector('[data-prism-chat-archived-row="archived"]')).not.toBeNull()
    fireEvent.change(search, { target: { value: '' } })
    await screen.findByRole('button', { name: 'Alpha' })

    await enterBatch()
    const archivedWhileSelecting = screen.getByRole('button', { name: 'Archived Chat' })
    expect(archivedWhileSelecting.getAttribute('role')).toBeNull()
    expect(archivedWhileSelecting.getAttribute('aria-disabled')).toBe('true')
    fireEvent.click(archivedWhileSelecting)
    fireEvent.contextMenu(archivedWhileSelecting)
    expect(f.actions.open).toHaveBeenCalledTimes(1)
    expect(f.actions.menu).toHaveBeenCalledTimes(1)
    expect(batchCount()).toBe('0')
  })
})

describe('Prism Chat policy reset', () => {
  it('resets only the edited mode draft until Save and preserves frozen session snapshots', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ available: true, tools: [] })))
    vi.stubGlobal('fetch', fetchMock)
    const f = fixture({
      state: next => {
        next.chatPolicy.pure = {
          instructionsEnabled: true,
          instructions: 'custom pure',
          tools: { ...defaultChatTools('pure'), webSearch: false, zeroTools: true, allowedTools: ['my_custom_tool'], allowedMcpTools: ['mcp__foo'], allowedMcpServers: ['server-b'] },
        }
        next.chatPolicy.spark = {
          instructionsEnabled: true,
          instructions: 'custom spark',
          sandbox: false,
          tools: { ...defaultChatTools('spark'), webSearch: false, fileAccess: false, schedule: false, keepUserRules: false,
            allowedTools: ['bash'], allowedMcpTools: ['mcp__foo'], allowedMcpServers: ['server-a'] },
        }
      },
    })
    await screen.findByRole('button', { name: 'Alpha' })

    fireEvent.click(screen.getByRole('button', { name: 'Pure · Session policy' }))
    expect(screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'MCP instruction and resource servers' }).value).toBe('server-b')
    expect(screen.getByRole<HTMLInputElement>('checkbox', { name: 'Disable all tools' }).checked).toBe(true)
    expect(screen.getByRole<HTMLInputElement>('checkbox', { name: 'Web search and fetch' }).checked).toBe(false)
    expect(screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Custom instructions' }).value).toBe('custom pure')
    fireEvent.click(screen.getByRole('button', { name: 'Restore default' }))
    expect(screen.getByRole<HTMLInputElement>('checkbox', { name: 'Disable all tools' }).checked).toBe(false)
    expect(screen.getByRole<HTMLInputElement>('checkbox', { name: 'Web search and fetch' }).checked).toBe(true)
    expect(screen.getByRole<HTMLInputElement>('checkbox', { name: 'Keep workspace AGENTS instructions' }).checked).toBe(true)
    expect(screen.getByRole<HTMLInputElement>('checkbox', { name: 'Enable instructions' }).checked).toBe(false)
    expect(screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'MCP instruction and resource servers' }).value).toBe('')
    expect(screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Custom instructions' }).value).toBe('')
    expect(f.organization.mutate).not.toHaveBeenCalled()
    expect(f.state().chatPolicy.pure).toMatchObject({ instructionsEnabled: true, instructions: 'custom pure' })
    expect(f.state().chatPolicy.pure.tools).toMatchObject({ webSearch: false, zeroTools: true, allowedMcpServers: ['server-b'] })
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(f.organization.mutate).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: 'Spark · Session policy' }))
    await screen.findByText(/Select extra tools by exact name/)
    expect(screen.getByRole<HTMLInputElement>('checkbox', { name: 'Tighten the native Spark file sandbox' }).checked).toBe(false)
    fireEvent.click(screen.getByRole('button', { name: 'Restore default' }))
    expect(screen.getByRole<HTMLInputElement>('checkbox', { name: 'Tighten the native Spark file sandbox' }).checked).toBe(true)
    for (const name of ['Web search and fetch', 'File access within native permissions', 'Tasks in the current session', 'Keep workspace AGENTS instructions']) {
      expect(screen.getByRole<HTMLInputElement>('checkbox', { name }).checked).toBe(true)
    }
    expect(screen.getByRole<HTMLInputElement>('checkbox', { name: 'Enable instructions' }).checked).toBe(false)
    expect(screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'MCP instruction and resource servers' }).value).toBe('')
    expect(screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Custom instructions' }).value).toBe('')
    expect(f.organization.mutate).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(f.state().chatPolicy.spark).toEqual(defaultPrismChatPolicy('spark')))
    expect(f.state().chatPolicy.pure.instructions).toBe('custom pure')
    expect(f.state().chatPolicy.pure.tools.webSearch).toBe(false)
    expect(f.state().sessionInstructions).toEqual(f.snapshots)
  })
})

describe('Prism sidebar-studio Chat annotations and navigation', () => {
  it('pins, renames, archives and restores a Chat without changing its frozen snapshot', async () => {
    const f = fixture()
    await screen.findByRole('button', { name: 'Alpha' })
    fireEvent.click(screen.getByRole('button', { name: 'Pin chat · Alpha' }))
    await waitFor(() => expect(f.state().chatMetadata.s1).toEqual({ pinned: true }))
    expect(document.querySelector('[data-prism-org-session="s1"] [data-prism-org-pin]')).not.toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Rename chat · Alpha' }))
    const rename = document.querySelector<HTMLFormElement>('[data-prism-chat-rename="s1"]')!
    fireEvent.change(within(rename).getByRole('textbox', { name: 'Rename chat' }), { target: { value: 'Renamed' } })
    fireEvent.click(within(rename).getByRole('button', { name: 'Save' }))
    await screen.findByRole('button', { name: /^Renamed/ })
    expect(f.state().chatMetadata.s1).toEqual({ pinned: true, titleOverride: 'Renamed' })

    fireEvent.click(screen.getByRole('button', { name: 'Archive chat · Renamed' }))
    await waitFor(() => expect(f.state().chatMetadata.s1).toEqual({ archived: true, titleOverride: 'Renamed' }))
    expect(screen.queryByRole('button', { name: /^Renamed/ })).toBeNull()
    expect(document.querySelector('[data-prism-chat-archived-count]')?.textContent).toBe('2')
    fireEvent.click(screen.getByRole('button', { name: /^Archived/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Restore from archive · Renamed' }))
    await screen.findByRole('button', { name: /^Renamed/ })
    expect(f.state().chatMetadata.s1).toEqual({ titleOverride: 'Renamed' })
    expect(f.state().sessionInstructions).toEqual(f.snapshots)
  })

  it('batch-archives idle rows and reports skipped running rows without partial session writes', async () => {
    const f = fixture()
    await enterBatch()
    fireEvent.click(screen.getByRole('checkbox', { name: 'Alpha' }))
    fireEvent.click(screen.getByRole('checkbox', { name: 'Beta' }))
    act(() => f.actions.sessionStatus.set(new Map([['s1', { running: true }]])))
    fireEvent.click(screen.getByRole('button', { name: 'Archive (2)' }))
    await waitFor(() => expect(f.state().chatMetadata.s2).toEqual({ archived: true }))
    expect(f.state().chatMetadata.s1).toBeUndefined()
    await waitFor(() => expect(document.querySelector('[data-prism-chat-notice]')?.textContent).toContain('skipped'))
    expect(screen.getByRole('button', { name: /^Alpha/ })).toBeTruthy()
    expect(f.state().sessionInstructions).toEqual(f.snapshots)
  })

  it('commits search only after IME composition and keeps Pure and Spark in separate sections', async () => {
    fixture()
    await screen.findByRole('button', { name: 'Alpha' })
    expect(document.querySelector('[data-prism-chat-section="pure"]')?.textContent).toContain('Pure')
    expect(document.querySelector('[data-prism-chat-section="spark"]')?.textContent).toContain('Spark')
    const search = screen.getByRole('textbox', { name: 'Search conversations' })
    fireEvent.compositionStart(search)
    fireEvent.change(search, { target: { value: 'Beta' } })
    expect(screen.getByRole('button', { name: 'Alpha' })).toBeTruthy()
    expect((search as HTMLInputElement).value).toBe('Beta')
    fireEvent.compositionEnd(search)
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Alpha' })).toBeNull())
    expect(screen.getByRole('button', { name: 'Beta' })).toBeTruthy()
  })

  it('drags an admitted Chat onto another project through the existing move barrier', async () => {
    const f = fixture()
    const alpha = await screen.findByRole('button', { name: 'Alpha' })
    const transfer = { effectAllowed: 'none', dropEffect: 'none', setData: vi.fn(), getData: vi.fn(() => '') }
    fireEvent.dragStart(alpha, { dataTransfer: transfer })
    expect(alpha.getAttribute('data-prism-chat-draggable')).toBe('1')
    const target = document.querySelector<HTMLElement>('[data-prism-org-project="p2"]')!
    fireEvent.dragOver(target, { dataTransfer: transfer })
    fireEvent.drop(target, { dataTransfer: transfer })
    await waitFor(() => expect(f.state().chatSessions.s1).toBe('p2'))
    expect(f.state().sessionInstructions).toEqual(f.snapshots)
    expect(f.organization.mutate).toHaveBeenCalledTimes(1)
  })
})
