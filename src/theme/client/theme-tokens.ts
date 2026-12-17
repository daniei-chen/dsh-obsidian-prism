/**
 * Maps Prism palettes, light presets, accents, corner radii, and semantic tokens
 * onto DSH `ThemeTokenOverrides` (`{ light, dark }` pairs) and `html[data-ag-cs-*]`
 * root attributes.
 */

import type { ThemeTokenOverrides } from '@deepseek-ai/dsh-client-ui-theme/client'
import type { PrismAccentTone, PrismSettings } from '../shared/schema.ts'

interface PaletteTokens {
  bgBase: string
  bgLayer1: string
  bgLayer2: string
  bgLayer3: string
  bgOverlay: string
  sidebarFill: string
  sidebarActive: string
  sidebarHover: string
  cardBorder: string
  border: string
  borderStrong: string
  fgPrimary: string
  fgSecondary: string
  fgTertiary: string
  fgCaption: string
  primary: string
  primaryFg: string
  link: string
  error: string
  warning: string
  success: string
  scrim: string
  inputBg: string
  bubbleBg: string
  codeBg: string
  codeBannerBg: string
  inlineCodeBg: string
  hoverBg: string
  activeBg: string
  scrollThumb1: string
  scrollHover1: string
  scrollThumb2: string
  scrollHover2: string
}

const OBSIDIAN_DARK: PaletteTokens = {
  bgBase: '#0B0B0E',
  bgLayer1: '#141418',
  bgLayer2: '#1C1C22',
  bgLayer3: '#202534',
  bgOverlay: 'rgba(23, 24, 30, 0.93)',
  sidebarFill: '#09090B',
  sidebarActive: 'rgba(255, 255, 255, 0.074)',
  sidebarHover: 'rgba(255, 255, 255, 0.045)',
  cardBorder: 'rgba(218, 228, 255, 0.068)',
  border: 'rgba(218, 228, 255, 0.052)',
  borderStrong: 'rgba(218, 228, 255, 0.14)',
  fgPrimary: '#F2F2F5',
  fgSecondary: '#C4C4CE',
  fgTertiary: '#8A8A98',
  fgCaption: '#626270',
  primary: '#669DF6',
  primaryFg: '#0B0B0E',
  link: '#8AB4F8',
  error: '#E5534B',
  warning: '#F2B84B',
  success: '#50A37B',
  scrim: 'rgba(9, 9, 11, 0.74)',
  inputBg: 'rgba(20, 21, 26, 0.97)',
  bubbleBg: 'rgba(255, 255, 255, 0.052)',
  codeBg: '#0D0F14',
  codeBannerBg: '#13161E',
  inlineCodeBg: 'rgba(255, 255, 255, 0.065)',
  hoverBg: 'rgba(255, 255, 255, 0.055)',
  activeBg: 'rgba(255, 255, 255, 0.09)',
  scrollThumb1: 'rgba(242, 242, 245, 0.16)',
  scrollHover1: 'rgba(242, 242, 245, 0.30)',
  scrollThumb2: 'rgba(242, 242, 245, 0.22)',
  scrollHover2: 'rgba(242, 242, 245, 0.38)',
}

