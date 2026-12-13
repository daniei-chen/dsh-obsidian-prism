// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { createElement } from 'react'
import { existsSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import ts from 'typescript'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { CHAT_PERMISSION_RECORD, handleChatPermissionsRequest, installChatPermissions, type ChatPermissionReceipt } from '../src/theme/host/chat-permissions.ts'
import { assertChatPermissionCommandSucceeded, assertChatPermissionsInitialized, normalizePrismOrganization, snapshotChatInstructions,
  type PrismChatMode, type PrismNativeSandboxMode, type PrismOrganization } from '../src/theme/shared/organization.ts'
import { PRISM_LOCALE_CODES, translatePrism } from '../src/theme/shared/i18n.ts'
import { NativeOrganization } from '../src/native-organization.tsx'
import { sessionRecordWriter } from '../src/theme/host/session-records.ts'

afterEach(() => { cleanup(); document.body.replaceChildren(); vi.unstubAllGlobals(); vi.restoreAllMocks() })

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason: Error) => void
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no })
  return { promise, resolve, reject }
}
type Event = { type: string; ignorable?: boolean; data: unknown }
class TestSession {
  events: Event[] = []
  constructor(readonly id: string, public mode: PrismNativeSandboxMode = 'danger-full-access') {}
  append = vi.fn((type: string, data: { mode: PrismNativeSandboxMode }) => {
    this.events.push({ type, data })
    this.mode = data.mode
  })
}
function frozen(mode: PrismChatMode = 'pure', sandbox?: boolean) {
  const state = normalizePrismOrganization({ mode: 'chat', chatProjects: [{ id: 'project', name: 'Test project', workspace: 'workspace', kind: mode }] })
  if (sandbox !== undefined) state.chatPolicy.spark.sandbox = sandbox
  state.sessionInstructions.chat = snapshotChatInstructions(state, mode)
  state.chatSessions.chat = 'project'
  return state
}
function fixture(state = frozen(), session = new TestSession('chat')) {
  const listeners = new Map<string, (...args: any[]) => any>()
  let command: { handler: (invocation: { agent: { session: TestSession }; signal: AbortSignal; rawInput: string }) => Promise<unknown> }
  const flush = vi.fn(async (_session: TestSession) => true)
  const readSession = vi.fn(async (_id: string) => ({ events: [...session.events] }))
  const resolve = vi.fn(({ session: target }: { session: TestSession }) => ({ mode: target.mode }))
  const agents = [{ session }]
  const ctx = {
    agents: { list: () => agents }, sessions: { flush }, sessionQuery: { readSession }, sandboxPolicy: { resolve },
    commands: { register: vi.fn(definition => { command = definition; return vi.fn() }) },
    on: vi.fn((name: string, callback: (...args: any[]) => any) => { listeners.set(name, callback); return () => { listeners.delete(name) } }),
  }
  const writes = {
    setSandboxMode: vi.fn((target: TestSession, mode: 'read-only' | 'workspace-write') => { target.append('sandbox/mode', { mode }) }),
    appendInitialization: vi.fn((target: TestSession, receipt: ChatPermissionReceipt) => {
      target.events.push({ type: CHAT_PERMISSION_RECORD, ignorable: true, data: structuredClone(receipt) })
    }),
  }
  let plugin = installChatPermissions(ctx, () => JSON.stringify(state), writes)
  return { state, session, ctx, agents, writes, flush, readSession, resolve,
    created: (signal?: AbortSignal) => listeners.get('agent/created')!({ agent: { session }, source: 'startup', signal }),
    step: (next = vi.fn(async () => ({ kind: 'enter' })), signal?: AbortSignal) => listeners.get('agent/pre-step')!({ agent: { session }, signal }, next),
    command: (rawInput = '', signal = new AbortController().signal) => command.handler({ agent: { session }, signal, rawInput }),
    status: () => plugin.status(session.id),
    restart() { plugin.dispose(); plugin = installChatPermissions(ctx, () => JSON.stringify(state), writes) },
    dispose: () => plugin.dispose(),
  }
}

