/**
 * L0 Prism configuration schema (upstream visual settings + Harness integration keys + enable toggle),
 * legacy migrations, Scene Presets, secret-redacting JSON export, and
 * prototype-pollution-safe import validation.
 */

import z from '@deepseek-ai/schemastery'
import { PRISM_RELEASE } from './prism-release.ts'
import { sanitizeTelemetryMetrics, sanitizeTelemetryBlockOrder } from './telemetry-presentation.ts'
import { importUpstreamAppearance, sanitizeNativeAppearance, type NativeAppearance } from './native-appearance.ts'
import { parseHiddenDockTabs } from './native-sidebar.ts'
import {
  CHAT_FONT_PRESETS, CODE_FONT_PRESETS, sanitizeCustomFontInput,
  type ChatFontPreset, type CodeFontPreset,
} from './fonts.ts'

/** Durable settings namespace owned by `@deepseek-ai/dsh-client-ui-prism`. */
export const PRISM_SETTINGS_NAMESPACE = 'ui-prism'

/** Supported theme palette values (`'claude'` migrates to `'warm'`). */
export const PRISM_PALETTES = ['obsidian', 'warm', 'host'] as const
/** Supported palette identifier. */
export type PrismPalette = typeof PRISM_PALETTES[number]

/** Supported light surface presets when `palette === 'obsidian'` and resolved theme is light. */
export const PRISM_LIGHT_PRESETS = ['crystal', 'alabaster'] as const
/** Supported light surface preset identifier. */
export type PrismLightPreset = typeof PRISM_LIGHT_PRESETS[number]

/** Supported dark horizon aura styles. */
export const PRISM_DARK_AURA_STYLES = ['prism', 'neon'] as const
/** Supported dark aura style identifier. */
export type PrismDarkAuraStyle = typeof PRISM_DARK_AURA_STYLES[number]

/** Supported accent tone overrides. */
export const PRISM_ACCENT_TONES = ['follow', 'cobalt', 'iris', 'amber', 'mono'] as const
/** Supported accent tone identifier. */
export type PrismAccentTone = typeof PRISM_ACCENT_TONES[number]

/** Supported corner radius scales. */
export const PRISM_CORNER_STYLES = ['sharp', 'balanced', 'soft'] as const
/** Supported corner radius scale identifier. */
export type PrismCornerStyle = typeof PRISM_CORNER_STYLES[number]

/** Supported ambient intensity steps (`'0' | '35' | '70' | '100'`). */
export const PRISM_AMBIENT_INTENSITIES = ['0', '35', '70', '100'] as const
/** Supported ambient intensity string value. */
export type PrismAmbientIntensity = typeof PRISM_AMBIENT_INTENSITIES[number]

/** Supported dark aura intensity tiers. */
export const PRISM_DARK_AURAS = ['subtle', 'balanced', 'vivid'] as const
/** Supported dark aura intensity identifier. */
export type PrismDarkAura = typeof PRISM_DARK_AURAS[number]

/** Supported performance modes (`'eco'` -> `'performance'`, `'auto'` -> `'balanced'`). */
export const PRISM_PERFORMANCE_MODES = ['performance', 'balanced', 'quality'] as const
/** Supported performance mode identifier. */
export type PrismPerformanceMode = typeof PRISM_PERFORMANCE_MODES[number]

/** Supported 4-tier motion levels. */
export const PRISM_MOTION_LEVELS = ['off', 'subtle', 'standard', 'ultra'] as const
/** Supported motion level identifier. */
export type PrismMotionLevel = typeof PRISM_MOTION_LEVELS[number]

/** Supported target frame-rate caps. */
export const PRISM_TARGET_FPS = ['60', '120', '180', 'native'] as const
/** Supported target frame-rate identifier. */
export type PrismTargetFps = typeof PRISM_TARGET_FPS[number]

/** Supported home view layouts. */
export const PRISM_HOME_LAYOUTS = ['studio', 'classic', 'off'] as const
/** Supported home layout identifier. */
export type PrismHomeLayout = typeof PRISM_HOME_LAYOUTS[number]

/** Supported conversation ripple intensities. */
export const PRISM_CONV_RIPPLES = ['off', 'subtle', 'medium', 'full'] as const
/** Supported conversation ripple identifier. */
export type PrismConvRipple = typeof PRISM_CONV_RIPPLES[number]

/** Supported logo ink modes. */
export const PRISM_LOGO_INKS = ['accent', 'foreground'] as const
/** Supported logo ink mode identifier. */
export type PrismLogoInk = typeof PRISM_LOGO_INKS[number]

/** Upstream user-bubble visual accents. */
export const PRISM_USER_BUBBLE_STYLES = ['classic', 'prism', 'aura'] as const
/** Supported user-bubble style identifier. */
export type PrismUserBubbleStyle = typeof PRISM_USER_BUBBLE_STYLES[number]

/** Supported Prism UI language preferences (`'yue'` normalizes to `'zh-CN'`). */
export const PRISM_LANGUAGES = [
  'auto', 'zh-CN', 'zh-TW', 'en', 'ja', 'ko', 'es', 'fr', 'de', 'tr',
] as const
/** Supported Prism UI language preference. */
export type PrismLanguage = typeof PRISM_LANGUAGES[number]

/** Supported host UI localization modes. */
export const PRISM_HOST_LOCALIZATIONS = ['auto', 'on', 'off'] as const
/** Supported host UI localization mode. */
export type PrismHostLocalization = typeof PRISM_HOST_LOCALIZATIONS[number]

/** Supported composer placeholder styles. */
export const PRISM_PLACEHOLDER_STYLES = ['studio', 'host'] as const
/** Supported composer placeholder style. */
export type PrismPlaceholderStyle = typeof PRISM_PLACEHOLDER_STYLES[number]

/** Supported scroll-to-bottom motion modes. */
export const PRISM_SCROLL_MOTIONS = ['smooth', 'instant'] as const
/** Supported scroll-to-bottom motion mode. */
export type PrismScrollMotion = typeof PRISM_SCROLL_MOTIONS[number]

/** Upstream presets and retained Harness companion names. Custom selections use the upstream `r:` encoding. */
export const PRISM_MASCOT_MODES = ['whale', 'clawd', 'cat', 'dragon', 'crew', 'off', 'crab', 'dual', 'minis', 'quad', 'quad-minis'] as const
/** Persisted companion selection, including independent species and miniature crabs. */
export type PrismMascotMode = typeof PRISM_MASCOT_MODES[number] | `r:${string}`

/** Upstream roster fields. Each main species is either present or absent. */
export interface PrismMascotRoster {
  c: number
  k: number
  d: number
  w: number
  minis: boolean
}

const MASCOT_SPECIES_ORDER = ['c', 'k', 'd', 'w'] as const
const MASCOT_PRESET_SPECS = Object.freeze({
  off: 'r:c0', whale: 'r:w1', clawd: 'r:c1', cat: 'r:k1', dragon: 'r:d1',
  crew: 'r:c1,k1,w1+m', crab: 'r:c1,k1', dual: 'r:c1,k1', minis: 'r:c1,k1+m',
  quad: 'r:c1,k1,d1,w1', 'quad-minis': 'r:c1,k1,d1,w1+m',
})

/**
 * Parse the GPL-3.0-only Obsidian Prism roster grammar from dual-mascot-rig.js
 * (RMvdesi, commit bf64fdc9ced2e485b60816e334601a565e1e144b), with retained Harness aliases.
 * @param value - Untrusted persisted selection.
 * @returns Independent species switches, or `null` for an invalid selection.
 */
export function parsePrismMascotRoster(value: unknown): PrismMascotRoster | null {
  if (value === false) value = 'off'
  if (value === true) value = 'whale'
  if (typeof value !== 'string') return null
  const raw = value.trim().toLowerCase()
  const spec = Object.hasOwn(MASCOT_PRESET_SPECS, raw) ? MASCOT_PRESET_SPECS[raw as keyof typeof MASCOT_PRESET_SPECS] : raw
  const match = /^r:(?:([ckdw][0-4](?:,[ckdw][0-4])*)?(\+m)?)$/.exec(spec)
  if (match === null || spec.length <= 2) return null
  const roster: PrismMascotRoster = { c: 0, k: 0, d: 0, w: 0, minis: Boolean(match[2]) }
  const seen = new Set<string>()
  let total = 0
  for (const token of match[1]?.split(',') ?? []) {
    const species = token[0] as typeof MASCOT_SPECIES_ORDER[number]
    if (seen.has(species)) return null
    seen.add(species)
    const count = Number(token.slice(1))
    total += count
    roster[species] = count > 0 ? 1 : 0
  }
  return total > 6 ? null : roster
}

