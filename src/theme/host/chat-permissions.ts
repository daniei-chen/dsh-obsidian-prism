/** One-time native file-policy initialization, before AgentLoop releases queued input. */
import type { IncomingMessage, ServerResponse } from 'node:http'
import { constantTimeTokenMatch, isTrustedLoopbackRequest, sendPrismJson } from './path-guard.ts'
import { normalizePrismOrganization, PRISM_CHAT_PERMISSION_COMMAND, type PrismChatPermissionStatus, type PrismChatSandbox, type PrismNativeSandboxMode } from '../shared/organization.ts'

export const CHAT_PERMISSION_RECORD = 'plugin:dsh-obsidian-prism/chat-permissions' as const
export interface ChatPermissionReceipt {
  version: 1
  sessionId: string
  sandbox: PrismChatSandbox
  initialMode: PrismNativeSandboxMode
}

/** Structural public Host ports; no Session files, private registries or replacement persistence. */
interface PermissionContext<S extends { readonly id: string }> {
  agents: { list(): { session: S }[] }
  sandboxPolicy: { resolve(request: { session: S }): { mode: PrismNativeSandboxMode } }
  sessions: { flush(session: S): Promise<boolean> }
  commands: { register(definition: {
    name: string; description: string; recordInput: false
    handler(invocation: { agent: { session: S }; signal: AbortSignal; rawInput: string }): Promise<{ kind: 'success' } | { kind: 'error'; text: string }>
  }): () => void }
  sessionQuery: { readSession(id: S['id']): Promise<{ events: readonly { type: string; ignorable?: boolean; data: unknown }[] }> }
  on(name: string, callback: (...args: any[]) => any, options?: { prepend: boolean }): () => void
}
interface PermissionWrites<S> {
  setSandboxMode(session: S, mode: Exclude<PrismChatSandbox, 'inherit'>): void
  appendInitialization(session: S, receipt: ChatPermissionReceipt): void
}
const isMode = (mode: unknown): mode is PrismNativeSandboxMode => mode === 'read-only' || mode === 'workspace-write' || mode === 'danger-full-access'
const admits = (sandbox: PrismChatSandbox, mode: PrismNativeSandboxMode) => sandbox === 'inherit' || mode === 'read-only'
  || sandbox === 'workspace-write' && mode === 'workspace-write'

/** A joining caller may cancel its wait without cancelling the initialization owner's work. */
async function waitForInitialization(operation: Promise<void>, signal?: AbortSignal): Promise<void> {
  signal?.throwIfAborted()
  if (!signal) return operation
  let onAbort!: () => void
  try {
    await Promise.race([operation, new Promise<never>((_resolve, reject) => {
      onAbort = () => { reject(signal.reason) }
      signal.addEventListener('abort', onAbort, { once: true })
    })])
  } finally { signal.removeEventListener('abort', onAbort) }
}

