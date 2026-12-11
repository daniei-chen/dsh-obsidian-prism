/**
 * Host-side Custom Wallpaper Studio Beta Service (`wallpaper-service.ts`).
 *
 * Implements:
 * - Strict path security (`validateWallpaperMediaPath`: rejects `.svg`/`.html`/scripts,
 *   UNC/NT device paths, Windows reserved/8.3 short names, symlinks + ancestor chains,
 *   sensitive/system/redline directories, post-realpath re-verification),
 * - Single opened `fd` (`O_NOFOLLOW` on POSIX) + `fstatSync` + 64-byte magic-byte verification
 *   (JPEG, PNG, GIF, WebP, WebM, AVIF/MP4 `ftyp` box brand check),
 * - HTTP `206 Partial Content` / `416` media streaming (`64 MiB` image / `512 MiB` video),
 * - `<= 8 MiB` base64 Blob fallback (`get-media-blob`),
 * - Loopback-only native OS file picker (`pick-media`).
 */

import { execFile } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import fs from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'
import { parseHttpByteRange } from './omni-server.ts'
import { getSettingsRevision, readSettingsMutationId, rejectSettingsConflict } from './settings-revision.ts'
import { normalizeWallpaperOptics, WALLPAPER_OPTICS_DEFAULTS, type WallpaperOptics } from '../shared/wallpaper-optics.ts'
import {
  computeWallpaperMediaKey,
  hasWallpaperRecipeEdits,
  isWallpaperRecipeKey,
  MAX_WALLPAPER_EXPOSURE,
  normalizeWallpaperFraming,
  normalizeWallpaperRecipeValues,
  resolveWallpaperResetField,
  sanitizeMediaRecipesMap,
  sanitizeWallpaperMediaPresets,
  WALLPAPER_FIELD_DEFAULTS,
  WALLPAPER_RECIPE_DEFAULTS,
  WALLPAPER_SMART_PRESET,
  type WallpaperMediaPresets,
  type WallpaperMediaRecipes,
} from '../shared/wallpaper-recipes.ts'
import {
  atomicWriteFileExclusiveSync,
  canonicalRealpathSync,
  hasBlockedUncOrDevicePath,
  hasBlockedWinSegment,
  hasSymlinkInChain,
  isPathWithinRoot,
  isSensitivePath,
  sendPrismJson,
} from './path-guard.ts'
import {
  detectWallpaperWorkshopRoots, isDefaultSteamWorkshopPath, resolveWorkshopDirectory,
  scanWallpaperWorkshop, type WallpaperWorkshopEntry,
} from './wallpaper-workshop.ts'
import { STEAM_WORKSHOP_ID } from '../shared/wallpaper-workshop.ts'
import { projectUpstreamLocalArtworkMaps, projectUpstreamWallpaperConfig, readWallpaperConfigText, serializeWallpaperConfig } from './wallpaper-config-file.ts'

/** Maximum file size eligible for base64 Blob fallback (`8 MiB`). */
export const MAX_BLOB_FALLBACK_BYTES = 8 * 1024 * 1024
/** Maximum file size allowed for image wallpapers (`64 MiB`). */
export const MAX_IMAGE_FILE_BYTES = 64 * 1024 * 1024
const MAX_COMPANION_BYTES = 8 * 1024 * 1024
const COMPANION_SUFFIXES = { fg: '.fg.png', depth: '.depth.png' } as const
type WallpaperCompanionKind = keyof typeof COMPANION_SUFFIXES
/** Maximum file size allowed for video wallpapers (`512 MiB`). */
export const MAX_VIDEO_FILE_BYTES = 512 * 1024 * 1024

/** Supported wallpaper media categories. */
export type WallpaperMediaType = 'image' | 'video'
/** Wallpaper backdrop scaling strategy. */
export type WallpaperFit = 'cover' | 'contain'

/** A validated local wallpaper entry retained by the portable gallery. */
export interface WallpaperRecentEntry {
  id: string
  path: string
  kind: WallpaperMediaType
  name: string
  addedAt: number
}

/** Portable wallpaper gallery state. Workshop scan results are kept in memory. */
export interface WallpaperLibrary {
  recent: WallpaperRecentEntry[]
  favorites: string[]
}

/** Persisted Wallpaper Studio Beta configuration shape. */
export interface WallpaperConfig extends WallpaperOptics {
  version: 1
  enabled: boolean
  mediaPath: string
  mediaType: '' | WallpaperMediaType
  opacity: number
  blurPx: number
  dimOverlay: number
  /** Independent conversation surface opacity; null follows the theme default. */
  convOverlay: number | null
  fit: WallpaperFit
  pauseOnBlur: boolean
  steamRoot: string
  library: WallpaperLibrary
  mediaRecipes: WallpaperMediaRecipes
  mediaPresets: WallpaperMediaPresets
}

export const MAX_RECENT_WALLPAPERS = 24
export const MAX_FAVORITE_WALLPAPERS = 200

/** Default disabled Wallpaper Studio Beta configuration. */
export const DEFAULT_WALLPAPER_CONFIG: Readonly<WallpaperConfig> = Object.freeze({
  ...WALLPAPER_OPTICS_DEFAULTS,
  version: 1,
  enabled: false,
  mediaPath: '',
  mediaType: '',
  opacity: WALLPAPER_RECIPE_DEFAULTS.opacity,
  blurPx: WALLPAPER_RECIPE_DEFAULTS.blurPx,
  dimOverlay: 0.45,
  convOverlay: null,
  fit: 'cover',
  pauseOnBlur: true,
  steamRoot: '',
  library: Object.freeze({ recent: Object.freeze([]), favorites: Object.freeze([]) }),
  mediaRecipes: Object.freeze(Object.create(null)) as WallpaperMediaRecipes,
  mediaPresets: Object.freeze(Object.create(null)) as WallpaperMediaPresets,
})

/** Allowed image and video file extensions mapped to media type and MIME type. */
export const ALLOWED_MEDIA_EXTENSIONS: Readonly<Record<string, { mediaType: WallpaperMediaType; mimeType: string }>> = {
  '.jpg': { mediaType: 'image', mimeType: 'image/jpeg' },
  '.jpeg': { mediaType: 'image', mimeType: 'image/jpeg' },
  '.png': { mediaType: 'image', mimeType: 'image/png' },
  '.webp': { mediaType: 'image', mimeType: 'image/webp' },
  '.gif': { mediaType: 'image', mimeType: 'image/gif' },
  '.avif': { mediaType: 'image', mimeType: 'image/avif' },
  '.mp4': { mediaType: 'video', mimeType: 'video/mp4' },
  '.webm': { mediaType: 'video', mimeType: 'video/webm' },
}

const REDLINE_DIR_SEGMENTS = new Set([
  'conversations_archive',
  'prism-knowledge-space',
  'antigravity-spark',
])

const MP4_BRANDS = new Set([
  'isom', 'iso2', 'iso3', 'iso4', 'iso5', 'iso6', 'avc1', 'mp41', 'mp42',
  'M4V ', 'M4A ', 'f4v ', 'qt  ', 'dash', 'msdh', 'msix', 'av01', 'hev1', 'hvc1',
  '3gp4', '3gp5', '3gp6',
])
const AVIF_BRANDS = new Set(['avif', 'avis'])
const RECENT_ID_RE = /^recent-[a-f0-9]{24}$/

