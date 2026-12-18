/** Native state equivalent of Prism project partitions and its separate Chat workspace. */
import { defaultChatTools, normalizeChatTools, type PrismChatTools } from './chat-tools.ts'
import { editPrismChatMetadata, normalizePrismChatMetadata, type PrismChatMetadataRecord } from './sidebar-studio-chat.ts'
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
  /** Sparse Prism Chat annotations. Native session identity and catalog state stay with Harness. */
  chatMetadata: PrismChatMetadataRecord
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

/** Reset a policy mode to upstream defaults for future sessions; existing snapshots are never rewritten. */
export function defaultPrismChatPolicy(mode: PrismChatMode): PrismChatPolicy {
  return {
    instructionsEnabled: false,
    instructions: '',
    tools: defaultChatTools(mode),
    ...(mode === 'spark' ? { sandbox: true } : {}),
  }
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

/** Upstream sidebar-studio Chat ordering: pinned, newest update, then stable ID tie-break. */
export const PRISM_CHAT_TIME_GROUPS = ['pinned', 'today', 'yesterday', 'week', 'earlier'] as const
export type PrismChatTimeGroup = typeof PRISM_CHAT_TIME_GROUPS[number]
export interface PrismChatTimeRow { id: string; pinned: boolean; updatedAt?: number }

const chatTimestamp = (value: number | undefined): number => {
  const numeric = Number(value)
  return Number.isFinite(numeric) ? numeric : 0
}

export function comparePrismChatRows(a: PrismChatTimeRow, b: PrismChatTimeRow): number {
  if (a.pinned !== b.pinned) return Number(b.pinned) - Number(a.pinned)
  const au = chatTimestamp(a.updatedAt), bu = chatTimestamp(b.updatedAt)
  if (au !== bu) return bu - au
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0
}

/** Local calendar-day boundaries keep Yesterday and the 7-day range correct across DST changes. */
export function bucketChatTimeGroup(row: Pick<PrismChatTimeRow, 'pinned' | 'updatedAt'>, nowMs = Date.now()): PrismChatTimeGroup {
  if (row.pinned) return 'pinned'
  const timestamp = chatTimestamp(row.updatedAt)
  if (timestamp <= 0) return 'earlier'
  const now = new Date(Number.isFinite(nowMs) ? nowMs : Date.now())
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1).getTime()
  const week = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6).getTime()
  if (timestamp >= today) return 'today'
  if (timestamp >= yesterday) return 'yesterday'
  if (timestamp >= week) return 'week'
  return 'earlier'
}

