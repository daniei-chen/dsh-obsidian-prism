// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { resolveWallpaperThemeProfile } from '../src/theme/client/runtime/wallpaper-theme-profile.ts'

afterEach(() => {
  document.body.className = ''
  for (const attribute of [...document.documentElement.attributes]) {
    if (attribute.name.startsWith('data-')) document.documentElement.removeAttribute(attribute.name)
  }
  document.documentElement.className = ''
})

describe('native wallpaper theme profile', () => {
  it('resolves dark and light warm presets through the retained upstream resolver', () => {
    const html = document.documentElement
    html.setAttribute('data-ag-cs-theme', 'dark')
    html.setAttribute('data-ag-cs-palette', 'warm')
    expect(resolveWallpaperThemeProfile(document)).toMatchObject({
      key: 'warm-dark', isLight: false, isWarm: true, accentRgb: [217, 119, 87],
    })

    html.setAttribute('data-ag-cs-theme', 'light')
    html.setAttribute('data-ag-cs-palette', 'obsidian')
    html.setAttribute('data-ag-cs-light-preset', 'alabaster')
    expect(resolveWallpaperThemeProfile(document)).toMatchObject({
      key: 'alabaster-light', isLight: true, isWarm: true, accentRgb: [201, 100, 66],
    })
  })

  it('honors the native accent and the upstream host-theme fallbacks', () => {
    const html = document.documentElement
    html.setAttribute('data-ag-cs-theme', 'dark')
    html.setAttribute('data-ag-cs-accent', 'rose')
    expect(resolveWallpaperThemeProfile(document)).toMatchObject({
      key: 'obsidian-dark', isLight: false, isWarm: false, accentRgb: [217, 101, 112],
    })

    html.removeAttribute('data-ag-cs-theme')
    document.body.classList.add('theme-light')
    expect(resolveWallpaperThemeProfile(document)).toMatchObject({
      key: 'crystal-light', isLight: true, isWarm: false, accentRgb: [217, 101, 112],
    })
  })
})
