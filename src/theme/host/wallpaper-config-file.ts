// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 RMvdesi (https://github.com/RMvdesi/obsidian-prism).
// Adapted from pinned beta.10 vendor/wallpaper/media-security.mjs
// readSmallTextFileSingleFdSync and recipe-store.mjs stored config migration.
// Native changes: reject links throughout the path, use O_NOFOLLOW where
// available, require a complete stable read, and allow 1 MiB for the native
// schema's longer local paths and bounded recipe/library maps (upstream: 64 KiB).

import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { assertNoSymlink } from './path-guard.ts'
import { readWallpaperWorkshopFilter, STEAM_WORKSHOP_ID } from '../shared/wallpaper-workshop.ts'
import { isWallpaperRecipeKey, WALLPAPER_LEGACY_FRAME_FIELDS } from '../shared/wallpaper-recipes.ts'
import { normalizeWallpaperOptics, WALLPAPER_OPTICS_DEFAULTS, type WallpaperOptics } from '../shared/wallpaper-optics.ts'

export const MAX_WALLPAPER_CONFIG_BYTES = 1024 * 1024

const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value)
const UPSTREAM_BUILTIN_IDS = new Set([
  'obsidian-caustics', 'daylight-blinds', 'liquid-mica', 'obsidian-facets', 'monolith-meridian',
])
const BUILTIN_ALIASES = new Map([
  ['obsidian-facets', 'obsidian-caustics'],
  ['monolith-meridian', 'liquid-mica'],
])

function upstreamSlotSource(slot: Record<string, unknown>, fallbackId: string) {
  const source = isRecord(slot.source) ? slot.source : {}
  const rawKind = typeof source.kind === 'string' ? source.kind.trim().toLowerCase() : ''
  const kind: 'builtin' | 'local' | 'steam' = rawKind === 'local' || rawKind === 'steam' ? rawKind : 'builtin'
  const candidate = typeof source.builtinId === 'string' ? source.builtinId.trim() : ''
  const builtinId = UPSTREAM_BUILTIN_IDS.has(candidate) ? candidate : fallbackId
  return { kind, builtinId, rawKind, path: source.path, steamId: source.steamId,
    sceneId: source.sceneId, mediaType: source.mediaType }
}

// recipe-store.mjs applies these tuples on an explicit nested dark-slot preset.
const UPSTREAM_DARK_RECIPE_PROFILES = {
  focus: { opacity: 0.2, blurPx: 10, zonalReadingMask: 0.92, zonalSidebarTrans: 0.72 },
  balanced: { opacity: 0.36, blurPx: 6, zonalReadingMask: 0.86, zonalSidebarTrans: 0.64 },
  airy: { opacity: 0.56, blurPx: 2, zonalReadingMask: 0.78, zonalSidebarTrans: 0.48 },
} as const

const UPSTREAM_LIGHT_RECIPE_PROFILES = {
  focus: { exposure: 0.18, blurPx: 12, zonalReadingMask: 0.93, zonalSidebarTrans: 0.7 },
  balanced: { exposure: 0.3, blurPx: 8, zonalReadingMask: 0.88, zonalSidebarTrans: 0.62 },
  airy: { exposure: 0.48, blurPx: 3, zonalReadingMask: 0.8, zonalSidebarTrans: 0.48 },
} as const

const SLOT_RECIPE_FIELDS = ['stage', 'directorMood', 'fit', 'vibe'] as const
const SLOT_FRAME_FIELDS = WALLPAPER_LEGACY_FRAME_FIELDS.map(([field]) => field)
const SLOT_METADATA_FIELDS = ['oklchTintStrength', 'galleryCurtain', 'focusSink'] as const
const SLOT_ADVANCED_FIELDS = ['wcagLock', 'mascotResonance', 'focalMode', 'depthSandwich', 'filmGrain',
  'zonalReadingMask', 'zonalSidebarTrans', 'surfaceCohesion', 'selectedSwatchIndex',
  'brandResonance', 'ambilight', 'homePlaque', 'bottomAura'] as const

