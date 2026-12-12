// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 RMvdesi (https://github.com/RMvdesi/obsidian-prism).
// Ported from RMvdesi/obsidian-prism@6a8919dd41ee5db907692d79cbf7094f18787456:
// vendor/wallpaper/runtime-curator.js (sanitize/save/apply/reset recipes) and
// vendor/wallpaper/optics-dna.js (computeMediaKey), media-preset-store.mjs
// and media-preset-lifecycle.mjs (per-artwork framing and smart defaults).
// Reset actions follow vendor/wallpaper/wallpaper-actions-helper.mjs.
// Modified 2026-12-09: portable TypeScript, own data properties, strict finite
// numbers/booleans, prototype-safe bounded maps, and native configuration mapping.
// Native opacity stores upstream exposure and keeps the default for legacy recipes.
// Flat native optical fields replace upstream slots/advanced. Feature switches,
// source selection, library state and conversation surfaces are never recipes.

import { WALLPAPER_OPTICS_DEFAULTS, type WallpaperOptics } from './wallpaper-optics.ts'
import { STEAM_WORKSHOP_ID } from './wallpaper-workshop.ts'

export interface WallpaperRecipeValues extends Pick<WallpaperOptics,
  'stage' | 'directorMood' | 'depthSandwich' | 'focalMode' | 'selectedSwatchIndex'> {
  opacity: number
  blurPx: number
}

export interface WallpaperRecipe extends WallpaperRecipeValues {
  customized: boolean
  updatedAt: number
}

export type WallpaperMediaRecipes = Record<string, WallpaperRecipe>
export type WallpaperFraming = { fit?: 'cover' | 'contain'; dimOverlay?: number }
export const WALLPAPER_PRESET_OPTICS = ['opacity', 'blurPx', 'stage', 'directorMood'] as const
type WallpaperPresetOptics = Pick<WallpaperRecipeValues, (typeof WALLPAPER_PRESET_OPTICS)[number]>
export const WALLPAPER_LEGACY_FRAME_FIELDS = [
  ['scale', 0.5, 2.5, 2], ['sat', 0, 2, 2], ['focalX', 0, 1, 3], ['focalY', 0, 1, 3],
] as const
export type WallpaperLegacyFraming = Partial<Record<(typeof WALLPAPER_LEGACY_FRAME_FIELDS)[number][0], number>>
export type WallpaperMediaPresets = Record<string, WallpaperFraming & Partial<WallpaperPresetOptics> &
  WallpaperLegacyFraming & { updatedAt: number; exposure?: number; convOverlay?: number | null }>

export const MAX_WALLPAPER_RECIPES = 64
export const MAX_WALLPAPER_RECIPE_KEY_LENGTH = 320
export const MAX_WALLPAPER_EXPOSURE = 0.95
export const WALLPAPER_RECIPE_KEYS = [
  'stage', 'directorMood', 'depthSandwich', 'opacity', 'blurPx', 'focalMode', 'selectedSwatchIndex',
] as const satisfies readonly (keyof WallpaperRecipeValues)[]

export const WALLPAPER_RECIPE_DEFAULTS: Readonly<WallpaperRecipeValues> = Object.freeze({
  stage: WALLPAPER_OPTICS_DEFAULTS.stage,
  directorMood: WALLPAPER_OPTICS_DEFAULTS.directorMood,
  depthSandwich: WALLPAPER_OPTICS_DEFAULTS.depthSandwich,
  opacity: 0.28,
  blurPx: 4,
  focalMode: WALLPAPER_OPTICS_DEFAULTS.focalMode,
  selectedSwatchIndex: WALLPAPER_OPTICS_DEFAULTS.selectedSwatchIndex,
})

/** Upstream dark-slot artwork defaults projected onto the supported native fields. */
export const WALLPAPER_SMART_PRESET = Object.freeze({
  ...WALLPAPER_RECIPE_DEFAULTS, opacity: 0.36, blurPx: 0, fit: 'cover' as const, dimOverlay: 0.45,
})

