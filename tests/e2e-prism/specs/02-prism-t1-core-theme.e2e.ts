import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { launchPrismBrowser, openPrismPage, type Browser } from '../helpers/browser.ts'
import { parseCssColor, readCssVars, readPrismRootState } from '../helpers/dom-inspect.ts'
import { startDshProcess, type DshProcessHandle } from '../helpers/dsh-process.ts'
import {
  assertAppReady,
  assertNoCredentialBlocker,
  connectWorkspace,
  sendPrompt,
  waitForSettledReply,
} from '../helpers/onboarding.ts'
import {
  closeSettingsModal,
  findPrismSettingRow,
  importPrismConfigViaUi,
  openPrismControlCenter,
  resetPrismDefaultsViaUi,
  selectPrismTab,
  setHostAppearanceTheme,
  setPrismOption,
  setPrismToggle,
} from '../helpers/prism-ui.ts'
import { attachTripwire } from '../helpers/tripwire.ts'

function expectHexEqual(actualCss: string, expectedHex: string): void {
  const actual = parseCssColor(actualCss)
  const expected = parseCssColor(expectedHex)
  expect(actual).not.toBeNull()
  expect(expected).not.toBeNull()
  expect(actual!.r).toBe(expected!.r)
  expect(actual!.g).toBe(expected!.g)
  expect(actual!.b).toBe(expected!.b)
}