describe('one-time native Chat sandbox initialization', () => {
  it('uses the public setter on the exact first Pure Session and waits for native durability before admission', async () => {
    const f = fixture(), checkpoint = deferred<boolean>()
    f.flush.mockReturnValue(checkpoint.promise)
    const pending = f.created()
    await vi.waitFor(() => { expect(f.flush).toHaveBeenCalledWith(f.session) })
    expect(f.writes.setSandboxMode.mock.calls).toEqual([[f.session, 'read-only']])
    expect(f.resolve.mock.calls).toEqual([[{ session: f.session }], [{ session: f.session }]])
    expect(f.session.append).toHaveBeenCalledWith('sandbox/mode', { mode: 'read-only' })
    expect(f.writes.appendInitialization).toHaveBeenCalledWith(f.session, {
      version: 1, sessionId: 'chat', sandbox: 'read-only', initialMode: 'read-only',
    })
    expect(f.status().initialized).toBe(false)
    checkpoint.resolve(true); await pending
    expect(f.status()).toEqual({ available: true, initialized: true, sessionId: 'chat', sandbox: 'read-only', initialMode: 'read-only', effectiveMode: 'read-only' })
    expect(() => assertChatPermissionsInitialized(f.status(), 'chat', f.state.sessionInstructions.chat!.permissions!)).not.toThrow()
  })

  it.each(['read-only', 'workspace-write', 'danger-full-access'] as const)('caps a new Spark at workspace-write without widening %s', async before => {
    const f = fixture(frozen('spark'), new TestSession('chat', before))
    await f.created()
    const target = before === 'read-only' ? 'read-only' : 'workspace-write'
    expect(f.writes.setSandboxMode.mock.calls).toEqual([[f.session, target]])
    expect(f.status()).toMatchObject({ initialized: true, sandbox: 'workspace-write', effectiveMode: target })
  })

  it.each(['read-only', 'workspace-write', 'danger-full-access'] as const)('inherits native %s when Spark sandbox is off without issuing any mode write', async mode => {
    const f = fixture(frozen('spark', false), new TestSession('chat', mode))
    await f.created()
    expect(f.writes.setSandboxMode).not.toHaveBeenCalled()
    expect(f.session.append).not.toHaveBeenCalled()
    expect(f.status()).toMatchObject({ initialized: true, sandbox: 'inherit', initialMode: mode, effectiveMode: mode })
    expect(f.flush).toHaveBeenCalledWith(f.session)
  })

  it('freezes the sandbox choice before native creation and ignores later project/global policy edits', async () => {
    const f = fixture(frozen('spark', false))
    f.state.chatPolicy.spark.sandbox = true
    f.state.chatProjects[0]!.permission = 'read-only'
    await f.created()
    expect(f.writes.setSandboxMode).not.toHaveBeenCalled()
    expect(f.status().sandbox).toBe('inherit')
  })

  it('preserves user permission changes across repeated acquisition and a complete initializer restart', async () => {
    const f = fixture()
    await f.created()
    f.state.sessionInstructions.chat!.permissions!.initialized = true
    f.session.mode = 'danger-full-access'
    await f.created(); await f.step()
    f.restart(); await f.created(); await f.step()
    expect(f.writes.setSandboxMode).toHaveBeenCalledTimes(1)
    expect(f.writes.appendInitialization).toHaveBeenCalledTimes(1)
    expect(f.status()).toMatchObject({ initialMode: 'read-only', effectiveMode: 'danger-full-access', initialized: true })
    expect(() => assertChatPermissionsInitialized(f.status(), 'chat', f.state.sessionInstructions.chat!.permissions!)).not.toThrow()
  })

  it('recovers the durable receipt after restart even if the client never saved its admission acknowledgement', async () => {
    const f = fixture()
    await f.created(); f.restart(); await f.created()
    expect(f.state.sessionInstructions.chat!.permissions!.initialized).toBe(false)
    expect(f.writes.setSandboxMode).toHaveBeenCalledTimes(1)
    expect(() => assertChatPermissionsInitialized(f.status(), 'chat', f.state.sessionInstructions.chat!.permissions!)).not.toThrow()
  })

  it('replays a persisted receipt into a different native Session object without resetting a later native mode change', async () => {
    const original = fixture()
    await original.created()
    original.state.sessionInstructions.chat!.permissions!.initialized = true
    const restored = new TestSession('chat', 'workspace-write')
    restored.events = structuredClone(original.session.events)
    original.dispose()
    const restarted = fixture(normalizePrismOrganization(JSON.stringify(original.state)), restored)
    await restarted.created()
    expect(restarted.status()).toMatchObject({ initialized: true, initialMode: 'read-only', effectiveMode: 'workspace-write' })
    expect(restarted.writes.setSandboxMode).not.toHaveBeenCalled()
    expect(restarted.writes.appendInitialization).not.toHaveBeenCalled()
  })

  it('blocks the first queued request if another creation listener widens a still-pending policy', async () => {
    const f = fixture(), next = vi.fn()
    await f.created()
    f.session.mode = 'workspace-write'
    await expect(f.step(next)).rejects.toThrow('no longer satisfies')
    expect(next).not.toHaveBeenCalled()
    expect(f.writes.setSandboxMode).toHaveBeenCalledTimes(1)
  })

  it('verifies a resumed or already-live pending Chat through a registered native command without sending a model request', async () => {
    const f = fixture()
    expect(f.ctx.commands.register).toHaveBeenCalledWith(expect.objectContaining({ name: 'prism-chat-permissions', recordInput: false }))
    expect(await f.command()).toEqual({ kind: 'success' })
    f.restart()
    expect(await f.command()).toEqual({ kind: 'success' })
    expect(f.status().initialized).toBe(true)
    expect(f.writes.setSandboxMode).toHaveBeenCalledTimes(1)
    expect(await f.command('read-only')).toEqual({ kind: 'error', text: 'This command requires a snapshotted Prism Chat session.' })
  })

  it('refuses the verification command in Code without changing its permissions', async () => {
    const f = fixture(frozen(), new TestSession('code'))
    expect(await f.command()).toEqual({ kind: 'error', text: 'This command requires a snapshotted Prism Chat session.' })
    expect(f.writes.setSandboxMode).not.toHaveBeenCalled()
  })

  it('shares in-flight initialization between creation and the first queued request', async () => {
    const f = fixture(), checkpoint = deferred<boolean>(), next = vi.fn(async () => ({ kind: 'enter' }))
    f.flush.mockReturnValue(checkpoint.promise)
    const created = f.created(), step = f.step(next)
    await vi.waitFor(() => { expect(f.flush).toHaveBeenCalledTimes(1) })
    expect(next).not.toHaveBeenCalled()
    checkpoint.resolve(true); await Promise.all([created, step])
    expect(next).toHaveBeenCalledTimes(1)
    expect(f.writes.setSandboxMode).toHaveBeenCalledTimes(1)
  })

  it.each(['code', 'legacy'] as const)('never changes %s session permissions or approvals', async kind => {
    const state = frozen()
    if (kind === 'legacy') state.sessionInstructions.legacy = { mode: 'pure', instructions: 'Old snapshot' }
    const f = fixture(state, new TestSession(kind))
    const next = vi.fn(async () => ({ kind: 'enter' }))
    await f.created(); await f.step(next)
    expect(f.readSession).not.toHaveBeenCalled()
    expect(f.resolve).not.toHaveBeenCalled()
    expect(f.writes.setSandboxMode).not.toHaveBeenCalled()
    expect(f.writes.appendInitialization).not.toHaveBeenCalled()
    expect(f.flush).not.toHaveBeenCalled()
    expect(next).toHaveBeenCalledTimes(1)
  })

  it('rejects setter failure visibly and prevents the queued model request from entering', async () => {
    const f = fixture(), next = vi.fn()
    f.writes.setSandboxMode.mockImplementation(() => { throw new Error('Native permission write failed') })
    await expect(f.created()).rejects.toThrow('Native permission write failed')
    await expect(f.step(next)).rejects.toThrow('Native permission write failed')
    expect(next).not.toHaveBeenCalled()
    expect(f.status()).toMatchObject({ initialized: false, error: 'Native permission write failed' })
    expect(f.writes.appendInitialization).not.toHaveBeenCalled()
    expect(f.flush).not.toHaveBeenCalled()
  })

  it('does not accept a no-op setter as success', async () => {
    const f = fixture()
    f.writes.setSandboxMode.mockImplementation(() => {})
    await expect(f.created()).rejects.toThrow('did not apply')
    expect(f.status().initialized).toBe(false)
    expect(f.writes.appendInitialization).not.toHaveBeenCalled()
  })

  it.each(['missing', 'rejected'] as const)('keeps the session uninitialized when its durability checkpoint is %s and retries without resetting permissions', async failure => {
    const f = fixture()
    if (failure === 'missing') f.flush.mockResolvedValue(false)
    else f.flush.mockRejectedValue(new Error('Disk checkpoint failed'))
    await expect(f.created()).rejects.toThrow(failure === 'missing' ? 'durability checkpoint' : 'Disk checkpoint failed')
    expect(f.status().initialized).toBe(false)
    f.flush.mockResolvedValue(true)
    await f.created()
    expect(f.status().initialized).toBe(true)
    expect(f.writes.setSandboxMode).toHaveBeenCalledTimes(1)
    expect(f.writes.appendInitialization).toHaveBeenCalledTimes(1)
  })

  it('fails closed on an invalid receipt instead of resetting an existing session', async () => {
    const f = fixture()
    f.session.events.push({ type: CHAT_PERMISSION_RECORD, ignorable: true,
      data: { version: 1, sessionId: 'someone-else', sandbox: 'read-only', initialMode: 'read-only' } })
    await expect(f.created()).rejects.toThrow('receipt is invalid')
    expect(f.writes.setSandboxMode).not.toHaveBeenCalled()
  })

  it('does not publish success when native receipt persistence fails', async () => {
    const f = fixture()
    f.writes.appendInitialization.mockImplementation(() => { throw new Error('Receipt append rejected') })
    await expect(f.created()).rejects.toThrow('Receipt append rejected')
    expect(f.status().initialized).toBe(false)
    expect(f.flush).not.toHaveBeenCalled()
  })

  it('does not initialize cancelled creation and detaches its lifecycle hooks on disposal', async () => {
    const f = fixture(), cancelled = new AbortController()
    cancelled.abort(new Error('Creation cancelled'))
    await expect(f.created(cancelled.signal)).rejects.toThrow('Creation cancelled')
    expect(f.writes.setSandboxMode).not.toHaveBeenCalled()
    f.dispose()
    expect(f.status()).toMatchObject({ available: false, initialized: false })
  })

  it('honors caller cancellation even after initialization has completed, before releasing a queued step or command', async () => {
    const f = fixture(), cancelled = new AbortController(), next = vi.fn()
    await f.created()
    cancelled.abort(new Error('This request was cancelled'))
    await expect(f.created(cancelled.signal)).rejects.toThrow('This request was cancelled')
    await expect(f.step(next, cancelled.signal)).rejects.toThrow('This request was cancelled')
    await expect(f.command('', cancelled.signal)).rejects.toThrow('This request was cancelled')
    expect(next).not.toHaveBeenCalled()
    expect(f.writes.setSandboxMode).toHaveBeenCalledTimes(1)
    expect(f.status().initialized).toBe(true)
    f.dispose()
  })

  it('cancels a joining command promptly without cancelling the creation owner or waiting for its durability checkpoint', async () => {
    const f = fixture(), checkpoint = deferred<boolean>(), cancelled = new AbortController()
    f.flush.mockReturnValue(checkpoint.promise)
    const created = f.created()
    await vi.waitFor(() => { expect(f.flush).toHaveBeenCalledTimes(1) })
    let settled = false
    const command = f.command('', cancelled.signal).then(
      result => { settled = true; return result },
      error => { settled = true; return error },
    )
    cancelled.abort(new Error('Verification command cancelled'))
    for (let turn = 0; turn < 8; turn++) await Promise.resolve()
    const settledBeforeCheckpoint = settled
    checkpoint.resolve(true)
    await created
    expect(await command).toBe(cancelled.signal.reason)
    expect(settledBeforeCheckpoint).toBe(true)
    expect(f.status().initialized).toBe(true)
    expect(f.flush).toHaveBeenCalledTimes(1)
    expect(f.writes.setSandboxMode).toHaveBeenCalledTimes(1)
    f.dispose()
  })

  it('drains a cancelled creation owner and fences its late log read before retrying the same live Session', async () => {
    const f = fixture(), query = deferred<{ events: Event[] }>(), cancelled = new AbortController()
    f.readSession.mockReturnValueOnce(query.promise)
    let settled = false
    const initialization = f.created(cancelled.signal).then(
      result => { settled = true; return result },
      error => { settled = true; return error },
    )
    cancelled.abort(new Error('Creation cancelled during read'))
    for (let turn = 0; turn < 8; turn++) await Promise.resolve()
    expect(settled).toBe(false)
    query.resolve({ events: [] })
    expect(await initialization).toBe(cancelled.signal.reason)
    expect(f.writes.setSandboxMode).not.toHaveBeenCalled()
    expect(f.writes.appendInitialization).not.toHaveBeenCalled()
    expect(f.flush).not.toHaveBeenCalled()
    await f.created()
    expect(f.status().initialized).toBe(true)
    expect(f.writes.setSandboxMode).toHaveBeenCalledTimes(1)
    f.dispose()
  })

  it('rejects a rewritten completed sandbox snapshot without reapplying permissions to the existing Session', async () => {
    const f = fixture(frozen('spark'))
    await f.created()
    f.state.sessionInstructions.chat!.permissions!.sandbox = 'read-only'
    await expect(f.command()).rejects.toThrow(/policy changed after initialization/i)
    expect(f.status().initialized).toBe(false)
    expect(f.writes.setSandboxMode).toHaveBeenCalledTimes(1)
    expect(f.writes.appendInitialization).toHaveBeenCalledTimes(1)
    f.dispose()
  })

  it('does not write permissions to a detached Session when a same-id replacement arrives during the native log read', async () => {
    const f = fixture(), query = deferred<{ events: Event[] }>()
    f.readSession.mockReturnValue(query.promise)
    const initialization = f.created()
    const replacement = new TestSession('chat')
    f.agents.splice(0, 1, { session: replacement })
    query.resolve({ events: [] })
    await expect(initialization).rejects.toThrow(/no longer live/i)
    expect(f.writes.setSandboxMode).not.toHaveBeenCalled()
    expect(f.writes.appendInitialization).not.toHaveBeenCalled()
    expect(f.flush).not.toHaveBeenCalled()
    expect(f.status().initialized).toBe(false)
    f.dispose()
  })

  it.each(['remove', 'change'] as const)('rejects a %s of the pending permission snapshot before making a native write', async change => {
    const f = fixture(frozen('spark')), query = deferred<{ events: Event[] }>()
    f.readSession.mockReturnValue(query.promise)
    const initialization = f.created()
    if (change === 'remove') delete f.state.sessionInstructions.chat
    else f.state.sessionInstructions.chat!.permissions!.sandbox = 'inherit'
    query.resolve({ events: [] })
    await expect(initialization).rejects.toThrow(/policy changed/i)
    expect(f.writes.setSandboxMode).not.toHaveBeenCalled()
    expect(f.writes.appendInitialization).not.toHaveBeenCalled()
    expect(f.flush).not.toHaveBeenCalled()
    f.dispose()
  })

  it('does not publish completed initialization for a Session detached during flush', async () => {
    const f = fixture(), checkpoint = deferred<boolean>()
    f.flush.mockReturnValue(checkpoint.promise)
    const initialization = f.created()
    await vi.waitFor(() => { expect(f.flush).toHaveBeenCalledTimes(1) })
    f.agents.length = 0
    checkpoint.resolve(true)
    await expect(initialization).rejects.toThrow(/no longer live/i)
    f.agents.push({ session: f.session })
    expect(f.status().initialized).toBe(false)
    f.dispose()
  })
})