export const WALLPAPER_FIELD_DEFAULTS = Object.freeze({
  ...WALLPAPER_SMART_PRESET,
  zonalReadingMask: WALLPAPER_OPTICS_DEFAULTS.zonalReadingMask,
  zonalSidebarTrans: WALLPAPER_OPTICS_DEFAULTS.zonalSidebarTrans,
  adaptiveTint: WALLPAPER_OPTICS_DEFAULTS.adaptiveTint,
  preset: WALLPAPER_OPTICS_DEFAULTS.preset,
  brandResonance: WALLPAPER_OPTICS_DEFAULTS.brandResonance,
  mascotResonance: WALLPAPER_OPTICS_DEFAULTS.mascotResonance,
  bottomAura: WALLPAPER_OPTICS_DEFAULTS.bottomAura,
  pauseOnBlur: true,
  convOverlay: null,
})

export type WallpaperResetField = keyof typeof WALLPAPER_FIELD_DEFAULTS

/** Accept the upstream RPC's slot aliases while keeping reset fields explicit. */
export function resolveWallpaperResetField(field: unknown): WallpaperResetField | undefined {
  if (typeof field !== 'string') return
  const name = field.replace(/^wp\./, '').replace(/^advanced\./, '')
  const key = name === 'exposure' ? 'opacity' : name
  if (Object.hasOwn(WALLPAPER_FIELD_DEFAULTS, key)) return key as WallpaperResetField
}

const FORBIDDEN_RECIPE_KEYS = new Set(['__proto__', 'constructor', 'prototype'])

function record(raw: unknown): Record<string, unknown> | undefined {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return undefined
  const prototype: unknown = Object.getPrototypeOf(raw)
  return prototype === null || prototype === Object.prototype ? raw as Record<string, unknown> : undefined
}

/** Configuration is data: inherited properties and accessors cannot supply values. */
function own(raw: Record<string, unknown> | undefined, key: string): unknown {
  const descriptor = raw === undefined ? undefined : Object.getOwnPropertyDescriptor(raw, key)
  return descriptor !== undefined && 'value' in descriptor ? descriptor.value : undefined
}

function finite(raw: unknown, min: number, max: number, decimals: number): number | undefined {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return undefined
  const factor = 10 ** decimals
  return Math.round(Math.min(max, Math.max(min, raw)) * factor) / factor
}

export function projectWallpaperRecipeEdits(raw: unknown): Partial<WallpaperRecipeValues> {
  const input = record(raw)
  const advanced = record(own(input, 'advanced'))
  const patch: Partial<WallpaperRecipeValues> = {}
  const stage = own(input, 'stage')
  if (stage === 'melt' || stage === 'island' || stage === 'aperture') patch.stage = stage
  const mood = own(input, 'directorMood')
  const normalizedMood = typeof mood === 'string' ? mood.trim().toLowerCase() : ''
  if (normalizedMood === 'auto' || normalizedMood === 'editorial' || normalizedMood === 'focus' || normalizedMood === 'immersive') {
    patch.directorMood = normalizedMood
  }
  const sandwich = own(input, 'depthSandwich') ?? own(advanced, 'depthSandwich')
  if (sandwich === 'auto' || sandwich === true) patch.depthSandwich = 'auto'
  if (sandwich === 'off' || sandwich === false) patch.depthSandwich = 'off'
  const focal = own(input, 'focalMode') ?? own(advanced, 'focalMode')
  if (focal === 'auto' || focal === 'left' || focal === 'center' || focal === 'right') patch.focalMode = focal
  // An explicit native opacity takes precedence over the upstream exposure alias.
  const opacity = finite(own(input, 'opacity') ?? own(input, 'exposure'), 0.05, MAX_WALLPAPER_EXPOSURE, 2)
  if (opacity !== undefined) patch.opacity = opacity
  const blur = finite(own(input, 'blurPx'), 0, 24, 0)
  if (blur !== undefined) patch.blurPx = blur
  const swatch = own(input, 'selectedSwatchIndex') ?? own(advanced, 'selectedSwatchIndex')
  if (typeof swatch === 'number' && Number.isFinite(swatch)) {
    patch.selectedSwatchIndex = Math.floor(Math.min(3, Math.max(0, swatch)))
  }
  return patch
}

/** Invalid or absent edits retain the supplied native values, without coercion. */
export function normalizeWallpaperRecipeValues(
  raw: unknown, fallback: Readonly<WallpaperRecipeValues> = WALLPAPER_RECIPE_DEFAULTS,
): WallpaperRecipeValues {
  return {
    stage: fallback.stage, directorMood: fallback.directorMood, depthSandwich: fallback.depthSandwich,
    opacity: fallback.opacity, blurPx: fallback.blurPx, focalMode: fallback.focalMode,
    selectedSwatchIndex: fallback.selectedSwatchIndex,
    ...projectWallpaperRecipeEdits(raw),
  }
}

