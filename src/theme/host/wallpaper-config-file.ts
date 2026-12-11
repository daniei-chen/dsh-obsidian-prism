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
import { STEAM_WORKSHOP_ID } from '../shared/wallpaper-workshop.ts'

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
  return { kind, builtinId, rawKind, path: source.path, steamId: source.steamId }
}

// recipe-store.mjs applies these tuples on an explicit nested dark-slot preset.
const UPSTREAM_DARK_RECIPE_PROFILES = {
  focus: { opacity: 0.2, blurPx: 10, zonalReadingMask: 0.92, zonalSidebarTrans: 0.72 },
  balanced: { opacity: 0.36, blurPx: 6, zonalReadingMask: 0.86, zonalSidebarTrans: 0.64 },
  airy: { opacity: 0.56, blurPx: 2, zonalReadingMask: 0.78, zonalSidebarTrans: 0.48 },
} as const

const SLOT_RECIPE_FIELDS = ['stage', 'directorMood', 'fit', 'vibe'] as const
const SLOT_ADVANCED_FIELDS = ['wcagLock', 'mascotResonance', 'focalMode', 'depthSandwich', 'filmGrain',
  'zonalReadingMask', 'zonalSidebarTrans', 'surfaceCohesion', 'selectedSwatchIndex',
  'brandResonance', 'ambilight', 'homePlaque', 'bottomAura'] as const

/** Project explicit beta.10 slot edits through the native service's normal validation and revision checks. */
export function projectUpstreamWallpaperPatch(raw: Record<string, unknown>, activeSource: 'local' | 'builtin') {
  const slots = isRecord(raw.slots) ? raw.slots : undefined
  const direct = Object.hasOwn(raw, 'slot')
  if (!slots && !direct) return { payload: raw, presetTouched: false, implicitExposure: false, implicitBlur: false }
  const payload = { ...raw }
  const blocks: Record<string, unknown>[] = []
  if (slots) {
    for (const field of ['opacity', 'exposure', 'blurPx', 'preset', 'bottomAura', ...SLOT_RECIPE_FIELDS]) delete payload[field]
    if (isRecord(slots.dark)) blocks.push(slots.dark)
  }
  if (direct) blocks.push(isRecord(raw.patch) ? raw.patch : raw)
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
    for (const field of SLOT_ADVANCED_FIELDS) {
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
  if (!isRecord(raw.slots)) {
    const legacyPath = typeof raw.path === 'string' ? raw.path.trim() : ''
    const mediaPath = typeof raw.mediaPath === 'string' && (raw.source !== undefined || raw.mediaPath.trim())
      ? raw.mediaPath : legacyPath
    return projectBuiltinAliases({ ...raw, mediaPath })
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
    enabled: raw.enabled === true && (nativeSource === 'builtin' || mediaPath !== ''),
  }
  return projectBuiltinAliases(projected)
}

/** Preserve a distinct inactive beta.10 slot as artwork data in Harness's single appearance. */
export function readInactiveUpstreamWallpaper(raw: Record<string, unknown>) {
  if (!isRecord(raw.slots) || !isRecord(raw.slots.light)) return
  const light = raw.slots.light
  const source = upstreamSlotSource(light, 'daylight-blinds')
  if (!isRecord(light.source) || source.kind === 'local' && typeof source.path !== 'string'
    || source.kind === 'steam' && (typeof source.steamId !== 'string' || !STEAM_WORKSHOP_ID.test(source.steamId.trim()))
    || source.kind === 'builtin' && source.rawKind && source.rawKind !== 'builtin') return
  const advanced = isRecord(light.advanced) ? light.advanced : {}
  return {
    kind: source.kind,
    builtinId: BUILTIN_ALIASES.get(source.builtinId) ?? source.builtinId,
    path: typeof source.path === 'string' ? source.path.trim() : '',
    steamId: typeof source.steamId === 'string' ? source.steamId.trim() : '',
    appearance: {
      opacity: light.exposure, blurPx: light.blurPx, stage: light.stage, directorMood: light.directorMood ?? light.mood,
      focalMode: advanced.focalMode, depthSandwich: advanced.depthSandwich, selectedSwatchIndex: advanced.selectedSwatchIndex,
      fit: light.fit, dimOverlay: light.dimOverlay,
    },
  }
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

function projectArtworkMap(value: unknown, aliases: ReadonlyMap<string, readonly string[]>): unknown {
  if (!isRecord(value)) return value
  const output = { ...value }
  for (const [canonical, candidates] of aliases) {
    // Consume known aliases along with the winner so a reset cannot bring back
    // stale settings the next time this path is selected or the Host reloads.
    for (const key of candidates) {
      if (key === canonical || !Object.hasOwn(output, key)) continue
      if (!Object.hasOwn(output, canonical) && isRecord(output[key])) output[canonical] = output[key]
      delete output[key]
    }
  }
  return output
}

function projectBuiltinAliases(raw: Record<string, unknown>): Record<string, unknown> {
  const keys = new Map([...BUILTIN_ALIASES].map(([legacy, canonical]) => [`builtin:${canonical}`, [`builtin:${legacy}`]]))
  const builtinId = typeof raw.builtinId === 'string' ? BUILTIN_ALIASES.get(raw.builtinId) ?? raw.builtinId : raw.builtinId
  return { ...raw, builtinId,
    mediaRecipes: projectArtworkMap(raw.mediaRecipes, keys), mediaPresets: projectArtworkMap(raw.mediaPresets, keys) }
}

/** Restore the upstream local aliases under the native canonical path identity. */
export function projectUpstreamLocalArtworkMaps(
  raw: Record<string, unknown>, mediaPath: string,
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
  return { mediaRecipes: projectArtworkMap(raw.mediaRecipes, aliases), mediaPresets: projectArtworkMap(raw.mediaPresets, aliases) }
}

/** Read one regular config file through one descriptor; never edit a bad file. */
export function readWallpaperConfigText(configPath: string): string {
  const resolved = assertNoSymlink(configPath)
  const before = fs.lstatSync(resolved)
  let fd: number | undefined
  try {
    fd = fs.openSync(resolved, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0))
    const opened = fs.fstatSync(fd)
    const currentPath = fs.lstatSync(resolved)
    if (!opened.isFile() || opened.nlink > 1 || opened.size <= 0
      || opened.size > MAX_WALLPAPER_CONFIG_BYTES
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
