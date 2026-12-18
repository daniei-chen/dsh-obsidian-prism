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
import {
  compareWorkshopItems, createEmptyWallpaperWorkshopStats, STEAM_WORKSHOP_ID,
  workshopIsCoverOnly, workshopIsPlayable,
  type WallpaperWorkshopDeclaredType, type WallpaperWorkshopDetectedCandidate,
  type WallpaperWorkshopItem, type WallpaperWorkshopRejectionReason,
  type WallpaperWorkshopRootSource, type WallpaperWorkshopScanStats,
} from '../shared/wallpaper-workshop.ts'
import type { WallpaperPathValidationResult } from './wallpaper-service.ts'
import { readWallpaperConfigText } from './wallpaper-config-file.ts'

const MAX_PROJECT_BYTES = 256 * 1024
const MAX_VDF_BYTES = 1024 * 1024
const MAX_SCAN_ENTRIES = 5000
const MAX_SCAN_DIRS = 5000
const MAX_WORKSHOP_IMAGE_BYTES = 64 * 1024 * 1024
const MAX_WORKSHOP_VIDEO_BYTES = 512 * 1024 * 1024
const STEAM_APP_DIR = path.join('steamapps', 'workshop', 'content', '431960')
const CONTROL_CHAR_RE = /[\x00-\x1f\x7f]/
const DEFAULT_STEAM_DIR = /^[a-z]:\/program files(?: \(x86\))?\/steam\//i
const DEFAULT_WORKSHOP_PATH = /^steamapps\/workshop\/content\/431960(?:\/\d{1,16}(?:\/[^:]+)?)?$/i
const VDF_PATH = /^(?:steamapps|config)\/libraryfolders\.vdf$/i
const VIDEO_EXTENSIONS = new Set(['.mp4', '.webm'])
const PREVIEW_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif', '.avif'])
const WORKSHOP_MEDIA_MIME: Readonly<Record<string, string>> = Object.freeze({
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.avif': 'image/avif',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
})
const FALLBACK_PREVIEWS = ['preview.jpg', 'preview.jpeg', 'preview.png', 'preview.webp', 'preview.gif'] as const
const REJECTION_PRIORITY: readonly WallpaperWorkshopRejectionReason[] = [
  'symlink', 'outside-root', 'declared-type-mismatch', 'invalid-video', 'invalid-preview',
  'project-unreadable', 'project-invalid', 'unsupported-type', 'unreadable', 'missing-media', 'not-a-directory',
]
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
    let offset = 0
    while (offset < buffer.length) {
      signal.throwIfAborted()
      const { bytesRead } = await handle.read(buffer, offset, buffer.length - offset, offset)
      if (bytesRead <= 0) return undefined
      offset += bytesRead
    }
    signal.throwIfAborted()
    return buffer.toString('utf8').replace(/^\uFEFF/, '')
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
type WorkshopMediaKind = 'video' | 'image'

export interface WallpaperWorkshopScanResult {
  entries: WallpaperWorkshopEntry[]
  stats: WallpaperWorkshopScanStats
}

export interface WallpaperWorkshopDetectedRoot extends WallpaperWorkshopDetectedCandidate {
  /** Host-only canonical path. Never return this field to the client. */
  root: string
}

export interface WallpaperWorkshopRootInput {
  root: string
  source: WallpaperWorkshopRootSource
}

interface WorkshopInspectionResult {
  entry?: WallpaperWorkshopEntry
  rejection?: WallpaperWorkshopRejectionReason
  web?: true
}

interface WorkshopMediaSearch {
  media?: WorkshopMedia
  reasons: WallpaperWorkshopRejectionReason[]
}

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

function mediaExtensionKind(value: string): 'video' | 'image' | 'other' {
  const ext = path.extname(value.trim()).toLowerCase()
  if (VIDEO_EXTENSIONS.has(ext)) return 'video'
  if (PREVIEW_EXTENSIONS.has(ext)) return 'image'
  return 'other'
}

