import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { atomicWriteFileExclusiveSync, assertNoSymlink } from './path-guard.ts'

export const CONFIG_SNAPSHOT_MAX_COUNT = 5
export const CONFIG_SNAPSHOT_MAX_BYTES = 20 * 1024
const SNAPSHOT_FILE_RE = /^snapshot-[a-f0-9-]{36}\.json$/i
const SNAPSHOT_ID_RE = /^[a-f0-9-]{36}$/i
const SENSITIVE_KEY_RE = /(?:key|token|secret|password|auth)/i
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype'])

export interface ConfigSnapshotServiceOptions { directory?: string }

interface SnapshotRecord {
  id: string
  createdAt: string
  reason: string
  bytes: number
  settings: Record<string, unknown>
}

function defaultSnapshotsDirectory(): string {
  const dshHome = process.env.DSH_HOME?.trim()
  const root = dshHome || path.join(os.homedir(), '.dsh')
  return path.join(root, 'ui-prism', 'settings-snapshots')
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function sanitize(value: unknown, depth = 0): unknown {
  if (depth > 12 || value === null || typeof value === 'boolean') return value
  if (typeof value === 'string') return value
    .replace(/\bBearer\s+[A-Za-z0-9._~+/-]{8,}/gi, 'Bearer [REDACTED]')
    .replace(/([a-z][a-z\d+.-]*:\/\/)[^\s/@]+@/gi, '$1***@')
    .replace(/([?&](?:api_?key|token|secret|password)=)[^&#\s]*/gi, '$1[REDACTED]')
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  if (Array.isArray(value)) return value.slice(0, 2048).map(item => sanitize(item, depth + 1))
  if (!isPlainRecord(value)) return null
  const result: Record<string, unknown> = {}
  for (const [key, item] of Object.entries(value)) {
    if (FORBIDDEN_KEYS.has(key) || SENSITIVE_KEY_RE.test(key)) continue
    if (item === undefined || typeof item === 'function' || typeof item === 'symbol') continue
    result[key] = sanitize(item, depth + 1)
  }
  return result
}

function stable(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stable).join(',')}]`
  if (!isPlainRecord(value)) return JSON.stringify(value) ?? 'null'
  return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${stable(value[key])}`).join(',')}}`
}

export class ConfigSnapshotService {
  readonly directory: string

  constructor(options: ConfigSnapshotServiceOptions = {}) {
    this.directory = path.resolve(options.directory ?? defaultSnapshotsDirectory())
  }

  private ensureDirectory(): void {
    assertNoSymlink(this.directory, { expectDir: true })
    fs.mkdirSync(this.directory, { recursive: true, mode: 0o700 })
    assertNoSymlink(this.directory, { expectDir: true })
  }

  private readRecord(id: unknown): SnapshotRecord | undefined {
    if (typeof id !== 'string' || !SNAPSHOT_ID_RE.test(id)) return undefined
    const file = path.join(this.directory, `snapshot-${id}.json`)
    assertNoSymlink(file)
    if (!fs.existsSync(file)) return undefined
    const stat = fs.statSync(file)
    if (!stat.isFile() || stat.size >= CONFIG_SNAPSHOT_MAX_BYTES) return undefined
    const parsed: unknown = JSON.parse(fs.readFileSync(file, 'utf8'))
    if (!isPlainRecord(parsed) || parsed.id !== id || !isPlainRecord(parsed.settings)) return undefined
    return {
      id,
      createdAt: typeof parsed.createdAt === 'string' ? parsed.createdAt : '',
      reason: typeof parsed.reason === 'string' ? parsed.reason.slice(0, 80) : 'manual',
      bytes: stat.size,
      settings: sanitize(parsed.settings) as Record<string, unknown>,
    }
  }

  list(): Record<string, unknown> {
    this.ensureDirectory()
    const entries = fs.readdirSync(this.directory, { withFileTypes: true })
    const snapshots = entries.flatMap(entry => {
      if (!SNAPSHOT_FILE_RE.test(entry.name) || entry.isSymbolicLink() || !entry.isFile()) return []
      const id = entry.name.slice('snapshot-'.length, -'.json'.length)
      try {
        const record = this.readRecord(id)
        return record === undefined ? [] : [{ id: record.id, createdAt: record.createdAt, reason: record.reason, bytes: record.bytes }]
      } catch { return [] }
    }).sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id))
    return { ok: true, snapshots: snapshots.slice(0, CONFIG_SNAPSHOT_MAX_COUNT) }
  }

  create(payload: Record<string, unknown>): Record<string, unknown> {
    if (!isPlainRecord(payload.settings)) return { ok: false, error: 'Expected a Prism settings object' }
    const settings = sanitize(payload.settings) as Record<string, unknown>
    const id = crypto.randomUUID()
    const createdAt = new Date().toISOString()
    const reason = typeof payload.reason === 'string'
      ? payload.reason.replace(/[\0\r\n\t]+/g, ' ').trim().slice(0, 80) || 'manual'
      : 'manual'
    const record = { version: 1, id, createdAt, reason, settings }
    const text = `${JSON.stringify(record, null, 2)}\n`
    const bytes = Buffer.byteLength(text, 'utf8')
    if (bytes >= CONFIG_SNAPSHOT_MAX_BYTES) return { ok: false, error: 'Snapshot exceeds the 20 KB limit' }
    this.ensureDirectory()
    atomicWriteFileExclusiveSync(path.join(this.directory, `snapshot-${id}.json`), text, 0o600)
    const all = fs.readdirSync(this.directory, { withFileTypes: true })
      .filter(entry => SNAPSHOT_FILE_RE.test(entry.name) && entry.isFile() && !entry.isSymbolicLink())
      .map(entry => {
        const idValue = entry.name.slice('snapshot-'.length, -'.json'.length)
        try {
          const record = this.readRecord(idValue)
          return record ? { id: idValue, createdAt: record.createdAt } : undefined
        } catch { return undefined }
      })
      .filter((entry): entry is { id: string; createdAt: string } => entry !== undefined)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id))
    for (const stale of all.slice(CONFIG_SNAPSHOT_MAX_COUNT)) {
      const file = path.join(this.directory, `snapshot-${stale.id}.json`)
      assertNoSymlink(file)
      try { fs.unlinkSync(file) } catch { /* Keep committed snapshot if an old file cannot be pruned. */ }
    }
    return { ok: true, id, createdAt, reason, bytes }
  }

  preview(rawId: unknown): Record<string, unknown> {
    try {
      const record = this.readRecord(rawId)
      return record === undefined ? { ok: false, error: 'Snapshot was not found or is invalid' } : { ok: true, ...record }
    } catch {
      return { ok: false, error: 'Snapshot was not found or is invalid' }
    }
  }

  diff(payload: Record<string, unknown>): Record<string, unknown> {
    const snapshot = this.readRecord(payload.id)
    if (snapshot === undefined || !isPlainRecord(payload.settings)) return { ok: false, error: 'Snapshot or current settings are unavailable' }
    const current = sanitize(payload.settings) as Record<string, unknown>
    const changed: Array<{ key: string; before: unknown; after: unknown }> = []
    const added: Array<{ key: string; value: unknown }> = []
    const removed: Array<{ key: string; value: unknown }> = []
    const keys = new Set([...Object.keys(snapshot.settings), ...Object.keys(current)])
    for (const key of [...keys].sort()) {
      const before = snapshot.settings[key]
      const after = current[key]
      if (!Object.hasOwn(snapshot.settings, key)) added.push({ key, value: after })
      else if (!Object.hasOwn(current, key)) removed.push({ key, value: before })
      else if (stable(before) !== stable(after)) changed.push({ key, before, after })
    }
    return { ok: true, id: snapshot.id, createdAt: snapshot.createdAt, changed, added, removed,
      hasChanges: changed.length > 0 || added.length > 0 || removed.length > 0 }
  }

  handleAction(action: string, payload: Record<string, unknown> = {}): Record<string, unknown> {
    if (action === 'list') return this.list()
    if (action === 'create') return this.create(payload)
    if (action === 'preview') return this.preview(payload.id)
    if (action === 'diff') return this.diff(payload)
    return { ok: false, error: `Unknown settings snapshot action: ${action}` }
  }
}