describe('migration and exact initialization result validation', () => {
  it('checks the full native RemoteResult<CommandExecution> result.kind, including unknown-command and business-error cases', () => {
    expect(() => assertChatPermissionCommandSucceeded({ ok: true, value: { commandId: 'command-test', result: { kind: 'success' } } })).not.toThrow()
    for (const value of [undefined, { ok: true, value: undefined }, { ok: true, value: { matched: true } },
      { ok: true, value: { kind: 'success' } }, { ok: true, value: { commandId: 'command-test', result: { kind: 'error', text: 'Native verification failed' } } },
      { ok: false, error: { message: 'Native activation failed' } }]) {
      expect(() => assertChatPermissionCommandSucceeded(value)).toThrow()
    }
  })
  it('keeps absent legacy fields absent, defaults new Spark to upstream sandbox-on and freezes an explicit opt-out', () => {
    const state = normalizePrismOrganization({ sessionInstructions: { old: { mode: 'spark', instructions: '' } } })
    expect(state.sessionInstructions.old!.permissions).toBeUndefined()
    expect(snapshotChatInstructions(state, 'pure').permissions).toEqual({ sandbox: 'read-only', initialized: false })
    expect(snapshotChatInstructions(state, 'spark').permissions).toEqual({ sandbox: 'workspace-write', initialized: false })
    state.chatPolicy.spark.sandbox = false
    state.sessionInstructions.frozen = snapshotChatInstructions(state, 'spark')
    state.chatPolicy.spark.sandbox = true
    expect(normalizePrismOrganization(JSON.stringify(state)).sessionInstructions.frozen!.permissions).toEqual({ sandbox: 'inherit', initialized: false })
    expect(normalizePrismOrganization(JSON.stringify(state)).sessionInstructions.old!.permissions).toBeUndefined()
  })

  it('normalizes malformed new permission snapshots conservatively without widening Pure', () => {
    const state = normalizePrismOrganization({ sessionInstructions: {
      malformed: { mode: 'spark', permissions: null },
      pure: { mode: 'pure', permissions: { sandbox: 'inherit', initialized: 'yes' } },
    } })
    for (const snapshot of Object.values(state.sessionInstructions)) expect(snapshot.permissions).toEqual({ sandbox: 'read-only', initialized: false })
  })

  it.each([
    { ok: true, value: { matched: true } },
    { ok: true, value: { kind: 'error', message: 'Unknown permission preset' } },
    { available: true, initialized: false, sessionId: 'chat', error: 'Initialization failed' },
    { available: true, initialized: true, sessionId: 'other', sandbox: 'read-only', initialMode: 'read-only', effectiveMode: 'read-only' },
    { available: true, initialized: true, sessionId: 'chat', sandbox: 'read-only', initialMode: 'danger-full-access', effectiveMode: 'read-only' },
    { available: true, initialized: true, sessionId: 'chat', sandbox: 'read-only', initialMode: 'read-only', effectiveMode: 'workspace-write' },
  ])('rejects incomplete, failed or mismatched native initialization evidence: %j', result => {
    expect(() => assertChatPermissionsInitialized(result, 'chat', { sandbox: 'read-only', initialized: false })).toThrow()
  })

  it('provides a translated sandbox switch and native-policy explanation in all nine locales', () => {
    for (const locale of PRISM_LOCALE_CODES) for (const key of ['organizationSandbox', 'organizationSandboxHint', 'organizationPureSandboxHint', 'organizationPermissionPending', 'organizationPermissionRetry'] as const) {
      expect(translatePrism(locale, key)).not.toBe(key)
      expect(translatePrism(locale, key).length).toBeGreaterThan(5)
    }
    expect(translatePrism('en', 'organizationSandboxHint')).toContain('not a separate container')
  })
})

