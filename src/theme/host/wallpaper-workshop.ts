// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 RMvdesi (https://github.com/RMvdesi/obsidian-prism).
// Adapted 2026-12-10 from vendor/wallpaper/steam-connector.mjs at
// 6a8919dd41ee5db907692d79cbf7094f18787456. The native Host scans local
// catalogs asynchronously and exposes videos and static previews.
// Workshop media priority and preview recovery adapted 2026-12-15 from
// vendor/wallpaper/{steam-selection,slot-media-resolver}.mjs at the same commit.
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { promisify } from 'node:util'
import {
  canonicalRealpathSync, hasBlockedUncOrDevicePath, hasBlockedWinSegment, hasDotDotPathSegment,
  hasSymlinkInChain, isPathWithinRoot, isSensitivePath, normalizeComparablePath,
} from './path-guard.ts'
import { parseSteamLibraryFoldersForApp } from './wallpaper-upstream/steam-vdf.mjs'
import { STEAM_WORKSHOP_ID, type WallpaperWorkshopItem } from '../shared/wallpaper-workshop.ts'
import type { WallpaperPathValidationResult } from './wallpaper-service.ts'
import { readWallpaperConfigText } from './wallpaper-config-file.ts'

const MAX_PROJECT_BYTES = 256 * 1024
const MAX_VDF_BYTES = 1024 * 1024
const MAX_SCAN_ENTRIES = 5000
const STEAM_APP_DIR = path.join('steamapps', 'workshop', 'content', '431960')
const CONTROL_CHAR_RE = /[\x00-\x1f\x7f]/
const DEFAULT_STEAM_DIR = /^[a-z]:\/program files(?: \(x86\))?\/steam\//i
const DEFAULT_WORKSHOP_PATH = /^steamapps\/workshop\/content\/431960(?:\/\d{1,16}(?:\/[^:]+)?)?$/i
const VDF_PATH = /^(?:steamapps|config)\/libraryfolders\.vdf$/i
const execFileAsync = promisify(execFile)

export function isDefaultSteamWorkshopPath(value: string): boolean {
  const slashPath = value.replaceAll('\\', '/')
  const prefix = DEFAULT_STEAM_DIR.exec(slashPath)?.[0]
  return prefix !== undefined && !hasDotDotPathSegment(slashPath)
    && DEFAULT_WORKSHOP_PATH.test(slashPath.slice(prefix.length).replace(/\/+$/, ''))
}

function isDefaultSteamVdf(value: string): boolean {
  const slashPath = value.replaceAll('\\', '/')
  const prefix = DEFAULT_STEAM_DIR.exec(slashPath)?.[0]
  return prefix !== undefined && VDF_PATH.test(slashPath.slice(prefix.length))
}

function safePath(value: string, isVdf = false): boolean {
  return path.isAbsolute(value) && value.length <= 4096 && !CONTROL_CHAR_RE.test(value)
    && !value.replace(/^[a-z]:/i, '').includes(':') && !hasDotDotPathSegment(value)
    && !hasBlockedUncOrDevicePath(value) && !hasBlockedWinSegment(value)
    && !isSensitivePath(value, { allowHarnessMedia: true, allowProgramFiles: isDefaultSteamWorkshopPath(value) || isVdf && isDefaultSteamVdf(value) })
    && !/(?:^|[\\/])(?:conversations_archive|prism-knowledge-space|antigravity-spark)(?:[\\/]|$)/i.test(value)
}

export function resolveWorkshopDirectory(raw: string): string | undefined {
  const value = raw.trim()
  if (!safePath(value)) return
  const resolved = path.resolve(value)
  if (hasSymlinkInChain(resolved)) return
  try {
    const real = canonicalRealpathSync(resolved)
    if (safePath(real) && fs.statSync(real).isDirectory()) return real
  } catch {}
}