/**
 * Encode the upstream roster without discarding individual species or the miniature-crab switch.
 * @param roster - Independent main species and miniature-crab switches.
 * @returns Upstream preset name or canonical `r:` value.
 */
export function encodePrismMascotRoster(roster: PrismMascotRoster): PrismMascotMode {
  const parts = MASCOT_SPECIES_ORDER.filter(species => roster[species] > 0).map(species => `${species}1`)
  if (parts.length === 0 && !roster.minis) return 'off'
  if (parts.join(',') === 'c1,k1') return roster.minis ? 'minis' : 'crab'
  if (parts.length === 4) return roster.minis ? 'quad-minis' : 'quad'
  return `r:${parts.join(',')}${roster.minis ? '+m' : ''}`
}

// Native settings transmit schema nodes as JSON. Each roster is a literal union member on the wire.
const MASCOT_ROSTER_VALUES = Array.from({ length: 32 }, (_, mask) => encodePrismMascotRoster({
  c: mask & 1,
  k: (mask >> 1) & 1,
  d: (mask >> 2) & 1,
  w: (mask >> 3) & 1,
  minis: Boolean(mask & 16),
}))

/** Companion scenery; automatic mode uses local time and native pending interactions. */
export const PRISM_HABITAT_MODES = ['auto', 'off', 'lamp', 'lantern', 'candle', 'campfire', 'crystal', 'starjar', 'cactus', 'hourglass', 'coffee', 'books', 'vinyl'] as const
/** Supported companion habitat setting. */
export type PrismHabitatMode = typeof PRISM_HABITAT_MODES[number]

/** Generic binary string switch options. */
export const PRISM_ON_OFF = ['on', 'off'] as const
/** Binary `'on' | 'off'` switch string. */
export type PrismOnOff = typeof PRISM_ON_OFF[number]

/** Auto-coexist module mode options. */
export const PRISM_AUTO_MODES = ['auto', 'on', 'off'] as const
/** Module coexistence mode. */
export type PrismAutoMode = typeof PRISM_AUTO_MODES[number]

/** Visual materials for the native reasoning-effort slider. */
export const PRISM_EFFORT_SLIDER_MATERIALS = ['crystal', 'starfield'] as const
/** Supported reasoning-effort slider material. */
export type PrismEffortSliderMaterial = typeof PRISM_EFFORT_SLIDER_MATERIALS[number]

/** Thought translator modes. */
export const PRISM_THOUGHT_TRANSLATE = ['off', 'machine', 'ai'] as const
/** Thought translator mode. */
export type PrismThoughtTranslate = typeof PRISM_THOUGHT_TRANSLATE[number]

/** Thought translator trigger modes. */
export const PRISM_THOUGHT_TRIGGERS = ['preload', 'expand'] as const
/** Thought translator trigger mode. */
export type PrismThoughtTrigger = typeof PRISM_THOUGHT_TRIGGERS[number]

/** Thought translator display layouts. */
export const PRISM_THOUGHT_VIEWS = ['immersive', 'bilingual'] as const
/** Thought translator display layout. */
export type PrismThoughtView = typeof PRISM_THOUGHT_VIEWS[number]

/** Telemetry quota bar display modes. */
export const PRISM_TELEMETRY_QUOTA_MODES = ['compact', 'both'] as const
/** Telemetry quota display mode. */
export type PrismTelemetryQuotaMode = typeof PRISM_TELEMETRY_QUOTA_MODES[number]

/** Omni link opening targets. */
export const PRISM_LINK_TARGETS = ['builtin', 'external'] as const
/** Omni link opening target. */
export type PrismLinkTarget = typeof PRISM_LINK_TARGETS[number]

/** Supported visual settings adapted from Obsidian Prism L0 schema. */
export const PRISM_CORE_SCHEMA_KEYS = [
  'palette',
  'lightPreset',
  'darkAuraStyle',
  'accentTone',
  'cornerStyle',
  'ambientIntensity',
  'darkAura',
  'performanceMode',
  'motionLevel',
  'ignoreReducedMotion',
  'targetFps',
  'homeLayout',
  'homeMode',
  'homeRipple',
  'homeGlow',
  'seasonalTouches',
  'ripple',
  'convRipple',
  'logoInk',
  'userBubbleStyle',
  'permissionIconTone',
  'language',
  'lang',
  'hostLocalization',
  'composerRestyle',
  'composer',
  'placeholderStyle',
  'promptStyle',
  'smoothCaret',
  'scrollBottomMotion',
  'contextMenu',
  'inlineDiff',
  'batterySaver',
  'customCss',
  'promptEnhancer',
  'contextGuard',
  'compactThreshold',
  'strictInputFocus',
  'hostPerf',
  'chatFont',
  'uiFontSize',
  'chatFontCustom',
  'codeFont',
  'codeFontCustom',
  'codeLigatures',
  'mascot',
  'mascotHabitat',
  'sidebarRestyle',
  'sidebar',
  'sidebarCompact',
  'sidebarNavFold',
  'thoughtTranslate',
  'thoughtTrigger',
  'thoughtView',
  'telemetryModule',
  'telemetryQuotaMode',
  'telemetryMetrics',
  'telemetrySpeedCard',
  'telemetryCardOrder',
  'effortSliderModule',
  'effortSliderMaterial',
  'effortMemory',
  'periodicModelPicker',
  'projectPartitions',
  'sidebarStudio',
  'sidePanelVerticalTabs',
  'sidePanelHoverExpand',
  'nativeSidebarGuide',
  'hiddenDockTabs',
  'storageGuard',
  'organizationJson',
  'autoUpdate',
  'updateChannel',
  'omniModule',
  'linkTarget',
  'pollIntervalMs',
  'autoPromptCdpRelaunch',
  'autoRelaunchOnBareLaunch',
] as const