function clampNumber(val: unknown, min: number, max: number, fallback: number, decimals = 2): number {
  const n = Number(val)
  if (!Number.isFinite(n)) return fallback
  const clamped = Math.min(max, Math.max(min, n))
  if (decimals <= 0) return Math.round(clamped)
  const factor = 10 ** decimals
  return Math.round(clamped * factor) / factor
}

function hasRedlineSegment(targetPath: string): boolean {
  const parts = path.resolve(targetPath).split(/[\\/]+/).filter(Boolean)
  return parts.some(seg => REDLINE_DIR_SEGMENTS.has(seg.toLowerCase()))
}

function hasNtfsAdsColon(targetPath: string): boolean {
  if (/^[A-Za-z]:[\\/]/.test(targetPath)) {
    return targetPath.slice(2).includes(':')
  }
  return targetPath.includes(':')
}

function expandLeadingTilde(rawPath: string): string {
  if (rawPath === '~') return os.homedir()
  if (rawPath.startsWith('~/') || rawPath.startsWith('~\\')) {
    return path.join(os.homedir(), rawPath.slice(2))
  }
  return rawPath
}

function makeRecentWallpaperId(realPath: string): string {
  return `recent-${createHash('sha256').update(wallpaperPathKey(realPath)).digest('hex').slice(0, 24)}`
}

function wallpaperPathKey(value: string): string {
  return process.platform === 'win32' ? value.replaceAll('/', '\\').toLowerCase() : value
}

function cloneWallpaperLibrary(library: WallpaperLibrary): WallpaperLibrary {
  return {
    recent: library.recent.map(entry => ({ ...entry })),
    favorites: [...library.favorites],
  }
}

function normalizeWallpaperLibrary(raw: unknown): WallpaperLibrary {
  const input = raw && typeof raw === 'object' ? raw as { recent?: unknown; favorites?: unknown } : {}
  const recent: WallpaperRecentEntry[] = []
  const seenIds = new Set<string>()
  const seenPaths = new Set<string>()
  if (Array.isArray(input.recent)) {
    for (const value of input.recent) {
      if (recent.length >= MAX_RECENT_WALLPAPERS || !value || typeof value !== 'object') continue
      const item = value as Partial<WallpaperRecentEntry>
      const rawPath = typeof item.path === 'string' ? item.path.trim() : ''
      const ext = path.extname(rawPath).toLowerCase()
      const spec = ALLOWED_MEDIA_EXTENSIONS[ext]
      if (!rawPath || rawPath.length > 4096 || /[\x00-\x1f\x7f]/.test(rawPath) || hasBlockedUncOrDevicePath(rawPath) || spec === undefined) continue
      const id = typeof item.id === 'string' && RECENT_ID_RE.test(item.id.trim())
        ? item.id.trim() : makeRecentWallpaperId(rawPath)
      const pathKey = wallpaperPathKey(rawPath)
      if (seenIds.has(id) || seenPaths.has(pathKey)) continue
      seenIds.add(id)
      seenPaths.add(pathKey)
      const name = typeof item.name === 'string' && item.name.trim() !== ''
        ? item.name.trim().slice(0, 120) : path.basename(rawPath).slice(0, 120)
      const addedAt = Number.isFinite(Number(item.addedAt)) && Number(item.addedAt) > 0
        ? Math.floor(Number(item.addedAt)) : Date.now()
      recent.push({ id, path: rawPath, kind: item.kind === 'video' || item.kind === 'image' ? item.kind : spec.mediaType, name, addedAt })
    }
  }
  const favorites: string[] = []
  const seenFavorites = new Set<string>()
  if (Array.isArray(input.favorites)) {
    for (const value of input.favorites) {
      if (favorites.length >= MAX_FAVORITE_WALLPAPERS || typeof value !== 'string') continue
      const key = value.trim()
      if (!key || key.length > 128 || /[\x00-\x1f\x7f]/.test(key) || seenFavorites.has(key)) continue
      seenFavorites.add(key)
      favorites.push(key)
    }
  }
  return { recent, favorites }
}

function addRecentWallpaper(library: WallpaperLibrary, checked: Extract<WallpaperPathValidationResult, { ok: true }>,
  name = path.basename(checked.realPath),
): WallpaperLibrary {
  const entry: WallpaperRecentEntry = {
    id: makeRecentWallpaperId(checked.realPath),
    path: checked.realPath,
    kind: checked.mediaType,
    name: name.slice(0, 120),
    addedAt: Date.now(),
  }
  const normalizedPath = wallpaperPathKey(checked.realPath)
  const filtered = library.recent.filter(item => item.id !== entry.id && wallpaperPathKey(item.path) !== normalizedPath)
  return { recent: [entry, ...filtered].slice(0, MAX_RECENT_WALLPAPERS), favorites: [...library.favorites] }
}

/**
 * Verify file header magic bytes match the declared image/video extension.
 * @param ext - Lowercase media extension (e.g. `.png`, `.mp4`).
 * @param headerBuf - Leading file header bytes.
 * @param bytesRead - Number of valid bytes available inside `headerBuf`.
 * @returns `true` if header signature matches `ext`.
 */
export function verifyMediaMagicBytes(ext: string, headerBuf: Buffer, bytesRead = headerBuf.length): boolean {
  if (bytesRead < 4) return false
  const e = ext.toLowerCase()
  if (e === '.jpg' || e === '.jpeg') {
    return headerBuf[0] === 0xff && headerBuf[1] === 0xd8 && headerBuf[2] === 0xff
  }
  if (e === '.png') {
    return (
      bytesRead >= 8
      && headerBuf[0] === 0x89 && headerBuf[1] === 0x50 && headerBuf[2] === 0x4e && headerBuf[3] === 0x47
      && headerBuf[4] === 0x0d && headerBuf[5] === 0x0a && headerBuf[6] === 0x1a && headerBuf[7] === 0x0a
    )
  }
  if (e === '.gif') {
    const hdr = headerBuf.subarray(0, 6).toString('ascii')
    return bytesRead >= 6 && (hdr === 'GIF87a' || hdr === 'GIF89a')
  }
  if (e === '.webp') {
    return (
      bytesRead >= 12
      && headerBuf.subarray(0, 4).toString('ascii') === 'RIFF'
      && headerBuf.subarray(8, 12).toString('ascii') === 'WEBP'
    )
  }
  if (e === '.webm') {
    return headerBuf[0] === 0x1a && headerBuf[1] === 0x45 && headerBuf[2] === 0xdf && headerBuf[3] === 0xa3
  }
  if (e === '.avif' || e === '.mp4') {
    if (bytesRead < 12) return false
    if (headerBuf.subarray(4, 8).toString('ascii') !== 'ftyp') return false
    const boxSize = headerBuf.readUInt32BE(0)
    if (boxSize === 1 || (boxSize >= 2 && boxSize < 16)) return false
    const limit = boxSize === 0 ? bytesRead : Math.min(bytesRead, boxSize)
    const major = headerBuf.subarray(8, 12).toString('ascii')
    const compat: string[] = []
    for (let off = 16; off + 4 <= limit; off += 4) {
      compat.push(headerBuf.subarray(off, off + 4).toString('ascii'))
    }
    if (e === '.avif') {
      return AVIF_BRANDS.has(major) || compat.some(b => AVIF_BRANDS.has(b))
    }
    if (AVIF_BRANDS.has(major) && !compat.some(b => MP4_BRANDS.has(b))) {
      return false
    }
    return MP4_BRANDS.has(major) || compat.some(b => MP4_BRANDS.has(b))
  }
  return false
}

