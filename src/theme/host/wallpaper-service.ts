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
import { setTimeout as delay } from 'node:timers/promises'
import { parseHttpByteRange } from './omni-server.ts'
import { getSettingsRevision, readSettingsMutationId, rejectSettingsConflict } from './settings-revision.ts'
import { normalizeWallpaperOptics, WALLPAPER_OPTICS_DEFAULTS, type WallpaperOptics } from '../shared/wallpaper-optics.ts'
import {
  computeWallpaperMediaKey,
  hasWallpaperRecipeEdits,
  isWallpaperRecipeCustomized,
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
  detectWallpaperWorkshopRoots, fingerprintWorkshopScene, inspectWorkshopEntry, isDefaultSteamWorkshopPath, resolveWorkshopChild, resolveWorkshopDirectory,
  resolveWorkshopSceneProject, scanWallpaperWorkshop, type WallpaperWorkshopEntry,
} from './wallpaper-workshop.ts'
import { WallpaperLiveSceneHost } from './wallpaper-live-scene.ts'
import { readNativeSceneOverrides } from './wallpaper-scene-overrides.ts'
import {
  buildWeApplyPropertiesPayload, normalizePropertyValues, parseWeProjectProperties, type ScenePropertyValues,
  type SceneProperty,
} from '../shared/wallpaper-scene-properties.mjs'
import { STEAM_WORKSHOP_ID } from '../shared/wallpaper-workshop.ts'
import {
  canonicalWallpaperFavorite, projectUpstreamLocalArtworkMaps, projectUpstreamWallpaperConfig, projectUpstreamWallpaperPatch,
  readInactiveUpstreamWallpaper, readWallpaperConfigText, serializeWallpaperConfig, upstreamLocalArtworkId,
} from './wallpaper-config-file.ts'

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
  steamSceneId?: string
  steamSceneProperties?: Record<string, ScenePropertyValues>
  library: WallpaperLibrary
  mediaRecipes: WallpaperMediaRecipes
  mediaPresets: WallpaperMediaPresets
}

export const MAX_RECENT_WALLPAPERS = 24
export const MAX_FAVORITE_WALLPAPERS = 200

const SCENE_ASSET_TYPES = new Set(['file', 'scenetexture', 'directory'])
const SCENE_PROPERTY_TYPES = new Set(['bool', 'slider', 'combo', 'color', 'textinput', 'group', 'text', ...SCENE_ASSET_TYPES])
const SCENE_PROPERTY_KEY = /^[\w.-]{1,64}$/
const SCENE_RECORDING_HASH = /^[a-f0-9]{24}$/
const DEFAULT_SCENE_RECORDING_DURATION = 15

function sceneRecordingDuration(value: unknown): number {
  return typeof value === 'number' && Number.isInteger(value)
    ? Math.max(1, Math.min(120, value)) : DEFAULT_SCENE_RECORDING_DURATION
}

function sceneRecordingHash(directory: string, fingerprint: string, project: unknown, properties: ScenePropertyValues, duration: number): string {
  const recipe = Object.keys(properties).sort().map(key => [key, properties[key]])
  return createHash('sha256').update(JSON.stringify([directory, fingerprint, project, recipe, duration])).digest('hex').slice(0, 24)
}

function readScenePropertyMap(value: unknown): WallpaperConfig['steamSceneProperties'] {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return
  const entries = Object.entries(value).filter(([id, fields]) => STEAM_WORKSHOP_ID.test(id) && fields && typeof fields === 'object' && !Array.isArray(fields))
  return Object.fromEntries(entries.slice(0, 16).map(([id, fields]) => [id, Object.fromEntries(
    Object.entries(fields).filter(([key, value]) => SCENE_PROPERTY_KEY.test(key)
      && !['__proto__', 'prototype', 'constructor'].includes(key)
      && (typeof value === 'number' && Number.isFinite(value) || typeof value === 'boolean' || typeof value === 'string' && value.length <= 512))
      .slice(0, 48),
  )]))
}

function readScenePropertySchema(project: unknown, lang?: string) {
  return parseWeProjectProperties(project, { lang }).properties
    .filter(property => SCENE_PROPERTY_TYPES.has(property.type) && SCENE_PROPERTY_KEY.test(property.key))
    .slice(0, 48)
}

function resolveSceneAsset(directory: string, property: SceneProperty, value: unknown): string | undefined {
  if (value === '') return ''
  const candidate = resolveWorkshopChild(directory, value)
  if (!candidate) return
  if (property.type === 'directory') {
    const resolved = resolveWorkshopDirectory(candidate)
    return resolved && isPathWithinRoot(directory, resolved) ? resolved : undefined
  }
  const media = validateWallpaperMediaPath(candidate, directory)
  if (media.ok && (property.type !== 'scenetexture' || media.mediaType === 'image')) return media.realPath
}

