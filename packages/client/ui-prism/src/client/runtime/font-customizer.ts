/**
 * Applies custom chat/code fonts and programming ligatures via an isolated
 * `<style id="ag-prism-custom-fonts-style">` element without touching icon fonts.
 * Includes a safe `window.queryLocalFonts()` wrapper with graceful fallback.
 */

import { buildCustomFontsCss, sanitizeCustomFontInput } from '../../shared/fonts.ts'
import type { PrismSettings } from '../../shared/schema.ts'

/** DOM element id of the Prism custom-fonts stylesheet. */
export const CUSTOM_FONTS_STYLE_ID = 'ag-prism-custom-fonts-style'

interface LocalFontMetadata {
  family?: string
}

type QueryLocalFontsFn = () => Promise<readonly LocalFontMetadata[]>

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

  const styleEl = existing ?? doc.createElement('style')
  styleEl.id = CUSTOM_FONTS_STYLE_ID
  styleEl.textContent = css
  if (!styleEl.isConnected) {
    doc.head.appendChild(styleEl)
  }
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
  if (win?.queryLocalFonts === undefined) return []
  try {
    const fonts = await win.queryLocalFonts()
    const families = new Set<string>()
    for (const font of fonts) {
      if (typeof font.family !== 'string') continue
      const clean = sanitizeCustomFontInput(font.family)
      for (const fam of clean.families) {
        families.add(fam)
      }
    }
    return [...families].sort((a, b) => a.localeCompare(b))
  } catch {
    return []
  }
}
