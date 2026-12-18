import { prismConfigPath } from './private-config-paths.ts'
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
import { getSettingsRevision, readSettingsMutationId, rejectSettingsConflict } from './settings-revision.ts'
import { normalizeWallpaperOptics, WALLPAPER_OPTICS_DEFAULTS, type WallpaperOptics } from '../shared/wallpaper-optics.ts'
import {
  computeWallpaperMediaKey,
  hasWallpaperRecipeEdits,
  isWallpaperRecipeCustomized,
  isWallpaperRecipeKey,
  MAX_WALLPAPER_EXPOSURE,
  normalizeWallpaperFraming,
  normalizeWallpaperLegacyFraming,
  normalizeWallpaperPresetAppearance,
  normalizeWallpaperRecipeValues,
  projectWallpaperRecipeEdits,
  resolveWallpaperResetField,
  sanitizeMediaRecipesMap,
  sanitizeWallpaperMediaPresets,
  WALLPAPER_FIELD_DEFAULTS,
  WALLPAPER_PRESET_OPTICS,
  WALLPAPER_RECIPE_DEFAULTS,
  WALLPAPER_SMART_PRESET,
  type WallpaperMediaPresets,
  type WallpaperMediaRecipes,
  type WallpaperLegacyFraming,
  type WallpaperRecipeValues,
} from '../shared/wallpaper-recipes.ts'
import {
  AtomicWriteConflictError,
  atomicWriteFileExclusiveSync,
  canonicalRealpathSync,
  hasBlockedUncOrDevicePath,
  hasBlockedWinSegment,
  hasSymlinkInChain,
  isAtomicWriteConflictError,
  isPathWithinRoot,
  isSensitivePath,
  sendPrismJson,
} from './path-guard.ts'
import {
  detectWallpaperWorkshopCandidates, fingerprintWorkshopScene, inspectWorkshopEntry, isDefaultSteamWorkshopPath,
  readSavedWorkshopSceneCover, resolveWorkshopChild, resolveWorkshopDirectory,
  resolveWorkshopSceneProject, scanWallpaperWorkshopDetailed, type WallpaperWorkshopEntry,
} from './wallpaper-workshop.ts'
import { WallpaperLiveSceneHost } from './wallpaper-live-scene.ts'
import { readNativeSceneOverrides } from './wallpaper-scene-overrides.ts'
import {
  buildWeApplyPropertiesPayload, normalizePropertyValues, parseWeProjectProperties, type ScenePropertyValues,
  type SceneProperty,
} from '../shared/wallpaper-scene-properties.mjs'
import {
  cloneWallpaperWorkshopStats, createEmptyWallpaperWorkshopStats, readWallpaperWorkshopFilter, STEAM_WORKSHOP_ID,
  workshopDeclaredType, type WallpaperWorkshopFilter, type WallpaperWorkshopScanStats,
} from '../shared/wallpaper-workshop.ts'
import {
  canonicalWallpaperFavorite, projectUpstreamArtworkMapPatch, projectUpstreamLocalArtworkMaps,
  projectUpstreamWallpaperConfig, projectUpstreamWallpaperPatch, projectWorkshopArtworkMaps,
  normalizeLegacyLightSlot, normalizeLegacyWallpaperTheme, readLegacyLightSlotPatch, readWallpaperConfigText,
  serializeWallpaperConfig, upstreamLocalArtworkId, workshopArtworkAliases, legacyWorkshopArtwork,
  type LegacyLightSlot, type WorkshopArtworkIdentity,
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
  steamArtworkId?: string
}

/** Portable wallpaper gallery state. Workshop scan results are kept in memory. */
export interface WallpaperLibrary {
  recent: WallpaperRecentEntry[]
  favorites: string[]
}

