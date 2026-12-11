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

export const MAX_WALLPAPER_CONFIG_BYTES = 1024 * 1024

const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value)
const UPSTREAM_BUILTIN_IDS = new Set([
  'obsidian-caustics', 'daylight-blinds', 'liquid-mica', 'obsidian-facets', 'monolith-meridian',
])

/** Project beta.10's stored V1/V2 data onto native fields without installing its theme owner. */
export function projectUpstreamWallpaperConfig(raw: Record<string, unknown>): Record<string, unknown> {
  if (!isRecord(raw.slots)) return projectBuiltinAliases(raw)
  const slots = raw.slots
  let dark = isRecord(slots.dark) ? slots.dark : {}
  const light = isRecord(slots.light) ? slots.light : {}
  const darkSource = isRecord(dark.source) ? dark.source : {}
  const lightSource = isRecord(light.source) ? light.source : {}
  const darkKind = ['builtin', 'local', 'steam'].includes(String(darkSource.kind)) ? darkSource.kind : 'builtin'
  const darkBuiltinId = typeof darkSource.builtinId === 'string' && UPSTREAM_BUILTIN_IDS.has(darkSource.builtinId)
    ? darkSource.builtinId : 'obsidian-caustics'
  const darkIsDefault = (darkKind === 'builtin' && darkBuiltinId === 'obsidian-caustics'
    && !dark.mediaType
    && (!Object.hasOwn(darkSource, 'kind') || darkSource.kind === 'builtin'))
  const lightKind = ['builtin', 'local', 'steam'].includes(String(lightSource.kind)) ? lightSource.kind : 'builtin'
  const lightBuiltinId = typeof lightSource.builtinId === 'string' && UPSTREAM_BUILTIN_IDS.has(lightSource.builtinId)
    ? lightSource.builtinId : 'daylight-blinds'
  const lightHasCustom = isRecord(slots.light) && (lightKind !== 'builtin'
    || (lightBuiltinId !== 'daylight-blinds' && lightBuiltinId !== 'obsidian-caustics'))
  let originSlot: 'dark' | 'light' = 'dark'
  if (raw.singleSlotMigrated !== true && darkIsDefault && lightHasCustom) {
    dark = light
    originSlot = 'light'
  }

  const source = isRecord(dark.source) ? dark.source : {}
  const kind = ['builtin', 'local', 'steam'].includes(String(source.kind)) ? source.kind : 'builtin'
  const rawBuiltinId = typeof source.builtinId === 'string' && UPSTREAM_BUILTIN_IDS.has(source.builtinId)
    ? source.builtinId : originSlot === 'light' ? 'daylight-blinds' : 'obsidian-caustics'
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

function projectBuiltinAliases(raw: Record<string, unknown>): Record<string, unknown> {
  const aliases: Record<string, string> = { 'obsidian-facets': 'obsidian-caustics', 'monolith-meridian': 'liquid-mica' }
  const builtinId = typeof raw.builtinId === 'string' && Object.hasOwn(aliases, raw.builtinId)
    ? aliases[raw.builtinId] : undefined
  if (builtinId === undefined) return raw
  const key = `builtin:${raw.builtinId}`
  const canonical = `builtin:${builtinId}`
  const recipes = isRecord(raw.mediaRecipes) ? { ...raw.mediaRecipes } : raw.mediaRecipes
  const presets = isRecord(raw.mediaPresets) ? { ...raw.mediaPresets } : raw.mediaPresets
  if (isRecord(recipes) && Object.hasOwn(recipes, key) && !Object.hasOwn(recipes, canonical)) recipes[canonical] = recipes[key]
  if (isRecord(presets) && Object.hasOwn(presets, key) && !Object.hasOwn(presets, canonical)) presets[canonical] = presets[key]
  return { ...raw, builtinId, mediaRecipes: recipes, mediaPresets: presets }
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
    candidates.push(`local:loc_${createHash('sha256').update(identityPath).digest('hex').slice(0, 16)}`)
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
  const project = (value: unknown): unknown => {
    if (!isRecord(value)) return value
    const output = { ...value }
    for (const [nativeKey, candidates] of aliases) {
      if (Object.hasOwn(output, nativeKey)) continue
      const selected = candidates.find(key => Object.hasOwn(value, key))
      if (selected !== undefined) output[nativeKey] = value[selected]
    }
    return output
  }
  return { mediaRecipes: project(raw.mediaRecipes), mediaPresets: project(raw.mediaPresets) }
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
