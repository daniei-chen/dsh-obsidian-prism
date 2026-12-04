/**
 * Pre-boot anti-flash CSS and `<head>` injection builder for
 * `@deepseek-ai/dsh-client-ui-prism`.
 *
 * Emits critical surface variables and `html[data-ag-cs-*]` attributes before
 * first paint so there is zero white/dark flash while dynamic client bundles load.
 */

import type { IndexInjection } from '@deepseek-ai/dsh-host-webserver'
import {
  DEFAULT_PRISM_SETTINGS, normalizePrismSettings, type PrismSettings,
} from '../shared/schema.ts'

/** Host theme preference union matching `@deepseek-ai/dsh-client-ui-theme`. */
export type HostThemePreference = 'light' | 'dark' | 'system'

/**
 * Resolve concrete `'dark' | 'light'` mode from Prism settings + host preference.
 * @param settings - Normalized Prism settings.
 * @param hostPref - Host theme preference (`'light' | 'dark' | 'system'`).
 * @param systemDark - Whether OS `prefers-color-scheme: dark` matches.
 * @returns Concrete `'dark' | 'light'` theme mode.
 */
export function resolveBootThemeMode(
  settings: PrismSettings,
  hostPref: HostThemePreference,
  systemDark = true,
): 'dark' | 'light' {
  if (settings.palette === 'host') {
    if (hostPref === 'dark') return 'dark'
    if (hostPref === 'light') return 'light'
    return systemDark ? 'dark' : 'light'
  }
  if (hostPref === 'light') return 'light'
  if (hostPref === 'dark') return 'dark'
  return systemDark ? 'dark' : 'light'
}

/**
 * Build critical pre-paint CSS for `<head>` so background/sidebar/foreground/primary
 * surfaces match the selected Prism palette before `lib/client.js` executes.
 * Never contains `</style`.
 * @param settings - Normalized Prism settings.
 * @returns Minified pre-boot CSS text.
 */
export function buildPreBootCss(settings: PrismSettings): string {
  if (!settings.enabled) return ''
  return [
    'html[data-ag-cs-style][data-ag-cs-palette="obsidian"][data-ag-cs-theme="dark"],html[data-ag-cs-style][data-ag-cs-palette="obsidian"][data-ag-cs-theme="dark"] body{color-scheme:dark;background:#0B0B0E;color:#F2F2F5;--dsw-alias-bg-base:#0B0B0E;--dsw-specific-sidebar-fill:#09090B;--dsw-alias-label-primary:#F2F2F5;--dsw-alias-brand-primary:#669DF6;--ag-cs-tonal-0:#08090C;--ag-cs-tonal-1:#0D0F14;--ag-cs-tonal-2:#13161E;--ag-cs-tonal-3:#1A1E29;--ag-cs-tonal-4:#202534;}',
    'html[data-ag-cs-style][data-ag-cs-palette="warm"][data-ag-cs-theme="dark"],html[data-ag-cs-style][data-ag-cs-palette="warm"][data-ag-cs-theme="dark"] body{color-scheme:dark;background:#141413;color:#F2EFE9;--dsw-alias-bg-base:#141413;--dsw-specific-sidebar-fill:#10100F;--dsw-alias-label-primary:#F2EFE9;--dsw-alias-brand-primary:#D97757;--ag-cs-tonal-0:#0E0D0C;--ag-cs-tonal-1:#141312;--ag-cs-tonal-2:#1B1917;--ag-cs-tonal-3:#23201D;--ag-cs-tonal-4:#2B2723;}',
    'html[data-ag-cs-style][data-ag-cs-palette="obsidian"]:not([data-ag-cs-light-preset="alabaster"])[data-ag-cs-theme="light"],html[data-ag-cs-style][data-ag-cs-palette="obsidian"]:not([data-ag-cs-light-preset="alabaster"])[data-ag-cs-theme="light"] body{color-scheme:light;background:#fff;color:#0F172A;--dsw-alias-bg-base:#fff;--dsw-specific-sidebar-fill:#fff;--ag-cs-sidebar-surface:#fcfcfc;--dsw-alias-label-primary:#0F172A;--dsw-alias-brand-primary:#2563EB;--ag-cs-tonal-0:#E6EDF7;--ag-cs-tonal-1:#F4F7FB;--ag-cs-tonal-2:#FFFFFF;--ag-cs-tonal-3:#EDF3FB;--ag-cs-tonal-4:#FFFFFF;}',
    'html[data-ag-cs-style]:is([data-ag-cs-palette="warm"],[data-ag-cs-palette="obsidian"][data-ag-cs-light-preset="alabaster"])[data-ag-cs-theme="light"],html[data-ag-cs-style]:is([data-ag-cs-palette="warm"],[data-ag-cs-palette="obsidian"][data-ag-cs-light-preset="alabaster"])[data-ag-cs-theme="light"] body{color-scheme:light;background:#fff;color:#1C1814;--dsw-alias-bg-base:#fff;--dsw-specific-sidebar-fill:#fff;--ag-cs-sidebar-surface:#fcfcfc;--dsw-alias-label-primary:#1C1814;--dsw-alias-brand-primary:#C25934;--ag-cs-tonal-0:#EAE4D8;--ag-cs-tonal-1:#F6F4EE;--ag-cs-tonal-2:#FFFFFF;--ag-cs-tonal-3:#F1ECE2;--ag-cs-tonal-4:#FFFFFF;}',
  ].join('\n')
}