function canonicalWorkshopMedia(value: WallpaperPathValidationResult, directory: string,
  kind: WorkshopMediaKind,
): WorkshopMedia | undefined {
  if (!value.ok) return
  const ext = typeof value.ext === 'string' ? value.ext.toLowerCase() : ''
  const mimeType = typeof value.mimeType === 'string' ? value.mimeType.toLowerCase() : ''
  const expectedExtensions = kind === 'video' ? VIDEO_EXTENSIONS : PREVIEW_EXTENSIONS
  const maxSize = kind === 'video' ? MAX_WORKSHOP_VIDEO_BYTES : MAX_WORKSHOP_IMAGE_BYTES
  if (!expectedExtensions.has(ext) || WORKSHOP_MEDIA_MIME[ext] !== mimeType || value.mediaType !== kind
    || typeof value.realPath !== 'string' || !path.isAbsolute(value.realPath) || !safePath(value.realPath)
    || !isPathWithinRoot(directory, value.realPath) || hasSymlinkInChain(value.realPath, directory)
    || typeof value.mtimeMs !== 'number' || !Number.isFinite(value.mtimeMs) || value.mtimeMs < 0) return
  const size = Number.isSafeInteger(value.size) && value.size > 0 && value.size <= maxSize ? value.size : 0
  return { ...value, ext, mimeType, size }
}

function hasEscapingRelativePath(value: string): boolean {
  const trimmed = value.trim()
  return hasDotDotPathSegment(trimmed) || /^[\\/]/.test(trimmed) || /^[a-zA-Z]:/.test(trimmed)
    || hasBlockedUncOrDevicePath(trimmed) || trimmed.includes(':')
}

function mediaRejectionReason(code: string, kind: WorkshopMediaKind): WallpaperWorkshopRejectionReason {
  if (code === 'symlink-not-allowed') return 'symlink'
  if (code === 'path-outside-workshop') return 'outside-root'
  return kind === 'video' ? 'invalid-video' : 'invalid-preview'
}

function safeWorkshopSizeBytes(value: unknown, max: number): number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 && value <= max ? value : 0
}

function safePreviewExt(value: unknown): string {
  if (typeof value !== 'string') return ''
  const ext = value.trim().toLowerCase()
  return PREVIEW_EXTENSIONS.has(ext) ? ext : ''
}

function safeWorkshopText(value: unknown, maxLength: number): string {
  if (typeof value !== 'string') return ''
  return value.replace(/[\u0000-\u001f\u007f]+/gu, ' ').replace(/\s+/gu, ' ').trim().slice(0, maxLength)
}

function safeWorkshopTags(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  const tags: string[] = []
  const seen = new Set<string>()
  for (const candidate of value) {
    const tag = safeWorkshopText(candidate, 48)
    const key = tag.toLowerCase()
    if (!tag || seen.has(key)) continue
    seen.add(key)
    tags.push(tag)
    if (tags.length >= 8) break
  }
  return tags
}

function pickRejectionReason(reasons: readonly WallpaperWorkshopRejectionReason[]): WallpaperWorkshopRejectionReason | undefined {
  const unique = new Set(reasons)
  return REJECTION_PRIORITY.find(reason => unique.has(reason))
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
  return (await inspectWorkshopEntryDetailed(directory, id, signal, validateMedia)).entry
}

