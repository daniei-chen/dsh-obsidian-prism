// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 RMvdesi (https://github.com/RMvdesi/obsidian-prism).
// Adapted from src/daemon/wallpaper-scene-ledger.mjs at
// 6a8919dd41ee5db907692d79cbf7094f18787456. Each Harness preview has a
// separate record scoped to the profile and its explicitly configured engine.
import { execFile } from 'node:child_process'
import { lstatSync, promises as fs, renameSync, unlinkSync } from 'node:fs'
import path from 'node:path'
import { assertNoSymlink, atomicWriteFileExclusiveSync, normalizeComparablePath } from './path-guard.ts'
import { readWallpaperConfigText } from './wallpaper-config-file.ts'

const TITLE = /^PrismScene_[a-f0-9]{32}$/
const RECORD = /^(PrismScene_[a-f0-9]{32})\.([1-9]\d{0,9})\.json$/
const MAX_SCANNED_ENTRIES = 256
const MAX_RECOVERY_COMMANDS = 4

export function recordSceneWindow(directory: string, engine: string, title: string): string {
  if (!TITLE.test(title)) throw new Error('Invalid Prism preview title')
  const record = path.join(directory, `${title}.${process.pid}.json`)
  atomicWriteFileExclusiveSync(record, JSON.stringify({ engine }), 0o600)
  return record
}

function ownerExited(pid: number): boolean {
  if (pid > 0xffff_ffff || pid === process.pid) return false
  try { process.kill(pid, 0); return false }
  catch (error) { return (error as NodeJS.ErrnoException).code === 'ESRCH' }
}

export function closeSceneWindow(engine: string, title: string, record: string): Promise<boolean> {
  if (!TITLE.test(title)) return Promise.resolve(false)
  return new Promise<boolean>(resolve => {
    execFile(engine, ['-control', 'closeWallpaper', '-location', title],
      { cwd: path.dirname(engine), windowsHide: true, timeout: 2500 }, error => {
        if (error) { resolve(false); return }
        try { unlinkSync(assertNoSymlink(record)) } catch { /* A stale receipt can be retried. */ }
        resolve(true)
      })
  }).catch(() => false)
}

/** Recover only provably abandoned previews before the next scene startup. */
export async function recoverSceneWindows(directory: string, engine: string, signal: AbortSignal): Promise<void> {
  if (signal.aborted) return
  const deadline = Date.now() + 5000
  try {
    const entries = await fs.opendir(assertNoSymlink(directory, { expectDir: true }))
    let scanned = 0
    let attempts = 0
    for await (const entry of entries) {
      if (signal.aborted || ++scanned > MAX_SCANNED_ENTRIES || attempts >= MAX_RECOVERY_COMMANDS || Date.now() >= deadline) break
      const record = entry.isFile() && RECORD.exec(entry.name)
      if (!record || !ownerExited(Number(record[2]))) continue
      const title = record[1]
      const previous = path.join(directory, entry.name)
      const claimed = path.join(directory, `${title}.${process.pid}.json`)
      try {
        assertNoSymlink(previous)
        if (lstatSync(previous).size > 8192) continue
        const saved = JSON.parse(readWallpaperConfigText(previous))
        if (typeof saved?.engine !== 'string' || normalizeComparablePath(saved.engine) !== normalizeComparablePath(engine)) continue
        // The name encodes ownership. Only the process that moves the record
        // can issue the close command for this abandoned title.
        assertNoSymlink(claimed)
        if (lstatSync(claimed, { throwIfNoEntry: false })) continue
        renameSync(previous, claimed)
      } catch { continue }
      attempts++
      if (!await closeSceneWindow(engine, title, claimed)) {
        try { renameSync(assertNoSymlink(claimed), assertNoSymlink(previous)) }
        catch { /* The record still belongs to this Host until it exits. */ }
      }
    }
  } catch { /* Missing or inaccessible ledger. */ }
}
