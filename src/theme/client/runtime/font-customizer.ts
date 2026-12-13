/**
 * Applies custom chat/code fonts and programming ligatures via an isolated
 * `<style id="ag-prism-custom-fonts-style">` element without touching icon fonts.
 * Includes a safe `window.queryLocalFonts()` wrapper with graceful fallback.
 * Source: RMvdesi / Obsidian Prism, src/runtime/font-customizer.js,
 * commit 6a8919dd41ee5db907692d79cbf7094f18787456 (GPL-3.0-only).
 * Copyright (C) 2026 RMvdesi. Modified 2026-12-12: native style ownership
 * and single-family local enumeration; Harness retains UI/terminal ownership.
 */

import { buildCustomFontsCss } from '../../shared/fonts.ts'
import type { PrismSettings } from '../../shared/schema.ts'

/** DOM element id of the Prism custom-fonts stylesheet. */
export const CUSTOM_FONTS_STYLE_ID = 'ag-prism-custom-fonts-style'

interface LocalFontMetadata {
  family?: string
}

type QueryLocalFontsFn = () => Promise<readonly LocalFontMetadata[]>

/** Result of an explicit local-font request, after filtering unsafe family names. */
export interface LocalFontQueryResult {
  status: 'unsupported' | 'denied' | 'empty' | 'success' | 'error'
  families: string[]
}

// Local font metadata contains one family name, not a custom font-family list.
const UNSAFE_LOCAL_FONT_RE = /[;{}()\\<>`$\r\n\0\x01-\x1f\x7f]|url\s*\(|expression\s*\(|@import|@charset|@font-face|@media|@layer|javascript:|data:/i
const SAFE_LOCAL_FONT_RE = /^[\p{L}\p{N} ._-]+$/u

/**
 * Synchronize or remove `<style id="ag-prism-custom-fonts-style">` in `<head>`.
 * @param doc - Target Document.
 * @param settings - Current Prism settings.
 */
export function syncCustomFontsStyle(doc: Document, settings: PrismSettings): void {
  const existing = doc.getElementById(CUSTOM_FONTS_STYLE_ID)
  if (!settings.enabled) {
    existing?.remove()
    return
  }

  const css = buildCustomFontsCss(
    settings.chatFont,
    settings.chatFontCustom,
    settings.codeFont,
    settings.codeFontCustom,
    settings.codeLigatures,
  )

  if (css.length === 0) {
    existing?.remove()
    return
  }

  const host = doc.head ?? doc.documentElement
  if (!host) return
  const styleEl = existing ?? doc.createElement('style')
  if (!existing) styleEl.id = CUSTOM_FONTS_STYLE_ID
  if (styleEl.textContent !== css) styleEl.textContent = css
  // Keep the user's custom.css last even when the preview is enabled later.
  if (styleEl.parentNode !== host) host.insertBefore(styleEl, host.querySelector(':scope > style[data-prism-custom-css]'))
}

/**
 * Remove the Prism custom fonts stylesheet if present.
 * @param doc - Target Document.
 */
export function clearCustomFontsStyle(doc: Document): void {
  doc.getElementById(CUSTOM_FONTS_STYLE_ID)?.remove()
}

/**
 * Safely query locally installed font families via `window.queryLocalFonts()`.
 * Distinguishes missing API, blocked access, an empty safe list and runtime errors.
 * @param win - Window-like host object.
 * @returns Request status and deduplicated sorted sanitized font family names.
 */
export async function queryLocalFontFamilies(
  win: { queryLocalFonts?: QueryLocalFontsFn } | undefined,
): Promise<LocalFontQueryResult> {
  if (typeof win?.queryLocalFonts !== 'function') return { status: 'unsupported', families: [] }
  try {
    const fonts = await win.queryLocalFonts()
    const families = new Map<string, string>()
    for (const font of fonts) {
      const family = typeof font?.family === 'string' ? font.family.trim() : ''
      if (!family || UNSAFE_LOCAL_FONT_RE.test(family) || !SAFE_LOCAL_FONT_RE.test(family)) continue
      const key = family.toLowerCase()
      if (!families.has(key)) families.set(key, family)
    }
    const sorted = [...families.values()].sort((a, b) => a.localeCompare(b))
    return { status: sorted.length > 0 ? 'success' : 'empty', families: sorted }
  } catch (error) {
    // SecurityError includes policy/context restrictions; other failures are not permission denials.
    const name = error !== null && typeof error === 'object' && 'name' in error ? error.name : undefined
    return { status: name === 'NotAllowedError' || name === 'SecurityError' ? 'denied' : 'error', families: [] }
  }
}

/** List-only contract for embedded callers that have no feedback UI. */
export async function queryLocalFontsSafe(win: { queryLocalFonts?: QueryLocalFontsFn } | undefined): Promise<string[]> {
  return (await queryLocalFontFamilies(win)).families
}

export type FontField = 'chatFontCustom' | 'codeFontCustom'

/** Compose transient edits with the newest native snapshot, including theme/ligature changes. */
export function createFontPreview(doc: Document, read: () => PrismSettings) {
  const drafts = new Map<FontField, { value: string }>()
  let disposed = false
  function sync(settings = read()): void {
    if (disposed) return
    const patch: Partial<PrismSettings> = {}
    for (const [field, draft] of drafts) {
      if (settings.enabled && settings[field === 'chatFontCustom' ? 'chatFont' : 'codeFont'] === 'custom') patch[field] = draft.value
      else drafts.delete(field)
    }
    syncCustomFontsStyle(doc, { ...settings, ...patch })
  }
  return {
    sync,
    preview(field: FontField, value: string) {
      if (disposed) return () => {}
      const lease = { value }
      drafts.set(field, lease)
      sync()
      return () => {
        if (drafts.get(field) !== lease) return
        drafts.delete(field)
        sync()
      }
    },
    destroy() { disposed = true; drafts.clear(); clearCustomFontsStyle(doc) },
  }
}