async function inspectWorkshopEntryDetailed(directory: string, id: string, signal: AbortSignal,
  validateMedia: ValidateWorkshopMedia,
): Promise<WorkshopInspectionResult> {
  if (!STEAM_WORKSHOP_ID.test(id) || path.basename(directory) !== id) return { rejection: 'not-a-directory' }
  try {
    const stat = fs.lstatSync(directory)
    if (stat.isSymbolicLink()) return { rejection: 'symlink' }
    if (!stat.isDirectory()) return { rejection: 'not-a-directory' }
  } catch { return { rejection: 'unreadable' } }
  const itemDir = resolveWorkshopDirectory(directory)
  if (!itemDir) return { rejection: hasSymlinkInChain(directory) ? 'symlink' : 'unreadable' }

  const projectPath = path.join(itemDir, 'project.json')
  if (hasSymlinkInChain(projectPath, itemDir)) return { rejection: 'symlink' }
  try {
    const stat = await fs.promises.lstat(projectPath)
    if (stat.isSymbolicLink()) return { rejection: 'symlink' }
    if (!stat.isFile() || stat.nlink > 1 || stat.size <= 0 || stat.size > MAX_PROJECT_BYTES) {
      return { rejection: 'project-unreadable' }
    }
  } catch { return { rejection: 'project-unreadable' } }
  const text = await readWorkshopText(projectPath, MAX_PROJECT_BYTES, signal)
  signal.throwIfAborted()
  if (text === undefined) return { rejection: 'project-unreadable' }
  const project = parseWorkshopProject(text)
  if (!project) return { rejection: 'project-invalid' }
  const type = projectType(project)
  if (type === 'web') return { rejection: 'unsupported-type', web: true }
  if (type !== 'video' && type !== 'scene') return { rejection: 'unsupported-type' }

  const previewSearch = findWorkshopPreview(project, itemDir, validateMedia)
  const videoSearch = type === 'video' ? findWorkshopVideo(project, itemDir, validateMedia) : { reasons: [] }
  const preview = previewSearch.media
  const video = videoSearch.media
  const media = video ?? preview
  if (!media) {
    return { rejection: pickRejectionReason([...videoSearch.reasons, ...previewSearch.reasons]) ?? 'missing-media' }
  }

  const title = safeWorkshopText(projectField(project, 'title'), 160)
  const declaredType: WallpaperWorkshopDeclaredType = type
  const playable = declaredType === 'video' && video !== undefined
  const coverOnly = declaredType === 'video' && video === undefined && preview !== undefined
  const primarySize = playable ? video?.size : preview?.size
  const sizeBytes = safeWorkshopSizeBytes(primarySize,
    playable ? MAX_WORKSHOP_VIDEO_BYTES : MAX_WORKSHOP_IMAGE_BYTES)
  const item: WallpaperWorkshopItem = {
    id,
    title: title || 'Workshop #' + id,
    kind: video ? 'video' : type === 'scene' ? 'scene' : 'cover',
    hasPreview: preview !== undefined,
    tags: safeWorkshopTags(projectField(project, 'tags')),
    declaredType,
    playable,
    coverOnly,
    previewExt: safePreviewExt(preview?.ext),
    sizeBytes,
  }
  return {
    entry: {
      item, directory: itemDir,
      get mediaPath() { return resolveWorkshopSlotMedia(itemDir, type, media, 'selection', validateMedia) ?? '' },
      get previewPath() { return preview && resolveWorkshopSlotMedia(itemDir, type, preview, 'preview', validateMedia) },
    },
  }
}

function workshopFileStat(file: string) {
  try {
    const stat = fs.lstatSync(file, { throwIfNoEntry: false })
    if (stat?.isFile() && stat.nlink === 1) return stat
  } catch { /* An unreadable candidate cannot supply this slot. */ }
}

function validateWorkshopCandidate(validateMedia: ValidateWorkshopMedia, candidate: string, directory: string): WallpaperPathValidationResult {
  try {
    return validateMedia(candidate, directory)
  } catch {
    return { ok: false, code: 'file-unreadable', error: 'Workshop media could not be validated' }
  }
}

function findWorkshopVideo(project: Record<string, unknown>, directory: string, validateMedia: ValidateWorkshopMedia): WorkshopMediaSearch {
  const raw = projectField(project, 'file')
  if (raw === undefined || raw === null) return { reasons: [] }
  if (typeof raw !== 'string') return { reasons: ['invalid-video'] }
  const relative = raw.trim()
  if (!relative) return { reasons: [] }
  if (hasEscapingRelativePath(relative)) return { reasons: ['outside-root'] }
  const extensionKind = mediaExtensionKind(relative)
  if (extensionKind === 'image') return { reasons: ['declared-type-mismatch'] }
  if (extensionKind !== 'video') return { reasons: ['invalid-video'] }
  const candidate = resolveWorkshopChild(directory, relative)
  if (!candidate) return { reasons: ['invalid-video'] }
  const checked = validateWorkshopCandidate(validateMedia, candidate, directory)
  if (!checked.ok) {
    if (checked.code === 'file-not-found') return { reasons: [] }
    return { reasons: [mediaRejectionReason(checked.code, 'video')] }
  }
  if (checked.mediaType !== 'video') return { reasons: ['declared-type-mismatch'] }
  const media = canonicalWorkshopMedia(checked, directory, 'video')
  if (!media || !workshopFileStat(media.realPath)) return { reasons: ['invalid-video'] }
  return { media, reasons: [] }
}