function normalizeHostThemePreference(hostPref: unknown): HostThemePreference {
  return hostPref === 'light' || hostPref === 'dark' || hostPref === 'system'
    ? hostPref
    : 'system'
}

function escapeInlineScriptJson(payload: unknown): string {
  return JSON.stringify(payload)
    .replaceAll('<', '\\u003c')
    .replaceAll('>', '\\u003e')
    .replaceAll('&', '\\u0026')
}

/**
 * Build `<head>` inline bootstrap script stamping `html[data-ag-cs-*]` attributes
 * and `colorScheme` synchronously before `<body>` parses.
 * Never contains `</script`.
 * @param settings - Normalized Prism settings.
 * @param hostPref - Host theme preference (`'light' | 'dark' | 'system'`).
 * @returns Inline JS snippet for `<head>`.
 */
export function buildPreBootScript(
  settings: PrismSettings,
  hostPref: HostThemePreference,
): string {
  const safeHostPref = normalizeHostThemePreference(hostPref)
  const payload = {
    palette: settings.palette,
    lightPreset: settings.lightPreset,
    accentTone: settings.accentTone,
    cornerStyle: settings.cornerStyle,
    ambientIntensity: settings.ambientIntensity,
    motionLevel: settings.motionLevel,
    performanceMode: settings.performanceMode,
    darkAuraStyle: settings.darkAuraStyle,
    darkAura: settings.darkAura,
    hostPref: safeHostPref,
  }
  return `(() => {
  const cfg = ${escapeInlineScriptJson(payload)}
  const root = document.documentElement
  // Harness prepends its saved preference as head CSS before this script.
  // Read that published scheme before Prism stamps its own attributes, so a
  // fixed app preference wins even when the operating system uses the opposite.
  const declared = root.style.colorScheme || (typeof getComputedStyle === 'function' ? getComputedStyle(root).colorScheme : '')
  let systemDark = false
  if (declared !== 'light' && declared !== 'dark') {
    try { systemDark = typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: dark)').matches } catch {}
  }
  const inherited = declared === 'dark' || (declared !== 'light' && systemDark) ? 'dark' : 'light'
  const theme = cfg.hostPref === 'dark' ? 'dark' : cfg.hostPref === 'light' ? 'light' : inherited
  const ambientMap = { '0': '0', '35': '0.35', '70': '0.7', '100': '1' }
  root.setAttribute('data-ag-cs-style', '1')
  root.setAttribute('data-ag-cs-theme', theme)
  root.setAttribute('data-ag-cs-palette', cfg.palette)
  root.setAttribute('data-ag-cs-light-preset', cfg.lightPreset)
  root.setAttribute('data-ag-cs-accent', cfg.accentTone)
  root.setAttribute('data-ag-cs-corners', cfg.cornerStyle)
  root.setAttribute('data-ag-cs-ambient', ambientMap[cfg.ambientIntensity] || '1')
  root.setAttribute('data-ag-cs-motion', cfg.motionLevel)
  root.setAttribute('data-ag-cs-perf', cfg.performanceMode)
  root.setAttribute('data-ag-cs-perf-mode', cfg.performanceMode)
  root.setAttribute('data-ag-cs-aura-style', cfg.darkAuraStyle)
  root.setAttribute('data-ag-cs-aura', cfg.darkAura)
  root.style.colorScheme = theme
})()`
}

/**
 * Produce the ordered pre-boot `IndexInjection` rows for `webserver/index-inject`.
 * @param rawSettings - Raw or normalized Prism settings.
 * @param hostPref - Host theme preference (`'light' | 'dark' | 'system'`).
 * @returns Injection rows (`[]` when Prism is disabled).
 */
export function buildPreBootInjections(
  rawSettings: Partial<PrismSettings> | undefined,
  hostPref: HostThemePreference,
): IndexInjection[] {
  const settings = normalizePrismSettings(rawSettings ?? DEFAULT_PRISM_SETTINGS)
  if (!settings.enabled) return []
  return [
    { kind: 'style', text: buildPreBootCss(settings) },
    { kind: 'script', placement: 'head', text: buildPreBootScript(settings, hostPref) },
  ]
}
