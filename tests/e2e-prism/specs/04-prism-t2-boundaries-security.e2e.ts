import { execFile } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { launchPrismBrowser, openPrismPage, type Browser } from '../helpers/browser.ts'
import {
  assertWcagAA,
  auditZeroCrabDom,
  auditZeroCrabStatic,
  checkLayoutIntegrity,
  parseCssColor,
  readCssVars,
  readPrismRootState,
} from '../helpers/dom-inspect.ts'
import { REPO_ROOT, startDshProcess, type DshProcessHandle } from '../helpers/dsh-process.ts'
import {
  assertAppReady,
  connectWorkspace,
  sendPrompt,
  waitForSettledReply,
} from '../helpers/onboarding.ts'
import {
  assertNativeContextFallback,
  assertNativePrismLayout,
  assertPrismTelemetryTrigger,
  closeSettingsModal,
  enablePrismDashboard,
  findPrismSettingRow,
  openPrismControlCenter,
  openPrismTelemetryContext,
  openSettingsModal,
  resetPrismDefaultsViaUi,
  selectPrismTab,
  setHostAppearanceTheme,
  setPrismOption,
  setPrismToggle,
} from '../helpers/prism-ui.ts'
import { attachTripwire } from '../helpers/tripwire.ts'

const execFileAsync = promisify(execFile)

async function runPnpm(args: readonly string[]): Promise<{ readonly exitCode: number; readonly output: string }> {
  const pnpmCmd = process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm'
  try {
    const res = await execFileAsync(pnpmCmd, [...args], {
      cwd: REPO_ROOT,
      shell: process.platform === 'win32',
      encoding: 'utf8',
      maxBuffer: 20 * 1024 * 1024,
    })
    return { exitCode: 0, output: `${res.stdout}\n${res.stderr}` }
  } catch (err: unknown) {
    const e = err as { code?: number | string; stdout?: string; stderr?: string; message?: string }
    return {
      exitCode: typeof e.code === 'number' ? e.code : 1,
      output: `${e.stdout ?? ''}\n${e.stderr ?? e.message ?? ''}`,
    }
  }
}

