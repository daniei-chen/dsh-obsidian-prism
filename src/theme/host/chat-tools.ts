/** Native scoped declarations plus a monotonic, post-approval execution guard. */
import { chatToolAllowed, chatToolKind, type PrismChatToolCatalog } from '../shared/chat-tools.ts'
import { normalizePrismOrganization } from '../shared/organization.ts'

/** Public Host API subset, kept structural so the standalone package needs no Harness runtime dependency. */
interface NativeChatAgent {
  session: { id: string }
  ctx: { tools: { restrict(value: { allow: string[] }): () => void } }
}
interface ChatContext {
  agents: { list(): NativeChatAgent[] }
  tools: {
    definitions(scope?: object): readonly { name: string }[]
    guard(callback: (execution: { name: string; arguments?: unknown; agent?: NativeChatAgent }) => string | undefined): () => void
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
  const restrictions = new Map<NativeChatAgent, { signature: string; dispose: () => void }>()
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
        const allow = ctx.tools.definitions(parentOf(agent)).map(tool => tool.name)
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
    const policy = policyFor(execution.agent)
    if (!policy) return
    const args = execution.arguments && typeof execution.arguments === 'object' ? execution.arguments as Record<string, unknown> : {}
    // A newly scheduled Session cannot inherit this plugin's profile-owned snapshot through the native target API.
    const redirectsSchedule = (execution.name === 'schedule_create' || execution.name === 'schedule_edit' && args.action !== 'delete')
      && args.target !== 'this_session'
    const foreignResource = chatToolKind(execution.name) === 'mcp-resource'
      && (typeof args.server !== 'string' || !policy.allowedMcpServers.includes(args.server))
    // Upstream Chat forbids sandbox bypass. Retain native project policy instead of raising it.
    const escalatesSandbox = args.sandbox_permissions !== undefined && args.sandbox_permissions !== 'use_default'
    return !chatToolAllowed(policy, execution.name) || redirectsSchedule || foreignResource || escalatesSandbox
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
    }), contexts: assembly.contexts.filter((entry: { name: string }) => entry.name !== 'subagent:identity') }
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
      if (disposed) return { available: false, tools: [] }
      // A cold profile may have no live Agent: lease the native default preset without creating a Session.
      const lease = await ctx.get?.('agentPresets')?.acquireScope()
      try {
        if (disposed) return { available: false, tools: [] }
        const names = new Set(ctx.tools.definitions(lease?.key).map(tool => tool.name))
        for (const agent of ctx.agents.list()) for (const tool of ctx.tools.definitions(parentOf(agent))) names.add(tool.name)
        return { available: true, tools: [...names].map(name => ({ name, kind: chatToolKind(name) }))
          .filter(tool => !['transport', 'delegation', 'customization', 'mcp-resource'].includes(tool.kind)).sort((a, b) => a.name.localeCompare(b.name)) }
      } finally { await lease?.[Symbol.asyncDispose]() }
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