/** Complete supported Prism visual settings and master `enabled` switch. */
export interface PrismSettings {
  /** Master plugin toggle (default true). */
  enabled: boolean
  /** Base palette (`obsidian`, `warm`, `host`). */
  palette: PrismPalette
  /** Light surface preset when `palette === 'obsidian'` (`crystal`, `alabaster`). */
  lightPreset: PrismLightPreset
  /** Dark horizon aura aesthetic (`prism`, `neon`). */
  darkAuraStyle: PrismDarkAuraStyle
  /** Accent color override (`follow`, `cobalt`, `iris`, `amber`, `mono`). */
  accentTone: PrismAccentTone
  /** Border radius scale (`sharp`, `balanced`, `soft`). */
  cornerStyle: PrismCornerStyle
  /** Ambient glow strength (`'0'`, `'35'`, `'70'`, `'100'`). */
  ambientIntensity: PrismAmbientIntensity
  /** Dark aura saturation level (`subtle`, `balanced`, `vivid`). */
  darkAura: PrismDarkAura
  /** Runtime performance budget (`performance`, `balanced`, `quality`). */
  performanceMode: PrismPerformanceMode
  /** 4-tier motion choreography level (`off`, `subtle`, `standard`, `ultra`). */
  motionLevel: PrismMotionLevel
  /** Override OS `prefers-reduced-motion` when `motionLevel !== 'off'`. */
  ignoreReducedMotion: boolean
  /** Canvas/motion target FPS cap (`60`, `120`, `180`, `native`). */
  targetFps: PrismTargetFps
  /** Home view layout (`studio`, `classic`, `off`). */
  homeLayout: PrismHomeLayout
  /** Alias of `homeLayout`. */
  homeMode: PrismHomeLayout
  /** Enable Home ASCII Matrix Ripple canvas. */
  homeRipple: boolean
  /** Enable the home horizon glow independently of the matrix ripple. */
  homeGlow: boolean
  /** Light snowfall and a composer snowcap during December through January 1. */
  seasonalTouches: boolean
  /** Alias of `homeRipple` (`'on' | 'off'`). */
  ripple: PrismOnOff
  /** Conversation ripple intensity (`off`, `subtle`, `medium`, `full`). */
  convRipple: PrismConvRipple
  /** Brand emblem ink mode (`accent`, `foreground`). */
  logoInk: PrismLogoInk
  /** Upstream optional user-bubble finish (`classic`, `prism`, `aura`). */
  userBubbleStyle: PrismUserBubbleStyle
  /** Upstream two-tone permission artwork; native access modes remain host-owned. */
  permissionIconTone: 'off' | 'duotone'
  /** Prism UI language preference. */
  language: PrismLanguage
  /** Alias of `language`. */
  lang: PrismLanguage
  /** Optional non-invasive host UI zh-CN localization (`auto`, `on`, `off`). */
  hostLocalization: PrismHostLocalization
  /** Restyle composer card & buttons. */
  composerRestyle: boolean
  /** Alias of `composerRestyle` (`'on' | 'off'`). */
  composer: PrismOnOff
  /** Composer placeholder mode (`studio`, `host`). */
  placeholderStyle: PrismPlaceholderStyle
  /** Alias of `placeholderStyle`. */
  promptStyle: PrismPlaceholderStyle
  /** Enable FastDOM smooth typing caret. */
  smoothCaret: boolean
  /** Scroll-to-bottom animation (`smooth`, `instant`). */
  scrollBottomMotion: PrismScrollMotion
  /** Enable conversation right-click `/btw` context menu. */
  contextMenu: boolean
  inlineDiff: PrismOnOff
  batterySaver: PrismOnOff
  customCss: PrismOnOff
  promptEnhancer: PrismOnOff
  contextGuard: PrismOnOff
  compactThreshold: 'off' | '75' | '80' | '85' | '90'
  strictInputFocus: PrismOnOff
  hostPerf: PrismOnOff
  /** Chat prose font preset. */
  chatFont: ChatFontPreset
  uiFontSize: 'default' | '12px' | '14px' | '16px'
  /** Custom chat prose font stack (sanitized, max 160 chars). */
  chatFontCustom: string
  /** Monospace code font preset. */
  codeFont: CodeFontPreset
  /** Custom monospace code font stack (sanitized, max 160 chars). */
  codeFontCustom: string
  /** Enable programming font ligatures (`calt`, `liga`). */
  codeLigatures: boolean
  /** Selected companion roster. */
  mascot: PrismMascotMode
  /** Scenery beside the companions; does not occupy native composer layout space. */
  mascotHabitat: PrismHabitatMode
  /** Restyle sidebar rows & indicators. */
  sidebarRestyle: boolean
  /** Alias of `sidebarRestyle` (`'on' | 'off'`). */
  sidebar: PrismOnOff
  /** Compact 24px sidebar rows. */
  sidebarCompact: boolean
  /** Fold extra sidebar navigation rows behind More button. */
  sidebarNavFold: PrismOnOff
  /** Chain-of-thought translator mode (`off`, `machine`, `ai`). */
  thoughtTranslate: PrismThoughtTranslate
  /** Chain-of-thought translation trigger (`preload`, `expand`). */
  thoughtTrigger: PrismThoughtTrigger
  /** Chain-of-thought translated layout (`immersive`, `bilingual`). */
  thoughtView: PrismThoughtView
  /** 512K Physical Water Vial telemetry module mode. */
  telemetryModule: PrismAutoMode
  /** Telemetry quota display mode (`compact`, `both`). */
  telemetryQuotaMode: PrismTelemetryQuotaMode
  /** Upstream metric names as a comma-separated list; empty restores defaults. */
  telemetryMetrics: string
  /** Open performance chips in their own compact panel. */
  telemetrySpeedCard: boolean
  /** Upstream context/performance/quota block order; empty restores defaults. */
  telemetryCardOrder: string
  /** Reasoning effort slider module mode. */
  effortSliderModule: PrismAutoMode
  /** Standard-model starfield by default; crystal is an explicit material choice. */
  effortSliderMaterial: PrismEffortSliderMaterial
  /** Persist per-model reasoning effort memory. */
  effortMemory: PrismOnOff
  /** Opt-in background installation through the native manager, while idle. */
  autoUpdate: PrismOnOff
  updateChannel: 'stable' | 'beta'
  /** On-demand upstream periodic model keyboard. */
  periodicModelPicker: 'standard' | 'keyboard3d' | 'off'
  projectPartitions: PrismOnOff
  sidebarStudio: PrismOnOff
  /** Native right-panel navigation; pane content remains owned by Harness. */
  sidePanelVerticalTabs: PrismOnOff
  sidePanelHoverExpand: PrismOnOff
  /** Let the host render the complete guide, including provider actions. */
  nativeSidebarGuide: PrismOnOff
  /** Exact native guide-entry identities, encoded as a JSON array. */
  hiddenDockTabs: string
  /** On-demand log artifact sizes from native persistence metadata. */
  storageGuard: PrismOnOff
  /** Native profile-owned partition and Chat organization, validated again by its controller. */
  organizationJson: string
  /** Omni bare URL / file side-pane viewer. */
  omniModule: PrismOnOff
  /** Omni link target (`builtin`, `external`). */
  linkTarget: PrismLinkTarget
  /** Background polling interval in ms (500..60000). */
  pollIntervalMs: number
  /** Optional prompt flag for CDP relaunch compatibility. */
  autoPromptCdpRelaunch?: boolean | undefined
  /** Optional auto-relaunch flag on bare launch. */
  autoRelaunchOnBareLaunch?: boolean | undefined
}

/** Default optical settings preserve the native Harness layout; Home Studio is explicitly opt-in. */
export const DEFAULT_PRISM_SETTINGS: Readonly<PrismSettings> = Object.freeze({
  enabled: true,
  palette: 'host',
  lightPreset: 'crystal',
  darkAuraStyle: 'prism',
  accentTone: 'follow',
  cornerStyle: 'balanced',
  ambientIntensity: '100',
  darkAura: 'balanced',
  performanceMode: 'balanced',
  motionLevel: 'ultra',
  ignoreReducedMotion: false,
  targetFps: '180',
  homeLayout: 'classic',
  homeMode: 'classic',
  homeRipple: true,
  homeGlow: true,
  seasonalTouches: true,
  ripple: 'on',
  convRipple: 'off',
  logoInk: 'accent',
  userBubbleStyle: 'classic',
  permissionIconTone: 'off',
  language: 'auto',
  lang: 'auto',
  hostLocalization: 'auto',
  composerRestyle: true,
  composer: 'on',
  placeholderStyle: 'host',
  promptStyle: 'host',
  smoothCaret: true,
  scrollBottomMotion: 'smooth',
  contextMenu: true,
  inlineDiff: 'on',
  batterySaver: 'off',
  customCss: 'off',
  promptEnhancer: 'off',
  contextGuard: 'off',
  compactThreshold: '80',
  strictInputFocus: 'off',
  hostPerf: 'off',
  chatFont: 'default',
  uiFontSize: 'default',
  chatFontCustom: '',
  codeFont: 'default',
  codeFontCustom: '',
  codeLigatures: false,
  mascot: 'whale',
  mascotHabitat: 'auto',
  sidebarRestyle: true,
  sidebar: 'on',
  sidebarCompact: false,
  sidebarNavFold: 'off',
  thoughtTranslate: 'off',
  thoughtTrigger: 'preload',
  thoughtView: 'immersive',
  telemetryModule: 'auto',
  telemetryQuotaMode: 'compact',
  telemetryMetrics: '',
  telemetrySpeedCard: true,
  telemetryCardOrder: '',
  effortSliderModule: 'auto',
  effortSliderMaterial: 'starfield',
  effortMemory: 'on',
  periodicModelPicker: 'off',
  projectPartitions: 'off',
  sidebarStudio: 'off',
  sidePanelVerticalTabs: 'off',
  sidePanelHoverExpand: 'off',
  nativeSidebarGuide: 'off',
  hiddenDockTabs: '',
  storageGuard: 'off',
  organizationJson: '{}',
  autoUpdate: 'off',
  updateChannel: 'stable',
  omniModule: 'on',
  linkTarget: 'builtin',
  pollIntervalMs: 2500,
  autoPromptCdpRelaunch: undefined,
  autoRelaunchOnBareLaunch: undefined,
})

