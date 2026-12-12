// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 RMvdesi / Obsidian Prism (tiered cache behavior).
// Adapted from beta.10 src/runtime/home-studio-storage.js for native rollups.
import type { SessionDailyModelRollup } from './usage-core.ts'

export const HOME_STUDIO_LOCAL_CHAR_BUDGET = 72_000
export const HOME_STUDIO_CACHE_RECORDS = 600
export const HOME_STUDIO_CACHE_DB = 'dsh-prism-home-studio-v1'
const STORE = 'scopes'
const IDB_TIMEOUT_MS = 2500
type LocalCache = Pick<Storage, 'getItem' | 'setItem'>

/** Keep native main-chat priority and metadata; never fabricate aggregate Session IDs. */
export function buildHomeStudioCache(records: Iterable<readonly [string, SessionDailyModelRollup]>) {
  const entries = [...records]
  if (entries.length > HOME_STUDIO_CACHE_RECORDS) {
    entries.sort((a, b) => Number(a[1].subagent) - Number(b[1].subagent) || b[1].updatedAt - a[1].updatedAt)
  }
  entries.splice(HOME_STUDIO_CACHE_RECORDS)
  entries.sort((a, b) => b[1].updatedAt - a[1].updatedAt)
  const full = JSON.stringify(Object.fromEntries(entries))
  if (full.length <= HOME_STUDIO_LOCAL_CHAR_BUDGET) return { local: full, full }
  // Skip a single oversized record without displacing every other hot record.
  const hot: Array<readonly [string, SessionDailyModelRollup]> = []
  let size = 2
  const hotCandidates = [...entries].sort((a, b) => Number(a[1].subagent) - Number(b[1].subagent) || b[1].updatedAt - a[1].updatedAt)
  for (const entry of hotCandidates) {
    const chars = JSON.stringify(entry[0]).length + 1 + JSON.stringify(entry[1]).length + (hot.length ? 1 : 0)
    if (size + chars > HOME_STUDIO_LOCAL_CHAR_BUDGET) continue
    hot.push(entry)
    size += chars
    if (hot.length === 120) break
  }
  return { local: JSON.stringify(Object.fromEntries(hot)), full }
}

/** Private cache only: no native sessions, settings, files or permissions are written. */
export class HomeStudioStorage {
  private closed = false
  private closing = false
  private db: IDBDatabase | null = null
  private opening: Promise<IDBDatabase | null> | null = null
  private writes = Promise.resolve(false)

  constructor(private readonly storage: LocalCache | undefined, private readonly key: string,
    private readonly getIndexedDB: () => IDBFactory | undefined = () => globalThis.indexedDB) {}

  private local(): string | null {
    try { return this.storage?.getItem(this.key) ?? null } catch { return null }
  }

  private open(): Promise<IDBDatabase | null> {
    if (this.closed) return Promise.resolve(null)
    if (this.opening) return this.opening
    this.opening = new Promise(resolve => {
      let settled = false
      const finish = (db: IDBDatabase | null) => {
        if (settled || this.closed) { db?.close(); if (settled) return; db = null }
        settled = true
        clearTimeout(timer)
        this.db = db
        if (db) db.onversionchange = () => { db.close(); this.db = null; this.opening = null }
        resolve(db)
      }
      const timer = setTimeout(() => finish(null), IDB_TIMEOUT_MS)
      try {
        const idb = this.getIndexedDB()
        if (!idb?.open) { finish(null); return }
        const req = idb.open(HOME_STUDIO_CACHE_DB, 1)
        req.onupgradeneeded = () => {
          if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE)
        }
        req.onsuccess = () => finish(req.result)
        req.onerror = req.onblocked = () => finish(null)
      } catch { finish(null) }
    })
    return this.opening
  }

  private async transact<T>(mode: IDBTransactionMode, action: (store: IDBObjectStore) => IDBRequest<T>): Promise<T | null> {
    const db = await this.open()
    if (!db || this.closed) return null
    return new Promise(resolve => {
      let settled = false
      let tx: IDBTransaction | undefined
      const finish = (value: T | null) => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        resolve(this.closed ? null : value)
      }
      const timer = setTimeout(() => {
        finish(null)
        try { tx?.abort() } catch { /* already settled */ }
      }, IDB_TIMEOUT_MS)
      try {
        tx = db.transaction(STORE, mode)
        const req = action(tx.objectStore(STORE))
        tx.oncomplete = () => finish(req.result ?? null)
        tx.onerror = tx.onabort = () => finish(null)
      } catch { finish(null) }
    })
  }

  /** Accept a full tier only when it belongs to the current local snapshot. */
  async readFull(): Promise<string | null> {
    if (!this.storage || this.closing) return null
    const local = this.local()
    const row = await this.transact<{ v: number; local: string | null; full: string }>('readonly', store => store.get(this.key))
    return row?.v === 1 && row.local === local && this.local() === local && typeof row.full === 'string' ? row.full : null
  }

  /** Writes are serialized so an old, slower IDB transaction cannot replace a newer snapshot. */
  save(records: Iterable<readonly [string, SessionDailyModelRollup]>): void {
    if (!this.storage || this.closing) return
    const payload = buildHomeStudioCache(records)
    try { this.storage.setItem(this.key, payload.local) } catch { /* IDB can still preserve the full tier */ }
    const row = { v: 1, local: this.local(), full: payload.full }
    this.writes = this.writes.then(async () => {
      if (this.closed) return false
      return await this.transact('readwrite', store => store.put(row, this.key)) !== null
    }).catch(() => false)
  }

  /** Flush currently queued cache writes; useful for deterministic storage integration tests. */
  async settled(): Promise<void> { await this.writes }

  close(): void {
    this.closing = true
    // Finish already captured cache snapshots even if the owning view retires.
    void this.writes.finally(() => {
      this.closed = true
      this.db?.close()
      this.db = null
    })
  }
}
