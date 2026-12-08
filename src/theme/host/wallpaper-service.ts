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
import fs from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { parseHttpByteRange } from './omni-server.ts'
import { getSettingsRevision, readSettingsMutationId, rejectSettingsConflict } from './settings-revision.ts'
import { normalizeWallpaperOptics, WALLPAPER_OPTICS_DEFAULTS, type WallpaperOptics } from '../shared/wallpaper-optics.ts'
import {
  atomicWriteFileExclusiveSync,
  canonicalRealpathSync,
  hasBlockedUncOrDevicePath,
  hasBlockedWinSegment,
  hasSymlinkInChain,
  isSensitivePath,
  sendPrismJson,
} from './path-guard.ts'

/** Maximum file size eligible for base64 Blob fallback (`8 MiB`). */
export const MAX_BLOB_FALLBACK_BYTES = 8 * 1024 * 1024
/** Maximum file size allowed for image wallpapers (`64 MiB`). */
export const MAX_IMAGE_FILE_BYTES = 64 * 1024 * 1024
/** Maximum file size allowed for video wallpapers (`512 MiB`). */
export const MAX_VIDEO_FILE_BYTES = 512 * 1024 * 1024

/** Supported wallpaper media categories. */
export type WallpaperMediaType = 'image' | 'video'
/** Wallpaper backdrop scaling strategy. */
export type WallpaperFit = 'cover' | 'contain'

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
}

