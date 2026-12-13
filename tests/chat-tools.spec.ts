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
      allowedTools: ['bash', 'bash', '*', 'read', 'mcp__qa__probe', '__proto__', 'run_code', 'x'.repeat(129), 'subagent', 'send_message', 'list_mcp_resources'],
      allowedMcpTools: ['mcp__qa__probe', 'mcp__qa__probe_other', 'bash'],
      allowedMcpServers: ['qa', 'qa', 'qa__other', '*', 'x'.repeat(33), '__proto__'],
    }, 'pure')
    expect(policy).toEqual({ webSearch: false, fileAccess: false, schedule: false, keepUserRules: false, zeroTools: false,
      allowedTools: [], allowedMcpTools: ['mcp__qa__probe', 'mcp__qa__probe_other'], allowedMcpServers: ['qa', 'qa__other'] })
    expect(chatToolAllowed(policy, 'mcp__qa__probe')).toBe(true)
    expect(chatToolAllowed(policy, 'mcp__qa__probe_extra')).toBe(false)
    expect(chatToolAllowed(policy, 'web_search')).toBe(false)
    expect(chatToolAllowed(policy, 'bash')).toBe(false)
    expect(chatToolAllowed(normalizeChatTools({ allowedTools: ['bash', 'pwsh'] }, 'spark'), 'pwsh')).toBe(true)
    expect(chatToolAllowed({ ...policy, zeroTools: true }, 'bash')).toBe(false)
    expect(chatToolAllowed({ ...policy, zeroTools: true }, 'run_code')).toBe(false)
    expect(normalizeChatTools(null, 'spark').allowedTools).toEqual([])
    expect(normalizeChatTools({ allowedTools: Array.from({ length: 100 }, (_, i) => `qa_${i}`) }, 'spark').allowedTools).toHaveLength(64)
  })
  it('does not turn a damaged new session snapshot into the more permissive mode defaults', () => {
    const state = normalizePrismOrganization({ sessionInstructions: { s1: { mode: 'spark', tools: null } } })
    expect(state.sessionInstructions.s1.tools).toEqual({ webSearch: false, fileAccess: false, schedule: false,
      keepUserRules: false, zeroTools: false, allowedTools: [], allowedMcpTools: [], allowedMcpServers: [] })
    expect(state.chatPolicy.spark.tools).toEqual(defaultChatTools('spark'))
  })
  it('always denies built-in delegation, including forged allowlists, while server grants never allow MCP tool prefixes', () => {
    const tools = { ...defaultChatTools('spark'), allowedTools: ['subagent', 'subagent_fork', 'send_message', 'team_task_create', 'skill', 'workflow', 'plugin_manager'], allowedMcpServers: ['qa'] }
    for (const name of ['subagent', 'subagent_fork', 'send_message', 'wait_agent', 'list_agents', 'interrupt_agent', 'list_subagent_models', 'team_task_create', 'team_task_list', 'team_task_get', 'team_task_update', 'skill', 'workflow', 'plugin_manager']) {
      expect(chatToolAllowed(tools, name)).toBe(false)
    }
    expect(chatToolAllowed(tools, 'list_mcp_resources')).toBe(true)
    expect(chatToolAllowed(tools, 'mcp__qa__read')).toBe(false)
    expect(chatToolAllowed({ ...tools, zeroTools: true }, 'list_mcp_resources')).toBe(false)
    expect(normalizeChatTools({}, 'spark').allowedMcpServers).toEqual([])
    // A server identity is independent of the reserved PTC transport tool name.
    expect(normalizeChatTools({ allowedMcpServers: ['run_code'], allowedTools: ['run_code'] }, 'spark'))
      .toMatchObject({ allowedMcpServers: ['run_code'], allowedTools: [] })
  })
})