/** Project explicit beta.10 slot edits through the native service's normal validation and revision checks. */
export function projectUpstreamWallpaperPatch(raw: Record<string, unknown>, activeSource: 'local' | 'builtin') {
  // Flat exposure is a beta.10 setter alias, separate from the stored opacity.
  if (!isRecord(raw.slots) && !Object.hasOwn(raw, 'slot') && !Object.hasOwn(raw, 'slotKey')
    && typeof raw.exposure === 'number' && Number.isFinite(raw.exposure)) {
    raw = { ...raw, opacity: raw.exposure }
  }
  const slots = isRecord(raw.slots) ? raw.slots : undefined
  const direct = Object.hasOwn(raw, 'slot') || Object.hasOwn(raw, 'slotKey')
  const patch = direct ? (isRecord(raw.patch) ? raw.patch : raw) : undefined
  const legacyPath = !slots && !isRecord(patch?.source) && !Object.hasOwn(raw, 'mediaPath') && typeof raw.path === 'string'
    ? raw.path.trim() : undefined
  const useLegacyMood = !slots && !direct && !Object.hasOwn(raw, 'directorMood') && typeof raw.mood === 'string'
  const workshopFilter = isRecord(raw.steam) ? readWallpaperWorkshopFilter(raw.steam.filter) : undefined
  if (!slots && !direct && legacyPath === undefined && !useLegacyMood && !workshopFilter) {
    return { payload: raw, presetTouched: false, implicitExposure: false, implicitBlur: false }
  }
  const payload = { ...raw }
  if (workshopFilter && !Object.hasOwn(payload, 'steamFilter')) payload.steamFilter = workshopFilter
  if (legacyPath !== undefined) {
    if (legacyPath) {
      payload.source = 'local'
      payload.mediaPath = legacyPath
    } else {
      payload.source = 'builtin'
      payload.builtinId = 'obsidian-caustics'
    }
  }
  if (useLegacyMood) payload.directorMood = raw.mood
  const blocks: Record<string, unknown>[] = []
  if (slots) {
    for (const field of ['opacity', 'exposure', 'blurPx', 'preset', 'bottomAura', ...SLOT_RECIPE_FIELDS, ...SLOT_FRAME_FIELDS]) delete payload[field]
    if (isRecord(slots.dark)) blocks.push(slots.dark)
  }
  if (patch) blocks.push(patch)
  let presetTouched = false
  let exposureExplicit = Object.hasOwn(payload, 'opacity')
  let blurExplicit = Object.hasOwn(payload, 'blurPx')
  for (const block of blocks) {
    const advanced = isRecord(block.advanced) ? block.advanced : {}
    const preset = typeof block.preset === 'string' ? block.preset.trim() : ''
    if (Object.hasOwn(UPSTREAM_DARK_RECIPE_PROFILES, preset)) {
      const profile = UPSTREAM_DARK_RECIPE_PROFILES[preset as keyof typeof UPSTREAM_DARK_RECIPE_PROFILES]
      if (!Object.hasOwn(block, 'exposure')) payload.opacity = profile.opacity
      if (!Object.hasOwn(block, 'blurPx')) payload.blurPx = profile.blurPx
      if (!Object.hasOwn(advanced, 'zonalReadingMask')) payload.zonalReadingMask = profile.zonalReadingMask
      if (!Object.hasOwn(advanced, 'zonalSidebarTrans')) payload.zonalSidebarTrans = profile.zonalSidebarTrans
      payload.preset = preset
      presetTouched = true
    } else if (preset === 'custom') {
      payload.preset = preset
      presetTouched = true
    }
    for (const field of SLOT_RECIPE_FIELDS) {
      if (typeof block[field] === 'string' && Object.hasOwn(block, field)) {
        payload[field] = field === 'fit' && block[field] !== 'contain' ? 'cover' : block[field]?.trim()
      }
    }
    if (!Object.hasOwn(block, 'directorMood') && Object.hasOwn(block, 'mood')) payload.directorMood = block.mood
    if (Object.hasOwn(block, 'exposure')) {
      if (typeof block.exposure === 'number' && Number.isFinite(block.exposure)) payload.opacity = block.exposure
      exposureExplicit = true
    }
    if (Object.hasOwn(block, 'blurPx')) {
      if (typeof block.blurPx === 'number' && Number.isFinite(block.blurPx)) payload.blurPx = block.blurPx
      blurExplicit = true
    }
    for (const field of SLOT_FRAME_FIELDS) {
      if (Object.hasOwn(block, field)) payload[field] = block[field]
    }
    for (const field of [...SLOT_ADVANCED_FIELDS, ...SLOT_METADATA_FIELDS]) {
      if (Object.hasOwn(advanced, field)) payload[field] = advanced[field]
    }
    if (Object.hasOwn(block, 'bottomAura')) payload.bottomAura = block.bottomAura
    if (isRecord(block.source)) {
      const { kind, path, builtinId } = block.source
      const source = typeof kind === 'string' ? kind.trim().toLowerCase() : payload.source ?? activeSource
      if (source === 'builtin') {
        payload.source = 'builtin'
        delete payload.mediaPath
        if (typeof builtinId === 'string') payload.builtinId = builtinId.trim()
      } else if (source === 'local') {
        payload.source = 'local'
        if (typeof path === 'string') payload.mediaPath = path
      } else if (source === 'steam') {
        return { payload, presetTouched, implicitExposure: false, implicitBlur: false, unsupportedSource: true }
      }
    }
  }
  return { payload, presetTouched, implicitExposure: presetTouched && !exposureExplicit,
    implicitBlur: presetTouched && !blurExplicit }
}