const WARM_DARK: PaletteTokens = {
  bgBase: '#141413',
  bgLayer1: '#1B1A18',
  bgLayer2: '#22201D',
  bgLayer3: '#2B2723',
  bgOverlay: 'rgba(25, 24, 22, 0.93)',
  sidebarFill: '#10100F',
  sidebarActive: 'rgba(245, 240, 230, 0.075)',
  sidebarHover: 'rgba(245, 240, 230, 0.045)',
  cardBorder: 'rgba(245, 240, 230, 0.078)',
  border: 'rgba(245, 240, 230, 0.056)',
  borderStrong: 'rgba(245, 240, 230, 0.14)',
  fgPrimary: '#F2EFE9',
  fgSecondary: '#CEC8BC',
  fgTertiary: '#A39E93',
  fgCaption: '#6E6A61',
  primary: '#D97757',
  primaryFg: '#141413',
  link: '#E59377',
  error: '#E5534B',
  warning: '#E5A93B',
  success: '#56A87E',
  scrim: 'rgba(0, 0, 0, 0.64)',
  inputBg: 'rgba(28, 27, 25, 0.97)',
  bubbleBg: 'rgba(245, 240, 230, 0.055)',
  codeBg: '#141312',
  codeBannerBg: '#1B1917',
  inlineCodeBg: 'rgba(245, 240, 230, 0.068)',
  hoverBg: 'rgba(245, 240, 230, 0.055)',
  activeBg: 'rgba(245, 240, 230, 0.09)',
  scrollThumb1: 'rgba(242, 239, 233, 0.16)',
  scrollHover1: 'rgba(242, 239, 233, 0.30)',
  scrollThumb2: 'rgba(242, 239, 233, 0.22)',
  scrollHover2: 'rgba(242, 239, 233, 0.38)',
}

const CRYSTAL_LIGHT: PaletteTokens = {
  bgBase: '#F4F7FB',
  bgLayer1: '#FFFFFF',
  bgLayer2: '#E9EFF8',
  bgLayer3: '#EDF3FB',
  bgOverlay: 'rgba(255, 255, 255, 0.96)',
  sidebarFill: '#E8EEF6',
  sidebarActive: '#FFFFFF',
  sidebarHover: 'rgba(15, 23, 42, 0.052)',
  cardBorder: 'rgba(15, 23, 42, 0.15)',
  border: 'rgba(15, 23, 42, 0.11)',
  borderStrong: 'rgba(15, 23, 42, 0.2)',
  fgPrimary: '#0F172A',
  fgSecondary: '#334155',
  fgTertiary: '#5B6B82',
  fgCaption: '#7C8CA5',
  primary: '#2563EB',
  primaryFg: '#FFFFFF',
  link: '#1D4ED8',
  error: '#DC2626',
  warning: '#D97706',
  success: '#059669',
  scrim: 'rgba(15, 23, 42, 0.36)',
  inputBg: '#FFFFFF',
  bubbleBg: '#EAF1FB',
  codeBg: '#EDF3FB',
  codeBannerBg: '#E6EDF7',
  inlineCodeBg: 'rgba(15, 23, 42, 0.06)',
  hoverBg: 'rgba(15, 23, 42, 0.058)',
  activeBg: 'rgba(15, 23, 42, 0.095)',
  scrollThumb1: 'rgba(15, 23, 42, 0.16)',
  scrollHover1: 'rgba(15, 23, 42, 0.30)',
  scrollThumb2: 'rgba(15, 23, 42, 0.24)',
  scrollHover2: 'rgba(15, 23, 42, 0.38)',
}

const ALABASTER_LIGHT: PaletteTokens = {
  bgBase: '#F6F4EE',
  bgLayer1: '#FFFFFF',
  bgLayer2: '#EFECE3',
  bgLayer3: '#F1ECE2',
  bgOverlay: 'rgba(255, 255, 255, 0.96)',
  sidebarFill: '#EBE6DC',
  sidebarActive: '#FFFFFF',
  sidebarHover: 'rgba(42, 32, 20, 0.055)',
  cardBorder: 'rgba(42, 32, 20, 0.155)',
  border: 'rgba(42, 32, 20, 0.115)',
  borderStrong: 'rgba(42, 32, 20, 0.22)',
  fgPrimary: '#1C1814',
  fgSecondary: '#3F3830',
  fgTertiary: '#6B6257',
  fgCaption: '#8E8477',
  primary: '#B54D28',
  primaryFg: '#FFFFFF',
  link: '#9F3F1D',
  error: '#DC2626',
  warning: '#D97706',
  success: '#15803D',
  scrim: 'rgba(32, 24, 16, 0.34)',
  inputBg: '#FFFFFF',
  bubbleBg: '#EFECE2',
  codeBg: '#F1ECE2',
  codeBannerBg: '#EAE4D8',
  inlineCodeBg: 'rgba(42, 32, 20, 0.065)',
  hoverBg: 'rgba(42, 32, 20, 0.058)',
  activeBg: 'rgba(42, 32, 20, 0.095)',
  scrollThumb1: 'rgba(28, 24, 20, 0.16)',
  scrollHover1: 'rgba(28, 24, 20, 0.30)',
  scrollThumb2: 'rgba(28, 24, 20, 0.24)',
  scrollHover2: 'rgba(28, 24, 20, 0.38)',
}

