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
  if (styleEl.parentNode !== host) host.appendChild(styleEl)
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
 * Returns a deduplicated sorted list (or empty array if unsupported or denied).
 * @param win - Window-like host object.
 * @returns Deduplicated sorted array of sanitized font family names.
 */
export async function queryLocalFontsSafe(
  win: { queryLocalFonts?: QueryLocalFontsFn } | undefined,
): Promise<string[]> {
  if (typeof win?.queryLocalFonts !== 'function') return []
  try {
    const fonts = await win.queryLocalFonts()
    const families = new Map<string, string>()
    for (const font of fonts) {
      const family = typeof font?.family === 'string' ? font.family.trim() : ''
      if (!family || UNSAFE_LOCAL_FONT_RE.test(family) || !SAFE_LOCAL_FONT_RE.test(family)) continue
      const key = family.toLowerCase()
      if (!families.has(key)) families.set(key, family)
    }
    return [...families.values()].sort((a, b) => a.localeCompare(b))
  } catch {
    return []
  }
}