/** Project beta.10's stored V1/V2 data onto native fields without installing its theme owner. */
export function projectUpstreamWallpaperConfig(raw: Record<string, unknown>): Record<string, unknown> {
  const steam = isRecord(raw.steam) ? raw.steam : {}
  const steamFilter = readWallpaperWorkshopFilter(raw.steamFilter) ?? readWallpaperWorkshopFilter(steam.filter)
  if (!isRecord(raw.slots)) {
    const legacyPath = typeof raw.path === 'string' ? raw.path.trim() : ''
    const mediaPath = typeof raw.mediaPath === 'string' && (raw.source !== undefined || raw.mediaPath.trim())
      ? raw.mediaPath : legacyPath
    const projected = projectBuiltinAliases({ ...raw, mediaPath, steamFilter })
    const workshop = legacyWorkshopArtwork(isRecord(raw.legacyLightSlot)
      ? normalizeLegacyLightSlot(raw.legacyLightSlot) : undefined)
    return workshop ? { ...projected, ...projectWorkshopArtworkMaps(projected, [workshop]) } : projected
  }
  const slots = raw.slots
  let dark = isRecord(slots.dark) ? slots.dark : {}
  const light = isRecord(slots.light) ? slots.light : {}
  const darkSource = upstreamSlotSource(dark, 'obsidian-caustics')
  const lightSource = upstreamSlotSource(light, 'daylight-blinds')
  const darkIsDefault = darkSource.kind === 'builtin' && darkSource.builtinId === 'obsidian-caustics'
    && !(typeof dark.mediaType === 'string' && ['image', 'video', 'scene', 'live-scene'].includes(dark.mediaType.trim().toLowerCase()))
    && (!isRecord(dark.source) || !Object.hasOwn(dark.source, 'kind') || darkSource.rawKind === 'builtin')
  const lightHasCustom = isRecord(slots.light) && (lightSource.kind !== 'builtin'
    || (lightSource.builtinId !== 'daylight-blinds' && lightSource.builtinId !== 'obsidian-caustics'))
  const migrate = !raw.singleSlotMigrated && darkIsDefault && lightHasCustom
  if (migrate) dark = light
  const source = migrate ? lightSource : darkSource
  const { kind, builtinId: rawBuiltinId } = source
  // Steam scenes are not filesystem media in the native adapter. Never turn an
  // upstream URL or unresolved workshop identifier into a trusted local path.
  const nativeSource = kind === 'builtin' ? 'builtin' : 'local'
  const mediaPath = nativeSource === 'local' && kind === 'local' && typeof source.path === 'string'
    ? source.path : ''
  const advanced = isRecord(dark.advanced) ? dark.advanced : {}
  const projected = {
    ...raw,
    source: nativeSource,
    builtinId: rawBuiltinId,
    mediaPath,
    opacity: raw.opacity !== undefined ? raw.opacity : dark.exposure,
    blurPx: raw.blurPx !== undefined ? raw.blurPx : dark.blurPx,
    scale: dark.scale,
    sat: dark.sat,
    focalX: dark.focalX,
    focalY: dark.focalY,
    fit: dark.fit === 'contain' ? 'contain' : 'cover',
    stage: dark.stage,
    directorMood: dark.directorMood ?? dark.mood,
    preset: dark.preset,
    vibe: dark.vibe,
    depthSandwich: advanced.depthSandwich,
    focalMode: advanced.focalMode,
    selectedSwatchIndex: advanced.selectedSwatchIndex,
    zonalReadingMask: advanced.zonalReadingMask,
    zonalSidebarTrans: advanced.zonalSidebarTrans,
    oklchTintStrength: advanced.oklchTintStrength,
    surfaceCohesion: advanced.surfaceCohesion,
    wcagLock: advanced.wcagLock,
    filmGrain: advanced.filmGrain,
    brandResonance: advanced.brandResonance,
    mascotResonance: advanced.mascotResonance,
    ambilight: advanced.ambilight,
    galleryCurtain: advanced.galleryCurtain,
    focusSink: advanced.focusSink,
    homePlaque: advanced.homePlaque,
    bottomAura: advanced.bottomAura ?? dark.bottomAura,
    pauseOnBlur: raw.pauseOnBlur,
    steamRoot: raw.steamRoot ?? (isRecord(raw.steam) ? raw.steam.authorizedRoot : undefined),
    steamFilter,
    enabled: raw.enabled === true && (nativeSource === 'builtin' || mediaPath !== ''),
    legacyLightSlot: isRecord(slots.light) ? normalizeLegacyLightSlot(migrate ? {} : light) : undefined,
  }
  const workshop: WorkshopArtworkIdentity[] = []
  for (const slot of [slots.dark, slots.light]) {
    if (!isRecord(slot)) continue
    const saved = upstreamSlotSource(slot, 'obsidian-caustics')
    const type = saved.mediaType ?? slot.mediaType
    if (saved.kind !== 'steam' || typeof saved.steamId !== 'string'
      || !STEAM_WORKSHOP_ID.test(saved.steamId.trim()) || typeof type !== 'string'
      || !['scene', 'live-scene'].includes(type.trim().toLowerCase())) continue
    const id = saved.steamId.trim()
    const legacyId = typeof saved.sceneId === 'string' && /^\d{1,20}$/.test(saved.sceneId.trim())
      ? saved.sceneId.trim() : id
    workshop.push({ id, sceneId: legacyId })
  }
  return projectBuiltinAliases({ ...projected, ...projectWorkshopArtworkMaps(projected, workshop) })
}

