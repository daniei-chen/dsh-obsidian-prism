/**
 * Font presets, CSS font-family injection sanitizer, and isolated custom font
 * stylesheet builder for `@deepseek-ai/dsh-client-ui-prism`.
 * Sanitizer adapted from RMvdesi / Obsidian Prism, src/runtime/font-customizer.js,
 * commit 6a8919dd41ee5db907692d79cbf7094f18787456 (GPL-3.0-only).
 * Copyright (C) 2026 RMvdesi. Modified 2026-12-12: native validation warnings,
 * generic-family semantics and code fallback ownership are preserved.
 */

/** Built-in chat body font preset identifiers. */
export const CHAT_FONT_PRESETS = ['default', 'system-sans', 'noto-sans', 'inter', 'harmony', 'custom'] as const

/** Supported chat body font preset id. */
export type ChatFontPreset = typeof CHAT_FONT_PRESETS[number]

/** Built-in monospace code font preset identifiers. */
export const CODE_FONT_PRESETS = ['default', 'jetbrains', 'cascadia', 'sfmono', 'custom'] as const

/** Supported monospace code font preset id. */
export type CodeFontPreset = typeof CODE_FONT_PRESETS[number]

/** Maximum allowed length of user-supplied custom font input. */
export const MAX_CUSTOM_FONT_LENGTH = 160

/** Maximum number of font families accepted in a custom font list. */
export const MAX_CUSTOM_FONT_FAMILIES = 8

/** Default DSH/Prism UI sans fallback stack. */
export const DEFAULT_UI_FONT_STACK = "'Google Sans Flex','Google Sans','Google Sans Text','Inter','Segoe UI Variable','PingFang SC','Noto Sans SC','Microsoft YaHei UI',system-ui,sans-serif"

/** Default monospace fallback stack (omits bare `monospace` tail unless appended safely). */
export const DEFAULT_CODE_FALLBACK = "Consolas,'Liberation Mono',Menlo,ui-monospace,monospace"

/** Default code font stack when ligatures are disabled. */
export const DEFAULT_CODE_FONT_STACK = `var(--editor-font-family,'Google Sans Code','Cascadia Code',${DEFAULT_CODE_FALLBACK})`

/** Default code font stack when ligatures are enabled. */
export const DEFAULT_LIGATURE_CODE_FONT_STACK = `'JetBrains Mono','Cascadia Code','Fira Code','Google Sans Code',${DEFAULT_CODE_FALLBACK}`

/** Preset CSS font-family strings for chat body text. */
export const CHAT_FONT_STACKS: Readonly<Record<Exclude<ChatFontPreset, 'default' | 'custom'>, string>> = {
  'system-sans': "system-ui,-apple-system,BlinkMacSystemFont,'Segoe UI Variable','Segoe UI','PingFang SC','Hiragino Sans GB','Microsoft YaHei UI','Noto Sans CJK SC',sans-serif",
  'noto-sans': "'Noto Sans SC','Noto Sans TC','Noto Sans JP','Noto Sans KR','Noto Sans','PingFang SC','Microsoft YaHei UI',system-ui,sans-serif",
  inter: "'Inter','PingFang SC','Noto Sans SC','Microsoft YaHei UI',system-ui,-apple-system,sans-serif",
  harmony: "'HarmonyOS Sans SC','HarmonyOS Sans','MiSans','PingFang SC','Noto Sans SC','Microsoft YaHei UI',system-ui,sans-serif",
}

/** Preset CSS font-family strings for monospace code blocks. */
export const CODE_FONT_STACKS: Readonly<Record<Exclude<CodeFontPreset, 'default' | 'custom'>, string>> = {
  jetbrains: `'JetBrains Mono','Cascadia Code','Fira Code',${DEFAULT_CODE_FALLBACK}`,
  cascadia: `'Cascadia Code','Cascadia Mono','Fira Code',${DEFAULT_CODE_FALLBACK}`,
  sfmono: `'SF Mono',SFMono-Regular,Menlo,Monaco,${DEFAULT_CODE_FALLBACK}`,
}