function scenePropertiesForEngine(schema: SceneProperty[], values: ScenePropertyValues, directory: string): ScenePropertyValues {
  const payload = buildWeApplyPropertiesPayload(schema, values)
  for (const property of schema) {
    if (!SCENE_ASSET_TYPES.has(property.type)) continue
    const value = resolveSceneAsset(directory, property, payload[property.key])
    if (value === undefined) delete payload[property.key]
    else payload[property.key] = value
  }
  return payload
}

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
  const favoriteAliases = new Map<string, string>()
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
      favoriteAliases.set(`recent:${upstreamLocalArtworkId(rawPath)}`, `recent:${id}`)
      if (typeof item.id === 'string' && /^[a-zA-Z0-9_-]{4,64}$/.test(item.id.trim())) {
        favoriteAliases.set(`recent:${item.id.trim()}`, `recent:${id}`)
      }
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
      const rawKey = value.trim()
      const key = favoriteAliases.get(rawKey) ?? canonicalWallpaperFavorite(rawKey)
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
  const previous = library.recent.find(item => wallpaperPathKey(item.path) === normalizedPath)
  const favorites = previous && previous.id !== entry.id
    ? [...new Set(library.favorites.map(key => key === `recent:${previous.id}` ? `recent:${entry.id}` : key))]
    : [...library.favorites]
  return { recent: [entry, ...filtered].slice(0, MAX_RECENT_WALLPAPERS), favorites }
}