const ACCENT_MAP: Readonly<Record<Exclude<PrismAccentTone, 'follow'>, {
  dark: { primary: string; primaryFg: string; link: string }
  light: { primary: string; primaryFg: string; link: string }
}>> = {
  cobalt: {
    dark: { primary: '#669DF6', primaryFg: '#0B0B0E', link: '#8AB4F8' },
    light: { primary: '#2563EB', primaryFg: '#FFFFFF', link: '#1D4ED8' },
  },
  iris: {
    dark: { primary: '#A58AF8', primaryFg: '#12101A', link: '#BBA6FF' },
    light: { primary: '#7C3AED', primaryFg: '#FFFFFF', link: '#6D28D9' },
  },
  amber: {
    dark: { primary: '#F2B84B', primaryFg: '#14120E', link: '#F6CB75' },
    light: { primary: '#B45309', primaryFg: '#FFFFFF', link: '#92400E' },
  },
  mono: {
    dark: { primary: '#D4D7E0', primaryFg: '#0E0F14', link: '#E2E5EE' },
    light: { primary: '#334155', primaryFg: '#F8FAFC', link: '#1E293B' },
  },
}

const SHIKI_DARK_TOKENS: Readonly<Record<string, string>> = {
  '--shiki-foreground': '#F2F2F5',
  '--shiki-background': '#0D0F14',
  '--shiki-token-constant': '#79C0FF',
  '--shiki-token-string': '#7EE787',
  '--shiki-token-comment': '#8A8A98',
  '--shiki-token-keyword': '#D2A8FF',
  '--shiki-token-parameter': '#FFA657',
  '--shiki-token-function': '#8AB4F8',
  '--shiki-token-string-expression': '#A5D6FF',
  '--shiki-token-punctuation': '#C4C4CE',
  '--shiki-token-link': '#8AB4F8',
}

const SHIKI_LIGHT_TOKENS: Readonly<Record<string, string>> = {
  '--shiki-foreground': '#0F172A',
  '--shiki-background': '#EDF3FB',
  '--shiki-token-constant': '#1D4ED8',
  '--shiki-token-string': '#15803D',
  '--shiki-token-comment': '#64748B',
  '--shiki-token-keyword': '#7C3AED',
  '--shiki-token-parameter': '#C2410C',
  '--shiki-token-function': '#2563EB',
  '--shiki-token-string-expression': '#059669',
  '--shiki-token-punctuation': '#475569',
  '--shiki-token-link': '#1D4ED8',
}

