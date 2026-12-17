// SPDX-License-Identifier: GPL-3.0-only
// Prism-local Chat annotations adapted from RMvdesi/obsidian-prism beta.10
// vendor/sidebar-studio/state-machine.mjs and sidebar-service.mjs.
// Harness remains the owner of every native Session, catalog row and annotation.

export const PRISM_CHAT_METADATA_LIMIT = 2000
export const PRISM_CHAT_BATCH_LIMIT = 100
export const PRISM_CHAT_TITLE_LIMIT = 120

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype'])
const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f]/u

/** Persisted Prism annotations are sparse, matching upstream assignments. */
export interface PrismChatMetadata {
  readonly pinned?: true
  readonly archived?: true
  readonly titleOverride?: string
}

export type PrismChatMetadataRecord = Record<string, PrismChatMetadata>

function safeKey(value: unknown, max = 128): string {
  const key = typeof value === 'string' ? value.trim().slice(0, max) : ''
  return key && !FORBIDDEN_KEYS.has(key) ? key : ''
}

/** Upstream accepts a non-empty, control-free title of at most 120 characters. */
export function sanitizePrismChatTitle(value: unknown): string {
  const title = typeof value === 'string' ? value.trim() : ''
  return title && title.length <= PRISM_CHAT_TITLE_LIMIT && !CONTROL_CHARACTERS.test(title) ? title : ''
}

function sameMetadata(a: PrismChatMetadata | undefined, b: PrismChatMetadata): boolean {
  return Boolean(a)
    && a?.pinned === b.pinned
    && a?.archived === b.archived
    && a?.titleOverride === b.titleOverride
}

function cleanMetadata(value: unknown): PrismChatMetadata | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined
  const raw = value as Record<string, unknown>
  const titleOverride = sanitizePrismChatTitle(raw.titleOverride)
  const archived = raw.archived === true
  const pinned = !archived && raw.pinned === true
  if (!pinned && !archived && !titleOverride) return undefined
  return {
    ...(pinned ? { pinned: true as const } : {}),
    ...(archived ? { archived: true as const } : {}),
    ...(titleOverride ? { titleOverride } : {}),
  }
}
export function normalizePrismChatMetadata(value: unknown): PrismChatMetadataRecord {
  const result = Object.create(null) as PrismChatMetadataRecord
  if (!value || typeof value !== 'object' || Array.isArray(value)) return result
  let count = 0
  for (const [rawId, rawMetadata] of Object.entries(value)) {
    if (count >= PRISM_CHAT_METADATA_LIMIT) break
    const id = safeKey(rawId)
    const metadata = cleanMetadata(rawMetadata)
    if (!id || !metadata) continue
    if (!Object.hasOwn(result, id)) count += 1
    result[id] = metadata
  }
  return result
}

export interface PrismNativeChatAnnotations {
  readonly title?: string
  readonly pinned?: boolean
  readonly archived?: boolean
}

export interface PrismProjectedChatAnnotations {
  readonly title: string
  readonly pinned: boolean
  readonly archived: boolean
  readonly titleOverride?: string
}

/** Upstream projection: local title wins; native and local archive states are ORed;
 * an archived row can never also present a pin. */
export function projectPrismChatAnnotations(
  native: PrismNativeChatAnnotations,
  metadata: PrismChatMetadata | undefined,
): PrismProjectedChatAnnotations {
  const titleOverride = sanitizePrismChatTitle(metadata?.titleOverride)
  const archived = native.archived === true || metadata?.archived === true
  return {
    title: titleOverride || (typeof native.title === 'string' ? native.title : ''),
    pinned: !archived && (native.pinned === true || metadata?.pinned === true),
    archived,
    ...(titleOverride ? { titleOverride } : {}),
  }
}

export type PrismChatMetadataChange =
  | { readonly kind: 'pin'; readonly id: string; readonly pinned: boolean }
  | { readonly kind: 'rename'; readonly id: string; readonly title: string }
  | { readonly kind: 'archive'; readonly id: string; readonly archived: boolean }

export interface PrismChatMetadataChangePlan {
  readonly metadata: PrismChatMetadataRecord
  readonly changed: boolean
  readonly fault?: 'invalid-id' | 'invalid-title'
}

/** Apply one sparse upstream metadata event without touching Harness session state. */
export function editPrismChatMetadata(
  value: PrismChatMetadataRecord,
  change: PrismChatMetadataChange,
): PrismChatMetadataChangePlan {
  const current = normalizePrismChatMetadata(value)
  const id = safeKey(change.id)
  if (!id) return { metadata: current, changed: false, fault: 'invalid-id' }
  const before = current[id]
  let next: PrismChatMetadata = { ...(before ?? {}) }
  if (change.kind === 'rename') {
    const title = sanitizePrismChatTitle(change.title)
    if (!title) return { metadata: current, changed: false, fault: 'invalid-title' }
    next = { ...next, titleOverride: title }
  } else if (change.kind === 'pin') {
    if (change.pinned) next = { ...next, pinned: true }
    else delete (next as { pinned?: true }).pinned
  } else if (change.archived) {
    next = { ...next, archived: true }
    delete (next as { pinned?: true }).pinned
  } else {
    delete (next as { archived?: true }).archived
  }
  const cleaned = cleanMetadata(next)
  if (sameMetadata(before, cleaned ?? {}) || (!before && !cleaned)) return { metadata: current, changed: false }
  const result = Object.assign(Object.create(null), current) as PrismChatMetadataRecord
  if (cleaned) result[id] = cleaned
  else delete result[id]
  return { metadata: result, changed: true }
}