/** Recognize explicit valid edits, including an edit that confirms the current value. */
export function hasWallpaperRecipeEdits(raw: unknown): boolean {
  return Object.keys(projectWallpaperRecipeEdits(raw)).length > 0
}

/** Normalize a persisted entry; truthy strings cannot claim user customization. */
export function sanitizeRecipeEntry(raw: unknown, previous?: WallpaperRecipe, editedAt = 0): WallpaperRecipe | null {
  const input = record(raw)
  if (input === undefined) return null
  const timestamp = own(input, 'updatedAt')
  const customized = own(input, 'customized')
  return {
    ...normalizeWallpaperRecipeValues(input, previous ?? (editedAt ? WALLPAPER_SMART_PRESET : WALLPAPER_RECIPE_DEFAULTS)),
    customized: typeof customized === 'boolean' ? customized : previous?.customized ?? false,
    updatedAt: typeof timestamp === 'number' && Number.isFinite(timestamp) && timestamp >= 0
      ? Math.min(Number.MAX_SAFE_INTEGER, Math.floor(timestamp)) : editedAt || previous?.updatedAt || 0,
  }
}

export function isWallpaperRecipeKey(key: unknown): key is string {
  return typeof key === 'string' && key.trim() !== '' && key.length <= MAX_WALLPAPER_RECIPE_KEY_LENGTH
    && !FORBIDDEN_RECIPE_KEYS.has(key) && !/[\x00-\x1f\x7f]/.test(key)
}

/** Inspect only the active recipe's own customization flag from a Host snapshot. */
export function isWallpaperRecipeCustomized(recipes: unknown, key: string): boolean {
  return isWallpaperRecipeKey(key) && own(record(own(record(recipes), key)), 'customized') === true
}

function sanitizeMediaMap<T extends { updatedAt: number }>(
  sanitize: (input: unknown, previous?: T, editedAt?: number) => T | null, raw: unknown, previous?: unknown,
  editedAt?: number,
): Record<string, T> {
  const output: Record<string, T> = Object.create(null)
  for (const value of [previous, raw]) {
    const input = record(value)
    if (input === undefined) continue
    for (const key of Object.keys(input)) {
      if (!isWallpaperRecipeKey(key)) continue
      const entry = own(input, key)
      if (entry === null) delete output[key]
      else {
        const clean = sanitize(entry, output[key], value === raw ? editedAt : undefined)
        if (clean === null) continue
        // A later patch wins ties, even when multiple edits share a millisecond.
        delete output[key]
        output[key] = clean
      }
    }
  }
  const keys = Object.keys(output)
  if (keys.length > MAX_WALLPAPER_RECIPES) {
    keys.reverse().sort((a, b) => output[b].updatedAt - output[a].updatedAt)
    for (const key of keys.slice(MAX_WALLPAPER_RECIPES)) delete output[key]
  }
  return output
}

/** Merge upstream-style patches/null deletions into a detached map, retaining at most 64 entries. */
export function sanitizeMediaRecipesMap(raw: unknown, previous?: unknown, editedAt?: number): WallpaperMediaRecipes {
  return sanitizeMediaMap(sanitizeRecipeEntry, raw, previous, editedAt)
}

/** Store explicit media framing edits. Conversation opacity remains a view preference. */
export function normalizeWallpaperFraming(raw: unknown): WallpaperFraming {
  const input = record(raw)
  const fit = own(input, 'fit')
  const dimOverlay = finite(own(input, 'dimOverlay'), 0, 0.85, 2)
  const framing: WallpaperFraming = {}
  if (fit === 'cover' || fit === 'contain') framing.fit = fit
  if (dimOverlay !== undefined) framing.dimOverlay = dimOverlay
  return framing
}

/** beta.10 applies saved preset tuning after the artwork recipe on source changes. */
export function normalizeWallpaperPresetAppearance(raw: unknown): WallpaperFraming & Partial<WallpaperPresetOptics> {
  const input = record(raw)
  const mood = own(input, 'mood') ?? own(input, 'directorMood')
  const stage = own(input, 'stage')
  const exposure = finite(own(input, 'exposure'), 0.05, MAX_WALLPAPER_EXPOSURE, 2)
  const recipe = projectWallpaperRecipeEdits({
    opacity: exposure ?? own(input, 'opacity'),
    blurPx: own(input, 'blurPx'),
    stage: typeof stage === 'string' ? stage.trim().toLowerCase() : undefined,
    directorMood: mood,
  })
  return { ...normalizeWallpaperFraming(input), ...recipe }
}

