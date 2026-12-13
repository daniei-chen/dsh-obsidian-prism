import { CHAT_FONT_STACKS, sanitizeCustomFontInput } from './fonts.ts'
import { NATIVE_TERMINAL_FONTS, resolveTerminalFontFamily, terminalFontPreset } from './terminal-font.ts'
export { NATIVE_TERMINAL_FONTS }

export const NATIVE_UI_FONTS = { default: '', ...CHAT_FONT_STACKS, custom: '' } as const

export interface NativeAppearance {
  preference?: 'system' | 'light' | 'dark'
  fontFamilies?: Partial<Record<'text' | 'terminal', string>>
  fontSizes?: Partial<Record<'text' | 'terminal', number>>
}

export interface NativeAppearanceRuntime {
  getTheme(): NativeAppearance
  setTheme(preference: 'system' | 'light' | 'dark'): void
  setFontFamily(role: 'text' | 'terminal', family: string): void
  setFontSize(role: 'text' | 'terminal', size: number): void
}

function record(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}
}

function nativeFamily(raw: string): string | undefined {
  if (raw.length > 1024) return undefined
  const families = raw.split(',')
  if (families.length > 16) return undefined
  const cleaned = families.filter(family => family.trim() !== '').map(family => sanitizeCustomFontInput(family))
  return cleaned.some(family => family.hadRejected) ? undefined : cleaned.map(family => family.normalized).join(', ')
}

export function sanitizeNativeAppearance(raw: unknown): NativeAppearance | undefined {
  const source = record(raw)
  const appearance: NativeAppearance = {}
  if (source.preference === 'system' || source.preference === 'light' || source.preference === 'dark') appearance.preference = source.preference
  for (const role of ['text', 'terminal'] as const) {
    const family = record(source.fontFamilies)[role]
    if (typeof family === 'string' && family.length <= 1024) {
      const clean = nativeFamily(family)
      if (clean !== undefined) (appearance.fontFamilies ??= {})[role] = clean
    }
    const size = record(source.fontSizes)[role]
    if (typeof size === 'number' && Number.isInteger(size) && size >= 10 && size <= (role === 'text' ? 22 : 20)) (appearance.fontSizes ??= {})[role] = size
  }
  return Object.keys(appearance).length ? appearance : undefined
}

export function importUpstreamAppearance(raw: unknown): NativeAppearance | undefined {
  const source = record(raw)
  const appearance: NativeAppearance = {}
  if (source.themeOverride === 'auto') appearance.preference = 'system'
  else if (source.themeOverride === 'light' || source.themeOverride === 'dark') appearance.preference = source.themeOverride
  const terminal = resolveTerminalFontFamily(source.terminalFont, source.terminalFontCustom)
  if (terminal !== undefined) appearance.fontFamilies = { terminal }
  const ui = source.uiFont
  if (ui === 'custom') {
    if (typeof source.uiFontCustom === 'string') {
      const clean = sanitizeCustomFontInput(source.uiFontCustom)
      if (!clean.hadRejected) (appearance.fontFamilies ??= {}).text = clean.normalized
    }
  } else if (typeof ui === 'string' && Object.hasOwn(NATIVE_UI_FONTS, ui)) {
    (appearance.fontFamilies ??= {}).text = NATIVE_UI_FONTS[ui as keyof typeof NATIVE_UI_FONTS]
  }
  return Object.keys(appearance).length ? appearance : undefined
}

export function applyNativeAppearance(runtime: NativeAppearanceRuntime, appearance: NativeAppearance): void {
  if (appearance.preference !== undefined) runtime.setTheme(appearance.preference)
  for (const role of ['text', 'terminal'] as const) {
    const family = appearance.fontFamilies?.[role]
    if (family !== undefined) runtime.setFontFamily(role, family)
    const size = appearance.fontSizes?.[role]
    if (size !== undefined) runtime.setFontSize(role, size)
  }
}

export function nativeFontPreset(family: string, presets: Readonly<Record<string, string>>): string {
  if (presets === NATIVE_TERMINAL_FONTS) return terminalFontPreset(family)
  if (!family) return 'default'
  const normalized = nativeFamily(family)?.toLowerCase()
  return Object.keys(presets).find(key => key !== 'custom' && nativeFamily(presets[key])?.toLowerCase() === normalized) ?? 'custom'
}
