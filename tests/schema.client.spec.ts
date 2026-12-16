import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import Schema from '@deepseek-ai/schemastery'
import { describe, expect, it } from 'vitest'
import {
  buildSanitizedConfigExport,
  DEFAULT_PRISM_SETTINGS,
  expandAliasPatch,
  MAX_CONFIG_IMPORT_BYTES,
  normalizePrismSettings,
  encodePrismMascotRoster,
  parsePrismMascotRoster,
  PRISM_CORE_SCHEMA_KEYS,
  PRISM_SETTINGS_NAMESPACE,
  PrismSettingsSchema,
  redactSecrets,
  sanitizePrismKeyVal,
  SCENE_PRESETS,
  validateImportedConfigJson,
} from '../src/theme/shared/schema.ts'

describe('ui-prism L0 schema, migrations, presets, and export/import', () => {
  it('declares the supported visual settings plus enabled', () => {
    expect(PRISM_SETTINGS_NAMESPACE).toBe('ui-prism')
    expect(PRISM_CORE_SCHEMA_KEYS).toHaveLength(78)
    expect(new Set(PRISM_CORE_SCHEMA_KEYS).size).toBe(78)
    expect(sanitizePrismKeyVal('permissionIconTone', 'duotone')).toBe('duotone')
    expect(sanitizePrismKeyVal('permissionIconTone', 'unsafe')).toBeUndefined()
    for (const key of PRISM_CORE_SCHEMA_KEYS) {
      expect(Object.hasOwn(DEFAULT_PRISM_SETTINGS, key)).toBe(true)
    }
    expect(DEFAULT_PRISM_SETTINGS.enabled).toBe(true)
    expect(DEFAULT_PRISM_SETTINGS.mascot).toBe('whale')
    expect(DEFAULT_PRISM_SETTINGS.homeLayout).toBe('classic')
    expect(DEFAULT_PRISM_SETTINGS.placeholderStyle).toBe('host')
    expect(DEFAULT_PRISM_SETTINGS.sidebarCompact).toBe(false)
    expect(DEFAULT_PRISM_SETTINGS.userBubbleStyle).toBe('classic')
    expect(DEFAULT_PRISM_SETTINGS.effortSliderModule).toBe('auto')
    const parsed = PrismSettingsSchema({} as never)
    expect(parsed.palette).toBe('host')
    expect(parsed.mascot).toBe('whale')
    expect(parsed.effortSliderModule).toBe('auto')
  })

  it('round-trips opt-in native pane and storage settings with bounded exact entry identities', () => {
    expect(DEFAULT_PRISM_SETTINGS.sidePanelVerticalTabs).toBe('off')
    expect(DEFAULT_PRISM_SETTINGS.nativeSidebarGuide).toBe('off')
    expect(DEFAULT_PRISM_SETTINGS.sidePanelHoverExpand).toBe('off')
    expect(DEFAULT_PRISM_SETTINGS.storageGuard).toBe('off')
    expect(DEFAULT_PRISM_SETTINGS.hiddenDockTabs).toBe('')
    const settings = normalizePrismSettings({ sidePanelVerticalTabs: 'on', sidePanelHoverExpand: 'on', nativeSidebarGuide: 'on', storageGuard: 'on', hiddenDockTabs: '["browser:new","terminal:new","browser:new"]' })
    const result = validateImportedConfigJson(JSON.stringify(buildSanitizedConfigExport(settings)))
    expect(result).toMatchObject({ ok: true, settings: { sidePanelVerticalTabs: 'on', sidePanelHoverExpand: 'on', nativeSidebarGuide: 'on', storageGuard: 'on', hiddenDockTabs: '["browser:new","terminal:new"]' } })
    for (const value of ['["browser"]', 'browser,terminal', '["\\u0000"]', '{}', '"browser"', JSON.stringify(Array.from({ length: 65 }, (_, i) => `entry:${i}`)), JSON.stringify(['x'.repeat(241) + ':new'])]) {
      expect(sanitizePrismKeyVal('hiddenDockTabs', value)).toBeUndefined()
    }
  })

  it('defaults effort decoration to upstream auto while preserving explicit on and off settings through import/export', () => {
    expect(normalizePrismSettings({}).effortSliderModule).toBe('auto')
    for (const mode of ['on', 'auto', 'off'] as const) {
      const settings = normalizePrismSettings({ effortSliderModule: mode })
      expect(settings.effortSliderModule).toBe(mode)
      expect(PrismSettingsSchema({ effortSliderModule: mode } as never).effortSliderModule).toBe(mode)
      const exported = buildSanitizedConfigExport(settings)
      const imported = validateImportedConfigJson(JSON.stringify(exported))
      expect(imported).toMatchObject({ ok: true, settings: { effortSliderModule: mode } })
    }
    for (const preset of Object.values(SCENE_PRESETS)) {
      expect(normalizePrismSettings({ ...DEFAULT_PRISM_SETTINGS, ...preset }).effortSliderModule).toBe('auto')
    }
  })

  it('round-trips canonical upstream metric choices and card order, rejecting malformed imports', () => {
    const settings = normalizePrismSettings({ telemetryMetrics: ' TTFT, tokens, SPEED, speed ', telemetrySpeedCard: false, telemetryCardOrder: 'perf,ctx' })
    expect(settings).toMatchObject({ telemetryMetrics: 'speed,ttft,tokens', telemetrySpeedCard: false, telemetryCardOrder: 'perf,ctx,quota' })
    const imported = validateImportedConfigJson(JSON.stringify(buildSanitizedConfigExport(settings)))
    expect(imported.ok).toBe(true)
    if (imported.ok) expect(normalizePrismSettings(imported.settings)).toEqual(settings)
    expect(sanitizePrismKeyVal('telemetryMetrics', 'made-up')).toBeUndefined()
    expect(sanitizePrismKeyVal('telemetryMetrics', 'speed,'.repeat(30))).toBeUndefined()
    expect(sanitizePrismKeyVal('telemetryCardOrder', {})).toBeUndefined()
    expect(sanitizePrismKeyVal('telemetrySpeedCard', 'off')).toBe(false)
  })

  it('uses the upstream standard starfield default and round-trips either selected effort material', () => {
    expect(normalizePrismSettings({}).effortSliderMaterial).toBe('starfield')
    for (const material of ['crystal', 'starfield'] as const) {
      expect(PrismSettingsSchema({ effortSliderMaterial: material } as never).effortSliderMaterial).toBe(material)
      const settings = normalizePrismSettings({ effortSliderMaterial: material })
      const imported = validateImportedConfigJson(JSON.stringify(buildSanitizedConfigExport(settings)))
      expect(imported).toMatchObject({ ok: true, settings: { effortSliderMaterial: material } })
    }
    expect(sanitizePrismKeyVal('effortSliderMaterial', 'unknown')).toBeUndefined()
  })

  it('migrates legacy palette, performanceMode, mascot rosters, and language values', () => {
    const migrated = normalizePrismSettings({
      palette: 'claude',
      performanceMode: 'eco',
      mascot: 'crab',
      language: 'yue',
      ambientIntensity: 0.35,
      targetFps: 120,
      pollIntervalMs: 999999,
      homeMode: 'classic',
      ripple: 'off',
      composer: 'off',
      promptStyle: 'host',
      sidebar: 'off',
    })

    expect(migrated.palette).toBe('warm')
    expect(migrated.performanceMode).toBe('performance')
    expect(migrated.mascot).toBe('crab')
    expect(migrated.language).toBe('zh-CN')
    expect(migrated.lang).toBe('zh-CN')
    expect(migrated.ambientIntensity).toBe('35')
    expect(migrated.targetFps).toBe('120')
    expect(migrated.pollIntervalMs).toBe(60000)
    expect(migrated.homeLayout).toBe('classic')
    expect(migrated.homeRipple).toBe(false)
    expect(migrated.composerRestyle).toBe(false)
    expect(migrated.placeholderStyle).toBe('host')
    expect(migrated.sidebarRestyle).toBe(false)

    expect(sanitizePrismKeyVal('performanceMode', 'auto')).toBe('balanced')
    expect(sanitizePrismKeyVal('mascot', 'dual')).toBe('crab')
    expect(sanitizePrismKeyVal('mascot', 'minis')).toBe('minis')
    expect(sanitizePrismKeyVal('mascot', 'quad')).toBe('quad')
    expect(sanitizePrismKeyVal('mascot', 'quad-minis')).toBe('quad-minis')
    expect(sanitizePrismKeyVal('mascot', 'r:d1')).toBe('r:d1')
    expect(sanitizePrismKeyVal('mascot', 'r:k1')).toBe('r:k1')
    expect(sanitizePrismKeyVal('mascot', 'crab')).toBe('crab')
    expect(sanitizePrismKeyVal('mascot', false)).toBe('off')
    expect(sanitizePrismKeyVal('mascot', true)).toBe('whale')
    expect(sanitizePrismKeyVal('mascot', 42)).toBeUndefined()
    expect(sanitizePrismKeyVal('language', 'zh-TW')).toBe('zh-TW')
    expect(sanitizePrismKeyVal('language', 'zh-cn')).toBe('zh-CN')
    expect(sanitizePrismKeyVal('language', 123)).toBeUndefined()
    expect(sanitizePrismKeyVal('ambientIntensity', '0.35')).toBe('35')
    expect(sanitizePrismKeyVal('ambientIntensity', '0.7')).toBe('70')
    expect(sanitizePrismKeyVal('ambientIntensity', '1')).toBe('100')
    expect(sanitizePrismKeyVal('ambientIntensity', 0)).toBe('0')
    expect(sanitizePrismKeyVal('ambientIntensity', 0.7)).toBe('70')
    expect(sanitizePrismKeyVal('ambientIntensity', 1)).toBe('100')
    expect(sanitizePrismKeyVal('ambientIntensity', 'invalid')).toBeUndefined()
    expect(sanitizePrismKeyVal('mascot', 'unknown')).toBeUndefined()
    expect(sanitizePrismKeyVal('pollIntervalMs', 100)).toBe(500)
    expect(sanitizePrismKeyVal('pollIntervalMs', 'nan')).toBeUndefined()
    expect(sanitizePrismKeyVal('enabled', 'on')).toBe(true)
    expect(sanitizePrismKeyVal('enabled', 'off')).toBe(false)
    expect(sanitizePrismKeyVal('enabled', 'maybe')).toBeUndefined()
    expect(sanitizePrismKeyVal('autoPromptCdpRelaunch', undefined)).toBeUndefined()
    expect(sanitizePrismKeyVal('autoPromptCdpRelaunch', true)).toBe(true)
    expect(sanitizePrismKeyVal('telemetryModule', 'auto')).toBe('auto')
    expect(sanitizePrismKeyVal('telemetryModule', true)).toBe('on')
    expect(sanitizePrismKeyVal('telemetryModule', 123)).toBeUndefined()
    expect(sanitizePrismKeyVal('chatFontCustom', 42)).toBeUndefined()
    expect(sanitizePrismKeyVal('lightPreset', 'alabaster')).toBe('alabaster')
    expect(sanitizePrismKeyVal('darkAuraStyle', 'neon')).toBe('neon')
    expect(sanitizePrismKeyVal('accentTone', 'mono')).toBe('mono')
    expect(sanitizePrismKeyVal('cornerStyle', 'soft')).toBe('soft')
    expect(sanitizePrismKeyVal('darkAura', 'vivid')).toBe('vivid')
    expect(sanitizePrismKeyVal('motionLevel', 'standard')).toBe('standard')
    expect(sanitizePrismKeyVal('convRipple', 'full')).toBe('full')
    expect(sanitizePrismKeyVal('logoInk', 'foreground')).toBe('foreground')
    expect(sanitizePrismKeyVal('userBubbleStyle', 'prism')).toBe('prism')
    expect(sanitizePrismKeyVal('userBubbleStyle', 'aura')).toBe('aura')
    expect(sanitizePrismKeyVal('userBubbleStyle', 'unknown')).toBeUndefined()
    expect(sanitizePrismKeyVal('hostLocalization', 'on')).toBe('on')
    expect(sanitizePrismKeyVal('scrollBottomMotion', 'instant')).toBe('instant')
    expect(sanitizePrismKeyVal('chatFont', 'inter')).toBe('inter')
    expect(sanitizePrismKeyVal('codeFont', 'jetbrains')).toBe('jetbrains')
    expect(sanitizePrismKeyVal('thoughtTranslate', 'machine')).toBe('machine')
    expect(sanitizePrismKeyVal('thoughtTrigger', 'expand')).toBe('expand')
    expect(sanitizePrismKeyVal('thoughtView', 'bilingual')).toBe('bilingual')
    expect(sanitizePrismKeyVal('telemetryQuotaMode', 'both')).toBe('both')
    expect(sanitizePrismKeyVal('linkTarget', 'external')).toBe('external')
    expect(sanitizePrismKeyVal('sidebarNavFold', 'on')).toBe('on')
  })

  it('retains each desktop companion selection through native schema and JSON import/export', () => {
    for (const mascot of ['whale', 'clawd', 'cat', 'dragon', 'crew', 'off'] as const) {
      expect(PrismSettingsSchema({ mascot } as never).mascot).toBe(mascot)
      const normalized = normalizePrismSettings({ mascot })
      const imported = validateImportedConfigJson(JSON.stringify(buildSanitizedConfigExport(normalized)))
      expect(imported).toMatchObject({ ok: true, settings: { mascot } })
    }
  })

  it('retains all 32 independent upstream rosters through native settings validation and JSON export/import', () => {
    for (let mask = 0; mask < 32; mask++) {
      const roster = { c: mask & 1, k: (mask >> 1) & 1, d: (mask >> 2) & 1, w: (mask >> 3) & 1, minis: Boolean(mask & 16) }
      const mascot = encodePrismMascotRoster(roster)
      expect(parsePrismMascotRoster(mascot)).toEqual(roster)
      expect(PrismSettingsSchema({ mascot } as never).mascot).toBe(mascot)
      const normalized = normalizePrismSettings({ mascot })
      const imported = validateImportedConfigJson(JSON.stringify(buildSanitizedConfigExport(normalized)))
      expect(imported).toMatchObject({ ok: true, settings: { mascot } })
    }
    expect(parsePrismMascotRoster('crew')).toEqual({ c: 1, k: 1, d: 0, w: 1, minis: true })
    expect(parsePrismMascotRoster('quad-minis')).toEqual({ c: 1, k: 1, d: 1, w: 1, minis: true })
    expect(sanitizePrismKeyVal('mascot', ' r:w1,d1+m ')).toBe('r:d1,w1+m')
    expect(sanitizePrismKeyVal('mascot', 'r:c4,k2')).toBe('crab')
  })

  it('validates defaults, all 32 rosters, and invalid selections after native schema JSON serialization and rehydration', () => {
    const serialized: unknown = JSON.parse(JSON.stringify(PrismSettingsSchema.toJSON()))
    const hydrated = new Schema(serialized as Schema) as typeof PrismSettingsSchema
    expect(hydrated({} as never)).toMatchObject({ enabled: true, palette: 'host', mascot: 'whale' })
    for (let mask = 0; mask < 32; mask++) {
      const roster = { c: mask & 1, k: (mask >> 1) & 1, d: (mask >> 2) & 1, w: (mask >> 3) & 1, minis: Boolean(mask & 16) }
      const mascot = encodePrismMascotRoster(roster)
      const settings = { ...DEFAULT_PRISM_SETTINGS, enabled: false, mascot }
      const decoded = hydrated(settings)
      expect(decoded.enabled).toBe(false)
      expect(decoded.mascot).toBe(mascot)
      expect(parsePrismMascotRoster(decoded.mascot)).toEqual(roster)
    }
    for (const mascot of ['whale', 'clawd', 'cat', 'dragon', 'crew', 'off', 'crab', 'dual', 'minis', 'quad', 'quad-minis'] as const) {
      expect(parsePrismMascotRoster(hydrated({ mascot } as never).mascot)).toEqual(parsePrismMascotRoster(mascot))
    }
    for (const mascot of ['unknown', 'r:', 'r:c1,c1', 'r:c5', 'r:c4,k4', 'r:c-1', 'r:x1', 'r:c1+m+m']) {
      expect(() => hydrated({ ...DEFAULT_PRISM_SETTINGS, mascot } as never)).toThrow()
    }
  })

  it('uses the host palette by default and preserves the selected palette when applying full visuals', () => {
    expect(DEFAULT_PRISM_SETTINGS.palette).toBe('host')
    for (const palette of ['host', 'obsidian', 'warm'] as const) {
      expect(normalizePrismSettings({ ...DEFAULT_PRISM_SETTINGS, palette, ...SCENE_PRESETS.ultra }).palette).toBe(palette)
    }
    expect(SCENE_PRESETS.ultra).not.toHaveProperty('palette')
  })

  it.each(['r:', 'r:invalid', 'r:c1,c1', 'r:c5', 'r:c4,k4', 'r:c-1', 'r:x1', 'r:c1+m+m', 'r:__proto__'])('rejects malformed persisted roster %s', (mascot) => {
    expect(parsePrismMascotRoster(mascot)).toBeNull()
    expect(sanitizePrismKeyVal('mascot', mascot)).toBeUndefined()
    expect(() => PrismSettingsSchema({ mascot } as never)).toThrow()
  })

  it('normalizes empty input and expands alias patches bidirectionally', () => {
    expect(normalizePrismSettings(undefined)).toEqual(DEFAULT_PRISM_SETTINGS)
    expect(normalizePrismSettings({ lang: 'ja' }).language).toBe('ja')
    expect(normalizePrismSettings({ composerRestyle: false, sidebarRestyle: false }).composer).toBe('off')
    expect(normalizePrismSettings({ palette: 999 as never, ambientIntensity: {} as never }).ambientIntensity).toBe('100')

    expect(expandAliasPatch({ homeLayout: 'off' })).toEqual({ homeLayout: 'off', homeMode: 'off' })
    expect(expandAliasPatch({ homeMode: 'classic' })).toEqual({ homeMode: 'classic', homeLayout: 'classic' })
    expect(expandAliasPatch({ homeRipple: false })).toEqual({ homeRipple: false, ripple: 'off' })
    expect(expandAliasPatch({ ripple: 'on' })).toEqual({ ripple: 'on', homeRipple: true })
    expect(expandAliasPatch({ language: 'ko' })).toEqual({ language: 'ko', lang: 'ko' })
    expect(expandAliasPatch({ lang: 'es' })).toEqual({ lang: 'es', language: 'es' })
    expect(expandAliasPatch({ composerRestyle: false })).toEqual({ composerRestyle: false, composer: 'off' })
    expect(expandAliasPatch({ composer: 'on' })).toEqual({ composer: 'on', composerRestyle: true })
    expect(expandAliasPatch({ placeholderStyle: 'host' })).toEqual({ placeholderStyle: 'host', promptStyle: 'host' })
    expect(expandAliasPatch({ promptStyle: 'studio' })).toEqual({ promptStyle: 'studio', placeholderStyle: 'studio' })
    expect(expandAliasPatch({ sidebarRestyle: false })).toEqual({ sidebarRestyle: false, sidebar: 'off' })
    expect(expandAliasPatch({ sidebar: 'on' })).toEqual({ sidebar: 'on', sidebarRestyle: true })
    expect(expandAliasPatch({ palette: 'invalid' as never })).toEqual({})
  })

  it('round-trips adapted organization/update controls and rejects the host-specific database archive flag', () => {
    const supported = { sidebarStudio: 'on', projectPartitions: 'on', periodicModelPicker: 'keyboard3d', autoUpdate: 'on', updateChannel: 'beta' }
    expect(normalizePrismSettings(supported)).toMatchObject(supported)
    const imported = validateImportedConfigJson(JSON.stringify({ ...supported, autoArchiveOnExit: true, palette: 'warm' }))
    expect(imported).toMatchObject({ ok: true, settings: { ...supported, palette: 'warm' } })
    if (!imported.ok) throw new Error('Expected supported palette to import')
    expect(imported.settings).not.toHaveProperty('autoArchiveOnExit')
    expect(buildSanitizedConfigExport(normalizePrismSettings(supported))).toHaveProperty('settings.updateChannel', 'beta')
    expect(validateImportedConfigJson(JSON.stringify({ autoArchiveOnExit: true })).ok).toBe(false)
  })

  it('retains both periodic renderers and migrates the earlier enabled-only 3D preference', () => {
    for (const mode of ['standard', 'keyboard3d', 'off'] as const) {
      expect(normalizePrismSettings({ periodicModelPicker: mode }).periodicModelPicker).toBe(mode)
    }
    expect(normalizePrismSettings({ periodicModelPicker: 'on' }).periodicModelPicker).toBe('keyboard3d')
    expect(normalizePrismSettings({ periodicModelPicker: '2d' }).periodicModelPicker).toBe('standard')
    expect(normalizePrismSettings({ periodicModelPicker: '3d' }).periodicModelPicker).toBe('keyboard3d')
    expect(sanitizePrismKeyVal('periodicModelPicker', 'invalid')).toBeUndefined()
  })

  it('defines R2-compliant scene presets with whale mascot in ultra', () => {
    expect(SCENE_PRESETS.ultra.mascot).toBe('whale')
    expect(SCENE_PRESETS.focus.sidebarCompact).toBe(false)
    expect(SCENE_PRESETS.eco.motionLevel).toBe('off')
  })

  it('redacts secrets in export and guards against oversized, malformed, or prototype-polluting imports', () => {
    const rawSecret = 'key sk-1234567890abcdef and Bearer token_abcdefgh12345 and Bearer abc+def/ghi=123456 and Bearer tok_12345678+sig/end= and ghp_1234567890abcd and https://user:secretpass@host.test/api'
    const redacted = redactSecrets(rawSecret)
    expect(redacted).not.toContain('sk-1234567890abcdef')
    expect(redacted).not.toContain('token_abcdefgh12345')
    expect(redacted).not.toContain('abc+def/ghi=123456')
    expect(redacted).not.toContain('tok_12345678+sig/end=')
    expect(redacted).not.toContain('ghp_1234567890abcd')
    expect(redacted).not.toContain('secretpass')
    expect(redacted).toContain('https://***@host.test/api')
    expect(redactSecrets('Bearer abc+def/ghi=123456')).toBe('Bearer [REDACTED]')
    expect(redactSecrets('Bearer tok_12345678+sig/end=')).toBe('Bearer [REDACTED]')

    const exported = buildSanitizedConfigExport(DEFAULT_PRISM_SETTINGS, {
      version: '0.0.4',
      thought: {
        activeProfile: 'work sk-1234567890abcdef',
        customPrompt: 'use Bearer secret_token_123456',
        profiles: [
          {
            name: 'local',
            baseUrl: 'https://user:pass1234@api.example.com/v1',
            model: 'deepseek-chat',
            customPrompt: 'profile secret must never be exported: sk-profile-secret-12345',
          },
        ],
      },
    })
    expect(exported.schema).toBe('obsidian-prism-config-v1')
    expect(exported.thought?.activeProfile).toBe('work [REDACTED]')
    expect(exported.thought?.profiles?.[0]?.baseUrl).toBe('https://***@api.example.com/v1')
    expect(exported.thought?.customPrompt).toBe('use Bearer [REDACTED]')
    expect(exported.thought?.profiles?.[0]).not.toHaveProperty('customPrompt')
    const minimalExport = buildSanitizedConfigExport(DEFAULT_PRISM_SETTINGS, {
      thought: { profiles: undefined },
    })
    expect(minimalExport.thought?.profiles).toEqual([])
    const minProfileExport = buildSanitizedConfigExport(DEFAULT_PRISM_SETTINGS, {
      thought: { profiles: [{ name: 'min', baseUrl: 'https://a.test', model: 'm1' }] },
    })
    expect(minProfileExport.thought?.profiles?.[0]?.customPrompt).toBeUndefined()

    const oversized = ' '.repeat(MAX_CONFIG_IMPORT_BYTES + 1)
    expect(validateImportedConfigJson(oversized)).toEqual({ ok: false, error: 'payload-too-large' })
    expect(validateImportedConfigJson('{bad json')).toEqual({ ok: false, error: 'invalid-json' })
    expect(validateImportedConfigJson('[]')).toEqual({ ok: false, error: 'invalid-root' })
    expect(validateImportedConfigJson('{"__proto__":{"polluted":true}}')).toEqual({ ok: false, error: 'invalid-root' })
    expect(validateImportedConfigJson('{"nested":[{"constructor":{}}]}')).toEqual({ ok: false, error: 'invalid-root' })
    expect(validateImportedConfigJson('{"unknownKey":123}')).toEqual({ ok: false, error: 'no-valid-keys' })
    expect(validateImportedConfigJson('{"accentTone":"invalid","thought":{"profiles":[{"baseUrl":123}]}}')).toEqual({
      ok: false,
      error: 'no-valid-keys',
    })
    const exportedNoThought = buildSanitizedConfigExport(DEFAULT_PRISM_SETTINGS)
    expect(exportedNoThought.thought).toBeUndefined()

    const imported = validateImportedConfigJson(JSON.stringify({
      settings: {
        palette: 'claude',
        apiKey: 'sk-should-be-ignored',
        secretToken: 'should-be-ignored',
        accentTone: 'cobalt',
      },
      thought: {
        profiles: [
          'not-an-object',
          { name: 'bad-proto', baseUrl: 'ftp://evil.example.com', model: 'x' },
          { name: 'ok', baseUrl: 'https://api.example.com/v1', model: 'deepseek-chat', customPrompt: 'be concise' },
          { baseUrl: 'http://localhost:11434/v1' },
        ],
      },
    }))
    expect(imported.ok).toBe(true)
    if (imported.ok) {
      expect(imported.settings.palette).toBe('warm')
      expect(imported.settings.accentTone).toBe('cobalt')
      expect(Object.hasOwn(imported.settings, 'apiKey')).toBe(false)
      expect(imported.thought?.profiles).toHaveLength(2)
      expect(imported.thought?.profiles?.[0]).not.toHaveProperty('customPrompt')
      expect(imported.thought?.profiles?.[1]?.name).toBe('Profile')
    }

    const thoughtOnly = validateImportedConfigJson(JSON.stringify({
      thought: {
        profiles: [{ baseUrl: 'https://ok.local' }],
      },
    }))
    expect(thoughtOnly.ok).toBe(true)
  })

  it('ships config.example.json matching DEFAULT_PRISM_SETTINGS with whale mascot and zero secrets', () => {
    const raw = readFileSync(resolve(import.meta.dirname, '../config.example.json'), 'utf8')
    const parsed = JSON.parse(raw) as Record<string, unknown>
    expect(parsed.mascot).toBe('whale')
    expect(parsed.enabled).toBe(true)
    const validated = validateImportedConfigJson(raw)
    expect(validated.ok).toBe(true)
    if (validated.ok) {
      expect(normalizePrismSettings(validated.settings)).toEqual(DEFAULT_PRISM_SETTINGS)
    }
  })
})
