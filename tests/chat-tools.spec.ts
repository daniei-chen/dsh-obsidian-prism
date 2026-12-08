import { describe, expect, it } from 'vitest'
import { chatToolAllowed, defaultChatTools, normalizeChatTools } from '../src/theme/shared/chat-tools.ts'
import { normalizePrismOrganization, snapshotChatInstructions } from '../src/theme/shared/organization.ts'
import { installChatTools } from '../src/theme/host/chat-tools.ts'

describe('native Chat capability snapshots', () => {
  it('keeps old sessions unrestricted and freezes independent Pure/Spark tools for new sessions', () => {
    const state = normalizePrismOrganization({ sessionInstructions: { legacy: { mode: 'pure', instructions: 'old' } } })
    expect(state.sessionInstructions.legacy.tools).toBeUndefined()
    state.sessionInstructions.pure = snapshotChatInstructions(state, 'pure')
    state.sessionInstructions.spark = snapshotChatInstructions(state, 'spark')
    state.chatPolicy.pure.tools.webSearch = false
    state.chatPolicy.spark.tools.allowedMcpTools.push('mcp__qa__probe')
    expect(state.sessionInstructions.pure.tools!.webSearch).toBe(true)
    expect(state.sessionInstructions.spark.tools!.allowedMcpTools).toEqual([])
    expect(chatToolAllowed(state.sessionInstructions.pure.tools!, 'read')).toBe(false)
    expect(chatToolAllowed(state.sessionInstructions.spark.tools!, 'read')).toBe(true)
    expect(chatToolAllowed(state.sessionInstructions.spark.tools!, 'schedule_create')).toBe(true)
  })
  it('does not accept wildcard, truncated, prototype, reserved transport or misclassified names', () => {
    const policy = normalizeChatTools({ webSearch: 'true', fileAccess: true, schedule: true,
      allowedTools: ['bash', 'bash', '*', 'read', 'mcp__qa__probe', '__proto__', 'run_code', 'x'.repeat(129)],
      allowedMcpTools: ['mcp__qa__probe', 'mcp__qa__probe_other', 'bash'],
    }, 'pure')
    expect(policy).toEqual({ webSearch: false, fileAccess: false, schedule: false, keepUserRules: false, zeroTools: false,
      allowedTools: ['bash'], allowedMcpTools: ['mcp__qa__probe', 'mcp__qa__probe_other'] })
    expect(chatToolAllowed(policy, 'mcp__qa__probe')).toBe(true)
    expect(chatToolAllowed(policy, 'mcp__qa__probe_extra')).toBe(false)
    expect(chatToolAllowed(policy, 'web_search')).toBe(false)
    expect(chatToolAllowed(policy, 'bash')).toBe(true)
    expect(chatToolAllowed({ ...policy, zeroTools: true }, 'bash')).toBe(false)
    expect(chatToolAllowed({ ...policy, zeroTools: true }, 'run_code')).toBe(false)
    expect(normalizeChatTools(null, 'spark').allowedTools).toEqual([])
    expect(normalizeChatTools({ allowedTools: Array.from({ length: 100 }, (_, i) => `qa_${i}`) }, 'spark').allowedTools).toHaveLength(64)
  })
  it('does not turn a damaged new session snapshot into the more permissive mode defaults', () => {
    const state = normalizePrismOrganization({ sessionInstructions: { s1: { mode: 'spark', tools: null } } })
    expect(state.sessionInstructions.s1.tools).toEqual({ webSearch: false, fileAccess: false, schedule: false,
      keepUserRules: false, zeroTools: false, allowedTools: [], allowedMcpTools: [] })
    expect(state.chatPolicy.spark.tools).toEqual(defaultChatTools('spark'))
  })
})

