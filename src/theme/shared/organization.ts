/** Native state equivalent of Prism project partitions and its separate Chat workspace. */
import { defaultChatTools, normalizeChatTools, type PrismChatTools } from './chat-tools.ts'
export interface PrismPartition { id: string; name: string; collapsed: boolean }
export type PrismChatMode = 'pure' | 'spark'
export const PRISM_CHAT_INSTRUCTION_LIMIT = 8000
export interface PrismChatInstructions { instructionsEnabled: boolean; instructions: string }
export interface PrismChatPolicy extends PrismChatInstructions {
  tools: PrismChatTools
  /** Spark follows upstream's enabled default; Pure always starts read-only. */
  sandbox?: boolean
}
export type PrismChatSandbox = 'read-only' | 'workspace-write' | 'inherit'
export type PrismNativeSandboxMode = Exclude<PrismChatSandbox, 'inherit'> | 'danger-full-access'
export interface PrismChatPermissions {
  sandbox: PrismChatSandbox
  /** UI admission only. The Host's durable native receipt is the initialization authority. */
  initialized: boolean
}
export interface PrismChatSnapshot { mode: PrismChatMode; instructions: string; tools?: PrismChatTools; permissions?: PrismChatPermissions }
export interface PrismChatPermissionStatus {
  available: boolean
  sessionId: string
  initialized: boolean
  sandbox?: PrismChatSandbox
  initialMode?: PrismNativeSandboxMode
  effectiveMode?: PrismNativeSandboxMode
  error?: string
}
export const PRISM_CHAT_PERMISSION_COMMAND = '/prism-chat-permissions'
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
  return { mode, instructions: instructions.trim() ? instructions : '', tools: normalizeChatTools(policy.tools, mode),
    permissions: { sandbox: mode === 'pure' ? 'read-only' : policy.sandbox === false ? 'inherit' : 'workspace-write', initialized: false } }
}

/** A matched slash command is not evidence that a native permission write succeeded. */
export function assertChatPermissionCommandSucceeded(value: unknown): void {
  const remote = value as { ok?: boolean; error?: { message?: string }; value?: { commandId?: string; result?: { kind?: string; text?: string } } } | null
  if (remote?.ok === true && typeof remote.value?.commandId === 'string' && remote.value.commandId
    && remote.value.result?.kind === 'success') return
  throw new Error(remote?.error?.message || remote?.value?.result?.text || 'Harness did not successfully execute Chat permission verification.')
}

/** Require the Host's persisted receipt and effective policy, rather than a command admission acknowledgement. */
export function assertChatPermissionsInitialized(value: unknown, sessionId: string, permissions: PrismChatPermissions): asserts value is PrismChatPermissionStatus {
  const result = value as Partial<PrismChatPermissionStatus> | null
  const nativeMode = (mode: unknown) => mode === 'read-only' || mode === 'workspace-write' || mode === 'danger-full-access'
  const admitted = (mode: unknown) => permissions.sandbox === 'inherit' || mode === 'read-only'
    || permissions.sandbox === 'workspace-write' && mode === 'workspace-write'
  if (!result || result.available !== true || result.initialized !== true || result.sessionId !== sessionId
    || result.sandbox !== permissions.sandbox || !nativeMode(result.initialMode) || !nativeMode(result.effectiveMode)
    || !admitted(result.initialMode) || !permissions.initialized && !admitted(result.effectiveMode)) {
    throw new Error(typeof result?.error === 'string' && result.error ? result.error : 'Harness did not confirm Chat sandbox initialization.')
  }
}
// Partition naming, ordering and placement adapted from Obsidian Prism beta.10
// vendor/project-partitions/partitions-client.js, RMvdesi et al. (GPL-3.0-only).
const safe = (value: unknown, max = 128): string => {
  const key = typeof value === 'string' ? value.trim().replace(/[\u0000-\u001f\u007f]/g, '').slice(0, max) : ''
  return ['__proto__', 'constructor', 'prototype'].includes(key) ? '' : key
}