/** Outcome returned by {@link validateWallpaperMediaPath}. */
export type WallpaperPathValidationResult =
  | {
    ok: true
    realPath: string
    ext: string
    mediaType: WallpaperMediaType
    mimeType: string
    size: number
    mtimeMs: number
  }
  | {
    ok: false
    code: string
    error: string
  }

type ValidatedWallpaperMedia = Extract<WallpaperPathValidationResult, { ok: true }>
type OpenWallpaperMedia = ValidatedWallpaperMedia & { fd: number }
const readWallpaperFile = promisify(fs.read)

function closeWallpaperFile(fd: number): void {
  try { fs.closeSync(fd) } catch {}
}

function isBlockedWallpaperPath(value: string): boolean {
  return hasBlockedWinSegment(value) || hasRedlineSegment(value)
    || isSensitivePath(value, { allowProgramFiles: isDefaultSteamWorkshopPath(value) })
}

/**
 * Strictly validate a local wallpaper media file path before reading or streaming:
 * blocks `.svg`/`.html`/scripts, control chars, URL schemes, UNC/NT paths, reserved/8.3 names,
 * symlinks + ancestor symlinks, sensitive/system/redline directories, enforces byte caps,
 * and validates magic bytes through a single opened `fd`.
 * @param rawPath - Raw local filesystem path supplied by user or config.
 * @returns Canonical media metadata on success or structured rejection code.
 */
export function validateWallpaperMediaPath(rawPath: string, workshopItemDir?: string): WallpaperPathValidationResult {
  const result = openWallpaperMedia(rawPath, workshopItemDir)
  if (!result.ok) return result
  const { fd, ...metadata } = result
  closeWallpaperFile(fd)
  return metadata
}

// beta.10 media-stream.mjs validates the descriptor that actually flows to
// the renderer. The native stream and the bounded Blob fallback share it.
function openWallpaperMedia(rawPath: string, workshopItemDir?: string): OpenWallpaperMedia | Extract<WallpaperPathValidationResult, { ok: false }> {
  const trimmed = rawPath.trim()
  if (trimmed === '' || trimmed.length > 4096) {
    return { ok: false, code: 'invalid-path', error: 'Media path is empty or too long' }
  }
  if (/[\x00-\x1f\x7f]/.test(trimmed)) {
    return { ok: false, code: 'invalid-path', error: 'Media path contains illegal control characters' }
  }
  if (/^[a-zA-Z][a-zA-Z0-9+.-]+:/.test(trimmed)) {
    return { ok: false, code: 'invalid-scheme', error: 'Only local file paths are allowed' }
  }
  if (hasBlockedUncOrDevicePath(trimmed)) {
    return { ok: false, code: 'blocked-unc-or-device', error: 'UNC and NT device paths are not allowed' }
  }
  if (hasNtfsAdsColon(trimmed)) {
    return { ok: false, code: 'blocked-ads', error: 'NTFS Alternate Data Streams are not allowed' }
  }

  const expanded = expandLeadingTilde(trimmed)
  /* v8 ignore next -- trimmed already checked unless homedir is UNC */
  if (hasBlockedUncOrDevicePath(expanded)) {
    return { ok: false, code: 'blocked-unc-or-device', error: 'UNC and NT device paths are not allowed' }
  }
  /* v8 ignore next -- trimmed already checked unless homedir contains colon */
  if (hasNtfsAdsColon(expanded)) {
    return { ok: false, code: 'blocked-ads', error: 'NTFS Alternate Data Streams are not allowed' }
  }

  const rawExt = path.extname(expanded).toLowerCase()
  const rawSpec = Object.hasOwn(ALLOWED_MEDIA_EXTENSIONS, rawExt) ? ALLOWED_MEDIA_EXTENSIONS[rawExt] : undefined
  if (rawSpec === undefined) {
    return { ok: false, code: 'unsupported-extension', error: `Unsupported wallpaper extension: ${rawExt || '(none)'}` }
  }

  if (isBlockedWallpaperPath(trimmed) || isBlockedWallpaperPath(expanded)) {
    return { ok: false, code: 'blocked-sensitive-path', error: 'Access to sensitive or blocked directories is forbidden' }
  }

  const resolved = path.resolve(expanded)
  if (hasBlockedUncOrDevicePath(resolved)) {
    return { ok: false, code: 'blocked-unc-or-device', error: 'UNC and NT device paths are not allowed' }
  }
  /* v8 ignore next -- expanded already checked unless cwd introduced colon */
  if (hasNtfsAdsColon(resolved)) {
    return { ok: false, code: 'blocked-ads', error: 'NTFS Alternate Data Streams are not allowed' }
  }
  if (isBlockedWallpaperPath(resolved)) {
    return { ok: false, code: 'blocked-sensitive-path', error: 'Access to sensitive or blocked directories is forbidden' }
  }

  let lstat: fs.Stats
  try {
    lstat = fs.lstatSync(resolved)
  } catch (err) {
    const code = (err as NodeJS.ErrnoException | undefined)?.code === 'ENOENT' ? 'file-not-found' : 'file-unreadable'
    return { ok: false, code, error: `Wallpaper file not accessible: ${code}` }
  }
  if (lstat.isSymbolicLink()) {
    return { ok: false, code: 'symlink-not-allowed', error: 'Symbolic link wallpaper files are not allowed' }
  }
  if (!lstat.isFile()) {
    return { ok: false, code: 'not-a-regular-file', error: 'Wallpaper path must point to a regular file' }
  }
  if (hasSymlinkInChain(path.dirname(resolved))) {
    return { ok: false, code: 'symlink-not-allowed', error: 'Symbolic link ancestor directory is not allowed' }
  }

  let realPath: string
  try {
    realPath = canonicalRealpathSync(resolved)
  } catch {
    /* v8 ignore next -- realpath error on stat-verified file */
    return { ok: false, code: 'file-unreadable', error: 'Failed to resolve canonical wallpaper path' }
  }
  /* v8 ignore start -- post-lstat TOCTOU defense */
  if (hasBlockedUncOrDevicePath(realPath)) {
    return { ok: false, code: 'blocked-unc-or-device', error: 'Resolved path points to UNC or device path' }
  }
  if (hasNtfsAdsColon(realPath)) {
    return { ok: false, code: 'blocked-ads', error: 'NTFS Alternate Data Streams are not allowed' }
  }
  if (isBlockedWallpaperPath(realPath)) {
    return { ok: false, code: 'blocked-sensitive-path', error: 'Access to sensitive or blocked directories is forbidden' }
  }
  /* v8 ignore stop */
  if (workshopItemDir !== undefined && !isPathWithinRoot(workshopItemDir, realPath)) {
    return { ok: false, code: 'path-outside-workshop', error: 'Wallpaper file is outside the selected Workshop item' }
  }

  let fd: number | null = null
  try {
    /* v8 ignore next -- O_NOFOLLOW is POSIX-only */
    const openFlags = process.platform !== 'win32' && typeof fs.constants.O_NOFOLLOW === 'number'
      ? fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW
      : 'r'
    fd = fs.openSync(realPath, openFlags)
    const fdStat = fs.fstatSync(fd)
    /* v8 ignore next 3 -- TOCTOU file-type guard */
    if (!fdStat.isFile()) {
      return { ok: false, code: 'not-a-regular-file', error: 'Wallpaper path must point to a regular file' }
    }
    if (fdStat.dev !== lstat.dev || fdStat.ino !== lstat.ino || canonicalRealpathSync(resolved) !== realPath) {
      return { ok: false, code: 'file-unreadable', error: 'Wallpaper file changed while opening' }
    }
    const maxSize = rawSpec.mediaType === 'video' ? MAX_VIDEO_FILE_BYTES : MAX_IMAGE_FILE_BYTES
    if (fdStat.size <= 0 || fdStat.size > maxSize) {
      return { ok: false, code: 'file-too-large', error: `Wallpaper exceeds size limit (${String(maxSize)} bytes)` }
    }
    const headerBuf = Buffer.alloc(64)
    const bytesRead = fs.readSync(fd, headerBuf, 0, 64, 0)
    if (!verifyMediaMagicBytes(rawExt, headerBuf, bytesRead)) {
      return { ok: false, code: 'invalid-magic-bytes', error: 'File content does not match declared media signature' }
    }
    const opened: OpenWallpaperMedia = {
      ok: true,
      realPath,
      ext: rawExt,
      mediaType: rawSpec.mediaType,
      mimeType: rawSpec.mimeType,
      size: fdStat.size,
      mtimeMs: fdStat.mtimeMs,
      fd,
    }
    fd = null
    return opened
  } catch (err) {
    /* v8 ignore next -- OS file open/read failure */
    return { ok: false, code: 'file-unreadable', error: err instanceof Error ? err.message : 'Unreadable file' }
  } finally {
    if (fd !== null) closeWallpaperFile(fd)
  }
}

