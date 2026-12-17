// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { DEFAULT_PRISM_SETTINGS } from '../src/theme/shared/schema.ts'
import {
  buildPrismTokenOverrides,
  clearPrismRootAttributes,
  resolveEffectiveMotionLevel,
  syncPrismRootAttributes,
} from '../src/theme/client/theme-tokens.ts'

function contrast(a: string, b: string): number {
  const luminance = (hex: string) => {
    const n = Number.parseInt(hex.slice(1), 16)
    const channel = (v: number) => {
      const normalized = v / 255
      return normalized <= 0.04045 ? normalized / 12.92 : ((normalized + 0.055) / 1.055) ** 2.4
    }
    return channel((n >> 16) & 255) * 0.2126 + channel((n >> 8) & 255) * 0.7152 + channel(n & 255) * 0.0722
  }
  const first = luminance(a)
  const second = luminance(b)
  return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05)
}

describe('ui-prism theme token overrides and html[data-ag-cs-*] sync', () => {
  it('maps links, cards, tooltip pairs and menu headings through host tokens while leaving sidebar geometry to the native adapter', () => {
    for (const palette of ['obsidian', 'warm'] as const) {
      const map = buildPrismTokenOverrides({ ...DEFAULT_PRISM_SETTINGS, palette })
      expect(map['--dsw-alias-link']).toEqual(map['--dsw-alias-label-primary-bluish'])
      expect(map['--dsw-alias-card-fill']).toEqual(map['--dsw-alias-bg-layer-1'])
      expect(map['--dsw-alias-menu-group-header-fill']).toEqual(map['--dsw-alias-bg-layer-2'])
      for (const scheme of ['light', 'dark'] as const) {
        expect(contrast(map['--dsw-alias-tooltip-label']![scheme], map['--dsw-alias-tooltip-bg']![scheme])).toBeGreaterThanOrEqual(4.5)
      }
      expect(map['--dsw-specific-sidebar-fill']).toBeUndefined()
    }
    const host = buildPrismTokenOverrides({ ...DEFAULT_PRISM_SETTINGS, palette: 'host', accentTone: 'iris' })
    expect(host['--dsw-alias-link']).toEqual({ light: '#6D28D9', dark: '#BBA6FF' })
    expect(host['--dsw-alias-card-fill']).toBeUndefined()
  })
  it('covers every high-consumption rc.3 token without leaking host blue into custom accents', () => {
    const required = [
      '--dsw-specific-bubble',
      '--dsw-specific-bubble-highlight',
      '--dsw-specific-selector',
      '--dsw-specific-sidebar-nav-item-active-accent',
      '--dsw-alias-border-selected',
      '--dsw-alias-appearance-selected-fill',
      '--dsw-alias-appearance-selected-border',
      '--dsw-alias-button-elevated-fill',
      '--dsw-alias-button-floating-fill',
      '--dsw-alias-button-floating-hover',
      '--dsw-alias-button-ghost-active-fill',
      '--dsw-alias-button-ghost-active-border',
      '--dsw-alias-button-ghost-active-hover',
      '--dsw-alias-interactive-bg-hover-solid',
      '--dsw-alias-interactive-bg-hover-accent',
      '--dsw-alias-card-fill-hover',
      '--dsw-alias-card-tile-fill',
      '--dsw-alias-link',
      '--dsw-alias-toast-action',
      '--dsw-alias-state-business-tertiary',
      '--dsw-alias-label-primary-bluish',
    ] as const

    for (const palette of ['obsidian', 'warm'] as const) {
      const tokens = buildPrismTokenOverrides({ ...DEFAULT_PRISM_SETTINGS, palette, accentTone: 'iris' })
      for (const key of required) {
        expect(tokens[key], `${palette}/${key}`).toEqual({
          light: expect.any(String),
          dark: expect.any(String),
        })
      }
      expect(tokens['--dsw-alias-toast-action']).toEqual(tokens['--dsw-alias-link'])
      expect(tokens['--dsw-alias-state-business-tertiary']!.light).toContain('#7C3AED')
      expect(tokens['--dsw-alias-state-business-tertiary']!.dark).toContain('#A58AF8')
      expect(tokens['--dsw-specific-bubble-highlight']!.light).toContain('#7C3AED')
      expect(tokens['--dsw-specific-sidebar-nav-item-active-accent']!.dark).toContain('#A58AF8')
      expect(tokens['--dsw-alias-interactive-bg-hover-accent']!.light).toContain('#7C3AED')
      expect(tokens['--dsw-alias-interactive-bg-hover-accent']!.dark).toContain('#A58AF8')
    }

    const host = buildPrismTokenOverrides({ ...DEFAULT_PRISM_SETTINGS, palette: 'host', accentTone: 'amber' })
    for (const key of [
      '--dsw-alias-border-selected',
      '--dsw-alias-appearance-selected-fill',
      '--dsw-alias-appearance-selected-border',
      '--dsw-specific-bubble-highlight',
      '--dsw-specific-sidebar-nav-item-active-accent',
      '--dsw-alias-interactive-bg-hover-accent',
    ] as const) {
      expect(host[key], key).toEqual({
        light: expect.stringContaining('#B45309'),
        dark: expect.stringContaining('#F2B84B'),
      })
    }
    expect(host['--dsw-alias-toast-action']).toEqual({ light: '#92400E', dark: '#F6CB75' })
    expect(host['--dsw-alias-state-business-tertiary']).toEqual({
      light: 'color-mix(in srgb, #B45309 14%, transparent)',
      dark: 'color-mix(in srgb, #F2B84B 18%, transparent)',
    })
  })
  it('gives native menus an opaque raised surface in both light presets and dark palettes', () => {
    for (const palette of ['obsidian', 'warm'] as const) {
      for (const lightPreset of ['crystal', 'alabaster'] as const) {
        const tokens = buildPrismTokenOverrides({ ...DEFAULT_PRISM_SETTINGS, palette, lightPreset })
        expect(tokens['--dsw-specific-menu']).toEqual(tokens['--dsw-alias-bg-layer-1'])
      }
    }
  })
  it.each(['obsidian', 'warm', 'host'] as const)('keeps %s filled action labels readable for every accent and hover color', (palette) => {
    for (const accentTone of ['follow', 'cobalt', 'iris', 'amber', 'mono'] as const) {
      const tokens = buildPrismTokenOverrides({ ...DEFAULT_PRISM_SETTINGS, palette, accentTone })
      if (palette === 'host' && accentTone === 'follow') continue
      for (const scheme of ['light', 'dark'] as const) {
        const foreground = tokens['--dsw-alias-label-primary-foreground']![scheme]
        for (const key of ['--dsw-alias-button-primary-fill', '--dsw-alias-button-primary-hover']) {
          expect(contrast(foreground, tokens[key]![scheme]), `${palette}/${accentTone}/${scheme}/${key}`).toBeGreaterThanOrEqual(4.5)
        }
      }
    }
  })

  it('builds 4 palettes + Follow Host + 5 accent token overrides', () => {
    expect(buildPrismTokenOverrides({ ...DEFAULT_PRISM_SETTINGS, enabled: false })).toEqual({})
    expect(buildPrismTokenOverrides({ ...DEFAULT_PRISM_SETTINGS, palette: 'host', accentTone: 'follow' })).toEqual({})

    const hostIris = buildPrismTokenOverrides({ ...DEFAULT_PRISM_SETTINGS, palette: 'host', accentTone: 'iris' })
    expect(hostIris['--dsw-alias-brand-primary']).toEqual({ light: '#7C3AED', dark: '#A58AF8' })

    const obsidianCrystal = buildPrismTokenOverrides({ ...DEFAULT_PRISM_SETTINGS, palette: 'obsidian' })
    expect(obsidianCrystal['--dsw-alias-bg-base']).toEqual({ light: '#F4F7FB', dark: '#0B0B0E' })
    expect(obsidianCrystal['--dsw-specific-sidebar-fill']).toBeUndefined()
    expect(obsidianCrystal['--dsw-specific-sidebar-nav-item-active']).toBeUndefined()
    expect(obsidianCrystal['--dsw-specific-sidebar-nav-item-hover']).toBeUndefined()

    const obsidianAlabaster = buildPrismTokenOverrides({ ...DEFAULT_PRISM_SETTINGS, palette: 'obsidian', lightPreset: 'alabaster' })
    expect(obsidianAlabaster['--dsw-alias-bg-base']).toEqual({ light: '#F6F4EE', dark: '#0B0B0E' })

    const warm = buildPrismTokenOverrides({ ...DEFAULT_PRISM_SETTINGS, palette: 'warm' })
    expect(warm['--dsw-alias-bg-base']).toEqual({ light: '#F6F4EE', dark: '#141413' })
    expect(warm['--dsw-alias-brand-primary']).toEqual({ light: '#B54D28', dark: '#D97757' })

    const mono = buildPrismTokenOverrides({ ...DEFAULT_PRISM_SETTINGS, accentTone: 'mono' })
    expect(mono['--dsw-alias-brand-primary']).toEqual({ light: '#334155', dark: '#D4D7E0' })

    const amber = buildPrismTokenOverrides({ ...DEFAULT_PRISM_SETTINGS, accentTone: 'amber' })
    expect(amber['--dsw-alias-label-primary-foreground']).toEqual({ light: '#FFFFFF', dark: '#14120E' })
  })

  it('resolves motion level with OS prefers-reduced-motion and syncs/clears root attributes', () => {
    expect(resolveEffectiveMotionLevel({ ...DEFAULT_PRISM_SETTINGS, motionLevel: 'off' }, false)).toBe('off')
    expect(resolveEffectiveMotionLevel({ ...DEFAULT_PRISM_SETTINGS, motionLevel: 'ultra', ignoreReducedMotion: false }, true)).toBe('off')
    expect(resolveEffectiveMotionLevel({ ...DEFAULT_PRISM_SETTINGS, motionLevel: 'ultra', ignoreReducedMotion: true }, true)).toBe('ultra')

    const root = document.documentElement
    syncPrismRootAttributes(root, {
      ...DEFAULT_PRISM_SETTINGS,
      palette: 'warm',
      accentTone: 'cobalt',
      cornerStyle: 'soft',
      ambientIntensity: '35',
      sidebarCompact: true,
      codeLigatures: true,
      logoInk: 'foreground',
      userBubbleStyle: 'prism',
      homeRipple: false,
      convRipple: 'medium',
      mascot: 'off',
      telemetryModule: 'on',
      telemetryQuotaMode: 'both',
      targetFps: '120',
      effortSliderModule: 'on',
      effortMemory: 'off',
    }, 'light', false)

    expect(root.getAttribute('data-ag-cs-style')).toBe('1')
    expect(root.getAttribute('data-ag-cs-dark-aura-style')).toBe('prism')
    expect(root.getAttribute('data-ag-cs-dark-aura')).toBe('balanced')
    expect(root.getAttribute('data-ag-cs-ignore-rm')).toBe('0')
    expect(root.getAttribute('data-ag-cs-theme')).toBe('light')
    expect(root.getAttribute('data-ag-cs-palette')).toBe('warm')
    expect(root.getAttribute('data-ag-cs-accent')).toBe('cobalt')
    expect(root.getAttribute('data-ag-cs-corners')).toBe('soft')
    expect(root.getAttribute('data-ag-cs-ambient')).toBe('0.35')
    expect(root.style.getPropertyValue('--ag-ambient-mul')).toBe('0.35')
    expect(root.getAttribute('data-ag-cs-logo-ink')).toBe('foreground')
    expect(root.getAttribute('data-ag-prism-bubble-style')).toBe('prism')
    expect(root.getAttribute('data-ag-cs-home-ripple')).toBe('off')
    expect(root.getAttribute('data-ag-cs-conv-ripple')).toBe('medium')
    expect(root.getAttribute('data-ag-cs-mascot')).toBe('off')
    expect(root.getAttribute('data-ag-cs-sidebar-compact')).toBe('on')
    expect(root.getAttribute('data-ag-cs-ligatures')).toBe('1')
    expect(root.getAttribute('data-ag-cs-telemetry')).toBe('on')
    expect(root.getAttribute('data-ag-cs-telemetry-quota')).toBe('both')
    expect(root.getAttribute('data-ag-cs-perf-mode')).toBe('balanced')
    expect(root.getAttribute('data-ag-cs-target-fps')).toBe('120')
    expect(root.getAttribute('data-ag-cs-effort-slider')).toBe('on')
    expect(root.getAttribute('data-ag-cs-effort-memory')).toBe('off')

    // Repeat call exercises unchanged attribute branch
    syncPrismRootAttributes(root, {
      ...DEFAULT_PRISM_SETTINGS,
      palette: 'warm',
      accentTone: 'cobalt',
      cornerStyle: 'soft',
      ambientIntensity: '35',
      sidebarCompact: true,
      codeLigatures: true,
      logoInk: 'foreground',
      userBubbleStyle: 'prism',
      homeRipple: false,
      convRipple: 'medium',
      mascot: 'off',
      telemetryModule: 'on',
      telemetryQuotaMode: 'both',
      targetFps: '120',
      effortSliderModule: 'on',
      effortMemory: 'off',
    }, 'light', false)

    syncPrismRootAttributes(root, { ...DEFAULT_PRISM_SETTINGS, enabled: false }, 'dark')
    expect(root.hasAttribute('data-ag-cs-style')).toBe(false)

    syncPrismRootAttributes(root, {
      ...DEFAULT_PRISM_SETTINGS,
      sidebarRestyle: false,
      composerRestyle: false,
      thoughtTranslate: 'ai',
      thoughtView: 'bilingual',
    }, 'dark')
    expect(root.getAttribute('data-ag-cs-sidebar')).toBe('off')
    expect(root.getAttribute('data-ag-cs-composer')).toBe('off')
    expect(root.getAttribute('data-ag-prism-thought-view')).toBe('bilingual')
    clearPrismRootAttributes(root)
    expect(root.hasAttribute('data-ag-cs-sidebar')).toBe(false)
    expect(root.hasAttribute('data-ag-cs-perf-mode')).toBe(false)
    expect(root.hasAttribute('data-ag-prism-thought-view')).toBe(false)
    expect(root.hasAttribute('data-ag-prism-bubble-style')).toBe(false)
    expect(root.style.getPropertyValue('--ag-ambient-mul')).toBe('')
  })
})