export const PARTITION_SESSION_LIMIT = 8

/** Keep pinned items ahead of recent ones; ties preserve the native list order. */
export function comparePartitionRows(a: { pinned: boolean; updatedAt?: number }, b: { pinned: boolean; updatedAt?: number }): number {
  return Number(b.pinned) - Number(a.pinned) || (b.updatedAt ?? 0) - (a.updatedAt ?? 0)
}

/** Only declared subagents may propagate activity, never a fork with a parent ID. */
export function activePartitionParents(
  rows: Readonly<Record<string, { parentId?: string; origin?: string; running?: boolean } | undefined>>,
  statuses?: ReadonlyMap<string, { running?: boolean }>,
): ReadonlySet<string> {
  const active = new Set<string>()
  for (const [id, row] of Object.entries(rows)) {
    if (row?.origin !== 'subagent' || !(statuses?.get(id)?.running ?? row.running)) continue
    let child = row
    while (child.origin === 'subagent' && child.parentId && !active.has(child.parentId)) {
      active.add(child.parentId)
      const parent = rows[child.parentId]
      if (!parent) break
      child = parent
    }
  }
  return active
}

/** A session can belong to more than one workspace. Preserve the native order and
 * membership without scanning every project's IDs for every visible row. */
export function partitionMembership(workspaces: readonly { workspaceId: string; sessionIds: readonly string[] }[]) {
  const index = new Map<string, string[]>()
  for (const project of workspaces) {
    for (const id of new Set(project.sessionIds)) {
      const destinations = index.get(id)
      if (destinations) destinations.push(project.workspaceId)
      else index.set(id, [project.workspaceId])
    }
  }
  return index
}

/** Retain the active conversation in a short list without changing the source order. */
export function partitionPage<T extends { id: string }>(rows: T[], current: string | undefined): T[] {
  if (rows.length <= PARTITION_SESSION_LIMIT) return rows
  const page = rows.slice(0, PARTITION_SESSION_LIMIT)
  const active = current && rows.find(item => item.id === current)
  if (active && !page.includes(active)) page[page.length - 1] = active
  return page
}

export function partitionRelativeTime(timestamp: number, nowLabel: string, now = Date.now()): string {
  if (!Number.isFinite(timestamp) || timestamp <= 0) return ''
  const minutes = Math.floor((now - timestamp) / 60000)
  if (minutes < 1) return nowLabel
  if (minutes < 60) return minutes + 'm'
  if (minutes < 1440) return Math.floor(minutes / 60) + 'h'
  return Math.floor(minutes / 1440) + 'd'
}
export type PartitionChange =
  | { kind: 'save'; name: string; id?: string; workspace?: string }
  | { kind: 'move'; id: string; delta: -1 | 1 }
  | { kind: 'assign'; workspace: string; id: string }