function importInactiveArtwork(raw: Record<string, unknown>, config: WallpaperConfig): WallpaperConfig {
  const light = readInactiveUpstreamWallpaper(raw)
  if (!light) return config
  const checked = light.kind === 'local' ? validateWallpaperMediaPath(light.path) : undefined
  if (checked?.ok === false) return config
  const key = light.kind === 'steam' ? `steam:${light.steamId}`
    : computeWallpaperMediaKey({ source: light.kind, builtinId: light.builtinId, mediaPath: checked?.realPath })
  if (!isWallpaperRecipeKey(key) || key === computeWallpaperMediaKey(config)) return config
  const maps = checked?.ok ? projectUpstreamLocalArtworkMaps({
    library: raw.library, mediaRecipes: config.mediaRecipes, mediaPresets: config.mediaPresets,
  }, checked.realPath) : undefined
  const recipes = maps ? sanitizeMediaRecipesMap(maps.mediaRecipes) : config.mediaRecipes
  const presets = maps ? sanitizeWallpaperMediaPresets(maps.mediaPresets) : config.mediaPresets
  const mediaRecipes = Object.hasOwn(recipes, key) ? recipes : sanitizeMediaRecipesMap({
    [key]: { ...normalizeWallpaperRecipeValues(light.appearance, { ...WALLPAPER_SMART_PRESET, opacity: 0.3 }),
      customized: true, updatedAt: 0 },
  }, recipes)
  const framing = normalizeWallpaperFraming(light.appearance)
  const mediaPresets = Object.hasOwn(presets, key) || !Object.keys(framing).length ? presets
    : sanitizeWallpaperMediaPresets({ [key]: { ...framing, updatedAt: 0 } }, presets)
  let library = config.library
  if (checked?.ok && library.recent.length < MAX_RECENT_WALLPAPERS
    && !library.recent.some(item => wallpaperPathKey(item.path) === wallpaperPathKey(checked.realPath))) {
    const [item] = addRecentWallpaper(library, checked).recent
    const legacyFavorite = `recent:${upstreamLocalArtworkId(light.path)}`
    const favorites = [...new Set(library.favorites.map(favorite => favorite === legacyFavorite ? `recent:${item.id}` : favorite))]
    library = { favorites, recent: [...library.recent, { ...item, addedAt: Math.floor(checked.mtimeMs) }] }
  }
  return { ...config, mediaRecipes, mediaPresets, library }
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
  private readonly liveScene = new WallpaperLiveSceneHost()
  private readonly bakeDirectory: string
  private bakeJob: { scene: string; progress: number; cancel: AbortController } | undefined
  private sceneSelection: AbortController | undefined
  private sceneRestoring: Promise<void> | undefined
  private sceneRestoreAttempted = false

  constructor(options: WallpaperServiceOptions = {}) {
    this.configPath = options.configPath ?? defaultWallpaperConfigPath()
    this.bakeDirectory = path.join(path.dirname(this.configPath), 'prism-wallpaper', 'rendered-cache')
    this.liveScene.configureBake(this.bakeDirectory)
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
      const steamRoot = typeof raw.steamRoot === 'string' ? resolveWorkshopDirectory(raw.steamRoot) ?? '' : ''
      let steamSceneId: string | undefined
      if (steamRoot && optics.source === 'local') {
        if (mediaType === 'image' && typeof raw.steamSceneId === 'string' && STEAM_WORKSHOP_ID.test(raw.steamSceneId)) {
          steamSceneId = raw.steamSceneId
        } else if (mediaType === 'video') {
          steamSceneId = this.sceneRecordingId(mediaPath)
        }
      }
      return this.restoreMediaSettings(importInactiveArtwork(parsed as Record<string, unknown>, {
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
        steamRoot,
        ...(steamSceneId ? { steamSceneId } : {}),
        ...(raw.steamSceneProperties ? { steamSceneProperties: readScenePropertyMap(raw.steamSceneProperties) } : {}),
        library,
        mediaRecipes: sanitizeMediaRecipesMap(importedMaps.mediaRecipes),
        mediaPresets: sanitizeWallpaperMediaPresets(importedMaps.mediaPresets),
      }))
    } catch {
      return { ...DEFAULT_WALLPAPER_CONFIG }
    }
  }

  private saveConfig(next: WallpaperConfig, mutationId?: string, retainScene = false): void {
    const committed = { ...next, mediaRecipes: sanitizeMediaRecipesMap(next.mediaRecipes),
      mediaPresets: sanitizeWallpaperMediaPresets(next.mediaPresets) }
    if (!committed.steamSceneId || !committed.steamRoot || committed.source !== 'local' || !committed.mediaPath
      || committed.steamRoot !== this.config.steamRoot) {
      delete committed.steamSceneId
    }
    atomicWriteFileExclusiveSync(this.configPath, serializeWallpaperConfig(committed), 0o600)
    if (!retainScene && (!committed.enabled || committed.source !== this.config.source || committed.mediaPath !== this.config.mediaPath
      || committed.steamRoot !== this.config.steamRoot || committed.steamSceneId !== this.config.steamSceneId)) this.stopScene()
    this.config = committed
    this.lastMutationId = mutationId
    this.picker?.abort()
    this.picker = null
  }

  /** Restore only the selected artwork's saved recipe and framing. */
  private restoreMediaSettings(next: WallpaperConfig, sourceSwitch = false): WallpaperConfig {
    const key = computeWallpaperMediaKey(next)
    if (sourceSwitch && next.source === 'local' && next.mediaPath) {
      // A hash-only beta.10 entry may outlive its recent item. Resolve it only
      // once the native source selection has validated the actual file.
      const maps = projectUpstreamLocalArtworkMaps({ mediaRecipes: next.mediaRecipes, mediaPresets: next.mediaPresets }, next.mediaPath)
      next = { ...next, mediaRecipes: sanitizeMediaRecipesMap(maps.mediaRecipes),
        mediaPresets: sanitizeWallpaperMediaPresets(maps.mediaPresets) }
    }
    if (key.startsWith('steam:')) {
      const oldKey = computeWallpaperMediaKey({ source: 'local', mediaPath: next.mediaPath })
      const oldRecipe = next.mediaRecipes[oldKey]
      const oldPreset = next.mediaPresets[oldKey]
      if (oldRecipe && !Object.hasOwn(next.mediaRecipes, key)) {
        next = { ...next, mediaRecipes: sanitizeMediaRecipesMap({ [key]: oldRecipe }, next.mediaRecipes) }
      }
      if (oldPreset && !Object.hasOwn(next.mediaPresets, key)) {
        next = { ...next, mediaPresets: sanitizeWallpaperMediaPresets({ [key]: oldPreset }, next.mediaPresets) }
      }
    }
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
    const { steamSceneProperties: _storedSceneProperties, ...state } = this.config
    return { ok: true, ...state, steamSceneId: this.config.steamSceneId ?? '', library: cloneWallpaperLibrary(this.config.library),
      mediaRecipes: sanitizeMediaRecipesMap(this.config.mediaRecipes), mediaPresets: sanitizeWallpaperMediaPresets(this.config.mediaPresets),
      activeRecentId: this.config.source === 'local' && this.config.mediaPath ? makeRecentWallpaperId(this.config.mediaPath) : '',
      revision: getSettingsRevision(this.config), lastMutationId: this.lastMutationId,
      liveScene: this.config.mediaType === 'image' ? this.liveScene.descriptor : null,
      restoreLiveScene: !this.bakeJob && this.liveScene.configured && this.config.enabled && this.config.mediaType === 'image' && Boolean(this.config.steamSceneId)
        && (Boolean(this.sceneRestoring) || !this.sceneRestoreAttempted && !this.sceneSelection) && !this.liveScene.descriptor }
  }

  /**
   * Save validated wallpaper config updates (`0o600` atomic write), then publish them in memory.
   * Failed persistence leaves the active and durable configuration unchanged.
   * @param payload - Partial wallpaper configuration fields, with optional expectedRevision.
   * @returns Updated configuration, media validation error, or conflict without writing.
   */
  setConfig(request: Record<string, unknown>): Record<string, unknown> {
    const conflict = rejectSettingsConflict(request, this.getConfig())
    if (conflict !== undefined) return conflict
    const legacy = projectUpstreamWallpaperPatch(request, this.config.source)
    if (legacy.unsupportedSource) {
      return { ok: false, code: 'invalid-wallpaper-source', error: 'Select Workshop media through the native wallpaper gallery' }
    }
    const { payload } = legacy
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
    if (next.mediaPath !== this.config.mediaPath || next.source !== this.config.source) {
      next.steamSceneId = next.steamRoot && next.source === 'local' && next.mediaType === 'video'
        ? this.sceneRecordingId(next.mediaPath) : undefined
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
      if (legacy.implicitBlur) delete payload.blurPx
      if (legacy.implicitExposure && isWallpaperRecipeCustomized(next.mediaRecipes, nextKey)) delete payload.opacity
    }
    // Restore the target first, then apply only explicit valid edits from this call.
    // mediaRecipes is service-owned: stale client maps cannot overwrite other media.
    Object.assign(next, normalizeWallpaperRecipeValues(payload, next))
    if (!resetting && isWallpaperRecipeKey(nextKey) && (legacy.presetTouched || hasWallpaperRecipeEdits(payload))) {
      next.mediaRecipes = sanitizeMediaRecipesMap({
        [nextKey]: { ...normalizeWallpaperRecipeValues(next), customized: true, updatedAt: Date.now() },
      }, next.mediaRecipes)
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

  private sceneRecordingId(file: string): string | undefined {
    if (wallpaperPathKey(path.dirname(file)) !== wallpaperPathKey(path.resolve(this.bakeDirectory))) return
    return /^scene-(\d{1,16})-(?:[a-f0-9]{24}|[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})\.mp4$/.exec(path.basename(file))?.[1]
  }

  private activateLocalWallpaper(checked: Extract<WallpaperPathValidationResult, { ok: true }>, autoEnable: boolean, mutationId?: string,
    title?: string, steamSceneId?: string, retainScene = false,
  ): Record<string, unknown> {
    this.saveConfig(this.restoreMediaSettings({
      ...this.config,
      source: 'local',
      mediaPath: checked.realPath,
      mediaType: checked.mediaType,
      steamSceneId: steamSceneId ?? (this.config.steamRoot && checked.mediaType === 'video' ? this.sceneRecordingId(checked.realPath) : undefined),
      enabled: autoEnable || this.config.enabled,
      library: addRecentWallpaper(this.config.library, checked, title),
    }, true), mutationId, retainScene)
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

  private async selectSteam(payload: Record<string, unknown>, signal?: AbortSignal): Promise<Record<string, unknown>> {
    const conflict = rejectSettingsConflict(payload, this.getConfig())
    if (conflict !== undefined) return conflict
    const entry = payload.root === this.config.steamRoot && payload.version === this.steamCatalogVersion
      ? this.findSteamItem(payload.id) : undefined
    if (!entry) return { ok: false, code: 'steam-item-unavailable', error: 'Scan the authorized folder to select a Workshop wallpaper' }
    const checked = validateWallpaperMediaPath(entry.mediaPath, entry.directory)
    if (!checked.ok) return checked
    if (signal?.aborted) return this.getConfig()
    if (this.config.mediaType === 'video' && this.config.steamSceneId === entry.item.id && entry.item.kind === 'scene'
      && this.liveScene.configured && (payload.autoEnable !== false || this.config.enabled)) return this.resumeScene(payload, signal)
    let steamSceneId = entry.item.kind === 'scene' ? entry.item.id : undefined
    if (steamSceneId && !this.liveScene.configured && !this.liveScene.canRender) {
      // A valid scene cover can expose its saved recording even without a renderer.
      const revision = this.getConfig().revision
      const project = await resolveWorkshopSceneProject(entry.directory, signal ?? new AbortController().signal)
      if (signal?.aborted || this.findSteamItem(payload.id) !== entry) return this.getConfig()
      const stale = rejectSettingsConflict({ expectedRevision: revision }, this.getConfig())
      if (stale) return stale
      if (!project) steamSceneId = undefined
    }
    if (steamSceneId && this.liveScene.descriptor && !this.sceneSelection && this.config.enabled) {
      if (this.config.steamSceneId === steamSceneId && checked.realPath === this.config.mediaPath) return this.getConfig()
      const selection = new AbortController()
      this.sceneSelection = selection
      const lifetime = signal ? AbortSignal.any([selection.signal, signal]) : selection.signal
      try {
        const project = await resolveWorkshopSceneProject(entry.directory, lifetime)
        if (lifetime.aborted || this.findSteamItem(payload.id) !== entry) return this.getConfig()
        if (project && await this.liveScene.switchScene(project.projectPath, steamSceneId, lifetime,
          this.savedSceneProperties(steamSceneId, project.data, entry.directory))) {
          if (lifetime.aborted) { this.stopScene(); return this.getConfig() }
          return this.activateLocalWallpaper(checked, true, readSettingsMutationId(payload), entry.item.title, steamSceneId, true)
        }
      } catch { /* The cold selection below keeps a validated cover available. */ }
      finally { if (this.sceneSelection === selection) this.sceneSelection = undefined }
      if (lifetime.aborted || this.findSteamItem(payload.id) !== entry) return this.getConfig()
    }
    this.stopScene()
    const selected = this.activateLocalWallpaper(checked, payload.autoEnable !== false, readSettingsMutationId(payload), entry.item.title, steamSceneId)
    if (!steamSceneId || selected.enabled !== true || !this.liveScene.configured) return selected
    this.sceneRestoreAttempted = true
    const selection = new AbortController()
    this.sceneSelection = selection
    const lifetime = signal ? AbortSignal.any([selection.signal, signal]) : selection.signal
    try {
      const project = await resolveWorkshopSceneProject(entry.directory, lifetime)
      // A concurrent selection may have changed the cover while this file was checked.
      if (!project || lifetime.aborted || this.config.mediaPath !== checked.realPath || !this.config.enabled
        || this.findSteamItem(payload.id) !== entry) return this.getConfig()
      await this.liveScene.start(project.projectPath, lifetime, this.savedSceneProperties(entry.item.id, project.data, entry.directory))
    } catch { /* Keep the validated scene cover available. */ }
    finally { if (this.sceneSelection === selection) this.sceneSelection = undefined }
    return this.getConfig()
  }

  private stopScene(): void {
    this.bakeJob?.cancel.abort()
    this.sceneSelection?.abort()
    this.sceneSelection = undefined
    this.sceneRestoring = undefined
    this.sceneRestoreAttempted = false
    this.liveScene.stop()
  }

  private async restoreScene(): Promise<void> {
    if (this.sceneRestoring) return this.sceneRestoring
    const { steamSceneId, steamRoot, mediaPath, enabled } = this.config
    if (!enabled || this.config.mediaType !== 'image' || !this.liveScene.configured || !steamSceneId || !steamRoot || this.liveScene.descriptor
      || this.sceneRestoreAttempted || this.sceneSelection || this.bakeJob) return
    this.sceneRestoreAttempted = true
    const selection = new AbortController()
    this.sceneSelection = selection
    const restore = (async () => {
      try {
        const directory = resolveWorkshopDirectory(path.join(steamRoot, steamSceneId))
        if (!directory || resolveWorkshopDirectory(steamRoot) !== steamRoot || !isPathWithinRoot(steamRoot, directory)) return
        const entry = await inspectWorkshopEntry(directory, steamSceneId, selection.signal, validateWallpaperMediaPath)
        if (entry?.item.kind !== 'scene' || entry.mediaPath !== mediaPath) return
        const project = await resolveWorkshopSceneProject(directory, selection.signal)
        if (project && !selection.signal.aborted) {
          await this.liveScene.start(project.projectPath, selection.signal, this.savedSceneProperties(steamSceneId, project.data, directory))
        }
      } catch { /* Preserve the selected cover if the companion is unavailable. */ }
    })()
    this.sceneRestoring = restore
    try { await restore }
    finally {
      if (this.sceneRestoring === restore) this.sceneRestoring = undefined
      if (this.sceneSelection === selection) this.sceneSelection = undefined
    }
  }

  private savedSceneProperties(id: string, project: unknown, directory: string): ScenePropertyValues | undefined {
    const values = this.config.steamSceneProperties?.[id]
    return values && scenePropertiesForEngine(readScenePropertySchema(project), values, directory)
  }

  private sceneRecordingPath(id: string, hash: string): string {
    return path.join(this.bakeDirectory, `scene-${id}-${hash}.mp4`)
  }

  private readSceneRecording(id: string, hash: string): ValidatedWallpaperMedia | undefined {
    const file = validateWallpaperMediaPath(this.sceneRecordingPath(id, hash), this.bakeDirectory)
    if (file.ok && file.mediaType === 'video' && this.sceneRecordingId(file.realPath) === id) return file
  }

  private async currentSceneRecordingHash(id: string, project: unknown, directory: string, duration: number, signal: AbortSignal) {
    if (!fs.existsSync(this.bakeDirectory) || hasSymlinkInChain(this.bakeDirectory)) return
    const properties = this.savedSceneProperties(id, project, directory) ?? {}
    const fingerprint = await fingerprintWorkshopScene(directory, signal)
    if (fingerprint) return sceneRecordingHash(directory, fingerprint, project, properties, duration)
  }

  private async applyBakedScene(payload: Record<string, unknown>, signal = new AbortController().signal): Promise<Record<string, unknown>> {
    const state = this.getConfig()
    const conflict = rejectSettingsConflict(payload, state)
    if (conflict) return conflict
    const { steamSceneId: id, steamRoot, mediaPath, mediaType } = this.config
    if (!id || payload.id !== id || !steamRoot || this.sceneSelection || this.bakeJob) {
      return { ok: false, code: 'scene-recording-unavailable' }
    }
    const requestedHash = typeof payload.propsHash === 'string' ? payload.propsHash.trim().toLowerCase() : undefined
    if (['path', 'bakedPath', 'outputPath'].some(key => Object.hasOwn(payload, key))
      || payload.propsHash !== undefined && (!requestedHash || !SCENE_RECORDING_HASH.test(requestedHash))) {
      return { ok: false, code: 'invalid-scene-recording' }
    }
    const directory = resolveWorkshopDirectory(path.join(steamRoot, id))
    if (!directory || resolveWorkshopDirectory(steamRoot) !== steamRoot || !isPathWithinRoot(steamRoot, directory)) {
      return { ok: false, code: 'scene-unavailable' }
    }
    let entry: WallpaperWorkshopEntry | undefined
    let project: Awaited<ReturnType<typeof resolveWorkshopSceneProject>>
    try {
      [entry, project] = await Promise.all([
        inspectWorkshopEntry(directory, id, signal, validateWallpaperMediaPath),
        resolveWorkshopSceneProject(directory, signal),
      ])
    } catch (error) {
      if (!signal.aborted) throw error
      return { ok: false, cancelled: true, code: 'scene-recording-cancelled' }
    }
    if (!project || entry?.item.kind !== 'scene' || mediaType === 'image' && entry.mediaPath !== mediaPath) {
      return { ok: false, code: 'scene-unavailable' }
    }
    const hash = typeof requestedHash === 'string' ? requestedHash
      : await this.currentSceneRecordingHash(id, project.data, directory, sceneRecordingDuration(payload.durationSec), signal)
    if (signal.aborted) return { ok: false, cancelled: true, code: 'scene-recording-cancelled' }
    const stale = rejectSettingsConflict({ expectedRevision: state.revision }, this.getConfig())
    if (stale) return stale
    if (this.sceneSelection || this.bakeJob) return { ok: false, code: 'scene-recording-unavailable' }
    const recording = hash && this.readSceneRecording(id, hash)
    if (!recording) return { ok: false, code: 'scene-recording-unavailable' }
    return { ...this.activateLocalWallpaper(recording, payload.autoEnable !== false, readSettingsMutationId(payload), entry.item.title, id),
      baked: true, cached: true }
  }

  /** Keep the recorded video active until its Workshop scene starts successfully. */
  private async resumeScene(payload: Record<string, unknown>, signal?: AbortSignal): Promise<Record<string, unknown>> {
    const state = this.getConfig()
    const conflict = rejectSettingsConflict(payload, state)
    if (conflict) return conflict
    const { steamSceneId: id, steamRoot, mediaType } = this.config
    if (!id || id !== payload.id || mediaType !== 'video' || !this.liveScene.configured || this.sceneSelection) {
      return { ok: false, code: 'live-scene-unavailable' }
    }
    const directory = resolveWorkshopDirectory(path.join(steamRoot, id))
    if (!directory || resolveWorkshopDirectory(steamRoot) !== steamRoot || !isPathWithinRoot(steamRoot, directory)) {
      return { ok: false, code: 'scene-unavailable' }
    }
    const selection = new AbortController()
    this.sceneSelection = selection
    const lifetime = signal ? AbortSignal.any([selection.signal, signal]) : selection.signal
    const interruption = () => lifetime.aborted ? { ok: false, cancelled: true, code: 'scene-switch-cancelled' }
      : rejectSettingsConflict({ expectedRevision: state.revision }, this.getConfig())
    let started = false
    let committed = false
    try {
      const entry = await inspectWorkshopEntry(directory, id, lifetime, validateWallpaperMediaPath)
      const project = await resolveWorkshopSceneProject(directory, lifetime)
      const stale = interruption()
      if (stale) return stale
      if (!project || entry?.item.kind !== 'scene') return { ok: false, code: 'scene-unavailable' }
      const cover = validateWallpaperMediaPath(entry.mediaPath, directory)
      if (!cover.ok || cover.mediaType !== 'image') return { ok: false, code: 'scene-unavailable' }
      started = true
      const ready = await this.liveScene.start(project.projectPath, lifetime, this.savedSceneProperties(id, project.data, directory))
      const superseded = interruption()
      if (superseded) return superseded
      if (!ready) return { ok: false, code: 'live-scene-start-failed' }
      const result = this.activateLocalWallpaper(cover, true, readSettingsMutationId(payload), entry.item.title, id, true)
      this.sceneRestoreAttempted = true
      committed = true
      return result
    } catch (error) {
      const stale = interruption()
      if (stale) return stale
      throw error
    } finally {
      if (this.sceneSelection === selection) {
        this.sceneSelection = undefined
        if (started && !committed) this.liveScene.stop()
      }
    }
  }

  private async handleSceneProperties(action: string, payload: Record<string, unknown>, signal = new AbortController().signal) {
    const { steamRoot, steamSceneId, mediaPath } = this.config
    if (this.sceneSelection) return { ok: false, code: 'scene-switching' }
    if (!steamRoot || !steamSceneId || payload.id !== steamSceneId) {
      return { ok: false, code: 'scene-not-selected' }
    }
    const directory = resolveWorkshopDirectory(path.join(steamRoot, steamSceneId))
    if (!directory || resolveWorkshopDirectory(steamRoot) !== steamRoot || !isPathWithinRoot(steamRoot, directory)) {
      return { ok: false, code: 'scene-unavailable' }
    }
    const project = await resolveWorkshopSceneProject(directory, signal)
    if (!project || signal.aborted || this.sceneSelection || this.config.steamSceneId !== steamSceneId
      || this.config.steamRoot !== steamRoot || this.config.mediaPath !== mediaPath) return { ok: false, code: 'scene-unavailable' }
    const lang = typeof payload.lang === 'string' ? payload.lang.slice(0, 12) : undefined
    const properties = readScenePropertySchema(project.data, lang)
    const saved = this.config.steamSceneProperties?.[steamSceneId]
    const nativePath = this.liveScene.nativePreferencesPath
    const sourceFile = typeof project.data.file === 'string' ? project.data.file : ''
    const native = nativePath && readNativeSceneOverrides(nativePath, steamSceneId, directory, sourceFile,
      properties.filter(property => !SCENE_ASSET_TYPES.has(property.type)))
    const bakeAvailable = this.config.mediaType === 'image' && (this.liveScene.canBake || this.liveScene.canRender)
    if (action === 'get-scene-properties') {
      const revision = getSettingsRevision(this.config)
      const hash = this.config.mediaType === 'image'
        ? await this.currentSceneRecordingHash(steamSceneId, project.data, directory, DEFAULT_SCENE_RECORDING_DURATION, signal)
        : undefined
      if (signal.aborted || this.sceneSelection || revision !== getSettingsRevision(this.config)) {
        return { ok: false, code: 'scene-unavailable' }
      }
      return { ok: true, properties, values: normalizePropertyValues(properties, saved),
        revision, bakeAvailable, cachedRecording: Boolean(hash && this.readSceneRecording(steamSceneId, hash)),
        liveAvailable: this.config.mediaType === 'video' && this.liveScene.configured, nativeOverrides: Boolean(native) }
    }
    if (this.bakeJob) return { ok: false, code: 'scene-bake-in-progress' }
    const conflict = rejectSettingsConflict(payload, this.getConfig())
    if (conflict) return conflict
    const resetting = action === 'reset-scene-properties'
    if (action === 'import-scene-properties' && !native) return { ok: false, code: 'native-scene-properties-unavailable' }
    const incoming = resetting ? {} : action === 'import-scene-properties' ? native : payload.values
    if (!incoming || typeof incoming !== 'object' || Array.isArray(incoming)) return { ok: false, code: 'invalid-scene-properties' }
    const patch = Object.fromEntries(Object.entries(incoming).filter(([, value]) => typeof value !== 'string' || value.length <= 512))
    if (properties.some(property => SCENE_ASSET_TYPES.has(property.type) && Object.hasOwn(patch, property.key)
      && resolveSceneAsset(directory, property, patch[property.key]) === undefined)) {
      return { ok: false, code: 'invalid-scene-asset' }
    }
    const values = normalizePropertyValues(properties, resetting ? {} : { ...saved, ...patch })
    const byItem = { ...(this.config.steamSceneProperties ?? {}) }
    delete byItem[steamSceneId]
    const next = { ...this.config, steamSceneProperties: readScenePropertyMap(resetting
      ? byItem : { [steamSceneId]: values, ...byItem }) }
    this.saveConfig(next, readSettingsMutationId(payload))
    const revision = getSettingsRevision(this.config)
    const applied = this.config.mediaType === 'image'
      && await this.liveScene.applyProperties(scenePropertiesForEngine(properties, values, directory))
    const recordingHash = this.config.mediaType === 'image' && revision === getSettingsRevision(this.config)
      ? await this.currentSceneRecordingHash(steamSceneId, project.data, directory, DEFAULT_SCENE_RECORDING_DURATION, signal)
      : undefined
    const cachedRecording = revision === getSettingsRevision(this.config) && !signal.aborted
      && Boolean(recordingHash && this.readSceneRecording(steamSceneId, recordingHash))
    return { ok: true, properties, values, revision, applied, bakeAvailable, cachedRecording,
      liveAvailable: this.config.mediaType === 'video' && this.liveScene.configured, nativeOverrides: Boolean(native) }
  }

  private async bakeScene(payload: Record<string, unknown>, signal = new AbortController().signal): Promise<Record<string, unknown>> {
    const { steamSceneId: selected, steamRoot, mediaPath } = this.config
    const scene = this.liveScene.descriptor
    const conflict = rejectSettingsConflict(payload, this.getConfig())
    if (conflict) return conflict
    if (!selected || payload.id !== selected || this.config.mediaType !== 'image'
      || this.sceneSelection || this.bakeJob || !this.liveScene.canBake && !this.liveScene.canRender) {
      return { ok: false, code: 'scene-bake-unavailable' }
    }
    const duration = sceneRecordingDuration(payload.durationSec)
    const revision = getSettingsRevision(this.config)
    const directory = this.bakeDirectory
    const itemDir = resolveWorkshopDirectory(path.join(steamRoot, selected))
    if (!itemDir || resolveWorkshopDirectory(steamRoot) !== steamRoot || !isPathWithinRoot(steamRoot, itemDir)) {
      return { ok: false, code: 'scene-unavailable' }
    }
    const output = path.join(directory, 'scene-' + selected + '-' + randomUUID() + '.mp4')
    const fallbackOutput = path.join(directory, 'scene-' + selected + '-' + randomUUID() + '.mp4')
    const bridgePid = this.liveScene.bridgePid
    const partial = bridgePid ? output.replace(/\.mp4$/, '.part.' + bridgePid + '.mp4') : undefined
    let published: string | undefined
    let committed: string | undefined
    const job = { scene: selected, progress: 0, cancel: new AbortController() }
    this.bakeJob = job
    const lifetime = AbortSignal.any([signal, job.cancel.signal])
    const interrupted = () => {
      if (lifetime.aborted) return { ok: false, cancelled: true, code: 'scene-bake-cancelled' }
      const active = this.liveScene.descriptor
      if (active && active !== scene || revision !== getSettingsRevision(this.config)) {
        return { ...this.getConfig(), ok: false, code: 'settings-conflict' }
      }
    }
    try {
      const selection = await inspectWorkshopEntry(itemDir, selected, lifetime, validateWallpaperMediaPath)
      const project = await resolveWorkshopSceneProject(itemDir, lifetime)
      const fingerprint = await fingerprintWorkshopScene(itemDir, lifetime)
      const stale = interrupted()
      if (stale) return stale
      if (!project || selection?.item.kind !== 'scene' || selection.mediaPath !== mediaPath) {
        return { ok: false, code: 'scene-unavailable' }
      }
      const properties = this.savedSceneProperties(selected, project.data, itemDir) ?? {}
      const hash = fingerprint && sceneRecordingHash(itemDir, fingerprint, project.data, properties, duration)
      const cached = hash ? this.sceneRecordingPath(selected, hash) : undefined
      const title = selection.item.title
      if (hash && payload.force !== true) {
        const available = this.readSceneRecording(selected, hash)
        if (available) {
          return { ...this.activateLocalWallpaper(available, true, readSettingsMutationId(payload), title, selected), baked: true, cached: true }
        }
      }
      if (hasSymlinkInChain(directory)) return { ok: false, code: 'scene-bake-path' }
      fs.mkdirSync(directory, { recursive: true, mode: 0o700 })
      if (canonicalRealpathSync(directory) !== directory || hasSymlinkInChain(directory)) {
        return { ok: false, code: 'scene-bake-path' }
      }
      const onProgress = (progress: number) => { job.progress = Math.max(job.progress, progress) }
      let recording = output
      let recorded = this.liveScene.canBake && await this.liveScene.bake(recording, duration, lifetime, onProgress)
      const stopped = interrupted()
      if (stopped) return stopped
      if (!recorded && this.liveScene.canRender) {
        recording = fallbackOutput
        recorded = await this.liveScene.render(project.projectPath, recording, duration, properties, lifetime, onProgress)
        const cancelled = interrupted()
        if (cancelled) return cancelled
      }
      if (!recorded) return { ok: false, code: 'scene-bake-failed' }
      if (fingerprint) {
        const unchanged = await fingerprintWorkshopScene(itemDir, lifetime) === fingerprint
        const superseded = interrupted()
        if (superseded) return superseded
        if (!unchanged) return { ok: false, code: 'scene-bake-source-changed' }
      }
      let checked = validateWallpaperMediaPath(recording, directory)
      if (!checked.ok || checked.mediaType !== 'video') return { ok: false, code: 'scene-bake-output-invalid' }
      if (cached && payload.force !== true && !fs.existsSync(cached)) {
        // Publish the complete validated file before committing the new setting.
        fs.renameSync(recording, cached)
        published = cached
        checked = validateWallpaperMediaPath(cached, directory)
        if (!checked.ok || checked.mediaType !== 'video') return { ok: false, code: 'scene-bake-output-invalid' }
      }
      const state = this.activateLocalWallpaper(checked, true, readSettingsMutationId(payload), title, selected)
      committed = checked.realPath
      return { ...state, baked: true }
    } catch (error) {
      const stopped = interrupted()
      if (stopped) return stopped
      throw error
    } finally {
      if (this.bakeJob === job) this.bakeJob = undefined
      if (!hasSymlinkInChain(directory)) {
        for (const file of [output, fallbackOutput, partial, published]) {
          if (!file || file === committed) continue
          for (let attempt = 0; attempt < 10; attempt++) {
            try { await fs.promises.unlink(file); break }
            catch (error) {
              const code = (error as NodeJS.ErrnoException).code
              if (code !== 'EBUSY' && code !== 'EPERM') break
              await delay(100)
            }
          }
        }
      }
    }
  }

  dispose(): void { this.stopScene(); this.steamScan?.abort(); this.picker?.abort() }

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
        return this.selectSteam(payload, signal)
      case 'live-scene-viewer':
        return { ok: this.liveScene.control(payload.sceneId, payload.viewerId, payload.fps) }
      case 'restore-live-scene':
        await this.restoreScene()
        return this.getConfig()
      case 'get-scene-properties':
      case 'set-scene-properties':
      case 'reset-scene-properties':
      case 'import-scene-properties':
        return await this.handleSceneProperties(action, payload, signal)
      case 'bake-scene':
        return await this.bakeScene(payload, signal)
      case 'apply-baked-scene':
        return await this.applyBakedScene(payload, signal)
      case 'switch-scene-mode':
        if (payload.mode === 'live-wgc') return this.resumeScene(payload, signal)
        if (payload.mode === 'baked-loop') return this.bakeScene(payload, signal)
        return { ok: false, code: 'invalid-scene-mode' }
      case 'bake-scene-status':
        return { ok: true, active: Boolean(this.bakeJob && payload.id === this.bakeJob.scene),
          progress: this.bakeJob && payload.id === this.bakeJob.scene ? this.bakeJob.progress : 0 }
      case 'cancel-scene-bake':
        if (!this.bakeJob || payload.id !== this.bakeJob.scene) return { ok: false, code: 'scene-bake-unavailable' }
        this.bakeJob.cancel.abort()
        return { ok: true }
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