async function readWorkshopText(file: string, cap: number, signal: AbortSignal, isVdf = false): Promise<string | undefined> {
  if (!safePath(file, isVdf) || hasSymlinkInChain(file)) return
  signal.throwIfAborted()
  let handle: fs.promises.FileHandle | undefined
  try {
    const real = canonicalRealpathSync(file)
    if (!safePath(real, isVdf) || normalizeComparablePath(real) !== normalizeComparablePath(file)) return
    const stat = await fs.promises.lstat(real)
    if (!stat.isFile() || stat.size <= 0 || stat.size > cap || stat.nlink > 1) return
    handle = await fs.promises.open(real, process.platform === 'win32' ? 'r' : fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW)
    const opened = await handle.stat()
    if (!opened.isFile() || opened.nlink > 1 || opened.size !== stat.size || opened.dev !== stat.dev || opened.ino !== stat.ino
      || canonicalRealpathSync(file) !== real) return
    signal.throwIfAborted()
    const buffer = Buffer.allocUnsafe(opened.size)
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0)
    return bytesRead === buffer.length ? buffer.toString('utf8').replace(/^\uFEFF/, '') : undefined
  } catch (error) {
    if (signal.aborted) throw error
    return undefined
  } finally {
    await handle?.close()
  }
}

export interface WallpaperWorkshopEntry {
  item: WallpaperWorkshopItem
  directory: string
  readonly mediaPath: string
  readonly previewPath?: string
}

type WorkshopMedia = Extract<WallpaperPathValidationResult, { ok: true }>
type ValidateWorkshopMedia = (candidate: string, root: string) => WallpaperPathValidationResult

function projectField(project: Record<string, unknown>, name: string): unknown {
  if (Object.hasOwn(project, name)) return project[name]
  const key = Object.keys(project).find(key => key.toLowerCase() === name)
  return key === undefined ? undefined : project[key]
}

function projectType(project: Record<string, unknown>): string {
  const type = projectField(project, 'type')
  return typeof type === 'string' ? type.trim().toLowerCase() : ''
}

function parseWorkshopProject(text: string | undefined): Record<string, unknown> | undefined {
  if (text === undefined) return
  try {
    const data: unknown = JSON.parse(text)
    if (data && typeof data === 'object' && !Array.isArray(data)) return data as Record<string, unknown>
  } catch { /* Ignore malformed Workshop metadata. */ }
}

export function resolveWorkshopChild(directory: string, value: unknown): string | undefined {
  if (typeof value !== 'string') return
  const input = value.trim()
  if (!input || input.length > 512 || /^[\\/]|:/.test(input) || CONTROL_CHAR_RE.test(input)) return
  const parts = input.split(/[\\/]/)
  if (parts.some(segment => !segment || segment === '.' || segment === '..')) return
  return path.join(directory, ...parts)
}

/** Revalidate the selected scene immediately before launching the external renderer. */
export async function resolveWorkshopSceneProject(directory: string, signal: AbortSignal) {
  const projectPath = path.join(directory, 'project.json')
  const text = await readWorkshopText(projectPath, MAX_PROJECT_BYTES, signal)
  signal.throwIfAborted()
  const data = parseWorkshopProject(text)
  if (!data || projectType(data) !== 'scene') return
  try {
    const pkg = resolveWorkshopChild(directory, projectField(data, 'file'))
    if (!pkg || !/(?:\.pkg$|[/\\]scene\.json$)/i.test(pkg) || !safePath(pkg) || hasSymlinkInChain(pkg)) return
    const resolved = canonicalRealpathSync(pkg)
    const stat = fs.lstatSync(resolved)
    if (isPathWithinRoot(directory, resolved) && stat.isFile() && stat.nlink === 1 && stat.size > 0) return { projectPath, data }
  } catch {}
}

/** Fingerprint only metadata inside the authorized item. Unreadable, linked
 * or very large trees can still be recorded, but bypass cache reuse. */
export async function fingerprintWorkshopScene(directory: string, signal: AbortSignal): Promise<string | undefined> {
  const files: string[] = []
  const pending = [directory]
  let entries = 0
  try {
    for (const folder of pending) {
      signal.throwIfAborted()
      if (resolveWorkshopDirectory(folder) !== folder) return
      const children = await fs.promises.opendir(folder)
      for await (const child of children) {
        signal.throwIfAborted()
        if (++entries > MAX_SCAN_ENTRIES) return
        if (child.name !== child.name.trim()) return
        const file = resolveWorkshopChild(folder, child.name)
        if (!file || !safePath(file) || hasSymlinkInChain(file, directory)) return
        const stat = await fs.promises.lstat(file, { bigint: true })
        if (stat.isDirectory()) pending.push(file)
        else if (stat.isFile() && stat.nlink === 1n) {
          files.push(JSON.stringify([path.relative(directory, file), String(stat.size),
            String(stat.ino), String(stat.mtimeNs), String(stat.ctimeNs)]))
        } else return
      }
    }
    return createHash('sha256').update(files.sort().join('\n')).digest('hex')
  } catch {
    return undefined
  }
}