/** Scene preset identifiers. */
export type PrismScenePresetId = 'ultra' | 'focus' | 'eco'

/** Scene preset patches; `ultra` selects the upstream whale and retains the current palette. */
export const SCENE_PRESETS: Readonly<Record<PrismScenePresetId, Partial<PrismSettings>>> = {
  ultra: {
    motionLevel: 'ultra',
    targetFps: '180',
    homeRipple: true,
    homeGlow: true,
    ripple: 'on',
    mascot: 'whale',
    sidebarCompact: false,
    smoothCaret: true,
    ambientIntensity: '100',
  },
  focus: {
    motionLevel: 'subtle',
    targetFps: '120',
    homeRipple: false,
    homeGlow: false,
    ripple: 'off',
    convRipple: 'off',
    mascot: 'off',
    sidebarCompact: false,
    smoothCaret: true,
    ambientIntensity: '35',
  },
  eco: {
    motionLevel: 'off',
    targetFps: '60',
    homeRipple: false,
    homeGlow: false,
    ripple: 'off',
    convRipple: 'off',
    mascot: 'off',
    sidebarCompact: false,
    smoothCaret: false,
    ambientIntensity: '0',
  },
}

/** Schemastery schema for durable Host `@deepseek-ai/dsh-settings` registration. */
export const PrismSettingsSchema: z<PrismSettings> = z.object({
  enabled: z.boolean().default(DEFAULT_PRISM_SETTINGS.enabled),
  palette: z.union([...PRISM_PALETTES]).default(DEFAULT_PRISM_SETTINGS.palette),
  lightPreset: z.union([...PRISM_LIGHT_PRESETS]).default(DEFAULT_PRISM_SETTINGS.lightPreset),
  darkAuraStyle: z.union([...PRISM_DARK_AURA_STYLES]).default(DEFAULT_PRISM_SETTINGS.darkAuraStyle),
  accentTone: z.union([...PRISM_ACCENT_TONES]).default(DEFAULT_PRISM_SETTINGS.accentTone),
  cornerStyle: z.union([...PRISM_CORNER_STYLES]).default(DEFAULT_PRISM_SETTINGS.cornerStyle),
  ambientIntensity: z.union([...PRISM_AMBIENT_INTENSITIES]).default(DEFAULT_PRISM_SETTINGS.ambientIntensity),
  darkAura: z.union([...PRISM_DARK_AURAS]).default(DEFAULT_PRISM_SETTINGS.darkAura),
  performanceMode: z.union([...PRISM_PERFORMANCE_MODES]).default(DEFAULT_PRISM_SETTINGS.performanceMode),
  motionLevel: z.union([...PRISM_MOTION_LEVELS]).default(DEFAULT_PRISM_SETTINGS.motionLevel),
  ignoreReducedMotion: z.boolean().default(DEFAULT_PRISM_SETTINGS.ignoreReducedMotion),
  targetFps: z.union([...PRISM_TARGET_FPS]).default(DEFAULT_PRISM_SETTINGS.targetFps),
  homeLayout: z.union([...PRISM_HOME_LAYOUTS]).default(DEFAULT_PRISM_SETTINGS.homeLayout),
  homeMode: z.union([...PRISM_HOME_LAYOUTS]).default(DEFAULT_PRISM_SETTINGS.homeMode),
  homeRipple: z.boolean().default(DEFAULT_PRISM_SETTINGS.homeRipple),
  homeGlow: z.boolean().default(DEFAULT_PRISM_SETTINGS.homeGlow),
  seasonalTouches: z.boolean().default(DEFAULT_PRISM_SETTINGS.seasonalTouches),
  ripple: z.union([...PRISM_ON_OFF]).default(DEFAULT_PRISM_SETTINGS.ripple),
  convRipple: z.union([...PRISM_CONV_RIPPLES]).default(DEFAULT_PRISM_SETTINGS.convRipple),
  logoInk: z.union([...PRISM_LOGO_INKS]).default(DEFAULT_PRISM_SETTINGS.logoInk),
  userBubbleStyle: z.union([...PRISM_USER_BUBBLE_STYLES]).default(DEFAULT_PRISM_SETTINGS.userBubbleStyle),
  permissionIconTone: z.union(['off', 'duotone']).default(DEFAULT_PRISM_SETTINGS.permissionIconTone),
  language: z.union([...PRISM_LANGUAGES]).default(DEFAULT_PRISM_SETTINGS.language),
  lang: z.union([...PRISM_LANGUAGES]).default(DEFAULT_PRISM_SETTINGS.lang),
  hostLocalization: z.union([...PRISM_HOST_LOCALIZATIONS]).default(DEFAULT_PRISM_SETTINGS.hostLocalization),
  composerRestyle: z.boolean().default(DEFAULT_PRISM_SETTINGS.composerRestyle),
  composer: z.union([...PRISM_ON_OFF]).default(DEFAULT_PRISM_SETTINGS.composer),
  placeholderStyle: z.union([...PRISM_PLACEHOLDER_STYLES]).default(DEFAULT_PRISM_SETTINGS.placeholderStyle),
  promptStyle: z.union([...PRISM_PLACEHOLDER_STYLES]).default(DEFAULT_PRISM_SETTINGS.promptStyle),
  smoothCaret: z.boolean().default(DEFAULT_PRISM_SETTINGS.smoothCaret),
  scrollBottomMotion: z.union([...PRISM_SCROLL_MOTIONS]).default(DEFAULT_PRISM_SETTINGS.scrollBottomMotion),
  contextMenu: z.boolean().default(DEFAULT_PRISM_SETTINGS.contextMenu),
  inlineDiff: z.union([...PRISM_ON_OFF]).default(DEFAULT_PRISM_SETTINGS.inlineDiff),
  batterySaver: z.union([...PRISM_ON_OFF]).default(DEFAULT_PRISM_SETTINGS.batterySaver),
  promptEnhancer: z.union([...PRISM_ON_OFF]).default(DEFAULT_PRISM_SETTINGS.promptEnhancer),
  contextGuard: z.union([...PRISM_ON_OFF]).default(DEFAULT_PRISM_SETTINGS.contextGuard),
  compactThreshold: z.union(['off', '75', '80', '85', '90']).default(DEFAULT_PRISM_SETTINGS.compactThreshold),
  strictInputFocus: z.union([...PRISM_ON_OFF]).default(DEFAULT_PRISM_SETTINGS.strictInputFocus),
  hostPerf: z.union([...PRISM_ON_OFF]).default(DEFAULT_PRISM_SETTINGS.hostPerf),
  customCss: z.union([...PRISM_ON_OFF]).default(DEFAULT_PRISM_SETTINGS.customCss),
  chatFont: z.union([...CHAT_FONT_PRESETS]).default(DEFAULT_PRISM_SETTINGS.chatFont),
  uiFontSize: z.union(['default', '12px', '14px', '16px']).default(DEFAULT_PRISM_SETTINGS.uiFontSize),
  chatFontCustom: z.string().default(DEFAULT_PRISM_SETTINGS.chatFontCustom),
  codeFont: z.union([...CODE_FONT_PRESETS]).default(DEFAULT_PRISM_SETTINGS.codeFont),
  codeFontCustom: z.string().default(DEFAULT_PRISM_SETTINGS.codeFontCustom),
  codeLigatures: z.boolean().default(DEFAULT_PRISM_SETTINGS.codeLigatures),
  mascot: z.union([...new Set([...PRISM_MASCOT_MODES, ...MASCOT_ROSTER_VALUES])]).default(DEFAULT_PRISM_SETTINGS.mascot),
  mascotHabitat: z.union([...PRISM_HABITAT_MODES]).default(DEFAULT_PRISM_SETTINGS.mascotHabitat),
  sidebarRestyle: z.boolean().default(DEFAULT_PRISM_SETTINGS.sidebarRestyle),
  sidebar: z.union([...PRISM_ON_OFF]).default(DEFAULT_PRISM_SETTINGS.sidebar),
  sidebarCompact: z.boolean().default(DEFAULT_PRISM_SETTINGS.sidebarCompact),
  sidebarNavFold: z.union([...PRISM_ON_OFF]).default(DEFAULT_PRISM_SETTINGS.sidebarNavFold),
  thoughtTranslate: z.union([...PRISM_THOUGHT_TRANSLATE]).default(DEFAULT_PRISM_SETTINGS.thoughtTranslate),
  thoughtTrigger: z.union([...PRISM_THOUGHT_TRIGGERS]).default(DEFAULT_PRISM_SETTINGS.thoughtTrigger),
  thoughtView: z.union([...PRISM_THOUGHT_VIEWS]).default(DEFAULT_PRISM_SETTINGS.thoughtView),
  telemetryModule: z.union([...PRISM_AUTO_MODES]).default(DEFAULT_PRISM_SETTINGS.telemetryModule),
  telemetryQuotaMode: z.union([...PRISM_TELEMETRY_QUOTA_MODES]).default(DEFAULT_PRISM_SETTINGS.telemetryQuotaMode),
  telemetryMetrics: z.string().default(DEFAULT_PRISM_SETTINGS.telemetryMetrics),
  telemetrySpeedCard: z.boolean().default(DEFAULT_PRISM_SETTINGS.telemetrySpeedCard),
  telemetryCardOrder: z.string().default(DEFAULT_PRISM_SETTINGS.telemetryCardOrder),
  effortSliderModule: z.union([...PRISM_AUTO_MODES]).default(DEFAULT_PRISM_SETTINGS.effortSliderModule),
  effortSliderMaterial: z.union([...PRISM_EFFORT_SLIDER_MATERIALS]).default(DEFAULT_PRISM_SETTINGS.effortSliderMaterial),
  effortMemory: z.union([...PRISM_ON_OFF]).default(DEFAULT_PRISM_SETTINGS.effortMemory),
  periodicModelPicker: z.union(['standard', 'keyboard3d', 'off']).default(DEFAULT_PRISM_SETTINGS.periodicModelPicker),
  projectPartitions: z.union([...PRISM_ON_OFF]).default(DEFAULT_PRISM_SETTINGS.projectPartitions),
  sidebarStudio: z.union([...PRISM_ON_OFF]).default(DEFAULT_PRISM_SETTINGS.sidebarStudio),
  sidePanelVerticalTabs: z.union([...PRISM_ON_OFF]).default(DEFAULT_PRISM_SETTINGS.sidePanelVerticalTabs),
  sidePanelHoverExpand: z.union([...PRISM_ON_OFF]).default(DEFAULT_PRISM_SETTINGS.sidePanelHoverExpand),
  nativeSidebarGuide: z.union([...PRISM_ON_OFF]).default(DEFAULT_PRISM_SETTINGS.nativeSidebarGuide),
  hiddenDockTabs: z.string().default(DEFAULT_PRISM_SETTINGS.hiddenDockTabs),
  storageGuard: z.union([...PRISM_ON_OFF]).default(DEFAULT_PRISM_SETTINGS.storageGuard),
  organizationJson: z.string().default(DEFAULT_PRISM_SETTINGS.organizationJson),
  autoUpdate: z.union([...PRISM_ON_OFF]).default(DEFAULT_PRISM_SETTINGS.autoUpdate),
  updateChannel: z.union(['stable', 'beta']).default(DEFAULT_PRISM_SETTINGS.updateChannel),
  omniModule: z.union([...PRISM_ON_OFF]).default(DEFAULT_PRISM_SETTINGS.omniModule),
  linkTarget: z.union([...PRISM_LINK_TARGETS]).default(DEFAULT_PRISM_SETTINGS.linkTarget),
  pollIntervalMs: z.number().min(500).max(60000).default(DEFAULT_PRISM_SETTINGS.pollIntervalMs),
  autoPromptCdpRelaunch: z.boolean().default(false),
  autoRelaunchOnBareLaunch: z.boolean().default(false),
}) as unknown as z<PrismSettings>