export interface LegacyLightSlot extends Pick<WallpaperOptics, 'stage' | 'directorMood' | 'preset' | 'vibe'> {
  source: {
    kind: 'builtin' | 'local' | 'steam'
    builtinId: string
    path: string
    steamId: string
    mediaType?: 'scene'
    sceneId?: string
    coverOnly?: true
  }
  mediaType?: 'image' | 'video' | 'scene' | 'live-scene'
  fit: 'cover' | 'contain'
  exposure: number
  blurPx: number
  dimOverlay?: number
  scale: number
  sat: number
  focalX: number
  focalY: number
  advanced: Pick<WallpaperOptics, (typeof SLOT_ADVANCED_FIELDS)[number]> & {
    oklchTintStrength: number
    galleryCurtain: boolean
    focusSink: boolean
  }
}

/** Sanitize the inactive slot without assigning it the native renderer or reading its source. */
export function normalizeLegacyLightSlot(input: unknown, previous?: LegacyLightSlot, applyPreset = false): LegacyLightSlot {
  const raw = isRecord(input) ? input : {}
  const source = isRecord(raw.source) ? raw.source : {}
  const advanced = isRecord(raw.advanced) ? raw.advanced : {}
  const prior = previous?.source
  const rawKind = typeof source.kind === 'string' ? source.kind.trim().toLowerCase() : prior?.kind
  const kind = rawKind === 'local' || rawKind === 'steam' ? rawKind : 'builtin'
  const candidate = typeof source.builtinId === 'string' ? source.builtinId.trim() : ''
  const builtinId = UPSTREAM_BUILTIN_IDS.has(candidate)
    ? BUILTIN_ALIASES.get(candidate) ?? candidate : prior?.builtinId ?? 'daylight-blinds'
  const sourcePath = typeof source.path === 'string' && !/[\x00-\x1f\x7f]/.test(source.path)
    ? source.path.trim().slice(0, 4096) : prior?.path ?? ''
  const sourceSteamId = typeof source.steamId === 'string' && STEAM_WORKSHOP_ID.test(source.steamId.trim())
    ? source.steamId.trim() : prior?.steamId ?? ''
  const replacesSource = isRecord(raw.source)
  const isScene = kind === 'steam' && (replacesSource
    ? typeof source.mediaType === 'string' && source.mediaType.trim().toLowerCase() === 'scene'
    : prior?.mediaType === 'scene')
  const sceneId = typeof source.sceneId === 'string' && /^\d{1,20}$/.test(source.sceneId.trim())
    ? source.sceneId.trim() : !replacesSource ? prior?.sceneId ?? sourceSteamId : sourceSteamId
  const rawMediaType = typeof raw.mediaType === 'string' ? raw.mediaType.trim().toLowerCase() : undefined
  const mediaType = rawMediaType === 'image' || rawMediaType === 'video' || rawMediaType === 'scene' || rawMediaType === 'live-scene'
    ? rawMediaType : isScene ? previous?.mediaType === 'live-scene' ? 'live-scene' : 'scene'
      : !replacesSource && rawMediaType !== '' ? previous?.mediaType : undefined
  const presetId = typeof raw.preset === 'string' ? raw.preset.trim() : ''
  const profile = applyPreset && Object.hasOwn(UPSTREAM_LIGHT_RECIPE_PROFILES, presetId)
    ? UPSTREAM_LIGHT_RECIPE_PROFILES[presetId as keyof typeof UPSTREAM_LIGHT_RECIPE_PROFILES] : undefined
  const number = (value: unknown, minimum: number, maximum: number, fallback: number, precision = 2) => {
    if (typeof value !== 'number' || !Number.isFinite(value)) return fallback
    const factor = 10 ** precision
    return Math.round(Math.min(maximum, Math.max(minimum, value)) * factor) / factor
  }
  const word = (value: unknown) => typeof value === 'string' ? value.trim().toLowerCase() : value
  const optics = normalizeWallpaperOptics({
    ...advanced, stage: word(raw.stage), directorMood: word(raw.directorMood ?? raw.mood),
    preset: presetId, vibe: word(raw.vibe), focalMode: word(advanced.focalMode),
    depthSandwich: typeof advanced.depthSandwich === 'boolean'
      ? advanced.depthSandwich ? 'auto' : 'off' : word(advanced.depthSandwich),
    zonalReadingMask: Object.hasOwn(advanced, 'zonalReadingMask') ? advanced.zonalReadingMask : profile?.zonalReadingMask,
    zonalSidebarTrans: Object.hasOwn(advanced, 'zonalSidebarTrans') ? advanced.zonalSidebarTrans : profile?.zonalSidebarTrans,
    bottomAura: applyPreset && typeof raw.bottomAura === 'boolean' ? raw.bottomAura : advanced.bottomAura,
  }, { ...WALLPAPER_OPTICS_DEFAULTS, zonalReadingMask: 0.88, zonalSidebarTrans: 0.62,
    ...previous?.advanced, stage: previous?.stage ?? 'melt', directorMood: previous?.directorMood ?? 'auto',
    preset: previous?.preset ?? 'balanced', vibe: previous?.vibe ?? 'ambient' })
  return {
    source: { kind, builtinId, path: kind === 'builtin' ? '' : sourcePath, steamId: kind === 'steam' ? sourceSteamId : '',
      ...(isScene ? { mediaType: 'scene' as const, sceneId } : {}),
      ...(kind === 'steam' && !isScene && (replacesSource ? source.coverOnly : prior?.coverOnly) === true ? { coverOnly: true } : {}) },
    ...(mediaType ? { mediaType } : {}),
    stage: optics.stage, directorMood: optics.directorMood, preset: optics.preset, vibe: optics.vibe,
    fit: raw.fit === 'contain' || raw.fit === 'cover' ? raw.fit : previous?.fit ?? 'cover',
    exposure: number(raw.exposure, 0.05, 0.95, (Object.hasOwn(raw, 'exposure') ? undefined : profile?.exposure) ?? previous?.exposure ?? 0.3),
    blurPx: number(raw.blurPx, 0, 24, (Object.hasOwn(raw, 'blurPx') ? undefined : profile?.blurPx) ?? previous?.blurPx ?? 0, 0),
    ...(typeof raw.dimOverlay === 'number' || previous?.dimOverlay !== undefined
      ? { dimOverlay: number(raw.dimOverlay, 0, 0.85, previous?.dimOverlay ?? 0.45) } : {}),
    scale: number(raw.scale, 0.5, 2.5, previous?.scale ?? 1),
    sat: number(raw.sat, 0, 2, previous?.sat ?? 1),
    focalX: number(raw.focalX, 0, 1, previous?.focalX ?? 0.5, 3),
    focalY: number(raw.focalY, 0, 1, previous?.focalY ?? 0.42, 3),
    advanced: {
      wcagLock: optics.wcagLock, mascotResonance: optics.mascotResonance, focalMode: optics.focalMode,
      depthSandwich: optics.depthSandwich, filmGrain: optics.filmGrain, zonalReadingMask: optics.zonalReadingMask,
      zonalSidebarTrans: optics.zonalSidebarTrans, selectedSwatchIndex: optics.selectedSwatchIndex,
      surfaceCohesion: optics.surfaceCohesion, brandResonance: optics.brandResonance, ambilight: optics.ambilight,
      homePlaque: optics.homePlaque, bottomAura: optics.bottomAura,
      oklchTintStrength: number(advanced.oklchTintStrength, 0, 0.25, previous?.advanced.oklchTintStrength ?? 0.08),
      galleryCurtain: typeof advanced.galleryCurtain === 'boolean' ? advanced.galleryCurtain : previous?.advanced.galleryCurtain ?? true,
      focusSink: typeof advanced.focusSink === 'boolean' ? advanced.focusSink : previous?.advanced.focusSink ?? true,
    },
  }
}