function findWorkshopPreview(project: Record<string, unknown>, directory: string,
  validateMedia: ValidateWorkshopMedia,
): WorkshopMediaSearch {
  const names: string[] = []
  const seen = new Set<string>()
  const add = (value: unknown) => {
    if (typeof value !== 'string') return
    const name = value.trim()
    if (!name) return
    const key = name.toLowerCase()
    if (seen.has(key)) return
    seen.add(key)
    names.push(name)
  }
  add(projectField(project, 'preview'))
  for (const fallback of FALLBACK_PREVIEWS) add(fallback)

  const reasons: WallpaperWorkshopRejectionReason[] = []
  for (const name of names) {
    if (hasEscapingRelativePath(name)) {
      reasons.push('outside-root')
      continue
    }
    const extensionKind = mediaExtensionKind(name)
    if (extensionKind === 'video') {
      reasons.push('declared-type-mismatch')
      continue
    }
    if (extensionKind !== 'image') {
      reasons.push('invalid-preview')
      continue
    }
    const candidate = resolveWorkshopChild(directory, name)
    if (!candidate) {
      reasons.push('invalid-preview')
      continue
    }
    const checked = validateWorkshopCandidate(validateMedia, candidate, directory)
    if (!checked.ok) {
      if (checked.code !== 'file-not-found') reasons.push(mediaRejectionReason(checked.code, 'image'))
      continue
    }
    if (checked.mediaType !== 'image') {
      reasons.push('declared-type-mismatch')
      continue
    }
    const media = canonicalWorkshopMedia(checked, directory, 'image')
    if (!media || !workshopFileStat(media.realPath)) {
      reasons.push('invalid-preview')
      continue
    }
    return { media, reasons: [] }
  }
  return { reasons }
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
  if (resolveWorkshopDirectory(directory) !== directory) return
  const project = readWorkshopProject(directory, type)
  if (!project) return
  const cached = (kind: WorkshopMediaKind): WorkshopMedia | undefined => {
    const canonical = canonicalWorkshopMedia(scanned, directory, kind)
    if (!canonical) return
    const stat = workshopFileStat(canonical.realPath)
    if (!stat) return
    // Catalog listing also reads mediaPath. Avoid opening unchanged files again.
    if (stat.size === canonical.size && stat.mtimeMs === canonical.mtimeMs) return canonical
    const current = validateWorkshopCandidate(validateMedia, canonical.realPath, directory)
    const refreshed = current.ok ? canonicalWorkshopMedia(current, directory, kind) : undefined
    if (!refreshed || !workshopFileStat(refreshed.realPath)) return
    return refreshed
  }

  if (purpose === 'preview' || type === 'scene') {
    // A scene preview and the gallery thumbnail slot are image-only.
    const current = cached('image')
    if (current) return current.realPath
    return findWorkshopPreview(project, directory, validateMedia).media?.realPath
  }

  // The declared video slot may fall back to a valid image cover, but a
  // thumbnail is never returned as a video.
  if (scanned.mediaType === 'video') {
    const current = cached('video')
    if (current) return current.realPath
  } else {
    // Prefer a newly available, fully validated video over a stale cover snapshot.
    const video = findWorkshopVideo(project, directory, validateMedia).media
    if (video) return video.realPath
    const current = cached('image')
    if (current) return current.realPath
    return findWorkshopPreview(project, directory, validateMedia).media?.realPath
  }
  const video = findWorkshopVideo(project, directory, validateMedia).media
  if (video) return video.realPath
  return findWorkshopPreview(project, directory, validateMedia).media?.realPath
}