function buildDswMap(
  palette: PaletteTokens,
  accentOverride?: { primary: string; primaryFg: string; link: string },
  isDark = true,
): Record<string, string> {
  const primary = accentOverride?.primary ?? palette.primary
  const primaryFg = accentOverride?.primaryFg ?? palette.primaryFg
  const link = accentOverride?.link ?? palette.link
  const shiki = isDark ? SHIKI_DARK_TOKENS : SHIKI_LIGHT_TOKENS

  return {
    '--dsw-alias-bg-base': palette.bgBase,
    '--dsw-alias-bg-layer-1': palette.bgLayer1,
    '--dsw-alias-bg-layer-2': palette.bgLayer2,
    '--dsw-alias-bg-layer-3': palette.bgLayer3,
    '--dsw-alias-bg-overlay': palette.bgOverlay,
    '--dsw-alias-bg-module-platform': palette.bgLayer2,
    '--dsw-alias-bg-multi-select': palette.bgLayer2,
    '--dsw-alias-bg-mask-1': palette.scrim,
    '--dsw-alias-border-l1': palette.border,
    '--dsw-alias-border-l2': palette.cardBorder,
    '--dsw-alias-border-l2-darkmode-thin': palette.border,
    '--dsw-alias-border-l3': palette.borderStrong,
    '--dsw-alias-border-l4': palette.borderStrong,
    '--dsw-alias-border-selected': `color-mix(in srgb, ${primary} 36%, ${palette.borderStrong})`,
    '--dsw-alias-appearance-selected-fill': `color-mix(in srgb, ${primary} 10%, ${palette.bgLayer1})`,
    '--dsw-alias-appearance-selected-border': `color-mix(in srgb, ${primary} 34%, ${palette.borderStrong})`,
    '--dsw-alias-brand-primary': primary,
    '--dsw-alias-brand-text': primary,
    '--dsw-alias-button-primary-fill': primary,
    '--dsw-alias-button-primary-hover': link,
    '--dsw-alias-button-info-fill': primary,
    '--dsw-alias-button-info-hover': link,
    '--dsw-alias-button-elevated-fill': palette.bgLayer1,
    '--dsw-alias-button-floating-fill': palette.bgLayer1,
    '--dsw-alias-button-floating-hover': palette.bgLayer2,
    '--dsw-alias-button-ghost-active-fill': palette.bgLayer2,
    '--dsw-alias-button-ghost-active-border': palette.borderStrong,
    '--dsw-alias-button-ghost-active-hover': palette.bgLayer3,
    '--dsw-alias-state-business-primary': primary,
    '--dsw-alias-state-business-tertiary': `color-mix(in srgb, ${primary} 16%, transparent)`,
    '--dsw-alias-label-primary': palette.fgPrimary,
    '--dsw-alias-label-primary-foreground': primaryFg,
    '--dsw-alias-label-primary-bluish': link,
    '--dsw-alias-label-secondary': palette.fgSecondary,
    '--dsw-alias-label-tertiary': palette.fgTertiary,
    '--dsw-alias-label-caption': palette.fgCaption,
    '--dsw-alias-label-dimmed': palette.fgCaption,
    '--dsw-alias-label-primary-dimmed': palette.fgSecondary,
    '--dsw-alias-link': link,
    '--dsw-alias-card-fill': palette.bgLayer1,
    '--dsw-alias-card-fill-hover': palette.bgLayer2,
    '--dsw-alias-card-tile-fill': palette.bgLayer2,
    '--dsw-alias-tooltip-bg': isDark ? palette.bgLayer3 : palette.fgPrimary,
    '--dsw-alias-tooltip-label': isDark ? palette.fgPrimary : palette.bgLayer1,
    '--dsw-alias-menu-group-header-fill': palette.bgLayer2,
    '--dsw-alias-interactive-bg-hover': palette.hoverBg,
    '--dsw-alias-interactive-bg-hover-solid': palette.bgLayer2,
    '--dsw-alias-interactive-bg-hover-accent': `color-mix(in srgb, ${primary} ${isDark ? 18 : 14}%, transparent)`,
    '--dsw-alias-interactive-bg-active': palette.activeBg,
    '--dsw-alias-toast-action': link,
    '--dsw-alias-state-error-primary': palette.error,
    '--dsw-alias-state-warn-primary': palette.warning,
    '--dsw-alias-state-success-primary': palette.success,
    '--dsw-alias-markdown-code-block': palette.codeBg,
    '--dsw-alias-markdown-code-block-banner': palette.codeBannerBg,
    '--dsw-alias-markdown-inline-code': palette.inlineCodeBg,
    '--dsw-alias-scrollbar-bg-l1': palette.scrollThumb1,
    '--dsw-alias-scrollbar-hover-l1': palette.scrollHover1,
    '--dsw-alias-scrollbar-bg-l2': palette.scrollThumb2,
    '--dsw-alias-scrollbar-hover-l2': palette.scrollHover2,
    '--dsw-specific-input-major': palette.inputBg,
    '--dsw-specific-bubble': palette.bubbleBg,
    '--dsw-specific-bubble-highlight': `color-mix(in srgb, ${primary} 12%, ${palette.bubbleBg})`,
    '--dsw-specific-menu': palette.bgLayer1,
    '--dsw-specific-selector': palette.bgLayer2,
    '--dsw-specific-sidebar-nav-item-active-accent': `color-mix(in srgb, ${primary} 13%, ${palette.sidebarActive})`,
    ...shiki,
    '--shiki-background': palette.codeBg,
    '--shiki-foreground': palette.fgPrimary,
  }
}