export function normalizeLegacyWallpaperTheme(value: unknown) {
  const theme = typeof value === 'string' ? value.trim().toLowerCase() : ''
  return theme === 'auto' || theme === 'dark' || theme === 'light' ? theme : ''
}

export function readLegacyLightSlotPatch(input: Record<string, unknown>): Record<string, unknown> | undefined {
  return isRecord(input.slots) && isRecord(input.slots.light) ? input.slots.light : undefined
}

export function canonicalWallpaperFavorite(key: string): string {
  const id = key.startsWith('builtin:') ? BUILTIN_ALIASES.get(key.slice(8)) : undefined
  return id ? `builtin:${id}` : key
}

export function upstreamLocalArtworkId(value: string): string {
  const canonicalPath = path.resolve(value.trim())
  const identityPath = process.platform === 'win32' ? canonicalPath.toLowerCase() : canonicalPath
  return `loc_${createHash('sha256').update(identityPath).digest('hex').slice(0, 16)}`
}

function projectArtworkMap(value: unknown, aliases: ReadonlyMap<string, readonly string[]>, allowDeletion = false): unknown {
  if (!isRecord(value)) return value
  const output = { ...value }
  for (const [canonical, candidates] of aliases) {
    // Consume known aliases along with the winner so a reset cannot bring back
    // stale settings the next time this path is selected or the Host reloads.
    for (const key of candidates) {
      if (key === canonical || !Object.hasOwn(output, key)) continue
      if (!Object.hasOwn(output, canonical) && (isRecord(output[key]) || allowDeletion && output[key] === null)) {
        output[canonical] = output[key]
      }
      delete output[key]
    }
  }
  return output
}