describe('authenticated read-only initialization status', () => {
  const token = 'a'.repeat(64)
  function request(overrides: { method?: string; url?: string; headers?: Record<string, string> } = {}) {
    let code = 0, body: unknown, headers: Record<string, unknown> = {}
    const req = { method: 'GET', url: '/prism-api/chat-permissions?sessionId=chat', ...overrides,
      headers: { host: '127.0.0.1:5195', origin: 'http://127.0.0.1:5195', 'sec-fetch-site': 'same-origin', 'x-prism-token': token, ...overrides.headers },
    } as IncomingMessage
    const res = { writeHead(status: number, value: Record<string, unknown>) { code = status; headers = value },
      end(value?: Buffer) { body = value && JSON.parse(value.toString()) },
    } as unknown as ServerResponse
    const status = vi.fn((sessionId: string) => ({ available: true, sessionId, initialized: false }))
    handleChatPermissionsRequest(req, res, token, status)
    return { code, body, headers, status }
  }
  it('only returns status under the same native Prism trust boundary and no-store headers', () => {
    const result = request()
    expect(result.code).toBe(200)
    expect(result.status).toHaveBeenCalledWith('chat')
    expect(result.headers['Cache-Control']).toBe('no-store')
    expect(result.body).toEqual({ available: true, initialized: false, sessionId: 'chat' })
  })
  it.each([
    [{ headers: { 'x-prism-token': 'wrong' } }, 401],
    [{ headers: { origin: 'http://evil.example' } }, 403],
    [{ headers: { 'sec-fetch-site': 'cross-site' } }, 403],
    [{ method: 'POST' }, 405],
    [{ url: '/prism-api/chat-permissions?sessionId=__proto__' }, 400],
  ] as const)('refuses invalid status requests without consulting session state', (options, code) => {
    const result = request(options)
    expect(result.code).toBe(code)
    expect(result.status).not.toHaveBeenCalled()
  })
})