function oneOf<T extends string>(val: unknown, list: readonly T[]): T | undefined {
  return typeof val === 'string' && (list as readonly string[]).includes(val) ? (val as T) : undefined
}

function coerceBool(val: unknown): boolean | undefined {
  if (typeof val === 'boolean') return val
  if (val === 'on' || val === 'true' || val === '1' || val === 1) return true
  if (val === 'off' || val === 'false' || val === '0' || val === 0) return false
  return undefined
}

function coerceOnOff(val: unknown): PrismOnOff | undefined {
  const b = coerceBool(val)
  if (b !== undefined) return b ? 'on' : 'off'
  return undefined
}

function coerceAutoMode(val: unknown): PrismAutoMode | undefined {
  if (val === 'auto') return 'auto'
  return coerceOnOff(val)
}

function coerceAmbient(val: unknown): PrismAmbientIntensity | undefined {
  const s = typeof val === 'number' && Number.isFinite(val)
    ? String(val > 0 && val <= 1 ? Math.round(val * 100) : Math.round(val))
    : typeof val === 'string' ? val.trim() : ''
  if (s === '0.35') return '35'
  if (s === '0.7') return '70'
  if (s === '1') return '100'
  return oneOf(s, PRISM_AMBIENT_INTENSITIES)
}

function migrateMascot(val: unknown): PrismMascotMode | undefined {
  if (val === true) return 'whale'
  const roster = parsePrismMascotRoster(val)
  if (roster === null) return undefined
  const lower = typeof val === 'string' ? val.trim().toLowerCase() : 'off'
  if (lower === 'whale' || lower === 'clawd' || lower === 'cat' || lower === 'dragon' || lower === 'crew') return lower
  return encodePrismMascotRoster(roster)
}

function migrateLanguage(val: unknown): PrismLanguage | undefined {
  if (typeof val !== 'string') return undefined
  const trimmed = val.trim()
  const lower = trimmed.toLowerCase()
  if (lower === 'yue' || lower === 'zh-yue') return 'zh-CN'
  if (lower === 'zh' || lower === 'zh-cn' || lower === 'zh-hans') return 'zh-CN'
  if (lower === 'zh-tw' || lower === 'zh-hk' || lower === 'zh-hant') return 'zh-TW'
  return oneOf(trimmed, PRISM_LANGUAGES)
}

/**
 * Validate and sanitize a single Prism setting key, applying legacy migrations.
 * @param key - Setting key name.
 * @param val - Untrusted input value.
 * @returns Sanitized value, or `undefined` if invalid/unknown.
 */