function projectArtworkMaps(
  raw: { mediaRecipes?: unknown; mediaPresets?: unknown }, aliases: ReadonlyMap<string, readonly string[]>, allowDeletion = false,
) {
  return { mediaRecipes: projectArtworkMap(raw.mediaRecipes, aliases, allowDeletion),
    mediaPresets: projectArtworkMap(raw.mediaPresets, aliases, allowDeletion) }
}

export interface WorkshopArtworkIdentity {
  id: string
  sceneId?: string
  paths?: readonly string[]
}

export function legacyWorkshopArtwork(light: LegacyLightSlot | undefined): WorkshopArtworkIdentity | undefined {
  const source = light?.source
  if (source?.kind === 'steam' && source.steamId && source.mediaType === 'scene') {
    return { id: source.steamId, sceneId: source.sceneId }
  }
}

/** The scene ID and verified media paths are metadata identities for one Workshop artwork. */
export function workshopArtworkAliases({ id, sceneId, paths = [] }: WorkshopArtworkIdentity): string[] {
  return [...(sceneId && sceneId !== id ? [`steam-scene:${sceneId}`] : []),
    `steam-scene:${id}`, ...paths.filter(Boolean).flatMap(file => [
    `local:${upstreamLocalArtworkId(file)}`, `path:${file.toLowerCase()}`,
  ])]
}