/**
 * Build DSH `ThemeTokenOverrides` (`{ light, dark }` pairs) for `ctx.theme.overrideTokens('prism', ...)`.
 * Returns an empty map when Prism is disabled or when `palette === 'host'` with `accentTone === 'follow'`.
 * @param settings - Current Prism settings.
 * @returns Validated `{ light, dark }` token override pairs.
 */
export function buildPrismTokenOverrides(settings: PrismSettings): ThemeTokenOverrides {
  if (!settings.enabled) return {}

  const accent = settings.accentTone === 'follow' ? undefined : ACCENT_MAP[settings.accentTone]

  if (settings.palette === 'host') {
    if (accent === undefined) return {}
    return {
      '--dsw-alias-border-selected': {
        light: `color-mix(in srgb, ${accent.light.primary} 36%, var(--dsw-alias-border-l3))`,
        dark: `color-mix(in srgb, ${accent.dark.primary} 36%, var(--dsw-alias-border-l3))`,
      },
      '--dsw-alias-appearance-selected-fill': {
        light: `color-mix(in srgb, ${accent.light.primary} 10%, var(--dsw-alias-bg-layer-1))`,
        dark: `color-mix(in srgb, ${accent.dark.primary} 10%, var(--dsw-alias-bg-layer-1))`,
      },
      '--dsw-alias-appearance-selected-border': {
        light: `color-mix(in srgb, ${accent.light.primary} 34%, var(--dsw-alias-border-l3))`,
        dark: `color-mix(in srgb, ${accent.dark.primary} 34%, var(--dsw-alias-border-l3))`,
      },
      '--dsw-alias-brand-primary': { light: accent.light.primary, dark: accent.dark.primary },
      '--dsw-alias-brand-text': { light: accent.light.primary, dark: accent.dark.primary },
      '--dsw-alias-button-primary-fill': { light: accent.light.primary, dark: accent.dark.primary },
      '--dsw-alias-button-primary-hover': { light: accent.light.link, dark: accent.dark.link },
      '--dsw-alias-button-info-fill': { light: accent.light.primary, dark: accent.dark.primary },
      '--dsw-alias-button-info-hover': { light: accent.light.link, dark: accent.dark.link },
      '--dsw-alias-state-business-primary': { light: accent.light.primary, dark: accent.dark.primary },
      '--dsw-alias-state-business-tertiary': {
        light: `color-mix(in srgb, ${accent.light.primary} 14%, transparent)`,
        dark: `color-mix(in srgb, ${accent.dark.primary} 18%, transparent)`,
      },
      '--dsw-alias-interactive-bg-hover-accent': {
        light: `color-mix(in srgb, ${accent.light.primary} 14%, transparent)`,
        dark: `color-mix(in srgb, ${accent.dark.primary} 18%, transparent)`,
      },
      '--dsw-alias-label-primary-bluish': { light: accent.light.link, dark: accent.dark.link },
      '--dsw-alias-label-primary-foreground': { light: accent.light.primaryFg, dark: accent.dark.primaryFg },
      '--dsw-alias-link': { light: accent.light.link, dark: accent.dark.link },
      '--dsw-specific-bubble-highlight': {
        light: `color-mix(in srgb, ${accent.light.primary} 12%, var(--dsw-specific-bubble))`,
        dark: `color-mix(in srgb, ${accent.dark.primary} 12%, var(--dsw-specific-bubble))`,
      },
      '--dsw-specific-sidebar-nav-item-active-accent': {
        light: `color-mix(in srgb, ${accent.light.primary} 13%, var(--dsw-alias-bg-layer-2))`,
        dark: `color-mix(in srgb, ${accent.dark.primary} 13%, var(--dsw-alias-bg-layer-2))`,
      },
      '--dsw-alias-toast-action': { light: accent.light.link, dark: accent.dark.link },
    }
  }

  const darkPalette = settings.palette === 'warm' ? WARM_DARK : OBSIDIAN_DARK
  const lightPalette = (settings.palette === 'warm' || settings.lightPreset === 'alabaster')
    ? ALABASTER_LIGHT
    : CRYSTAL_LIGHT

  const darkMap = buildDswMap(darkPalette, accent?.dark, true)
  const lightMap = buildDswMap(lightPalette, accent?.light, false)

  const out: ThemeTokenOverrides = {}
  for (const [key, darkVal] of Object.entries(darkMap)) {
    /* v8 ignore next -- buildDswMap always emits identical key sets for light and dark */
    const lightVal = lightMap[key] ?? darkVal
    out[key] = { light: lightVal, dark: darkVal }
  }
  return out
}

