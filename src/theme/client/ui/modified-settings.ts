// SPDX-License-Identifier: GPL-3.0-only
// Adapted from RMvdesi / Obsidian Prism beta.10, dock-host-trigger.js:120–130,190–197.
// Harness settings use their own defaults and units. Never serialize a settings object into a result.
import type { PrismI18nKey } from '../../shared/i18n.ts'
import { DEFAULT_PRISM_SETTINGS, type PrismSettings } from '../../shared/schema.ts'
import { isScenePresetActive } from '../store.ts'

type Translate = (key: PrismI18nKey) => string
type Key = keyof PrismSettings
const options: Partial<Record<Key, Record<string, PrismI18nKey>>> = {
  palette: { host: 'paletteHost', warm: 'paletteWarm', obsidian: 'paletteObsidian' },
  accentTone: { follow: 'accentFollow', cobalt: 'accentCobalt', iris: 'accentIris', amber: 'accentAmber', mono: 'accentMono' },
  cornerStyle: { sharp: 'cornersSharp', balanced: 'cornersBalanced', soft: 'cornersSoft' },
  darkAura: { subtle: 'auraSubtle', balanced: 'auraBalanced', vivid: 'auraVivid' },
  darkAuraStyle: { prism: 'auraPrism', neon: 'auraNeon' },
  lightPreset: { crystal: 'lightPresetCrystal', alabaster: 'lightPresetAlabaster' },
  performanceMode: { quality: 'perfQuality', balanced: 'perfBalanced', performance: 'perfPerformance' },
  motionLevel: { standard: 'motionStandard', subtle: 'motionSubtle', ultra: 'motionUltra' },
  homeLayout: { studio: 'homeLayoutStudio', classic: 'homeLayoutClassic' },
  convRipple: { subtle: 'rippleSubtle', medium: 'rippleMedium', full: 'rippleFull' },
  language: { auto: 'followHostLanguage' },
  targetFps: { native: 'targetFpsNative' },
}

const mascotLabels: Record<string, PrismI18nKey> = {
  off: 'mascotOff', 'r:c0': 'mascotOff',
  whale: 'mascotWhale', 'r:w1': 'mascotWhale',
  clawd: 'mascotClawd', 'r:c1': 'mascotClawd',
  cat: 'mascotCat', 'r:k1': 'mascotCat',
  dragon: 'mascotDragon', 'r:d1': 'mascotDragon',
  crew: 'mascotCrew', 'r:c1,k1,w1+m': 'mascotCrew',
  crab: 'mascotDual', dual: 'mascotDual', 'r:c1,k1': 'mascotDual',
  minis: 'mascotDualMinis', 'r:c1,k1+m': 'mascotDualMinis',
  quad: 'mascotQuad', 'r:c1,k1,d1,w1': 'mascotQuad',
  'quad-minis': 'mascotQuadMinis', 'r:c1,k1,d1,w1+m': 'mascotQuadMinis',
}

function mascotDisplayValue(t: Translate, value: string): string | undefined {
  const directLabel = mascotLabels[value]
  if (directLabel) return t(directLabel)
  return undefined
}

function displayValue(t: Translate, key: Key, value: PrismSettings[Key]): string {
  if (key === 'mascot' && typeof value === 'string') return mascotDisplayValue(t, value) ?? value
  if (value == null || value === '' || value === 'default') return t('settingsDefaultValue')
  if (key === 'organizationJson') return t(value === '{}' ? 'settingsDefaultValue' : 'settingsValueCustom')
  if (value === true || value === 'on') return t('settingsValueOn')
  if (value === false || value === 'off') return t('settingsValueOff')
  const text = String(value)
  if (key === 'mascot') return mascotDisplayValue(t, text) ?? text
  const choices = options[key]
  if (choices && Object.hasOwn(choices, text)) return t(choices[text]!)
  if (value === 'auto') return t('hostI18nAuto')
  if (value === 'custom' || text.startsWith('r:')) return t('settingsValueCustom')
  if (key === 'ambientIntensity') return `${text}%`
  if (key === 'targetFps') return `${text} FPS`
  if (key === 'pollIntervalMs') return `${text} ms`
  return text
}

interface ComparisonContext {
  theme: 'system' | 'light' | 'dark'
  contentSize: number
  uiFont: string
  terminalFont: string
}

export function modifiedValues(t: Translate, settings: PrismSettings, key: Key, target: string | undefined,
  native: ComparisonContext): readonly [string, string] {
  switch (target) {
    case 'themeOverride': return [t('themeSystem'), t(native.theme === 'light' ? 'themeLight' : native.theme === 'dark' ? 'themeDark' : 'themeSystem')]
    case 'nativeContentSize': return ['14px', `${native.contentSize}px`]
    case 'uiFont': case 'uiFontCustom': return [t('chatFontDefault'), native.uiFont]
    case 'terminalFont': case 'terminalFontCustom': return [t('codeFontDefault'), native.terminalFont]
    case 'visualAccents': case 'customAssets': return [t('settingsValueOff'), t('settingsValueOn')]
    case 'scenePreset': return [t('presetUltra'), t(isScenePresetActive(settings, 'focus') ? 'presetFocus' : isScenePresetActive(settings, 'eco') ? 'presetEco' : 'presetUltra')]
    default: return [displayValue(t, key, DEFAULT_PRISM_SETTINGS[key]), displayValue(t, key, settings[key])]
  }
}