/** Resolve only a selected scene's cover during saved recipe migration. */
export function readSavedWorkshopSceneCover(root: string, id: string,
  validateMedia: ValidateWorkshopMedia,
): string | undefined {
  if (!STEAM_WORKSHOP_ID.test(id) || resolveWorkshopDirectory(root) !== root) return
  const directory = path.join(root, id)
  if (!isPathWithinRoot(root, directory) || resolveWorkshopDirectory(directory) !== directory) return
  const project = readWorkshopProject(directory, 'scene')
  if (project) return findWorkshopPreview(project, directory, validateMedia).media?.realPath
}

export async function scanWallpaperWorkshop(root: string, signal: AbortSignal,
  validateMedia: ValidateWorkshopMedia,
): Promise<WallpaperWorkshopEntry[]> {
  return (await scanWallpaperWorkshopDetailed(root, signal, validateMedia)).entries
}

/**
 * Scan an explicitly authorized Workshop root and return path-free statistics.
 * `candidateCount` counts numeric entry candidates observed (including rejected
 * links/files), `scannedDirs` counts real candidate directories inspected, and
 * `filtered` counts rejected candidates (`total + filtered === candidateCount`);
 * `web` is the subset of filtered web items rejected by the native host.
 */
export async function scanWallpaperWorkshopDetailed(root: string, signal: AbortSignal,
  validateMedia: ValidateWorkshopMedia,
): Promise<WallpaperWorkshopScanResult> {
  if (resolveWorkshopDirectory(root) !== root) throw new Error('Workshop root is not accessible')
  const entries: WallpaperWorkshopEntry[] = []
  const stats = createEmptyWallpaperWorkshopStats()
  const reject = (reason: WallpaperWorkshopRejectionReason, web = false) => {
    if (web) stats.web += 1
    stats.filtered += 1
    stats.rejected[reason] += 1
  }
  let entriesRead = 0
  let scannedDirs = 0
  let truncated = false
  const children = await fs.promises.opendir(root)
  for await (const child of children) {
    signal.throwIfAborted()
    if (entriesRead >= MAX_SCAN_ENTRIES) {
      truncated = true
      break
    }
    entriesRead += 1
    if (!STEAM_WORKSHOP_ID.test(child.name)) continue
    if (child.isSymbolicLink()) {
      stats.candidateCount += 1
      reject('symlink')
      continue
    }
    if (!child.isDirectory()) {
      stats.candidateCount += 1
      reject('not-a-directory')
      continue
    }
    if (scannedDirs >= MAX_SCAN_DIRS) {
      truncated = true
      break
    }
    stats.candidateCount += 1
    scannedDirs += 1
    stats.scannedDirs = scannedDirs
    const childPath = path.join(root, child.name)
    const directory = resolveWorkshopDirectory(childPath)
    if (!directory) {
      reject(hasSymlinkInChain(childPath, root) ? 'symlink' : 'unreadable')
      continue
    }
    if (!isPathWithinRoot(root, directory)) {
      reject('outside-root')
      continue
    }
    const inspection = await inspectWorkshopEntryDetailed(directory, child.name, signal, validateMedia)
    signal.throwIfAborted()
    if (!inspection.entry) {
      reject(inspection.rejection ?? 'unreadable', inspection.web === true)
      continue
    }
    entries.push(inspection.entry)
    stats.total += 1
    if (inspection.entry.item.declaredType === 'video') stats.video += 1
    else if (inspection.entry.item.declaredType === 'scene') stats.scene += 1
    if (workshopIsPlayable(inspection.entry.item)) stats.playable += 1
    if (workshopIsCoverOnly(inspection.entry.item)) stats.coverOnly += 1
  }
  entries.sort((a, b) => compareWorkshopItems(a.item, b.item))
  stats.scannedDirs = scannedDirs
  stats.truncated = truncated
  return { entries, stats }
}