export function sanitizePrismKeyVal<K extends keyof PrismSettings>(
  key: K,
  val: unknown,
): PrismSettings[K] | undefined {
  switch (key) {
    case 'enabled':
    case 'ignoreReducedMotion':
    case 'homeRipple':
    case 'homeGlow':
    case 'seasonalTouches':
    case 'composerRestyle':
    case 'smoothCaret':
    case 'contextMenu':
    case 'codeLigatures':
    case 'sidebarRestyle':
    case 'sidebarCompact':
    case 'telemetrySpeedCard':
      return coerceBool(val) as PrismSettings[K] | undefined
    case 'telemetryMetrics':
      return sanitizeTelemetryMetrics(val) as PrismSettings[K] | undefined
    case 'telemetryCardOrder':
      return sanitizeTelemetryBlockOrder(val) as PrismSettings[K] | undefined
    case 'autoPromptCdpRelaunch':
    case 'autoRelaunchOnBareLaunch':
      return val === undefined ? undefined : (coerceBool(val) as PrismSettings[K] | undefined)
    case 'palette': {
      if (val === 'claude') return 'warm' as PrismSettings[K]
      return oneOf(val, PRISM_PALETTES) as PrismSettings[K] | undefined
    }
    case 'lightPreset':
      return oneOf(val, PRISM_LIGHT_PRESETS) as PrismSettings[K] | undefined
    case 'darkAuraStyle':
      return oneOf(val, PRISM_DARK_AURA_STYLES) as PrismSettings[K] | undefined
    case 'accentTone':
      return oneOf(val, PRISM_ACCENT_TONES) as PrismSettings[K] | undefined
    case 'cornerStyle':
      return oneOf(val, PRISM_CORNER_STYLES) as PrismSettings[K] | undefined
    case 'ambientIntensity':
      return coerceAmbient(val) as PrismSettings[K] | undefined
    case 'darkAura':
      return oneOf(val, PRISM_DARK_AURAS) as PrismSettings[K] | undefined
    case 'performanceMode': {
      if (val === 'eco') return 'performance' as PrismSettings[K]
      if (val === 'auto') return 'balanced' as PrismSettings[K]
      return oneOf(val, PRISM_PERFORMANCE_MODES) as PrismSettings[K] | undefined
    }
    case 'motionLevel':
      return oneOf(val, PRISM_MOTION_LEVELS) as PrismSettings[K] | undefined
    case 'targetFps': {
      const str = typeof val === 'number' && Number.isFinite(val) ? String(val) : val
      return oneOf(str, PRISM_TARGET_FPS) as PrismSettings[K] | undefined
    }
    case 'homeLayout':
    case 'homeMode':
      return oneOf(val, PRISM_HOME_LAYOUTS) as PrismSettings[K] | undefined
    case 'ripple':
    case 'composer':
    case 'sidebar':
    case 'sidebarNavFold':
    case 'inlineDiff':
    case 'batterySaver':
    case 'customCss':
    case 'promptEnhancer':
    case 'contextGuard':
    case 'strictInputFocus':
    case 'hostPerf':
    case 'autoUpdate':
    case 'projectPartitions':
    case 'sidebarStudio':
    case 'sidePanelVerticalTabs':
    case 'sidePanelHoverExpand':
    case 'nativeSidebarGuide':
    case 'storageGuard':
    case 'effortMemory':
    case 'omniModule':
      return coerceOnOff(val) as PrismSettings[K] | undefined
    case 'compactThreshold':
      return oneOf(String(val), ['off', '75', '80', '85', '90']) as PrismSettings[K] | undefined
    case 'convRipple':
      return oneOf(val, PRISM_CONV_RIPPLES) as PrismSettings[K] | undefined
    case 'periodicModelPicker':
      return (val === 'on' || val === true || val === '3d' ? 'keyboard3d'
        : val === '2d' || val === 'lowpower' ? 'standard'
        : val === false ? 'off' : oneOf(val, ['standard', 'keyboard3d', 'off'])) as PrismSettings[K] | undefined
    case 'logoInk':
      return oneOf(val, PRISM_LOGO_INKS) as PrismSettings[K] | undefined
    case 'userBubbleStyle':
      return oneOf(val, PRISM_USER_BUBBLE_STYLES) as PrismSettings[K] | undefined
    case 'permissionIconTone':
      return oneOf(val, ['off', 'duotone']) as PrismSettings[K] | undefined
    case 'language':
    case 'lang':
      return migrateLanguage(val) as PrismSettings[K] | undefined
    case 'hostLocalization':
      return oneOf(val, PRISM_HOST_LOCALIZATIONS) as PrismSettings[K] | undefined
    case 'placeholderStyle':
    case 'promptStyle':
      return oneOf(val, PRISM_PLACEHOLDER_STYLES) as PrismSettings[K] | undefined
    case 'scrollBottomMotion':
      return oneOf(val, PRISM_SCROLL_MOTIONS) as PrismSettings[K] | undefined
    case 'chatFont':
      return oneOf(val, CHAT_FONT_PRESETS) as PrismSettings[K] | undefined
    case 'uiFontSize':
      return oneOf(val, ['default', '12px', '14px', '16px']) as PrismSettings[K] | undefined
    case 'codeFont':
      return oneOf(val, CODE_FONT_PRESETS) as PrismSettings[K] | undefined
    case 'chatFontCustom':
    case 'codeFontCustom':
      return (typeof val === 'string'
        ? sanitizeCustomFontInput(val).normalized
        : undefined) as PrismSettings[K] | undefined
    case 'mascot':
      return migrateMascot(val) as PrismSettings[K] | undefined
    case 'mascotHabitat':
      return oneOf(val, PRISM_HABITAT_MODES) as PrismSettings[K] | undefined
    case 'thoughtTranslate':
      return oneOf(val, PRISM_THOUGHT_TRANSLATE) as PrismSettings[K] | undefined
    case 'thoughtTrigger':
      return oneOf(val, PRISM_THOUGHT_TRIGGERS) as PrismSettings[K] | undefined
    case 'thoughtView':
      return oneOf(val, PRISM_THOUGHT_VIEWS) as PrismSettings[K] | undefined
    case 'telemetryModule':
    case 'effortSliderModule':
      return coerceAutoMode(val) as PrismSettings[K] | undefined
    case 'effortSliderMaterial':
      return oneOf(val, PRISM_EFFORT_SLIDER_MATERIALS) as PrismSettings[K] | undefined
    case 'telemetryQuotaMode':
      return oneOf(val, PRISM_TELEMETRY_QUOTA_MODES) as PrismSettings[K] | undefined
    case 'organizationJson':
      if (typeof val !== 'string' || val.length > 262144) return undefined
      try { const parsed = JSON.parse(val); return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? val as PrismSettings[K] : undefined } catch { return undefined }
    case 'hiddenDockTabs':
      if (val === '') return '' as PrismSettings[K]
      if (typeof val !== 'string' || val.length > 16384) return undefined
      try {
        const parsed: unknown = JSON.parse(val)
        return Array.isArray(parsed) && parsed.length <= 64 && parsed.every(item => typeof item === 'string' && item.length <= 240)
          && parseHiddenDockTabs(val).format === 'native'
          ? JSON.stringify([...new Set(parsed)]) as PrismSettings[K] : undefined
      } catch { return undefined }
    case 'updateChannel':
      return oneOf(val, ['stable', 'beta']) as PrismSettings[K] | undefined
    case 'linkTarget':
      return oneOf(val, PRISM_LINK_TARGETS) as PrismSettings[K] | undefined
    case 'pollIntervalMs': {
      const n = typeof val === 'number' ? val : Number(val)
      if (!Number.isFinite(n)) return undefined
      return Math.max(500, Math.min(60000, Math.round(n))) as PrismSettings[K]
    }
  }
}

/**
 * Normalize a partial/untrusted settings object onto complete `PrismSettings`,
 * synchronizing all alias pairs (`homeLayout`/`homeMode`, `homeRipple`/`ripple`,
 * `language`/`lang`, `composerRestyle`/`composer`, `placeholderStyle`/`promptStyle`,
 * `sidebarRestyle`/`sidebar`) and applying legacy migrations.
 * @param raw - Raw settings record (possibly partial or containing legacy keys).
 * @returns Fully normalized `PrismSettings`.
 */
export function normalizePrismSettings(raw?: Readonly<Record<string, unknown>> | Partial<PrismSettings>): PrismSettings {
  const next: PrismSettings = { ...DEFAULT_PRISM_SETTINGS }
  if (!raw) return next

  const record = raw as Record<string, unknown>
  for (const key of Object.keys(DEFAULT_PRISM_SETTINGS) as (keyof PrismSettings)[]) {
    if (!Object.hasOwn(record, key)) continue
    const clean = sanitizePrismKeyVal(key, record[key])
    if (clean !== undefined) {
      (next as unknown as Record<string, unknown>)[key] = clean
    }
  }

  // Resolve canonical <-> alias pairs (canonical wins when both differ, alias updates canonical if only alias supplied)
  if (Object.hasOwn(record, 'homeMode') && !Object.hasOwn(record, 'homeLayout')) {
    next.homeLayout = next.homeMode
  } else {
    next.homeMode = next.homeLayout
  }

  if (Object.hasOwn(record, 'ripple') && !Object.hasOwn(record, 'homeRipple')) {
    next.homeRipple = next.ripple === 'on'
  } else {
    next.ripple = next.homeRipple ? 'on' : 'off'
  }

  if (Object.hasOwn(record, 'lang') && !Object.hasOwn(record, 'language')) {
    next.language = next.lang
  } else {
    next.lang = next.language
  }

  if (Object.hasOwn(record, 'composer') && !Object.hasOwn(record, 'composerRestyle')) {
    next.composerRestyle = next.composer === 'on'
  } else {
    next.composer = next.composerRestyle ? 'on' : 'off'
  }

  if (Object.hasOwn(record, 'promptStyle') && !Object.hasOwn(record, 'placeholderStyle')) {
    next.placeholderStyle = next.promptStyle
  } else {
    next.promptStyle = next.placeholderStyle
  }

  if (Object.hasOwn(record, 'sidebar') && !Object.hasOwn(record, 'sidebarRestyle')) {
    next.sidebarRestyle = next.sidebar === 'on'
  } else {
    next.sidebar = next.sidebarRestyle ? 'on' : 'off'
  }

  return next
}