export function installChatPermissions<S extends { readonly id: string }>(ctx: PermissionContext<S>, read: () => string, writes: PermissionWrites<S>) {
  const inFlight = new WeakMap<S, Promise<void>>()
  const completed = new WeakMap<S, ChatPermissionReceipt>()
  const failures = new WeakMap<S, string>()
  let previous: string | undefined
  let organization = normalizePrismOrganization({})
  let disposed = false
  const policyFor = (session: S) => {
    const raw = read()
    if (raw !== previous) { organization = normalizePrismOrganization(raw); previous = raw }
    return organization.sessionInstructions[session.id]?.permissions
  }
  const assertCurrent = (session: S, sandbox: PrismChatSandbox, signal?: AbortSignal) => {
    signal?.throwIfAborted()
    if (disposed) throw new Error('Prism Chat permission initializer is unavailable.')
    // An ID lookup may outlive the original live Session. Never write to a detached or replaced object.
    if (!ctx.agents.list().some(agent => agent.session === session)) throw new Error('The Chat session is no longer live.')
    if (policyFor(session)?.sandbox !== sandbox) throw new Error('The Chat permission policy changed during initialization.')
  }
  const initialize = async (session: S, signal?: AbortSignal): Promise<void> => {
    signal?.throwIfAborted()
    const policy = policyFor(session)
    if (!policy) return
    assertCurrent(session, policy.sandbox, signal)
    const receipt = completed.get(session)
    if (receipt) {
      if (receipt.sandbox !== policy.sandbox) throw new Error('The Chat permission policy changed after initialization.')
      return
    }
    const old = inFlight.get(session)
    if (old) {
      await waitForInitialization(old, signal)
      assertCurrent(session, policy.sandbox, signal)
      return
    }
    const operation = (async () => {
      // Read through the public query boundary; deprecated synchronous Session log readers are unnecessary.
      const { events } = await ctx.sessionQuery.readSession(session.id)
      assertCurrent(session, policy.sandbox, signal)
      const record = events.findLast(event => event.type === CHAT_PERMISSION_RECORD && event.ignorable === true)
      let receipt: ChatPermissionReceipt
      if (record) {
        const saved = record.data as Partial<ChatPermissionReceipt> | null
        if (!saved || saved.version !== 1 || saved.sessionId !== session.id || saved.sandbox !== policy.sandbox
          || !isMode(saved.initialMode) || !admits(policy.sandbox, saved.initialMode)) {
          throw new Error('The saved Chat sandbox initialization receipt is invalid.')
        }
        receipt = saved as ChatPermissionReceipt
        // A durable receipt wins over current preferences and later user changes to native permissions.
      } else {
        const before = ctx.sandboxPolicy.resolve({ session }).mode
        if (!isMode(before)) throw new Error('Harness returned an unsupported sandbox mode.')
        const target = policy.sandbox === 'inherit' ? before : policy.sandbox === 'read-only' || before === 'read-only' ? 'read-only' : 'workspace-write'
        if (policy.sandbox !== 'inherit') writes.setSandboxMode(session, target as Exclude<PrismChatSandbox, 'inherit'>)
        const effective = ctx.sandboxPolicy.resolve({ session }).mode
        if (effective !== target) throw new Error('Harness did not apply the requested Chat sandbox mode.')
        receipt = { version: 1, sessionId: session.id, sandbox: policy.sandbox, initialMode: effective }
        writes.appendInitialization(session, receipt)
      }
      // Native append is buffered. Do not report success before its owning persistence checkpoint succeeds.
      if (!await ctx.sessions.flush(session)) throw new Error('Harness has no Chat session durability checkpoint.')
      assertCurrent(session, policy.sandbox, signal)
      completed.set(session, receipt)
      failures.delete(session)
    })().catch(error => {
      failures.set(session, error instanceof Error ? error.message : String(error))
      throw error
    }).finally(() => { inFlight.delete(session) })
    inFlight.set(session, operation)
    // The owner must drain native reads/flush before creation teardown; these public calls have no cancellation port.
    await operation
    assertCurrent(session, policy.sandbox, signal)
  }
  const offCreated = ctx.on('agent/created', async ({ agent, signal }) => { await initialize(agent.session, signal) }, { prepend: true })
  // Also fences a pending snapshot when the plugin is loaded into an already live agent.
  const offStep = ctx.on('agent/pre-step', async ({ agent, signal }, next) => {
    await initialize(agent.session, signal)
    signal?.throwIfAborted()
    const policy = policyFor(agent.session)
    // A later creation listener must not widen a still-unadmitted session before its first send.
    if (policy && !policy.initialized && !admits(policy.sandbox, ctx.sandboxPolicy.resolve({ session: agent.session }).mode)) {
      throw new Error('The effective Chat sandbox mode no longer satisfies its initialization policy.')
    }
    return next()
  }, { prepend: true })
  // The native command's Agent lookup activates a cold Session before its handler runs.
  // Client Session.ready only opens history and cannot provide that activation guarantee.
  const offCommand = ctx.commands.register({
    name: PRISM_CHAT_PERMISSION_COMMAND.slice(1), description: 'Verify native Chat file permissions.', recordInput: false,
    async handler({ agent, signal, rawInput }) {
      if (rawInput.trim() || !policyFor(agent.session)) return { kind: 'error', text: 'This command requires a snapshotted Prism Chat session.' }
      await initialize(agent.session, signal)
      signal.throwIfAborted()
      return { kind: 'success' }
    },
  })
  return {
    status(sessionId: string): PrismChatPermissionStatus {
      const session = ctx.agents.list().find(agent => agent.session.id === sessionId)?.session
      const policy = session && policyFor(session)
      const receipt = session && completed.get(session)
      if (disposed || !session || !policy || !receipt || receipt.sandbox !== policy.sandbox) return {
        available: !disposed, sessionId, initialized: false,
        error: session && failures.get(session) || 'Chat sandbox initialization has not completed.',
      }
      try {
        const effectiveMode = ctx.sandboxPolicy.resolve({ session }).mode
        if (!isMode(effectiveMode)) throw new Error('Harness returned an unsupported sandbox mode.')
        return { available: true, sessionId, initialized: true, sandbox: receipt.sandbox, initialMode: receipt.initialMode, effectiveMode }
      } catch (error) {
        return { available: true, sessionId, initialized: false, error: error instanceof Error ? error.message : String(error) }
      }
    },
    dispose() { disposed = true; offCreated(); offStep(); offCommand() },
  }
}

/** A read-only result endpoint using the same trust and per-boot token checks as PrismHostGateway. */
export function handleChatPermissionsRequest(req: IncomingMessage, res: ServerResponse, token: string,
  status: (sessionId: string) => PrismChatPermissionStatus): void {
  if (!isTrustedLoopbackRequest(req)) { sendPrismJson(res, 403, { error: 'Forbidden host or cross-site origin' }); return }
  if (req.method === 'OPTIONS') { res.writeHead(204, { 'Referrer-Policy': 'no-referrer' }); res.end(); return }
  const url = new URL(req.url ?? '/', 'http://127.0.0.1')
  const header = typeof req.headers['x-prism-token'] === 'string' ? req.headers['x-prism-token'].trim() : ''
  if (!constantTimeTokenMatch(token, header || url.searchParams.get('token') || '')) { sendPrismJson(res, 401, { error: 'Unauthorized' }); return }
  if (req.method !== 'GET') { sendPrismJson(res, 405, { error: 'Method not allowed' }); return }
  const sessionId = url.searchParams.get('sessionId') ?? ''
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(sessionId) || ['__proto__', 'constructor', 'prototype'].includes(sessionId)) {
    sendPrismJson(res, 400, { error: 'Invalid Chat session identity' }); return
  }
  sendPrismJson(res, 200, status(sessionId))
}
