/** Native scoped declarations plus a monotonic, post-approval execution guard. */
import { chatToolAllowed, chatToolKind, type PrismChatToolCatalog } from '../shared/chat-tools.ts'
import { normalizePrismOrganization } from '../shared/organization.ts'

/** Public Host API subset, kept structural so the standalone package needs no Harness runtime dependency. */
interface NativeChatAgent {
  session: { id: string }
  ctx: { tools: { restrict(value: { allow: string[] }): () => void } }
}
interface NativeChatToolDefinition { readonly name: string }
/** ResolvedToolSet's public contract: admission belongs to one exact agent and can expire. */
interface NativeChatToolSet {
  dispose(): void
  view(scope: object | undefined): ReadonlyMap<string, NativeChatToolDefinition>
}
interface NativeChatToolExecution {
  readonly name: string
  readonly arguments?: unknown
  readonly agent?: NativeChatAgent
  readonly toolSet?: NativeChatToolSet
  /** rc.1 captures the exact root entry when preparing an invocation. */
  readonly definition?: NativeChatToolDefinition
}
interface ChatContext {
  agents: { list(): NativeChatAgent[] }
  tools: {
    definitions?(scope?: object, toolSet?: NativeChatToolSet): readonly NativeChatToolDefinition[]
    getAll?(scope?: object): readonly NativeChatToolDefinition[]
    get(name: string, scope?: object, toolSet?: NativeChatToolSet): NativeChatToolDefinition | undefined
    guard(callback: (execution: Readonly<NativeChatToolExecution>) => string | undefined): () => void
  }
  get?(name: 'agentPresets'): { acquireScope(): Promise<{ key: object; [Symbol.asyncDispose](): Promise<void> }> } | undefined
  on(name: string, callback: (...args: any[]) => any, options?: { prepend: boolean }): () => void
}