export async function inspectWorkshopEntry(directory: string, id: string, signal: AbortSignal,
  validateMedia: ValidateWorkshopMedia,
): Promise<WallpaperWorkshopEntry | undefined> {
  if (!STEAM_WORKSHOP_ID.test(id) || path.basename(directory) !== id) return
  const text = await readWorkshopText(path.join(directory, 'project.json'), MAX_PROJECT_BYTES, signal)
  signal.throwIfAborted()
  const project = parseWorkshopProject(text)
  if (!project) return
  const type = projectType(project)
  if (type !== 'video' && type !== 'scene') return

  const preview = findWorkshopPreview(project, directory, validateMedia)
  const video = type === 'video' ? findWorkshopVideo(project, directory, validateMedia) : undefined
  const media = video ?? preview
  if (!media) return

  const title = projectField(project, 'title')
  const tags = projectField(project, 'tags')
  const item: WallpaperWorkshopItem = {
    id,
    title: typeof title === 'string' && title.trim() ? title.trim().slice(0, 160) : 'Workshop #' + id,
    kind: video ? 'video' : type === 'scene' ? 'scene' : 'cover',
    hasPreview: preview !== undefined,
    tags: Array.isArray(tags)
      ? tags.filter((tag): tag is string => typeof tag === 'string' && tag.trim() !== '').slice(0, 8).map(tag => tag.trim().slice(0, 48))
      : [],
  }
  return {
    item, directory,
    get mediaPath() { return resolveWorkshopSlotMedia(directory, type, media, 'selection', validateMedia) ?? '' },
    get previewPath() { return preview && resolveWorkshopSlotMedia(directory, type, preview, 'preview', validateMedia) },
  }
}

function workshopFileStat(file: string) {
  try {
    const stat = fs.lstatSync(file, { throwIfNoEntry: false })
    if (stat?.isFile() && stat.nlink === 1) return stat
  } catch { /* An unreadable candidate cannot supply this slot. */ }
}

function findWorkshopVideo(project: Record<string, unknown>, directory: string, validateMedia: ValidateWorkshopMedia) {
  const video = resolveWorkshopChild(directory, projectField(project, 'file'))
  if (!video || !/\.(?:mp4|webm)$/i.test(video)) return
  const checked = validateMedia(video, directory)
  if (checked.ok && checked.mediaType === 'video' && workshopFileStat(checked.realPath)) return checked
}

function findWorkshopPreview(project: Record<string, unknown>, directory: string,
  validateMedia: ValidateWorkshopMedia,
): WorkshopMedia | undefined {
  const previews = new Set([projectField(project, 'preview'), 'preview.jpg', 'preview.jpeg', 'preview.png', 'preview.webp', 'preview.gif'])
  for (const name of previews) {
    const preview = resolveWorkshopChild(directory, name)
    if (!preview || !/\.(?:jpe?g|png|webp|gif|avif)$/i.test(preview)) continue
    const checked = validateMedia(preview, directory)
    if (checked.ok && checked.mediaType === 'image' && workshopFileStat(checked.realPath)) return checked
  }
}

function readWorkshopProject(directory: string, type: 'video' | 'scene'): Record<string, unknown> | undefined {
  const projectPath = path.join(directory, 'project.json')
  if (!safePath(projectPath)) return
  try {
    const project = parseWorkshopProject(readWallpaperConfigText(projectPath, MAX_PROJECT_BYTES))
    if (project && projectType(project) === type) return project
  } catch { /* A moved or unreadable project cannot supply a replacement. */ }
}

/** The catalog outlives its files. Use the scanned source while valid, then
 * look up a replacement only in this item. A thumbnail never becomes a video.
 * The service still opens and validates the returned path before use. */