export function projectWorkshopArtworkMaps(
  raw: { mediaRecipes?: unknown; mediaPresets?: unknown }, artwork: readonly WorkshopArtworkIdentity[], allowDeletion = false,
) {
  const aliases = new Map<string, string[]>()
  for (const identity of artwork) {
    const key = `steam:${identity.id}`
    aliases.set(key, [...new Set([...(aliases.get(key) ?? []), ...workshopArtworkAliases(identity)])])
  }
  return projectArtworkMaps(raw, aliases, allowDeletion)
}

function projectBuiltinAliases(raw: Record<string, unknown>, allowDeletion = false): Record<string, unknown> {
  const keys = new Map([...BUILTIN_ALIASES].map(([legacy, canonical]) => [`builtin:${canonical}`, [`builtin:${legacy}`]]))
  const builtinId = typeof raw.builtinId === 'string' ? BUILTIN_ALIASES.get(raw.builtinId) ?? raw.builtinId : raw.builtinId
  return { ...raw, builtinId, ...projectArtworkMaps(raw, keys, allowDeletion) }
}

/** Restore the upstream local aliases under the native canonical path identity. */
export function projectUpstreamLocalArtworkMaps(
  raw: Record<string, unknown>, mediaPath: string, allowDeletion = false,
): Pick<Record<string, unknown>, 'mediaRecipes' | 'mediaPresets'> {
  const aliases = new Map<string, string[]>()
  const add = (candidatePath: string, id?: string) => {
    const canonicalPath = path.resolve(candidatePath.trim())
    const identityPath = process.platform === 'win32' ? canonicalPath.toLowerCase() : canonicalPath
    const nativeKey = `path:${identityPath.toLowerCase()}`
    const candidates = aliases.get(nativeKey) ?? []
    if (id !== undefined && /^[a-zA-Z0-9_-]{4,64}$/.test(id)) candidates.push(`local:${id}`)
    candidates.push(`local:${upstreamLocalArtworkId(candidatePath)}`)
    candidates.push(`path:${candidatePath.trim().toLowerCase()}`, `path:${identityPath.toLowerCase()}`)
    aliases.set(nativeKey, candidates)
  }
  if (isRecord(raw.library) && Array.isArray(raw.library.recent)) {
    const seen = new Set<string>()
    for (const item of raw.library.recent) {
      if (!isRecord(item) || typeof item.path !== 'string' || item.path.trim() === ''
        || item.path.length > 4096 || /[\x00-\x1f\x7f]/.test(item.path)) continue
      const canonicalPath = path.resolve(item.path.trim())
      const identityPath = process.platform === 'win32' ? canonicalPath.toLowerCase() : canonicalPath
      if (seen.has(identityPath)) continue
      seen.add(identityPath)
      add(item.path, typeof item.id === 'string' ? item.id : undefined)
    }
  }
  if (mediaPath.trim() !== '') add(mediaPath)
  return projectArtworkMaps(raw, aliases, allowDeletion)
}