/** Result of sanitizing a user-entered CSS font-family string. */
export interface SanitizedFontResult {
  /** Normalized raw string (trimmed, capped at 160 chars) of accepted families. */
  normalized: string
  /** Safe CSS `font-family` list ready for stylesheet injection, or `''` if empty. */
  cssList: string
  /** Individual accepted family names (without outer quotes). */
  families: string[]
  /** Whether any segment was rejected due to unsafe characters, CSS keywords, or limits. */
  hadRejected: boolean
}

const UNSAFE_FONT_CHAR_RE = /[;{}()\\<>`$\r\n\0\x01-\x1f\x7f]/
const UNSAFE_CSS_TOKEN_RE = /url\s*\(|expression\s*\(|@import|@charset|@font-face|@media|@layer|javascript:|data:/i
const SAFE_FONT_FAMILY_RE = /^[\p{L}\p{N} ._-]+$/u
const RESERVED_CSS_KEYWORDS = new Set([
  'inherit',
  'initial',
  'unset',
  'revert',
  'revert-layer',
  'default',
  'none',
  'auto',
])
const GENERIC_FONT_FAMILIES = new Set([
  'serif',
  'sans-serif',
  'monospace',
  'cursive',
  'fantasy',
  'system-ui',
  'ui-sans-serif',
  'ui-serif',
  'ui-monospace',
  'ui-rounded',
])

function stripMatchingQuotes(segment: string): string {
  let trimmed = segment.trim()
  while (trimmed.length >= 2) {
    const first = trimmed[0]
    const last = trimmed[trimmed.length - 1]
    if ((first === '"' && last === '"') || (first === "'" && last === "'")) {
      trimmed = trimmed.slice(1, -1).trim()
    } else break
  }
  return trimmed
}

/**
 * Sanitize a comma-separated user custom font list against CSS injection vectors.
 * @param raw - Raw user input string.
 * @returns Sanitized family list, CSS string, and rejection flag.
 */
export function sanitizeCustomFontInput(raw: string): SanitizedFontResult {
  const truncated = raw.slice(0, MAX_CUSTOM_FONT_LENGTH)
  let hadRejected = raw.length > MAX_CUSTOM_FONT_LENGTH
  const parts = truncated.split(',')
  const families: string[] = []
  const seen = new Set<string>()

  for (const part of parts) {
    if (part.trim().length === 0) continue
    // Check the original segment before stripping quotes or normalizing spaces.
    if (
      UNSAFE_FONT_CHAR_RE.test(part)
      || UNSAFE_CSS_TOKEN_RE.test(part)
    ) {
      hadRejected = true
      continue
    }
    const candidate = stripMatchingQuotes(part).replace(/\s+/g, ' ').trim()
    if (candidate.length === 0 || candidate.length > 64 || !SAFE_FONT_FAMILY_RE.test(candidate)) {
      hadRejected = true
      continue
    }
    const lower = candidate.toLowerCase()
    if (RESERVED_CSS_KEYWORDS.has(lower)) {
      hadRejected = true
      continue
    }
    if (families.length >= MAX_CUSTOM_FONT_FAMILIES) {
      hadRejected = true
      continue
    }
    if (seen.has(lower)) continue
    seen.add(lower)
    families.push(candidate)
  }

  const cssTokens = families.map((family) => {
    const lower = family.toLowerCase()
    return GENERIC_FONT_FAMILIES.has(lower) ? lower : JSON.stringify(family)
  })

  return {
    normalized: families.join(', '),
    cssList: cssTokens.join(', '),
    families,
    hadRejected,
  }
}

/**
 * Resolve the effective CSS `--dsw-font-family` stack from `chatFont` and `chatFontCustom`.
 * @param chatFont - Selected chat font preset.
 * @param chatFontCustom - Raw custom chat font list.
 * @returns Effective CSS font-family stack, or `undefined` to keep host default.
 */
export function resolveChatFontStack(chatFont: ChatFontPreset, chatFontCustom: string): string | undefined {
  if (chatFont === 'default') return undefined
  if (chatFont === 'custom') {
    const sanitized = sanitizeCustomFontInput(chatFontCustom)
    if (sanitized.cssList.length === 0) return undefined
    return `${sanitized.cssList},${DEFAULT_UI_FONT_STACK}`
  }
  return CHAT_FONT_STACKS[chatFont]
}

/**
 * Resolve the effective CSS `--ag-cs-mono-stack` / `--ds-font-family-code` stack.
 * @param codeFont - Selected code font preset.
 * @param codeFontCustom - Raw custom code font list.
 * @param codeLigatures - Whether programming ligatures are enabled.
 * @returns Effective monospace CSS font-family stack.
 */
export function resolveCodeFontStack(
  codeFont: CodeFontPreset,
  codeFontCustom: string,
  codeLigatures: boolean,
): string {
  if (codeFont === 'default') {
    return codeLigatures ? DEFAULT_LIGATURE_CODE_FONT_STACK : DEFAULT_CODE_FONT_STACK
  }
  if (codeFont === 'custom') {
    const sanitized = sanitizeCustomFontInput(codeFontCustom)
    if (sanitized.cssList.length === 0) {
      return codeLigatures ? DEFAULT_LIGATURE_CODE_FONT_STACK : DEFAULT_CODE_FONT_STACK
    }
    return `${sanitized.cssList},${DEFAULT_CODE_FALLBACK}`
  }
  return CODE_FONT_STACKS[codeFont]
}

/**
 * Build isolated custom font CSS overriding `--dsw-font-family`, `--font-sans`,
 * `--ds-font-family-code`, and `--ag-cs-mono-stack` so `InputBar` backdrop,
 * mirror, and textarea stay in 100% metric parity without touching icon fonts.
 * @param chatFont - Selected chat font preset.
 * @param chatFontCustom - Custom chat font string.
 * @param codeFont - Selected code font preset.
 * @param codeFontCustom - Custom code font string.
 * @param codeLigatures - Whether programming ligatures are enabled.
 * @returns Pure ASCII CSS text for `<style id="ag-prism-custom-fonts-style">`, or `''` if all default.
 */
export function buildCustomFontsCss(
  chatFont: ChatFontPreset,
  chatFontCustom: string,
  codeFont: CodeFontPreset,
  codeFontCustom: string,
  codeLigatures: boolean,
): string {
  const chatStack = resolveChatFontStack(chatFont, chatFontCustom)
  const codeStack = resolveCodeFontStack(codeFont, codeFontCustom, codeLigatures)
  const rules: string[] = []

  if (chatStack !== undefined) {
    rules.push(
      `html[data-ag-cs-style]{--font-sans:${chatStack};--dsw-font-family:${chatStack};}`,
      `html[data-ag-cs-style][data-ag-prism-native] :is([data-conversation-content],[data-composer-root],[data-chat-flow]){--dsh-font-family-text:${chatStack}!important;--dsw-font-family:${chatStack}!important;font-family:${chatStack};}`,
    )
  }
  // Empty/rejected custom input resolves to the native default for previews.
  // Do not assign that var(--editor-font-family,...) back to itself in CSS.
  if (codeStack !== DEFAULT_CODE_FONT_STACK) {
    rules.push(
      `html[data-ag-cs-style]{--ag-cs-mono-stack:${codeStack};--font-mono:${codeStack};--ds-font-family-code:${codeStack};--editor-font-family:${codeStack};}`,
      `html[data-ag-cs-style][data-ag-prism-native] body{--dsh-font-family-code:${codeStack}!important;--ds-font-family-code:${codeStack}!important;}`,
    )
  }
  return rules.join('\n')
}