async function quickCountWorkshopRoot(root: string, signal: AbortSignal): Promise<{ totalDirs: number; videoCount: number }> {
  let totalDirs = 0
  let videoCount = 0
  let entriesRead = 0
  try {
    const children = await fs.promises.opendir(root)
    for await (const child of children) {
      signal.throwIfAborted()
      if (entriesRead >= MAX_SCAN_ENTRIES || totalDirs >= MAX_SCAN_DIRS) break
      entriesRead += 1
      if (child.isSymbolicLink() || !child.isDirectory() || !STEAM_WORKSHOP_ID.test(child.name)) continue
      const directory = resolveWorkshopDirectory(path.join(root, child.name))
      if (!directory || !isPathWithinRoot(root, directory)) continue
      totalDirs += 1
      const text = await readWorkshopText(path.join(directory, 'project.json'), MAX_PROJECT_BYTES, signal)
      if (projectType(parseWorkshopProject(text) ?? {}) === 'video') videoCount += 1
    }
  } catch (error) {
    if (signal.aborted) throw error
  }
  return { totalDirs, videoCount }
}

/**
 * Resolve read-only discovery roots into opaque, path-free candidate summaries.
 * Callers may use the returned `root` only on the host for explicit authorization.
 */
export async function describeWallpaperWorkshopRoots(
  inputs: readonly WallpaperWorkshopRootInput[], signal: AbortSignal,
): Promise<WallpaperWorkshopDetectedRoot[]> {
  const seen = new Set<string>()
  const candidates: WallpaperWorkshopDetectedRoot[] = []
  for (const input of inputs) {
    signal.throwIfAborted()
    const root = resolveWorkshopDirectory(input.root)
    if (!root) continue
    const key = normalizeComparablePath(root)
    if (seen.has(key)) continue
    seen.add(key)
    const counts = await quickCountWorkshopRoot(root, signal)
    const id = 'workshop-' + createHash('sha256').update(key).digest('hex').slice(0, 16)
    candidates.push({ id, source: input.source, root, totalDirs: counts.totalDirs, videoCount: counts.videoCount })
  }
  return candidates
}

/**
 * Windows discovery is read-only and produces candidates for explicit user
 * selection. It never writes the registry or authorizes a Workshop root.
 */
export function parseRegQueryStringValue(stdout: string, expectedName = 'SteamPath'): string {
  if (typeof stdout !== 'string' || !stdout) return ''
  const nameLower = expectedName.toLowerCase()
  for (const line of stdout.split(/\r?\n/)) {
    const match = /^\s*([^\s]+)\s+REG_(?:SZ|EXPAND_SZ)\s+(.+?)\s*$/i.exec(line)
    if (match && match[1].toLowerCase() === nameLower) return match[2].trim()
  }
  return ''
}

export async function detectWallpaperWorkshopCandidates(signal: AbortSignal): Promise<WallpaperWorkshopDetectedRoot[]> {
  if (process.platform !== 'win32' || !process.env.SystemRoot) return []
  let steamPath: string
  try {
    const { stdout } = await execFileAsync(path.join(process.env.SystemRoot, 'System32', 'reg.exe'),
      ['query', 'HKCU\\Software\\Valve\\Steam', '/v', 'SteamPath'],
      { encoding: 'utf8', windowsHide: true, timeout: 4000, maxBuffer: 256 * 1024, signal })
    steamPath = parseRegQueryStringValue(stdout, 'SteamPath')
  } catch {
    signal.throwIfAborted()
    return []
  }
  if (!steamPath || CONTROL_CHAR_RE.test(steamPath) || hasBlockedUncOrDevicePath(steamPath)) return []
  const inputs: WallpaperWorkshopRootInput[] = [
    { root: path.join(steamPath, STEAM_APP_DIR), source: 'steam-root' },
  ]
  for (const folder of ['steamapps', 'config'] as const) {
    const vdf = await readWorkshopText(path.join(steamPath, folder, 'libraryfolders.vdf'), MAX_VDF_BYTES, signal, true)
    if (!vdf) continue
    const source: WallpaperWorkshopRootSource = folder === 'steamapps'
      ? 'steamapps-library-folders' : 'config-library-folders'
    for (const base of parseSteamLibraryFoldersForApp(vdf).allRoots) {
      inputs.push({ root: path.join(base, STEAM_APP_DIR), source })
    }
  }
  return describeWallpaperWorkshopRoots(inputs, signal)
}

/** Backward-compatible host discovery API; new callers should use candidates. */
export async function detectWallpaperWorkshopRoots(signal: AbortSignal): Promise<string[]> {
  return (await detectWallpaperWorkshopCandidates(signal)).map(candidate => candidate.root)
}