const AMBIENT_ATTR_MAP: Readonly<Record<PrismSettings['ambientIntensity'], string>> = {
  '0': '0',
  '35': '0.35',
  '70': '0.7',
  '100': '1',
}

/**
 * Resolve effective motion level accounting for OS `prefers-reduced-motion: reduce`
 * and `ignoreReducedMotion` (`motionLevel === 'off'` always wins).
 * @param settings - Current Prism settings.
 * @param osReducedMotion - Whether OS prefers reduced motion.
 * @returns Effective motion level.
 */
export function resolveEffectiveMotionLevel(
  settings: PrismSettings,
  osReducedMotion: boolean,
  batterySaving = false,
): PrismSettings['motionLevel'] {
  if (batterySaving) return 'off'
  if (settings.motionLevel === 'off') return 'off'
  if (osReducedMotion && !settings.ignoreReducedMotion) return 'off'
  return settings.motionLevel
}

/**
 * Apply `html[data-ag-cs-*]` root attributes matching Obsidian Prism CSS selectors.
 * @param root - Document root element (`document.documentElement`).
 * @param settings - Current Prism settings.
 * @param colorScheme - Active resolved color scheme (`'light' | 'dark'`).
 * @param osReducedMotion - Whether OS prefers reduced motion.
 */
export function syncPrismRootAttributes(
  root: HTMLElement,
  settings: PrismSettings,
  colorScheme: 'light' | 'dark',
  osReducedMotion = false,
): void {
  if (!settings.enabled) {
    clearPrismRootAttributes(root)
    return
  }

  const motion = resolveEffectiveMotionLevel(settings, osReducedMotion)
  const set = (attr: string, value: string): void => {
    if (root.getAttribute(attr) !== value) root.setAttribute(attr, value)
  }

  set('data-ag-cs-style', '1')
  set('data-ag-cs-theme', colorScheme)
  set('data-ag-cs-palette', settings.palette)
  set('data-ag-cs-light-preset', settings.lightPreset)
  set('data-ag-cs-accent', settings.accentTone)
  set('data-ag-cs-corners', settings.cornerStyle)
  const ambientValue = AMBIENT_ATTR_MAP[settings.ambientIntensity]
  set('data-ag-cs-ambient', ambientValue)
  if (root.style.getPropertyValue('--ag-ambient-mul') !== ambientValue) {
    root.style.setProperty('--ag-ambient-mul', ambientValue)
  }
  set('data-ag-cs-motion', motion)
  set('data-ag-cs-perf', settings.performanceMode)
  set('data-ag-cs-perf-mode', settings.performanceMode)
  set('data-ag-cs-dark-aura-style', settings.darkAuraStyle)
  set('data-ag-cs-dark-aura', settings.darkAura)
  set('data-ag-cs-ignore-rm', settings.ignoreReducedMotion ? '1' : '0')
  set('data-ag-cs-home', settings.homeLayout)
  set('data-ag-cs-home-ripple', settings.homeRipple ? 'on' : 'off')
  set('data-ag-cs-conv-ripple', settings.convRipple)
  set('data-ag-cs-logo-ink', settings.logoInk)
  set('data-ag-prism-bubble-style', settings.userBubbleStyle)
  set('data-ag-prism-perm-tone', settings.permissionIconTone)
  set('data-ag-cs-mascot', settings.mascot)
  set('data-ag-cs-sidebar', settings.sidebarRestyle ? 'on' : 'off')
  set('data-ag-cs-sidebar-compact', settings.sidebarCompact ? 'on' : 'off')
  set('data-ag-cs-sidebar-fold', settings.sidebarNavFold)
  set('data-ag-cs-composer', settings.composerRestyle ? 'on' : 'off')
  set('data-ag-cs-code-font', settings.codeFont)
  set('data-ag-cs-ui-font-size', settings.uiFontSize)
  set('data-ag-cs-ligatures', settings.codeLigatures ? '1' : '0')
  set('data-ag-cs-telemetry', settings.telemetryModule)
  set('data-ag-cs-telemetry-quota', settings.telemetryQuotaMode)
  set('data-ag-cs-target-fps', settings.targetFps)
  set('data-ag-cs-effort-slider', settings.effortSliderModule)
  set('data-ag-cs-effort-memory', settings.effortMemory)
  if (settings.thoughtTranslate !== 'off') {
    set('data-ag-prism-thought-view', settings.thoughtView)
  } else {
    root.removeAttribute('data-ag-prism-thought-view')
  }
}