function defaultWallpaperConfigPath(): string {
  const dshHome = process.env.DSH_HOME?.trim()
  const baseDir = dshHome !== undefined && dshHome !== '' ? dshHome : path.join(os.homedir(), '.dsh')
  return path.join(baseDir, 'ui-prism-wallpaper.json')
}

/** Configuration options accepted by {@link WallpaperService}. */
export interface WallpaperServiceOptions {
  configPath?: string
  pickMediaImpl?: (signal?: AbortSignal) => Promise<string | null>
}

/**
 * Host service managing Wallpaper Studio Beta config (`0o600`), media validation,
 * HTTP `206 Range` streaming, `<= 8 MiB` Blob fallback, and native OS picker.
 */
export class WallpaperService {
  /** Absolute filesystem path where wallpaper settings are persisted (`0o600`). */
  readonly configPath: string
  private readonly pickMediaImpl: ((signal?: AbortSignal) => Promise<string | null>) | undefined
  private config: WallpaperConfig
  private lastMutationId: string | undefined
  private picker: AbortController | null = null
  private readonly recentUndo = new Map<string, { entry: WallpaperRecentEntry; index: number; expiresAt: number; timer: ReturnType<typeof setTimeout> }>()
  private steamCatalog = new Map<string, WallpaperWorkshopEntry>()
  private steamScan: AbortController | undefined
  private steamCatalogVersion = 0

  constructor(options: WallpaperServiceOptions = {}) {
    this.configPath = options.configPath ?? defaultWallpaperConfigPath()
    this.pickMediaImpl = options.pickMediaImpl
    this.config = this.loadConfig()
  }

  private loadConfig(): WallpaperConfig {
    try {
      const parsed: unknown = JSON.parse(readWallpaperConfigText(this.configPath))
      if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return { ...DEFAULT_WALLPAPER_CONFIG }
      const raw = projectUpstreamWallpaperConfig(parsed as Record<string, unknown>) as Partial<WallpaperConfig>
      let mediaPath = typeof raw.mediaPath === 'string' ? raw.mediaPath.trim() : ''
      const optics = normalizeWallpaperOptics(raw)
      let mediaType: '' | WallpaperMediaType = ''
      let enabled = raw.enabled === true
      let library = normalizeWallpaperLibrary(raw.library)
      if (optics.source === 'local' && mediaPath !== '') {
        const checked = validateWallpaperMediaPath(mediaPath)
        if (checked.ok) {
          mediaPath = checked.realPath
          mediaType = checked.mediaType
          if (raw.library === undefined) {
            library = addRecentWallpaper(library, checked)
            library.recent[0].addedAt = Math.floor(checked.mtimeMs)
          }
        } else {
          enabled = false
        }
      } else if (optics.source === 'local') {
        enabled = false
      }
      const importedMaps = projectUpstreamLocalArtworkMaps(raw, mediaPath)
      return this.restoreMediaSettings({
        ...optics,
        version: 1,
        enabled,
        mediaPath,
        mediaType,
        opacity: clampNumber(raw.opacity, 0.05, MAX_WALLPAPER_EXPOSURE, DEFAULT_WALLPAPER_CONFIG.opacity, 2),
        blurPx: clampNumber(raw.blurPx, 0, 24, DEFAULT_WALLPAPER_CONFIG.blurPx, 0),
        dimOverlay: clampNumber(raw.dimOverlay, 0, 0.85, DEFAULT_WALLPAPER_CONFIG.dimOverlay, 2),
        convOverlay: raw.convOverlay === null || raw.convOverlay === undefined || raw.convOverlay === ''
          ? null : clampNumber(raw.convOverlay, 0, 1, 0.52, 2),
        fit: raw.fit === 'contain' ? 'contain' : 'cover',
        pauseOnBlur: raw.pauseOnBlur !== false,
        steamRoot: typeof raw.steamRoot === 'string' ? resolveWorkshopDirectory(raw.steamRoot) ?? '' : '',
        library,
        mediaRecipes: sanitizeMediaRecipesMap(importedMaps.mediaRecipes),
        mediaPresets: sanitizeWallpaperMediaPresets(importedMaps.mediaPresets),
      })
    } catch {
      return { ...DEFAULT_WALLPAPER_CONFIG }
    }
  }

  private saveConfig(next: WallpaperConfig, mutationId?: string): void {
    const committed = { ...next, mediaRecipes: sanitizeMediaRecipesMap(next.mediaRecipes),
      mediaPresets: sanitizeWallpaperMediaPresets(next.mediaPresets) }
    atomicWriteFileExclusiveSync(this.configPath, serializeWallpaperConfig(committed), 0o600)
    this.config = committed
    this.lastMutationId = mutationId
    this.picker?.abort()
    this.picker = null
  }

  /** Restore only the selected artwork's saved recipe and framing. */
  private restoreMediaSettings(next: WallpaperConfig, sourceSwitch = false): WallpaperConfig {
    const key = computeWallpaperMediaKey(next)
    const recipe = Object.hasOwn(next.mediaRecipes, key) ? next.mediaRecipes[key] : undefined
    const preset = Object.hasOwn(next.mediaPresets, key) ? next.mediaPresets[key] : undefined
    // Keep the first source's preselection edits and the existing active look
    // on load. Once an artwork is selected, a new one starts from its own look.
    const fromKey = sourceSwitch ? computeWallpaperMediaKey(this.config) : ''
    const useDefaults = fromKey !== '' && key !== '' && fromKey !== key
    return { ...next, ...(useDefaults ? WALLPAPER_SMART_PRESET : {}),
      ...(recipe?.customized === true ? normalizeWallpaperRecipeValues(recipe) : {}),
      ...normalizeWallpaperFraming(preset) }
  }

  /**
   * Return public wallpaper state for bootstrap or RPC response.
   * @returns Public wallpaper configuration snapshot with `ok: true`.
   */
  getConfig(): Record<string, unknown> & WallpaperConfig & { ok: true; revision: string } {
    return { ok: true, ...this.config, library: cloneWallpaperLibrary(this.config.library),
      mediaRecipes: sanitizeMediaRecipesMap(this.config.mediaRecipes), mediaPresets: sanitizeWallpaperMediaPresets(this.config.mediaPresets),
      activeRecentId: this.config.source === 'local' && this.config.mediaPath ? makeRecentWallpaperId(this.config.mediaPath) : '',
      revision: getSettingsRevision(this.config), lastMutationId: this.lastMutationId }
  }

