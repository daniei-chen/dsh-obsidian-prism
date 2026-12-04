// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { buildPreBootCss, buildPreBootInjections, buildPreBootScript, type HostThemePreference } from '../src/theme/host/preboot.ts'
import { DEFAULT_PRISM_SETTINGS } from '../src/theme/shared/schema.ts'
const settings = { ...DEFAULT_PRISM_SETTINGS, palette: 'obsidian' as const }

afterEach(() => {
  document.head.replaceChildren()
  document.body.removeAttribute('style')
  for (const name of document.documentElement.getAttributeNames()) document.documentElement.removeAttribute(name)
  vi.unstubAllGlobals()
})

describe('native first-paint palette', () => {
  it.each([
    ['system', 'light', true, 'light'], ['system', 'dark', false, 'dark'],
    ['light', 'dark', true, 'light'], ['dark', 'light', false, 'dark'],
    ['system', '', false, 'light'], ['system', '', true, 'dark'],
  ] as const)('follows %s with host scheme %s and system dark %s', (preference, declared, systemDark, expected) => {
    const native = document.createElement('style')
    native.textContent = declared ? `:root{color-scheme:${declared}}` : ''
    const prism = document.createElement('style'); prism.textContent = buildPreBootCss(settings)
    document.head.append(native, prism)
    vi.stubGlobal('matchMedia', () => ({ matches: systemDark }))
    new Function(buildPreBootScript(settings, preference as HostThemePreference))()
    expect(document.documentElement.getAttribute('data-ag-cs-theme')).toBe(expected)
    expect(document.documentElement.style.colorScheme).toBe(expected)
    expect(getComputedStyle(document.body).backgroundColor).toBe(expected === 'light' ? 'rgb(255, 255, 255)' : 'rgb(11, 11, 14)')
    if (expected === 'light') expect(getComputedStyle(document.body).getPropertyValue('--dsw-specific-sidebar-fill')).toBe('#fff')
  })

  it('keeps bootstrapping readable if the system-media API fails and leaves a disabled theme untouched', () => {
    vi.stubGlobal('matchMedia', () => { throw new Error('media unavailable') })
    expect(() => new Function(buildPreBootScript(DEFAULT_PRISM_SETTINGS, 'system'))()).not.toThrow()
    expect(document.documentElement.getAttribute('data-ag-cs-theme')).toBe('light')
    expect(buildPreBootInjections({ ...DEFAULT_PRISM_SETTINGS, enabled: false }, 'dark')).toEqual([])
  })
})
