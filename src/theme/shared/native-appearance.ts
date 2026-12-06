import { CHAT_FONT_STACKS, CODE_FONT_STACKS, sanitizeCustomFontInput } from './fonts.ts'

export const NATIVE_UI_FONTS = { default: '', ...CHAT_FONT_STACKS, custom: '' } as const
export const NATIVE_TERMINAL_FONTS = {
  default: '',
  ...CODE_FONT_STACKS,
  'nerd-mono': "'Symbols Nerd Font Mono','JetBrainsMono Nerd Font Mono','CaskaydiaCove Nerd Font Mono','Cascadia Code',Consolas,ui-monospace,monospace",
  custom: '',
} as const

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
  for (const [role, presets, key] of [['text', NATIVE_UI_FONTS, 'uiFont'], ['terminal', NATIVE_TERMINAL_FONTS, 'terminalFont']] as const) {
    const selected = source[key]
    if (typeof selected !== 'string' || !Object.hasOwn(presets, selected)) continue
    if (selected === 'custom') {
      const custom = source[`${key}Custom`]
      if (typeof custom !== 'string') continue
      const clean = sanitizeCustomFontInput(custom)
      if (clean.hadRejected) continue
      (appearance.fontFamilies ??= {})[role] = clean.normalized
    } else (appearance.fontFamilies ??= {})[role] = presets[selected as keyof typeof presets]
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
  if (!family) return 'default'
  const normalized = nativeFamily(family)?.toLowerCase()
  return Object.keys(presets).find(key => key !== 'custom' && nativeFamily(presets[key])?.toLowerCase() === normalized) ?? 'custom'
}