function uiFixture(mode: PrismChatMode = 'pure') {
  let state = frozen(mode)
  state.sessionInstructions = {}; state.chatSessions = {}
  const listeners = new Set<() => void>(), sessionListeners = new Set<() => void>()
  let sessionState = { ids: ['code'], byId: { code: { blank: false, title: 'Code conversation' } } as Record<string, { blank: boolean; title: string }> }
  const organization = {
    getSnapshot: () => state,
    subscribe: (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener) } },
    mutate: vi.fn(async (change: (next: PrismOrganization) => PrismOrganization | void) => {
      const next = normalizePrismOrganization(state)
      state = normalizePrismOrganization(change(next) ?? next)
      for (const listener of listeners) listener()
    }),
  }
  const checkpoint = deferred<string>()
  const workspaces = { items: [{ workspaceId: 'workspace', title: 'Workspace', path: 'D:/test', sessionIds: ['code'] }], archivedSessionIds: [] }
  const current = { key: 'code' }
  const actions = {
    workspaces: { getSnapshot: () => workspaces, subscribe: () => () => {} },
    sessions: { getSnapshot: () => sessionState, subscribe: (listener: () => void) => { sessionListeners.add(listener); return () => { sessionListeners.delete(listener) } } },
    current: { getSnapshot: () => current, subscribe: () => () => {} },
    create: vi.fn(async (_workspace: string, id: string) => {
      expect(state.sessionInstructions[id]!.permissions).toMatchObject({ initialized: false })
      sessionState = { ids: [...sessionState.ids, id], byId: { ...sessionState.byId, [id]: { blank: false, title: 'New Chat' } } }
      for (const listener of sessionListeners) listener()
      await checkpoint.promise
      return id
    }),
    confirm: vi.fn(async (_id: string) => {}), open: vi.fn(), start: vi.fn(), menu: vi.fn(),
  }
  document.body.innerHTML = '<div data-sidebar-list-area></div>'
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ available: true, tools: [] }))))
  const view = render(createElement(NativeOrganization, {
    useStore: select => select({ settings: { enabled: true, sidebarStudio: 'on', projectPartitions: 'on' }, localeCode: 'en' }),
    organization, actions,
  }))
  return { view, actions, checkpoint, organization, state: () => state }
}