  /**
   * Save validated wallpaper config updates (`0o600` atomic write), then publish them in memory.
   * Failed persistence leaves the active and durable configuration unchanged.
   * @param payload - Partial wallpaper configuration fields, with optional expectedRevision.
   * @returns Updated configuration, media validation error, or conflict without writing.
   */
  setConfig(payload: Record<string, unknown>): Record<string, unknown> {
    const conflict = rejectSettingsConflict(payload, this.getConfig())
    if (conflict !== undefined) return conflict
    let next: WallpaperConfig = { ...this.config, ...normalizeWallpaperOptics(payload, this.config) }
    if (typeof payload.mediaPath === 'string') {
      const trimmed = payload.mediaPath.trim()
      if (trimmed === '') {
        next.mediaPath = ''
        next.mediaType = ''
        next.enabled = false
      } else {
        const checked = validateWallpaperMediaPath(trimmed)
        if (!checked.ok) return { ok: false, code: checked.code, error: checked.error }
        next.mediaPath = checked.realPath
        next.mediaType = checked.mediaType
        if (payload.source === undefined) next.source = 'local'
        if (next.source === 'local') next.library = addRecentWallpaper(next.library, checked)
      }
    }
    if (payload.source === 'builtin') {
      next.mediaPath = ''
      next.mediaType = ''
    }
    if (typeof payload.enabled === 'boolean') {
      next.enabled = payload.enabled && (next.source === 'builtin' || next.mediaPath !== '')
    }
    const currentKey = computeWallpaperMediaKey(this.config)
    const nextKey = computeWallpaperMediaKey(next)
    const resetting = Object.hasOwn(payload, 'resetRecipeKey') || Object.hasOwn(payload, 'resetSlotValues')
    if (resetting) {
      const key = typeof payload.resetRecipeKey === 'string' ? payload.resetRecipeKey.trim() : ''
      if (!isWallpaperRecipeKey(key) || key !== currentKey || nextKey !== currentKey) {
        return { ok: false, code: 'invalid-recipe-reset', error: 'Only the current wallpaper recipe can be reset' }
      }
      next.mediaRecipes = sanitizeMediaRecipesMap({ [key]: null }, this.config.mediaRecipes)
      next.mediaPresets = sanitizeWallpaperMediaPresets({ [key]: null }, this.config.mediaPresets)
      next = { ...next, ...normalizeWallpaperRecipeValues(payload.resetSlotValues, {
        ...normalizeWallpaperRecipeValues(next), directorMood: 'auto', depthSandwich: 'auto',
        blurPx: 0, focalMode: 'auto', selectedSwatchIndex: 0,
      }) }
    } else if (nextKey !== currentKey) {
      next = this.restoreMediaSettings(next, true)
    }
    // Restore the target first, then apply only explicit valid edits from this call.
    // mediaRecipes is service-owned: stale client maps cannot overwrite other media.
    Object.assign(next, normalizeWallpaperRecipeValues(payload, next))
    if (!resetting && isWallpaperRecipeKey(nextKey) && hasWallpaperRecipeEdits(payload)) {
      next.mediaRecipes = sanitizeMediaRecipesMap({
        [nextKey]: { ...normalizeWallpaperRecipeValues(next), customized: true, updatedAt: Date.now() },
      }, this.config.mediaRecipes)
    }
    const framing = normalizeWallpaperFraming({ fit: payload.fit, dimOverlay: Number(payload.dimOverlay) })
    Object.assign(next, framing)
    if (!resetting && isWallpaperRecipeKey(nextKey) && Object.keys(framing).length) {
      const current = Object.hasOwn(next.mediaPresets, nextKey) ? next.mediaPresets[nextKey] : undefined
      next.mediaPresets = sanitizeWallpaperMediaPresets({
        [nextKey]: { ...current, ...framing, updatedAt: Date.now() },
      }, next.mediaPresets)
    }
    if (payload.convOverlay !== undefined) {
      next.convOverlay = payload.convOverlay === null || payload.convOverlay === ''
        ? null : clampNumber(payload.convOverlay, 0, 1, next.convOverlay ?? 0.52, 2)
    }
    if (typeof payload.pauseOnBlur === 'boolean') {
      next.pauseOnBlur = payload.pauseOnBlur
    }
    if (next.source === 'local' && next.mediaPath === '') next.enabled = false
    this.saveConfig(next, readSettingsMutationId(payload))
    return this.getConfig()
  }

  private guardOpticsReset(payload: Record<string, unknown>): Record<string, unknown> | undefined {
    const state = this.getConfig()
    const conflict = rejectSettingsConflict(payload, state)
    if (conflict !== undefined) return conflict
    if (Object.hasOwn(payload, 'expectedMediaKey') && payload.expectedMediaKey !== computeWallpaperMediaKey(state)) {
      return { ...state, ok: false, code: 'settings-conflict', error: 'The selected wallpaper changed. Review your settings before resetting.' }
    }
  }

  private resetOpticsField(payload: Record<string, unknown>): Record<string, unknown> {
    const conflict = this.guardOpticsReset(payload)
    if (conflict !== undefined) return conflict
    const field = resolveWallpaperResetField(payload.field)
    if (field === undefined) return { ok: false, code: 'invalid-optics-field', error: 'Invalid wallpaper optics field' }
    return this.setConfig({ [field]: WALLPAPER_FIELD_DEFAULTS[field], mutationId: payload.mutationId })
  }

  private resetMediaPreset(payload: Record<string, unknown>): Record<string, unknown> {
    const conflict = this.guardOpticsReset(payload)
    if (conflict !== undefined) return conflict
    const current = computeWallpaperMediaKey(this.config)
    const key = typeof payload.mediaKey === 'string' && payload.mediaKey.trim() ? payload.mediaKey.trim() : current
    if (!isWallpaperRecipeKey(key)) return { ok: false, code: 'invalid-media-key', error: 'Select a wallpaper preset to reset' }
    const removed = Object.hasOwn(this.config.mediaPresets, key) || Object.hasOwn(this.config.mediaRecipes, key)
    if (key === current || removed) {
      this.saveConfig({
        ...this.config, ...(key === current ? WALLPAPER_SMART_PRESET : {}),
        mediaRecipes: sanitizeMediaRecipesMap({ [key]: null }, this.config.mediaRecipes),
        mediaPresets: sanitizeWallpaperMediaPresets({ [key]: null }, this.config.mediaPresets),
      }, readSettingsMutationId(payload))
    }
    return { ...this.getConfig(), mediaKey: key, removed }
  }

  /**
   * Persist removal of the wallpaper media, then disable playback in the active configuration.
   * @param payload - Optional expectedRevision precondition.
   * @returns Updated disabled configuration, or conflict without writing.
   */
  clearMedia(payload: Record<string, unknown> = {}): Record<string, unknown> {
    const conflict = rejectSettingsConflict(payload, this.getConfig())
    if (conflict !== undefined) return conflict
    this.saveConfig({ ...this.config, enabled: false, mediaPath: '', mediaType: '' }, readSettingsMutationId(payload))
    return this.getConfig()
  }