describe('native tool policy lifecycle and admission', () => {
  function fixture() {
    const listeners = new Map<string, ((...args: any[]) => any)[]>()
    const masks = new Map<object, string[]>()
    const agents: any[] = []
    const names = ['web_search', 'web_fetch', 'read', 'write', 'schedule_create', 'bash', 'mcp__qa__probe']
    let guard: ((exec: any) => string | undefined) | undefined
    const emit = (name: string, ...args: any[]) => { for (const listener of [...listeners.get(name) ?? []]) listener(...args) }
    const add = (id: string) => {
      const agent = { session: { id }, ctx: { tools: { restrict: ({ allow }: { allow: string[] }) => {
        masks.set(agent, allow); emit('tools/change')
        return () => { masks.delete(agent); emit('tools/change') }
      } } } }
      agents.push(agent); emit('agent/created', { agent }); return agent
    }
    const ctx = {
      agents: { list: () => agents },
      tools: { definitions: () => names.map(name => ({ name })), guard: (fn: typeof guard) => { guard = fn; return () => { guard = undefined } } },
      on(name: string, callback: (...args: any[]) => any, options?: { prepend: boolean }) {
        const list = listeners.get(name) ?? []; listeners.set(name, list)
        if (options?.prepend) list.unshift(callback); else list.push(callback)
        return () => { const i = list.indexOf(callback); if (i >= 0) list.splice(i, 1) }
      },
    }
    return { ctx, add, masks, names, emit, agents, listeners, blocked: (name: string, agent?: any, args?: unknown) => guard?.({ name, agent, arguments: args }) }
  }
  it('restricts global declarations, guards scoped/hallucinated calls and reapplies after tool registration changes', () => {
    const f = fixture(), state = normalizePrismOrganization({})
    state.sessionInstructions.chat = snapshotChatInstructions(state, 'pure')
    let raw = JSON.stringify(state)
    const code = f.add('code'), chat = f.add('chat'), legacy = f.add('legacy')
    const policy = installChatTools(f.ctx, () => raw)
    expect(f.masks.has(code)).toBe(false); expect(f.masks.has(legacy)).toBe(false)
    expect(f.masks.get(chat)).toEqual(['web_fetch', 'web_search'])
    expect(f.blocked('bash', chat)).toContain('blocks tool')
    expect(f.blocked('mcp__qa__probe', chat)).toContain('blocks tool')
    expect(f.blocked('scoped_tool_not_in_global_registry', chat)).toContain('blocks tool')
    expect(f.blocked('bash', code)).toBeUndefined()
    expect(f.blocked('bash')).toBeUndefined()
    state.chatPolicy.pure.tools.webSearch = false; raw = JSON.stringify(state)
    f.emit('tools/change')
    expect(f.masks.get(chat)).toContain('web_search')
    f.names.push('new_tool'); f.emit('tools/change')
    expect(f.masks.get(chat)).not.toContain('new_tool')
    f.names.splice(f.names.indexOf('web_fetch'), 1); f.emit('tools/change')
    expect(f.masks.get(chat)).toEqual(['web_search'])
    const fresh = f.add('other-chat')
    expect(f.masks.has(fresh)).toBe(false)
    f.agents.splice(f.agents.indexOf(chat), 1); f.emit('agent/disposed', { agent: chat })
    expect(f.masks.has(chat)).toBe(false)
    policy.dispose(); policy.dispose()
    expect(f.blocked('bash', chat)).toBeUndefined()
    expect([...f.listeners.values()].flat()).toEqual([])
  })
  it('removes only attributed AGENTS context from a new step while retaining the prompt and native operational facts', async () => {
    const f = fixture(), state = normalizePrismOrganization({})
    state.chatPolicy.spark.tools.keepUserRules = false
    state.sessionInstructions.chat = snapshotChatInstructions(state, 'spark')
    const chat = f.add('chat'), code = f.add('code')
    const policy = installChatTools(f.ctx, () => JSON.stringify(state))
    const hook = f.listeners.get('agent/pre-step')![0]
    const user = { source: { kind: 'user' }, content: ['prompt'] }
    const rules = { source: { kind: 'agent-instructions' }, content: ['AGENTS'] }
    const runtime = { source: { kind: 'runtime-context' }, content: ['native sandbox + approval'] }
    const next = async () => ({ kind: 'enter', messages: [user, rules, runtime], startsRequestSeries: true })
    expect(await hook({ agent: chat }, next)).toEqual({ kind: 'enter', messages: [user, runtime], startsRequestSeries: true })
    expect(await hook({ agent: code }, next)).toEqual(await next())
    expect(await hook({ agent: chat }, async () => ({ kind: 'reject' }))).toEqual({ kind: 'reject' })
    expect(f.blocked('schedule_create', chat, { target: 'this_session' })).toBeUndefined()
    expect(f.blocked('schedule_create', chat, { target: 'new_once' })).toContain('this_session')
    expect(f.blocked('schedule_edit', chat, { target: 'new' })).toContain('this_session')
    expect(f.blocked('schedule_edit', chat, { action: 'update', active: true })).toContain('this_session')
    expect(f.blocked('schedule_edit', chat, { action: 'delete' })).toBeUndefined()
    expect(f.blocked('schedule_create', code, { target: 'new' })).toBeUndefined()
    policy.dispose(); expect(f.masks.size).toBe(0)
  })
  it('reads a retained preset above the current agent mask and leases a cold default catalog without creating an Agent', async () => {
    const f = fixture(), parent = {}, leaseKey = {}, reads: (object | undefined)[] = []
    let released = 0
    const scopedContext = {
      ...f.ctx,
      tools: { ...f.ctx.tools, definitions(scope?: object) {
        reads.push(scope)
        return (scope === parent || scope === leaseKey ? ['read', 'web_fetch', 'prism_probe'] : []).map(name => ({ name }))
      } },
      get: () => ({ acquireScope: async () => ({ key: leaseKey, async [Symbol.asyncDispose]() { released++ } }) }),
    }
    const state = normalizePrismOrganization({})
    state.sessionInstructions.chat = snapshotChatInstructions(state, 'pure')
    const chat = f.add('chat')
    const policy = installChatTools(scopedContext, () => JSON.stringify(state), () => parent)
    expect(f.masks.get(chat)).toEqual(['web_fetch'])
    const catalog = await policy.catalog()
    expect(catalog).toEqual({ available: true, tools: [{ name: 'prism_probe', kind: 'other' }, { name: 'read', kind: 'file' }, { name: 'web_fetch', kind: 'web' }] })
    expect(released).toBe(1)
    expect(reads).toContain(parent); expect(reads).toContain(leaseKey)
    expect(f.agents).toHaveLength(1)
    policy.dispose()
    expect(await policy.catalog()).toEqual({ available: false, tools: [] })
  })
})