describe('Chat creation UI admission', () => {
  it('persists policy before native creation, hides the uninitialized native row and opens only after confirmation and the admission save', async () => {
    const f = uiFixture()
    fireEvent.click(await screen.findByRole('button', { name: 'New conversation · Test project' }))
    await waitFor(() => { expect(f.actions.create).toHaveBeenCalledTimes(1) })
    const id = f.actions.create.mock.calls[0]![1]
    expect(f.state().sessionInstructions[id]!.permissions).toEqual({ sandbox: 'read-only', initialized: false })
    expect(document.querySelector(`[data-prism-org-session="${id}"]`)).toBeNull()
    expect(f.actions.open).not.toHaveBeenCalled()
    await act(async () => { f.checkpoint.resolve(id) })
    await waitFor(() => { expect(f.actions.open).toHaveBeenCalledWith(id) })
    expect(f.state().sessionInstructions[id]!.permissions!.initialized).toBe(true)
    expect(document.querySelector(`[data-prism-org-session="${id}"]`)).not.toBeNull()
  })

  it('shows initialization failure, keeps the native row closed and can confirm the same identity on retry', async () => {
    const f = uiFixture()
    fireEvent.click(await screen.findByRole('button', { name: 'New conversation · Test project' }))
    await waitFor(() => { expect(f.actions.create).toHaveBeenCalledTimes(1) })
    const id = f.actions.create.mock.calls[0]![1]
    await act(async () => { f.checkpoint.reject(new Error('Native sandbox verification failed')) })
    expect((await screen.findByRole('alert')).textContent).toContain('Native sandbox verification failed')
    expect(f.actions.open).not.toHaveBeenCalled()
    expect(document.querySelector(`[data-prism-org-session="${id}"]`)).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Retry permission verification and open' }))
    await waitFor(() => { expect(f.actions.open).toHaveBeenCalledWith(id) })
    expect(f.actions.confirm).toHaveBeenCalledWith(id)
    expect(f.actions.create).toHaveBeenCalledTimes(1)
  })

  it('does not open when the admission acknowledgement cannot be persisted', async () => {
    const f = uiFixture()
    fireEvent.click(await screen.findByRole('button', { name: 'New conversation · Test project' }))
    await waitFor(() => { expect(f.actions.create).toHaveBeenCalledTimes(1) })
    const id = f.actions.create.mock.calls[0]![1]
    f.organization.mutate.mockRejectedValueOnce(new Error('Organization persistence failed'))
    await act(async () => { f.checkpoint.resolve(id) })
    expect((await screen.findByRole('alert')).textContent).toContain('Organization persistence failed')
    expect(f.actions.open).not.toHaveBeenCalled()
    expect(f.state().sessionInstructions[id]!.permissions!.initialized).toBe(false)
  })

  it('exposes an independent default-on Spark sandbox switch and snapshots the saved opt-out for the next session', async () => {
    const f = uiFixture('spark')
    fireEvent.click(await screen.findByRole('button', { name: 'Spark · Session policy' }))
    const toggle = screen.getByRole<HTMLInputElement>('checkbox', { name: 'Tighten the native Spark file sandbox' })
    expect(toggle.checked).toBe(true)
    fireEvent.click(toggle)
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => { expect(f.state().chatPolicy.spark.sandbox).toBe(false) })
    fireEvent.click(screen.getByRole('button', { name: 'New conversation · Test project' }))
    await waitFor(() => { expect(f.actions.create).toHaveBeenCalledTimes(1) })
    const id = f.actions.create.mock.calls[0]![1]
    expect(f.state().sessionInstructions[id]!.permissions).toEqual({ sandbox: 'inherit', initialized: false })
    await act(async () => { f.checkpoint.resolve(id) })
  })
})