/**
 * Expand a single-key or partial patch so alias pairs always remain synchronized.
 * @param patch - Partial Prism settings update.
 * @returns Synchronized partial patch ready for persistence.
 */
export function expandAliasPatch(patch: Partial<PrismSettings>): Partial<PrismSettings> {
  const out: Partial<PrismSettings> = {}
  const record = patch as Record<string, unknown>
  for (const key of Object.keys(patch) as (keyof PrismSettings)[]) {
    const clean = sanitizePrismKeyVal(key, record[key])
    if (clean !== undefined) {
      (out as unknown as Record<string, unknown>)[key] = clean
    }
  }
  if (out.homeLayout !== undefined) out.homeMode = out.homeLayout
  else if (out.homeMode !== undefined) out.homeLayout = out.homeMode

  if (out.homeRipple !== undefined) out.ripple = out.homeRipple ? 'on' : 'off'
  else if (out.ripple !== undefined) out.homeRipple = out.ripple === 'on'

  if (out.language !== undefined) out.lang = out.language
  else if (out.lang !== undefined) out.language = out.lang

  if (out.composerRestyle !== undefined) out.composer = out.composerRestyle ? 'on' : 'off'
  else if (out.composer !== undefined) out.composerRestyle = out.composer === 'on'

  if (out.placeholderStyle !== undefined) out.promptStyle = out.placeholderStyle
  else if (out.promptStyle !== undefined) out.placeholderStyle = out.promptStyle

  if (out.sidebarRestyle !== undefined) out.sidebar = out.sidebarRestyle ? 'on' : 'off'
  else if (out.sidebar !== undefined) out.sidebarRestyle = out.sidebar === 'on'

  return out
}

const SECRET_TOKEN_RE = /\b(?:sk|rk|pk|ak|AIza|xai-)[A-Za-z0-9_-]{8,}\b/g
const GH_TOKEN_RE = /\b(?:ghp_|github_pat_)[A-Za-z0-9_]{8,}\b/g
const BEARER_RE = /\bbearer\s+[a-z0-9._~+/=-]{8,}/gi
const BASIC_AUTH_URL_RE = /(https?:\/\/)([^/\s:@]+):([^/\s@]+)@/gi

/**
 * Redact API keys (`sk-*`, `rk-*`, `pk-*`, `ak-*`, `AIza*`, `xai-*`, `ghp_*`,
 * `github_pat_*`), `Bearer` tokens, and basic-auth credentials inside URLs.
 * @param input - String that may contain secrets.
 * @returns Redacted string safe for config export.
 */
export function redactSecrets(input: string): string {
  return input
    .replaceAll(BASIC_AUTH_URL_RE, '$1***@')
    .replaceAll(BEARER_RE, 'Bearer [REDACTED]')
    .replaceAll(GH_TOKEN_RE, '[REDACTED]')
    .replaceAll(SECRET_TOKEN_RE, '[REDACTED]')
}

/** Optional exported thought-translator profile (never carries `apiKey`). */
export interface ExportedThoughtProfile {
  /** Profile display name. */
  name: string
  /** OpenAI-compatible base URL. */
  baseUrl: string
  /** Model identifier. */
  model: string
  /** Optional auxiliary API wire protocol. */
  protocol?: 'openai-compat' | 'gemini' | 'anthropic' | undefined
}

/** Translation polishing preset stored globally (legacy `tech` normalizes to `technical`). */
export type ExportedThoughtStylePreset = 'technical' | 'concise' | 'custom'

/** Optional exported thought-translator configuration block. */
export interface ExportedThoughtConfig {
  /** Global thought translation style preset. */
  stylePreset?: ExportedThoughtStylePreset | undefined
  /** Optional global custom polishing system prompt (truncated to 4000 chars). */
  customPrompt?: string | undefined
  /** Sanitized endpoint profiles (API keys stripped). */
  profiles?: ExportedThoughtProfile[] | undefined
  /** Active profile name. */
  activeProfile?: string | undefined
  /** Active profile position, disambiguating profiles with the same display name. */
  activeProfileIndex?: number | undefined
}

function normalizeThoughtStylePreset(value: unknown): ExportedThoughtStylePreset | undefined {
  if (value === 'tech' || value === 'technical') return 'technical'
  if (value === 'concise' || value === 'custom') return value
  return undefined
}

/** Sanitized JSON export envelope for Prism configuration backups. */
export interface PrismConfigExport {
  /** Envelope schema marker. */
  schema: 'obsidian-prism-config-v1'
  /** Package version at export time. */
  version: string
  /** ISO-8601 export timestamp. */
  exportedAt: string
  /** Complete sanitized supported Prism visual settings. */
  settings: PrismSettings
  /** Optional sanitized thought profiles (API keys omitted). */
  thought?: ExportedThoughtConfig | undefined
  nativeAppearance?: NativeAppearance | undefined
}

/**
 * Build a sanitized JSON-serializable backup of Prism settings, stripping all
 * API keys and redacting secret patterns from strings.
 * @param settings - Current Prism settings.
 * @param options - Optional version string and thought config.
 * @returns Sanitized configuration export object.
 */
export function buildSanitizedConfigExport(
  settings: PrismSettings,
  options?: { version?: string; thought?: ExportedThoughtConfig },
): PrismConfigExport {
  const cleanSettings = normalizePrismSettings(settings)
  const payload: PrismConfigExport = {
    schema: 'obsidian-prism-config-v1',
    version: options?.version ?? PRISM_RELEASE.slice(1),
    exportedAt: new Date().toISOString(),
    settings: cleanSettings,
  }
  if (options?.thought !== undefined) {
    const profiles = (options.thought.profiles ?? []).slice(0, 16).map(p => ({
      name: redactSecrets(p.name).slice(0, 120),
      baseUrl: redactSecrets(p.baseUrl).slice(0, 500),
      model: redactSecrets(p.model).slice(0, 120),
      ...(p.protocol === 'gemini' || p.protocol === 'anthropic' || p.protocol === 'openai-compat'
        ? { protocol: p.protocol } : {}),
    }))
    payload.thought = {
      stylePreset: normalizeThoughtStylePreset(options.thought.stylePreset) ?? 'technical',
      customPrompt: typeof options.thought.customPrompt === 'string'
        ? redactSecrets(options.thought.customPrompt).slice(0, 4000)
        : '',
      profiles,
      ...(options.thought.activeProfile !== undefined
        ? { activeProfile: redactSecrets(options.thought.activeProfile).slice(0, 120) }
        : {}),
      ...(profiles.length > 0
        && Number.isInteger(options.thought.activeProfileIndex)
        && options.thought.activeProfileIndex !== undefined
        && options.thought.activeProfileIndex >= 0
        && options.thought.activeProfileIndex < profiles.length
        ? { activeProfileIndex: options.thought.activeProfileIndex }
        : {}),
    }
  }
  return payload
}

/** Maximum byte size permitted for imported Prism JSON payloads (128 KiB). */
export const MAX_CONFIG_IMPORT_BYTES = 131072

/** Validation error codes for {@link validateImportedConfigJson}. */
export type ConfigImportErrorCode =
  | 'payload-too-large'
  | 'invalid-json'
  | 'invalid-root'
  | 'no-valid-keys'

/** Discriminated result returned by {@link validateImportedConfigJson}. */
export type ConfigImportResult =
  | { ok: true; settings: Partial<PrismSettings>; thought?: ExportedThoughtConfig | undefined; nativeAppearance?: NativeAppearance | undefined }
  | { ok: false; error: ConfigImportErrorCode }