/** Project non-empty upstream Chat time groups in order without mutating the source rows. */
export function groupPrismChatRows<T extends PrismChatTimeRow>(rows: readonly T[], nowMs = Date.now()): { group: PrismChatTimeGroup; rows: T[] }[] {
  const buckets = new Map<PrismChatTimeGroup, T[]>()
  for (const row of [...rows].sort(comparePrismChatRows)) {
    const group = bucketChatTimeGroup(row, nowMs)
    const bucket = buckets.get(group)
    if (bucket) bucket.push(row)
    else buckets.set(group, [row])
  }
  return PRISM_CHAT_TIME_GROUPS.flatMap(group => {
    const bucket = buckets.get(group)
    return bucket ? [{ group, rows: bucket }] : []
  })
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
    chatMetadata: normalizePrismChatMetadata(raw.chatMetadata),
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

export type PrismChatContainerKind = 'folder' | 'chatProject'
export type PrismChatContainerChildAction = 'move-to-root' | 'archive'

export interface PrismChatContainerRemovalPlan {
  ok: boolean
  state: PrismOrganization
  affectedSessionIds: string[]
  archivedSessionIds: string[]
  fault?: { sessionId: string; reason: 'not-found' | 'running' | 'unverified' }
}

/**
 * Upstream folder deletion and Spark unlink child policies. A folder can be
 * removed without touching session identity; its projects return to the Pure
 * root, or every session below it is archived. Removing a Spark project moves
 * its children to the Pure root (unbind), and requires the same verified-idle
 * barrier as an upstream Spark unlink.
 */
export function planPrismChatContainerRemoval(
  state: PrismOrganization,
  kind: PrismChatContainerKind,
  id: string,
  childAction: PrismChatContainerChildAction,
  activity: (sessionId: string) => PrismChatMoveActivity,
): PrismChatContainerRemovalPlan {
  const base = normalizePrismOrganization(state)
  const containerId = safe(id, 80)
  const failed = (sessionId: string, reason: NonNullable<PrismChatContainerRemovalPlan['fault']>['reason']): PrismChatContainerRemovalPlan =>
    ({ ok: false, state: base, affectedSessionIds: [], archivedSessionIds: [], fault: { sessionId, reason } })
  const project = kind === 'chatProject' ? base.chatProjects.find(item => item.id === containerId) : undefined
  const exists = kind === 'folder' ? base.folders.some(item => item.id === containerId) : project !== undefined
  if (!containerId || !exists) {
    return failed('', 'not-found')
  }
  const projectIds = new Set(kind === 'folder'
    ? base.chatProjects.filter(item => item.folder === containerId).map(item => item.id)
    : [containerId])
  const affectedSessionIds = Object.entries(base.chatSessions)
    .filter(([, projectId]) => projectIds.has(projectId))
    .map(([sessionId]) => sessionId)

  // Upstream unlink-spark-project refuses the whole operation when any child
  // cannot be verified idle. Pure project ungrouping remains a same-space move.
  if (kind === 'chatProject' && project?.kind === 'spark') {
    for (const sessionId of affectedSessionIds) {
      const evidence = activity(sessionId)
      if (!evidence.verified) return failed(sessionId, 'unverified')
      if (evidence.running) return failed(sessionId, 'running')
    }
  }

  const next = normalizePrismOrganization(base)
  if (kind === 'folder') {
    next.folders = next.folders.filter(item => item.id !== containerId)
    next.chatProjects = next.chatProjects.map(item => item.folder === containerId ? { ...item, folder: '' } : item)
  } else {
    next.chatProjects = next.chatProjects.filter(item => item.id !== containerId)
    if (next.selectedChatProject === containerId) next.selectedChatProject = ''
    for (const sessionId of affectedSessionIds) delete next.chatSessions[sessionId]
  }
  const archivedSessionIds: string[] = []
  if (childAction === 'archive') {
    let metadata = next.chatMetadata
    for (const sessionId of affectedSessionIds) {
      const edit = editPrismChatMetadata(metadata, { kind: 'archive', id: sessionId, archived: true })
      if (edit.changed) metadata = edit.metadata
      archivedSessionIds.push(sessionId)
    }
    next.chatMetadata = metadata
  }
  return { ok: true, state: next, affectedSessionIds, archivedSessionIds }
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

/** Move multiple admitted Chat sessions in one Prism state update without rewriting their frozen snapshots. */
export function movePrismChatSessions(state: PrismOrganization, sessionIds: readonly string[], projectId: string): PrismOrganization {
  let next = normalizePrismOrganization(state)
  for (const sessionId of new Set(sessionIds)) next = movePrismChatSession(next, sessionId, projectId)
  return next
}

/** Native activity evidence for upstream's cross-project Chat move barrier. */
export interface PrismChatMoveActivity {
  /** Effective native running state, including active declared subagents. */
  running: boolean
  /** False when the live native row is gone and activity cannot be verified. */
  verified: boolean
}

export type PrismChatMoveBlockReason = 'running' | 'unverified'
export type PrismChatMoveFaultReason = 'not-found' | 'invalid-target' | PrismChatMoveBlockReason

export interface PrismChatMovePlan {
  ok: boolean
  /** Normalized next state; the normalized input remains unchanged when `ok` is false or nothing moved. */
  state: PrismOrganization
  movedIds: string[]
  unchangedIds: string[]
  crossProjectIds: string[]
  fault?: { sessionId: string; reason: PrismChatMoveFaultReason }
}

/** Build effective native activity from live session/status snapshots, including declared subagents. */
export function prismChatMoveActivityLookup(
  rows: Readonly<Record<string, { parentId?: string; origin?: string; running?: boolean } | undefined>>,
  statuses?: ReadonlyMap<string, { running?: boolean }>,
): (sessionId: string) => PrismChatMoveActivity {
  const activeParents = activePartitionParents(rows, statuses)
  return sessionId => {
    const row = rows[sessionId]
    if (!row) return { running: false, verified: false }
    const running = (statuses?.get(sessionId)?.running ?? row.running) === true || activeParents.has(sessionId)
    return { running, verified: true }
  }
}

/**
 * Upstream move-chat-session semantics: the same placement is a no-op; regrouping inside the
 * Pure/Knowledge space only changes Prism grouping, while cross-project/cross-kind moves require
 * verified idle activity. This planner remains an all-or-nothing preflight; use
 * planPrismChatBatchMoves when upstream per-item batch skips are required.
 */
export function planPrismChatMoves(
  state: PrismOrganization,
  sessionIds: readonly string[],
  projectId: string,
  activity: (sessionId: string) => PrismChatMoveActivity,
): PrismChatMovePlan {
  const base = normalizePrismOrganization(state)
  const target = safe(projectId, 80)
  const projects = new Map(base.chatProjects.map(item => [item.id, item]))
  const failed = (sessionId: string, reason: PrismChatMoveFaultReason): PrismChatMovePlan =>
    ({ ok: false, state: base, movedIds: [], unchangedIds: [], crossProjectIds: [], fault: { sessionId, reason } })
  if (target && !projects.has(target)) return failed('', 'invalid-target')
  const pending: string[] = []
  const unchangedIds: string[] = []
  const crossProjectIds: string[] = []
  for (const rawId of new Set(sessionIds)) {
    const session = safe(rawId, 128)
    const snapshot = session ? base.sessionInstructions[session] : undefined
    if (!session || !snapshot) return failed(session, 'not-found')
    const current = base.chatSessions[session] ?? ''
    if (current === target) { unchangedIds.push(session); continue }
    const currentProject = current ? projects.get(current) : undefined
    const targetProject = target ? projects.get(target) : undefined
    const currentKind = currentProject?.kind ?? snapshot.mode
    const targetKind = targetProject?.kind ?? 'pure'
    if (currentKind !== 'pure' || targetKind !== 'pure') {
      const evidence = activity(session)
      if (!evidence.verified) return failed(session, 'unverified')
      if (evidence.running) return failed(session, 'running')
      crossProjectIds.push(session)
    }
    pending.push(session)
  }
  for (const session of pending) {
    if (target) base.chatSessions[session] = target
    else delete base.chatSessions[session]
  }
  return { ok: true, state: base, movedIds: pending, unchangedIds, crossProjectIds }
}

export interface PrismChatBatchMoveSelection {
  id: string
  /** Prism placement observed when this row was selected. */
  placement: string
}

export type PrismChatBatchMoveSkipReason = 'not-found' | PrismChatMoveBlockReason | 'stale'

export interface PrismChatBatchMovePlan {
  ok: boolean
  state: PrismOrganization
  movedIds: string[]
  unchangedIds: string[]
  skippedIds: string[]
  skipped: { id: string; reason: PrismChatBatchMoveSkipReason }[]
  crossProjectIds: string[]
  fault?: { reason: 'invalid-target' }
}

/**
 * Upstream batch-chat-sessions move semantics: validate each selected row against its
 * observed placement, move every admissible row, and report the rest as skipped in the
 * same Prism revision. A stale or blocked row never prevents an otherwise valid move.
 */
export function planPrismChatBatchMoves(
  state: PrismOrganization,
  selected: readonly PrismChatBatchMoveSelection[],
  projectId: string,
  activity: (sessionId: string) => PrismChatMoveActivity,
): PrismChatBatchMovePlan {
  const base = normalizePrismOrganization(state)
  const target = safe(projectId, 80)
  const projects = new Map(base.chatProjects.map(item => [item.id, item]))
  const empty = (): PrismChatBatchMovePlan => ({
    ok: true, state: base, movedIds: [], unchangedIds: [], skippedIds: [], skipped: [], crossProjectIds: [],
  })
  if (target && !projects.has(target)) {
    return { ...empty(), ok: false, fault: { reason: 'invalid-target' } }
  }
  const plan = empty()
  const seen = new Set<string>()
  for (const item of selected) {
    const session = safe(item.id, 128)
    if (!session || seen.has(session)) continue
    seen.add(session)
    const snapshot = base.sessionInstructions[session]
    if (!snapshot) {
      plan.skippedIds.push(session)
      plan.skipped.push({ id: session, reason: 'not-found' })
      continue
    }
    const observed = safe(item.placement, 80)
    const current = base.chatSessions[session] ?? ''
    if (current !== observed) {
      plan.skippedIds.push(session)
      plan.skipped.push({ id: session, reason: 'stale' })
      continue
    }
    if (current === target) {
      plan.unchangedIds.push(session)
      continue
    }
    const currentProject = current ? projects.get(current) : undefined
    const targetProject = target ? projects.get(target) : undefined
    const currentKind = currentProject?.kind ?? snapshot.mode
    const targetKind = targetProject?.kind ?? 'pure'
    if (currentKind !== 'pure' || targetKind !== 'pure') {
      const evidence = activity(session)
      const reason: PrismChatMoveBlockReason | undefined = !evidence.verified ? 'unverified'
        : evidence.running ? 'running' : undefined
      if (reason) {
        plan.skippedIds.push(session)
        plan.skipped.push({ id: session, reason })
        continue
      }
      plan.crossProjectIds.push(session)
    }
    if (target) base.chatSessions[session] = target
    else delete base.chatSessions[session]
    plan.movedIds.push(session)
  }
  return plan
}

/** Ephemeral client selection for visible Prism-admitted Chat rows; never persisted. */
export interface PrismChatSelection {
  active: boolean
  /** Selected session ID mapped to the Prism project placement observed when it was selected. */
  selected: ReadonlyMap<string, string>
}

export type PrismChatSelectionAction =
  | { kind: 'enter' }
  | { kind: 'exit' }
  | { kind: 'clear' }
  | { kind: 'toggle'; id: string; placement: string }
  | { kind: 'prune'; eligible: ReadonlyMap<string, string> }

export function createPrismChatSelection(): PrismChatSelection {
  return { active: false, selected: new Map() }
}

/** Selection is transient UI state; pruning also rejects rows whose Prism project changed. */
export function editPrismChatSelection(current: PrismChatSelection, action: PrismChatSelectionAction): PrismChatSelection {
  switch (action.kind) {
    case 'enter':
      return current.active && current.selected.size === 0 ? current : { active: true, selected: new Map() }
    case 'exit':
      return !current.active && current.selected.size === 0 ? current : { active: false, selected: new Map() }
    case 'clear':
      return !current.active || current.selected.size === 0 ? current : { active: true, selected: new Map() }
    case 'toggle': {
      if (!current.active || !action.id) return current
      const selected = new Map(current.selected)
      if (selected.has(action.id)) selected.delete(action.id)
      else selected.set(action.id, action.placement)
      return { active: true, selected }
    }
    case 'prune': {
      if (!current.active || current.selected.size === 0) return current
      const selected = new Map<string, string>()
      let changed = false
      for (const [id, placement] of current.selected) {
        if (!action.eligible.has(id) || action.eligible.get(id) !== placement) { changed = true; continue }
        selected.set(id, placement)
      }
      return changed ? { active: true, selected } : current
    }
  }
}