export interface PrismChatArchiveEvidence {
  /** False covers unknown, missing, and unassigned Chat identities. */
  readonly assigned: boolean
  readonly archived?: boolean
  readonly running?: boolean
  readonly blocked?: boolean
  /** A missing live catalog row cannot be treated as idle. */
  readonly verified?: boolean
}

export type PrismChatArchiveSkipReason = 'invalid-id' | 'not-found' | 'already-archived' | 'running' | 'unverified'

export interface PrismChatArchiveSkip {
  readonly id: string
  readonly reason: PrismChatArchiveSkipReason
}

export interface PrismChatArchivePlan {
  readonly ok: boolean
  readonly metadata: PrismChatMetadataRecord
  readonly archivedIds: string[]
  readonly skippedIds: string[]
  readonly skipped: PrismChatArchiveSkip[]
  readonly fault?: 'batch-limit' | 'invalid-ids'
}

/** Upstream batch archive: at most 100 raw ids, de-duplicated, partial success,
 * and running/blocked or unverifiable rows are protected rather than failed. */
export function planPrismChatBatchArchive(
  value: PrismChatMetadataRecord,
  sessionIds: readonly string[],
  evidence: (sessionId: string) => PrismChatArchiveEvidence,
): PrismChatArchivePlan {
  const current = normalizePrismChatMetadata(value)
  const failed = (fault: PrismChatArchivePlan['fault']): PrismChatArchivePlan =>
    ({ ok: false, metadata: current, archivedIds: [], skippedIds: [], skipped: [], fault })
  if (!Array.isArray(sessionIds) || sessionIds.length === 0 || sessionIds.length > PRISM_CHAT_BATCH_LIMIT) {
    return failed('batch-limit')
  }
  const ids: string[] = []
  const skipped: PrismChatArchiveSkip[] = []
  const seen = new Set<string>()
  for (const rawId of sessionIds) {
    const id = safeKey(rawId)
    if (!id) {
      skipped.push({ id: typeof rawId === 'string' ? rawId.slice(0, 128) : '', reason: 'invalid-id' })
      continue
    }
    if (seen.has(id)) continue
    seen.add(id)
    ids.push(id)
  }
  if (!ids.length) return failed('invalid-ids')

  let metadata = current
  const archivedIds: string[] = []
  for (const id of ids) {
    const state = evidence(id)
    if (!state.assigned) {
      skipped.push({ id, reason: 'not-found' })
      continue
    }
    if (metadata[id]?.archived === true || state.archived === true) {
      skipped.push({ id, reason: 'already-archived' })
      continue
    }
    if (state.verified !== true) {
      skipped.push({ id, reason: 'unverified' })
      continue
    }
    if (state.running === true || state.blocked === true) {
      skipped.push({ id, reason: 'running' })
      continue
    }
    const change = editPrismChatMetadata(metadata, { kind: 'archive', id, archived: true })
    if (change.fault) {
      skipped.push({ id, reason: 'invalid-id' })
      continue
    }
    metadata = change.metadata
    archivedIds.push(id)
  }
  return {
    ok: true,
    metadata,
    archivedIds,
    skippedIds: skipped.map(item => item.id),
    skipped,
  }
}

export interface PrismBackgroundTask {
  readonly id: string
  readonly title: string
  readonly status: 'blocked' | 'running'
  readonly statusStartedAt?: number
  readonly mode: 'chat' | 'code'
  readonly hidden?: boolean
}

export interface PrismBackgroundBadge {
  readonly targetMode: 'chat' | 'code'
  readonly status: 'blocked' | 'running'
  readonly count: number
  readonly blockedCount: number
  readonly runningCount: number
  readonly primary: PrismBackgroundTask
  readonly items: readonly PrismBackgroundTask[]
}

const statusPriority = (status: PrismBackgroundTask['status']) => status === 'blocked' ? 0 : 1

/** Upstream non-active-mode badge: blocked outranks running, deterministic task
 * ordering, a total count, and a bounded preview of at most twelve tasks. */
export function selectPrismBackgroundBadge(
  activeMode: 'code' | 'chat',
  candidates: readonly PrismBackgroundTask[],
): PrismBackgroundBadge | null {
  const targetMode = activeMode === 'code' ? 'chat' : 'code'
  const tasks = candidates.filter(item => !item.hidden && item.mode === targetMode
    && (item.status === 'blocked' || item.status === 'running'))
  if (!tasks.length) return null
  const sorted = [...tasks].sort((a, b) => {
    const priority = statusPriority(a.status) - statusPriority(b.status)
    if (priority) return priority
    const at = Number.isFinite(a.statusStartedAt) && Number(a.statusStartedAt) > 0 ? Number(a.statusStartedAt) : Number.MAX_SAFE_INTEGER
    const bt = Number.isFinite(b.statusStartedAt) && Number(b.statusStartedAt) > 0 ? Number(b.statusStartedAt) : Number.MAX_SAFE_INTEGER
    if (at !== bt) return at - bt
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0
  })
  const blockedCount = tasks.filter(item => item.status === 'blocked').length
  const runningCount = tasks.length - blockedCount
  return {
    targetMode,
    status: blockedCount > 0 ? 'blocked' : 'running',
    count: tasks.length,
    blockedCount,
    runningCount,
    primary: sorted[0]!,
    items: sorted.slice(0, 12),
  }
}
