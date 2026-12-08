/** Native state equivalent of Prism project partitions and its separate Chat workspace. */
import { defaultChatTools, normalizeChatTools, type PrismChatTools } from './chat-tools.ts'
export interface PrismPartition { id: string; name: string; collapsed: boolean }
export type PrismChatMode = 'pure' | 'spark'
export const PRISM_CHAT_INSTRUCTION_LIMIT = 8000
export interface PrismChatInstructions { instructionsEnabled: boolean; instructions: string }
export interface PrismChatPolicy extends PrismChatInstructions { tools: PrismChatTools }
export interface PrismChatSnapshot { mode: PrismChatMode; instructions: string; tools?: PrismChatTools }
export interface PrismChatProject { id: string; name: string; folder: string; workspace: string; permission: 'read-only' | 'workspace-write'; kind: PrismChatMode }
export interface PrismOrganization {
  version: 1
  mode: 'code' | 'chat'
  partitions: PrismPartition[]
  projectToPartition: Record<string, string>
  expandedProjects: Record<string, boolean>
  folders: PrismPartition[]
  chatProjects: PrismChatProject[]
  chatSessions: Record<string, string>
  selectedChatProject: string
  chatPolicy: Record<PrismChatMode, PrismChatPolicy>
  /** Independent of project membership: deleting a group must not rewrite an existing session. */
  sessionInstructions: Record<string, PrismChatSnapshot>
}
/** Upstream sidebar-studio instruction sanitizer; preserve newlines and literal template braces. */
export function sanitizeChatInstructions(text: unknown): string {
  return typeof text === 'string' ? text.replace(/\r\n?/g, '\n').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, '').slice(0, PRISM_CHAT_INSTRUCTION_LIMIT) : ''
}
export function snapshotChatInstructions(state: PrismOrganization, mode: PrismChatMode): PrismChatSnapshot {
  const policy = state.chatPolicy[mode]
  const instructions = policy.instructionsEnabled ? sanitizeChatInstructions(policy.instructions) : ''
  return { mode, instructions: instructions.trim() ? instructions : '', tools: normalizeChatTools(policy.tools, mode) }
}
const safe = (value: unknown, max = 128): string => typeof value === 'string' && !['__proto__', 'constructor', 'prototype'].includes(value)
  ? value.trim().replace(/[\u0000-\u001f\u007f]/g, '').slice(0, max) : ''
function groups(value: unknown, limit: number): PrismPartition[] {
  const ids = new Set<string>()
  return (Array.isArray(value) ? value : []).flatMap(item => {
    const id = safe(item?.id, 80), name = safe(item?.name, 60)
    if (!id || !name || ids.has(id) || ids.size >= limit) return []
    ids.add(id)
    return [{ id, name, collapsed: item.collapsed === true }]
  })
}
function mapping(value: unknown, valid: Set<string>, limit: number): Record<string, string> {
  const result = Object.create(null) as Record<string, string>
  if (!value || typeof value !== 'object' || Array.isArray(value)) return result
  for (const [raw, target] of Object.entries(value).slice(0, limit)) {
    const id = safe(raw), destination = safe(target)
    if (id && valid.has(destination)) result[id] = destination
  }
  return result
}
export function normalizePrismOrganization(value: unknown): PrismOrganization {
  let raw: Record<string, unknown> = {}
  try { const parsed = typeof value === 'string' ? JSON.parse(value) : value; if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) raw = parsed } catch { /* invalid old state uses an empty organization */ }
  const partitions = groups(raw.partitions, 100), folders = groups(raw.folders, 64)
  const folderIds = new Set(folders.map(item => item.id))
  const ids = new Set<string>()
  const chatProjects = (Array.isArray(raw.chatProjects) ? raw.chatProjects : []).flatMap(item => {
    const id = safe(item?.id, 80), name = safe(item?.name, 80), workspace = safe(item?.workspace)
    if (!id || !name || !workspace || ids.has(id) || ids.size >= 64) return []
    ids.add(id)
    return [{ id, name, workspace, folder: folderIds.has(safe(item.folder)) ? safe(item.folder) : '',
      permission: item.permission === 'workspace-write' ? 'workspace-write' as const : 'read-only' as const,
      kind: item.kind === 'spark' ? 'spark' as const : 'pure' as const }]
  })
  const expandedProjects = Object.create(null) as Record<string, boolean>
  if (raw.expandedProjects && typeof raw.expandedProjects === 'object' && !Array.isArray(raw.expandedProjects)) {
    for (const [key, value] of Object.entries(raw.expandedProjects).slice(0, 500)) if (safe(key) && typeof value === 'boolean') expandedProjects[safe(key)] = value
  }
  const chatPolicy = Object.fromEntries((['pure', 'spark'] as const).map(mode => {
    const policy = (raw.chatPolicy as Record<string, PrismChatPolicy> | undefined)?.[mode]
    return [mode, { instructionsEnabled: policy?.instructionsEnabled === true, instructions: sanitizeChatInstructions(policy?.instructions),
      tools: normalizeChatTools(policy?.tools, mode, defaultChatTools(mode)) }]
  })) as PrismOrganization['chatPolicy']
  const sessionInstructions = Object.create(null) as PrismOrganization['sessionInstructions']
  if (raw.sessionInstructions && typeof raw.sessionInstructions === 'object' && !Array.isArray(raw.sessionInstructions)) {
    for (const [key, value] of Object.entries(raw.sessionInstructions).slice(0, 2000)) {
      if (!safe(key) || !value || typeof value !== 'object') continue
      const snapshot = value as PrismChatSnapshot
      const mode = snapshot.mode === 'spark' ? 'spark' : 'pure'
      sessionInstructions[safe(key)] = { mode, instructions: sanitizeChatInstructions(snapshot.instructions),
        ...(Object.hasOwn(snapshot, 'tools') ? { tools: normalizeChatTools(snapshot.tools, mode) } : {}) }
    }
  }
  return { version: 1, mode: raw.mode === 'chat' ? 'chat' : 'code', partitions, folders, chatProjects, expandedProjects, chatPolicy, sessionInstructions,
    projectToPartition: mapping(raw.projectToPartition, new Set(partitions.map(item => item.id)), 500),
    chatSessions: mapping(raw.chatSessions, ids, 2000), selectedChatProject: ids.has(safe(raw.selectedChatProject)) ? safe(raw.selectedChatProject) : '',
  }
}

/** Remove organization only; native workspaces, files and sessions are untouched. */
export function removePrismGroup(state: PrismOrganization, kind: 'partition' | 'folder' | 'chatProject', id: string): PrismOrganization {
  const next = normalizePrismOrganization(state)
  if (kind === 'partition') {
    next.partitions = next.partitions.filter(item => item.id !== id)
    for (const [key, value] of Object.entries(next.projectToPartition)) if (value === id) delete next.projectToPartition[key]
  } else if (kind === 'folder') {
    next.folders = next.folders.filter(item => item.id !== id)
    next.chatProjects = next.chatProjects.map(item => item.folder === id ? { ...item, folder: '' } : item)
  } else {
    next.chatProjects = next.chatProjects.filter(item => item.id !== id)
    for (const [key, value] of Object.entries(next.chatSessions)) if (value === id) delete next.chatSessions[key]
    if (next.selectedChatProject === id) next.selectedChatProject = ''
  }
  return next
}