/** Only new, explicitly snapshotted Chat sessions participate; ordinary Code/legacy sessions stay native. */
export function installChatTools(ctx: ChatContext, read: () => string, parentOf: (agent: NativeChatAgent) => object | undefined = () => undefined): { catalog(): Promise<PrismChatToolCatalog>; dispose(): void } {
  let previous: string | undefined
  let state = normalizePrismOrganization({})
  const policyFor = (agent?: NativeChatAgent) => {
    const raw = read()
    if (raw !== previous) { state = normalizePrismOrganization(raw); previous = raw }
    return agent ? state.sessionInstructions[agent.session.id]?.tools : undefined
  }
  // rc.1 replaced definitions(scope) with getAll(scope). Call on the service:
  // root selection is scope-sensitive. Never retry a failed read under a wider scope.
  const definitions = (scope?: object): readonly NativeChatToolDefinition[] | undefined => {
    try {
      const entries = typeof ctx.tools.getAll === 'function'
        ? ctx.tools.getAll(scope) : ctx.tools.definitions?.(scope)
      if (Array.isArray(entries) && entries.every(tool => typeof tool?.name === 'string' && tool.name)) return entries
    } catch {
      // A root can be retired before its replacement arrives. Keep affected
      // Chat agents closed until tools/change publishes the new scoped view.
    }
    return undefined
  }
  const restrictions = new Map<NativeChatAgent, { signature: string; dispose: () => void }>()
  const unavailable = new WeakSet<NativeChatAgent>()
  let refreshing = false
  let disposed = false
  const refresh = () => {
    if (refreshing || disposed) return
    refreshing = true
    try {
      for (const agent of ctx.agents.list()) {
        const policy = policyFor(agent)
        const old = restrictions.get(agent)
        if (!policy) { old?.dispose(); restrictions.delete(agent); continue }
        // Standard Harness tools belong to the retained preset's ancestor scope, not the global layer.
        // Read above this agent's own mask so refresh cannot permanently lose a previously denied name.
        const entries = definitions(parentOf(agent))
        if (entries) unavailable.delete(agent)
        else unavailable.add(agent)
        const allow = (entries ?? []).map(tool => tool.name)
          .filter(name => name !== 'run_code' && chatToolAllowed(policy, name)).sort()
        const signature = JSON.stringify(allow)
        if (old?.signature === signature) continue
        // Both operations are synchronous: no invocation can enter between the two registry changes.
        old?.dispose()
        restrictions.set(agent, { signature, dispose: agent.ctx.tools.restrict({ allow }) })
      }
    } finally { refreshing = false }
  }
  const offGuard = ctx.tools.guard(execution => {
    const agent = execution.agent, policy = policyFor(agent)
    if (!policy || !agent) return
    if (unavailable.has(agent)) return 'Prism Chat tool registry is unavailable.'
    // Native restrictions exempt own registrations, so a name grant alone cannot trust an agent-local replacement.
    // Read the actual step admission (also used by PTC), but inspect the ancestor without that agent-only toolSet.
    // Re-resolve on every invocation: MCP registration changes do not freeze definitions into the session policy.
    let replacedDefinition = false
    const scopedRoot = typeof ctx.tools.getAll === 'function'
    if (execution.name !== 'run_code' || scopedRoot) {
      try {
        const actual = scopedRoot ? ctx.tools.get(execution.name, agent) : ctx.tools.get(execution.name, agent, execution.toolSet)
        const inherited = ctx.tools.get(execution.name, parentOf(agent))
        replacedDefinition = !actual || !inherited || actual !== inherited || (scopedRoot && execution.definition !== actual)
      } catch {
        return 'Prism Chat tool registry is unavailable.'
      }
    }
    const args = execution.arguments && typeof execution.arguments === 'object' ? execution.arguments as Record<string, unknown> : {}
    // A newly scheduled Session cannot inherit this plugin's profile-owned snapshot through the native target API.
    const redirectsSchedule = (execution.name === 'schedule_create' || execution.name === 'schedule_edit' && args.action !== 'delete')
      && args.target !== 'this_session'
    const foreignResource = chatToolKind(execution.name) === 'mcp-resource'
      && (typeof args.server !== 'string' || !policy.allowedMcpServers.includes(args.server))
    // Upstream Chat forbids sandbox bypass. Retain native project policy instead of raising it.
    const escalatesSandbox = args.sandbox_permissions !== undefined && args.sandbox_permissions !== 'use_default'
    return !chatToolAllowed(policy, execution.name) || replacedDefinition || redirectsSchedule || foreignResource || escalatesSandbox
      ? `Prism Chat policy blocks tool "${execution.name}" for this session.${redirectsSchedule ? ' Schedule into this_session to retain its policy.' : ''}` : undefined
  })
  const offCreated = ctx.on('agent/created', () => { refresh() })
  const offDisposed = ctx.on('agent/disposed', ({ agent }) => {
    const entry = restrictions.get(agent)
    restrictions.delete(agent)
    entry?.dispose()
  })
  const offTools = ctx.on('tools/change', refresh)
  // Native MCP sections carry an exact, attributed server identity. Never infer it from
  // a tool prefix: server names can themselves contain "__", and public names can be hashed.
  const offPrompt = ctx.on('system-prompt/assemble', async (_assembly, context, next) => {
    const assembly = await next()
    const policy = policyFor(context.agent)
    if (!policy) return assembly
    const servers = policy.zeroTools ? [] : policy.allowedMcpServers
    return { ...assembly, sections: assembly.sections.flatMap((section: { name: string; text: string }) => {
      if (section.name.startsWith('mcp:')) return servers.includes(section.name.slice(4)) ? [section] : []
      // Only known standard guidance identities: arbitrary tool section names need not match a registry name.
      const kind = section.name.startsWith('tool:') ? chatToolKind(section.name.split(':')[1]) : undefined
      if (section.name === 'team:policy' || kind === 'delegation' || kind === 'customization'
        || kind === 'command' && !chatToolAllowed(policy, section.name.split(':')[1])) return []
      if (section.name === 'mcp-resource-servers') return servers.length ? [{ ...section, interpolate: false,
        text: '## MCP resource servers\n\nUse list_mcp_resources, list_mcp_resource_templates, or read_mcp_resource with one of these names as the server argument: ' + JSON.stringify(servers) + '.' }] : []
      return [section]
    }), contexts: assembly.contexts.filter((entry: { name: string }) => {
      if (entry.name === 'subagent:identity') return false
      const depth = /^tool:([^:]+):depth$/.exec(entry.name)
      return !depth || chatToolKind(depth[1]) !== 'delegation'
    }) }
  }, { prepend: true })
  // Prepend wraps native loaders: filter attributed skill/optional AGENTS injections before durable admission.
  // Never rewrite the session log, old history, deployment persona, or native sandbox/approval facts.
  const offStep = ctx.on('agent/pre-step', async ({ agent }, next) => {
    refresh()
    const decision = await next()
    const policy = policyFor(agent)
    if (!policy || decision.kind !== 'enter') return decision
    return { ...decision, messages: decision.messages.filter((message: { source?: { kind?: string } }) => {
      const kind = message.source?.kind
      return kind !== 'skill-catalog' && kind !== 'skill-invocation' && (policy.keepUserRules || kind !== 'agent-instructions')
    }) }
  }, { prepend: true })
  refresh()
  return {
    async catalog() {
      if (disposed || (typeof ctx.tools.getAll !== 'function' && typeof ctx.tools.definitions !== 'function')) {
        return { available: false, tools: [] }
      }
      // A cold profile may have no live Agent: lease the native default preset without creating a Session.
      const lease = await ctx.get?.('agentPresets')?.acquireScope()
      let result: PrismChatToolCatalog = { available: false, tools: [] }
      try {
        if (!disposed) {
          const primary = definitions(lease?.key)
          if (!primary) return result
          const names = new Set(primary.map(tool => tool.name))
          const scopes = new Set(ctx.agents.list().map(parentOf))
          scopes.delete(lease?.key)
          for (const scope of scopes) {
            const entries = definitions(scope)
            if (!entries) return result
            for (const tool of entries) names.add(tool.name)
          }
          result = { available: true, tools: [...names].map(name => ({ name, kind: chatToolKind(name) }))
            .filter(tool => !['transport', 'delegation', 'customization', 'mcp-resource'].includes(tool.kind)).sort((a, b) => a.name.localeCompare(b.name)) }
        }
      } finally { await lease?.[Symbol.asyncDispose]() }
      // Releasing a retired preset can await plugin teardown. It must not publish an unloaded catalog afterward.
      return disposed ? { available: false, tools: [] } : result
    },
    dispose() {
      if (disposed) return
      disposed = true
      offCreated(); offDisposed(); offTools(); offPrompt(); offStep(); offGuard()
      for (const entry of restrictions.values()) entry.dispose()
      restrictions.clear()
    },
  }
}