const nativeModules = process.env.PRISM_NATIVE_NODE_MODULES ?? 'D:/应用/DeepSeek harness/resources/app/dsh/node_modules'
const nativePackage = join(nativeModules, '@deepseek-ai/dsh-sandbox-policy/package.json')
describe('installed native public setter contract (no Host or service)', () => {
  it('keeps the original writer when available and refuses to initialize without a public writer', async () => {
    const appendPluginRecord = vi.fn(), load = vi.fn(async () => ({}))
    expect(await sessionRecordWriter({ appendPluginRecord }, load)).toBe(appendPluginRecord)
    expect(load).not.toHaveBeenCalled()
    await expect(sessionRecordWriter({}, load)).rejects.toThrow('writer unavailable')
  })
  it.skipIf(!existsSync(nativePackage))('calls the actual exported setter with (Session, mode), which appends exactly sandbox/mode', async () => {
    const requireNative = createRequire(nativePackage)
    // Use Node's loader for the installed ESM package; no application, profile or service is started.
    const native = await import(/* @vite-ignore */ pathToFileURL(requireNative.resolve('@deepseek-ai/dsh-sandbox-policy')).href)
    const session = new TestSession('native-contract')
    native.setSandboxMode(session, 'read-only')
    expect(session.append.mock.calls).toEqual([['sandbox/mode', { mode: 'read-only' }]])
    expect(session.mode).toBe('read-only')
  })

  it.skipIf(!existsSync(nativePackage))('persists the initialization receipt through the actual public plugin-record writer', async () => {
    const requireNative = createRequire(nativePackage)
    const load = (name: string) => import(/* @vite-ignore */ pathToFileURL(requireNative.resolve(name)).href)
    const types = await load('@deepseek-ai/dsh-session')
    const native = types.appendPluginRecord ? types : await load('@deepseek-ai/dsh-session-store')
    const append = await sessionRecordWriter(types, async () => native)
    const id = types.SessionId('session-native-receipt')
    const session = native.Session.create ? native.Session.create(id) : native.Session.fromData(
      new (await load('@deepseek-ai/dsh-session-data')).ArraySessionData(
        types.checkSessionLog(id, types.buildSessionHeader(id), undefined, undefined, 'snapshot')),
      { mode: 'create' })
    const receipt: ChatPermissionReceipt = { version: 1, sessionId: session.id, sandbox: 'inherit', initialMode: 'read-only' }
    append(session, CHAT_PERMISSION_RECORD, receipt)
    // Only the test inspects a detached native Session's log; production reads use sessionQuery.
    const record = native.pluginRecordOf(session.snapshotEvents().at(-1))
    expect(record).toMatchObject({ type: CHAT_PERMISSION_RECORD, data: receipt })
  })

  it('typechecks the standalone Host policy adapter without a Harness runtime dependency', () => {
    const options: ts.CompilerOptions = { target: ts.ScriptTarget.ES2024, module: ts.ModuleKind.ESNext, moduleResolution: ts.ModuleResolutionKind.Bundler,
      strict: true, skipLibCheck: true, noEmit: true, allowImportingTsExtensions: true, types: ['node'] }
    const program = ts.createProgram([join(process.cwd(), 'src/theme/host/chat-permissions.ts')], options)
    const errors = ts.getPreEmitDiagnostics(program).map(error => `${error.file?.fileName ?? ''}: ${ts.flattenDiagnosticMessageText(error.messageText, '\n')}`)
    expect(errors).toEqual([])
  })
})