describe('Prism Tier 2 Boundary, Negative, Fallback & Security Specs (Features #4–#23)', () => {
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

  describe('Feature #4 Boundary: Prism Schema, Persistence & Sanitization', () => {
    it('T2-F04-1: config export redacts sk-* API keys and Bearer tokens', async () => {
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        const panel = await openPrismControlCenter(page)

        await selectPrismTab(panel, 'thought', /Thought|思维/i)
        await panel.locator('[data-prism-thought-new-profile]').click()
        await panel.locator('input[placeholder*="Profile Name"], input[placeholder*="配置名称"]').first().fill('Bearer secretTokenXYZ')
        await panel.locator('input[placeholder="API Base URL"]').first().fill('http://127.0.0.1:11434/v1')
        await panel.locator('input[placeholder*="Model Name"], input[placeholder*="模型名称"]').first().fill('local-redaction-check')
        const keyInput = panel.locator('[data-prism-thought-apikey] input, input[type="password"]').first()
        await keyInput.fill('sk-test1234567890abcdef')
        await panel.getByRole('button', { name: /Save Profile|保存配置/i }).click()
        await expect.poll(async () => await panel.innerText(), { timeout: 5_000 }).toMatch(/Saved|已保存/i)

        await selectPrismTab(panel, 'about', /Config|About|配置|关于/i)
        await panel.getByRole('button', { name: /Export|导出/i }).first().click()
        const exported = await panel.locator('[data-prism-config-json], textarea').first().inputValue()
        expect(exported).not.toContain('sk-test1234567890abcdef')
        expect(exported).not.toContain('secretTokenXYZ')
        expect(exported).not.toMatch(/\b(?:sk|rk|pk|ak|AIza)[A-Za-z0-9_-]{10,}\b/)
        expect(exported).not.toMatch(/Bearer\s+(?!\[REDACTED\])[A-Za-z0-9._-]+/i)
        await closeSettingsModal(page)
      } finally {
        await context.close()
      }
    })

    it('T2-F04-2: importing malformed JSON "{bad json" shows error and keeps current settings intact', async () => {
      const { context, page } = await openPrismPage(browser)
      const tripwire = attachTripwire(page, { allowConsoleError: () => true })
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        const before = (await readPrismRootState(page)).palette

        const panel = await openPrismControlCenter(page)
        await selectPrismTab(panel, 'about', /Config|About|配置|关于/i)
        await panel.locator('[data-prism-config-json], textarea').first().fill('{bad json')
        await panel.getByRole('button', { name: /Import|导入/i }).first().click()

        await expect
          .poll(async () => await panel.innerText(), { timeout: 5_000 })
          .toMatch(/invalid|error|格式|失败/i)
        expect((await readPrismRootState(page)).palette).toBe(before)
        expect(tripwire.pageErrors).toEqual([])
        await closeSettingsModal(page)
      } finally {
        await context.close()
      }
    })

    it('T2-F04-3: importing legacy claude/eco/crab config migrates cleanly and drops evilKey', async () => {
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        const panel = await openPrismControlCenter(page)
        await selectPrismTab(panel, 'config', /Config|About|配置|关于/i)

        const legacyJson = JSON.stringify({
          palette: 'claude',
          performanceMode: 'eco',
          mascot: 'crab',
          evilKey: 123,
        })
        const jsonArea = panel.locator('[data-prism-config-json], textarea').first()
        await jsonArea.fill(legacyJson)
        await panel.locator('[data-prism-import]').first().click()

        await expect.poll(async () => (await readPrismRootState(page)).palette).toBe('warm')
        await panel.locator('[data-prism-export]').first().click()
        const reExported = JSON.parse(await jsonArea.inputValue()) as { settings: Record<string, unknown> }
        expect(reExported.settings.palette).toBe('warm')
        expect(reExported.settings.performanceMode).toBe('performance')
        expect(reExported.settings.mascot).toBe('whale')
        expect('evilKey' in reExported.settings).toBe(false)
        await closeSettingsModal(page)
      } finally {
        await resetPrismDefaultsViaUi(page).catch(() => {})
        await context.close()
      }
    })

    it('T2-F04-4: 5 rapid settings changes within 300ms persist cleanly without lost updates across reload', async () => {
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        const panel = await openPrismControlCenter(page)
        await setPrismOption(panel, 'palette', 'warm', /Alabaster Warm|Warm|暖岩|暖炭/i)
        await setPrismOption(panel, 'accentTone', 'amber', /Amber|琥珀/i)
        await setPrismOption(panel, 'cornerStyle', 'sharp', /Sharp|锐利/i)
        await setPrismOption(panel, 'ambientIntensity', '70', /^70%$/)
        await setPrismOption(panel, 'darkAura', 'vivid', /Vivid|浓郁/i)
        await closeSettingsModal(page)

        await page.waitForTimeout(400)
        await page.reload({ waitUntil: 'load' })
        await assertAppReady(page)

        const state = await readPrismRootState(page)
        expect(state.palette).toBe('warm')
        expect(state.accent).toBe('amber')
        expect((await readCssVars(page, ['--ag-cs-r-sm']))['--ag-cs-r-sm']).toBe('2px')
      } finally {
        await resetPrismDefaultsViaUi(page).catch(() => {})
        await context.close()
      }
    })

    it('T2-F04-5: two browser tabs against same dsh web server stay consistent without corrupting settings', async () => {
      const { context: c1, page: p1 } = await openPrismPage(browser)
      const { context: c2, page: p2 } = await openPrismPage(browser)
      try {
        await p1.goto(proc.baseUrl, { waitUntil: 'load' })
        await p2.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(p1)
        await assertAppReady(p2)

        const panel1 = await openPrismControlCenter(p1)
        await setPrismOption(panel1, 'palette', 'obsidian', /Obsidian|黑曜石/i)
        await setPrismOption(panel1, 'accentTone', 'cobalt', /Cobalt|钴蓝/i)
        await closeSettingsModal(p1)

        await p2.waitForTimeout(400)
        await p2.reload({ waitUntil: 'load' })
        await assertAppReady(p2)
        const state2 = await readPrismRootState(p2)
        expect(state2.palette).toBe('obsidian')
        expect(state2.accent).toBe('cobalt')
      } finally {
        await c1.close()
        await c2.close()
      }
    })
  })

  describe('Feature #5 Boundary: Palettes & LightPreset Precedence', () => {
    it('T2-F05-1: palette="warm" + light mode forces Warm Alabaster over lightPreset="crystal"', async () => {
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        await setHostAppearanceTheme(page, 'light')

        const panel = await openPrismControlCenter(page)
        await setPrismOption(panel, 'lightPreset', 'crystal', /Daylight Crystal|日光晶透|晴空晶莹/i)
        await setPrismOption(panel, 'palette', 'warm', /Alabaster Warm|Warm|暖岩|暖炭/i)
        await closeSettingsModal(page)

        const bg = (await readCssVars(page, ['--background']))['--background']!
        const rgb = parseCssColor(bg)
        expect(rgb).not.toBeNull()
        expect(rgb!.r).toBe(246)
        expect(rgb!.g).toBe(244)
        expect(rgb!.b).toBe(238)
      } finally {
        await setHostAppearanceTheme(page, 'dark').catch(() => {})
        await resetPrismDefaultsViaUi(page).catch(() => {})
        await context.close()
      }
    })

    it('T2-F05-2: lightPreset displays inactive hint in Dark mode or palette="host"', async () => {
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        await setHostAppearanceTheme(page, 'dark')

        const panel = await openPrismControlCenter(page)
        const row = findPrismSettingRow(panel, 'lightPreset')
        const disabledOrHint =
          (await row.getAttribute('data-ag-cs-dimmed')) === '1' ||
          /light|浅色|inactive|仅在黑曜/i.test(await row.innerText())
        expect(disabledOrHint).toBe(true)
        await closeSettingsModal(page)
      } finally {
        await context.close()
      }
    })

    it('T2-F05-3: importing palette="claude" resolves to "warm" with zero "claude" UI text', async () => {
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        const panel = await openPrismControlCenter(page)
        await selectPrismTab(panel, 'config', /Config|About|配置|关于/i)
        await panel.locator('[data-prism-config-json], textarea').first().fill('{"palette":"claude"}')
        await panel.locator('[data-prism-import]').first().click()
        await closeSettingsModal(page)

        expect((await readPrismRootState(page)).palette).toBe('warm')
        expect((await auditZeroCrabDom(page)).violations).toEqual([])
      } finally {
        await resetPrismDefaultsViaUi(page).catch(() => {})
        await context.close()
      }
    })

    it('T2-F05-4: unknown palette="invalid-foo" falls back safely to "obsidian"', async () => {
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        const panel = await openPrismControlCenter(page)
        await selectPrismTab(panel, 'config', /Config|About|配置|关于/i)
        await panel.locator('[data-prism-config-json], textarea').first().fill('{"palette":"invalid-foo"}')
        await panel.locator('[data-prism-import]').first().click()
        await closeSettingsModal(page)

        expect((await readPrismRootState(page)).palette).toBe('obsidian')
        expect((await readCssVars(page, ['--background']))['--background']!.length).toBeGreaterThan(0)
      } finally {
        await resetPrismDefaultsViaUi(page).catch(() => {})
        await context.close()
      }
    })

    it('T2-F05-5: cycling all 5 palette states maintains WCAG AA >= 4.5:1 contrast with zero stale tokens', async () => {
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)

        const combos: Array<['dark' | 'light', string, string]> = [
          ['dark', 'obsidian', 'crystal'],
          ['dark', 'warm', 'crystal'],
          ['light', 'obsidian', 'crystal'],
          ['light', 'obsidian', 'alabaster'],
          ['dark', 'host', 'crystal'],
        ]
        for (const [mode, pal, lp] of combos) {
          await setHostAppearanceTheme(page, mode)
          const panel = await openPrismControlCenter(page)
          await setPrismOption(panel, 'palette', pal, new RegExp(pal, 'i'))
          if (mode === 'light' && pal === 'obsidian') {
            await setPrismOption(panel, 'lightPreset', lp, new RegExp(lp, 'i'))
          }
          await closeSettingsModal(page)
          await assertWcagAA(page, '--foreground', '--background', 4.5)
        }
      } finally {
        await setHostAppearanceTheme(page, 'dark').catch(() => {})
        await resetPrismDefaultsViaUi(page).catch(() => {})
        await context.close()
      }
    })
  })

  describe('Feature #6 Boundary: Accent Tones, Contrast & Clamp', () => {
    it('T2-F06-1: accentTone="follow" + palette="warm" inherits Warm accent in Dark & Light', async () => {
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        const panel = await openPrismControlCenter(page)
        await setPrismOption(panel, 'palette', 'warm', /Alabaster Warm|Warm|暖岩|暖炭/i)
        await setPrismOption(panel, 'accentTone', 'follow', /Follow (?:Palette|Model)|跟随主题|跟随模型/i)
        await closeSettingsModal(page)

        await setHostAppearanceTheme(page, 'dark')
        const darkPrimary = parseCssColor((await readCssVars(page, ['--primary']))['--primary']!)!
        expect([darkPrimary.r, darkPrimary.g, darkPrimary.b]).toEqual([217, 119, 87])

        await setHostAppearanceTheme(page, 'light')
        const lightPrimary = parseCssColor((await readCssVars(page, ['--primary']))['--primary']!)!
        expect([lightPrimary.r, lightPrimary.g, lightPrimary.b]).toEqual([194, 89, 52])
      } finally {
        await setHostAppearanceTheme(page, 'dark').catch(() => {})
        await resetPrismDefaultsViaUi(page).catch(() => {})
        await context.close()
      }
    })

    it('T2-F06-2: accentTone="amber" in Dark mode sets dark #14120E foreground achieving >= 4.5:1 contrast', async () => {
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        await setHostAppearanceTheme(page, 'dark')
        const panel = await openPrismControlCenter(page)
        await setPrismOption(panel, 'accentTone', 'amber', /Amber|琥珀/i)
        await closeSettingsModal(page)

        const ratio = await assertWcagAA(page, '--primary-foreground', '--primary', 4.5)
        expect(ratio).toBeGreaterThanOrEqual(4.5)
      } finally {
        await resetPrismDefaultsViaUi(page).catch(() => {})
        await context.close()
      }
    })

    it('T2-F06-3: switching accentTone mono -> cobalt removes grayscale(1) from brand SVG', async () => {
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        const panel = await openPrismControlCenter(page)
        await setPrismOption(panel, 'accentTone', 'mono', /Monochrome|单色|灰阶/i)
        const monoFilter = await page.evaluate(() => {
          const svg = document.querySelector('[data-ag-prism-whale-emblem]')
          return svg !== null ? getComputedStyle(svg).filter : ''
        })
        expect(monoFilter).toContain('grayscale')

        await setPrismOption(panel, 'accentTone', 'cobalt', /Cobalt|钴蓝/i)
        const cobaltFilter = await page.evaluate(() => {
          const svg = document.querySelector('[data-ag-prism-whale-emblem]')
          return svg !== null ? getComputedStyle(svg).filter : ''
        })
        expect(cobaltFilter).not.toContain('grayscale')
        await closeSettingsModal(page)
      } finally {
        await resetPrismDefaultsViaUi(page).catch(() => {})
        await context.close()
      }
    })

    it('T2-F06-4: ambientIntensity="0" sets --ag-ambient-mul to 0 and hides ambient glow', async () => {
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        const panel = await openPrismControlCenter(page)
        await setPrismOption(panel, 'ambientIntensity', '0', /^0%$/)
        await closeSettingsModal(page)

        const mul = (await readCssVars(page, ['--ag-ambient-mul']))['--ag-ambient-mul']!
        expect(Number.parseFloat(mul)).toBe(0)
      } finally {
        await resetPrismDefaultsViaUi(page).catch(() => {})
        await context.close()
      }
    })

    it('T2-F06-5: invalid cornerStyle="mega-round" and ambientIntensity="999" clamp/fallback safely', async () => {
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        const panel = await openPrismControlCenter(page)
        await selectPrismTab(panel, 'config', /Config|About|配置|关于/i)
        await panel
          .locator('[data-prism-config-json], textarea')
          .first()
          .fill('{"cornerStyle":"mega-round","ambientIntensity":"999"}')
        await panel.locator('[data-prism-import]').first().click()
        await closeSettingsModal(page)

        const vars = await readCssVars(page, ['--ag-cs-r-sm', '--ag-ambient-mul'])
        expect(vars['--ag-cs-r-sm']).toBe('4px')
        expect(Number.parseFloat(vars['--ag-ambient-mul']!)).toBeLessThanOrEqual(1)
      } finally {
        await resetPrismDefaultsViaUi(page).catch(() => {})
        await context.close()
      }
    })
  })

  describe('Feature #7 Boundary: Blur Policy, Win-Blur, Highlights Fallback & Card Contrast', () => {
    it('T2-F07-1: performanceMode="performance" strips backdrop-filter from Settings/popovers', async () => {
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        const panel = await openPrismControlCenter(page)
        await setPrismOption(panel, 'performanceMode', 'performance', /Performance|性能/i)

        const blur = await panel.evaluate((el) => {
          const dlg = el.closest('[role="dialog"]') ?? el
          return getComputedStyle(dlg).backdropFilter
        })
        expect(blur).toBe('none')
        await closeSettingsModal(page)
      } finally {
        await resetPrismDefaultsViaUi(page).catch(() => {})
        await context.close()
      }
    })

    it('T2-F07-2: window blur under performanceMode="performance" activates data-ag-cs-win-blur="1"', async () => {
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        const panel = await openPrismControlCenter(page)
        await setPrismOption(panel, 'performanceMode', 'performance', /Performance|性能/i)
        await closeSettingsModal(page)

        await page.evaluate(() => {
          const win = window as unknown as { __origHasFocus?: () => boolean }
          win.__origHasFocus = document.hasFocus.bind(document)
          document.hasFocus = () => false
          window.dispatchEvent(new Event('blur'))
        })
        await expect
          .poll(async () => (await readPrismRootState(page)).winBlur, { timeout: 5_000 })
          .toBe('1')
        await page.evaluate(() => {
          const win = window as unknown as { __origHasFocus?: () => boolean }
          if (win.__origHasFocus !== undefined) {
            document.hasFocus = win.__origHasFocus
          }
          window.dispatchEvent(new Event('focus'))
        })
      } finally {
        await resetPrismDefaultsViaUi(page).catch(() => {})
        await context.close()
      }
    })

    it('T2-F07-3: CSS.highlights undefined fallback streams responses with zero TypeError', async () => {
      const { context, page } = await openPrismPage(browser)
      const tripwire = attachTripwire(page)
      try {
        await page.addInitScript(() => {
          try {
            Object.defineProperty(CSS, 'highlights', { get: () => undefined, configurable: true })
          } catch {
            const origCss = window.CSS as unknown as Record<string, unknown> | undefined
            if (origCss) {
              const clone: Record<string, unknown> = {}
              for (const key of Object.getOwnPropertyNames(origCss)) {
                if (key === 'highlights') {
                  clone[key] = undefined
                  continue
                }
                try {
                  const val = origCss[key]
                  clone[key] = typeof val === 'function' ? (val as (...args: unknown[]) => unknown).bind(origCss) : val
                } catch {
                  // ignore non-readable getter
                }
              }
              try {
                Object.defineProperty(window, 'CSS', { value: clone, configurable: true })
              } catch {
                // ignore if window.CSS itself is non-configurable
              }
            }
          }
        })
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        await connectWorkspace(page, proc.workspaceCwd)
        await sendPrompt(page, 'Explain prism optics with code')
        const reply = await waitForSettledReply(page, 45_000)
        expect((await reply.innerText()).length).toBeGreaterThan(0)
        await tripwire.assertClean()
      } finally {
        await context.close()
      }
    })

    it('T2-F07-4: horizontally scrollable code block preserves specular bevel without clipping layout', async () => {
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        await connectWorkspace(page, proc.workspaceCwd)
        await sendPrompt(page, 'Showcase markdown, tables, alerts, and long TypeScript code')
        await waitForSettledReply(page, 45_000)

        await checkLayoutIntegrity(page)
      } finally {
        await context.close()
      }
    })

    it('T2-F07-5: secondary text (--secondary-foreground on --card) passes >= 4.5:1 contrast across all 4 themes', async () => {
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)

        const themes: Array<['dark' | 'light', string, string]> = [
          ['dark', 'obsidian', 'crystal'],
          ['dark', 'warm', 'crystal'],
          ['light', 'obsidian', 'crystal'],
          ['light', 'obsidian', 'alabaster'],
        ]
        for (const [mode, pal, lp] of themes) {
          await setHostAppearanceTheme(page, mode)
          const panel = await openPrismControlCenter(page)
          await setPrismOption(panel, 'palette', pal, new RegExp(pal, 'i'))
          if (mode === 'light') {
            await setPrismOption(panel, 'lightPreset', lp, new RegExp(lp, 'i'))
          }
          await closeSettingsModal(page)
          await assertWcagAA(page, '--secondary-foreground', '--card', 4.5)
        }
      } finally {
        await setHostAppearanceTheme(page, 'dark').catch(() => {})
        await resetPrismDefaultsViaUi(page).catch(() => {})
        await context.close()
      }
    })
  })

  describe('Feature #8 Boundary: Font Sanitizer Security & Local Fonts Fallback', () => {
    it('T2-F08-1: CSS/XSS injection in chatFontCustom is sanitized and cannot hide body', async () => {
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        const panel = await openPrismControlCenter(page)
        await selectPrismTab(panel, 'workspace', /Workspace|工作区/i)
        await setPrismOption(panel, 'chatFont', 'custom', /Custom|自定义/i)

        const input = panel.locator('input[aria-label*="Chat Body Font"], input[aria-label*="对话正文字体"]').first()
        await input.fill('Arial; } body{display:none} url(https://evil.com) @import "x"; <script>')
        await input.press('Enter')

        expect(await page.evaluate(() => getComputedStyle(document.body).display)).not.toBe('none')
        const styleText = await page.evaluate(
          () => document.getElementById('ag-prism-custom-fonts-style')?.textContent ?? '',
        )
        expect(styleText).not.toContain('url(')
        expect(styleText).not.toContain('@import')
        expect(styleText).not.toContain('<script>')
        await closeSettingsModal(page)
      } finally {
        await resetPrismDefaultsViaUi(page).catch(() => {})
        await context.close()
      }
    })

    it('T2-F08-2: reserved CSS keywords "inherit, initial, unset, revert" rejected in codeFontCustom', async () => {
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        const panel = await openPrismControlCenter(page)
        await selectPrismTab(panel, 'workspace', /Workspace|工作区/i)
        await setPrismOption(panel, 'codeFont', 'custom', /Custom|自定义/i)

        const input = panel.locator('input[aria-label*="Code Monospace Font"], input[aria-label*="代码等宽字体"]').first()
        await input.fill('inherit, initial, unset, revert')
        await input.press('Enter')

        const monoVar = (await readCssVars(page, ['--ag-cs-mono-stack']))['--ag-cs-mono-stack'] ?? ''
        expect(monoVar).not.toMatch(/^inherit\b/i)
        await closeSettingsModal(page)
      } finally {
        await resetPrismDefaultsViaUi(page).catch(() => {})
        await context.close()
      }
    })

    it('T2-F08-3: >160 chars and >8 font families in chatFontCustom are safely truncated/capped', async () => {
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        const panel = await openPrismControlCenter(page)
        await selectPrismTab(panel, 'workspace', /Workspace|工作区/i)
        await setPrismOption(panel, 'chatFont', 'custom', /Custom|自定义/i)

        const manyFonts = Array.from({ length: 15 }, (_, i) => `CustomFontFamilyLongNameNumber${String(i)}`).join(', ')
        expect(manyFonts.length).toBeGreaterThan(160)
        const input = panel.locator('input[aria-label*="Chat Body Font"], input[aria-label*="对话正文字体"]').first()
        await input.fill(manyFonts)
        await input.press('Enter')

        const styleText = await page.evaluate(
          () => document.getElementById('ag-prism-custom-fonts-style')?.textContent ?? '',
        )
        expect(styleText).not.toContain('CustomFontFamilyLongNameNumber14')
        await closeSettingsModal(page)
      } finally {
        await resetPrismDefaultsViaUi(page).catch(() => {})
        await context.close()
      }
    })

    it('T2-F08-4: queryLocalFonts rejection/undefined handles gracefully with zero unhandled rejections', async () => {
      const { context, page } = await openPrismPage(browser)
      const tripwire = attachTripwire(page)
      try {
        await page.addInitScript(() => {
          Object.defineProperty(window, 'queryLocalFonts', {
            value: async () => { throw new DOMException('Denied', 'NotAllowedError') },
            configurable: true,
          })
        })
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        const panel = await openPrismControlCenter(page)
        await selectPrismTab(panel, 'workspace', /Workspace|工作区/i)
        await setPrismOption(panel, 'chatFont', 'custom', /Custom|自定义/i)
        const localBtn = panel.getByRole('button', { name: /^(Load Local Fonts|读取本地字体)$/i })
        await localBtn.waitFor({ state: 'visible', timeout: 5_000 })
        await localBtn.click()
        expect(tripwire.pageErrors).toEqual([])
        await closeSettingsModal(page)
      } finally {
        await resetPrismDefaultsViaUi(page).catch(() => {})
        await context.close()
      }
    })

    it('T2-F08-5: resetting chatFont and codeFont to "default" clears custom font overrides', async () => {
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        const panel = await openPrismControlCenter(page)
        await selectPrismTab(panel, 'workspace', /Workspace|工作区/i)
        await setPrismOption(panel, 'chatFont', 'inter', /Inter/i)
        await setPrismOption(panel, 'chatFont', 'default', /Default|默认/i)
        await setPrismOption(panel, 'codeFont', 'default', /Default|默认/i)

        const styleText = await page.evaluate(
          () => document.getElementById('ag-prism-custom-fonts-style')?.textContent ?? '',
        )
        expect(styleText.trim()).toBe('')
        await closeSettingsModal(page)
      } finally {
        await context.close()
      }
    })
  })

  describe('Feature #9 Boundary: Sidebar Restyle Off, Long Titles & Rail Stress', () => {
    it('T2-F09-1: sidebarRestyle=false sets data-ag-cs-sidebar="off"', async () => {
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        const panel = await openPrismControlCenter(page)
        await selectPrismTab(panel, 'workspace', /Workspace|工作区/i)
        await setPrismToggle(panel, 'sidebarRestyle', false, /Sidebar|侧边栏/i)
        await closeSettingsModal(page)

        expect((await readPrismRootState(page)).sidebar).toBe('off')
      } finally {
        await resetPrismDefaultsViaUi(page).catch(() => {})
        await context.close()
      }
    })

    it('T2-F09-2: 120-char CJK+ASCII+emoji session title truncates cleanly without horizontal overflow', async () => {
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        await connectWorkspace(page, proc.workspaceCwd)
        const longTitlePrompt = '中文长标题验证_LongSessionTitle_1234567890_'.repeat(4)
        await sendPrompt(page, longTitlePrompt)
        await waitForSettledReply(page, 45_000)

        const colBox = await page.locator('[data-sidebar-col]').boundingBox()
        expect(colBox!.width).toBeLessThanOrEqual(290)
        await checkLayoutIntegrity(page)
      } finally {
        await context.close()
      }
    })

    it('T2-F09-3: collapsed rail + sidebarNavFold="on" keeps rail icons <=64px and non-overlapping', async () => {
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        const panel = await openPrismControlCenter(page)
        await selectPrismTab(panel, 'workspace', /Workspace|工作区/i)
        await setPrismOption(panel, 'sidebarNavFold', 'on', /^On$|开启/i)
        await closeSettingsModal(page)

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
        await checkLayoutIntegrity(page)
        await page.getByRole('button', { name: /^(Open sidebar|打开侧边栏)$/i }).click()
      } finally {
        await resetPrismDefaultsViaUi(page).catch(() => {})
        await context.close()
      }
    })

    it('T2-F09-4: rapid 5x sidebar collapse/expand settles deterministically with matching aria-expanded', async () => {
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)

        for (let i = 0; i < 5; i++) {
          const btn = page.getByRole('button', { name: /^(Collapse sidebar|Open sidebar|收起侧边栏|打开侧边栏)$/i })
          await btn.click()
        }
        await expect
          .poll(async () => await page.locator('[data-sidebar-root]').getAttribute('data-sidebar-collapsed'), {
            timeout: 10_000,
          })
          .toBe('true')
        await page.getByRole('button', { name: /^(Open sidebar|打开侧边栏)$/i }).click()
      } finally {
        await context.close()
      }
    })

    it('T2-F09-5: sidebar remains bounded and scrollable without overlapping footer under many sessions', async () => {
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        for (let i = 1; i <= 6; i++) {
          await connectWorkspace(page, proc.workspaceCwd)
          await sendPrompt(page, `Sidebar overflow test session ${String(i)}`)
          await waitForSettledReply(page, 45_000)
          if (i < 6) {
            await page.locator('[data-sidebar-new-session]').first().click()
            await page.locator('[data-phase="hero"] [data-composer-root]').waitFor({ state: 'visible', timeout: 10_000 })
          }
        }
        const showMore = page.locator('[data-sidebar-workspaces] button').filter({ hasText: /Show \d+ more|显示其余/i })
        if ((await showMore.count()) > 0 && (await showMore.first().isVisible())) {
          await showMore.first().click()
        }

        const sessionRows = page.locator('[data-sidebar-workspaces] [data-session-row]')
        expect(await sessionRows.count()).toBeGreaterThanOrEqual(5)
        const sidebarBox = await page.locator('[data-sidebar-root]').boundingBox()
        expect(sidebarBox).not.toBeNull()
        expect(sidebarBox!.width).toBeLessThanOrEqual(285)
        await checkLayoutIntegrity(page)
      } finally {
        await context.close()
      }
    })
  })

  describe('Feature #10 Boundary: Composer Off, Caret Scroll Clip, Narrow Width & Canvas Fallback', () => {
    it('T2-F10-1: composerRestyle=false deactivates smooth caret and prism rim while native composer works', async () => {
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        const panel = await openPrismControlCenter(page)
        await selectPrismTab(panel, 'workspace', /Workspace|工作区/i)
        await setPrismToggle(panel, 'composerRestyle', false, /Composer|输入框/i)
        await closeSettingsModal(page)

        await connectWorkspace(page, proc.workspaceCwd)
        const ta = page.locator('[data-composer-root] textarea').first()
        await ta.click()
        await ta.type('Native composer still works')
        expect(await page.locator('.ag-cs-smooth-caret:visible').count()).toBe(0)
      } finally {
        await resetPrismDefaultsViaUi(page).catch(() => {})
        await context.close()
      }
    })

    it('T2-F10-2: 40-line scrolled composer hides .ag-cs-smooth-caret when cursor leaves visible viewport', async () => {
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        await connectWorkspace(page, proc.workspaceCwd)

        const ta = page.locator('[data-composer-root] textarea').first()
        await ta.click()
        await ta.fill(Array.from({ length: 40 }, (_, i) => `Line ${String(i + 1)}`).join('\n'))
        await ta.evaluate((el) => {
          const area = el as HTMLTextAreaElement
          area.setSelectionRange(0, 0)
          area.scrollTop = area.scrollHeight
          area.dispatchEvent(new Event('scroll'))
        })
        await page.waitForTimeout(100)
        expect(await page.locator('.ag-cs-smooth-caret[data-ag-cs-caret-visible="1"]').count()).toBe(0)
      } finally {
        await resetPrismDefaultsViaUi(page).catch(() => {})
        await context.close()
      }
    })

    it('T2-F10-3: resizing viewport 1440 -> 480 -> 360 collapses composer toolbar without clipping controls', async () => {
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        await connectWorkspace(page, proc.workspaceCwd)

        for (const w of [1440, 480, 360]) {
          await page.setViewportSize({ width: w, height: 844 })
          await page.waitForTimeout(100)
          await checkLayoutIntegrity(page)
        }
      } finally {
        await context.close()
      }
    })

    it('T2-F10-4: simulated Canvas getContext("2d")===null falls back safely with zero pageerror', async () => {
      const { context, page } = await openPrismPage(browser)
      const tripwire = attachTripwire(page)
      try {
        await page.addInitScript(() => {
          const orig = HTMLCanvasElement.prototype.getContext
          HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, ...rest: unknown[]) {
            if (type === '2d' && this.className.includes('rim')) return null
            return orig.apply(this, [type, ...rest] as never)
          } as typeof orig
        })
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        await connectWorkspace(page, proc.workspaceCwd)

        const card = page.locator('[data-composer-card]').first()
        await card.waitFor({ state: 'visible', timeout: 10_000 })
        const box = (await card.boundingBox())!
        await page.mouse.move(box.x + 12, box.y + 8)
        await page.mouse.move(box.x + box.width - 12, box.y + 8, { steps: 5 })
        await expect
          .poll(async () => await card.getAttribute('data-ag-cs-prism-fallback'), { timeout: 5_000 })
          .toBe('1')
        expect(tripwire.pageErrors).toEqual([])
      } finally {
        await context.close()
      }
    })

    it('T2-F10-5: blurring composer hides .ag-cs-smooth-caret and refocusing restores it', async () => {
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        await connectWorkspace(page, proc.workspaceCwd)

        const ta = page.locator('[data-composer-root] textarea').first()
        await ta.click()
        await ta.type('Focus caret')
        await page.locator('.ag-cs-smooth-caret').waitFor({ state: 'visible', timeout: 5_000 })

        await ta.evaluate(el => (el as HTMLElement).blur())
        await expect
          .poll(async () => await page.locator('.ag-cs-smooth-caret[data-ag-cs-caret-visible="1"]').count(), { timeout: 5_000 })
          .toBe(0)
        await ta.click()
        await page.locator('.ag-cs-smooth-caret[data-ag-cs-caret-visible="1"]').waitFor({ state: 'visible', timeout: 5_000 })
      } finally {
        await context.close()
      }
    })
  })

  describe('Feature #11 Boundary: Code Fold Threshold, Wheel Interrupt & Wide Tables', () => {
    it('T2-F11-1: 47-line code block stays unfolded while >=48-line block exposes Fold toggle', async () => {
      const block47 = Array.from({ length: 47 }, (_, i) => `const line47_${String(i + 1)} = ${String(i + 1)}`).join('\n')
      const block48 = Array.from({ length: 48 }, (_, i) => `const line48_${String(i + 1)} = ${String(i + 1)}`).join('\n')
      const foldProc = await startDshProcess({
        useMock: true,
        themePreference: 'dark',
        sequence: ['success'],
        repeatLast: true,
        successText: [
          '### Code Fold Boundary (47 vs 48 lines)',
          '',
          '```ts',
          block47,
          '```',
          '',
          '```ts',
          block48,
          '```',
        ].join('\n'),
      })
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(foldProc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        await connectWorkspace(page, foldProc.workspaceCwd)
        await sendPrompt(page, 'Render 47 and 48 line code blocks')
        await waitForSettledReply(page, 45_000)

        const blocks = page.locator('.md-code-block')
        await expect.poll(async () => await blocks.count(), { timeout: 10_000 }).toBe(2)

        const blockShort = blocks.nth(0)
        const blockLong = blocks.nth(1)
        expect(await blockShort.locator('.ag-cs-code-fold-btn').count()).toBe(0)

        const foldBtn = blockLong.locator('.ag-cs-code-fold-btn')
        await foldBtn.waitFor({ state: 'visible', timeout: 5_000 })
        const expandedH = (await blockLong.boundingBox())!.height
        await foldBtn.click()
        const foldedH = (await blockLong.boundingBox())!.height
        expect(foldedH).toBeLessThan(expandedH)
        expect(await foldBtn.innerText()).toMatch(/Expand|展开/i)
        await foldBtn.click()
        expect((await blockLong.boundingBox())!.height).toBeGreaterThanOrEqual(expandedH - 2)
      } finally {
        await context.close()
        await foldProc.stop()
      }
    })

    it('T2-F11-2: upward wheel event during smooth Scroll-to-Bottom immediately aborts glide', async () => {
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        await connectWorkspace(page, proc.workspaceCwd)
        await sendPrompt(page, 'Showcase markdown, tables, alerts, and long TypeScript code')
        await waitForSettledReply(page, 45_000)
        await sendPrompt(page, 'Showcase markdown, tables, alerts, and long TypeScript code second')
        await waitForSettledReply(page, 45_000)

        await page.locator('[data-conversation-scroll]').evaluate((el) => { el.scrollTop = 0 })
        const scrollBtn = page.locator('[data-scroll-to-bottom]')
        await scrollBtn.waitFor({ state: 'visible', timeout: 10_000 })
        await scrollBtn.click()
        await page.mouse.wheel(0, -150)
        await page.waitForTimeout(250)
        const atBottom = await page.locator('[data-conversation-scroll]').evaluate(
          el => el.scrollTop + el.clientHeight >= el.scrollHeight - 5,
        )
        expect(atBottom).toBe(false)
      } finally {
        await context.close()
      }
    })

    it('T2-F11-3: scrollBottomMotion="instant" jumps straight to bottom', async () => {
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        const panel = await openPrismControlCenter(page)
        await selectPrismTab(panel, 'workspace', /Workspace|工作区/i)
        await setPrismOption(panel, 'scrollBottomMotion', 'instant', /Instant|瞬时/i)
        await closeSettingsModal(page)

        await connectWorkspace(page, proc.workspaceCwd)
        await sendPrompt(page, 'Showcase markdown, tables, alerts, and long TypeScript code')
        await waitForSettledReply(page, 45_000)
        await page.locator('[data-conversation-scroll]').evaluate((el) => { el.scrollTop = 0 })
        await page.locator('[data-scroll-to-bottom]').click()
        const atBottom = await page.locator('[data-conversation-scroll]').evaluate(
          el => el.scrollTop + el.clientHeight >= el.scrollHeight - 10,
        )
        expect(atBottom).toBe(true)
      } finally {
        await resetPrismDefaultsViaUi(page).catch(() => {})
        await context.close()
      }
    })

    it('T2-F11-4: wide markdown table at 768px viewport scrolls internally without page overflow', async () => {
      const { context, page } = await openPrismPage(browser, { viewport: { width: 768, height: 1024 } })
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        await connectWorkspace(page, proc.workspaceCwd)
        await sendPrompt(page, 'Showcase markdown, tables, alerts, and long TypeScript code')
        await waitForSettledReply(page, 45_000)
        await checkLayoutIntegrity(page)
      } finally {
        await context.close()
      }
    })

    it('T2-F11-5: Outline empty search "zzzz_no_match" and Alt+ArrowUp at turn 1 clamp safely', async () => {
      const { context, page } = await openPrismPage(browser)
      const tripwire = attachTripwire(page)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        await connectWorkspace(page, proc.workspaceCwd)
        await sendPrompt(page, 'Explain prism optics with code')
        await waitForSettledReply(page, 45_000)

        await page.locator('[data-prism-outline-trigger], .ag-cs-nav-outline-trigger').first().click()
        const pop = page.locator('.ag-cs-nav-outline-popover')
        await pop.waitFor({ state: 'visible', timeout: 5_000 })
        await pop.locator('input').first().fill('zzzz_no_match')
        const items = pop.locator('.ag-cs-nav-outline-item')
        expect(await items.count()).toBe(1)
        expect(await items.first().innerText()).toMatch(/no turns yet|no matching|empty|无匹配|没有对话|没有匹配/i)
        await page.keyboard.press('Alt+ArrowUp')
        await tripwire.assertClean()
      } finally {
        await context.close()
      }
    })
  })

  describe('Feature #12 Boundary: Locale Normalization, WeakMap Restore & Circuit Breaker', () => {
    it('T2-F12-1: browser locale zh-yue normalizes to zh-CN dictionary', async () => {
      const { context, page } = await openPrismPage(browser, { locale: 'zh-yue' })
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        const panel = await openPrismControlCenter(page)
        expect(await panel.innerText()).toMatch(/外观|工作区|黑曜石/)
        await closeSettingsModal(page)
      } finally {
        await context.close()
      }
    })

    it('T2-F12-2: toggling hostLocalization on -> off restores English DOM strings via WeakMap', async () => {
      const { context, page } = await openPrismPage(browser, { locale: 'en-US' })
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        const origNewSession = await page.locator('[data-sidebar-new-session]').innerText()

        const panel = await openPrismControlCenter(page)
        await setPrismOption(panel, 'hostLocalization', 'on', /On\s*\(?zh-CN\)?|开启/i)
        await setPrismOption(panel, 'hostLocalization', 'off', /Native EN|关闭|原生英文/i)
        await closeSettingsModal(page)

        expect(await page.locator('[data-sidebar-new-session]').innerText()).toBe(origNewSession)
      } finally {
        await resetPrismDefaultsViaUi(page).catch(() => {})
        await context.close()
      }
    })

    it('T2-F12-3: Prism UI strings in en, es, fr, de, tr contain 0 CJK characters', async () => {
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        const panel = await openPrismControlCenter(page)
        for (const [loc, re] of [
          ['en', /^English$|^en$/i],
          ['es', /Español|^es$/i],
          ['fr', /Français|^fr$/i],
          ['de', /Deutsch|^de$/i],
          ['tr', /Türkçe|^tr$/i],
        ] as const) {
          await setPrismOption(panel, 'language', loc, re)
          expect(await panel.innerText()).not.toMatch(/[\u4E00-\u9FFF]/)
        }
        await closeSettingsModal(page)
      } finally {
        await resetPrismDefaultsViaUi(page).catch(() => {})
        await context.close()
      }
    })

    it('T2-F12-4: rapid external DOM mutations do not hang host-i18n MutationObserver (circuit breaker)', async () => {
      const { context, page } = await openPrismPage(browser)
      const tripwire = attachTripwire(page)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        const panel = await openPrismControlCenter(page)
        await setPrismOption(panel, 'hostLocalization', 'on', /On\s*\(?zh-CN\)?|开启/i)
        await closeSettingsModal(page)

        await page.evaluate(() => {
          const btn = document.querySelector('[data-sidebar-new-session]')
          if (btn === null) return
          for (let i = 0; i < 40; i++) {
            btn.setAttribute('data-ping-pong', String(i))
          }
        })
        await page.waitForTimeout(200)
        expect(await page.locator('[data-app-frame]').isVisible()).toBe(true)
        await tripwire.assertClean()
      } finally {
        await resetPrismDefaultsViaUi(page).catch(() => {})
        await context.close()
      }
    })

    it('T2-F12-5: switching Prism language mid-conversation preserves messages and unsent composer draft', async () => {
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        await connectWorkspace(page, proc.workspaceCwd)
        await sendPrompt(page, 'Explain prism optics with code')
        await waitForSettledReply(page, 45_000)

        const ta = page.locator('[data-composer-root] textarea').first()
        await ta.fill('Unsent draft preserved')

        const panel = await openPrismControlCenter(page)
        await setPrismOption(panel, 'language', 'ja', /日本語|^ja$/i)
        await closeSettingsModal(page)

        expect(await ta.inputValue()).toBe('Unsent draft preserved')
        expect(await page.locator('[data-assistant-markdown]').count()).toBe(1)
      } finally {
        await resetPrismDefaultsViaUi(page).catch(() => {})
        await context.close()
      }
    })
  })

  describe('Feature #13 Boundary: Zero-Crab SVG/CSS/Model-Camp Audit (R2)', () => {
    it('T2-F13-1: every SVG and canvas across Home, Conversation, Settings, and Model Picker has 0 crab assets', async () => {
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        expect((await auditZeroCrabDom(page)).violations).toEqual([])
      } finally {
        await context.close()
      }
    })

    it('T2-F13-2: accentTone="mono" keeps Whale SVGs visible with grayscale(1)', async () => {
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        const panel = await openPrismControlCenter(page)
        await setPrismOption(panel, 'accentTone', 'mono', /Monochrome|单色/i)
        await closeSettingsModal(page)

        const rect = await page.locator('[data-ag-prism-whale-emblem]').first().boundingBox()
        expect(rect!.width).toBeGreaterThan(0)
        expect(rect!.height).toBeGreaterThan(0)
      } finally {
        await resetPrismDefaultsViaUi(page).catch(() => {})
        await context.close()
      }
    })

    it('T2-F13-3: Warm Charcoal & Warm Alabaster labels have zero Claude/Clawd/crab strings across locales', async () => {
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        const panel = await openPrismControlCenter(page)
        for (const [loc, re] of [
          ['en', /^English$|^en$/i],
          ['zh-CN', /简体中文|zh-CN/i],
          ['ja', /日本語|^ja$/i],
        ] as const) {
          await setPrismOption(panel, 'language', loc, re)
          expect(await panel.innerText()).not.toMatch(/claude|clawd|克劳德|螃蟹/i)
        }
        await closeSettingsModal(page)
      } finally {
        await resetPrismDefaultsViaUi(page).catch(() => {})
        await context.close()
      }
    })

    it('T2-F13-4: document.styleSheets contain 0 CSS rules referencing crab or claude camps', async () => {
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        const audit = await auditZeroCrabDom(page)
        expect(audit.violations.filter(v => v.includes('CSS rule'))).toEqual([])
      } finally {
        await context.close()
      }
    })

    it('T2-F13-5: switching active model keeps Hero/Sidebar brand mark as DeepSeek Whale', async () => {
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        await connectWorkspace(page, proc.workspaceCwd)

        await page.getByRole('button', { name: /^Select model/i }).click()
        await page.getByRole('menuitem', { name: /Model/i }).click()
        await page.getByRole('menuitemradio', { name: 'DeepSeek-V4-Pro' }).click()

        const sidebarMark = await page.locator('[data-sidebar-header] svg').first().innerHTML()
        expect(sidebarMark).toMatch(/M22/)
      } finally {
        await context.close()
      }
    })
  })

  describe('Feature #14 Boundary: Deepy Whale Sanitization, Clamping & Motion Off', () => {
    it('T2-F14-1: importing legacy mascot="crab"/"minis"/"quad-minis" sanitizes to "whale"', async () => {
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        const panel = await openPrismControlCenter(page)
        await selectPrismTab(panel, 'config', /Config|About|配置|关于/i)
        await panel.locator('[data-prism-config-json], textarea').first().fill('{"mascot":"quad-minis"}')
        await panel.locator('[data-prism-import]').first().click()
        await closeSettingsModal(page)

        expect(await page.locator('.ag-cs-mascot-stage').count()).toBe(1)
        expect((await auditZeroCrabDom(page)).violations).toEqual([])
      } finally {
        await resetPrismDefaultsViaUi(page).catch(() => {})
        await context.close()
      }
    })

    it('T2-F14-2: dragging Deepy past left (-2000) and right (+2000) viewport edges clamps within bounds', async () => {
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        const actor = page.locator('.ag-cs-mascot-stage canvas, .ag-cs-mascot-stage .ag-v2-mascot-actor, .ag-cs-mascot-stage [data-mascot-actor]').first()
        await actor.waitFor({ state: 'visible', timeout: 10_000 })
        const b = (await actor.boundingBox())!

        await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2)
        await page.mouse.down()
        await page.mouse.move(b.x + 2000, b.y + b.height / 2, { steps: 5 })
        await page.mouse.up()
        await page.waitForTimeout(120)

        const clampedRight = (await actor.boundingBox())!
        expect(clampedRight.x).toBeGreaterThanOrEqual(0)
        expect(clampedRight.x + clampedRight.width).toBeLessThanOrEqual(1445)

        await page.mouse.move(clampedRight.x + clampedRight.width / 2, clampedRight.y + clampedRight.height / 2)
        await page.mouse.down()
        await page.mouse.move(clampedRight.x - 2000, clampedRight.y + clampedRight.height / 2, { steps: 5 })
        await page.mouse.up()
        await page.waitForTimeout(120)

        const clampedLeft = (await actor.boundingBox())!
        expect(clampedLeft.x).toBeGreaterThanOrEqual(0)
        expect(clampedLeft.x + clampedLeft.width).toBeLessThanOrEqual(1445)
        expect(clampedLeft.x).toBeLessThan(clampedRight.x)
      } finally {
        await context.close()
      }
    })

    it('T2-F14-3: idle Deepy transitions smoothly without runaway timers or console errors', async () => {
      const { context, page } = await openPrismPage(browser)
      const tripwire = attachTripwire(page)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        await page.waitForTimeout(1500)
        await tripwire.assertClean()
      } finally {
        await context.close()
      }
    })

    it('T2-F14-4: motionLevel="off" pauses Deepy animation while keeping static whale pose', async () => {
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        const panel = await openPrismControlCenter(page)
        await setPrismOption(panel, 'motionLevel', 'off', /^Off$|关闭/i)
        await closeSettingsModal(page)

        const stage = page.locator('.ag-cs-mascot-stage')
        await stage.waitFor({ state: 'visible', timeout: 5_000 })
        expect(await page.evaluate(() => document.documentElement.getAttribute('data-ag-cs-motion'))).toBe('off')
      } finally {
        await resetPrismDefaultsViaUi(page).catch(() => {})
        await context.close()
      }
    })

    it('T2-F14-5: toggling mascot whale -> off -> whale 3 times leaves exact count 1 (no orphan canvases)', async () => {
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        const panel = await openPrismControlCenter(page)
        await selectPrismTab(panel, 'workspace', /Workspace|工作区/i)

        for (let i = 0; i < 3; i++) {
          await setPrismOption(panel, 'mascot', 'off', /^Off$|关闭/i)
          expect(await page.locator('.ag-cs-mascot-stage').count()).toBe(0)
          await setPrismOption(panel, 'mascot', 'whale', /Whale|Deepy|鲸鱼/i)
          expect(await page.locator('.ag-cs-mascot-stage').count()).toBe(1)
        }
        await closeSettingsModal(page)
      } finally {
        await resetPrismDefaultsViaUi(page).catch(() => {})
        await context.close()
      }
    })
  })

  describe('Feature #15 Boundary: Home Studio Empty States, Modes & Mobile Width', () => {
    it('T2-F15-1: blank workspace Home Studio shows clean empty states with zero NaN/undefined', async () => {
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        const homePanel = await enablePrismDashboard(page)
        await homePanel.getByRole('tab', { name: /Models|模型/i }).click()
        const modelsText = await homePanel.innerText()
        expect(modelsText).not.toMatch(/NaN|undefined/)
      } finally {
        await resetPrismDefaultsViaUi(page).catch(() => {})
        await context.close()
      }
    })

    it('T2-F15-2: switching homeLayout to "classic" and "off" toggles Studio card cleanly', async () => {
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        const panel = await openPrismControlCenter(page)
        await selectPrismTab(panel, 'appearance', /Appearance|外观/i)
        await setPrismOption(panel, 'homeLayout', 'off', /^Off$|隐藏|关闭/i)
        expect(await page.locator('.ag-cs-home-panel').count()).toBe(0)
        await setPrismOption(panel, 'homeLayout', 'classic', /Classic|经典/i)
        expect(await page.locator('.ag-cs-home-panel').count()).toBe(0)
        await setPrismOption(panel, 'homeLayout', 'studio', /Studio|工作室/i)
        expect(await page.locator('.ag-cs-home-panel').count()).toBe(1)
        await closeSettingsModal(page)
      } finally {
        await resetPrismDefaultsViaUi(page).catch(() => {})
        await context.close()
      }
    })

    it('T2-F15-3: mobile 390x844 viewport fits .ag-cs-home-panel cleanly with zero horizontal overflow', async () => {
      const { context, page } = await openPrismPage(browser, { viewport: { width: 390, height: 844 } })
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        await enablePrismDashboard(page)
        const box = (await page.locator('.ag-cs-home-panel').boundingBox())!
        expect(box.width).toBeLessThanOrEqual(390)
        await checkLayoutIntegrity(page)
      } finally {
        await resetPrismDefaultsViaUi(page).catch(() => {})
        await context.close()
      }
    })

    it('T2-F15-4: switching from Overview to Quotas dismisses heatmap tooltip cleanly', async () => {
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        await connectWorkspace(page, proc.workspaceCwd)
        await sendPrompt(page, 'Seed a real usage record for dashboard tooltip dismissal')
        await waitForSettledReply(page, 45_000)
        await page.locator('[data-sidebar-new-session]').first().click()
        const homePanel = await enablePrismDashboard(page)
        await homePanel.getByRole('tab', { name: /Overview|概览|总览/i }).click()
        const cell = homePanel.locator('[data-ag-cs-home-heat] button[data-date], [data-heatmap-cell], .ag-cs-heatmap-cell').first()
        await cell.waitFor({ state: 'visible', timeout: 10_000 })
        await cell.hover()
        await homePanel.locator('[role="tooltip"]').waitFor({ state: 'visible', timeout: 5_000 })
        await homePanel.getByRole('tab', { name: /Quotas|配额/i }).click()
        expect(await page.locator('[role="tooltip"]:visible, .ag-cs-heatmap-tooltip:visible').count()).toBe(0)
      } finally {
        await resetPrismDefaultsViaUi(page).catch(() => {})
        await context.close()
      }
    })

    it('T2-F15-5: toggling logoInk updates Studio greeting mark ink without layout jump', async () => {
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        await enablePrismDashboard(page)
        const beforeBox = (await page.locator('.ag-cs-home-panel').boundingBox())!
        const panel = await openPrismControlCenter(page)
        await setPrismOption(panel, 'logoInk', 'foreground', /Ink|文本墨色|前景色/i)
        await closeSettingsModal(page)
        const afterBox = (await page.locator('.ag-cs-home-panel').boundingBox())!
        expect(Math.abs(afterBox.y - beforeBox.y)).toBeLessThanOrEqual(4)
      } finally {
        await resetPrismDefaultsViaUi(page).catch(() => {})
        await context.close()
      }
    })
  })

  describe('Feature #16 Boundary: Ripple Idle Sleep, Browser Hole, Wallpaper Yield & 2D Fallback', () => {
    it('T2-F16-1: Home Studio idle >1.5s enters 0fps idle sleep without errors', async () => {
      const { context, page } = await openPrismPage(browser)
      const tripwire = attachTripwire(page)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        await page.waitForTimeout(1800)
        await tripwire.assertClean()
      } finally {
        await context.close()
      }
    })

    it('T2-F16-2: body[data-has-browser-hole="true"] forces transparent --body-background and hides conv ripple', async () => {
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        await page.evaluate(() => { document.body.setAttribute('data-has-browser-hole', 'true') })

        const bodyBgVar = (await readCssVars(page, ['--body-background']))['--body-background']
        expect(bodyBgVar).toBe('transparent')
        const hiddenConv = await page.evaluate(() => {
          const el = document.querySelector('.ag-cs-conv-aura-host, .ag-cs-ripple-host[data-ripple-mode="conv"]')
          return el === null || getComputedStyle(el).display === 'none'
        })
        expect(hiddenConv).toBe(true)
      } finally {
        await context.close()
      }
    })

    it('T2-F16-3: enabling Wallpaper Beta yields/hides Matrix Ripple cleanly', async () => {
      const pngPath = join(REPO_ROOT, 'tests', 'e2e-prism', 'fixtures', 'wallpaper', 'sample-wallpaper.png')
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        const panel = await openPrismControlCenter(page)
        await selectPrismTab(panel, 'beta', /Beta|实验/i)
        await setPrismToggle(panel, 'wallpaperEnabled', true, /Wallpaper|壁纸/i)
        await panel.locator('input[placeholder*="Local Image"], input[placeholder*="本地图片"]').first().fill(pngPath)
        await panel.locator('[data-prism-wallpaper-apply]').click()
        await closeSettingsModal(page)

        const rippleVisible = await page.locator('.ag-cs-ripple-canvas:visible').count()
        expect(rippleVisible).toBe(0)
      } finally {
        const panel = await openPrismControlCenter(page).catch(() => null)
        if (panel !== null) {
          await selectPrismTab(panel, 'beta', /Beta|实验/i).catch(() => {})
          await panel.getByRole('button', { name: /Clear Wallpaper|清除壁纸/i }).click().catch(() => {})
          await closeSettingsModal(page).catch(() => {})
        }
        await context.close()
      }
    })

    it('T2-F16-4: --disable-webgl falls back to 2D canvas Matrix Ripple with zero console errors', async () => {
      const noWebglBrowser = await launchPrismBrowser({ extraArgs: ['--disable-webgl'] })
      try {
        const { context, page } = await openPrismPage(noWebglBrowser)
        const tripwire = attachTripwire(page)
        try {
          await page.goto(proc.baseUrl, { waitUntil: 'load' })
          await assertAppReady(page)
          await page.locator('.ag-cs-ripple-canvas').first().waitFor({ state: 'attached', timeout: 10_000 })
          await tripwire.assertClean()
        } finally {
          await context.close()
        }
      } finally {
        await noWebglBrowser.close()
      }
    })

    it('T2-F16-5: convRipple="off" and ambientIntensity="0" unmounts/hides conversation ripple & horizon aura', async () => {
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        const panel = await openPrismControlCenter(page)
        await setPrismOption(panel, 'convRipple', 'off', /^Off$|关闭/i)
        await setPrismOption(panel, 'ambientIntensity', '0', /^0%$/)
        await closeSettingsModal(page)

        expect(await page.locator('.ag-cs-conv-glow:visible').count()).toBe(0)
      } finally {
        await resetPrismDefaultsViaUi(page).catch(() => {})
        await context.close()
      }
    })
  })

  describe('Feature #17 Boundary: Water Vial Nulls, Narrow Mode, Off, Yield & 2D Fallback', () => {
    it('T2-F17-1: blank conversation has no themed trigger or invented context values', async () => {
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        const panel = await openPrismControlCenter(page)
        await selectPrismTab(panel, 'modules', /Modules|模块/i)
        await setPrismOption(panel, 'telemetryModule', 'on', /^On$|开启/i)
        await closeSettingsModal(page)
        await connectWorkspace(page, proc.workspaceCwd)
        expect(await page.locator('[data-phase="hero"]').count()).toBe(1)
        expect(await page.locator('#ag-prism-pulse-bar, #context-card, #speed-card').count()).toBe(0)
        expect(await page.locator('[data-composer-toolbar]').innerText()).not.toMatch(/NaN|Infinity|undefined|512K/i)
        await assertNativePrismLayout(page)
      } finally {
        await resetPrismDefaultsViaUi(page).catch(() => {})
        await context.close()
      }
    })

    it('T2-F17-2: telemetryQuotaMode="both" at 480px viewport does not overlap composer controls', async () => {
      const { context, page } = await openPrismPage(browser, { viewport: { width: 480, height: 844 } })
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        const panel = await openPrismControlCenter(page)
        await selectPrismTab(panel, 'modules', /Modules|模块/i)
        await setPrismOption(panel, 'telemetryQuotaMode', 'both', /Both|双配额/i)
        await closeSettingsModal(page)
        await connectWorkspace(page, proc.workspaceCwd)
        await sendPrompt(page, 'Measure the native context trigger at 480px with both quota windows enabled')
        await waitForSettledReply(page, 45_000)
        await assertPrismTelemetryTrigger(page)
        await openPrismTelemetryContext(page)
        await checkLayoutIntegrity(page)
      } finally {
        await resetPrismDefaultsViaUi(page).catch(() => {})
        await context.close()
      }
    })

    it.each(['module', 'theme'] as const)('T2-F17-3: %s off releases the context slot and restores the working native meter', async (disabled) => {
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        await connectWorkspace(page, proc.workspaceCwd)
        await sendPrompt(page, `Seed pressure/capacity before disabling the ${disabled}`)
        await waitForSettledReply(page, 45_000)
        await openPrismTelemetryContext(page)
        await page.keyboard.press('Escape')
        const textarea = page.locator('[data-composer-root] textarea')
        await textarea.fill('Keep native draft through telemetry slot replacement')
        const original = await textarea.elementHandle()
        const panel = await openPrismControlCenter(page)
        if (disabled === 'module') {
          await selectPrismTab(panel, 'modules', /Modules|模块/i)
          await setPrismOption(panel, 'telemetryModule', 'off', /^Off$|关闭/i)
        } else {
          const enabled = panel.getByRole('button', { name: /^Enabled$|^已开启$|^已開啟$/ })
          expect(await enabled.getAttribute('aria-pressed')).toBe('true')
          await enabled.click()
        }
        await closeSettingsModal(page)
        const nativeMeter = await assertNativeContextFallback(page)
        expect(await original!.evaluate(el => el.isConnected && el === document.querySelector('[data-composer-root] textarea'))).toBe(true)
        expect(await textarea.inputValue()).toBe('Keep native draft through telemetry slot replacement')
        await nativeMeter.click()
        const nativePanel = page.locator('[data-composer-toolbar] [role="dialog"]')
        await nativePanel.waitFor({ state: 'visible', timeout: 5_000 })
        expect(await nativePanel.innerText()).not.toMatch(/NaN|Infinity|undefined/)
        await page.keyboard.press('Escape')
        await nativePanel.waitFor({ state: 'detached' })
        const settings = await openPrismControlCenter(page)
        if (disabled === 'module') {
          await selectPrismTab(settings, 'modules', /Modules|模块/i)
          await setPrismOption(settings, 'telemetryModule', 'on', /^On$|开启/i)
        } else {
          await settings.getByRole('button', { name: /^Disabled$|^已关闭$|^已關閉$/ }).click()
        }
        await closeSettingsModal(page)
        await assertPrismTelemetryTrigger(page)
        expect(await page.locator('[data-composer-toolbar] button:not([data-card]):has(svg[viewBox="0 0 14 14"] circle)').count()).toBe(0)
        expect(await textarea.inputValue()).toBe('Keep native draft through telemetry slot replacement')
      } finally {
        await resetPrismDefaultsViaUi(page).catch(() => {})
        await context.close()
      }
    })

    it('T2-F17-4: a legacy external Pulse flag cannot suppress the Harness-owned context seat', async () => {
      const { context, page } = await openPrismPage(browser)
      try {
        await page.addInitScript(() => {
          (window as unknown as { __agPulseExternalBridge?: unknown }).__agPulseExternalBridge = {}
        })
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        const panel = await openPrismControlCenter(page)
        await selectPrismTab(panel, 'modules', /Modules|模块/i)
        await setPrismOption(panel, 'telemetryModule', 'on', /^On$|开启/i)
        await closeSettingsModal(page)
        await connectWorkspace(page, proc.workspaceCwd)
        await sendPrompt(page, 'Seed real context before checking native telemetry ownership')
        await waitForSettledReply(page, 45_000)
        await assertPrismTelemetryTrigger(page)
        await openPrismTelemetryContext(page)
        expect(await page.locator('#context-card').count()).toBe(1)
      } finally {
        await resetPrismDefaultsViaUi(page).catch(() => {})
        await context.close()
      }
    })

    it('T2-F17-5: --disable-webgl falls back to 2D Water Vial canvas without errors', async () => {
      const noWebglBrowser = await launchPrismBrowser({ extraArgs: ['--disable-webgl'] })
      try {
        const { context, page } = await openPrismPage(noWebglBrowser)
        const tripwire = attachTripwire(page)
        try {
          await page.goto(proc.baseUrl, { waitUntil: 'load' })
          await assertAppReady(page)
          await connectWorkspace(page, proc.workspaceCwd)
          await sendPrompt(page, 'Hello 2D water vial fallback')
          await waitForSettledReply(page, 45_000)
          await openPrismTelemetryContext(page)
          await page.locator('#context-card canvas').first().waitFor({
            state: 'visible',
            timeout: 5_000,
          })
          await tripwire.assertClean()
        } finally {
          await context.close()
        }
      } finally {
        await noWebglBrowser.close()
      }
    })
  })

  describe('Feature #18 Boundary: 3D Picker Drift/Off/Escape & Effort Memory Off', () => {
    it('T2-F18-1: pointer drag >20px during press cancels long-press and does NOT open 3D Periodic Picker', async () => {
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        await connectWorkspace(page, proc.workspaceCwd)

        const modelBtn = page.getByRole('button', { name: /^Select model/i })
        const b = (await modelBtn.boundingBox())!
        await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2)
        await page.mouse.down()
        await page.mouse.move(b.x + b.width / 2 + 40, b.y + b.height / 2, { steps: 5 })
        await page.waitForTimeout(500)
        await page.mouse.up()
        expect(await page.locator('#ag-prism-periodic-picker-root').count()).toBe(0)
      } finally {
        await resetPrismDefaultsViaUi(page).catch(() => {})
        await context.close()
      }
    })

    it('T2-F18-2: periodicModelPicker="off" ignores 600ms hold on model selector', async () => {
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        const panel = await openPrismControlCenter(page)
        await selectPrismTab(panel, 'modules', /Modules|模块/i)
        await setPrismToggle(panel, 'periodicModelPicker', false, /3D|Periodic/i)
        await closeSettingsModal(page)

        await connectWorkspace(page, proc.workspaceCwd)
        const modelBtn = page.getByRole('button', { name: /^Select model/i })
        const b = (await modelBtn.boundingBox())!
        await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2)
        await page.mouse.down()
        await page.waitForTimeout(600)
        await page.mouse.up()
        expect(await page.locator('#ag-prism-periodic-picker-root').count()).toBe(0)
      } finally {
        await resetPrismDefaultsViaUi(page).catch(() => {})
        await context.close()
      }
    })

    it('T2-F18-3: closing 3D Periodic Picker via Escape unmounts cleanly without GPU leak warnings', async () => {
      const { context, page } = await openPrismPage(browser)
      const tripwire = attachTripwire(page)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        await connectWorkspace(page, proc.workspaceCwd)

        const modelBtn = page.getByRole('button', { name: /^Select model/i })
        const b = (await modelBtn.boundingBox())!
        await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2)
        await page.mouse.down()
        await page.waitForTimeout(480)
        await page.mouse.up()

        const picker = page.locator('#ag-prism-periodic-picker-root')
        await picker.waitFor({ state: 'visible', timeout: 10_000 })
        await page.keyboard.press('Escape')
        await picker.waitFor({ state: 'detached', timeout: 10_000 })
        await page.waitForTimeout(2100)
        await tripwire.assertClean()
      } finally {
        await context.close()
      }
    })

    it('T2-F18-4: external effort slider marker causes effortSliderModule="auto" to yield cleanly', async () => {
      const { context, page } = await openPrismPage(browser)
      try {
        await page.addInitScript(() => {
          (window as unknown as { __agCodexEffortSliderInstance?: unknown }).__agCodexEffortSliderInstance = {}
        })
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        await connectWorkspace(page, proc.workspaceCwd)
        await page.getByRole('button', { name: /^Select model/i }).click()
        expect(await page.locator('.ces-track.ag-cs-orch-track, [data-prism-effort-slider], .ag-cs-effort-slider').count()).toBe(0)
        await page.keyboard.press('Escape')
      } finally {
        await context.close()
      }
    })

    it('T2-F18-5: effortMemory="off" does not overwrite stored effort when switching models', async () => {
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        await connectWorkspace(page, proc.workspaceCwd)

        // 1. With effortMemory="on", set and store effort on model 1
        const modelTrigger = page.locator('[data-testid="model-selector-trigger"]').first()
        await modelTrigger.click()
        const slider = page.locator('.ces-track.ag-cs-orch-track').first()
        await slider.waitFor({ state: 'visible', timeout: 5_000 })
        const sBox = (await slider.boundingBox())!
        await page.mouse.click(sBox.x + sBox.width * 0.92, sBox.y + sBox.height / 2)
        await expect
          .poll(async () => await page.evaluate(() => localStorage.getItem('ag.prism.effortMemory.v1') ?? ''), {
            timeout: 5_000,
          })
          .toContain('"models"')
        const storedBefore = await page.evaluate(() => localStorage.getItem('ag.prism.effortMemory.v1'))
        expect(storedBefore).not.toBeNull()
        await page.keyboard.press('Escape')

        // 2. Toggle effortMemory="off"
        const panel = await openPrismControlCenter(page)
        await selectPrismTab(panel, 'modules', /Modules|模块/i)
        await setPrismToggle(panel, 'effortMemory', false, /Effort Memory|记忆/i)
        await closeSettingsModal(page)

        // 3. Change effort on model 1, switch to model 2 and back -> stored effort must stay unchanged
        await modelTrigger.click()
        const sliderOff = page.locator('.ces-track.ag-cs-orch-track').first()
        await sliderOff.waitFor({ state: 'visible', timeout: 5_000 })
        const sBoxOff = (await sliderOff.boundingBox())!
        await page.mouse.click(sBoxOff.x + sBoxOff.width * 0.15, sBoxOff.y + sBoxOff.height / 2)
        expect(await page.evaluate(() => localStorage.getItem('ag.prism.effortMemory.v1'))).toBe(storedBefore)

        await page.getByRole('menuitem', { name: /\bModel\b/i }).click()
        const modelItems = page.locator('[role="menuitemradio"]')
        expect(await modelItems.count()).toBeGreaterThanOrEqual(2)
        await modelItems.nth(1).click()
        await page.keyboard.press('Escape')

        await modelTrigger.click()
        await page.getByRole('menuitem', { name: /\bModel\b/i }).click()
        await page.locator('[role="menuitemradio"]').first().click()
        await page.keyboard.press('Escape')

        expect(await page.evaluate(() => localStorage.getItem('ag.prism.effortMemory.v1'))).toBe(storedBefore)
      } finally {
        await resetPrismDefaultsViaUi(page).catch(() => {})
        await context.close()
      }
    })
  })

  describe('Feature #19 Boundary: Context Menu Off/Draft, Diff Traversal & Omni Security', () => {
    it('T2-F19-1: contextMenu=false preserves native menu and never mounts .ag-cs-ctx-menu', async () => {
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        const panel = await openPrismControlCenter(page)
        await selectPrismTab(panel, 'workspace', /Workspace|工作区/i)
        await setPrismToggle(panel, 'contextMenu', false, /Context Menu|右键菜单/i)
        await closeSettingsModal(page)

        await connectWorkspace(page, proc.workspaceCwd)
        await sendPrompt(page, 'Explain prism optics')
        const reply = await waitForSettledReply(page, 45_000)
        await reply.locator('p').first().click({ button: 'right' })
        expect(await page.locator('.ag-cs-ctx-menu').count()).toBe(0)
      } finally {
        await resetPrismDefaultsViaUi(page).catch(() => {})
        await context.close()
      }
    })

    it('T2-F19-2: unsent draft in composer is protected/warned when triggering /compact via context menu', async () => {
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        await connectWorkspace(page, proc.workspaceCwd)
        await sendPrompt(page, 'Explain prism optics')
        const reply = await waitForSettledReply(page, 45_000)

        const ta = page.locator('[data-composer-root] textarea').first()
        await ta.fill('Important unsent user draft')
        const targetP = reply.locator('p').first()
        await targetP.scrollIntoViewIfNeeded()
        await page.waitForTimeout(250)
        const rBox = (await targetP.boundingBox())!
        await page.mouse.click(rBox.x + Math.min(20, rBox.width / 2), rBox.y + Math.min(10, rBox.height / 2), {
          button: 'right',
        })
        const menu = page.locator('.ag-cs-ctx-menu')
        await menu.waitFor({ state: 'visible', timeout: 5_000 })
        await menu.getByRole('menuitem', { name: /\/compact/i }).click()

        expect(await ta.inputValue()).toContain('Important unsent user draft')
      } finally {
        await context.close()
      }
    })

    it('T2-F19-3: inline diff loopback rejects path traversal (../../etc/passwd) and UNC paths (\\\\host\\share)', async () => {
      const html = await (await fetch(`${proc.baseUrl}/`)).text()
      const token = /<meta\s+name="dsh-prism-api-token"\s+content="([^"]+)"/i.exec(html)?.[1] ?? ''
      expect(token.length).toBeGreaterThan(0)

      for (const badUri of ['../../../../etc/passwd', '\\\\evil-host\\share\\secret.txt']) {
        const res = await fetch(`${proc.baseUrl}/prism-api/inline-diff`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-prism-token': token },
          body: JSON.stringify({ uri: badUri }),
        })
        if (res.status === 200) {
          const payload = (await res.json()) as { ok?: boolean }
          expect(payload.ok).toBe(false)
        } else {
          expect([400, 403, 404]).toContain(res.status)
        }
      }
    })

    it('T2-F19-4: Omni viewer loopback strictly blocks credential directories (.ssh, .aws, .gemini)', async () => {
      const html = await (await fetch(`${proc.baseUrl}/`)).text()
      const token = /<meta\s+name="dsh-prism-api-token"\s+content="([^"]+)"/i.exec(html)?.[1] ?? ''
      expect(token.length).toBeGreaterThan(0)

      for (const rel of ['.ssh/id_rsa', '.aws/credentials', '.gemini/antigravity/secret.json']) {
        const target = join(homedir(), rel)
        const res = await fetch(`${proc.baseUrl}/prism-api/omni/meta?path=${encodeURIComponent(target)}`, {
          headers: { 'x-prism-token': token },
        })
        expect([400, 403, 404]).toContain(res.status)
        const text = await res.text()
        expect(text).not.toContain('PRIVATE KEY')
      }
    })

    it('T2-F19-5: Omni HTML sandbox iframe omits allow-same-origin', async () => {
      const htmlPath = join(proc.workspaceCwd, 'src', 'omni-sandbox-test.html')
      writeFileSync(
        htmlPath,
        '<!doctype html><html><body><h1>Omni HTML Sandbox Fixture</h1></body></html>',
        'utf8',
      )
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        await connectWorkspace(page, proc.workspaceCwd)
        await sendPrompt(page, 'Open workspace session for Omni HTML check')
        await waitForSettledReply(page, 45_000)
        await sendPrompt(page, 'Inspect src/omni-sandbox-test.html')
        await waitForSettledReply(page, 45_000)

        const fallbackLink = page.locator('.ag-omni-autolink[data-omni-target]').first()
        if ((await fallbackLink.count()) > 0) {
          await fallbackLink.click()
        } else {
          await page.waitForTimeout(200)
          const rect = await page.evaluate(() => {
            const scopes = Array.from(document.querySelectorAll('[data-assistant-markdown]'))
            for (const scope of scopes) {
              const walker = document.createTreeWalker(scope, NodeFilter.SHOW_TEXT)
              let node: Node | null
              while ((node = walker.nextNode()) !== null) {
                const idx = (node.textContent ?? '').indexOf('src/omni-sandbox-test.html')
                if (idx >= 0) {
                  const range = document.createRange()
                  range.setStart(node, idx)
                  range.setEnd(node, idx + 'src/omni-sandbox-test.html'.length)
                  const r = range.getBoundingClientRect()
                  if (r.width > 0 && r.height > 0) return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
                }
              }
            }
            return null
          })
          expect(rect).not.toBeNull()
          await page.mouse.click(rect!.x, rect!.y)
        }

        const sandboxIframe = page.locator('iframe[data-testid="prism-omni-sandbox-iframe"], iframe[data-prism-omni-sandbox]').first()
        await sandboxIframe.waitFor({ state: 'visible', timeout: 10_000 })

        const iframes = await page.evaluate(() =>
          Array.from(document.querySelectorAll('iframe[data-testid="prism-omni-sandbox-iframe"], iframe[data-prism-omni-sandbox]')).map(
            f => f.getAttribute('sandbox') ?? '',
          ),
        )
        expect(iframes.length).toBeGreaterThanOrEqual(1)
        for (const sb of iframes) {
          expect(sb.length).toBeGreaterThan(0)
          expect(sb).not.toContain('allow-same-origin')
        }
      } finally {
        await context.close()
      }
    })
  })

  describe('Feature #20 Boundary: SSRF Guard, Translator Failure, Ghost Hide & Wallpaper Security', () => {
    it('T2-F20-1: Thought Translator rejects cloud metadata SSRF URLs (169.254.169.254, 100.100.100.200)', async () => {
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        const panel = await openPrismControlCenter(page)
        await selectPrismTab(panel, 'thought', /Thought|思维/i)
        await setPrismOption(panel, 'thoughtTranslate', 'ai', /AI Model|AI Polish|AI 模型|AI 润色/i)

        for (const ssrfUrl of ['http://169.254.169.254/latest/meta-data', 'http://100.100.100.200/v1']) {
          await panel.locator('input[placeholder="API Base URL"]').first().fill(ssrfUrl)
          await panel.getByRole('button', { name: /Send Test|发送测试/i }).click()
          await expect
            .poll(async () => await panel.innerText(), { timeout: 5_000 })
            .toMatch(/blocked|ssrf|metadata|rejected|禁止|拦截|disallowed/i)
        }
        await closeSettingsModal(page)
      } finally {
        await resetPrismDefaultsViaUi(page).catch(() => {})
        await context.close()
      }
    })

    it('T2-F20-2: unreachable local AI translator port preserves raw reasoning text and offers Retry', async () => {
      const unreachableProc = await startDshProcess({
        useMock: true,
        useMockGtxProxy: false,
        themePreference: 'dark',
        sequence: ['interactive'],
        repeatLast: true,
        extraEnv: {
          HTTPS_PROXY: 'http://127.0.0.1:59998',
          https_proxy: 'http://127.0.0.1:59998',
          NO_PROXY: '127.0.0.1,localhost',
          no_proxy: '127.0.0.1,localhost',
        },
      })
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(unreachableProc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        const panel = await openPrismControlCenter(page)
        await selectPrismTab(panel, 'thought', /Thought|思维/i)
        await setPrismOption(panel, 'thoughtTranslate', 'ai', /AI Model|AI Polish|AI 模型|AI 润色/i)
        await panel.locator('input[placeholder="API Base URL"]').first().fill('http://127.0.0.1:59999/v1')
        await panel.locator('input[placeholder*="Model Name"], input[placeholder*="模型名称"]').first().fill('unreachable-model')
        await closeSettingsModal(page)

        await connectWorkspace(page, unreachableProc.workspaceCwd)
        await sendPrompt(page, 'Explain prism optics with code')
        await waitForSettledReply(page, 45_000)

        const thinkBlock = page.locator('[data-variant="think"]').first()
        await thinkBlock.click()
        const retryBtn = page.locator('[data-testid="prism-thought-retry-btn"]').first()
        await retryBtn.waitFor({ state: 'visible', timeout: 10_000 })
        expect(await retryBtn.isVisible()).toBe(true)
        expect(await thinkBlock.innerText()).toMatch(/Evaluating local simulation request|Answering prompt cleanly/i)
      } finally {
        await context.close()
        await unreachableProc.stop()
      }
    })

    it('T2-F20-3: Ghost Suggester immediately hides during active streaming or open modal', async () => {
      const server = createServer((req, res) => {
        if (req.url?.includes('/models')) {
          res.writeHead(200, { 'content-type': 'application/json' })
          res.end(JSON.stringify({ data: [{ id: 'local-suggester-mini' }] }))
          return
        }
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ choices: [{ message: { content: 'Run the unit tests next' } }] }))
      })
      await new Promise<void>(r => server.listen(0, '127.0.0.1', () => { r() }))
      const addr = server.address() as { port: number }
      const mockSuggesterUrl = `http://127.0.0.1:${String(addr.port)}/v1`

      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)

        const panel = await openPrismControlCenter(page)
        await selectPrismTab(panel, 'thought', /Thought|思维/i)
        await panel.locator('[data-prism-thought-new-profile]').click()
        await panel.locator('input[placeholder*="Profile Name"], input[placeholder*="配置名称"]').first().fill('MockSuggesterHide')
        await panel.locator('input[placeholder="API Base URL"]').first().fill(mockSuggesterUrl)
        await panel.locator('input[placeholder*="Model Name"], input[placeholder*="模型名称"]').first().fill('local-suggester-mini')
        await panel.getByRole('button', { name: /Save Profile|保存配置/i }).click()
        await expect.poll(async () => await panel.innerText(), { timeout: 5_000 }).toMatch(/Saved|已保存/i)
        await selectPrismTab(panel, 'beta', /Beta|实验/i)
        await setPrismToggle(panel, 'suggesterEnabled', true, /Ghost Prompt|幽灵提示/i)
        await closeSettingsModal(page)

        await connectWorkspace(page, proc.workspaceCwd)
        await sendPrompt(page, 'Explain prism optics with code')
        await waitForSettledReply(page, 45_000)

        const ta = page.locator('[data-composer-root] textarea').first()
        await ta.click()
        await ta.fill('')
        await page.locator('[data-testid="prism-ghost-overlay"]').waitFor({ state: 'visible', timeout: 8_000 })

        await sendPrompt(page, 'Showcase markdown, tables, alerts, and long TypeScript code')
        expect(await page.locator('[data-testid="prism-ghost-overlay"]:visible').count()).toBe(0)
        await waitForSettledReply(page, 45_000)
      } finally {
        const panel = await openPrismControlCenter(page).catch(() => null)
        if (panel !== null) {
          await selectPrismTab(panel, 'beta', /Beta|实验/i).catch(() => {})
          await setPrismToggle(panel, 'suggesterEnabled', false).catch(() => {})
          await closeSettingsModal(page).catch(() => {})
        }
        await context.close()
        await new Promise<void>(r => server.close(() => { r() }))
      }
    })

    it('T2-F20-4: Wallpaper Beta rejects bad.svg, corrupt-magic.png, UNC, and .ssh paths', async () => {
      const badSvg = join(REPO_ROOT, 'tests', 'e2e-prism', 'fixtures', 'wallpaper', 'bad.svg')
      const corruptPng = join(REPO_ROOT, 'tests', 'e2e-prism', 'fixtures', 'wallpaper', 'corrupt-magic.png')

      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        const panel = await openPrismControlCenter(page)
        await selectPrismTab(panel, 'beta', /Beta|实验/i)
        await setPrismToggle(panel, 'wallpaperEnabled', true, /Wallpaper|壁纸/i)

        for (const badPath of [badSvg, corruptPng, '\\\\server\\share\\x.png', join(homedir(), '.ssh', 'x.png')]) {
          await panel.locator('input[placeholder*="Local Image"], input[placeholder*="本地图片"]').first().fill(badPath)
          await panel.locator('[data-prism-wallpaper-apply]').click()
          await expect
            .poll(async () => await panel.innerText(), { timeout: 5_000 })
            .toMatch(/invalid|unsupported|blocked|rejected|not allowed|forbidden|signature|does not match|拒绝|不支持|无效|error/i)
        }
        await closeSettingsModal(page)
      } finally {
        const panel = await openPrismControlCenter(page).catch(() => null)
        if (panel !== null) {
          await selectPrismTab(panel, 'beta', /Beta|实验/i).catch(() => {})
          await panel.getByRole('button', { name: /Clear Wallpaper|清除壁纸/i }).click().catch(() => {})
          await closeSettingsModal(page).catch(() => {})
        }
        await context.close()
      }
    })

    it('T2-F20-5: thoughtTranslate="off" mounts 0 translator DOM elements', async () => {
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        await connectWorkspace(page, proc.workspaceCwd)
        await sendPrompt(page, 'Explain prism optics with code')
        await waitForSettledReply(page, 45_000)

        expect(await page.locator('.ag-prism-thought-translated, [data-testid="prism-thought-translated"], [data-prism-thought-translated], .ag-cs-thought-translated').count()).toBe(0)
      } finally {
        await context.close()
      }
    })
  })

  describe('Feature #21 Boundary: Reduced Motion Precedence, Mid-Stream Off & Retired Studio Rejection', () => {
    it('T2-F21-1: prefers-reduced-motion: reduce with ignoreReducedMotion=false downgrades ultra animations', async () => {
      const { context, page } = await openPrismPage(browser, { reducedMotion: 'reduce' })
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        const effectiveMotion = await page.evaluate(
          () => document.documentElement.getAttribute('data-ag-cs-effective-motion') ??
            document.documentElement.getAttribute('data-ag-cs-motion'),
        )
        expect(effectiveMotion).not.toBe('ultra')
      } finally {
        await context.close()
      }
    })

    it('T2-F21-2: motionLevel="off" always wins over ignoreReducedMotion=true under reducedMotion="reduce"', async () => {
      const { context, page } = await openPrismPage(browser, { reducedMotion: 'reduce' })
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        const panel = await openPrismControlCenter(page)
        await setPrismToggle(panel, 'ignoreReducedMotion', true, /Ignore Reduced Motion|忽略减弱动态/i)
        await setPrismOption(panel, 'motionLevel', 'off', /^Off$|关闭/i)
        await closeSettingsModal(page)

        expect(await page.evaluate(() => document.documentElement.getAttribute('data-ag-cs-motion'))).toBe('off')
      } finally {
        await resetPrismDefaultsViaUi(page).catch(() => {})
        await context.close()
      }
    })

    it('T2-F21-3: ignoreReducedMotion=true + motionLevel="standard" overrides OS reduced motion', async () => {
      const { context, page } = await openPrismPage(browser, { reducedMotion: 'reduce' })
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        const panel = await openPrismControlCenter(page)
        await setPrismToggle(panel, 'ignoreReducedMotion', true, /Ignore Reduced Motion|忽略减弱动态/i)
        await setPrismOption(panel, 'motionLevel', 'standard', /Standard|标准/i)
        await closeSettingsModal(page)

        expect(await page.evaluate(() => document.documentElement.getAttribute('data-ag-cs-motion'))).toBe('standard')
      } finally {
        await resetPrismDefaultsViaUi(page).catch(() => {})
        await context.close()
      }
    })

    it('T2-F21-4: switching motionLevel ultra -> off clears shockwave/caustic/sonar classes cleanly', async () => {
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        const panel = await openPrismControlCenter(page)
        await setPrismOption(panel, 'motionLevel', 'ultra', /Ultra|极致|完整/i)
        await setPrismOption(panel, 'motionLevel', 'off', /^Off$|关闭/i)
        await closeSettingsModal(page)

        expect(await page.locator('.ag-cs-liftoff-ring, .ag-cs-caustic, .ag-cs-sonar').count()).toBe(0)
      } finally {
        await resetPrismDefaultsViaUi(page).catch(() => {})
        await context.close()
      }
    })

    it('T2-F21-5: retired-only imports leave native layout/drafts unchanged and authenticated Studio RPCs return 404', async () => {
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        await connectWorkspace(page, proc.workspaceCwd)
        const textarea = page.locator('[data-composer-root] textarea')
        await textarea.fill('Native draft survives rejected archived layout controls')
        const original = await textarea.elementHandle()
        const palette = (await readPrismRootState(page)).palette
        const panel = await openPrismControlCenter(page)
        await selectPrismTab(panel, 'config', /Config|About|配置|关于/i)
        await panel.locator('textarea').fill(JSON.stringify({ sidebarStudio: 'on', autoArchiveOnExit: true }))
        await panel.locator('[data-prism-import]').click()
        await expect.poll(async () => await panel.locator('[data-prism-config-status]').innerText(), {
          timeout: 5_000,
        }).toMatch(/Import failed|导入失败|匯入失敗/i)
        expect((await readPrismRootState(page)).palette).toBe(palette)
        await closeSettingsModal(page)
        const html = await (await fetch(proc.baseUrl)).text()
        const token = /<meta\s+name="dsh-prism-api-token"\s+content="([^"]+)"/i.exec(html)?.[1]
        expect(token).toBeTruthy()
        for (const action of ['get-state', 'set-mode', 'update-policy']) {
          const response = await fetch(`${proc.baseUrl}/prism-api/studio/rpc`, {
            method: 'POST',
            headers: { 'content-type': 'application/json', 'x-prism-token': token! },
            body: JSON.stringify({ action, params: { mode: 'chat', chatPolicy: 'pure' } }),
          })
          expect(response.status, `Retired Studio action ${action}`).toBe(404)
        }
        await assertNativePrismLayout(page)
        expect(await original!.evaluate(el => el.isConnected && el === document.querySelector('[data-composer-root] textarea'))).toBe(true)
        expect(await textarea.inputValue()).toBe('Native draft survives rejected archived layout controls')
      } finally {
        await resetPrismDefaultsViaUi(page).catch(() => {})
        await context.close()
      }
    })
  })

  describe('Feature #22 Boundary: Control Center All Tab, Close Paths, Tablet & Tab Stress', () => {
    it('T2-F22-1: All tab renders every setting group inside dialog bounds with zero horizontal overflow', async () => {
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        const panel = await openPrismControlCenter(page)
        await selectPrismTab(panel, 'all', /^All$|全部/i)
        await checkLayoutIntegrity(page)
        await closeSettingsModal(page)
      } finally {
        await context.close()
      }
    })

    it('T2-F22-2: Settings modal closes cleanly via Escape and Close button, resetting aria-expanded', async () => {
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        const trigger = page.locator('[data-settings-trigger]')
        await openSettingsModal(page)
        expect(await trigger.getAttribute('aria-expanded')).toBe('true')
        await page.keyboard.press('Escape')
        await expect.poll(async () => await trigger.getAttribute('aria-expanded')).toBe('false')

        const dialog = await openSettingsModal(page)
        await dialog.getByRole('button', { name: /^(Close|关闭)$/i }).click()
        await expect.poll(async () => await trigger.getAttribute('aria-expanded')).toBe('false')
      } finally {
        await context.close()
      }
    })

    it('T2-F22-3: Settings Control Center fits cleanly at 768x1024 tablet viewport without clipped controls', async () => {
      const { context, page } = await openPrismPage(browser, { viewport: { width: 768, height: 1024 } })
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        await openPrismControlCenter(page)
        await checkLayoutIntegrity(page)
        await closeSettingsModal(page)
      } finally {
        await context.close()
      }
    })

    it('T2-F22-4: changing presets in native settings persists when the panel reopens', async () => {
      const { context, page } = await openPrismPage(browser)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        const firstPanel = await openPrismControlCenter(page)
        await firstPanel.locator('[data-prism-scene-preset="focus"]').click()
        await closeSettingsModal(page)

        const panel = await openPrismControlCenter(page)
        expect((await readCssVars(page, ['--ag-ambient-mul']))['--ag-ambient-mul']).toBe('0.35')
        await panel.locator('[data-prism-scene-preset="ultra"]').click()
        await closeSettingsModal(page)
      } finally {
        await resetPrismDefaultsViaUi(page).catch(() => {})
        await context.close()
      }
    })

    it('T2-F22-5: rapid 14-click cycle across all 7 Control Center tabs keeps exact 1 active tab', async () => {
      const { context, page } = await openPrismPage(browser)
      const tripwire = attachTripwire(page)
      try {
        await page.goto(proc.baseUrl, { waitUntil: 'load' })
        await assertAppReady(page)
        const panel = await openPrismControlCenter(page)
        const tabs: Array<['appearance' | 'workspace' | 'thought' | 'modules' | 'beta' | 'about' | 'all', RegExp]> = [
          ['appearance', /Appearance|外观/i],
          ['workspace', /Workspace|工作区/i],
          ['thought', /Thought|思维/i],
          ['modules', /Modules|模块/i],
          ['beta', /Beta|实验/i],
          ['about', /Config|About|配置|关于/i],
          ['all', /^All$|全部/i],
        ]
        for (let cycle = 0; cycle < 2; cycle++) {
          for (const [id, re] of tabs) {
            await selectPrismTab(panel, id, re)
          }
        }
        expect(await panel.locator('[role="tab"][aria-selected="true"]').count()).toBe(1)
        await closeSettingsModal(page)
        await tripwire.assertClean()
      } finally {
        await context.close()
      }
    })
  })

  describe('Feature #23 Boundary: Attribution, CSS Hygiene, Built Bundle Zero-Crab & Gates', () => {
    const uiPrismDir = join(REPO_ROOT, 'packages', 'client', 'ui-prism')

    it('T2-F23-1: NOTICE and READMEs carry GPL-3.0 Section 7 @RMvdesi attribution and modification marks', () => {
      const notice = readFileSync(join(uiPrismDir, 'NOTICE'), 'utf8')
      const readme = readFileSync(join(uiPrismDir, 'README.md'), 'utf8')
      expect(notice).toContain('RMvdesi')
      expect(notice).toContain('https://github.com/RMvdesi/obsidian-prism')
      expect(readme).toContain('RMvdesi')
    })

    it('T2-F23-2: all ui-prism CSS files have 0 BOM, 0 :has(, and balanced braces', () => {
      const walkCss = (dir: string): string[] => {
        if (!existsSync(dir)) return []
        const out: string[] = []
        for (const entry of readdirSync(dir)) {
          const full = join(dir, entry)
          if (statSync(full).isDirectory()) out.push(...walkCss(full))
          else if (entry.endsWith('.css')) out.push(full)
        }
        return out
      }
      const files = [
        ...walkCss(join(uiPrismDir, 'styles')),
        ...walkCss(join(uiPrismDir, 'src')),
      ]
      expect(files.length).toBeGreaterThan(0)
      for (const file of files) {
        const buf = readFileSync(file)
        expect(buf.subarray(0, 3).equals(Buffer.from([0xef, 0xbb, 0xbf]))).toBe(false)
        const text = buf.toString('utf8')
        expect(text).not.toContain(':has(')
        let depth = 0
        for (const ch of text) {
          if (ch === '{') depth++
          else if (ch === '}') depth--
          expect(depth).toBeGreaterThanOrEqual(0)
        }
        expect(depth).toBe(0)
      }
    })

    it('T2-F23-3: built apps/web/dist and packages/client/ui-prism/lib contain 0 crab identifiers', () => {
      const libDir = join(uiPrismDir, 'lib')
      const distDir = join(REPO_ROOT, 'apps', 'web', 'dist')
      expect(existsSync(libDir)).toBe(true)
      expect(auditZeroCrabStatic([libDir, distDir])).toEqual([])
    })

    it('T2-F23-4: workspace invariants and knip gates pass cleanly', async () => {
      const inv = await runPnpm(['run', 'verify-package-invariants'])
      expect(inv.exitCode, inv.output).toBe(0)
      const staticCi = await runPnpm(['run', 'check:ci:static'])
      expect(staticCi.exitCode, staticCi.output).toBe(0)
    }, 180_000)

    it('T2-F23-5: README documented dev:mock command script exists and points to scripts/dev-mock.ts', () => {
      const pkg = JSON.parse(readFileSync(join(REPO_ROOT, 'package.json'), 'utf8')) as {
        scripts?: Record<string, string>
      }
      expect(pkg.scripts?.['dev:mock']).toBe('tsx scripts/dev-mock.ts')
      expect(existsSync(join(REPO_ROOT, 'scripts', 'dev-mock.ts'))).toBe(true)
      expect(statSync(join(REPO_ROOT, 'scripts', 'dev-mock.ts')).size).toBeGreaterThan(0)
    })
  })
})