const FORBIDDEN_IMPORT_KEYS = new Set(['__proto__', 'constructor', 'prototype'])
const SENSITIVE_KEY_NAME_RE = /apikey|secret|token|password/i

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function hasUnsafeKeys(obj: unknown): boolean {
  // The input is byte-bounded. Scan all levels without recursing on untrusted JSON.
  const pending = [obj]
  while (pending.length) {
    const value = pending.pop()
    if (typeof value !== 'object' || value === null) continue
    for (const [key, child] of Object.entries(value)) {
      if (FORBIDDEN_IMPORT_KEYS.has(key)) return true
      if (typeof child === 'object' && child !== null) pending.push(child)
    }
  }
  return false
}

// beta.10 src/daemon/prism-dock-reset.mjs exports more than appearance. Never
// inherit new Harness settings or service options just because the schema grows.
const DOCK_THEME_KEYS = [
  'palette', 'lightPreset', 'darkAuraStyle', 'accentTone', 'cornerStyle', 'ambientIntensity', 'darkAura',
  'performanceMode', 'motionLevel', 'targetFps', 'language', 'lang', 'mascot', 'ignoreReducedMotion',
  'homeLayout', 'homeMode', 'homeRipple', 'ripple', 'homeGlow', 'convRipple', 'logoInk', 'userBubbleStyle', 'permissionIconTone',
  'composerRestyle', 'composer', 'placeholderStyle', 'promptStyle', 'smoothCaret', 'scrollBottomMotion',
  'sidebarRestyle', 'sidebar', 'sidebarCompact', 'sidebarNavFold', 'uiFontSize', 'chatFont', 'codeFont', 'codeLigatures',
] as const satisfies readonly (keyof PrismSettings)[]

function importDockTheme(document: Record<string, unknown>): ConfigImportResult {
  const { config, version, exportedAt } = document
  // Dock accepts a bare { config } too. Never combine envelopes with another import path.
  if (!isPlainRecord(config) || Object.keys(document).some(key => !['version', 'exportedAt', 'config'].includes(key))
    || (version !== undefined && version !== 1)
    || (exportedAt !== undefined && (typeof exportedAt !== 'string' || new Date(exportedAt).toJSON() !== exportedAt))) {
    return { ok: false, error: 'invalid-root' }
  }

  const patch: Partial<PrismSettings> = {}
  for (const key of DOCK_THEME_KEYS) {
    const value = config[key]
    // Dock booleans can also be on/off. Its enums never use boolean or numeric aliases.
    if (typeof DEFAULT_PRISM_SETTINGS[key] === 'boolean') {
      if (typeof value !== 'boolean' && value !== 'on' && value !== 'off') continue
    } else if (typeof value !== 'string') continue
    if ((key === 'chatFont' || key === 'codeFont') && value === 'custom') {
      const customKey = key === 'chatFont' ? 'chatFontCustom' : 'codeFontCustom'
      const family = config[customKey]
      if (typeof family !== 'string') continue
      const clean = sanitizeCustomFontInput(family)
      if (clean.hadRejected || !clean.normalized) continue
      patch[customKey] = clean.normalized
    }
    const clean = sanitizePrismKeyVal(key, value)
    if (clean !== undefined) Object.assign(patch, { [key]: clean })
  }
  const nativeAppearance = importUpstreamAppearance(config)
  if (!Object.keys(patch).length && !nativeAppearance) return { ok: false, error: 'no-valid-keys' }
  return { ok: true, settings: expandAliasPatch(patch), ...(nativeAppearance ? { nativeAppearance } : {}) }
}

/**
 * Parse and validate an imported JSON config string, rejecting oversized payloads,
 * prototype-pollution keys, and sensitive credential fields while migrating legacy values.
 * @param jsonText - Raw JSON string pasted or loaded by the user.
 * @returns Validated partial settings + optional sanitized thought profiles, or an error code.
 */
export function validateImportedConfigJson(jsonText: string): ConfigImportResult {
  if (new TextEncoder().encode(jsonText).byteLength > MAX_CONFIG_IMPORT_BYTES) {
    return { ok: false, error: 'payload-too-large' }
  }
  let parsed: unknown
  try {
    // Windows editors can prefix an otherwise valid exported UTF-8 document with a BOM.
    parsed = JSON.parse(jsonText.replace(/^\uFEFF/, ''))
  } catch {
    return { ok: false, error: 'invalid-json' }
  }
  if (!isPlainRecord(parsed) || hasUnsafeKeys(parsed)) {
    return { ok: false, error: 'invalid-root' }
  }

  if (Object.hasOwn(parsed, 'config')) return importDockTheme(parsed)

  const rawSettings = isPlainRecord(parsed.settings) ? parsed.settings : parsed
  const patch: Partial<PrismSettings> = {}
  let validCount = 0

  for (const key of Object.keys(rawSettings)) {
    if (FORBIDDEN_IMPORT_KEYS.has(key) || SENSITIVE_KEY_NAME_RE.test(key)) continue
    if (!Object.hasOwn(DEFAULT_PRISM_SETTINGS, key)) continue
    const typedKey = key as keyof PrismSettings
    const clean = sanitizePrismKeyVal(typedKey, rawSettings[key])
    if (clean !== undefined) {
      (patch as unknown as Record<string, unknown>)[typedKey] = clean
      validCount++
    }
  }

  let thought: ExportedThoughtConfig | undefined
  if (isPlainRecord(parsed.thought)) {
    const rawProfiles = Array.isArray(parsed.thought.profiles) ? parsed.thought.profiles : undefined
    const validProfiles: ExportedThoughtProfile[] = []
    for (const entry of (rawProfiles ?? []).slice(0, 16)) {
      if (!isPlainRecord(entry)) continue
      const baseUrl = typeof entry.baseUrl === 'string' ? entry.baseUrl.trim() : ''
      if (!/^https?:\/\//i.test(baseUrl)) continue
      const name = typeof entry.name === 'string' ? redactSecrets(entry.name).slice(0, 120) : 'Profile'
      const model = typeof entry.model === 'string' ? redactSecrets(entry.model).slice(0, 120) : ''
      validProfiles.push({
        name,
        baseUrl: redactSecrets(baseUrl).slice(0, 500),
        model,
        ...(entry.protocol === 'gemini' || entry.protocol === 'anthropic' || entry.protocol === 'openai-compat'
          ? { protocol: entry.protocol } : {}),
      })
    }
    const stylePreset = normalizeThoughtStylePreset(parsed.thought.stylePreset)
    const customPrompt = typeof parsed.thought.customPrompt === 'string'
      ? redactSecrets(parsed.thought.customPrompt).slice(0, 4000)
      : undefined
    if (validProfiles.length > 0 || stylePreset !== undefined || customPrompt !== undefined) {
      const allProfilesValid = rawProfiles !== undefined && validProfiles.length === rawProfiles.length
      thought = {
        ...(stylePreset !== undefined ? { stylePreset } : {}),
        ...(customPrompt !== undefined ? { customPrompt } : {}),
        ...(rawProfiles !== undefined ? { profiles: validProfiles } : {}),
        ...(validProfiles.length > 0 && typeof parsed.thought.activeProfile === 'string'
          ? { activeProfile: redactSecrets(parsed.thought.activeProfile).slice(0, 120) }
          : {}),
        ...(validProfiles.length > 0
          && allProfilesValid
          && rawProfiles !== undefined
          && typeof parsed.thought.activeProfileIndex === 'number'
          && Number.isInteger(parsed.thought.activeProfileIndex)
          && parsed.thought.activeProfileIndex >= 0
          && parsed.thought.activeProfileIndex < rawProfiles.length
          // Filtering an invalid entry must not select a different profile by position.
          ? { activeProfileIndex: parsed.thought.activeProfileIndex }
          : {}),
      }
    }
  }

  const nativeAppearance = sanitizeNativeAppearance(parsed.nativeAppearance) ?? importUpstreamAppearance(rawSettings)
  if (validCount === 0 && thought === undefined && nativeAppearance === undefined) {
    return { ok: false, error: 'no-valid-keys' }
  }

  return {
    ok: true,
    settings: expandAliasPatch(patch),
    ...(thought !== undefined ? { thought } : {}),
    ...(nativeAppearance !== undefined ? { nativeAppearance } : {}),
  }
}
