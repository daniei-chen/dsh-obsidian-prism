import { describe, expect, it } from 'vitest'
import { NATIVE_TERMINAL_FONTS, NATIVE_UI_FONTS } from '../src/theme/shared/native-appearance.ts'
import { MAX_CONFIG_IMPORT_BYTES, validateImportedConfigJson } from '../src/theme/shared/schema.ts'

// beta.10 src/daemon/prism-dock-reset.mjs (config-export), also used by the Dock clipboard.
const exportedAt = '2026-12-06T09:00:00.000Z'
const dock = (config: unknown) => JSON.stringify({ version: 1, exportedAt, config })

describe('beta.10 Dock theme import', () => {
  it('reads the disk/clipboard envelope and produces only the requested theme patch', () => {
    const json = dock({ palette: 'warm', accentTone: 'iris', lang: 'tr', homeRipple: false, composer: 'off' })
    expect(validateImportedConfigJson('\uFEFF' + json + '\n')).toEqual({
      ok: true,
      settings: { palette: 'warm', accentTone: 'iris', language: 'tr', lang: 'tr', homeRipple: false,
        ripple: 'off', composerRestyle: false, composer: 'off' },
    })
    expect(validateImportedConfigJson('{"config":{"palette":"claude","performanceMode":"eco"}}'))
      .toEqual({ ok: true, settings: { palette: 'warm', performanceMode: 'performance' } })
  })

  it('imports the supported permission icon tone and reduced-motion preference', () => {
    expect(validateImportedConfigJson(dock({ userBubbleStyle: 'aura', permissionIconTone: 'duotone', ignoreReducedMotion: true })))
      .toEqual({ ok: true, settings: { userBubbleStyle: 'aura', permissionIconTone: 'duotone', ignoreReducedMotion: true } })
  })

  it.each([
    { config: { sidebarNavFold: 'on' }, settings: { sidebarNavFold: 'on' } },
    { config: { sidebarNavFold: 'off' }, settings: { sidebarNavFold: 'off' } },
    { config: { permissionIconTone: 'duotone' }, settings: { permissionIconTone: 'duotone' } },
    { config: { permissionIconTone: 'off' }, settings: { permissionIconTone: 'off' } },
    { config: { ignoreReducedMotion: true }, settings: { ignoreReducedMotion: true } },
    { config: { ignoreReducedMotion: false }, settings: { ignoreReducedMotion: false } },
    { config: { ignoreReducedMotion: 'on' }, settings: { ignoreReducedMotion: true } },
    { config: { ignoreReducedMotion: 'off' }, settings: { ignoreReducedMotion: false } },
  ])('imports $config as a standalone Dock preference', ({ config, settings }) => {
    const expected = { ok: true, settings }
    expect(validateImportedConfigJson(dock(config))).toEqual(expected)
    expect(validateImportedConfigJson(JSON.stringify({ config }))).toEqual(expected)
  })

  it.each([
    { sidebarNavFold: true }, { sidebarNavFold: 'unexpected' },
    { permissionIconTone: 'invalid' }, { permissionIconTone: true }, { permissionIconTone: 1 },
    { ignoreReducedMotion: 'true' }, { ignoreReducedMotion: 'false' },
    { ignoreReducedMotion: 1 }, { ignoreReducedMotion: 0 }, { ignoreReducedMotion: null },
  ])('rejects invalid Dock preference $0', config => {
    expect(validateImportedConfigJson(dock(config))).toEqual({ ok: false, error: 'no-valid-keys' })
    expect(validateImportedConfigJson(dock({ palette: 'warm', ...config })))
      .toEqual({ ok: true, settings: { palette: 'warm' } })
  })

  it('keeps mapped host appearance separate and ignores arbitrary native and service payloads', () => {
    const result = validateImportedConfigJson(dock({
      themeOverride: 'light', uiFont: 'inter', terminalFont: 'cascadia', codeLigatures: true,
      permissionIconTone: 'duotone', ignoreReducedMotion: 'on',
      nativeAppearance: { preference: 'dark', fontSizes: { text: 18 } },
      proxyMode: 'custom', customProxyUrl: 'https://proxy.invalid', model: 'other', permissions: ['write'],
      thought: { profiles: [{ baseUrl: 'https://endpoint.invalid', model: 'other' }] },
      apiKey: 'ignored', organizationJson: '{"tools":["other"]}', autoUpdate: 'on', updateChannel: 'beta',
      enabled: false, customCss: 'on', promptEnhancer: 'on', thoughtTranslate: 'ai', periodicModelPicker: 'keyboard3d',
      storageGuard: 'on', hostPerf: 'on', autoPromptCdpRelaunch: true, hiddenDockTabs: '[]',
    }))
    expect(result).toEqual({
      ok: true, settings: { codeLigatures: true, permissionIconTone: 'duotone', ignoreReducedMotion: true },
      nativeAppearance: { preference: 'light', fontFamilies: { text: NATIVE_UI_FONTS.inter, terminal: NATIVE_TERMINAL_FONTS.cascadia } },
    })
  })

  it('accepts selected font families and Dock boolean aliases without coercing invalid enum types', () => {
    expect(validateImportedConfigJson(dock({
      chatFont: 'custom', chatFontCustom: '  Inter, Arial ', codeFontCustom: 'unused',
      homeGlow: 'off', mascot: true, composer: true, codeLigatures: '1',
    }))).toEqual({ ok: true, settings: { chatFont: 'custom', chatFontCustom: 'Inter, Arial', homeGlow: false } })
  })

  it('drops invalid choices and rejects documents with no usable theme preferences', () => {
    expect(validateImportedConfigJson(dock({ palette: 'obsidian', accentTone: 'invalid', motionLevel: [], homeGlow: {} })))
      .toEqual({ ok: true, settings: { palette: 'obsidian' } })
    for (const config of [
      {}, { settings: { palette: 'warm' } }, { palette: null, motionLevel: 'unknown' },
      { organizationJson: '{}', proxyUrl: 'https://proxy.invalid', thoughtTranslate: 'ai', autoUpdate: 'on' },
      { chatFont: 'custom', chatFontCustom: 'Arial, url(bad)', uiFont: 'custom', uiFontCustom: 'Arial; bad' },
    ]) expect(validateImportedConfigJson(dock(config))).toEqual({ ok: false, error: 'no-valid-keys' })
  })

  it('rejects malformed or ambiguous envelopes before considering any other import path', () => {
    const config = { palette: 'warm' }
    for (const document of [
      { config: null }, { config: [] }, { config: 'text' }, { config, version: 2 }, { config, exportedAt: 'invalid' },
      { config, settings: { palette: 'host' } }, { config, nativeAppearance: { preference: 'dark' } },
      { config, thought: { profiles: [{ baseUrl: 'https://endpoint.invalid' }] } },
    ]) expect(validateImportedConfigJson(JSON.stringify(document))).toEqual({ ok: false, error: 'invalid-root' })
    expect(validateImportedConfigJson('{"config":{"palette":"warm","extra":[{"__proto__":{}}]}}'))
      .toEqual({ ok: false, error: 'invalid-root' })
    const deep = '['.repeat(12) + '{"constructor":{}}' + ']'.repeat(12)
    expect(validateImportedConfigJson('{"config":{"palette":"warm","extra":' + deep + '}}'))
      .toEqual({ ok: false, error: 'invalid-root' })
    expect(validateImportedConfigJson(dock({ palette: 'warm', note: '字'.repeat(MAX_CONFIG_IMPORT_BYTES / 2) })))
      .toEqual({ ok: false, error: 'payload-too-large' })
  })
})