/** Default disabled Wallpaper Studio Beta configuration. */
export const DEFAULT_WALLPAPER_CONFIG: Readonly<WallpaperConfig> = Object.freeze({
  ...WALLPAPER_OPTICS_DEFAULTS,
  version: 1,
  enabled: false,
  mediaPath: '',
  mediaType: '',
  opacity: 0.28,
  blurPx: 4,
  dimOverlay: 0.45,
  convOverlay: null,
  fit: 'cover',
  pauseOnBlur: true,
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

/**
 * Strictly validate a local wallpaper media file path before reading or streaming:
 * blocks `.svg`/`.html`/scripts, control chars, URL schemes, UNC/NT paths, reserved/8.3 names,
 * symlinks + ancestor symlinks, sensitive/system/redline directories, enforces byte caps,
 * and validates magic bytes through a single opened `fd`.
 * @param rawPath - Raw local filesystem path supplied by user or config.
 * @returns Canonical media metadata on success or structured rejection code.
 */
export function validateWallpaperMediaPath(rawPath: string): WallpaperPathValidationResult {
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

  if (
    hasBlockedWinSegment(trimmed)
    || hasBlockedWinSegment(expanded)
    || isSensitivePath(trimmed)
    || isSensitivePath(expanded)
    || hasRedlineSegment(expanded)
  ) {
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
  if (hasBlockedWinSegment(resolved) || isSensitivePath(resolved) || hasRedlineSegment(resolved)) {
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
  if (hasBlockedWinSegment(realPath) || isSensitivePath(realPath) || hasRedlineSegment(realPath)) {
    return { ok: false, code: 'blocked-sensitive-path', error: 'Access to sensitive or blocked directories is forbidden' }
  }
  /* v8 ignore stop */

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
    const maxSize = rawSpec.mediaType === 'video' ? MAX_VIDEO_FILE_BYTES : MAX_IMAGE_FILE_BYTES
    if (fdStat.size <= 0 || fdStat.size > maxSize) {
      return { ok: false, code: 'file-too-large', error: `Wallpaper exceeds size limit (${String(maxSize)} bytes)` }
    }
    const headerBuf = Buffer.alloc(64)
    const bytesRead = fs.readSync(fd, headerBuf, 0, 64, 0)
    if (!verifyMediaMagicBytes(rawExt, headerBuf, bytesRead)) {
      return { ok: false, code: 'invalid-magic-bytes', error: 'File content does not match declared media signature' }
    }
    return {
      ok: true,
      realPath,
      ext: rawExt,
      mediaType: rawSpec.mediaType,
      mimeType: rawSpec.mimeType,
      size: fdStat.size,
      mtimeMs: fdStat.mtimeMs,
    }
  } catch (err) {
    /* v8 ignore next -- OS file open/read failure */
    return { ok: false, code: 'file-unreadable', error: err instanceof Error ? err.message : 'Unreadable file' }
  } finally {
    if (fd !== null) {
      try { fs.closeSync(fd) } catch {}
    }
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

  constructor(options: WallpaperServiceOptions = {}) {
    this.configPath = options.configPath ?? defaultWallpaperConfigPath()
    this.pickMediaImpl = options.pickMediaImpl
    this.config = this.loadConfig()
  }

  private loadConfig(): WallpaperConfig {
    try {
      if (!fs.existsSync(this.configPath)) return { ...DEFAULT_WALLPAPER_CONFIG }
      const raw = JSON.parse(fs.readFileSync(this.configPath, 'utf8')) as Partial<WallpaperConfig>
      const mediaPath = typeof raw.mediaPath === 'string' ? raw.mediaPath.trim() : ''
      const optics = normalizeWallpaperOptics(raw)
      let mediaType: '' | WallpaperMediaType = ''
      let enabled = raw.enabled === true
      if (optics.source === 'local' && mediaPath !== '') {
        const checked = validateWallpaperMediaPath(mediaPath)
        if (checked.ok) {
          mediaType = checked.mediaType
        } else {
          enabled = false
        }
      } else if (optics.source === 'local') {
        enabled = false
      }
      return {
        ...optics,
        version: 1,
        enabled,
        mediaPath,
        mediaType,
        opacity: clampNumber(raw.opacity, 0.05, 0.85, DEFAULT_WALLPAPER_CONFIG.opacity, 2),
        blurPx: clampNumber(raw.blurPx, 0, 24, DEFAULT_WALLPAPER_CONFIG.blurPx, 0),
        dimOverlay: clampNumber(raw.dimOverlay, 0, 0.85, DEFAULT_WALLPAPER_CONFIG.dimOverlay, 2),
        convOverlay: raw.convOverlay === null || raw.convOverlay === undefined || raw.convOverlay === ''
          ? null : clampNumber(raw.convOverlay, 0, 1, 0.52, 2),
        fit: raw.fit === 'contain' ? 'contain' : 'cover',
        pauseOnBlur: raw.pauseOnBlur !== false,
      }
    } catch {
      return { ...DEFAULT_WALLPAPER_CONFIG }
    }
  }

  private saveConfig(next: WallpaperConfig, mutationId?: string): void {
    atomicWriteFileExclusiveSync(this.configPath, JSON.stringify(next, null, 2), 0o600)
    this.config = next
    this.lastMutationId = mutationId
    this.picker?.abort()
    this.picker = null
  }

  /**
   * Return public wallpaper state for bootstrap or RPC response.
   * @returns Public wallpaper configuration snapshot with `ok: true`.
   */
  getConfig(): Record<string, unknown> & WallpaperConfig & { ok: true; revision: string } {
    return { ok: true, ...this.config, revision: getSettingsRevision(this.config), lastMutationId: this.lastMutationId }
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
    const next: WallpaperConfig = { ...this.config, ...normalizeWallpaperOptics(payload, this.config) }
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
      }
    }
    if (typeof payload.enabled === 'boolean') {
      next.enabled = payload.enabled && (next.source === 'builtin' || next.mediaPath !== '')
    }
    if (payload.opacity !== undefined) {
      next.opacity = clampNumber(payload.opacity, 0.05, 0.85, next.opacity, 2)
    }
    if (payload.blurPx !== undefined) {
      next.blurPx = clampNumber(payload.blurPx, 0, 24, next.blurPx, 0)
    }
    if (payload.dimOverlay !== undefined) {
      next.dimOverlay = clampNumber(payload.dimOverlay, 0, 0.85, next.dimOverlay, 2)
    }
    if (payload.convOverlay !== undefined) {
      next.convOverlay = payload.convOverlay === null || payload.convOverlay === ''
        ? null : clampNumber(payload.convOverlay, 0, 1, next.convOverlay ?? 0.52, 2)
    }
    if (payload.fit === 'cover' || payload.fit === 'contain') {
      next.fit = payload.fit
    }
    if (typeof payload.pauseOnBlur === 'boolean') {
      next.pauseOnBlur = payload.pauseOnBlur
    }
    if (next.source === 'local' && next.mediaPath === '') next.enabled = false
    this.saveConfig(next, readSettingsMutationId(payload))
    return this.getConfig()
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
   * @returns Base64 media payload or validation/size error response.
   */
  getMediaBlob(): Record<string, unknown> {
    if (this.config.mediaPath === '') {
      return { ok: false, code: 'no-media', error: 'No wallpaper media configured' }
    }
    const checked = validateWallpaperMediaPath(this.config.mediaPath)
    if (!checked.ok) return { ok: false, code: checked.code, error: checked.error }
    if (checked.size > MAX_BLOB_FALLBACK_BYTES) {
      return { ok: false, code: 'blob-too-large', error: 'Wallpaper exceeds 8 MiB Blob fallback limit' }
    }
    const buf = fs.readFileSync(checked.realPath)
    return {
      ok: true,
      mimeType: checked.mimeType,
      mediaType: checked.mediaType,
      base64: buf.toString('base64'),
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
      this.saveConfig({
        ...this.config,
        enabled: true,
        mediaPath: checked.realPath,
        mediaType: checked.mediaType,
      }, mutationId)
      return this.getConfig()
    } finally {
      if (this.picker === operation) this.picker = null
    }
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
    const checked = validateWallpaperMediaPath(this.config.mediaPath)
    if (!checked.ok) {
      sendPrismJson(res, 403, { ok: false, code: checked.code, error: checked.error })
      return
    }

    const baseHeaders: Record<string, string | number> = {
      'Content-Type': checked.mimeType,
      'Accept-Ranges': 'bytes',
      'Cache-Control': 'private, max-age=0, must-revalidate',
      'Referrer-Policy': 'no-referrer',
      'X-Content-Type-Options': 'nosniff',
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

    const isHead = req.method === 'HEAD'
    if (rangeInfo !== null) {
      res.writeHead(206, {
        ...baseHeaders,
        'Content-Range': `bytes ${String(rangeInfo.start)}-${String(rangeInfo.end)}/${String(checked.size)}`,
        'Content-Length': rangeInfo.length,
      })
      if (isHead) {
        res.end()
        return
      }
      const stream = fs.createReadStream(checked.realPath, { start: rangeInfo.start, end: rangeInfo.end })
      const cleanup = (): void => { if (!stream.destroyed) stream.destroy() }
      req.once('close', cleanup)
      res.once('close', cleanup)
      stream.pipe(res)
      return
    }

    res.writeHead(200, {
      ...baseHeaders,
      'Content-Length': checked.size,
    })
    if (isHead) {
      res.end()
      return
    }
    const stream = fs.createReadStream(checked.realPath)
    const cleanup = (): void => { if (!stream.destroyed) stream.destroy() }
    req.once('close', cleanup)
    res.once('close', cleanup)
    stream.pipe(res)
  }

  /**
   * Dispatch a wallpaper RPC action (`get-config`, `set-config`, `clear-media`, `get-media-blob`, `pick-media`).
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
      case 'set-config':
        return this.setConfig(payload)
      case 'clear-media':
        return this.clearMedia(payload)
      case 'get-media-blob':
        return this.getMediaBlob()
      case 'pick-media':
        return await this.pickMedia(signal, readSettingsMutationId(payload))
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