  /**
   * Read the active wallpaper file as base64 when within the `8 MiB` Blob fallback limit.
   * @param signal - Native request lifetime.
   * @param expectedPath - Selected media at the time the renderer requested recovery.
   * @returns Base64 media payload or validation/size error response.
   */
  async getMediaBlob(signal?: AbortSignal, expectedPath?: string): Promise<Record<string, unknown>> {
    const path = this.config.mediaPath
    if (expectedPath !== undefined && wallpaperPathKey(expectedPath) !== wallpaperPathKey(path)) {
      return { ok: false, code: 'media-path-mismatch', error: 'Selected wallpaper changed before the Blob request' }
    }
    if (path === '') {
      return { ok: false, code: 'no-media', error: 'No wallpaper media configured' }
    }
    const cancelled = () => signal?.aborted === true || this.config.mediaPath !== path
    const cancelReply = { ok: false, code: 'cancelled', error: 'Wallpaper read was cancelled' }
    if (cancelled()) return cancelReply
    const checked = openWallpaperMedia(path)
    if (!checked.ok) return { ok: false, code: checked.code, error: checked.error }
    try {
      if (checked.size > MAX_BLOB_FALLBACK_BYTES) {
        return { ok: false, code: 'blob-too-large', error: 'Wallpaper exceeds 8 MiB Blob fallback limit' }
      }
      const buffer = Buffer.alloc(checked.size)
      let offset = 0
      while (offset < buffer.length) {
        if (cancelled()) return cancelReply
        const { bytesRead } = await readWallpaperFile(checked.fd, buffer, offset, buffer.length - offset, offset)
        if (bytesRead === 0) return { ok: false, code: 'file-unreadable', error: 'Wallpaper file changed while reading' }
        offset += bytesRead
      }
      if (cancelled()) return cancelReply
      return { ok: true, mimeType: checked.mimeType, mediaType: checked.mediaType, base64: buffer.toString('base64') }
    } catch {
      return { ok: false, code: 'file-unreadable', error: 'Unable to read wallpaper file' }
    } finally {
      closeWallpaperFile(checked.fd)
    }
  }

  /**
   * Open a media picker and commit only while no later picker or successful mutation supersedes it.
   * @param signal - Request cancellation, also passed to the native picker process.
   * @param mutationId - Optional validated receipt identifier for a successful selection.
   * @returns Updated config, explicit cancellation/supersession, or a validation error.
   */
  async pickMedia(signal?: AbortSignal, mutationId?: string): Promise<Record<string, unknown>> {
    const cancelled = { ok: false, cancelled: true, reason: 'cancelled' }
    if (signal?.aborted === true) return cancelled
    this.picker?.abort()
    const operation = new AbortController()
    this.picker = operation
    const pickerSignal = signal === undefined ? operation.signal : AbortSignal.any([signal, operation.signal])
    const cancellation = (): Record<string, unknown> => signal?.aborted === true
      ? cancelled
      : { ok: false, cancelled: true, reason: 'superseded' }
    try {
      let selectedPath: string | null
      try {
        selectedPath = await (this.pickMediaImpl ?? spawnNativeMediaPicker)(pickerSignal)
      } catch (error) {
        if (pickerSignal.aborted) return cancellation()
        throw error
      }
      if (pickerSignal.aborted) return cancellation()
      if (selectedPath === null || selectedPath.trim() === '') {
        return { ok: false, cancelled: true }
      }
      const checked = validateWallpaperMediaPath(selectedPath)
      if (!checked.ok) {
        return { ok: false, code: checked.code, error: checked.error }
      }
      return this.activateLocalWallpaper(checked, true, mutationId)
    } finally {
      if (this.picker === operation) this.picker = null
    }
  }

  private saveLibrary(nextLibrary: WallpaperLibrary, payload: Record<string, unknown>): Record<string, unknown> {
    const conflict = rejectSettingsConflict(payload, this.getConfig())
    if (conflict !== undefined) return conflict
    this.saveConfig({ ...this.config, library: normalizeWallpaperLibrary(nextLibrary) }, readSettingsMutationId(payload))
    return this.getConfig()
  }

  private toggleFavorite(payload: Record<string, unknown>): Record<string, unknown> {
    const key = typeof payload.key === 'string' ? payload.key.trim() : typeof payload.id === 'string' ? payload.id.trim() : ''
    if (!key || key.length > 128 || /[\x00-\x1f\x7f]/.test(key)) {
      return { ok: false, code: 'invalid-favorite-key', error: 'Invalid favorite key' }
    }
    const favorites = [...this.config.library.favorites]
    const index = favorites.indexOf(key)
    const favorited = index < 0
    if (favorited) favorites.unshift(key)
    else favorites.splice(index, 1)
    const result = this.saveLibrary({ ...this.config.library, favorites: favorites.slice(0, MAX_FAVORITE_WALLPAPERS) }, payload)
    if (result.ok !== true) return result
    return { ...result, key, favorited, favorites: [...(result.library as WallpaperLibrary).favorites] }
  }

  private removeRecent(payload: Record<string, unknown>): Record<string, unknown> {
    const id = typeof payload.id === 'string' ? payload.id.trim() : ''
    if (!RECENT_ID_RE.test(id)) return { ok: false, code: 'invalid-recent-id', error: 'Invalid recent media ID' }
    const recent = [...this.config.library.recent]
    const index = recent.findIndex(item => item.id === id)
    const entry = index >= 0 ? recent.splice(index, 1)[0] : undefined
    const result = this.saveLibrary({ ...this.config.library, recent }, payload)
    if (result.ok !== true) return result
    if (entry !== undefined) {
      for (const [token, undo] of this.recentUndo) {
        if (undo.expiresAt <= Date.now()) {
          clearTimeout(undo.timer)
          this.recentUndo.delete(token)
        }
      }
      if (this.recentUndo.size >= MAX_RECENT_WALLPAPERS) {
        const oldest = this.recentUndo.keys().next().value
        if (typeof oldest === 'string') {
          const old = this.recentUndo.get(oldest)
          if (old !== undefined) clearTimeout(old.timer)
          this.recentUndo.delete(oldest)
        }
      }
      const undoToken = randomUUID()
      const expiresAt = Date.now() + 20_000
      const timer = setTimeout(() => this.recentUndo.delete(undoToken), 20_000)
      timer.unref?.()
      this.recentUndo.set(undoToken, { entry, index, expiresAt, timer })
      return { ...result, id, removed: true, undoToken, expiresAt }
    }
    return { ...result, id, removed: false }
  }

  private restoreRecent(payload: Record<string, unknown>): Record<string, unknown> {
    const token = typeof payload.undoToken === 'string' ? payload.undoToken : ''
    const undo = this.recentUndo.get(token)
    if (undo === undefined || undo.expiresAt <= Date.now()) {
      if (undo !== undefined) clearTimeout(undo.timer)
      this.recentUndo.delete(token)
      return { ok: false, code: 'undo-expired', error: 'Recent wallpaper undo has expired' }
    }
    const recent = [...this.config.library.recent]
    if (!recent.some(item => item.id === undo.entry.id)) {
      recent.splice(Math.min(undo.index, recent.length), 0, undo.entry)
      recent.splice(MAX_RECENT_WALLPAPERS)
    }
    const result = this.saveLibrary({ ...this.config.library, recent }, payload)
    if (result.ok !== true) return result
    clearTimeout(undo.timer)
    this.recentUndo.delete(token)
    return { ...result, restored: true, id: undo.entry.id }
  }