describe('native tool policy lifecycle and admission', () => {
  function fixture() {
    type Definition = { readonly name: string; execute?: () => string }
    type Registration = { definition: Definition }
    const listeners = new Map<string, ((...args: any[]) => any)[]>()
    const masks = new Map<object, string[]>()
    const parents = new Map<object, object>()
    const registry = new Map<object | undefined, Map<string, Registration>>([[undefined, new Map()]])
    const agents: any[] = []
    let guard: ((exec: any) => string | undefined) | undefined
    const emit = (name: string, ...args: any[]) => { for (const listener of [...listeners.get(name) ?? []]) listener(...args) }
    const register = (value: string | Definition, scope?: object) => {
      const definition = typeof value === 'string' ? { name: value } : value
      const layer = registry.get(scope) ?? new Map<string, Registration>(); registry.set(scope, layer)
      if (layer.has(definition.name)) throw new Error(`duplicate fixture tool ${definition.name}`)
      const registration = { definition }; layer.set(definition.name, registration); emit('tools/change')
      return () => {
        if (layer.get(definition.name) !== registration) return
        layer.delete(definition.name); emit('tools/change')
      }
    }
    const remove = (name: string, scope?: object) => { registry.get(scope)?.delete(name); emit('tools/change') }
    const view = (scope?: object): Map<string, Registration> => {
      if (scope === undefined) return new Map(registry.get(undefined))
      const visible = view(parents.get(scope)), mask = masks.get(scope)
      if (mask) for (const name of visible.keys()) if (!mask.includes(name)) visible.delete(name)
      // Match the public native restriction contract: an own registration is never filtered by this mask.
      for (const [name, registration] of registry.get(scope) ?? []) visible.set(name, registration)
      return visible
    }
    const resolve = (agent: object, names?: string[]) => {
      const admitted = view(agent)
      if (names) for (const name of admitted.keys()) if (!names.includes(name)) admitted.delete(name)
      let closed = false
      return { dispose() { closed = true }, view(scope: object | undefined): ReadonlyMap<string, Definition> {
        const visible = new Map<string, Definition>()
        if (closed || scope !== agent) return visible
        const current = view(agent)
        for (const [name, registration] of admitted) if (current.get(name) === registration) visible.set(name, registration.definition)
        return visible
      } }
    }
    for (const name of ['web_search', 'web_fetch', 'read', 'write', 'schedule_create', 'schedule_edit', 'bash', 'mcp__qa__probe',
      'mcp__qa__nested__read', 'list_mcp_resources', 'list_mcp_resource_templates', 'read_mcp_resource']) register(name)
    const add = (id: string, parent?: object) => {
      const agent = { session: { id }, ctx: { tools: { restrict: ({ allow }: { allow: string[] }) => {
        masks.set(agent, allow); emit('tools/change')
        return () => { masks.delete(agent); emit('tools/change') }
      } } } }
      if (parent) parents.set(agent, parent)
      agents.push(agent); emit('agent/created', { agent }); return agent
    }
    const ctx = {
      agents: { list: () => agents },
      tools: {
        definitions: (scope?: object) => [...view(scope).values()].map(registration => registration.definition),
        get: (name: string, scope?: object, toolSet?: ReturnType<typeof resolve>) => toolSet === undefined
          ? view(scope).get(name)?.definition : toolSet.view(scope).get(name),
        guard: (fn: typeof guard) => { guard = fn; return () => { guard = undefined } },
      },
      on(name: string, callback: (...args: any[]) => any, options?: { prepend: boolean }) {
        const list = listeners.get(name) ?? []; listeners.set(name, list)
        if (options?.prepend) list.unshift(callback); else list.push(callback)
        return () => { const i = list.indexOf(callback); if (i >= 0) list.splice(i, 1) }
      },
    }
    return { ctx, add, masks, register, remove, resolve, registry, parentOf: (agent: object) => parents.get(agent), emit, agents, listeners,
      admitted: (name: string, agent: object, definition?: Definition) => guard?.({ name, agent, definition }),
      blocked: (name: string, agent?: any, args?: unknown, toolSet?: ReturnType<typeof resolve>) => guard?.({ name, agent, arguments: args, toolSet }) }
  }
  it('uses the rc.1 scoped root and refuses a replaced or missing captured definition', async () => {
    const f = fixture(), state = normalizePrismOrganization({}), parent = {}
    state.sessionInstructions.chat = snapshotChatInstructions(state, 'pure')
    const chat = f.add('chat', parent), code = f.add('code')
    const root = { get: f.ctx.tools.get, guard: f.ctx.tools.guard,
      getAll(scope?: object) { expect(this).toBe(root); return f.ctx.tools.definitions(scope) } }
    const policy = installChatTools({ ...f.ctx, tools: root }, () => JSON.stringify(state), f.parentOf)
    const web = root.get('web_search', parent)!
    expect((await policy.catalog()).available).toBe(true)
    expect(f.masks.get(chat)).toEqual(['web_fetch','web_search'])
    expect(f.admitted('web_search', chat, web)).toBeUndefined()
    expect(f.admitted('web_search', chat)).toContain('blocks tool')
    f.remove('web_search'); f.register('web_search')
    expect(f.admitted('web_search', chat, web)).toContain('blocks tool')
    expect(f.admitted('web_search', chat, root.get('web_search', chat))).toBeUndefined()
    expect(f.admitted('bash', code)).toBeUndefined()
    policy.dispose()
  })
  it('closes only Chat while the current root is retired, releases the preset and recovers on tools/change', async () => {
    const f = fixture(), state = normalizePrismOrganization({}), key = {}
    state.sessionInstructions.chat = snapshotChatInstructions(state, 'pure')
    const chat = f.add('chat', key), code = f.add('code')
    let unavailable = true, fallbacks = 0, releases = 0
    const tools = { ...f.ctx.tools,
      definitions() { fallbacks++; return [] },
      getAll(scope?: object) { if (unavailable) throw new Error('Root unavailable'); return f.ctx.tools.definitions(scope) } }
    const policy = installChatTools({ ...f.ctx, tools, get: () => ({ acquireScope: async () => ({
      key, async [Symbol.asyncDispose]() { releases++ },
    }) }) }, () => JSON.stringify(state), f.parentOf)
    expect(await policy.catalog()).toEqual({ available: false, tools: [] })
    expect(f.masks.get(chat)).toEqual([])
    expect(f.admitted('run_code', chat)).toContain('unavailable')
    expect(f.admitted('run_code', code)).toBeUndefined()
    expect(fallbacks).toBe(0)
    expect(releases).toBe(1)
    unavailable = false
    f.emit('tools/change')
    expect(f.masks.get(chat)).toContain('web_search')
    expect(f.admitted('web_search', chat, tools.get('web_search', chat))).toBeUndefined()
    policy.dispose()
  })
  it('does not turn a program-only root into permission for undeclared nested tools', async () => {
    const f = fixture(), state = normalizePrismOrganization({}), entry = { name:'run_code' }
    state.sessionInstructions.chat = snapshotChatInstructions(state, 'pure')
    const chat = f.add('chat')
    const tools = { getAll: () => [entry], get: (name: string) => name === entry.name ? entry : undefined, guard: f.ctx.tools.guard }
    const policy = installChatTools({ ...f.ctx, tools }, () => JSON.stringify(state))
    expect((await policy.catalog()).tools).toEqual([])
    expect(f.masks.get(chat)).toEqual([])
    expect(f.admitted('run_code', chat, entry)).toBeUndefined()
    expect(f.admitted('run_code', chat, { ...entry })).toContain('blocks tool')
    expect(f.admitted('web_search', chat, { name:'web_search' })).toContain('blocks tool')
    policy.dispose()
  })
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
    f.register('new_tool')
    expect(f.masks.get(chat)).not.toContain('new_tool')
    f.remove('web_fetch')
    expect(f.masks.get(chat)).toEqual(['web_search'])
    const fresh = f.add('other-chat')
    expect(f.masks.has(fresh)).toBe(false)
    f.agents.splice(f.agents.indexOf(chat), 1); f.emit('agent/disposed', { agent: chat })
    expect(f.masks.has(chat)).toBe(false)
    policy.dispose(); policy.dispose()
    expect(f.blocked('bash', chat)).toBeUndefined()
    expect([...f.listeners.values()].flat()).toEqual([])
  })
  it('requires the inherited definition identity for granted web, file, schedule, extra and MCP names while Code/legacy stay native', () => {
    const f = fixture(), parent = {}, state = normalizePrismOrganization({
      sessionInstructions: { legacy: { mode: 'pure', instructions: 'old' } },
    })
    f.register({ name: 'preset_probe', execute: () => 'preset body' }, parent)
    for (const mode of ['pure', 'spark'] as const) {
      state.chatPolicy[mode].tools.allowedTools = ['preset_probe']
      state.chatPolicy[mode].tools.allowedMcpTools = ['mcp__qa__probe']
      state.sessionInstructions[mode] = snapshotChatInstructions(state, mode)
    }
    const pure = f.add('pure', parent), spark = f.add('spark', parent)
    const code = f.add('code', parent), legacy = f.add('legacy', parent)
    const policy = installChatTools(f.ctx, () => JSON.stringify(state), f.parentOf)
    for (const agent of [pure, spark]) {
      const names = ['web_fetch', 'preset_probe', 'mcp__qa__probe', ...(agent === spark ? ['read', 'schedule_create'] : [])]
      for (const name of names) {
        const inherited = f.ctx.tools.get(name, parent)!
        const args = name === 'schedule_create' ? { target: 'this_session' } : undefined
        expect(f.masks.get(agent)).toContain(name)
        expect(f.blocked(name, agent, args)).toBeUndefined()
        // Equal fields (even the same execute callback) do not make a replacement the trusted definition.
        const replacement = { ...inherited }, remove = f.register(replacement, agent)
        expect(replacement).toEqual(inherited)
        expect(f.ctx.tools.get(name, agent)).toBe(replacement)
        expect(f.blocked(name, agent, args)).toContain('blocks tool')
        remove()
        expect(f.blocked(name, agent, args)).toBeUndefined()
      }
    }
    // Registering the original definition object preserves its identity; no private scope inspection is needed.
    const removeShared = f.register(f.ctx.tools.get('web_fetch', parent)!, pure)
    expect(f.blocked('web_fetch', pure)).toBeUndefined(); removeShared()
    for (const agent of [code, legacy]) {
      f.register({ name: 'web_fetch', execute: () => 'native own body' }, agent)
      expect(f.masks.has(agent)).toBe(false)
      expect(f.blocked('web_fetch', agent)).toBeUndefined()
    }
    policy.dispose()
  })
  it('fails closed on missing definitions and missing step admission, while run_code remains a policy-controlled native transport', () => {
    const f = fixture(), state = normalizePrismOrganization({})
    state.chatPolicy.pure.tools.allowedTools = ['own_only', 'missing_tool']
    state.sessionInstructions.chat = snapshotChatInstructions(state, 'pure')
    const chat = f.add('chat')
    f.register('own_only', chat)
    const policy = installChatTools(f.ctx, () => JSON.stringify(state))
    expect(f.blocked('own_only', chat)).toContain('blocks tool')
    expect(f.blocked('missing_tool', chat)).toContain('blocks tool')
    const inactive = f.resolve(chat, [])
    expect(f.ctx.tools.get('web_fetch', chat)).toBeDefined()
    expect(f.blocked('web_fetch', chat, undefined, inactive)).toContain('blocks tool')
    f.remove('web_fetch')
    expect(f.blocked('web_fetch', chat)).toContain('blocks tool')
    expect(f.ctx.tools.get('run_code', chat)).toBeUndefined()
    expect(f.blocked('run_code', chat, {}, inactive)).toBeUndefined()
    state.sessionInstructions.chat.tools!.zeroTools = true
    expect(f.blocked('run_code', chat, {}, inactive)).toContain('blocks tool')
    policy.dispose()
  })
  it('admits dynamic inherited MCP registrations only through the current step set and keeps the session name grants frozen', () => {
    const f = fixture(), parent = {}, state = normalizePrismOrganization({}), name = 'mcp__qa__late'
    state.chatPolicy.pure.tools.allowedMcpTools = [name]
    state.sessionInstructions.chat = snapshotChatInstructions(state, 'pure')
    const chat = f.add('chat', parent), other = f.add('code', parent)
    const policy = installChatTools(f.ctx, () => JSON.stringify(state), f.parentOf)
    const beforeRegistration = f.resolve(chat)
    const remove = f.register(name, parent)
    expect(f.masks.get(chat)).toContain(name)
    expect(f.blocked(name, chat, {}, beforeRegistration)).toContain('blocks tool')
    const admitted = f.resolve(chat), original = f.ctx.tools.get(name, parent)!
    // The parent lookup must not receive the agent-only admission set, or ordinary inheritance would disappear.
    expect(admitted.view(parent).size).toBe(0)
    expect(f.blocked(name, chat, {}, admitted)).toBeUndefined()
    expect(f.blocked(name, chat, {}, f.resolve(other))).toContain('blocks tool')
    remove()
    expect(f.blocked(name, chat, {}, admitted)).toContain('blocks tool')
    // Even re-registering the same definition object creates a new native registration outside the frozen set.
    f.register(original, parent)
    expect(f.ctx.tools.get(name, parent)).toBe(original)
    expect(f.blocked(name, chat, {}, admitted)).toContain('blocks tool')
    const current = f.resolve(chat)
    expect(f.blocked(name, chat, {}, current)).toBeUndefined()
    current.dispose()
    expect(f.blocked(name, chat, {}, current)).toContain('blocks tool')
    state.chatPolicy.pure.tools.allowedMcpTools = ['mcp__qa__unselected']
    f.register('mcp__qa__unselected', parent)
    expect(f.blocked(name, chat, {}, f.resolve(chat))).toBeUndefined()
    expect(f.masks.get(chat)).not.toContain('mcp__qa__unselected')
    expect(f.blocked('mcp__qa__unselected', chat, {}, f.resolve(chat))).toContain('blocks tool')
    policy.dispose()
  })
  it('rechecks definitions after step resolution and restores inherited calls after scoped replacement cleanup', () => {
    const f = fixture(), state = normalizePrismOrganization({})
    state.sessionInstructions.chat = snapshotChatInstructions(state, 'pure')
    const chat = f.add('chat'), policy = installChatTools(f.ctx, () => JSON.stringify(state))
    const inheritedSet = f.resolve(chat)
    const remove = f.register({ ...f.ctx.tools.get('web_fetch')! }, chat)
    const replacedSet = f.resolve(chat)
    expect(f.blocked('web_fetch', chat, {}, inheritedSet)).toContain('blocks tool')
    expect(f.blocked('web_fetch', chat, {}, replacedSet)).toContain('blocks tool')
    expect(f.blocked('web_fetch', chat)).toContain('blocks tool')
    remove()
    expect(f.blocked('web_fetch', chat, {}, inheritedSet)).toBeUndefined()
    expect(f.blocked('web_fetch', chat, {}, replacedSet)).toContain('blocks tool')
    expect(f.blocked('web_fetch', chat, {}, f.resolve(chat))).toBeUndefined()
    policy.dispose()
  })
  it('keeps other Chat agents guarded after one is disposed and releases masks and global hooks on plugin disposal', () => {
    const f = fixture(), state = normalizePrismOrganization({})
    for (const id of ['first', 'second']) state.sessionInstructions[id] = snapshotChatInstructions(state, 'pure')
    const first = f.add('first'), second = f.add('second')
    const policy = installChatTools(f.ctx, () => JSON.stringify(state))
    f.register('web_fetch', first); f.register('web_fetch', second)
    f.agents.splice(f.agents.indexOf(first), 1); f.emit('agent/disposed', { agent: first })
    expect(f.masks.has(first)).toBe(false)
    expect(f.masks.has(second)).toBe(true)
    expect(f.blocked('web_fetch', second)).toContain('blocks tool')
    policy.dispose(); policy.dispose()
    expect(f.masks.size).toBe(0)
    expect([...f.listeners.values()].flat()).toEqual([])
    expect(f.blocked('web_fetch', second)).toBeUndefined()
    expect(f.ctx.tools.get('web_fetch', second)).toBeDefined()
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
    const catalog = { source: { kind: 'skill-catalog' }, content: ['Native skills'] }
    const invocation = { source: { kind: 'skill-invocation' }, content: ['Native explicit /skill load'] }
    const next = async () => ({ kind: 'enter', messages: [user, rules, runtime, catalog, invocation], startsRequestSeries: true })
    expect(await hook({ agent: chat }, next)).toEqual({ kind: 'enter', messages: [user, runtime], startsRequestSeries: true })
    expect(await hook({ agent: code }, next)).toEqual(await next())
    state.sessionInstructions.chat.tools!.keepUserRules = true
    expect(await hook({ agent: chat }, next)).toEqual({ kind: 'enter', messages: [user, rules, runtime], startsRequestSeries: true })
    expect(await hook({ agent: chat }, async () => ({ kind: 'reject' }))).toEqual({ kind: 'reject' })
    expect(f.blocked('schedule_create', chat, { target: 'this_session' })).toBeUndefined()
    expect(f.blocked('schedule_create', chat, { target: 'new_once' })).toContain('this_session')
    expect(f.blocked('schedule_edit', chat, { target: 'new' })).toContain('this_session')
    expect(f.blocked('schedule_edit', chat, { action: 'update', active: true })).toContain('this_session')
    expect(f.blocked('schedule_edit', chat, { action: 'delete' })).toBeUndefined()
    expect(f.blocked('schedule_create', code, { target: 'new' })).toBeUndefined()
    expect(f.blocked('read', chat, { sandbox_permissions: 'danger-full-access' })).toContain('blocks tool')
    expect(f.blocked('run_code', chat, { sandbox_permissions: 'workspace-write' })).toContain('blocks tool')
    expect(f.blocked('read', chat, { sandbox_permissions: 'use_default' })).toBeUndefined()
    expect(f.blocked('read', code, { sandbox_permissions: 'danger-full-access' })).toBeUndefined()
    policy.dispose(); expect(f.masks.size).toBe(0)
  })
  it('reads a retained preset above the current agent mask and leases a cold default catalog without creating an Agent', async () => {
    const f = fixture(), parent = {}, leaseKey = {}, reads: (object | undefined)[] = []
    f.registry.get(undefined)!.clear()
    for (const name of ['read', 'web_fetch', 'prism_probe']) { f.register(name, parent); f.register(name, leaseKey) }
    let released = 0
    const scopedContext = {
      ...f.ctx,
      tools: { ...f.ctx.tools, definitions(scope?: object) {
        reads.push(scope)
        return f.ctx.tools.definitions(scope)
      } },
      get: () => ({ acquireScope: async () => ({ key: leaseKey, async [Symbol.asyncDispose]() { released++ } }) }),
    }
    const state = normalizePrismOrganization({})
    state.sessionInstructions.chat = snapshotChatInstructions(state, 'pure')
    const chat = f.add('chat', parent)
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
  it('releases the native preset lease but does not publish a catalog after unloading during asynchronous lease teardown', async () => {
    const f = fixture(), leaseKey = {}, state = normalizePrismOrganization({})
    let finish!: () => void, releasing = false, releases = 0
    const checkpoint = new Promise<void>(resolve => { finish = resolve })
    const policy = installChatTools({ ...f.ctx, get: () => ({ acquireScope: async () => ({
      key: leaseKey,
      async [Symbol.asyncDispose]() { releasing = true; releases++; await checkpoint },
    }) }) }, () => JSON.stringify(state))
    const catalog = policy.catalog()
    for (let turn = 0; turn < 8; turn++) await Promise.resolve()
    expect(releasing).toBe(true)
    policy.dispose()
    finish()
    expect(await catalog).toEqual({ available: false, tools: [] })
    expect(releases).toBe(1)
    expect(f.agents).toHaveLength(0)
  })
  it('isolates exact attributed MCP instructions and resource arguments without parsing ambiguous tool prefixes', async () => {
    const f = fixture(), state = normalizePrismOrganization({})
    state.chatPolicy.pure.tools.allowedMcpTools = ['mcp__qa__nested__read']
    state.chatPolicy.pure.tools.allowedMcpServers = ['qa__nested']
    state.sessionInstructions.chat = snapshotChatInstructions(state, 'pure')
    const chat = f.add('chat'), code = f.add('code')
    const policy = installChatTools(f.ctx, () => JSON.stringify(state))
    const hook = f.listeners.get('system-prompt/assemble')![0]
    const runtime = { name: 'sandbox:policy', text: 'Native facts' }
    const guidance = { name: 'tool:web', text: 'Native provider guidance whose name is not a tool identity' }
    const allowed = { name: 'mcp:qa__nested', text: 'Allowed {{literal}}', interpolate: false }
    const otherContexts = [{ name: 'tool:custom_delegate:depth' }, { name: 'tool:subagent:depth:custom' },
      { name: 'tool:web_fetch:depth' }, { name: 'tool:subagent:other' }]
    const assembly = { sections: [runtime, { name: 'mcp:qa', text: 'Unselected server' }, allowed,
      { name: 'mcp-resource-servers', text: 'qa and qa__nested and hidden' }, { name: 'tool:workflow', text: 'Start subagents' },
      { name: 'tool:subagent:depth', text: 'Delegate' }, { name: 'team:policy', text: 'Delegate' }, guidance],
      contexts: [runtime, { name: 'subagent:identity', text: 'Use send_message' }, { name: 'tool:subagent:depth' },
        { name: 'tool:subagent_fork:depth' }, { name: 'tool:send_message:depth' }, ...otherContexts], variables: { key: 'value' } }
    const result = await hook(assembly, { agent: chat }, async () => assembly)
    expect(result.sections.slice(0, 2)).toEqual([runtime, allowed])
    expect(result.sections[2].text).toContain('["qa__nested"]')
    expect(result.sections[2].text).not.toContain('hidden')
    expect(result.sections[3]).toBe(guidance)
    expect(result.contexts).toEqual([runtime, ...otherContexts]); expect(result.variables).toBe(assembly.variables)
    expect(await hook(assembly, { agent: code }, async () => assembly)).toBe(assembly)
    expect(f.blocked('list_mcp_resources', chat, { server: 'qa__nested' })).toBeUndefined()
    expect(f.blocked('read_mcp_resource', chat, { server: 'qa' })).toContain('blocks tool')
    expect(f.blocked('list_mcp_resource_templates', chat, {})).toContain('blocks tool')
    expect(f.blocked('read_mcp_resource', code, { server: 'qa' })).toBeUndefined()
    expect(f.blocked('mcp__qa__nested__read', chat)).toBeUndefined()
    expect(f.blocked('mcp__qa__other', chat)).toContain('blocks tool')
    state.sessionInstructions.chat.tools!.zeroTools = true
    const empty = await hook(assembly, { agent: chat }, async () => assembly)
    expect(empty.sections).toEqual([runtime, guidance])
    expect(f.blocked('read_mcp_resource', chat, { server: 'qa__nested' })).toContain('blocks tool')
    policy.dispose()
  })
})