/** Persisted Wallpaper Studio Beta configuration shape. */
export interface WallpaperConfig extends WallpaperOptics, WallpaperLegacyFraming {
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
  steamFilter: WallpaperWorkshopFilter
  steamArtworkId?: string
  steamSceneId?: string
  steamScenePreferBaked?: true
  steamSceneProperties?: Record<string, ScenePropertyValues>
  legacyLightSlot?: LegacyLightSlot
  oklchTintStrength?: number
  galleryCurtain?: boolean
  focusSink?: boolean
  syncLightDarkSlot?: boolean
  preWallpaperTheme?: ReturnType<typeof normalizeLegacyWallpaperTheme>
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
  steamFilter: 'all',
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

/** The stored item ID can only describe media inside its currently authorized item directory. */
function workshopArtworkIdForPath(id: unknown, root: string, mediaPath: string): string | undefined {
  if (!root || !mediaPath || typeof id !== 'string' || !STEAM_WORKSHOP_ID.test(id)) return
  if (isPathWithinRoot(path.join(root, id), mediaPath)) return id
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
      const steamArtworkId = typeof item.steamArtworkId === 'string' && STEAM_WORKSHOP_ID.test(item.steamArtworkId)
        ? item.steamArtworkId : undefined
      recent.push({ id, path: rawPath, kind: item.kind === 'video' || item.kind === 'image' ? item.kind : spec.mediaType, name, addedAt,
        ...(steamArtworkId ? { steamArtworkId } : {}) })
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
  name = path.basename(checked.realPath), steamArtworkId?: string,
): WallpaperLibrary {
  const entry: WallpaperRecentEntry = {
    id: makeRecentWallpaperId(checked.realPath),
    path: checked.realPath,
    kind: checked.mediaType,
    name: name.slice(0, 120),
    addedAt: Date.now(),
    ...(steamArtworkId ? { steamArtworkId } : {}),
  }
  const normalizedPath = wallpaperPathKey(checked.realPath)
  const filtered = library.recent.filter(item => item.id !== entry.id && wallpaperPathKey(item.path) !== normalizedPath)
  const previous = library.recent.find(item => wallpaperPathKey(item.path) === normalizedPath)
  const favorites = previous && previous.id !== entry.id
    ? [...new Set(library.favorites.map(key => key === `recent:${previous.id}` ? `recent:${entry.id}` : key))]
    : [...library.favorites]
  return { recent: [entry, ...filtered].slice(0, MAX_RECENT_WALLPAPERS), favorites }
}

function lightArtworkKey(light: LegacyLightSlot): string {
  const { kind, steamId, builtinId, path } = light.source
  return kind === 'steam' ? (steamId ? `steam:${steamId}` : '')
    : computeWallpaperMediaKey({ source: kind, builtinId, mediaPath: path })
}

// beta.10 media-recipe-store.mjs preserves fields named in a slot patch.
function applyLegacyLightRecipe(light: LegacyLightSlot, recipe: WallpaperRecipeValues, patch?: Record<string, unknown>): LegacyLightSlot {
  const current = normalizeWallpaperRecipeValues(light)
  const applied = { ...recipe }
  if (patch) {
    const advanced = patch.advanced && typeof patch.advanced === 'object' ? patch.advanced : {}
    if (Object.hasOwn(patch, 'stage')) applied.stage = current.stage
    if (Object.hasOwn(patch, 'directorMood') || Object.hasOwn(patch, 'mood')) applied.directorMood = current.directorMood
    if (Object.hasOwn(patch, 'exposure')) applied.opacity = current.opacity
    if (Object.hasOwn(patch, 'blurPx')) applied.blurPx = current.blurPx
    for (const field of ['depthSandwich', 'focalMode', 'selectedSwatchIndex'] as const) {
      if (Object.hasOwn(advanced, field)) Object.assign(applied, { [field]: current[field] })
    }
  }
  return normalizeLegacyLightSlot({
    stage: applied.stage, directorMood: applied.directorMood, exposure: applied.opacity, blurPx: applied.blurPx,
    advanced: { focalMode: applied.focalMode, depthSandwich: applied.depthSandwich, selectedSwatchIndex: applied.selectedSwatchIndex },
  }, light)
}

function resetLegacyLightArtwork(light: LegacyLightSlot, values: unknown, patch?: Record<string, unknown>): LegacyLightSlot {
  const recipe = normalizeWallpaperRecipeValues(values, {
    ...normalizeWallpaperRecipeValues(light), directorMood: 'auto', blurPx: 0,
    depthSandwich: 'auto', focalMode: 'auto', selectedSwatchIndex: 0,
  })
  return applyLegacyLightRecipe(light, recipe, patch)
}

function applyLegacyLightPreset(light: LegacyLightSlot, preset: Partial<WallpaperMediaPresets[string]>, patch: Record<string, unknown>) {
  const { opacity, ...appearance } = normalizeWallpaperPresetAppearance(preset)
  Object.assign(appearance, normalizeWallpaperLegacyFraming(preset))
  const values: Record<string, unknown> = { ...appearance, exposure: opacity }
  for (const field of Object.keys(values)) {
    if (Object.hasOwn(patch, field) || field === 'directorMood' && Object.hasOwn(patch, 'mood')) {
      delete values[field]
    }
  }
  return normalizeLegacyLightSlot(values, light)
}

function touchWallpaperPreset(presets: WallpaperMediaPresets, key: string, updatedAt: number): WallpaperMediaPresets {
  const preset = presets[key]
  return preset ? sanitizeWallpaperMediaPresets({ [key]: { ...preset, updatedAt } }, presets) : presets
}

function importInactiveArtwork(
  config: WallpaperConfig, light: LegacyLightSlot, libraryInput: unknown,
  patch?: Record<string, unknown>, reset?: { key: string; values: unknown },
): WallpaperConfig {
  const source = light.source
  const checked = source.kind === 'local' ? validateWallpaperMediaPath(source.path) : undefined
  const key = checked?.ok ? computeWallpaperMediaKey({ source: 'local', mediaPath: checked.realPath })
    : checked ? '' : lightArtworkKey(light)
  const maps = checked?.ok ? projectUpstreamLocalArtworkMaps({
    library: libraryInput, mediaRecipes: config.mediaRecipes, mediaPresets: config.mediaPresets,
  }, checked.realPath) : undefined
  const recipes = maps ? sanitizeMediaRecipesMap(maps.mediaRecipes) : config.mediaRecipes
  let presets = maps ? sanitizeWallpaperMediaPresets(maps.mediaPresets) : config.mediaPresets
  const currentRecipe = Object.hasOwn(recipes, key) ? recipes[key] : undefined
  const currentPreset = Object.hasOwn(presets, key) ? presets[key] : undefined
  if (patch) {
    const previous = config.legacyLightSlot ?? normalizeLegacyLightSlot({})
    const previousKey = previous.source.kind === 'local' && previous.source.path
      ? computeWallpaperMediaKey({ source: 'local', mediaPath: path.normalize(previous.source.path) }) : lightArtworkKey(previous)
    const changed = key !== '' && (key !== previousKey || source.mediaType !== previous.source.mediaType)
    if (changed) {
      const restored = currentRecipe?.customized ? currentRecipe : { ...normalizeWallpaperRecipeValues(light), blurPx: 0 }
      light = applyLegacyLightRecipe(light, restored, patch)
    }
    if (reset && (config.syncLightDarkSlot || reset.key === key)) light = resetLegacyLightArtwork(light, reset.values, patch)
    if (changed && reset?.key !== key) {
      if (currentPreset) {
        light = applyLegacyLightPreset(light, currentPreset, patch)
        presets = touchWallpaperPreset(presets, key, Date.now())
      } else if (!currentRecipe?.customized) {
        light = applyLegacyLightPreset(light, { opacity: 0.3, blurPx: 0, stage: 'melt', directorMood: 'auto',
          fit: 'cover', scale: 1, sat: 1, focalX: 0.5, focalY: 0.42 }, patch)
      }
    }
    if (checked?.ok) light = { ...light, source: { ...source, path: checked.realPath } }
    config = { ...config, legacyLightSlot: light, mediaRecipes: recipes, mediaPresets: presets }
  }
  if (!isWallpaperRecipeKey(key) || key === computeWallpaperMediaKey(config)) return config
  const recipe = normalizeWallpaperRecipeValues(light)
  const preset = typeof patch?.preset === 'string' ? patch.preset.trim() : ''
  const presetApplied = preset === 'focus' || preset === 'balanced' || preset === 'airy'
  const updatedAt = patch ? Date.now() : 0
  const recipeDelta = projectWallpaperRecipeEdits({
    stage: typeof patch?.stage === 'string' ? patch.stage.trim().toLowerCase() : undefined,
    directorMood: patch?.directorMood ?? patch?.mood,
    exposure: presetApplied && !Object.hasOwn(patch ?? {}, 'exposure') ? light.exposure : patch?.exposure,
    blurPx: presetApplied && !Object.hasOwn(patch ?? {}, 'blurPx') ? light.blurPx : patch?.blurPx,
    advanced: patch?.advanced,
  })
  const writeRecipe = patch ? Object.keys(recipeDelta).length > 0 : !currentRecipe
  const mediaRecipes = !writeRecipe ? recipes : sanitizeMediaRecipesMap({
    [key]: { ...(currentRecipe ? recipeDelta : recipe), customized: true, updatedAt },
  }, recipes)
  const framing = patch ? {
    ...(Object.hasOwn(patch, 'fit') ? { fit: light.fit } : {}),
    ...(typeof patch.dimOverlay === 'number' && Number.isFinite(patch.dimOverlay) ? { dimOverlay: light.dimOverlay } : {}),
    ...Object.fromEntries(WALLPAPER_PRESET_OPTICS.filter(field => currentPreset && Object.hasOwn(currentPreset, field)
      && Object.hasOwn(recipeDelta, field)).map(field => [field, recipe[field]])),
  } : currentPreset ? {} : normalizeWallpaperFraming(light)
  for (const field of ['scale', 'sat', 'focalX', 'focalY'] as const) {
    if (patch && Object.hasOwn(patch, field)) Object.assign(framing, { [field]: light[field] })
  }
  const mediaPresets = !Object.keys(framing).length ? presets
    : sanitizeWallpaperMediaPresets({ [key]: { ...framing, updatedAt } }, presets)
  let library = config.library
  if (checked?.ok && library.recent.length < MAX_RECENT_WALLPAPERS
    && !library.recent.some(item => wallpaperPathKey(item.path) === wallpaperPathKey(checked.realPath))) {
    const [item] = addRecentWallpaper(library, checked).recent
    const legacyFavorite = `recent:${upstreamLocalArtworkId(source.path)}`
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
const WALLPAPER_MEDIA_CSP = "default-src 'none'; sandbox"
const WALLPAPER_MEDIA_REVALIDATE_CACHE = 'private, max-age=0, must-revalidate'
const WALLPAPER_PREVIEW_CACHE = 'private, max-age=300'

function closeWallpaperFile(fd: number): void {
  try { fs.closeSync(fd) } catch {}
}

type WallpaperByteRange = { start: number; end: number; length: number }

function parseWallpaperSingleByteRange(rangeHeader: string | undefined, fileSize: number): WallpaperByteRange | 'invalid' | null {
  if (typeof rangeHeader !== 'string' || rangeHeader.trim() === '') return null
  if (!Number.isSafeInteger(fileSize) || fileSize <= 0) return 'invalid'
  const match = /^bytes=(\d*)-(\d*)$/i.exec(rangeHeader.trim())
  if (match === null) return 'invalid'
  const rawStart = match[1] ?? ''
  const rawEnd = match[2] ?? ''
  if (rawStart === '' && rawEnd === '') return 'invalid'

  let start: number
  let end: number
  if (rawStart === '') {
    const suffix = Number(rawEnd)
    if (!Number.isSafeInteger(suffix) || suffix <= 0) return 'invalid'
    start = Math.max(0, fileSize - suffix)
    end = fileSize - 1
  } else {
    start = Number(rawStart)
    end = rawEnd === '' ? fileSize - 1 : Number(rawEnd)
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end)) return 'invalid'
    if (start < 0 || start >= fileSize || end < start) return 'invalid'
    if (end >= fileSize) end = fileSize - 1
  }
  return { start, end, length: end - start + 1 }
}

function wallpaperMediaEtag(media: Pick<OpenWallpaperMedia, 'size' | 'mtimeMs'>): string {
  return `"${media.size.toString(16)}-${Math.floor(media.mtimeMs).toString(16)}"`
}

function matchesIfNoneMatch(header: string | string[] | undefined, etag: string): boolean {
  if (header === undefined) return false
  const value = Array.isArray(header) ? header.join(',') : header
  return value.split(',').some((part) => {
    const candidate = part.trim()
    return candidate === '*' || candidate === etag || candidate === `W/${etag}`
  })
}

function sendWallpaperMediaMethodNotAllowed(res: ServerResponse): void {
  sendPrismJson(res, 405, { ok: false, error: 'Method not allowed' }, {
    Allow: 'GET, HEAD',
    'Accept-Ranges': 'bytes',
    'Content-Security-Policy': WALLPAPER_MEDIA_CSP,
  })
}

function isBlockedWallpaperPath(value: string): boolean {
  return hasBlockedWinSegment(value) || hasRedlineSegment(value)
    || isSensitivePath(value, { allowHarnessMedia: true, allowProgramFiles: isDefaultSteamWorkshopPath(value) })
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

type BakedCacheRootResult =
  | { ok: true; realCacheDir: string }
  | { ok: false; code: string; error: string }

type BakedSceneVideoMetadata = ValidatedWallpaperMedia & {
  isBakedSceneVideo: true
  renderedCacheDir: string
  expectedRootDir: string
}

type OpenBakedSceneVideo = BakedSceneVideoMetadata & { fd: number }

type WallpaperMediaScope = {
  bakeDirectory?: string
  steamRoot?: string
}

function resolveValidatedBakedCacheRoot(rawDir: unknown): BakedCacheRootResult {
  if (typeof rawDir !== 'string') {
    return { ok: false, code: 'invalid-cache-dir', error: 'Baked scene cache directory must be a non-empty string' }
  }
  const trimmed = rawDir.trim()
  if (!trimmed || trimmed.length > 4096 || /[\x00-\x1f\x7f]/.test(trimmed)
    || /^[a-zA-Z][a-zA-Z0-9+.-]+:/.test(trimmed)) {
    return { ok: false, code: 'invalid-cache-dir', error: 'Baked scene cache directory path is invalid' }
  }
  if (hasBlockedUncOrDevicePath(trimmed)) {
    return { ok: false, code: 'blocked-unc-or-device', error: 'UNC and NT device paths are not allowed' }
  }
  const resolved = path.resolve(trimmed)
  if (hasBlockedUncOrDevicePath(resolved) || hasBlockedWinSegment(resolved) || isBlockedWallpaperPath(resolved)) {
    return { ok: false, code: 'blocked-sensitive-path', error: 'Baked scene cache directory is in a blocked location' }
  }
  let dirStat: fs.Stats
  try {
    dirStat = fs.lstatSync(resolved)
  } catch (error) {
    const code = (error as NodeJS.ErrnoException | undefined)?.code === 'ENOENT' ? 'dir-not-found' : 'dir-unreadable'
    return { ok: false, code, error: `Baked scene cache directory not accessible: ${code}` }
  }
  if (dirStat.isSymbolicLink() || !dirStat.isDirectory()) {
    return {
      ok: false,
      code: dirStat.isSymbolicLink() ? 'symlink-not-allowed' : 'not-a-directory',
      error: 'Baked scene cache directory must be a non-symlink directory',
    }
  }
  let realCacheDir: string
  try {
    realCacheDir = canonicalRealpathSync(resolved)
  } catch {
    return { ok: false, code: 'dir-unreadable', error: 'Failed to resolve canonical baked scene cache directory' }
  }
  if (hasBlockedUncOrDevicePath(realCacheDir) || hasBlockedWinSegment(realCacheDir) || isBlockedWallpaperPath(realCacheDir)) {
    return { ok: false, code: 'blocked-sensitive-path', error: 'Resolved baked scene cache directory is in a blocked location' }
  }
  return { ok: true, realCacheDir }
}

/**
 * Validate and open a baked scene recording through one descriptor. Mirrors
 * beta.10 media-stream.mjs `validateBakedSceneVideoPath`: strict `.mp4`,
 * non-symlink cache root, canonical containment, byte cap, and MP4 magic.
 */
function openBakedSceneVideo(rawPath: string, renderedCacheDir: string): OpenBakedSceneVideo | Extract<WallpaperPathValidationResult, { ok: false }> {
  const rootCheck = resolveValidatedBakedCacheRoot(renderedCacheDir)
  if (!rootCheck.ok) return rootCheck
  const realCacheDir = rootCheck.realCacheDir
  if (typeof rawPath !== 'string') {
    return { ok: false, code: 'invalid-path', error: 'Baked scene video path must be a non-empty string' }
  }
  const trimmed = rawPath.trim()
  if (!trimmed || trimmed.length > 4096 || /[\x00-\x1f\x7f]/.test(trimmed)) {
    return { ok: false, code: 'invalid-path', error: 'Baked scene video path is empty or contains control characters' }
  }
  if (/^[a-zA-Z][a-zA-Z0-9+.-]+:/.test(trimmed)) {
    return { ok: false, code: 'invalid-scheme', error: 'Only local file paths are allowed' }
  }
  if (hasBlockedUncOrDevicePath(trimmed)) {
    return { ok: false, code: 'blocked-unc-or-device', error: 'UNC and NT device paths are not allowed' }
  }
  if (path.extname(trimmed).toLowerCase() !== '.mp4') {
    return { ok: false, code: 'unsupported-extension', error: 'Baked scene video must use .mp4 extension' }
  }
  const resolved = path.resolve(trimmed)
  if (hasBlockedUncOrDevicePath(resolved)) {
    return { ok: false, code: 'blocked-unc-or-device', error: 'UNC and NT device paths are not allowed' }
  }
  if (hasBlockedWinSegment(resolved) || isBlockedWallpaperPath(resolved)) {
    return { ok: false, code: 'blocked-sensitive-path', error: 'Baked scene video path is in a blocked location' }
  }
  if (!isPathWithinRoot(realCacheDir, resolved)) {
    return { ok: false, code: 'path-outside-root', error: 'Baked scene video must be strictly inside renderedCacheDir' }
  }
  if (hasSymlinkInChain(resolved, realCacheDir)) {
    return { ok: false, code: 'symlink-not-allowed', error: 'Symbolic links are not allowed for baked scene videos' }
  }

  let lstat: fs.Stats
  let realPath: string
  try {
    lstat = fs.lstatSync(resolved)
    if (lstat.isSymbolicLink()) {
      return { ok: false, code: 'symlink-not-allowed', error: 'Symbolic link baked scene video is not allowed' }
    }
    if (!lstat.isFile()) {
      return { ok: false, code: 'not-a-regular-file', error: 'Baked scene video must be a regular file' }
    }
    realPath = canonicalRealpathSync(resolved)
  } catch (error) {
    const code = (error as NodeJS.ErrnoException | undefined)?.code === 'ENOENT' ? 'file-not-found' : 'file-unreadable'
    return { ok: false, code, error: `Baked scene video not accessible: ${code}` }
  }
  if (
    hasBlockedUncOrDevicePath(realPath)
    || hasBlockedWinSegment(realPath)
    || isBlockedWallpaperPath(realPath)
    || !isPathWithinRoot(realCacheDir, realPath)
    || hasSymlinkInChain(realPath, realCacheDir)
  ) {
    return { ok: false, code: 'path-outside-root', error: 'Canonical baked scene video escapes renderedCacheDir' }
  }
  if (path.extname(realPath).toLowerCase() !== '.mp4') {
    return { ok: false, code: 'unsupported-extension', error: 'Canonical baked scene video must be .mp4' }
  }

  let fd: number | null = null
  try {
    const openFlags = process.platform !== 'win32' && typeof fs.constants.O_NOFOLLOW === 'number'
      ? fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW
      : 'r'
    fd = fs.openSync(realPath, openFlags)
    const stat = fs.fstatSync(fd)
    if (!stat.isFile() || (lstat.ino && stat.ino && (lstat.ino !== stat.ino || lstat.dev !== stat.dev))) {
      return { ok: false, code: 'file-unreadable', error: 'Baked scene video changed during verification' }
    }
    if (stat.size <= 0) return { ok: false, code: 'empty-file', error: 'Baked scene video is empty' }
    if (stat.size > MAX_VIDEO_FILE_BYTES) {
      return { ok: false, code: 'file-too-large', error: `Baked scene video exceeds max allowed size (${String(MAX_VIDEO_FILE_BYTES)} bytes)` }
    }
    const header = Buffer.alloc(64)
    const bytesRead = fs.readSync(fd, header, 0, header.length, 0)
    if (!verifyMediaMagicBytes('.mp4', header, bytesRead)) {
      return { ok: false, code: 'invalid-magic-bytes', error: 'Baked scene video signature does not match MP4 format' }
    }
    const opened: OpenBakedSceneVideo = {
      ok: true,
      realPath,
      ext: '.mp4',
      mediaType: 'video',
      mimeType: 'video/mp4',
      size: stat.size,
      mtimeMs: stat.mtimeMs,
      isBakedSceneVideo: true,
      renderedCacheDir: realCacheDir,
      expectedRootDir: realCacheDir,
      fd,
    }
    fd = null
    return opened
  } catch {
    return { ok: false, code: 'file-unreadable', error: 'Failed to read baked scene video' }
  } finally {
    if (fd !== null) closeWallpaperFile(fd)
  }
}

/** Validate one baked scene recording without retaining the verified descriptor. */
export function validateBakedSceneVideoPath(filePath: string, renderedCacheDir: string): BakedSceneVideoMetadata | Extract<WallpaperPathValidationResult, { ok: false }> {
  const opened = openBakedSceneVideo(filePath, renderedCacheDir)
  if (!opened.ok) return opened
  const { fd, ...metadata } = opened
  closeWallpaperFile(fd)
  return metadata
}

function isPathInsideBakedCache(rawPath: string, bakeDirectory: string | undefined): boolean {
  if (!bakeDirectory || typeof rawPath !== 'string') return false
  const trimmed = rawPath.trim()
  if (!trimmed) return false
  const resolvedRaw = path.resolve(trimmed)
  const resolvedBake = path.resolve(bakeDirectory)
  if (isPathWithinRoot(resolvedBake, resolvedRaw)) return true
  try {
    return isPathWithinRoot(canonicalRealpathSync(resolvedBake), resolvedRaw)
  } catch {
    return false
  }
}

function resolveWorkshopMediaItemDir(rawPath: string, steamRoot: string | undefined): string | null | undefined {
  if (!steamRoot || typeof rawPath !== 'string') return undefined
  const trimmed = rawPath.trim()
  if (!trimmed || trimmed.length > 4096 || /[\x00-\x1f\x7f]/.test(trimmed)) return undefined
  const resolvedRaw = path.resolve(trimmed)
  const configuredRoot = path.resolve(steamRoot)
  const realRoot = resolveWorkshopDirectory(steamRoot)
  const insideConfigured = isPathWithinRoot(configuredRoot, resolvedRaw)
  const insideReal = realRoot !== undefined && isPathWithinRoot(realRoot, resolvedRaw)
  if (!insideConfigured && !insideReal) return undefined
  if (!realRoot) return null
  const root = insideReal ? realRoot : configuredRoot
  const parts = path.relative(root, resolvedRaw).split(/[\\/]+/).filter(Boolean)
  if (parts.length === 0 || !STEAM_WORKSHOP_ID.test(parts[0])) return null
  const itemDir = resolveWorkshopDirectory(path.join(realRoot, parts[0]))
  if (!itemDir || !isPathWithinRoot(realRoot, itemDir)) return null
  return itemDir
}

function openScopedWallpaperMedia(rawPath: string, scope: WallpaperMediaScope): OpenWallpaperMedia | Extract<WallpaperPathValidationResult, { ok: false }> {
  if (isPathInsideBakedCache(rawPath, scope.bakeDirectory)) {
    return openBakedSceneVideo(rawPath, scope.bakeDirectory ?? '')
  }
  const itemDir = resolveWorkshopMediaItemDir(rawPath, scope.steamRoot)
  if (itemDir === null) {
    return { ok: false, code: 'path-outside-workshop', error: 'Wallpaper file is outside an authorized Workshop item' }
  }
  const checked = openWallpaperMedia(rawPath, itemDir)
  if (!checked.ok || itemDir !== undefined || !scope.steamRoot) return checked
  const realRoot = resolveWorkshopDirectory(scope.steamRoot)
  if (realRoot && isPathWithinRoot(realRoot, checked.realPath)) {
    closeWallpaperFile(checked.fd)
    return { ok: false, code: 'path-outside-workshop', error: 'Wallpaper file is outside an authorized Workshop item' }
  }
  return checked
}

function validateScopedWallpaperMedia(rawPath: string, scope: WallpaperMediaScope): WallpaperPathValidationResult {
  const opened = openScopedWallpaperMedia(rawPath, scope)
  if (!opened.ok) return opened
  const { fd, ...metadata } = opened
  closeWallpaperFile(fd)
  return metadata
}

function defaultWallpaperConfigPath(): string {
  return prismConfigPath('wallpaper')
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
  private configLoadError: 'config-unreadable' | undefined
  private committedConfigText: string | null = null
  private lastMutationId: string | undefined
  private picker: AbortController | null = null
  private readonly recentUndo = new Map<string, { entry: WallpaperRecentEntry; index: number; expiresAt: number; timer: ReturnType<typeof setTimeout> }>()
  private steamCatalog = new Map<string, WallpaperWorkshopEntry>()
  private steamCatalogStats: WallpaperWorkshopScanStats = createEmptyWallpaperWorkshopStats()
  /** Ephemeral host-only map from opaque discovery IDs to canonical roots. */
  private steamDetectedRoots = new Map<string, string>()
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
      const text = readWallpaperConfigText(this.configPath)
      this.committedConfigText = text
      const parsed: unknown = JSON.parse(text)
      if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('Invalid wallpaper config root')
      const stored = parsed as Record<string, unknown>
      const raw = projectUpstreamWallpaperConfig(stored) as Partial<WallpaperConfig>
      let mediaPath = typeof raw.mediaPath === 'string' ? raw.mediaPath.trim() : ''
      const steamRoot = typeof raw.steamRoot === 'string' ? resolveWorkshopDirectory(raw.steamRoot) ?? '' : ''
      const optics = normalizeWallpaperOptics(raw)
      let mediaType: '' | WallpaperMediaType = ''
      let enabled = raw.enabled === true
      let library = normalizeWallpaperLibrary(raw.library)
      if (optics.source === 'local' && mediaPath !== '') {
        const checked = validateScopedWallpaperMedia(mediaPath, { bakeDirectory: this.bakeDirectory, steamRoot })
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
      let steamSceneId: string | undefined
      if (steamRoot && optics.source === 'local') {
        if (mediaType === 'image' && typeof raw.steamSceneId === 'string' && STEAM_WORKSHOP_ID.test(raw.steamSceneId)) {
          steamSceneId = raw.steamSceneId
        } else if (mediaType === 'video') {
          steamSceneId = this.sceneRecordingId(mediaPath)
        }
      }
      const legacyLightSlot = raw.legacyLightSlot && typeof raw.legacyLightSlot === 'object'
        ? normalizeLegacyLightSlot(raw.legacyLightSlot) : undefined
      const config: WallpaperConfig = {
        ...optics,
        ...normalizeWallpaperLegacyFraming(raw),
        ...(typeof raw.oklchTintStrength === 'number' && Number.isFinite(raw.oklchTintStrength)
          ? { oklchTintStrength: clampNumber(raw.oklchTintStrength, 0, 0.25, 0.1) } : {}),
        ...(typeof raw.galleryCurtain === 'boolean' ? { galleryCurtain: raw.galleryCurtain } : {}),
        ...(typeof raw.focusSink === 'boolean' ? { focusSink: raw.focusSink } : {}),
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
        steamFilter: readWallpaperWorkshopFilter(raw.steamFilter) ?? 'all',
        ...(steamSceneId ? { steamSceneId } : {}),
        ...(steamSceneId && mediaType === 'image' && raw.steamScenePreferBaked === true
          ? { steamScenePreferBaked: true as const } : {}),
        ...(optics.source === 'local' && mediaType && !steamSceneId
          ? { steamArtworkId: workshopArtworkIdForPath(raw.steamArtworkId, steamRoot, mediaPath) } : {}),
        ...(raw.steamSceneProperties ? { steamSceneProperties: readScenePropertyMap(raw.steamSceneProperties) } : {}),
        ...(legacyLightSlot ? { legacyLightSlot } : {}),
        ...(typeof raw.syncLightDarkSlot === 'boolean' ? { syncLightDarkSlot: raw.syncLightDarkSlot } : {}),
        ...(Object.hasOwn(stored, 'preWallpaperTheme')
          ? { preWallpaperTheme: normalizeLegacyWallpaperTheme(raw.preWallpaperTheme) } : {}),
        library,
        mediaRecipes: sanitizeMediaRecipesMap(importedMaps.mediaRecipes),
        mediaPresets: sanitizeWallpaperMediaPresets(importedMaps.mediaPresets),
      }
      const originalLight = readLegacyLightSlotPatch(stored)
      return this.restoreMediaSettings(originalLight && Object.hasOwn(originalLight, 'source')
        ? importInactiveArtwork(config, normalizeLegacyLightSlot(originalLight), raw.library)
        : config)
    } catch (error) {
      if ((error as NodeJS.ErrnoException)?.code !== 'ENOENT') this.configLoadError = 'config-unreadable'
      return { ...DEFAULT_WALLPAPER_CONFIG }
    }
  }

  private mediaScope(): WallpaperMediaScope {
    return { bakeDirectory: this.bakeDirectory, steamRoot: this.config.steamRoot }
  }

  private openConfiguredMedia(rawPath: string): OpenWallpaperMedia | Extract<WallpaperPathValidationResult, { ok: false }> {
    return openScopedWallpaperMedia(rawPath, this.mediaScope())
  }

  private validateConfiguredMedia(rawPath: string): WallpaperPathValidationResult {
    return validateScopedWallpaperMedia(rawPath, this.mediaScope())
  }

  private saveConfig(next: WallpaperConfig, mutationId?: string, retainScene = false): void {
    if (this.configLoadError) throw new Error('Wallpaper configuration could not be read. Repair or restore the original file and restart before saving.')
    // A file can become unreadable after boot too. Preserve its exact bytes and
    // refuse replacement; never turn a failed read into a destructive reset.
    let currentText: string | null = null
    try {
      currentText = readWallpaperConfigText(this.configPath)
      const current: unknown = JSON.parse(currentText)
      if (!current || typeof current !== 'object' || Array.isArray(current)) throw new Error('Invalid config root')
    } catch (error) {
      if ((error as NodeJS.ErrnoException)?.code !== 'ENOENT') {
        this.configLoadError = 'config-unreadable'
        throw new Error('Wallpaper configuration could not be read. Original file preserved.', { cause: error })
      }
    }
    if (currentText !== this.committedConfigText) throw new AtomicWriteConflictError()
    const committed = { ...next, mediaRecipes: sanitizeMediaRecipesMap(next.mediaRecipes),
      mediaPresets: sanitizeWallpaperMediaPresets(next.mediaPresets) }
    if (!committed.steamSceneId || !committed.steamRoot || committed.source !== 'local' || !committed.mediaPath
      || committed.steamRoot !== this.config.steamRoot) {
      delete committed.steamSceneId
    }
    if (committed.source !== 'local' || committed.steamRoot !== this.config.steamRoot
      || !workshopArtworkIdForPath(committed.steamArtworkId, committed.steamRoot, committed.mediaPath)) {
      delete committed.steamArtworkId
    }
    if (!committed.steamSceneId || committed.mediaType !== 'image') delete committed.steamScenePreferBaked
    const serialized = serializeWallpaperConfig(committed)
    atomicWriteFileExclusiveSync(this.configPath, serialized, 0o600, this.committedConfigText)
    this.committedConfigText = serialized
    if (!retainScene && (!committed.enabled || committed.source !== this.config.source || committed.mediaPath !== this.config.mediaPath
      || committed.steamRoot !== this.config.steamRoot || committed.steamSceneId !== this.config.steamSceneId)) this.stopScene()
    this.config = committed
    this.lastMutationId = mutationId
    this.picker?.abort()
    this.picker = null
  }

  private externalWriteConflict(): Record<string, unknown> {
    return {
      ...this.getConfig(),
      ok: false,
      code: 'settings-conflict',
      error: 'Settings changed in another window. Review your draft and save again.',
    }
  }

  private trySaveConfig(next: WallpaperConfig, mutationId?: string, retainScene = false): Record<string, unknown> | undefined {
    try {
      this.saveConfig(next, mutationId, retainScene)
      return undefined
    } catch (error) {
      if (isAtomicWriteConflictError(error)) return this.externalWriteConflict()
      throw error
    }
  }

  private sceneArtworkPaths(next: WallpaperConfig, artworkPatch?: Record<string, unknown>): string[] {
    const id = next.steamSceneId
    if (!id) return []
    const entry = this.steamCatalog.get(id)
    const previous = id === this.config?.steamSceneId ? this.config.mediaPath : ''
    let cover = entry?.item.kind === 'scene' ? entry.mediaPath
      : id === this.config?.steamSceneId && this.config.mediaType === 'image' ? previous : ''
    if (!cover && next.mediaType === 'video' && next.steamRoot) {
      const prefix = `path:${path.join(next.steamRoot, id).toLowerCase()}${path.sep}`
      const maps = [next.mediaRecipes, next.mediaPresets, artworkPatch?.mediaRecipes, artworkPatch?.mediaPresets]
      const mayHaveCover = maps.some(map => map && typeof map === 'object' && Object.keys(map).some(key =>
        key.startsWith(prefix) || /^local:loc_[a-f0-9]{16}$/.test(key)))
      if (mayHaveCover) cover = readSavedWorkshopSceneCover(next.steamRoot, id, validateWallpaperMediaPath) ?? ''
    }
    return [...new Set([next.mediaPath, cover, previous].filter(Boolean))]
  }

  /** Fold verified scene aliases into the shared Workshop identity before applying or removing the recipe. */
  private currentWorkshopArtwork(next: WallpaperConfig, artworkPatch?: Record<string, unknown>): WorkshopArtworkIdentity | undefined {
    if (!next.steamRoot || next.source !== 'local' || !next.mediaPath) return
    if (next.steamSceneId) return { id: next.steamSceneId, paths: this.sceneArtworkPaths(next, artworkPatch) }
    if (next.steamArtworkId) return { id: next.steamArtworkId, paths: [next.mediaPath] }
  }

  private canonicalWorkshopArtwork(next: WallpaperConfig, artwork: WorkshopArtworkIdentity | undefined): WallpaperConfig {
    if (!artwork) return next
    const maps = projectWorkshopArtworkMaps(next, [artwork])
    return { ...next, mediaRecipes: sanitizeMediaRecipesMap(maps.mediaRecipes),
      mediaPresets: sanitizeWallpaperMediaPresets(maps.mediaPresets) }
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
    if (key.startsWith('steam:')) next = this.canonicalWorkshopArtwork(next, this.currentWorkshopArtwork(next))
    const recipe = Object.hasOwn(next.mediaRecipes, key) ? next.mediaRecipes[key] : undefined
    const preset = Object.hasOwn(next.mediaPresets, key) ? next.mediaPresets[key] : undefined
    // Keep the first source's preselection edits and the existing active look
    // on load. Once an artwork is selected, a new one starts from its own look.
    const fromKey = sourceSwitch ? computeWallpaperMediaKey(this.config) : ''
    const useDefaults = fromKey !== '' && key !== '' && fromKey !== key
    const framed = useDefaults ? this.withoutLegacyFraming(next) : next
    return { ...framed, ...(useDefaults ? WALLPAPER_SMART_PRESET : {}),
      ...(recipe?.customized === true ? normalizeWallpaperRecipeValues(recipe) : {}),
      ...normalizeWallpaperPresetAppearance(preset), ...normalizeWallpaperLegacyFraming(preset),
      mediaPresets: sourceSwitch && fromKey !== key && preset
        ? touchWallpaperPreset(next.mediaPresets, key, Date.now()) : next.mediaPresets }
  }

  private withoutLegacyFraming(config: WallpaperConfig): WallpaperConfig {
    const { scale: _scale, sat: _sat, focalX: _focalX, focalY: _focalY, ...rest } = config
    return rest
  }

  /**
   * Return public wallpaper state for bootstrap or RPC response.
   * @returns Public wallpaper configuration snapshot with `ok: true`.
   */
  getConfig(): Record<string, unknown> & WallpaperConfig & { ok: true; revision: string } {
    const { steamSceneProperties: _storedSceneProperties, ...state } = this.config
    return { ok: true, ...state, steamSceneId: this.config.steamSceneId ?? '', steamArtworkId: this.config.steamArtworkId ?? '',
      ...(this.configLoadError ? { configLoadError: this.configLoadError } : {}),
      library: cloneWallpaperLibrary(this.config.library),
      ...(state.legacyLightSlot ? { legacyLightSlot: structuredClone(state.legacyLightSlot) } : {}),
      mediaRecipes: sanitizeMediaRecipesMap(this.config.mediaRecipes), mediaPresets: sanitizeWallpaperMediaPresets(this.config.mediaPresets),
      activeRecentId: this.config.source === 'local' && this.config.mediaPath ? makeRecentWallpaperId(this.config.mediaPath) : '',
      revision: getSettingsRevision(this.config), lastMutationId: this.lastMutationId,
      liveScene: this.config.mediaType === 'image' ? this.liveScene.descriptor : null,
      restoreLiveScene: !this.bakeJob && !this.config.steamScenePreferBaked && this.liveScene.configured
        && this.config.enabled && this.config.mediaType === 'image' && Boolean(this.config.steamSceneId)
        && (Boolean(this.sceneRestoring) || !this.sceneRestoreAttempted && !this.sceneSelection) && !this.liveScene.descriptor }
  }

  /**
   * Save validated wallpaper config updates (`0o600` atomic write), then publish them in memory.
   * Failed persistence leaves the active and durable configuration unchanged.
   * @param payload - Partial wallpaper configuration fields, with optional expectedRevision.
   * @returns Updated configuration, media validation error, or conflict without writing.
   */
  setConfig(request: Record<string, unknown>): Record<string, unknown> {
    const state = this.getConfig()
    if (this.configLoadError) return { ...state, ok: false, code: this.configLoadError,
      error: 'Wallpaper configuration could not be read. Original file preserved; repair or restore it and restart before saving.' }
    const conflict = rejectSettingsConflict(request, state)
    if (conflict !== undefined) return conflict
    const patchesArtwork = Object.hasOwn(request, 'mediaRecipes') || Object.hasOwn(request, 'mediaPresets')
    if (patchesArtwork && !Object.hasOwn(request, 'expectedRevision')) {
      return { ...state, ok: false, code: 'settings-conflict', error: 'Read the current wallpaper settings before editing artwork recipes.' }
    }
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
        const checked = this.validateConfiguredMedia(trimmed)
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
      delete next.steamArtworkId
      delete next.steamScenePreferBaked
    }
    const steamFilter = readWallpaperWorkshopFilter(payload.steamFilter)
    if (steamFilter) next.steamFilter = steamFilter
    if (typeof payload.enabled === 'boolean') {
      next.enabled = payload.enabled && (next.source === 'builtin' || next.mediaPath !== '')
    }
    if (typeof payload.syncLightDarkSlot === 'boolean') next.syncLightDarkSlot = payload.syncLightDarkSlot
    if (Object.hasOwn(payload, 'preWallpaperTheme')) {
      next.preWallpaperTheme = normalizeLegacyWallpaperTheme(payload.preWallpaperTheme)
    }
    if (payload.enabled === false && next.preWallpaperTheme === '') next.preWallpaperTheme = 'auto'
    const currentKey = computeWallpaperMediaKey(this.config)
    const nextKey = computeWallpaperMediaKey(next)
    const resetting = Object.hasOwn(payload, 'resetRecipeKey') || Object.hasOwn(payload, 'resetSlotValues')
    const lightPatch = readLegacyLightSlotPatch(request)
    const light = next.legacyLightSlot
    const nextLight = lightPatch ? normalizeLegacyLightSlot(lightPatch, light, true) : light
    const workshop: WorkshopArtworkIdentity[] = []
    const activeArtwork = patchesArtwork || resetting ? this.currentWorkshopArtwork(next, payload) : undefined
    if (activeArtwork) workshop.push(activeArtwork)
    for (const slot of nextLight === light ? [light] : [nextLight, light]) {
      const identity = legacyWorkshopArtwork(slot)
      if (identity) workshop.push(identity)
    }
    if (workshop.length && (patchesArtwork || resetting || lightPatch)) {
      const maps = projectWorkshopArtworkMaps(next, workshop)
      next.mediaRecipes = sanitizeMediaRecipesMap(maps.mediaRecipes)
      next.mediaPresets = sanitizeWallpaperMediaPresets(maps.mediaPresets)
    }
    const artworkPatch = patchesArtwork ? projectUpstreamArtworkMapPatch(payload, next.library, next.mediaPath, workshop) : undefined
    if (artworkPatch) {
      const editedAt = Date.now()
      next.mediaRecipes = sanitizeMediaRecipesMap(artworkPatch.mediaRecipes, next.mediaRecipes, editedAt)
      next.mediaPresets = sanitizeWallpaperMediaPresets(artworkPatch.mediaPresets, next.mediaPresets, editedAt)
    }
    if (resetting) {
      const key = typeof payload.resetRecipeKey === 'string'
        ? this.resolveSceneArtworkKey(payload.resetRecipeKey.trim(), workshop) : ''
      if (!isWallpaperRecipeKey(key) || key !== currentKey || nextKey !== currentKey) {
        return { ok: false, code: 'invalid-recipe-reset', error: 'Only the current wallpaper recipe can be reset' }
      }
      next.mediaRecipes = sanitizeMediaRecipesMap({ [key]: null }, next.mediaRecipes)
      next.mediaPresets = sanitizeWallpaperMediaPresets({ [key]: null }, next.mediaPresets)
      next = { ...this.withoutLegacyFraming(next), fit: WALLPAPER_SMART_PRESET.fit, dimOverlay: WALLPAPER_SMART_PRESET.dimOverlay,
        ...normalizeWallpaperFraming(payload.resetSlotValues), ...normalizeWallpaperRecipeValues(payload.resetSlotValues, {
        ...normalizeWallpaperRecipeValues(next),
        ...(legacy.implicitExposure ? { opacity: normalizeWallpaperRecipeValues(payload, next).opacity } : {}),
        directorMood: 'auto', depthSandwich: 'auto',
        blurPx: 0, focalMode: 'auto', selectedSwatchIndex: 0,
      }) }
    } else if (nextKey !== currentKey) {
      next = this.restoreMediaSettings(next, true)
      if (legacy.implicitBlur) delete payload.blurPx
      if (legacy.implicitExposure && (isWallpaperRecipeCustomized(next.mediaRecipes, nextKey)
        || next.mediaPresets[nextKey]?.opacity !== undefined)) delete payload.opacity
    } else if (artworkPatch && nextKey) {
      const recipe = next.mediaRecipes[nextKey]
      const recipeChanged = Object.hasOwn(artworkPatch.mediaRecipes, nextKey) && recipe?.customized === true
      if (recipeChanged) {
        Object.assign(next, normalizeWallpaperRecipeValues(recipe))
      }
      if (recipeChanged || Object.hasOwn(artworkPatch.mediaPresets, nextKey)) {
        Object.assign(next, normalizeWallpaperPresetAppearance(next.mediaPresets[nextKey]))
      }
      if (Object.hasOwn(artworkPatch.mediaPresets, nextKey)) {
        next = { ...this.withoutLegacyFraming(next), ...normalizeWallpaperLegacyFraming(next.mediaPresets[nextKey]) }
      }
    }
    // Restore the target first, then apply only explicit valid edits from this call.
    const recipeEdits = resetting
      ? { ...payload, ...(legacy.implicitExposure ? { opacity: undefined } : {}),
        ...(legacy.implicitBlur ? { blurPx: undefined } : {}) }
      : payload
    Object.assign(next, normalizeWallpaperRecipeValues(recipeEdits, next))
    if (!resetting && isWallpaperRecipeKey(nextKey) && (legacy.presetTouched || hasWallpaperRecipeEdits(payload))) {
      next.mediaRecipes = sanitizeMediaRecipesMap({
        [nextKey]: { ...normalizeWallpaperRecipeValues(next), customized: true, updatedAt: Date.now() },
      }, next.mediaRecipes)
    }
    const framing = { ...normalizeWallpaperFraming({ fit: payload.fit, dimOverlay: Number(payload.dimOverlay) }),
      ...normalizeWallpaperLegacyFraming(payload) }
    Object.assign(next, framing)
    if (typeof payload.oklchTintStrength === 'number' && Number.isFinite(payload.oklchTintStrength)) {
      next.oklchTintStrength = clampNumber(payload.oklchTintStrength, 0, 0.25, next.oklchTintStrength ?? 0.1)
    }
    if (typeof payload.galleryCurtain === 'boolean') next.galleryCurtain = payload.galleryCurtain
    if (typeof payload.focusSink === 'boolean') next.focusSink = payload.focusSink
    if (!resetting && isWallpaperRecipeKey(nextKey)) {
      const current = Object.hasOwn(next.mediaPresets, nextKey) ? next.mediaPresets[nextKey] : undefined
      const explicit = normalizeWallpaperPresetAppearance(payload)
      const optics = current ? Object.fromEntries(WALLPAPER_PRESET_OPTICS
        .filter(field => Object.hasOwn(current, field) && Object.hasOwn(explicit, field))
        .map(field => [field, next[field]])) : {}
      if (Object.keys(framing).length || Object.keys(optics).length) {
        next.mediaPresets = sanitizeWallpaperMediaPresets({
          [nextKey]: { ...framing, ...optics, updatedAt: Date.now() },
        }, next.mediaPresets)
      }
    }
    if (payload.convOverlay !== undefined) {
      next.convOverlay = payload.convOverlay === null || payload.convOverlay === ''
        ? null : clampNumber(payload.convOverlay, 0, 1, next.convOverlay ?? 0.52, 2)
    }
    if (typeof payload.pauseOnBlur === 'boolean') {
      next.pauseOnBlur = payload.pauseOnBlur
    }
    if (lightPatch && nextLight) {
      next = importInactiveArtwork(next, nextLight, next.library,
        lightPatch, resetting ? { key: nextKey, values: payload.resetSlotValues } : undefined)
    } else if (resetting && (next.syncLightDarkSlot || light && lightArtworkKey(light) === nextKey)) {
      next.legacyLightSlot = resetLegacyLightArtwork(light ?? normalizeLegacyLightSlot({}), payload.resetSlotValues)
    }
    if (next.source === 'local' && next.mediaPath === '') next.enabled = false
    const writeConflict = this.trySaveConfig(next, readSettingsMutationId(payload))
    return writeConflict ?? this.getConfig()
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

  private resolveSceneArtworkKey(key: string, workshop: readonly WorkshopArtworkIdentity[]): string {
    const normalized = key.startsWith('path:') ? key.toLowerCase() : key
    const match = workshop.find(identity => workshopArtworkAliases(identity).includes(normalized))
    if (match) return `steam:${match.id}`
    // Resolve only known identities, just as writes do. Never infer a file or
    // Workshop item from an opaque legacy hash alone.
    const maps = projectUpstreamArtworkMapPatch({ mediaRecipes: { [normalized]: null } },
      this.config.library, this.config.mediaPath, workshop)
    return Object.keys(maps.mediaRecipes).find(candidate => candidate !== normalized) ?? normalized
  }

  private resetMediaPreset(payload: Record<string, unknown>): Record<string, unknown> {
    const conflict = this.guardOpticsReset(payload)
    if (conflict !== undefined) return conflict
    const current = computeWallpaperMediaKey(this.config)
    const activeArtwork = this.currentWorkshopArtwork(this.config)
    const workshop: WorkshopArtworkIdentity[] = []
    if (activeArtwork) workshop.push(activeArtwork)
    const inactive = legacyWorkshopArtwork(this.config.legacyLightSlot)
    if (inactive) workshop.push(inactive)
    const key = typeof payload.mediaKey === 'string' && payload.mediaKey.trim()
      ? this.resolveSceneArtworkKey(payload.mediaKey.trim(), workshop) : current
    if (!isWallpaperRecipeKey(key)) return { ok: false, code: 'invalid-media-key', error: 'Select a wallpaper preset to reset' }
    const before = key === current ? this.canonicalWorkshopArtwork(this.config, activeArtwork) : this.config
    const removed = Object.hasOwn(before.mediaPresets, key) || Object.hasOwn(before.mediaRecipes, key)
    const light = before.legacyLightSlot
    const resetLight = light && (key === current && before.syncLightDarkSlot || lightArtworkKey(light) === key)
    if (key === current || removed || resetLight) {
      const writeConflict = this.trySaveConfig({
        ...(key === current ? { ...this.withoutLegacyFraming(before), ...WALLPAPER_SMART_PRESET } : before),
        ...(resetLight ? { legacyLightSlot: resetLegacyLightArtwork(light, { exposure: 0.3, stage: 'melt' }) } : {}),
        mediaRecipes: sanitizeMediaRecipesMap({ [key]: null }, before.mediaRecipes),
        mediaPresets: sanitizeWallpaperMediaPresets({ [key]: null }, before.mediaPresets),
      }, readSettingsMutationId(payload))
      if (writeConflict !== undefined) return writeConflict
    }
    return { ...this.getConfig(), mediaKey: key, removed }
  }

  /**
   * Clear media through the native setter or the legacy slot-scoped action.
   * @param payload - Optional revision, legacy slot marker and disable flag.
   * @returns Updated configuration, or conflict without writing.
   */
  clearMedia(payload: Record<string, unknown> = {}): Record<string, unknown> {
    const conflict = rejectSettingsConflict(payload, this.getConfig())
    if (conflict !== undefined) return conflict
    const scoped = Object.hasOwn(payload, 'slot')
    const light = this.config.legacyLightSlot
    const legacyLightSlot = light && !scoped
      ? normalizeLegacyLightSlot({ source: { kind: 'builtin', builtinId: 'daylight-blinds' }, mediaType: '' }, light)
      : light
    const writeConflict = this.trySaveConfig({ ...this.config,
      ...(scoped ? { source: 'builtin', builtinId: 'obsidian-caustics' } : {}),
      enabled: scoped && payload.disable !== true && this.config.enabled, mediaPath: '', mediaType: '',
      ...(legacyLightSlot ? { legacyLightSlot } : {}) }, readSettingsMutationId(payload))
    return writeConflict ?? this.getConfig()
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
    const cancelReply = { ok: false, cancelled: true, code: 'cancelled', error: 'Wallpaper read was cancelled' }
    if (cancelled()) return cancelReply
    const checked = this.openConfiguredMedia(path)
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
      return { ok: true, mimeType: checked.mimeType, mediaType: checked.mediaType, size: checked.size, base64: buffer.toString('base64') }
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
      const checked = this.validateConfiguredMedia(selectedPath)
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
    const writeConflict = this.trySaveConfig(
      { ...this.config, library: normalizeWallpaperLibrary(nextLibrary) }, readSettingsMutationId(payload),
    )
    return writeConflict ?? this.getConfig()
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
    const checked = this.validateConfiguredMedia(entry.path)
    if (!checked.ok) return { ok: false, code: checked.code, error: checked.error }
    const conflict = rejectSettingsConflict(payload, this.getConfig())
    if (conflict !== undefined) return conflict
    const artworkId = workshopArtworkIdForPath(entry.steamArtworkId, this.config.steamRoot, checked.realPath)
    return this.activateLocalWallpaper(checked, payload.autoEnable !== false, readSettingsMutationId(payload), entry.name,
      { artworkId })
  }

  private sceneRecordingId(file: string): string | undefined {
    if (wallpaperPathKey(path.dirname(file)) !== wallpaperPathKey(path.resolve(this.bakeDirectory))) return
    return /^scene-(\d{1,16})-(?:[a-f0-9]{24}|[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})\.mp4$/.exec(path.basename(file))?.[1]
  }

  private activateLocalWallpaper(checked: Extract<WallpaperPathValidationResult, { ok: true }>, autoEnable: boolean, mutationId?: string,
    title?: string, options: { sceneId?: string; retainScene?: boolean; artworkId?: string; preferBaked?: boolean } = {},
  ): Record<string, unknown> {
    const writeConflict = this.trySaveConfig(this.restoreMediaSettings({
      ...this.config,
      source: 'local',
      mediaPath: checked.realPath,
      mediaType: checked.mediaType,
      steamSceneId: options.sceneId ?? (this.config.steamRoot && checked.mediaType === 'video' ? this.sceneRecordingId(checked.realPath) : undefined),
      steamArtworkId: options.artworkId,
      steamScenePreferBaked: options.preferBaked ? true : undefined,
      enabled: autoEnable || this.config.enabled,
      library: addRecentWallpaper(this.config.library, checked, title, options.artworkId),
    }, true), mutationId, options.retainScene)
    return writeConflict ?? this.getConfig()
  }

  private getSteamCatalog(): Record<string, unknown> {
    return {
      ok: true, root: this.config.steamRoot, filter: this.config.steamFilter, version: this.steamCatalogVersion,
      stats: cloneWallpaperWorkshopStats(this.steamCatalogStats),
      items: [...this.steamCatalog.values()].map(({ item, mediaPath }) => ({
        ...item, tags: [...item.tags], mediaId: makeRecentWallpaperId(mediaPath),
      })),
    }
  }

  private authorizeSteam(payload: Record<string, unknown>): Record<string, unknown> {
    const conflict = rejectSettingsConflict(payload, this.getConfig())
    if (conflict !== undefined) return conflict
    const rawValue = typeof payload.path === 'string' ? payload.path.trim() : undefined
    const value = rawValue && this.steamDetectedRoots.has(rawValue)
      ? this.steamDetectedRoots.get(rawValue) : rawValue
    const steamRoot = value === '' ? '' : value === undefined ? undefined : resolveWorkshopDirectory(value)
    if (steamRoot === undefined) {
      return { ok: false, code: 'invalid-steam-root', error: 'Steam Workshop needs a readable local directory' }
    }
    const changed = steamRoot !== this.config.steamRoot
    const writeConflict = this.trySaveConfig({ ...this.config, steamRoot }, readSettingsMutationId(payload))
    if (writeConflict !== undefined) return writeConflict
    if (changed) {
      this.steamScan?.abort()
      this.steamCatalog.clear()
      this.steamCatalogStats = createEmptyWallpaperWorkshopStats()
      this.steamCatalogVersion++
      this.steamDetectedRoots.clear()
    }
    return this.getConfig()
  }

  private async scanSteam(payload: Record<string, unknown>, signal?: AbortSignal): Promise<Record<string, unknown>> {
    const root = this.config.steamRoot
    if (!root || payload.root !== root || resolveWorkshopDirectory(root) !== root) {
      return {
        ok: false, code: 'steam-not-authorized', error: 'Choose an accessible Steam Workshop directory before scanning',
        stats: createEmptyWallpaperWorkshopStats(),
      }
    }
    this.steamScan?.abort()
    const operation = new AbortController()
    this.steamScan = operation
    const scanSignal = signal ? AbortSignal.any([signal, operation.signal]) : operation.signal
    try {
      scanSignal.throwIfAborted()
      const { entries, stats } = await scanWallpaperWorkshopDetailed(root, scanSignal, validateWallpaperMediaPath)
      scanSignal.throwIfAborted()
      this.steamCatalog = new Map(entries.map(entry => [entry.item.id, entry]))
      this.steamCatalogStats = stats
      this.steamCatalogVersion++
      return this.getSteamCatalog()
    } catch {
      return scanSignal.aborted
        ? { ok: false, code: 'steam-scan-cancelled', stats: cloneWallpaperWorkshopStats(this.steamCatalogStats) }
        : {
          ok: false, code: 'steam-scan-unreadable', error: 'The Steam Workshop directory could not be scanned',
          stats: cloneWallpaperWorkshopStats(this.steamCatalogStats),
        }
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
    const baseline = this.getConfig()
    const conflict = rejectSettingsConflict(payload, baseline)
    if (conflict !== undefined) return conflict
    const entry = payload.root === this.config.steamRoot && payload.version === this.steamCatalogVersion
      ? this.findSteamItem(payload.id) : undefined
    if (!entry) return { ok: false, code: 'steam-item-unavailable', error: 'Scan the authorized folder to select a Workshop wallpaper' }
    const declaredType = workshopDeclaredType(entry.item)
    const checked = validateWallpaperMediaPath(entry.mediaPath, entry.directory)
    if (!checked.ok) return checked
    if (declaredType === 'scene' && checked.mediaType !== 'image') {
      return { ok: false, code: 'steam-item-unavailable', error: 'Workshop scene needs a validated cover image' }
    }
    const cancelled = { ok: false, cancelled: true, code: 'scene-switch-cancelled' }
    if (signal?.aborted) return cancelled
    const preferBaked = payload.preferBaked === true
    const id = entry.item.id
    if (!preferBaked && this.config.mediaType === 'video' && this.config.steamSceneId === id && entry.item.kind === 'scene'
      && this.liveScene.configured && (payload.autoEnable !== false || this.config.enabled)) return this.resumeScene(payload, signal)
    let steamSceneId = entry.item.kind === 'scene' ? id : undefined
    const autoEnable = payload.autoEnable !== false
    const mutationId = readSettingsMutationId(payload)
    if (steamSceneId && (preferBaked || !this.liveScene.configured)) {
      const lifetime = signal ?? new AbortController().signal
      let project: Awaited<ReturnType<typeof resolveWorkshopSceneProject>>
      let recording: ValidatedWallpaperMedia | undefined
      try {
        project = await resolveWorkshopSceneProject(entry.directory, lifetime)
        if (project) recording = await this.matchingWorkshopRecording(entry, project.data, payload, lifetime)
      } catch (error) {
        if (!lifetime.aborted) throw error
      }
      if (lifetime.aborted || this.findSteamItem(id) !== entry) return cancelled
      const stale = rejectSettingsConflict({ expectedRevision: baseline.revision }, this.getConfig())
      if (stale) return stale
      if (recording) return this.selectWorkshopRecording(recording, entry, autoEnable, mutationId)
      if (!project) steamSceneId = undefined
    }
    if (!preferBaked && steamSceneId && this.liveScene.descriptor && !this.sceneSelection && this.config.enabled) {
      if (this.config.steamSceneId === steamSceneId && checked.realPath === this.config.mediaPath) return this.getConfig()
      const selection = new AbortController()
      this.sceneSelection = selection
      const lifetime = signal ? AbortSignal.any([selection.signal, signal]) : selection.signal
      try {
        const project = await resolveWorkshopSceneProject(entry.directory, lifetime)
        if (lifetime.aborted) return cancelled
        if (this.findSteamItem(payload.id) !== entry) return this.getConfig()
        if (project && await this.liveScene.switchScene(project.projectPath, steamSceneId, lifetime,
          this.savedSceneProperties(steamSceneId, project.data, entry.directory))) {
          if (lifetime.aborted) { this.stopScene(); return cancelled }
          return this.activateLocalWallpaper(checked, true, mutationId, entry.item.title, { sceneId: steamSceneId, retainScene: true })
        }
      } catch { /* The cold selection below keeps a validated cover available. */ }
      finally { if (this.sceneSelection === selection) this.sceneSelection = undefined }
      if (lifetime.aborted || this.findSteamItem(payload.id) !== entry) return cancelled
    }
    this.stopScene()
    const selected = {
      ...this.activateLocalWallpaper(checked, autoEnable, mutationId, entry.item.title, {
        sceneId: steamSceneId, artworkId: steamSceneId ? undefined : id, preferBaked,
      }),
      ...(declaredType === 'video' ? { coverOnly: checked.mediaType === 'image' } : {}),
    }
    if (!steamSceneId || preferBaked || selected.enabled !== true || !this.liveScene.configured) return selected
    this.sceneRestoreAttempted = true
    const selection = new AbortController()
    this.sceneSelection = selection
    const lifetime = signal ? AbortSignal.any([selection.signal, signal]) : selection.signal
    try {
      const project = await resolveWorkshopSceneProject(entry.directory, lifetime)
      // A concurrent selection may have changed the cover while this file was checked.
      if (lifetime.aborted) return cancelled
      if (!project || this.config.mediaPath !== checked.realPath || !this.config.enabled
        || this.findSteamItem(payload.id) !== entry) return this.getConfig()
      const started = await this.liveScene.start(project.projectPath, lifetime, this.savedSceneProperties(id, project.data, entry.directory))
        .catch(() => false)
      if (!started && !lifetime.aborted) {
        const recording = await this.matchingWorkshopRecording(entry, project.data, payload, lifetime)
        if (recording && !lifetime.aborted && this.findSteamItem(id) === entry && this.getConfig().revision === selected.revision) {
          this.sceneSelection = undefined
          return this.selectWorkshopRecording(recording, entry, autoEnable, mutationId)
        }
      }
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

  private async restoreScene(signal?: AbortSignal): Promise<void> {
    if (signal?.aborted) return
    if (this.sceneRestoring) return this.sceneRestoring
    const { steamSceneId, steamRoot, mediaPath, enabled } = this.config
    if (!enabled || this.config.steamScenePreferBaked || this.config.mediaType !== 'image' || !this.liveScene.configured
      || !steamSceneId || !steamRoot || this.liveScene.descriptor
      || this.sceneRestoreAttempted || this.sceneSelection || this.bakeJob) return
    this.sceneRestoreAttempted = true
    const selection = new AbortController()
    this.sceneSelection = selection
    const lifetime = signal ? AbortSignal.any([selection.signal, signal]) : selection.signal
    const restore = (async () => {
      try {
        const directory = resolveWorkshopDirectory(path.join(steamRoot, steamSceneId))
        if (!directory || resolveWorkshopDirectory(steamRoot) !== steamRoot || !isPathWithinRoot(steamRoot, directory)) return
        const entry = await inspectWorkshopEntry(directory, steamSceneId, lifetime, validateWallpaperMediaPath)
        if (entry?.item.kind !== 'scene' || entry.mediaPath !== mediaPath) return
        const project = await resolveWorkshopSceneProject(directory, lifetime)
        if (project && !lifetime.aborted) {
          await this.liveScene.start(project.projectPath, lifetime, this.savedSceneProperties(steamSceneId, project.data, directory))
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
    const file = validateBakedSceneVideoPath(this.sceneRecordingPath(id, hash), this.bakeDirectory)
    if (file.ok && file.mediaType === 'video' && this.sceneRecordingId(file.realPath) === id) return file
  }

  private async currentSceneRecordingHash(id: string, project: unknown, directory: string, duration: number, signal: AbortSignal) {
    if (!fs.existsSync(this.bakeDirectory) || hasSymlinkInChain(this.bakeDirectory)) return
    const properties = this.savedSceneProperties(id, project, directory) ?? {}
    const fingerprint = await fingerprintWorkshopScene(directory, signal)
    if (fingerprint) return sceneRecordingHash(directory, fingerprint, project, properties, duration)
  }

  private async matchingWorkshopRecording(entry: WallpaperWorkshopEntry, project: unknown, payload: Record<string, unknown>, signal: AbortSignal) {
    const hash = await this.currentSceneRecordingHash(entry.item.id, project, entry.directory, sceneRecordingDuration(payload.durationSec), signal)
    if (hash && !signal.aborted) return this.readSceneRecording(entry.item.id, hash)
  }

  private selectWorkshopRecording(recording: ValidatedWallpaperMedia, entry: WallpaperWorkshopEntry, autoEnable: boolean, mutationId?: string) {
    return { ...this.activateLocalWallpaper(recording, autoEnable, mutationId, entry.item.title, { sceneId: entry.item.id }),
      baked: true, cached: true }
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
    return this.selectWorkshopRecording(recording, entry, payload.autoEnable !== false, readSettingsMutationId(payload))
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
      const result = this.activateLocalWallpaper(cover, true, readSettingsMutationId(payload), entry.item.title, { sceneId: id, retainScene: true })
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
    const writeConflict = this.trySaveConfig(next, readSettingsMutationId(payload))
    if (writeConflict !== undefined) return writeConflict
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
          return { ...this.activateLocalWallpaper(available, true, readSettingsMutationId(payload), title, { sceneId: selected }), baked: true, cached: true }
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
      let checked = validateBakedSceneVideoPath(recording, directory)
      if (!checked.ok || checked.mediaType !== 'video') return { ok: false, code: 'scene-bake-output-invalid' }
      if (cached && payload.force !== true && !fs.existsSync(cached)) {
        // Publish the complete validated file before committing the new setting.
        fs.renameSync(recording, cached)
        published = cached
        checked = validateBakedSceneVideoPath(cached, directory)
        if (!checked.ok || checked.mediaType !== 'video') return { ok: false, code: 'scene-bake-output-invalid' }
      }
      const state = this.activateLocalWallpaper(checked, true, readSettingsMutationId(payload), title, { sceneId: selected })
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
      sendWallpaperMediaMethodNotAllowed(res)
      return
    }
    const entry = version === this.steamCatalogVersion ? this.findSteamItem(id) : undefined
    const opened = entry?.previewPath ? openWallpaperMedia(entry.previewPath, entry.directory) : undefined
    if (!opened?.ok) {
      sendPrismJson(res, 404, { ok: false, error: 'Workshop preview not available' })
      return
    }
    this.streamValidatedMediaRequest(req, res, opened, undefined, true)
  }

  /**
   * Stream active wallpaper media with HTTP `206 Partial Content` / `416` support.
   * @param req - Incoming HTTP GET/HEAD request.
   * @param res - Outgoing HTTP server response.
   */
  handleMediaRequest(req: IncomingMessage, res: ServerResponse): void {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      sendWallpaperMediaMethodNotAllowed(res)
      return
    }
    if (this.config.mediaPath === '') {
      sendPrismJson(res, 404, { ok: false, error: 'No wallpaper media configured' })
      return
    }
    const checked = this.openConfiguredMedia(this.config.mediaPath)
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
    const checked = this.openConfiguredMedia(sibling)
    if (!checked.ok) return
    if (checked.size <= MAX_COMPANION_BYTES && checked.mimeType === 'image/png'
      && wallpaperPathKey(checked.realPath) === wallpaperPathKey(sibling)) return checked
    closeWallpaperFile(checked.fd)
  }

  /** Opaque routes are scoped to the validated, currently enabled image. */
  handleCompanionMediaRequest(req: IncomingMessage, res: ServerResponse, id: string, kind: WallpaperCompanionKind): void {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      sendWallpaperMediaMethodNotAllowed(res)
      return
    }
    const main = this.config.enabled && this.config.source === 'local' ? this.validateConfiguredMedia(this.config.mediaPath) : undefined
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
      sendWallpaperMediaMethodNotAllowed(res)
      return
    }
    const entry = this.config.library.recent.find(item => item.id === id)
    if (entry === undefined) {
      sendPrismJson(res, 404, { ok: false, error: 'Recent wallpaper not found' })
      return
    }
    const checked = this.openConfiguredMedia(entry.path)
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
    etagCache = false,
  ): void {
    let transferred = false
    try {
      const etag = etagCache ? wallpaperMediaEtag(checked) : ''
      const baseHeaders: Record<string, string | number> = {
        'Accept-Ranges': 'bytes',
        'Cache-Control': etagCache ? WALLPAPER_PREVIEW_CACHE : WALLPAPER_MEDIA_REVALIDATE_CACHE,
        'Content-Security-Policy': WALLPAPER_MEDIA_CSP,
        'Referrer-Policy': 'no-referrer',
        'X-Content-Type-Options': 'nosniff',
        ...headers,
        ...(etagCache ? { ETag: etag } : {}),
      }
      if (etagCache && matchesIfNoneMatch(req.headers['if-none-match'], etag)) {
        res.writeHead(304, baseHeaders)
        res.end()
        return
      }
      const rangeInfo = parseWallpaperSingleByteRange(
        typeof req.headers.range === 'string' ? req.headers.range : undefined,
        checked.size,
      )
      if (rangeInfo === 'invalid') {
        res.writeHead(416, {
          ...baseHeaders,
          'Content-Type': 'text/plain; charset=utf-8',
          'Content-Range': `bytes */${String(checked.size)}`,
          'Content-Length': 0,
        })
        res.end()
        return
      }

      if (rangeInfo !== null) {
        res.writeHead(206, {
          ...baseHeaders,
          'Content-Type': checked.mimeType,
          'Content-Range': `bytes ${String(rangeInfo.start)}-${String(rangeInfo.end)}/${String(checked.size)}`,
          'Content-Length': rangeInfo.length,
        })
      } else res.writeHead(200, { ...baseHeaders, 'Content-Type': checked.mimeType, 'Content-Length': checked.size })
      if (req.method === 'HEAD') {
        res.end()
        return
      }
      const stream = fs.createReadStream(checked.realPath, {
        fd: checked.fd, autoClose: true, start: rangeInfo?.start ?? 0, end: rangeInfo?.end ?? checked.size - 1,
      })
      transferred = true
      const cleanup = (): void => { if (!stream.destroyed) stream.destroy() }
      req.once('aborted', cleanup)
      res.once('close', cleanup)
      stream.once('error', error => res.destroy(error))
      stream.once('close', () => {
        req.off('aborted', cleanup)
        res.off('close', cleanup)
      })
      if (req.aborted || res.destroyed) {
        cleanup()
        return
      }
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
      {
        const detected = await detectWallpaperWorkshopCandidates(signal ?? new AbortController().signal)
        this.steamDetectedRoots = new Map(detected.map(candidate => [candidate.id, candidate.root]))
        return {
          ok: true, candidateCount: detected.length, manualAllowed: true,
          candidates: detected.map(({ id, source, totalDirs, videoCount }) => ({ id, source, totalDirs, videoCount })),
        }
      }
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
        await this.restoreScene(signal)
        return signal?.aborted
          ? { ok: false, cancelled: true, code: 'scene-restore-cancelled' }
          : this.getConfig()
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