function resolveWorkshopSlotMedia(directory: string, type: 'video' | 'scene', scanned: WorkshopMedia,
  purpose: 'selection' | 'preview', validateMedia: ValidateWorkshopMedia,
): string | undefined {
  const stat = workshopFileStat(scanned.realPath)
  if (stat) {
    // Catalog listing also reads mediaPath. Avoid opening unchanged files again.
    if (stat.size === scanned.size && stat.mtimeMs === scanned.mtimeMs) return scanned.realPath
    const current = validateMedia(scanned.realPath, directory)
    if (current.ok && current.mediaType === scanned.mediaType) return current.realPath
  }
  if (resolveWorkshopDirectory(directory) !== directory) return
  const project = readWorkshopProject(directory, type)
  if (!project) return
  const video = purpose === 'selection' && type === 'video' ? findWorkshopVideo(project, directory, validateMedia) : undefined
  return (video ?? findWorkshopPreview(project, directory, validateMedia))?.realPath
}

/** Resolve only a selected scene's cover during saved recipe migration. */
export function readSavedWorkshopSceneCover(root: string, id: string,
  validateMedia: ValidateWorkshopMedia,
): string | undefined {
  if (!STEAM_WORKSHOP_ID.test(id) || resolveWorkshopDirectory(root) !== root) return
  const directory = path.join(root, id)
  if (resolveWorkshopDirectory(directory) !== directory) return
  const project = readWorkshopProject(directory, 'scene')
  if (project) return findWorkshopPreview(project, directory, validateMedia)?.realPath
}

export async function scanWallpaperWorkshop(root: string, signal: AbortSignal,
  validateMedia: ValidateWorkshopMedia,
): Promise<WallpaperWorkshopEntry[]> {
  const entries: WallpaperWorkshopEntry[] = []
  const children = await fs.promises.opendir(root)
  let visited = 0
  for await (const child of children) {
    signal.throwIfAborted()
    if (visited++ >= MAX_SCAN_ENTRIES) break
    if (!child.isDirectory() || !STEAM_WORKSHOP_ID.test(child.name)) continue
    const directory = resolveWorkshopDirectory(path.join(root, child.name))
    if (!directory || !isPathWithinRoot(root, directory)) continue
    const entry = await inspectWorkshopEntry(directory, child.name, signal, validateMedia)
    if (entry) entries.push(entry)
  }
  const rank = { video: 0, cover: 1, scene: 2 }
  return entries.sort((a, b) => rank[a.item.kind] - rank[b.item.kind]
    || a.item.title.localeCompare(b.item.title, undefined, { sensitivity: 'base', numeric: true }))
}

/** Windows discovery returns candidates for explicit selection. */
export async function detectWallpaperWorkshopRoots(signal: AbortSignal): Promise<string[]> {
  if (process.platform !== 'win32' || !process.env.SystemRoot) return []
  let steamPath: string
  try {
    const { stdout } = await execFileAsync(path.join(process.env.SystemRoot, 'System32', 'reg.exe'),
      ['query', 'HKCU\\Software\\Valve\\Steam', '/v', 'SteamPath'],
      { encoding: 'utf8', windowsHide: true, timeout: 4000, maxBuffer: 256 * 1024, signal })
    steamPath = /^\s*SteamPath\s+REG_(?:SZ|EXPAND_SZ)\s+(.+?)\s*$/im.exec(stdout)?.[1] ?? ''
  } catch {
    signal.throwIfAborted()
    return []
  }
  if (!steamPath) return []
  const roots = [steamPath]
  for (const folder of ['steamapps', 'config']) {
    const vdf = await readWorkshopText(path.join(steamPath, folder, 'libraryfolders.vdf'), MAX_VDF_BYTES, signal, true)
    if (vdf) roots.push(...parseSteamLibraryFoldersForApp(vdf).allRoots)
  }
  const candidates = new Map<string, string>()
  for (const base of roots) {
    const root = resolveWorkshopDirectory(path.join(base, STEAM_APP_DIR))
    if (root) candidates.set(normalizeComparablePath(root), root)
  }
  return [...candidates.values()]
}