const PRISM_ROOT_ATTRS = [
  'data-ag-cs-style',
  'data-ag-cs-theme',
  'data-ag-cs-palette',
  'data-ag-cs-light-preset',
  'data-ag-cs-accent',
  'data-ag-cs-corners',
  'data-ag-cs-ambient',
  'data-ag-cs-motion',
  'data-ag-cs-perf',
  'data-ag-cs-perf-mode',
  'data-ag-cs-aura-style',
  'data-ag-cs-aura',
  'data-ag-cs-dark-aura-style',
  'data-ag-cs-dark-aura',
  'data-ag-cs-ignore-rm',
  'data-ag-cs-home',
  'data-ag-cs-home-ripple',
  'data-ag-cs-conv-ripple',
  'data-ag-cs-logo-ink',
  'data-ag-prism-bubble-style',
  'data-ag-prism-perm-tone',
  'data-ag-cs-mascot',
  'data-ag-cs-has-mascot',
  'data-ag-cs-sidebar',
  'data-ag-cs-sidebar-compact',
  'data-ag-cs-sidebar-fold',
  'data-ag-cs-composer',
  'data-ag-cs-code-font',
  'data-ag-cs-ui-font-size',
  'data-ag-cs-ligatures',
  'data-ag-cs-telemetry',
  'data-ag-cs-telemetry-quota',
  'data-ag-cs-target-fps',
  'data-ag-cs-effort-slider',
  'data-ag-cs-effort-memory',
  'data-ag-cs-cjk',
  'data-ag-cs-win-blur',
  'data-ag-prism-thought-view',
  'data-ag-prism-mode',
  'data-ag-prism-chat-policy',
  'data-ag-cs-wallpaper',
  'data-ag-prism-wallpaper',
  'data-ag-prism-wallpaper-hole',
  'data-ag-prism-suggester',
] as const

/**
 * Remove all Prism `data-ag-cs-*` attributes from `document.documentElement`.
 * @param root - Document root element.
 */
export function clearPrismRootAttributes(root: HTMLElement): void {
  for (const attr of PRISM_ROOT_ATTRS) {
    root.removeAttribute(attr)
  }
  if (root.style.getPropertyValue('--ag-ambient-mul') !== '') {
    root.style.removeProperty('--ag-ambient-mul')
    if (root.getAttribute('style') === '') {
      root.removeAttribute('style')
    }
  }
}