const ARTWORK_PATCH_KEY = /^(?:builtin:[a-z0-9-]{2,48}|local:[a-zA-Z0-9_-]{4,64}|steam:\d{1,16}|steam-scene:\d{1,20}|path:.+)$/

/** Project the upstream map patch onto existing native identities without selecting media. */
export function projectUpstreamArtworkMapPatch(
  raw: Record<string, unknown>, library: unknown, mediaPath: string, workshop: readonly WorkshopArtworkIdentity[] = [],
) {
  const readPatch = (value: unknown): Record<string, unknown> => {
    const patch: Record<string, unknown> = Object.create(null)
    if (!isRecord(value)) return patch
    for (const [key, entry] of Object.entries(value)) {
      if (!isWallpaperRecipeKey(key) || key.trim() !== key || !ARTWORK_PATCH_KEY.test(key)
        || !(entry === null || isRecord(entry))) continue
      const canonical = key.startsWith('path:') ? key.toLowerCase() : key
      if (canonical === key || !Object.hasOwn(patch, canonical)) patch[canonical] = entry
    }
    return patch
  }
  const local = projectUpstreamLocalArtworkMaps(projectBuiltinAliases({
    library, mediaRecipes: readPatch(raw.mediaRecipes), mediaPresets: readPatch(raw.mediaPresets),
  }, true), mediaPath, true)
  const maps = workshop.length ? projectWorkshopArtworkMaps(local, workshop, true) : local
  return { mediaRecipes: isRecord(maps.mediaRecipes) ? maps.mediaRecipes : {},
    mediaPresets: isRecord(maps.mediaPresets) ? maps.mediaPresets : {} }
}

/** Read one regular config file through one descriptor; never edit a bad file. */
export function readWallpaperConfigText(configPath: string, maxBytes = MAX_WALLPAPER_CONFIG_BYTES): string {
  const resolved = assertNoSymlink(configPath)
  const before = fs.lstatSync(resolved)
  let fd: number | undefined
  try {
    fd = fs.openSync(resolved, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0))
    const opened = fs.fstatSync(fd)
    const currentPath = fs.lstatSync(resolved)
    if (!opened.isFile() || opened.nlink > 1 || opened.size <= 0
      || opened.size > maxBytes
      || currentPath.isSymbolicLink() || !currentPath.isFile() || currentPath.nlink > 1
      || before.ino !== opened.ino || before.dev !== opened.dev
      || currentPath.ino !== opened.ino || currentPath.dev !== opened.dev) {
      throw new Error('Unsafe or oversized wallpaper config')
    }
    const buffer = Buffer.allocUnsafe(opened.size)
    let total = 0
    while (total < buffer.length) {
      const count = fs.readSync(fd, buffer, total, buffer.length - total, total)
      if (count <= 0) throw new Error('Incomplete wallpaper config read')
      total += count
    }
    const after = fs.fstatSync(fd)
    if (after.size !== opened.size || after.mtimeMs !== opened.mtimeMs || after.ctimeMs !== opened.ctimeMs) {
      throw new Error('Wallpaper config changed during read')
    }
    return buffer.toString('utf8').replace(/^\uFEFF/, '')
  } finally {
    if (fd !== undefined) fs.closeSync(fd)
  }
}

/** Apply the same byte limit before starting an atomic write or publishing state. */
export function serializeWallpaperConfig(config: unknown): string {
  const text = JSON.stringify(config, null, 2)
  if (Buffer.byteLength(text, 'utf8') > MAX_WALLPAPER_CONFIG_BYTES) {
    throw new Error(`Wallpaper config exceeds ${MAX_WALLPAPER_CONFIG_BYTES} bytes limit`)
  }
  return text
}