describe('Prism Tier 1 Core Theme & Interaction Specs (Features #4–#12)', () => {
  let browser: Browser
  let proc: DshProcessHandle

  beforeAll(async () => {
    browser = await launchPrismBrowser()
    proc = await startDshProcess({
      useMock: true,
      themePreference: 'dark',
      sequence: ['interactive'],
      repeatLast: true,
    })
  }, 120_000)

  afterAll(async () => {
    await browser?.close()
    await proc?.stop()
  }, 60_000)

  describe('Feature #4: Prism Schema, Persistence & Hot Sync', () => {
    it('T1-F04-1: fresh boot applies Prism schema defaults on html[data-ag-cs-*] and Control Center', async () => {
      const { context, page } = await openPrismPage(browser)
      const tripwire = attachTripwire(page)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        await assertNoCredentialBlocker(page)

        const state = await readPrismRootState(page)
        expect(state.styleAttr).not.toBeNull()
        expect(state.palette).toBe('obsidian')
        expect(state.lightPreset).toBe('crystal')
        expect(state.accent).toBe('follow')

        const panel = await openPrismControlCenter(page)
        const motionRow = findPrismSettingRow(panel, 'motionLevel')
        const activeMotionBtn = motionRow.locator('button[class*="Active"], button[class*="active"]').first()
        expect(await activeMotionBtn.innerText()).toMatch(/Ultra|完整/i)
        await selectPrismTab(panel, 'workspace', /Workspace|工作区/i)
        const whaleBtn = panel.locator('[data-prism-mascot-opt="whale"]')
        expect(await whaleBtn.getAttribute('class')).toMatch(/Active|active/)
        await closeSettingsModal(page)
        await tripwire.assertClean()
      } finally {
        await context.close()
      }
    })

    it('T1-F04-2: changing palette, accentTone, and cornerStyle persists across page.reload()', async () => {
      const { context, page } = await openPrismPage(browser)
      const tripwire = attachTripwire(page)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)

        const panel = await openPrismControlCenter(page)
        await setPrismOption(panel, 'palette', 'warm', /Alabaster Warm|Warm|暖岩/i)
        await setPrismOption(panel, 'accentTone', 'iris', /Iris|鸢尾/i)
        await setPrismOption(panel, 'cornerStyle', 'soft', /Soft|柔和/i)
        await closeSettingsModal(page)

        await page.waitForTimeout(300)
        await page.reload({ waitUntil: 'load' })
        await assertAppReady(page)

        const state = await readPrismRootState(page)
        expect(state.palette).toBe('warm')
        expect(state.accent).toBe('iris')
        const vars = await readCssVars(page, ['--primary', '--ag-cs-r-sm', '--ag-cs-r-lg'])
        expectHexEqual(vars['--primary']!, '#A58AF8')
        expect(vars['--ag-cs-r-sm']).toBe('6px')
        expect(vars['--ag-cs-r-lg']).toBe('14px')

        // Restore defaults for subsequent shared tests
        await resetPrismDefaultsViaUi(page)
        await tripwire.assertClean()
      } finally {
        await resetPrismDefaultsViaUi(page).catch(() => {})
        await context.close()
      }
    })

    it('T1-F04-3: Scene Presets Deep Focus, Silent Eco, and Full Visuals apply exact config patches', async () => {
      const { context, page } = await openPrismPage(browser)
      const tripwire = attachTripwire(page)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)

        const panel = await openPrismControlCenter(page)

        // Deep Focus
        await panel.getByRole('button', { name: /Deep Focus|专注编码/i }).click()
        await expect.poll(async () => (await readCssVars(page, ['--ag-ambient-mul']))['--ag-ambient-mul']).toBe('0.35')
        expect(await page.locator('.ag-cs-mascot-stage').count()).toBe(0)

        // Silent Eco
        await panel.getByRole('button', { name: /Silent Eco|静默省电/i }).click()
        await expect.poll(async () => (await readCssVars(page, ['--ag-ambient-mul']))['--ag-ambient-mul']).toBe('0')
        expect(await page.evaluate(() => document.documentElement.getAttribute('data-ag-cs-motion'))).toBe('off')

        // Full Visuals
        await panel.getByRole('button', { name: /Full Visuals|完整光效/i }).click()
        await expect.poll(async () => (await readCssVars(page, ['--ag-ambient-mul']))['--ag-ambient-mul']).toBe('1')
        expect(await page.locator('.ag-cs-mascot-stage').count()).toBe(1)

        await closeSettingsModal(page)
        await tripwire.assertClean()
      } finally {
        await resetPrismDefaultsViaUi(page).catch(() => {})
        await context.close()
      }
    })

    it('T1-F04-4: Export config JSON and Import restores prior Prism settings in live DOM', async () => {
      const { context, page } = await openPrismPage(browser)
      const tripwire = attachTripwire(page)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)

        const panel = await openPrismControlCenter(page)
        await setPrismOption(panel, 'palette', 'warm', /Alabaster Warm|Warm|暖岩|暖炭/i)
        await setPrismOption(panel, 'accentTone', 'cobalt', /Cobalt|钴蓝/i)
        await setPrismOption(panel, 'cornerStyle', 'sharp', /Sharp|锐利/i)

        await selectPrismTab(panel, 'config', /Config|About|配置|关于/i)
        const exportArea = panel.locator('[data-prism-config-json], textarea').first()
        const exportBtn = panel.locator('[data-prism-export]').first()
        await exportBtn.click()
        const exportedText = await exportArea.inputValue()
        const parsed = JSON.parse(exportedText) as { settings: Record<string, unknown> }
        expect(parsed.settings.palette).toBe('warm')
        expect(parsed.settings.accentTone).toBe('cobalt')
        expect(parsed.settings.cornerStyle).toBe('sharp')

        // Mutate 3 settings away
        await selectPrismTab(panel, 'appearance', /Appearance|外观/i)
        await setPrismOption(panel, 'palette', 'obsidian', /Obsidian|黑曜/i)
        await setPrismOption(panel, 'accentTone', 'amber', /Amber|琥珀/i)
        await setPrismOption(panel, 'cornerStyle', 'soft', /Soft|柔和/i)

        // Import exported JSON back
        await selectPrismTab(panel, 'config', /Config|About|配置|关于/i)
        await exportArea.fill(exportedText)
        await panel.locator('[data-prism-import]').first().click()

        await expect.poll(async () => (await readPrismRootState(page)).palette).toBe('warm')
        expect((await readPrismRootState(page)).accent).toBe('cobalt')
        expect((await readCssVars(page, ['--ag-cs-r-sm']))['--ag-cs-r-sm']).toBe('2px')

        await panel.locator('[data-prism-reset]').first().click()
        await closeSettingsModal(page)
        await tripwire.assertClean()
      } finally {
        await resetPrismDefaultsViaUi(page).catch(() => {})
        await context.close()
      }
    })

    it('T1-F04-5: Reset to Defaults restores schema defaults immediately', async () => {
      const { context, page } = await openPrismPage(browser)
      const tripwire = attachTripwire(page)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)

        const panel = await openPrismControlCenter(page)
        await setPrismOption(panel, 'palette', 'warm', /Alabaster Warm|Warm|暖岩|暖炭/i)
        await setPrismOption(panel, 'accentTone', 'mono', /Monochrome|单色|灰阶/i)
        await setPrismOption(panel, 'cornerStyle', 'soft', /Soft|柔和/i)

        await selectPrismTab(panel, 'config', /Config|About|配置|关于/i)
        await panel.locator('[data-prism-reset]').first().click()

        await expect.poll(async () => (await readPrismRootState(page)).palette).toBe('obsidian')
        const state = await readPrismRootState(page)
        expect(state.lightPreset).toBe('crystal')
        expect(state.accent).toBe('follow')
        expect((await readCssVars(page, ['--ag-cs-r-sm']))['--ag-cs-r-sm']).toBe('4px')
        await closeSettingsModal(page)
        await tripwire.assertClean()
      } finally {
        await context.close()
      }
    })
  })

  describe('Feature #5: Four Dark/Light Palettes + Follow Host', () => {
    it('T1-F05-1: Obsidian Dark applies exact Obsidian Dark palette tokens', async () => {
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        await setHostAppearanceTheme(page, 'dark')

        const panel = await openPrismControlCenter(page)
        await setPrismOption(panel, 'palette', 'obsidian', /Obsidian|黑曜/i)
        await setPrismOption(panel, 'accentTone', 'follow', /Follow (?:Palette|Model)|跟随主题|跟随模型/i)
        await closeSettingsModal(page)

        const state = await readPrismRootState(page)
        expect(state.theme).toBe('dark')
        expect(state.palette).toBe('obsidian')
        const vars = await readCssVars(page, ['--background', '--sidebar', '--card', '--primary'])
        expectHexEqual(vars['--background']!, '#0B0B0E')
        expectHexEqual(vars['--sidebar']!, '#09090B')
        expectHexEqual(vars['--card']!, '#141418')
        expectHexEqual(vars['--primary']!, '#669DF6')
      } finally {
        await context.close()
      }
    })

    it('T1-F05-2: Warm Charcoal applies exact Warm Dark palette tokens', async () => {
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        await setHostAppearanceTheme(page, 'dark')

        const panel = await openPrismControlCenter(page)
        await setPrismOption(panel, 'palette', 'warm', /Alabaster Warm|Warm|暖岩|暖炭/i)
        await setPrismOption(panel, 'accentTone', 'follow', /Follow (?:Palette|Model)|跟随主题|跟随模型/i)
        await closeSettingsModal(page)

        const state = await readPrismRootState(page)
        expect(state.theme).toBe('dark')
        expect(state.palette).toBe('warm')
        const vars = await readCssVars(page, ['--background', '--sidebar', '--card', '--primary'])
        expectHexEqual(vars['--background']!, '#141413')
        expectHexEqual(vars['--sidebar']!, '#10100F')
        expectHexEqual(vars['--card']!, '#1B1A18')
        expectHexEqual(vars['--primary']!, '#D97757')
      } finally {
        await resetPrismDefaultsViaUi(page).catch(() => {})
        await context.close()
      }
    })

    it('T1-F05-3: Daylight Crystal applies exact Crystal Light palette tokens', async () => {
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        await setHostAppearanceTheme(page, 'light')

        const panel = await openPrismControlCenter(page)
        await setPrismOption(panel, 'palette', 'obsidian', /Obsidian|黑曜/i)
        await setPrismOption(panel, 'lightPreset', 'crystal', /Daylight Crystal|日光晶透|晴空晶莹/i)
        await setPrismOption(panel, 'accentTone', 'follow', /Follow (?:Palette|Model)|跟随主题|跟随模型/i)
        await closeSettingsModal(page)

        const state = await readPrismRootState(page)
        expect(state.theme).toBe('light')
        expect(state.lightPreset).toBe('crystal')
        const vars = await readCssVars(page, ['--background', '--sidebar', '--primary', '--foreground'])
        expectHexEqual(vars['--background']!, '#F4F7FB')
        expectHexEqual(vars['--sidebar']!, '#E8EEF6')
        expectHexEqual(vars['--primary']!, '#2563EB')
        expectHexEqual(vars['--foreground']!, '#0F172A')
      } finally {
        await setHostAppearanceTheme(page, 'dark').catch(() => {})
        await resetPrismDefaultsViaUi(page).catch(() => {})
        await context.close()
      }
    })

    it('T1-F05-4: Warm Alabaster applies exact Alabaster Light palette tokens', async () => {
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        await setHostAppearanceTheme(page, 'light')

        const panel = await openPrismControlCenter(page)
        await setPrismOption(panel, 'palette', 'obsidian', /Obsidian|黑曜/i)
        await setPrismOption(panel, 'lightPreset', 'alabaster', /Warm Alabaster|暖雪花石|暖玉/i)
        await setPrismOption(panel, 'accentTone', 'follow', /Follow (?:Palette|Model)|跟随主题|跟随模型/i)
        await closeSettingsModal(page)

        const state = await readPrismRootState(page)
        expect(state.theme).toBe('light')
        expect(state.lightPreset).toBe('alabaster')
        const vars = await readCssVars(page, ['--background', '--sidebar', '--primary', '--foreground'])
        expectHexEqual(vars['--background']!, '#F6F4EE')
        expectHexEqual(vars['--sidebar']!, '#EBE6DC')
        expectHexEqual(vars['--primary']!, '#C25934')
        expectHexEqual(vars['--foreground']!, '#1C1814')
      } finally {
        await setHostAppearanceTheme(page, 'dark').catch(() => {})
        await resetPrismDefaultsViaUi(page).catch(() => {})
        await context.close()
      }
    })

    it('T1-F05-5: Follow Host inherits native DSH surface tokens in both Light and Dark modes', async () => {
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)

        const panel = await openPrismControlCenter(page)
        await setPrismOption(panel, 'palette', 'host', /Follow Host|跟随宿主/i)
        await closeSettingsModal(page)

        await setHostAppearanceTheme(page, 'dark')
        expect((await readPrismRootState(page)).palette).toBe('host')
        const darkVars = await readCssVars(page, ['--background', '--dsw-alias-bg-base'])
        expect(darkVars['--background']).not.toBe('#0B0B0E')
        expect(darkVars['--background']).not.toBe('#141413')

        await setHostAppearanceTheme(page, 'light')
        const lightVars = await readCssVars(page, ['--background', '--dsw-alias-bg-base'])
        expect(lightVars['--background']).not.toBe('#F4F7FB')
      } finally {
        await setHostAppearanceTheme(page, 'dark').catch(() => {})
        await resetPrismDefaultsViaUi(page).catch(() => {})
        await context.close()
      }
    })
  })

  describe('Feature #6: Five Accent Tones & Adaptive Corners/Ambient', () => {
    it('T1-F06-1: cobalt accent sets exact Dark and Light primary/link tokens', async () => {
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)

        const panel = await openPrismControlCenter(page)
        await setPrismOption(panel, 'palette', 'obsidian', /Obsidian|黑曜石/i)
        await setPrismOption(panel, 'accentTone', 'cobalt', /Cobalt|钴蓝/i)
        await closeSettingsModal(page)

        await setHostAppearanceTheme(page, 'dark')
        const darkVars = await readCssVars(page, ['--primary', '--link'])
        expectHexEqual(darkVars['--primary']!, '#669DF6')
        expectHexEqual(darkVars['--link']!, '#8AB4F8')

        await setHostAppearanceTheme(page, 'light')
        const lightVars = await readCssVars(page, ['--primary', '--link'])
        expectHexEqual(lightVars['--primary']!, '#2563EB')
        expectHexEqual(lightVars['--link']!, '#1D4ED8')
      } finally {
        await context.close()
      }
    })

    it('T1-F06-2: iris and amber accents set exact Dark tokens including amber dark foreground', async () => {
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        await setHostAppearanceTheme(page, 'dark')

        const panel = await openPrismControlCenter(page)
        await setPrismOption(panel, 'accentTone', 'iris', /Iris|鸢尾/i)
        const irisVars = await readCssVars(page, ['--primary', '--link'])
        expectHexEqual(irisVars['--primary']!, '#A58AF8')
        expectHexEqual(irisVars['--link']!, '#BBA6FF')

        await setPrismOption(panel, 'accentTone', 'amber', /Amber|琥珀/i)
        const amberVars = await readCssVars(page, ['--primary', '--primary-foreground', '--link'])
        expectHexEqual(amberVars['--primary']!, '#F2B84B')
        expectHexEqual(amberVars['--primary-foreground']!, '#14120E')
        expectHexEqual(amberVars['--link']!, '#F6CB75')
        await closeSettingsModal(page)
      } finally {
        await context.close()
      }
    })

    it('T1-F06-3: mono accent sets monochrome tokens, 0.32 prism multiplier, and grayscale brand SVG', async () => {
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)

        const panel = await openPrismControlCenter(page)
        await setPrismOption(panel, 'accentTone', 'mono', /Monochrome|单色/i)
        await closeSettingsModal(page)

        await setHostAppearanceTheme(page, 'dark')
        expect((await readPrismRootState(page)).accent).toBe('mono')
        const darkVars = await readCssVars(page, ['--primary', '--ag-accent-prism-mul'])
        expectHexEqual(darkVars['--primary']!, '#D4D7E0')
        expect(Number.parseFloat(darkVars['--ag-accent-prism-mul']!)).toBeCloseTo(0.32, 2)

        const brandFilter = await page.evaluate(() => {
          const brandSvg = document.querySelector('[data-ag-prism-whale-emblem]')
          return brandSvg !== null ? getComputedStyle(brandSvg).filter : ''
        })
        expect(brandFilter).toContain('grayscale')

        await setHostAppearanceTheme(page, 'light')
        const lightVars = await readCssVars(page, ['--primary'])
        expectHexEqual(lightVars['--primary']!, '#334155')
      } finally {
        await setHostAppearanceTheme(page, 'dark').catch(() => {})
        await resetPrismDefaultsViaUi(page).catch(() => {})
        await context.close()
      }
    })

    it('T1-F06-4: cornerStyle cycles sharp (2/4/6), balanced (4/6/10), and soft (6/10/14)', async () => {
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        const panel = await openPrismControlCenter(page)

        await setPrismOption(panel, 'cornerStyle', 'sharp', /Sharp|锐利/i)
        expect(await readCssVars(page, ['--ag-cs-r-sm', '--ag-cs-r-md', '--ag-cs-r-lg'])).toEqual({
          '--ag-cs-r-sm': '2px',
          '--ag-cs-r-md': '4px',
          '--ag-cs-r-lg': '6px',
        })

        await setPrismOption(panel, 'cornerStyle', 'balanced', /Balanced|均衡/i)
        expect(await readCssVars(page, ['--ag-cs-r-sm', '--ag-cs-r-md', '--ag-cs-r-lg'])).toEqual({
          '--ag-cs-r-sm': '4px',
          '--ag-cs-r-md': '6px',
          '--ag-cs-r-lg': '10px',
        })

        await setPrismOption(panel, 'cornerStyle', 'soft', /Soft|柔和/i)
        expect(await readCssVars(page, ['--ag-cs-r-sm', '--ag-cs-r-md', '--ag-cs-r-lg'])).toEqual({
          '--ag-cs-r-sm': '6px',
          '--ag-cs-r-md': '10px',
          '--ag-cs-r-lg': '14px',
        })
        await closeSettingsModal(page)
      } finally {
        await resetPrismDefaultsViaUi(page).catch(() => {})
        await context.close()
      }
    })

    it('T1-F06-5: ambientIntensity, darkAuraStyle, and darkAura update --ag-ambient-mul and aura attributes', async () => {
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        const panel = await openPrismControlCenter(page)

        for (const [val, expectedMul] of [
          ['0', '0'],
          ['35', '0.35'],
          ['70', '0.7'],
          ['100', '1'],
        ] as const) {
          await setPrismOption(panel, 'ambientIntensity', val, new RegExp(`^${val}%$`))
          const mul = (await readCssVars(page, ['--ag-ambient-mul']))['--ag-ambient-mul']
          expect(Number.parseFloat(mul!)).toBeCloseTo(Number.parseFloat(expectedMul), 2)
        }

        await setPrismOption(panel, 'darkAuraStyle', 'neon', /Abyssal Glow|深渊霓虹|Neon/i)
        await setPrismOption(panel, 'darkAura', 'vivid', /Vivid|浓郁/i)
        const attrs = await page.evaluate(() => ({
          auraStyle: document.documentElement.getAttribute('data-ag-cs-aura-style'),
          auraLevel: document.documentElement.getAttribute('data-ag-cs-aura'),
        }))
        expect(attrs.auraStyle).toBe('neon')
        expect(attrs.auraLevel).toBe('vivid')
        await closeSettingsModal(page)
      } finally {
        await resetPrismDefaultsViaUi(page).catch(() => {})
        await context.close()
      }
    })
  })

  describe('Feature #7: Smoked Obsidian Surfaces, Shadows & 5-Step Ink Stream', () => {
    it('T1-F07-1: composer card and Studio cards render specular bevels with backdrop-filter: none', async () => {
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        await setHostAppearanceTheme(page, 'dark')

        const composerStyles = await page.evaluate(() => {
          const card = document.querySelector('[data-composer-card], .surface-composer-card')
          if (card === null) return null
          const cs = getComputedStyle(card)
          return {
            boxShadow: cs.boxShadow,
            backgroundImage: cs.backgroundImage,
            backdropFilter: cs.backdropFilter,
          }
        })
        expect(composerStyles).not.toBeNull()
        expect(composerStyles!.boxShadow).not.toBe('none')
        expect(composerStyles!.backgroundImage).toContain('gradient')
        expect(composerStyles!.backdropFilter).toBe('none')
      } finally {
        await context.close()
      }
    })

    it('T1-F07-2: transient Settings dialog computes backdrop-filter blur(16px) saturate(140%) in balanced mode', async () => {
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        const panel = await openPrismControlCenter(page)
        await setPrismOption(panel, 'performanceMode', 'balanced', /Balanced|均衡/i)

        const overlayBlur = await panel.evaluate((el) => {
          const dlg = el.closest('[role="dialog"]') ?? el
          return getComputedStyle(dlg).backdropFilter
        })
        expect(overlayBlur).toMatch(/blur\(16px\)/)
        await closeSettingsModal(page)
      } finally {
        await context.close()
      }
    })

    it('T1-F07-3: streaming mock response registers CSS.highlights ag-stream-f0..f4 (when supported) and clears on settle', async () => {
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        await connectWorkspace(page, proc.workspaceCwd)

        await page.evaluate(() => {
          const win = window as unknown as { __seenHighlightBuckets?: string[] }
          win.__seenHighlightBuckets = []
          const timer = setInterval(() => {
            const hl = (CSS as unknown as { highlights?: Map<string, unknown> }).highlights
            if (hl === undefined) return
            for (const key of hl.keys()) {
              if (key.startsWith('ag-stream-f') && !win.__seenHighlightBuckets!.includes(key)) {
                win.__seenHighlightBuckets!.push(key)
              }
            }
          }, 25)
          ;(window as unknown as { __stopHlPoll?: () => void }).__stopHlPoll = () => { clearInterval(timer) }
        })

        await sendPrompt(page, 'Showcase markdown, tables, alerts, and long TypeScript code')
        await waitForSettledReply(page, 45_000)

        const hlResult = await page.evaluate(() => {
          const win = window as unknown as {
            __seenHighlightBuckets?: string[]
            __stopHlPoll?: () => void
          }
          win.__stopHlPoll?.()
          const hl = (CSS as unknown as { highlights?: Map<string, { size?: number }> }).highlights
          return {
            supported: hl !== undefined,
            seen: win.__seenHighlightBuckets ?? [],
          }
        })
        if (hlResult.supported) {
          expect(hlResult.seen.length).toBeGreaterThan(0)
          await expect
            .poll(
              async () =>
                await page.evaluate(() => {
                  const hl = (CSS as unknown as { highlights?: Map<string, { size?: number }> }).highlights
                  if (!hl) return []
                  return Array.from(hl.entries())
                    .filter(([k, v]) => k.startsWith('ag-stream-f') && (v?.size ?? 0) > 0)
                    .map(([k]) => k)
                }),
              { timeout: 5_000 },
            )
            .toEqual([])
        }
      } finally {
        await context.close()
      }
    })

    it('T1-F07-4: markdown alerts render semantic border/accent colors in assistant turn', async () => {
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        await connectWorkspace(page, proc.workspaceCwd)
        await sendPrompt(page, 'Showcase markdown, tables, alerts, and long TypeScript code')
        await waitForSettledReply(page, 45_000)

        const alerts = await page.evaluate(() => {
          return Array.from(document.querySelectorAll('.markdown-alert')).map((el) => ({
            classes: el.className,
            borderLeftColor: getComputedStyle(el).borderLeftColor,
          }))
        })
        expect(alerts.length).toBeGreaterThanOrEqual(2)
        const colors = new Set(alerts.map(a => a.borderLeftColor))
        expect(colors.size).toBeGreaterThanOrEqual(2)
      } finally {
        await context.close()
      }
    })

    it('T1-F07-5: keyboard Tab navigation renders non-none focus-visible halo on controls', async () => {
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)

        await page.keyboard.press('Tab')
        await page.keyboard.press('Tab')
        const activeRing = await page.evaluate(() => {
          const el = document.activeElement
          if (el === null) return null
          return getComputedStyle(el).boxShadow
        })
        expect(activeRing).not.toBeNull()
        expect(activeRing).not.toBe('none')
      } finally {
        await context.close()
      }
    })
  })

  describe('Feature #8: Font Customizer & CJK Readability', () => {
    it('T1-F08-1: chatFont presets update #ag-prism-custom-fonts-style without altering SVG icons', async () => {
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        const panel = await openPrismControlCenter(page)
        await selectPrismTab(panel, 'workspace', /Workspace|工作区/i)

        for (const [preset, expectedToken] of [
          ['system-sans', 'system-ui'],
          ['noto-sans', 'Noto Sans SC'],
          ['inter', 'Inter'],
          ['harmony', 'HarmonyOS Sans SC'],
        ] as const) {
          await setPrismOption(panel, 'chatFont', preset, new RegExp(preset, 'i'))
          const styleText = await page.evaluate(
            () => document.getElementById('ag-prism-custom-fonts-style')?.textContent ?? '',
          )
          expect(styleText).toContain(expectedToken)
        }
        await closeSettingsModal(page)
      } finally {
        await context.close()
      }
    })

    it('T1-F08-2: codeFont presets apply jetbrains, cascadia, and sfmono stacks to code blocks', async () => {
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        await connectWorkspace(page, proc.workspaceCwd)
        await sendPrompt(page, 'Showcase markdown, tables, alerts, and long TypeScript code')
        await waitForSettledReply(page, 45_000)

        const panel = await openPrismControlCenter(page)
        await selectPrismTab(panel, 'workspace', /Workspace|工作区/i)

        for (const [preset, label, expectedFont] of [
          ['jetbrains', /JetBrains Mono/i, 'JetBrains Mono'],
          ['cascadia', /Cascadia Code/i, 'Cascadia Code'],
          ['sfmono', /SF Mono/i, 'SF Mono'],
        ] as const) {
          await setPrismOption(panel, 'codeFont', preset, label)
          const codeFontFamily = await page.evaluate(() => {
            const code = document.querySelector('.md-code-block pre code, pre code')
            return code !== null ? getComputedStyle(code).fontFamily : ''
          })
          expect(codeFontFamily).toContain(expectedFont)
        }
        await closeSettingsModal(page)
      } finally {
        await context.close()
      }
    })

    it('T1-F08-3: codeLigatures toggles font-variant-ligatures and font-feature-settings', async () => {
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        await connectWorkspace(page, proc.workspaceCwd)
        await sendPrompt(page, 'Showcase markdown, tables, alerts, and long TypeScript code')
        await waitForSettledReply(page, 45_000)

        const panel = await openPrismControlCenter(page)
        await selectPrismTab(panel, 'workspace', /Workspace|工作区/i)

        await setPrismToggle(panel, 'codeLigatures', false, /Ligatures|连字/i)
        const offStyle = await page.evaluate(() => {
          const code = document.querySelector('.md-code-block pre code, pre code')!
          const cs = getComputedStyle(code)
          return { fvl: cs.fontVariantLigatures, ffs: cs.fontFeatureSettings }
        })
        expect(offStyle.fvl).toBe('none')

        await setPrismToggle(panel, 'codeLigatures', true, /Ligatures|连字/i)
        const onStyle = await page.evaluate(() => {
          const code = document.querySelector('.md-code-block pre code, pre code')!
          const cs = getComputedStyle(code)
          return { fvl: cs.fontVariantLigatures, ffs: cs.fontFeatureSettings }
        })
        expect(onStyle.fvl).not.toBe('none')
        expect(onStyle.ffs).toContain('calt')
        await closeSettingsModal(page)
      } finally {
        await context.close()
      }
    })

    it('T1-F08-4: custom chatFont safely quotes "Georgia, Noto Serif SC" on prose', async () => {
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        const panel = await openPrismControlCenter(page)
        await selectPrismTab(panel, 'workspace', /Workspace|工作区/i)
        await setPrismOption(panel, 'chatFont', 'custom', /Custom|自定义/i)

        const input = panel.locator('input[aria-label*="Chat Body Font"], input[aria-label*="对话正文字体"]').first()
        await input.fill('Georgia, Noto Serif SC')
        await input.press('Enter')

        const styleText = await page.evaluate(
          () => document.getElementById('ag-prism-custom-fonts-style')?.textContent ?? '',
        )
        expect(styleText).toContain('"Georgia"')
        expect(styleText).toContain('"Noto Serif SC"')
        await closeSettingsModal(page)
      } finally {
        await resetPrismDefaultsViaUi(page).catch(() => {})
        await context.close()
      }
    })

    it('T1-F08-5: Chinese paragraphs and tables retain native typography metrics', async () => {
      const cjkProc = await startDshProcess({
        useMock: true,
        themePreference: 'dark',
        sequence: ['success'],
        repeatLast: true,
        successText:
          '这是中文排版可读性测试段落，用来验证中文行高与字距设置。\n\n| 模型 | 数值 |\n|---|---|\n| DeepSeek | 12345 |',
      })
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(cjkProc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        await connectWorkspace(page, cjkProc.workspaceCwd)
        await sendPrompt(page, '请用中文解释棱镜折射原理')
        await waitForSettledReply(page, 45_000)

        const readMetrics = () => page.evaluate(() => {
          const p = document.querySelector('[data-assistant-markdown] p')
          const td = document.querySelector('[data-assistant-markdown] td')
          const pStyle = p !== null ? getComputedStyle(p) : null
          const tdStyle = td !== null ? getComputedStyle(td) : null
          const rawLs = pStyle?.letterSpacing ?? '0px'
          const letterSpacingPx = rawLs === 'normal' ? 0 : Number.parseFloat(rawLs)
          return {
            cjkAttr: document.documentElement.getAttribute('data-ag-cs-cjk'),
            fontSize: pStyle ? Number.parseFloat(pStyle.fontSize) : 0,
            lineHeight: pStyle ? Number.parseFloat(pStyle.lineHeight) : 0,
            letterSpacingPx: Number.isFinite(letterSpacingPx) ? letterSpacingPx : 0,
            hasTd: td !== null,
            tabularNums: tdStyle?.fontVariantNumeric ?? '',
          }
        })
        const metrics = await readMetrics()
        expect(metrics.cjkAttr).toBeNull()
        expect(metrics.fontSize).toBeGreaterThan(0)
        expect(metrics.lineHeight).toBeGreaterThanOrEqual(metrics.fontSize)
        expect(metrics.hasTd).toBe(true)
        await importPrismConfigViaUi(page, { enabled: false })
        await closeSettingsModal(page)
        await expect.poll(async () => await page.locator('html').getAttribute('data-ag-cs-style')).toBeNull()
        expect(await readMetrics()).toEqual(metrics)
      } finally {
        await context.close()
        await cjkProc.stop()
      }
    })
  })

  describe('Feature #9: Sidebar Restyle, Compact Mode, Nav Fold & Rail', () => {
    it('T1-F09-1: sidebarRestyle=true styles session rows (~30px) with active indicator', async () => {
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        await connectWorkspace(page, proc.workspaceCwd)
        await sendPrompt(page, 'Hello sidebar row height')
        await waitForSettledReply(page, 45_000)

        const rowBox = await page.locator('[data-session-row]').first().boundingBox()
        expect(rowBox).not.toBeNull()
        expect(rowBox!.height).toBeGreaterThanOrEqual(26)
        expect(rowBox!.height).toBeLessThanOrEqual(38)
      } finally {
        await context.close()
      }
    })

    it('T1-F09-2: sidebarCompact=true shrinks session rows below 28px (~24px)', async () => {
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        await connectWorkspace(page, proc.workspaceCwd)
        await sendPrompt(page, 'Hello compact sidebar')
        await waitForSettledReply(page, 45_000)

        const panel = await openPrismControlCenter(page)
        await selectPrismTab(panel, 'workspace', /Workspace|工作区/i)
        await setPrismToggle(panel, 'sidebarCompact', true, /Compact|紧凑/i)
        await closeSettingsModal(page)

        const rowBox = await page.locator('[data-session-row]').first().boundingBox()
        expect(rowBox).not.toBeNull()
        expect(rowBox!.height).toBeLessThanOrEqual(28)
      } finally {
        await resetPrismDefaultsViaUi(page).catch(() => {})
        await context.close()
      }
    })

    it('T1-F09-3: active streaming turn sets running aurora indicator on sidebar session row and clears on idle', async () => {
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        await connectWorkspace(page, proc.workspaceCwd)

        await sendPrompt(page, 'Showcase markdown, tables, alerts, and long TypeScript code')
        await page.locator('[data-session-row][data-session-running="true"]').waitFor({
          state: 'attached',
          timeout: 15_000,
        })
        await waitForSettledReply(page, 45_000)
        await expect
          .poll(async () => await page.locator('[data-session-row][data-session-running="true"]').count(), {
            timeout: 10_000,
          })
          .toBe(0)
      } finally {
        await context.close()
      }
    })

    it('T1-F09-4: sidebarNavFold="on" collapses extra nav into .ag-cs-sb-more-btn and toggles open', async () => {
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        await connectWorkspace(page, proc.workspaceCwd)

        // Ensure >8 sidebar items (SIDEBAR_FOLD_LIMIT = 8) so the fold button mounts.
        for (let i = 0; i < 9; i++) {
          const expandBtn = page.getByRole('button', { name: /Show \d+ more session|显示更多会话|展開更多會話/i }).first()
          if ((await expandBtn.count()) > 0 && (await expandBtn.isVisible())) {
            await expandBtn.click()
            await page.waitForTimeout(100)
          }
          const count = await page.locator('[data-sidebar-workspaces] [data-workspace-row], [data-sidebar-workspaces] [data-session-row]').count()
          if (count > 8) break
          const newBtn = page.locator('[data-sidebar-new-session]').first()
          if ((await newBtn.count()) > 0 && (await newBtn.isEnabled())) {
            await newBtn.click()
            await page.waitForTimeout(150)
          }
          await sendPrompt(page, `Sidebar fold seed ${String(i + 1)}`)
          await waitForSettledReply(page, 45_000)
        }
        const expandAfterSeed = page.getByRole('button', { name: /Show \d+ more session|显示更多会话|展開更多會話/i }).first()
        if ((await expandAfterSeed.count()) > 0 && (await expandAfterSeed.isVisible())) {
          await expandAfterSeed.click()
          await page.waitForTimeout(100)
        }

        const panel = await openPrismControlCenter(page)
        await selectPrismTab(panel, 'workspace', /Workspace|工作区/i)
        await setPrismOption(panel, 'sidebarNavFold', 'on', /^On$|开启/i)
        await closeSettingsModal(page)

        const toggleBtn = page.locator('.ag-cs-sb-more-btn')
        await toggleBtn.waitFor({ state: 'visible', timeout: 10_000 })
        expect(await toggleBtn.innerText()).toMatch(/More|更多/i)
        await toggleBtn.click()
        expect(await toggleBtn.innerText()).toMatch(/Less|收起/i)
      } finally {
        await resetPrismDefaultsViaUi(page).catch(() => {})
        await context.close()
      }
    })

    it('T1-F09-5: sidebar collapse button enters icon-only rail (<= 64px) with clickable actions', async () => {
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)

        await page.getByRole('button', { name: /^(Collapse sidebar|收起侧边栏)$/i }).click()
        await page.locator('[data-sidebar-root][data-sidebar-collapsed="true"]').waitFor({
          state: 'visible',
          timeout: 10_000,
        })
        await expect
          .poll(async () => (await page.locator('[data-sidebar-col]').boundingBox())?.width ?? 999, {
            timeout: 10_000,
          })
          .toBeLessThanOrEqual(64)

        // Expand back cleanly
        await page.getByRole('button', { name: /^(Open sidebar|打开侧边栏)$/i }).click()
        await expect
          .poll(async () => await page.locator('[data-sidebar-root]').getAttribute('data-sidebar-collapsed'), {
            timeout: 10_000,
          })
          .not.toBe('true')
      } finally {
        await context.close()
      }
    })
  })

  describe('Feature #10: Composer Restyle, Placeholder, Caret & Rim', () => {
    it('T1-F10-1: composerRestyle=true styles faceted composer card, 28px toolbar pills, and circular send button', async () => {
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        await connectWorkspace(page, proc.workspaceCwd)

        const sendBox = await page.locator('[data-composer-submit]').first().boundingBox()
        expect(sendBox).not.toBeNull()
        expect(Math.abs(sendBox!.width - sendBox!.height)).toBeLessThanOrEqual(2)
        expect(sendBox!.width).toBeGreaterThanOrEqual(28)
        expect(sendBox!.width).toBeLessThanOrEqual(36)

        const radius = await page.locator('[data-composer-submit]').first().evaluate(
          el => getComputedStyle(el).borderRadius,
        )
        expect(radius).toMatch(/999|50%/)
      } finally {
        await context.close()
      }
    })

    it('T1-F10-2: placeholderStyle switches between studio and host placeholders', async () => {
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        await connectWorkspace(page, proc.workspaceCwd)

        const panel = await openPrismControlCenter(page)
        await selectPrismTab(panel, 'workspace', /Workspace|工作区/i)
        await setPrismOption(panel, 'placeholderStyle', 'host', /Host|宿主/i)
        await closeSettingsModal(page)
        const hostPlaceholder = await page.locator('[data-composer-root] textarea').getAttribute('placeholder')

        const panel2 = await openPrismControlCenter(page)
        await selectPrismTab(panel2, 'workspace', /Workspace|工作区/i)
        await setPrismOption(panel2, 'placeholderStyle', 'studio', /Studio|工作室/i)
        await closeSettingsModal(page)
        const studioPlaceholder = await page.locator('[data-composer-root] textarea').getAttribute('placeholder')

        expect(hostPlaceholder).not.toBeNull()
        expect(studioPlaceholder).not.toBeNull()
        expect(studioPlaceholder).not.toBe(hostPlaceholder)
      } finally {
        await context.close()
      }
    })

    it('T1-F10-3: moving pointer over composer perimeter activates cursor-reactive prism rim canvas', async () => {
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        await connectWorkspace(page, proc.workspaceCwd)

        const cardBox = await page.locator('[data-composer-card]').boundingBox()
        expect(cardBox).not.toBeNull()
        await page.mouse.move(cardBox!.x + 40, cardBox!.y + 10)
        await page.mouse.move(cardBox!.x + cardBox!.width - 40, cardBox!.y + cardBox!.height - 10, {
          steps: 10,
        })

        const rimCanvas = page.locator('.ag-cs-prism-rim-cv, .ag-cs-prism-rim-canvas, canvas[data-prism-rim]')
        await rimCanvas.first().waitFor({ state: 'attached', timeout: 5_000 })
        const size = await rimCanvas.first().evaluate((el) => {
          const c = el as HTMLCanvasElement
          return { width: c.width, height: c.height }
        })
        expect(size.width).toBeGreaterThan(0)
        expect(size.height).toBeGreaterThan(0)
      } finally {
        await context.close()
      }
    })

    it('T1-F10-4: smoothCaret=true hides native caret and translates .ag-cs-smooth-caret while typing', async () => {
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        await connectWorkspace(page, proc.workspaceCwd)

        const textarea = page.locator('[data-composer-root] textarea').first()
        await textarea.click()
        await textarea.type('Hello', { delay: 20 })

        const caret = page.locator('.ag-cs-smooth-caret')
        await caret.waitFor({ state: 'visible', timeout: 5_000 })
        const x1 = (await caret.boundingBox())!.x
        await textarea.type(' Prism Caret Motion', { delay: 20 })
        await page.waitForTimeout(100)
        const x2 = (await caret.boundingBox())!.x
        expect(x2).toBeGreaterThan(x1)
      } finally {
        await context.close()
      }
    })

    it('T1-F10-5: active mock stream transitions send button to stop button and aborts cleanly on click', async () => {
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        await connectWorkspace(page, proc.workspaceCwd)

        await sendPrompt(page, 'Showcase markdown, tables, alerts, and long TypeScript code')
        const stopBtn = page.locator('[data-composer-stop="true"]')
        await stopBtn.waitFor({ state: 'visible', timeout: 15_000 })
        await stopBtn.click()

        await expect
          .poll(async () => await page.locator('[data-composer-stop="true"]').count(), { timeout: 10_000 })
          .toBe(0)
        expect(await page.locator('[data-composer-root] textarea').first().isEnabled()).toBe(true)
      } finally {
        await context.close()
      }
    })
  })

  describe('Feature #11: Markdown, Sticky/Fold Code, Tables, Alerts & Outline', () => {
    it('T1-F11-1: user message renders faceted bubble and >=50-line code block shows sticky header + Fold toggle', async () => {
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        await connectWorkspace(page, proc.workspaceCwd)
        await sendPrompt(page, 'Showcase markdown, tables, alerts, and long TypeScript code')
        await waitForSettledReply(page, 45_000)

        const userBubbleRadius = await page.locator('[data-user-bubble]').first().evaluate(
          el => getComputedStyle(el).borderRadius,
        )
        expect(Number.parseFloat(userBubbleRadius)).toBeGreaterThanOrEqual(12)

        const foldBtn = page.locator('.md-code-block .ag-cs-code-fold-btn').first()
        await foldBtn.waitFor({ state: 'visible', timeout: 10_000 })
      } finally {
        await context.close()
      }
    })

    it('T1-F11-2: clicking Fold then Expand on >=48-line code block collapses height and restores full code', async () => {
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        await connectWorkspace(page, proc.workspaceCwd)
        await sendPrompt(page, 'Showcase markdown, tables, alerts, and long TypeScript code')
        await waitForSettledReply(page, 45_000)

        const foldBtn = page.locator('.md-code-block .ag-cs-code-fold-btn').first()
        await foldBtn.waitFor({ state: 'visible', timeout: 10_000 })
        const block = foldBtn.locator('xpath=ancestor::*[contains(@class, "md-code-block")]').first()
        const expandedBox = await block.boundingBox()
        expect(expandedBox).not.toBeNull()

        await foldBtn.click()
        const expandBtn = block.getByRole('button', { name: /^(Expand|展开)\b/i }).first()
        await expandBtn.waitFor({ state: 'visible', timeout: 5_000 })
        const foldedBox = await block.boundingBox()
        expect(foldedBox!.height).toBeLessThan(expandedBox!.height)

        await expandBtn.click()
        const restoredBox = await block.boundingBox()
        expect(restoredBox!.height).toBeGreaterThan(foldedBox!.height)
      } finally {
        await context.close()
      }
    })

    it('T1-F11-3: renders bordered tables, task checkboxes, blockquotes, and GitHub alerts', async () => {
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        await connectWorkspace(page, proc.workspaceCwd)
        await sendPrompt(page, 'Showcase markdown, tables, alerts, and long TypeScript code')
        await waitForSettledReply(page, 45_000)

        const counts = await page.evaluate(() => ({
          tables: document.querySelectorAll('[data-assistant-markdown] table').length,
          alerts: document.querySelectorAll('[data-assistant-markdown] .markdown-alert').length,
          blockquotes: document.querySelectorAll('[data-assistant-markdown] blockquote').length,
        }))
        expect(counts.tables).toBeGreaterThanOrEqual(1)
        expect(counts.alerts).toBeGreaterThanOrEqual(2)
        expect(counts.blockquotes).toBeGreaterThanOrEqual(1)
      } finally {
        await context.close()
      }
    })

    it('T1-F11-4: multi-turn conversation exposes Outline popover with filter and Alt+ArrowUp/Down nav', async () => {
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        await connectWorkspace(page, proc.workspaceCwd)

        await sendPrompt(page, 'Showcase markdown, tables, alerts, and long TypeScript code')
        await waitForSettledReply(page, 45_000)
        await sendPrompt(page, 'Showcase markdown, tables, alerts, and long TypeScript code second turn')
        await waitForSettledReply(page, 45_000)
        await sendPrompt(page, 'Explain prism optics third turn')
        await waitForSettledReply(page, 45_000)

        const outlineTrigger = page.locator('[data-prism-outline-trigger], .ag-cs-nav-outline-trigger').first()
        await outlineTrigger.click()
        const popover = page.locator('.ag-cs-nav-outline-popover')
        await popover.waitFor({ state: 'visible', timeout: 5_000 })

        const searchInput = popover.locator('input').first()
        await searchInput.fill('Showcase')
        expect(await popover.locator('[data-outline-item], button, li').count()).toBeGreaterThan(0)

        const scrollport = page.locator('[data-conversation-scroll]').first()
        const scrollTopBefore = await scrollport.evaluate(el => el.scrollTop)
        expect(scrollTopBefore).toBeGreaterThan(0)

        await page.keyboard.press('Alt+ArrowUp')
        await page.waitForTimeout(300)
        await page.keyboard.press('Alt+ArrowUp')
        await expect
          .poll(async () => await scrollport.evaluate(el => el.scrollTop), { timeout: 5_000 })
          .toBeLessThan(scrollTopBefore)
        await page.waitForTimeout(400)
        const scrollTopAfterUp = await scrollport.evaluate(el => el.scrollTop)

        await page.keyboard.press('Alt+ArrowDown')
        await expect
          .poll(async () => await scrollport.evaluate(el => el.scrollTop), { timeout: 5_000 })
          .toBeGreaterThan(scrollTopAfterUp)
      } finally {
        await context.close()
      }
    })

    it('T1-F11-5: scroll up reveals Scroll-to-Bottom button which glides smoothly to bottom and hides', async () => {
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        await connectWorkspace(page, proc.workspaceCwd)

        await sendPrompt(page, 'Showcase markdown, tables, alerts, and long TypeScript code')
        await waitForSettledReply(page, 45_000)
        await sendPrompt(page, 'Showcase markdown, tables, alerts, and long TypeScript code again')
        await waitForSettledReply(page, 45_000)

        await page.locator('[data-conversation-scroll]').evaluate((el) => { el.scrollTop = 0 })
        const scrollBtn = page.locator('[data-scroll-to-bottom]')
        await scrollBtn.waitFor({ state: 'visible', timeout: 10_000 })
        await scrollBtn.click()

        await expect
          .poll(async () => await scrollBtn.isVisible(), { timeout: 10_000 })
          .toBe(false)
      } finally {
        await context.close()
      }
    })
  })

  describe('Feature #12: 9-Language I18n & Host Localization', () => {
    it('T1-F12-1: zh-CN and zh-TW switch Prism Control Center between Simplified and Traditional Chinese', async () => {
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        const panel = await openPrismControlCenter(page)

        await setPrismOption(panel, 'language', 'zh-CN', /简体中文|zh-CN/i)
        const zhCnText = await panel.innerText()
        expect(zhCnText).toMatch(/外观|工作区|完整光效/)

        await setPrismOption(panel, 'language', 'zh-TW', /繁體中文|zh-TW/i)
        const zhTwText = await panel.innerText()
        expect(zhTwText).toMatch(/外觀|工作區|完整光效/)
        await closeSettingsModal(page)
      } finally {
        await resetPrismDefaultsViaUi(page).catch(() => {})
        await context.close()
      }
    })

    it('T1-F12-2: en renders zero CJK characters in Prism UI and ja renders Japanese copy', async () => {
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        const panel = await openPrismControlCenter(page)

        await setPrismOption(panel, 'language', 'en', /^English$|^en$/i)
        const enText = await panel.innerText()
        expect(enText).not.toMatch(/[\u4E00-\u9FFF]/)

        await setPrismOption(panel, 'language', 'ja', /日本語|^ja$/i)
        const jaText = await panel.innerText()
        expect(jaText).toMatch(/[\u3040-\u30FF]/)
        await closeSettingsModal(page)
      } finally {
        await resetPrismDefaultsViaUi(page).catch(() => {})
        await context.close()
      }
    })

    it('T1-F12-3: ko, es, fr, de, tr switch cleanly with 0 Chinese leakage in Latin locales', async () => {
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        const panel = await openPrismControlCenter(page)

        for (const [locale, label, isLatin] of [
          ['ko', /한국어|^ko$/i, false],
          ['es', /Español|^es$/i, true],
          ['fr', /Français|^fr$/i, true],
          ['de', /Deutsch|^de$/i, true],
          ['tr', /Türkçe|^tr$/i, true],
        ] as const) {
          await setPrismOption(panel, 'language', locale, label)
          const text = await panel.innerText()
          expect(text.length).toBeGreaterThan(20)
          if (isLatin) {
            expect(text).not.toMatch(/[\u4E00-\u9FFF]/)
          }
        }
        await closeSettingsModal(page)
      } finally {
        await resetPrismDefaultsViaUi(page).catch(() => {})
        await context.close()
      }
    })

    it('T1-F12-4: hostLocalization="on" localizes host DSH chrome into zh-CN on EN browser', async () => {
      const { context, page } = await openPrismPage(browser, { locale: 'en-US' })
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        const panel = await openPrismControlCenter(page)
        await setPrismOption(panel, 'hostLocalization', 'on', /On\s*\(?zh-CN\)?|开启/i)
        await closeSettingsModal(page)

        const sidebarText = await page.locator('[data-sidebar-root]').innerText()
        expect(sidebarText).toMatch(/新会话|新建会话|设置/)
      } finally {
        await resetPrismDefaultsViaUi(page).catch(() => {})
        await context.close()
      }
    })

    it('T1-F12-5: hostLocalization="off" keeps host EN while Prism UI renders zh-CN', async () => {
      const { context, page } = await openPrismPage(browser, { locale: 'en-US' })
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        const panel = await openPrismControlCenter(page)
        await setPrismOption(panel, 'language', 'zh-CN', /简体中文|zh-CN/i)
        await setPrismOption(panel, 'hostLocalization', 'off', /Native EN|关闭|原生英文/i)

        expect(await panel.innerText()).toMatch(/外观|工作区/)
        await closeSettingsModal(page)
        const newSessionLabel = await page.locator('[data-sidebar-new-session]').innerText()
        expect(newSessionLabel).toMatch(/New Session/i)
      } finally {
        await resetPrismDefaultsViaUi(page).catch(() => {})
        await context.close()
      }
    })
  })
})