/** Stored by beta.10's preset lifecycle. The runtime computes its own composition. */
export function normalizeWallpaperLegacyFraming(raw: unknown): WallpaperLegacyFraming {
  const input = record(raw)
  const framing: WallpaperLegacyFraming = {}
  for (const [key, minimum, maximum, decimals] of WALLPAPER_LEGACY_FRAME_FIELDS) {
    const value = finite(own(input, key), minimum, maximum, decimals)
    if (value !== undefined) framing[key] = value
  }
  return framing
}

export function sanitizeWallpaperMediaPresets(raw: unknown, previous?: unknown, editedAt?: number): WallpaperMediaPresets {
  return sanitizeMediaMap((input, existing: WallpaperMediaPresets[string] | undefined, editedAt) => {
    const fields = record(input)
    if (!fields) return null
    const appearance = normalizeWallpaperPresetAppearance(fields)
    const legacyOpacity = finite(own(fields, 'opacity'), 0.05, MAX_WALLPAPER_EXPOSURE, 2)
    const exposure = finite(own(fields, 'exposure'), 0.05, MAX_WALLPAPER_EXPOSURE, 2)
    const rawConvOverlay = own(fields, 'convOverlay')
    const convOverlay = rawConvOverlay === null || rawConvOverlay === '' ? null : finite(rawConvOverlay, 0, 1, 2)
    const framing = normalizeWallpaperLegacyFraming(fields)
    if (!existing && !Object.keys(appearance).length && !Object.keys(framing).length && convOverlay === undefined) return null
    const updatedAt = finite(own(fields, 'updatedAt'), 0, Number.MAX_SAFE_INTEGER, 0)
      ?? editedAt ?? existing?.updatedAt ?? 0
    return { ...existing, ...appearance, ...framing,
      ...(legacyOpacity !== undefined || exposure !== undefined
        ? { opacity: legacyOpacity ?? exposure, exposure: exposure ?? legacyOpacity } : {}),
      ...(convOverlay !== undefined ? { convOverlay } : {}), updatedAt }
  }, raw, previous, editedAt)
}

/**
 * Upstream identity only, never a media URL or permission to access a resource.
 * Accepts a source or slot with source: { kind, builtinId, assetId, path, steamId }.
 * Local paths use upstream trim/lowercase semantics; the Host validates and
 * canonicalizes paths before mapping them. Slot/theme does not partition recipes.
 */
export function computeMediaKey(slotOrSource: unknown, slotKeyOrIsLight: string | boolean = 'dark'): string {
  const input = record(slotOrSource)
  const source = record(own(input, 'source')) ?? input
  const kind = own(source, 'kind')
  const text = (key: string): string => {
    const value = own(source, key)
    return typeof value === 'string' ? value.trim() : ''
  }
  if (kind === 'steam' && text('steamId')) return `steam:${text('steamId')}`
  if (kind === 'local') return text('assetId') ? `local:${text('assetId')}` : `path:${text('path').toLowerCase()}`
  if (kind === 'none') return 'none'
  const isLight = typeof slotKeyOrIsLight === 'string' ? slotKeyOrIsLight === 'light' : slotKeyOrIsLight
  return `builtin:${text('builtinId') || (isLight ? 'daylight-blinds' : 'obsidian-caustics')}`
}

/** Flat native source/builtinId/mediaPath → upstream source identity; an empty local slot has no recipe. */
export function computeWallpaperMediaKey(config: {
  source: string; builtinId?: string; mediaPath?: string; steamSceneId?: string; steamArtworkId?: string
}): string {
  if (config.source === 'local' && !config.mediaPath?.trim()) return ''
  if (config.source !== 'local' && config.source !== 'builtin') return ''
  const steamId = config.steamSceneId || config.steamArtworkId
  if (config.source === 'local' && steamId && STEAM_WORKSHOP_ID.test(steamId)) {
    return computeMediaKey({ kind: 'steam', steamId })
  }
  return computeMediaKey({ kind: config.source, builtinId: config.builtinId, path: config.mediaPath })
}