  private selectRecent(payload: Record<string, unknown>): Record<string, unknown> {
    const id = typeof payload.id === 'string' ? payload.id.trim() : ''
    if (!RECENT_ID_RE.test(id)) return { ok: false, code: 'invalid-recent-id', error: 'Invalid recent media ID' }
    const entry = this.config.library.recent.find(item => item.id === id)
    if (entry === undefined) return { ok: false, code: 'recent-not-found', error: 'Recent wallpaper not found' }
    const checked = validateWallpaperMediaPath(entry.path)
    if (!checked.ok) return { ok: false, code: checked.code, error: checked.error }
    const conflict = rejectSettingsConflict(payload, this.getConfig())
    if (conflict !== undefined) return conflict
    return this.activateLocalWallpaper(checked, payload.autoEnable !== false, readSettingsMutationId(payload), entry.name)
  }

  private activateLocalWallpaper(checked: Extract<WallpaperPathValidationResult, { ok: true }>, autoEnable: boolean, mutationId?: string,
    title?: string,
  ): Record<string, unknown> {
    this.saveConfig(this.restoreMediaSettings({
      ...this.config,
      source: 'local',
      mediaPath: checked.realPath,
      mediaType: checked.mediaType,
      enabled: autoEnable || this.config.enabled,
      library: addRecentWallpaper(this.config.library, checked, title),
    }, true), mutationId)
    return this.getConfig()
  }

  private getSteamCatalog(): Record<string, unknown> {
    return {
      ok: true, root: this.config.steamRoot, version: this.steamCatalogVersion,
      items: [...this.steamCatalog.values()].map(({ item, mediaPath }) => ({
        ...item, tags: [...item.tags], mediaId: makeRecentWallpaperId(mediaPath),
      })),
    }
  }

  private authorizeSteam(payload: Record<string, unknown>): Record<string, unknown> {
    const conflict = rejectSettingsConflict(payload, this.getConfig())
    if (conflict !== undefined) return conflict
    const value = typeof payload.path === 'string' ? payload.path.trim() : undefined
    const steamRoot = value === '' ? '' : value === undefined ? undefined : resolveWorkshopDirectory(value)
    if (steamRoot === undefined) {
      return { ok: false, code: 'invalid-steam-root', error: 'Steam Workshop needs a readable local directory' }
    }
    const changed = steamRoot !== this.config.steamRoot
    this.saveConfig({ ...this.config, steamRoot }, readSettingsMutationId(payload))
    if (changed) {
      this.steamScan?.abort()
      this.steamCatalog.clear()
      this.steamCatalogVersion++
    }
    return this.getConfig()
  }

  private async scanSteam(payload: Record<string, unknown>, signal?: AbortSignal): Promise<Record<string, unknown>> {
    const root = this.config.steamRoot
    if (!root || payload.root !== root || resolveWorkshopDirectory(root) !== root) {
      return { ok: false, code: 'steam-not-authorized', error: 'Choose an accessible Steam Workshop directory before scanning' }
    }
    this.steamScan?.abort()
    const operation = new AbortController()
    this.steamScan = operation
    const scanSignal = signal ? AbortSignal.any([signal, operation.signal]) : operation.signal
    try {
      scanSignal.throwIfAborted()
      const entries = await scanWallpaperWorkshop(root, scanSignal, validateWallpaperMediaPath)
      scanSignal.throwIfAborted()
      this.steamCatalog = new Map(entries.map(entry => [entry.item.id, entry]))
      this.steamCatalogVersion++
      return this.getSteamCatalog()
    } catch {
      return scanSignal.aborted
        ? { ok: false, code: 'steam-scan-cancelled' }
        : { ok: false, code: 'steam-scan-unreadable', error: 'The Steam Workshop directory could not be scanned' }
    } finally {
      if (this.steamScan === operation) this.steamScan = undefined
    }
  }

  private findSteamItem(id: unknown): WallpaperWorkshopEntry | undefined {
    if (typeof id !== 'string' || !STEAM_WORKSHOP_ID.test(id)) return
    const entry = this.steamCatalog.get(id)
    const root = this.config.steamRoot
    if (entry && root && resolveWorkshopDirectory(root) === root
      && isPathWithinRoot(root, entry.directory) && resolveWorkshopDirectory(entry.directory) === entry.directory) return entry
  }

  private selectSteam(payload: Record<string, unknown>): Record<string, unknown> {
    const conflict = rejectSettingsConflict(payload, this.getConfig())
    if (conflict !== undefined) return conflict
    const entry = payload.root === this.config.steamRoot && payload.version === this.steamCatalogVersion
      ? this.findSteamItem(payload.id) : undefined
    if (!entry) return { ok: false, code: 'steam-item-unavailable', error: 'Scan the authorized folder to select a Workshop wallpaper' }
    const checked = validateWallpaperMediaPath(entry.mediaPath, entry.directory)
    if (!checked.ok) return checked
    return this.activateLocalWallpaper(checked, payload.autoEnable !== false, readSettingsMutationId(payload), entry.item.title)
  }