/** Apply one validated change to a fresh settings draft. No partial move on a stale target. */
export function editPrismPartition(state: PrismOrganization, change: PartitionChange,
  workspaces: readonly { workspaceId: string }[]): 'organizationStale' | 'organizationLimit' | 'organizationWorkspaceMissing' | 'organizationDuplicate' | 'organizationInvalidName' | undefined {
  const { partitions, projectToPartition } = state
  const index = partitions.findIndex(item => item.id === change.id)
  if (change.id && index < 0) return 'organizationStale'
  if (change.kind === 'move') {
    const to = index + change.delta
    if (index < 0 || to < 0 || to >= partitions.length) return 'organizationStale'
    const [item] = partitions.splice(index, 1)
    partitions.splice(to, 0, item!)
    return
  }
  const workspace = change.workspace
  if (workspace !== undefined) {
    if (!workspace || safe(workspace) !== workspace || !workspaces.some(item => item.workspaceId === workspace)) return 'organizationWorkspaceMissing'
    if ((change.kind === 'save' || change.id) && !Object.hasOwn(projectToPartition, workspace)
      && Object.keys(projectToPartition).length >= 500) return 'organizationLimit'
  }
  let target = partitions[index]
  if (change.kind === 'save') {
    const name = safe(change.name, 60).trim()
    if (!name) return 'organizationInvalidName'
    if (partitions.some(p => p.id !== change.id && p.name.toLowerCase() === name.toLowerCase())) return 'organizationDuplicate'
    if (target) target.name = name
    else {
      if (partitions.length >= 100) return 'organizationLimit'
      target = { id: crypto.randomUUID(), name, collapsed: false }
      partitions.push(target)
    }
  }
  if (workspace !== undefined) {
    if (target) {
      projectToPartition[workspace] = target.id
      target.collapsed = false
    } else delete projectToPartition[workspace]
  }
}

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
  let count = 0
  for (const [raw, target] of Object.entries(value)) {
    if (count >= limit) break
    const id = safe(raw), destination = safe(target, 80)
    if (!id || !valid.has(destination)) continue
    if (!Object.hasOwn(result, id)) count++
    result[id] = destination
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
    let count = 0
    for (const [key, value] of Object.entries(raw.expandedProjects)) {
      if (count >= 500) break
      const id = safe(key)
      if (!id || typeof value !== 'boolean') continue
      if (!Object.hasOwn(expandedProjects, id)) count++
      expandedProjects[id] = value
    }
  }
  const chatPolicy = Object.fromEntries((['pure', 'spark'] as const).map(mode => {
    const policy = (raw.chatPolicy as Record<string, PrismChatPolicy> | undefined)?.[mode]
    return [mode, { instructionsEnabled: policy?.instructionsEnabled === true, instructions: sanitizeChatInstructions(policy?.instructions),
      tools: normalizeChatTools(policy?.tools, mode, defaultChatTools(mode)),
      ...(typeof policy?.sandbox === 'boolean' ? { sandbox: policy.sandbox } : {}) }]
  })) as PrismOrganization['chatPolicy']
  const sessionInstructions = Object.create(null) as PrismOrganization['sessionInstructions']
  if (raw.sessionInstructions && typeof raw.sessionInstructions === 'object' && !Array.isArray(raw.sessionInstructions)) {
    for (const [key, value] of Object.entries(raw.sessionInstructions).slice(0, 2000)) {
      if (!safe(key) || !value || typeof value !== 'object') continue
      const snapshot = value as PrismChatSnapshot
      const mode = snapshot.mode === 'spark' ? 'spark' : 'pure'
      sessionInstructions[safe(key)] = { mode, instructions: sanitizeChatInstructions(snapshot.instructions),
        ...(Object.hasOwn(snapshot, 'tools') ? { tools: normalizeChatTools(snapshot.tools, mode) } : {}),
        // Absence denotes a legacy session. Never retrofit permissions from current project settings.
        ...(Object.hasOwn(snapshot, 'permissions') ? { permissions: {
          sandbox: mode === 'pure' ? 'read-only' as const : snapshot.permissions?.sandbox === 'inherit' ? 'inherit' as const
            : snapshot.permissions?.sandbox === 'workspace-write' ? 'workspace-write' as const : 'read-only' as const,
          initialized: snapshot.permissions?.initialized === true,
        } } : {}) }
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

/** Move an existing native Chat session between Prism Chat projects without rewriting its frozen policy. */
export function movePrismChatSession(state: PrismOrganization, sessionId: string, projectId: string): PrismOrganization {
  const next = normalizePrismOrganization(state)
  const session = safe(sessionId, 128)
  const project = safe(projectId, 80)
  if (!session || !Object.hasOwn(next.sessionInstructions, session)) return next
  if (!project) { delete next.chatSessions[session]; return next }
  if (!next.chatProjects.some(item => item.id === project)) return next
  next.chatSessions[session] = project
  return next
}
