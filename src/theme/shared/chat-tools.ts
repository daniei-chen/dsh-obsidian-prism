/** Narrow native Chat capabilities; names are exact registry identities, never patterns. */
export interface PrismChatTools {
  webSearch: boolean
  fileAccess: boolean
  schedule: boolean
  keepUserRules: boolean
  zeroTools: boolean
  allowedTools: string[]
  allowedMcpTools: string[]
  /** Exact server identities for attributed instructions and resource access, independent of tool names. */
  allowedMcpServers: string[]
}
export type PrismChatToolKind = 'web' | 'file' | 'schedule' | 'mcp' | 'other' | 'transport' | 'delegation' | 'mcp-resource' | 'command' | 'customization'
export interface PrismChatToolCatalog {
  available: boolean
  tools: { name: string; kind: PrismChatToolKind }[]
}

const WEB = new Set(['web_search', 'web_fetch'])
const FILE = new Set(['read', 'write', 'edit', 'apply_patch', 'str_replace_editor', 'read_image'])
const SCHEDULE = new Set(['schedule_create', 'schedule_list', 'schedule_view', 'schedule_edit'])
const DELEGATION = new Set(['subagent', 'subagent_fork', 'list_subagent_models', 'list_agents', 'send_message', 'wait_agent', 'interrupt_agent',
  'team_task_create', 'team_task_list', 'team_task_get', 'team_task_update'])
const MCP_RESOURCE = new Set(['list_mcp_resources', 'list_mcp_resource_templates', 'read_mcp_resource'])
const COMMAND = new Set(['bash', 'pwsh', 'exec_command', 'run_command', 'job_kill', 'job_list', 'job_output', 'working_directory'])
const CUSTOMIZATION = new Set(['skill', 'workflow', 'plugin_manager'])
const NAME = /^[A-Za-z0-9_-]{1,128}$/
export const MCP_SERVER_NAME = /^[A-Za-z0-9_-]{1,32}$/

export function chatToolKind(name: string): PrismChatToolKind {
  if (name === 'run_code') return 'transport'
  if (DELEGATION.has(name)) return 'delegation'
  if (MCP_RESOURCE.has(name)) return 'mcp-resource'
  if (COMMAND.has(name)) return 'command'
  if (CUSTOMIZATION.has(name)) return 'customization'
  if (WEB.has(name)) return 'web'
  if (FILE.has(name)) return 'file'
  if (SCHEDULE.has(name)) return 'schedule'
  return name.startsWith('mcp__') ? 'mcp' : 'other'
}

function names(value: unknown, kind: 'tool' | 'server' = 'tool'): string[] {
  const pattern = kind === 'server' ? MCP_SERVER_NAME : NAME
  return [...new Set((Array.isArray(value) ? value : []).filter((name): name is string =>
    typeof name === 'string' && pattern.test(name) && !['__proto__', 'constructor', 'prototype'].includes(name)
      && (kind === 'server' || name !== 'run_code'),
  ))].slice(0, 64)
}

/** New-mode defaults follow the portable upstream switches; commands require explicit selection. */
export function defaultChatTools(mode: 'pure' | 'spark'): PrismChatTools {
  return { webSearch: true, fileAccess: mode === 'spark', schedule: mode === 'spark', keepUserRules: true,
    zeroTools: false, allowedTools: [], allowedMcpTools: [], allowedMcpServers: [] }
}

/** A persisted session snapshot fails closed on missing/malformed flags; old snapshots omit tools entirely. */
export function normalizeChatTools(value: unknown, mode: 'pure' | 'spark', defaults?: PrismChatTools): PrismChatTools {
  const raw = value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}
  const flag = (key: keyof PrismChatTools) => typeof raw[key] === 'boolean' ? raw[key] === true : defaults?.[key] === true
  return { webSearch: flag('webSearch'), fileAccess: mode === 'spark' && flag('fileAccess'),
    schedule: mode === 'spark' && flag('schedule'), keepUserRules: flag('keepUserRules'), zeroTools: mode === 'pure' && flag('zeroTools'),
    allowedTools: names(raw.allowedTools).filter(name => chatToolKind(name) === 'other' || mode === 'spark' && chatToolKind(name) === 'command'),
    allowedMcpTools: names(raw.allowedMcpTools).filter(name => chatToolKind(name) === 'mcp'),
    allowedMcpServers: names(raw.allowedMcpServers, 'server'),
  }
}

/** The PTC transport retains native ownership; every nested tool still crosses the execution guard. */
export function chatToolAllowed(policy: PrismChatTools, name: string): boolean {
  if (policy.zeroTools) return false
  switch (chatToolKind(name)) {
    case 'web': return policy.webSearch
    case 'file': return policy.fileAccess
    case 'schedule': return policy.schedule
    case 'mcp': return policy.allowedMcpTools.includes(name)
    case 'mcp-resource': return policy.allowedMcpServers.length > 0
    case 'delegation': case 'customization': return false
    case 'transport': return true
    default: return policy.allowedTools.includes(name)
  }
}