  handleSteamPreviewRequest(req: IncomingMessage, res: ServerResponse, id: string, version: number): void {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      sendPrismJson(res, 405, { ok: false, error: 'Method not allowed' })
      return
    }
    const entry = version === this.steamCatalogVersion ? this.findSteamItem(id) : undefined
    const opened = entry?.previewPath ? openWallpaperMedia(entry.previewPath, entry.directory) : undefined
    if (!opened?.ok) {
      sendPrismJson(res, 404, { ok: false, error: 'Workshop preview not available' })
      return
    }
    this.streamValidatedMediaRequest(req, res, opened)
  }

  /**
   * Stream active wallpaper media with HTTP `206 Partial Content` / `416` support.
   * @param req - Incoming HTTP GET/HEAD request.
   * @param res - Outgoing HTTP server response.
   */
  handleMediaRequest(req: IncomingMessage, res: ServerResponse): void {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      sendPrismJson(res, 405, { ok: false, error: 'Method not allowed' })
      return
    }
    if (this.config.mediaPath === '') {
      sendPrismJson(res, 404, { ok: false, error: 'No wallpaper media configured' })
      return
    }
    const checked = openWallpaperMedia(this.config.mediaPath)
    if (!checked.ok) {
      sendPrismJson(res, 403, { ok: false, code: checked.code, error: checked.error })
      return
    }

    // The retained beta.10 convention derives sidecars from the selected
    // image, with the same file guards as wallpaper media and the 8 MiB cap.
    const companions = checked.mediaType === 'image' && this.config.enabled
      ? (Object.keys(COMPANION_SUFFIXES) as WallpaperCompanionKind[]).filter(kind => {
        const companion = this.openCompanion(checked, kind)
        if (!companion) return false
        closeWallpaperFile(companion.fd)
        return true
      }) : []
    this.streamValidatedMediaRequest(req, res, checked, companions.length ? {
      'X-Prism-Wallpaper-Companions': `${makeRecentWallpaperId(checked.realPath)}:${companions.join(',')}`,
    } : undefined)
  }

  private openCompanion(main: ValidatedWallpaperMedia, kind: WallpaperCompanionKind): OpenWallpaperMedia | undefined {
    const dir = path.dirname(main.realPath)
    const filename = `${path.basename(main.realPath, path.extname(main.realPath))}${COMPANION_SUFFIXES[kind]}`
    const sibling = path.join(dir, filename)
    const checked = openWallpaperMedia(sibling)
    if (!checked.ok) return
    if (checked.size <= MAX_COMPANION_BYTES && checked.mimeType === 'image/png'
      && wallpaperPathKey(checked.realPath) === wallpaperPathKey(sibling)) return checked
    closeWallpaperFile(checked.fd)
  }

  /** Opaque routes are scoped to the validated, currently enabled image. */
  handleCompanionMediaRequest(req: IncomingMessage, res: ServerResponse, id: string, kind: WallpaperCompanionKind): void {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      sendPrismJson(res, 405, { ok: false, error: 'Method not allowed' })
      return
    }
    const main = this.config.enabled && this.config.source === 'local' ? validateWallpaperMediaPath(this.config.mediaPath) : undefined
    const companion = main?.ok && main.mediaType === 'image' && id === makeRecentWallpaperId(main.realPath)
      ? this.openCompanion(main, kind) : undefined
    if (!companion) {
      sendPrismJson(res, 404, { ok: false, error: 'Wallpaper companion not found' })
      return
    }
    this.streamValidatedMediaRequest(req, res, companion)
  }

  /** Stream one validated item from the portable recent gallery without exposing a raw path endpoint. */
  handleRecentMediaRequest(req: IncomingMessage, res: ServerResponse, id: string): void {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      sendPrismJson(res, 405, { ok: false, error: 'Method not allowed' })
      return
    }
    const entry = this.config.library.recent.find(item => item.id === id)
    if (entry === undefined) {
      sendPrismJson(res, 404, { ok: false, error: 'Recent wallpaper not found' })
      return
    }
    const checked = openWallpaperMedia(entry.path)
    if (!checked.ok) {
      sendPrismJson(res, 410, { ok: false, code: checked.code, error: checked.error })
      return
    }
    this.streamValidatedMediaRequest(req, res, checked)
  }

  private streamValidatedMediaRequest(
    req: IncomingMessage,
    res: ServerResponse,
    checked: OpenWallpaperMedia,
    headers?: Record<string, string>,
  ): void {
    let transferred = false
    try {
      const baseHeaders: Record<string, string | number> = {
        'Content-Type': checked.mimeType,
        'Accept-Ranges': 'bytes',
        'Cache-Control': 'private, max-age=0, must-revalidate',
        'Referrer-Policy': 'no-referrer',
        'X-Content-Type-Options': 'nosniff',
        ...headers,
      }
      const rangeInfo = parseHttpByteRange(
        typeof req.headers.range === 'string' ? req.headers.range : undefined,
        checked.size,
      )
      if (rangeInfo !== null && rangeInfo.unsatisfiable === true) {
        res.writeHead(416, {
          ...baseHeaders,
          'Content-Range': `bytes */${String(checked.size)}`,
          'Content-Length': 0,
        })
        res.end()
        return
      }

      if (rangeInfo !== null) {
        res.writeHead(206, {
          ...baseHeaders,
          'Content-Range': `bytes ${String(rangeInfo.start)}-${String(rangeInfo.end)}/${String(checked.size)}`,
          'Content-Length': rangeInfo.length,
        })
      } else res.writeHead(200, { ...baseHeaders, 'Content-Length': checked.size })
      if (req.method === 'HEAD') {
        res.end()
        return
      }
      const stream = fs.createReadStream(checked.realPath, {
        fd: checked.fd, autoClose: true, start: rangeInfo?.start ?? 0, end: rangeInfo?.end ?? checked.size - 1,
      })
      transferred = true
      const cleanup = (): void => { if (!stream.destroyed) stream.destroy() }
      req.once('close', cleanup)
      res.once('close', cleanup)
      stream.once('error', error => res.destroy(error))
      stream.once('close', () => {
        req.off('close', cleanup)
        res.off('close', cleanup)
      })
      stream.pipe(res)
    } finally {
      if (!transferred) closeWallpaperFile(checked.fd)
    }
  }

  /**
   * Dispatch a wallpaper RPC action (`get-config`, `get-library`, `set-config`, `clear-media`, `get-media-blob`, `pick-media`, `toggle-favorite`, `remove-recent`, `restore-recent`).
   * @param action - Action name.
   * @param payload - Action arguments payload.
   * @param signal - Request cancellation for an uncommitted media selection.
   * @returns Action response payload.
   */
  async handleAction(action: string, payload: Record<string, unknown> = {}, signal?: AbortSignal): Promise<Record<string, unknown>> {
    if (action === 'pick-media') {
      const conflict = rejectSettingsConflict(payload, this.getConfig())
      if (conflict !== undefined) return conflict
    }
    switch (action) {
      case 'get-config':
        return this.getConfig()
      case 'get-library':
        return { ok: true, library: cloneWallpaperLibrary(this.config.library), revision: getSettingsRevision(this.config), lastMutationId: this.lastMutationId }
      case 'set-config':
        return this.setConfig(payload)
      case 'reset-optics-field':
        return this.resetOpticsField(payload)
      case 'reset-media-preset':
        return this.resetMediaPreset(payload)
      case 'clear-media':
        return this.clearMedia(payload)
      case 'get-media-blob':
        return this.getMediaBlob(signal, typeof payload.mediaPath === 'string' ? payload.mediaPath : undefined)
      case 'pick-media':
        return await this.pickMedia(signal, readSettingsMutationId(payload))
      case 'toggle-favorite':
        return this.toggleFavorite(payload)
      case 'remove-recent':
        return this.removeRecent(payload)
      case 'restore-recent':
        return this.restoreRecent(payload)
      case 'select-recent':
        return this.selectRecent(payload)
      case 'detect-steam':
        return { ok: true, candidates: await detectWallpaperWorkshopRoots(signal ?? new AbortController().signal) }
      case 'get-steam':
        return this.getSteamCatalog()
      case 'authorize-steam':
        return this.authorizeSteam(payload)
      case 'scan-steam':
        return await this.scanSteam(payload, signal)
      case 'select-steam':
        return this.selectSteam(payload)
      default:
        return { ok: false, error: `Unknown wallpaper action: ${action}` }
    }
  }
}

/* v8 ignore start -- OS native file picker implementation */
function spawnNativeMediaPicker(signal?: AbortSignal): Promise<string | null> {
  return new Promise((resolve) => {
    if (process.platform === 'win32') {
      const psScript = [
        'Add-Type -AssemblyName System.Windows.Forms',
        '$dlg = New-Object System.Windows.Forms.OpenFileDialog',
        '$dlg.Filter = "Wallpapers (*.jpg;*.jpeg;*.png;*.webp;*.gif;*.avif;*.mp4;*.webm)|*.jpg;*.jpeg;*.png;*.webp;*.gif;*.avif;*.mp4;*.webm"',
        'if ($dlg.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) { Write-Output $dlg.FileName }',
      ].join('; ')
      const encoded = Buffer.from(psScript, 'utf16le').toString('base64')
      execFile('powershell.exe', ['-NoLogo', '-NoProfile', '-STA', '-EncodedCommand', encoded], {
        windowsHide: true,
        timeout: 120_000,
        signal,
      }, (err, stdout) => {
        if (err !== null) {
          resolve(null)
          return
        }
        const out = stdout.trim()
        resolve(out !== '' ? out : null)
      })
      return
    }
    if (process.platform === 'darwin') {
      execFile('osascript', [
        '-e',
        'POSIX path of (choose file with prompt "Select Wallpaper" of type {"public.jpeg","public.png","public.webp","com.compuserve.gif","public.avif","public.mpeg-4","org.webmproject.webm"})',
      ], { timeout: 120_000, signal }, (err, stdout) => {
        if (err !== null) resolve(null)
        else resolve(stdout.trim() || null)
      })
      return
    }
    execFile('zenity', ['--file-selection', '--title=Select Wallpaper'], { timeout: 120_000, signal }, (err, stdout) => {
      if (err !== null) resolve(null)
      else resolve(stdout.trim() || null)
    })
  })
}
/* v8 ignore stop */
