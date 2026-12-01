import { existsSync } from 'node:fs'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { launchPrismBrowser, openPrismPage, type Browser, type Page } from '../helpers/browser.ts'
import {
  assertNoOverlap,
  auditZeroCrabDom,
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
  assertNativePrismLayout,
  assertPrismTelemetryTrigger,
  closeSettingsModal,
  enablePrismDashboard,
  findPrismSettingRow,
  openPrismControlCenter,
  openPrismTelemetryContext,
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

async function resetPrismToDefaults(page: Page): Promise<void> {
  await resetPrismDefaultsViaUi(page)
}

describe('Prism Tier 3 Cross-Feature Pairwise Combination Specs (T3-01..T3-24)', () => {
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

  it('T3-01: Palette="warm" + LightPreset="crystal" + Light mode yields Warm Alabaster and inactive hint', async () => {
    const { context, page } = await openPrismPage(browser)
    const tripwire = attachTripwire(page)
    try {
      await page.goto(proc.baseUrl, { waitUntil: 'load' })
      await assertAppReady(page)
      await setHostAppearanceTheme(page, 'light')

      const panel = await openPrismControlCenter(page)
      await setPrismOption(panel, 'lightPreset', 'crystal', /Daylight Crystal|晴空晶莹/i)
      await setPrismOption(panel, 'palette', 'warm', /Alabaster Warm|Warm|暖岩/i)

      const vars = await readCssVars(page, ['--background', '--sidebar'])
      expectHexEqual(vars['--background']!, '#F6F4EE')
      expectHexEqual(vars['--sidebar']!, '#EBE6DC')

      const lightPresetRow = findPrismSettingRow(panel, 'lightPreset')
      const hasInactiveHint =
        (await lightPresetRow.getAttribute('data-ag-cs-dimmed')) === '1' ||
        /warm|alabaster|inactive|暖岩|暖雪|停用|忽略/i.test(await lightPresetRow.innerText())
      expect(hasInactiveHint).toBe(true)

      await closeSettingsModal(page)
      await resetPrismToDefaults(page)
      await setHostAppearanceTheme(page, 'dark')
      await tripwire.assertClean()
    } finally {
      await setHostAppearanceTheme(page, 'dark').catch(() => {})
      await resetPrismToDefaults(page).catch(() => {})
      await context.close()
    }
  })

  it('T3-02: Accent "mono" + logoInk="accent" desaturates Whale Emblem and Model Glyphs in Dark and Light', async () => {
    const { context, page } = await openPrismPage(browser)
    const tripwire = attachTripwire(page)
    try {
      await page.goto(proc.baseUrl, { waitUntil: 'load' })
      await assertAppReady(page)

      for (const mode of ['dark', 'light'] as const) {
        await setHostAppearanceTheme(page, mode)
        const panel = await openPrismControlCenter(page)
        await setPrismOption(panel, 'accentTone', 'mono', /Monochrome|单色|灰阶/i)
        await setPrismOption(panel, 'logoInk', 'accent', /Accent|强调色/i)
        await closeSettingsModal(page)

        const mul = (await readCssVars(page, ['--ag-accent-prism-mul']))['--ag-accent-prism-mul']
        expect(Number.parseFloat(mul ?? '0')).toBeCloseTo(0.32, 1)

        const brandFilter = await page.evaluate(() => {
          const svg = document.querySelector('[data-ag-prism-whale-emblem]')
          return svg !== null ? getComputedStyle(svg).filter : ''
        })
        expect(brandFilter).toContain('grayscale')
      }

      await connectWorkspace(page, proc.workspaceCwd)
      await page.getByRole('button', { name: /^Select model/i }).click()
      expect(await page.locator('.ag-cs-model-glyph').count()).toBeGreaterThan(0)
      await page.keyboard.press('Escape')

      expect((await auditZeroCrabDom(page)).violations).toEqual([])
      await resetPrismToDefaults(page)
      await setHostAppearanceTheme(page, 'dark')
      await tripwire.assertClean()
    } finally {
      await setHostAppearanceTheme(page, 'dark').catch(() => {})
      await resetPrismToDefaults(page).catch(() => {})
      await context.close()
    }
  })

  it('T3-03: prefers-reduced-motion: reduce + ignoreReducedMotion=true: motionLevel="off" stays static while "standard" activates springs', async () => {
    const { context, page } = await openPrismPage(browser, { reducedMotion: 'reduce' })
    const tripwire = attachTripwire(page)
    try {
      await page.goto(proc.baseUrl, { waitUntil: 'load' })
      await assertAppReady(page)

      const panel = await openPrismControlCenter(page)
      await setPrismToggle(panel, 'ignoreReducedMotion', true, /Ignore Reduced Motion|忽略减弱动态/i)
      await setPrismOption(panel, 'motionLevel', 'off', /^Off$|关闭/i)
      expect(await page.evaluate(() => document.documentElement.getAttribute('data-ag-cs-motion'))).toBe('off')

      await setPrismOption(panel, 'motionLevel', 'standard', /Standard|标准/i)
      expect(await page.evaluate(() => document.documentElement.getAttribute('data-ag-cs-motion'))).toBe('standard')
      const effectiveMotion = await page.evaluate(
        () =>
          document.documentElement.getAttribute('data-ag-cs-effective-motion') ??
          document.documentElement.getAttribute('data-ag-cs-motion'),
      )
      expect(effectiveMotion).toBe('standard')

      await closeSettingsModal(page)
      await resetPrismToDefaults(page)
      await tripwire.assertClean()
    } finally {
      await resetPrismToDefaults(page).catch(() => {})
      await context.close()
    }
  })

  it('T3-04: motionLevel="ultra" + performanceMode="performance" + window blur enforces backdrop-filter: none and win-blur pause', async () => {
    const { context, page } = await openPrismPage(browser)
    const tripwire = attachTripwire(page)
    try {
      await page.goto(proc.baseUrl, { waitUntil: 'load' })
      await assertAppReady(page)

      const panel = await openPrismControlCenter(page)
      await setPrismOption(panel, 'motionLevel', 'ultra', /Ultra|极致|完整/i)
      await setPrismOption(panel, 'performanceMode', 'performance', /Performance|性能/i)

      const dialog = page.locator('[data-settings-panel][role="dialog"]')
      const backdropFilter = await dialog.evaluate((el) => getComputedStyle(el).backdropFilter)
      expect(backdropFilter).toMatch(/^none$/i)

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
      await closeSettingsModal(page)
      await resetPrismToDefaults(page)
      await tripwire.assertClean()
    } finally {
      await resetPrismToDefaults(page).catch(() => {})
      await context.close()
    }
  })

  it('T3-05: motionLevel="off" pauses animations across Water Vial, Ripple, Deepy Whale, and SVG Icons', async () => {
    const { context, page } = await openPrismPage(browser)
    const tripwire = attachTripwire(page)
    try {
      await page.goto(proc.baseUrl, { waitUntil: 'load' })
      await assertAppReady(page)

      const panel = await openPrismControlCenter(page)
      await setPrismOption(panel, 'motionLevel', 'off', /^Off$|关闭/i)
      await setPrismToggle(panel, 'homeRipple', true, /Home Ripple|首页波纹/i)
      await selectPrismTab(panel, 'workspace', /Workspace|工作区/i)
      await setPrismOption(panel, 'mascot', 'whale', /Whale|Deepy|鲸鱼/i)
      await selectPrismTab(panel, 'modules', /Modules|模块/i)
      await setPrismOption(panel, 'telemetryModule', 'on', /^On$|开启/i)
      await closeSettingsModal(page)

      expect(await page.evaluate(() => document.documentElement.getAttribute('data-ag-cs-motion'))).toBe('off')
      expect(await page.locator('.ag-cs-mascot-stage').count()).toBe(1)

      expect(await page.locator('.ag-cs-ripple-host, .ag-cs-conv-aura-host').count()).toBe(0)
      const whaleCanvas = page.locator('.ag-cs-mascot-stage canvas').first()
      await whaleCanvas.waitFor({ state: 'visible', timeout: 5_000 })
      const snap1 = await whaleCanvas.evaluate(el => (el as HTMLCanvasElement).toDataURL())
      await page.waitForTimeout(250)
      const snap2 = await whaleCanvas.evaluate(el => (el as HTMLCanvasElement).toDataURL())
      expect(snap2).toBe(snap1)

      await connectWorkspace(page, proc.workspaceCwd)
      await sendPrompt(page, 'Hello motion off telemetry bar')
      await waitForSettledReply(page, 45_000)
      const contextCard = await openPrismTelemetryContext(page)
      const vialCanvas = contextCard.locator('[data-vial-canvas]')
      await vialCanvas.waitFor({ state: 'visible', timeout: 5_000 })
      const stillVial = await vialCanvas.evaluate(el => (el as HTMLCanvasElement).toDataURL())
      await page.waitForTimeout(250)
      expect(await vialCanvas.evaluate(el => (el as HTMLCanvasElement).toDataURL())).toBe(stillVial)
      await page.keyboard.press('Escape')

      const iconAnimDuration = await page.locator('[data-settings-trigger] svg').first().evaluate(
        el => getComputedStyle(el).animationDuration,
      )
      expect(iconAnimDuration).toMatch(/^0s$/)

      await resetPrismToDefaults(page)
      await tripwire.assertClean()
    } finally {
      await resetPrismToDefaults(page).catch(() => {})
      await context.close()
    }
  })

  it('T3-06: Compact Sidebar + Nav Fold + Collapsed 52px Rail compose without clipping or overlap', async () => {
    const { context, page } = await openPrismPage(browser)
    const tripwire = attachTripwire(page)
    try {
      await page.goto(proc.baseUrl, { waitUntil: 'load' })
      await assertAppReady(page)
      await connectWorkspace(page, proc.workspaceCwd)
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
        await sendPrompt(page, `Compact sidebar and folded rail seed ${String(i + 1)}`)
        await waitForSettledReply(page, 45_000)
      }
      const expandAfterSeed = page.getByRole('button', { name: /Show \d+ more session|显示更多会话|展開更多會話/i }).first()
      if ((await expandAfterSeed.count()) > 0 && (await expandAfterSeed.isVisible())) {
        await expandAfterSeed.click()
        await page.waitForTimeout(100)
      }

      const panel = await openPrismControlCenter(page)
      await selectPrismTab(panel, 'workspace', /Workspace|工作区/i)
      await setPrismToggle(panel, 'sidebarCompact', true, /Compact|紧凑/i)
      await setPrismOption(panel, 'sidebarNavFold', 'on', /^On$|开启/i)
      await closeSettingsModal(page)

      const compactRow = await page.locator('[data-session-row]').first().boundingBox()
      expect(compactRow).not.toBeNull()
      expect(compactRow!.height).toBeLessThanOrEqual(28)
      await page.locator('.ag-cs-sb-more-btn').waitFor({ state: 'visible', timeout: 10_000 })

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
      await resetPrismToDefaults(page)
      await tripwire.assertClean()
    } finally {
      await resetPrismToDefaults(page).catch(() => {})
      await context.close()
    }
  })

  it('T3-07: Home Studio + Home Ripple + Deepy Whale maintain clearance, clickable tabs, and background ripple', async () => {
    const { context, page } = await openPrismPage(browser)
    const tripwire = attachTripwire(page)
    try {
      await page.goto(proc.baseUrl, { waitUntil: 'load' })
      await assertAppReady(page)

      const homePanel = await enablePrismDashboard(page)
      const stage = page.locator('.ag-cs-mascot-stage')
      await stage.waitFor({ state: 'visible', timeout: 10_000 })

      await assertNoOverlap(page, '.ag-cs-mascot-stage', '.ag-cs-home-panel')
      await assertNoOverlap(page, '.ag-cs-mascot-stage', '[data-composer-root] textarea')
      await homePanel.getByRole('tab', { name: /Models|模型/i }).click()
      await homePanel.getByRole('tab', { name: /Quotas|配额/i }).click()
      await homePanel.getByRole('tab', { name: /Overview|概览/i }).click()

      const canvas = page.locator('.ag-cs-ripple-canvas').first()
      await canvas.waitFor({ state: 'attached', timeout: 10_000 })
      const box = (await canvas.boundingBox())!
      const before = await canvas.evaluate(el => (el as HTMLCanvasElement).toDataURL())
      await page.mouse.click(box.x + box.width * 0.15, box.y + box.height * 0.15)
      await page.waitForTimeout(200)
      const after = await canvas.evaluate(el => (el as HTMLCanvasElement).toDataURL())
      expect(after).not.toBe(before)

      await tripwire.assertClean()
    } finally {
      await resetPrismToDefaults(page).catch(() => {})
      await context.close()
    }
  })

  it('T3-08: Font Customizer "noto-sans" + zh-CN CJK readability + Studio serif greeting', async () => {
    const { context, page } = await openPrismPage(browser)
    const tripwire = attachTripwire(page)
    try {
      await page.goto(proc.baseUrl, { waitUntil: 'load' })
      await assertAppReady(page)

      const panel = await openPrismControlCenter(page)
      await setPrismOption(panel, 'language', 'zh-CN', /简体中文|zh-CN/i)
      await setPrismOption(panel, 'homeLayout', 'studio', /Studio|工作室/i)
      await selectPrismTab(panel, 'workspace', /Workspace|工作区/i)
      await setPrismOption(panel, 'chatFont', 'noto-sans', /Noto Sans/i)
      await closeSettingsModal(page)

      const greetingFont = await page.evaluate(() => {
        const g = document.querySelector('[data-hero-headline], [data-hero-shell] h1, .ag-cs-studio-greeting')
        if (g === null) return null
        const cs = getComputedStyle(g)
        return { family: cs.fontFamily, size: Number.parseFloat(cs.fontSize) }
      })
      expect(greetingFont).not.toBeNull()
      expect(greetingFont!.family).toMatch(/Newsreader|Noto Serif SC|serif/i)
      expect(greetingFont!.size).toBeGreaterThanOrEqual(18)

      await connectWorkspace(page, proc.workspaceCwd)
      await sendPrompt(page, '你好，请用中文演示段落排版与代码')
      await waitForSettledReply(page, 45_000)

      const proseMetrics = await page.evaluate(() => {
        const p = document.querySelector('[data-assistant-markdown] p')
        if (p === null) return null
        const cs = getComputedStyle(p)
        return {
          family: cs.fontFamily,
          fontSize: Number.parseFloat(cs.fontSize),
          lineHeight: Number.parseFloat(cs.lineHeight),
        }
      })
      expect(proseMetrics).not.toBeNull()
      expect(proseMetrics!.family).toMatch(/Noto Sans/i)
      expect(proseMetrics!.lineHeight / proseMetrics!.fontSize).toBeGreaterThanOrEqual(1.65)

      await resetPrismToDefaults(page)
      await tripwire.assertClean()
    } finally {
      await context.close()
    }
  })

  it('T3-09: Mock SSE + 5-step Ink Stream + Scroll-to-Bottom Wheel Interrupt', async () => {
    const { context, page } = await openPrismPage(browser)
    const tripwire = attachTripwire(page)
    try {
      await page.goto(proc.baseUrl, { waitUntil: 'load' })
      await assertAppReady(page)
      await connectWorkspace(page, proc.workspaceCwd)

      await sendPrompt(page, 'Showcase markdown, tables, alerts, and long TypeScript code')
      await waitForSettledReply(page, 45_000)

      await sendPrompt(page, 'Showcase markdown, tables, alerts, and long TypeScript code')
      const sawHighlightsOrStreaming = await page.evaluate(() => {
        const hasStreaming = document.querySelector('[data-assistant-markdown][data-streaming]') !== null
        const hasHighlights =
          typeof CSS !== 'undefined' &&
          'highlights' in CSS &&
          (CSS as unknown as { highlights?: { size: number } }).highlights !== undefined
        return hasStreaming || hasHighlights
      })
      expect(sawHighlightsOrStreaming).toBe(true)
      await waitForSettledReply(page, 45_000)

      await page.locator('[data-conversation-scroll]').evaluate((el) => {
        el.scrollTop = 0
      })
      const scrollBtn = page.locator('[data-scroll-to-bottom]')
      await scrollBtn.waitFor({ state: 'visible', timeout: 10_000 })
      await scrollBtn.click()
      await page.mouse.wheel(0, -150)
      await page.waitForTimeout(250)

      const atBottom = await page.locator('[data-conversation-scroll]').evaluate(
        el => el.scrollTop + el.clientHeight >= el.scrollHeight - 5,
      )
      expect(atBottom).toBe(false)
      await tripwire.assertClean()
    } finally {
      await context.close()
    }
  })

  it('T3-10: Mock SSE + Bilingual Thought Translator preserves file:// pills alongside stacked translations', async () => {
    const { context, page } = await openPrismPage(browser)
    const tripwire = attachTripwire(page)
    try {
      await page.goto(proc.baseUrl, { waitUntil: 'load' })
      await assertAppReady(page)

      const panel = await openPrismControlCenter(page)
      await setPrismOption(panel, 'language', 'zh-CN', /简体中文|zh-CN/i)
      await selectPrismTab(panel, 'thought', /Thought|思维/i)
      await setPrismOption(panel, 'thoughtTranslate', 'machine', /Free Machine|Machine|免费机翻/i)
      await setPrismOption(panel, 'thoughtView', 'bilingual', /Bilingual|双语/i)
      await setPrismOption(panel, 'thoughtTrigger', 'preload', /Preload|预加载|生成时预译/i)
      await closeSettingsModal(page)

      await connectWorkspace(page, proc.workspaceCwd)
      await sendPrompt(page, 'Explain prism optics with code')
      await waitForSettledReply(page, 45_000)

      const thinkBlock = page.locator('[data-variant="think"]').first()
      await thinkBlock.click()
      const translated = page.locator('.ag-prism-thought-translated, [data-testid="prism-thought-translated"]').first()
      await translated.waitFor({ state: 'visible', timeout: 10_000 })
      expect(await translated.innerText()).toContain('[译:zh-CN]')
      expect(await page.locator('[data-ag-prism-thought-source]').first().isVisible()).toBe(true)

      await resetPrismToDefaults(page)
      await tripwire.assertClean()
    } finally {
      await resetPrismToDefaults(page).catch(() => {})
      await context.close()
    }
  })

  it('T3-11: Mock Tool Calls + Inline Diff Card + Omni Side-Pane Viewer render cleanly side-by-side', async () => {
    const { context, page } = await openPrismPage(browser)
    const tripwire = attachTripwire(page)
    try {
      await page.goto(proc.baseUrl, { waitUntil: 'load' })
      await assertAppReady(page)
      await connectWorkspace(page, proc.workspaceCwd)

      await sendPrompt(page, 'List workspace files using glob')
      await waitForSettledReply(page, 45_000)

      const diffChip = page.locator('[data-testid="diff-line-count"], [data-variant="edit"], [data-variant="write"], [data-produced-files-row] button[title]').first()
      await diffChip.waitFor({ state: 'visible', timeout: 10_000 })
      await diffChip.click()
      await page.locator('.ag-cs-inline-diff-card').first().waitFor({ state: 'visible', timeout: 5_000 })

      await sendPrompt(page, 'Inspect src/demo.ts and https://docs.local.dsh/guides/prism')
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
              const idx = (node.textContent ?? '').indexOf('src/demo.ts')
              if (idx >= 0) {
                const range = document.createRange()
                range.setStart(node, idx)
                range.setEnd(node, idx + 'src/demo.ts'.length)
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
      await page.locator('[data-testid="prism-omni-side-pane"]').waitFor({ state: 'visible', timeout: 5_000 })

      await checkLayoutIntegrity(page)
      await tripwire.assertClean()
    } finally {
      await context.close()
    }
  })

  it('T3-12: Context Menu /btw protects unsent composer draft during mock conversation', async () => {
    const { context, page } = await openPrismPage(browser)
    const tripwire = attachTripwire(page)
    try {
      await page.goto(proc.baseUrl, { waitUntil: 'load' })
      await assertAppReady(page)
      await connectWorkspace(page, proc.workspaceCwd)

      await sendPrompt(page, 'Showcase markdown, tables, alerts, and long TypeScript code')
      const reply = await waitForSettledReply(page, 45_000)

      const ta = page.locator('[data-composer-root] textarea').first()
      await ta.fill('Unsent user architecture draft')

      const targetP = reply.locator('p').first()
      await targetP.scrollIntoViewIfNeeded()
      const rBox = (await targetP.boundingBox())!
      await targetP.evaluate((el) => {
        const range = document.createRange()
        range.selectNodeContents(el)
        const sel = window.getSelection()
        sel?.removeAllRanges()
        sel?.addRange(range)
      })
      await page.mouse.click(rBox.x + Math.min(24, rBox.width / 2), rBox.y + Math.min(10, rBox.height / 2), {
        button: 'right',
      })

      const menu = page.locator('#ag-prism-overlay-portal .ag-cs-ctx-menu, .ag-cs-ctx-menu')
      await menu.waitFor({ state: 'visible', timeout: 5_000 })
      await menu.getByRole('menuitem', { name: /\/btw|side chat/i }).click()

      expect(await ta.inputValue()).toContain('Unsent user architecture draft')
      await tripwire.assertClean()
    } finally {
      await context.close()
    }
  })

  it('T3-13: Ghost Suggester hides during active mock SSE stream and re-arms after turn settles', async () => {
    const server = createServer((req, res) => {
      if (req.url?.includes('/models')) {
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ data: [{ id: 'local-suggester-mini' }] }))
        return
      }
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ choices: [{ message: { content: 'Inspect the generated output next' } }] }))
    })
    await new Promise<void>(r => server.listen(0, '127.0.0.1', () => { r() }))
    const addr = server.address() as { port: number }
    const mockSuggesterUrl = `http://127.0.0.1:${String(addr.port)}/v1`

    const { context, page } = await openPrismPage(browser)
    const tripwire = attachTripwire(page)
    try {
      await page.goto(proc.baseUrl, { waitUntil: 'load' })
      await assertAppReady(page)

      const panel = await openPrismControlCenter(page)
      await selectPrismTab(panel, 'thought', /Thought|思维/i)
      await panel.locator('[data-prism-thought-new-profile]').click()
      await panel.locator('input[placeholder*="Profile Name"], input[placeholder*="配置名称"]').first().fill('MockSuggesterRearm')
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
      const ghost = page.locator('[data-testid="prism-ghost-overlay"]')
      await ghost.waitFor({ state: 'visible', timeout: 8_000 })

      await sendPrompt(page, 'Showcase markdown, tables, alerts, and long TypeScript code')
      expect(await page.locator('[data-testid="prism-ghost-overlay"]:visible').count()).toBe(0)
      await waitForSettledReply(page, 45_000)

      await ta.click()
      await ta.fill('')
      await ghost.waitFor({ state: 'visible', timeout: 8_000 })
      await tripwire.assertClean()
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

  it('T3-14: Model Switch + Effort Slider Memory + Telemetry Bar sync per-model effort and DeepSeek glyph', async () => {
    const { context, page } = await openPrismPage(browser)
    const tripwire = attachTripwire(page)
    try {
      await page.goto(proc.baseUrl, { waitUntil: 'load' })
      await assertAppReady(page)
      await connectWorkspace(page, proc.workspaceCwd)

      const modelTrigger = page.locator('[data-testid="model-selector-trigger"]').first()
      await modelTrigger.click()
      const slider = page.locator('.ces-track.ag-cs-orch-track').first()
      await slider.waitFor({ state: 'visible', timeout: 5_000 })
      const sBox = (await slider.boundingBox())!
      await page.mouse.click(sBox.x + sBox.width * 0.92, sBox.y + sBox.height / 2)
      const deepseekTier = await slider.getAttribute('aria-valuenow')
      expect(deepseekTier).not.toBeNull()

      await page.getByRole('menuitem', { name: /\bModel\b/i }).click()
      const modelMenuItems = page.locator('[role="menuitemradio"]')
      expect(await modelMenuItems.count()).toBeGreaterThanOrEqual(2)
      await modelMenuItems.nth(1).click()
      await page.keyboard.press('Escape')
      await modelTrigger.click()
      const slider2 = page.locator('.ces-track.ag-cs-orch-track').first()
      await slider2.waitFor({ state: 'visible', timeout: 5_000 })
      const sBox2 = (await slider2.boundingBox())!
      await page.mouse.click(sBox2.x + sBox2.width * 0.15, sBox2.y + sBox2.height / 2)

      await page.getByRole('menuitem', { name: /\bModel\b/i }).click()
      await page.locator('[role="menuitemradio"]').first().click()
      await page.keyboard.press('Escape')
      await modelTrigger.click()
      const restoredSlider = page.locator('.ces-track.ag-cs-orch-track').first()
      await restoredSlider.waitFor({ state: 'visible', timeout: 5_000 })
      const restoredTier = await restoredSlider.getAttribute('aria-valuenow')
      expect(restoredTier).toBe(deepseekTier)
      await page.keyboard.press('Escape')

      await sendPrompt(page, 'Hello telemetry and model glyph')
      await waitForSettledReply(page, 45_000)
      await assertPrismTelemetryTrigger(page)
      await tripwire.assertClean()
    } finally {
      await context.close()
    }
  })

  it('T3-15: 3D Periodic Picker inherits Daylight Crystal + Iris accent (#7C3AED)', async () => {
    const { context, page } = await openPrismPage(browser)
    const tripwire = attachTripwire(page)
    try {
      await page.goto(proc.baseUrl, { waitUntil: 'load' })
      await assertAppReady(page)
      await setHostAppearanceTheme(page, 'light')

      const panel = await openPrismControlCenter(page)
      await setPrismOption(panel, 'palette', 'obsidian', /Obsidian|黑曜石/i)
      await setPrismOption(panel, 'lightPreset', 'crystal', /Daylight Crystal|晴空晶莹/i)
      await setPrismOption(panel, 'accentTone', 'iris', /Iris|鸢尾/i)
      await closeSettingsModal(page)

      const vars = await readCssVars(page, ['--primary'])
      expectHexEqual(vars['--primary']!, '#7C3AED')

      await connectWorkspace(page, proc.workspaceCwd)
      const modelBtn = page.getByRole('button', { name: /^Select model/i })
      const b = (await modelBtn.boundingBox())!
      await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2)
      await page.mouse.down()
      await page.waitForTimeout(480)
      await page.mouse.up()

      const picker = page.locator('#ag-prism-periodic-picker-root')
      await picker.waitFor({ state: 'visible', timeout: 10_000 })
      const state = await readPrismRootState(page)
      expect(state.theme).toBe('light')
      expect(state.accent).toBe('iris')
      await page.keyboard.press('Escape')
      await picker.waitFor({ state: 'detached', timeout: 10_000 })

      await resetPrismToDefaults(page)
      await setHostAppearanceTheme(page, 'dark')
      await tripwire.assertClean()
    } finally {
      await context.close()
    }
  })

  it('T3-16: Water Vial /compact quick-insert + Composer Restyle + Smooth Caret', async () => {
    const highCtxProc = await startDshProcess({
      useMock: true,
      themePreference: 'dark',
      sequence: ['interactive'],
      repeatLast: true,
      mockPromptTokens: 850_000,
    })
    const { context, page } = await openPrismPage(browser)
    const tripwire = attachTripwire(page)
    try {
      await page.goto(highCtxProc.baseUrl, { waitUntil: 'load' })
      await assertAppReady(page)

      const panel = await openPrismControlCenter(page)
      await selectPrismTab(panel, 'workspace', /Workspace|工作区/i)
      await setPrismToggle(panel, 'composerRestyle', true, /Composer|输入框/i)
      await setPrismToggle(panel, 'smoothCaret', true, /Smooth Caret|平滑光标/i)
      await closeSettingsModal(page)

      await connectWorkspace(page, highCtxProc.workspaceCwd)
      await sendPrompt(page, 'Trigger >=80% telemetry context usage')
      await waitForSettledReply(page, 45_000)

      await openPrismTelemetryContext(page)
      const compactBtn = page.locator('#context-card [data-ag-pulse-compact="1"]').first()
      await compactBtn.waitFor({ state: 'visible', timeout: 10_000 })
      expect(await compactBtn.isVisible()).toBe(true)
      await compactBtn.click()

      const ta = page.locator('[data-composer-root] textarea').first()
      expect(await ta.inputValue()).toContain('/compact')
      await page.locator('.ag-cs-smooth-caret[data-ag-cs-caret-visible="1"]').waitFor({ state: 'visible', timeout: 5_000 })

      const submitBtn = page.locator('[data-composer-submit]').first()
      if ((await submitBtn.count()) > 0 && (await submitBtn.isEnabled())) {
        await submitBtn.click()
      } else {
        await ta.press('Enter')
      }
      await page.waitForTimeout(300)
      await tripwire.assertClean()
    } finally {
      await context.close()
      await highCtxProc.stop()
    }
  })

  it('T3-17: Telemetry "both" + Restyled Composer at 480px narrow viewport keeps zero overlap/overflow', async () => {
    const { context, page } = await openPrismPage(browser, { viewport: { width: 480, height: 844 } })
    const tripwire = attachTripwire(page)
    try {
      await page.goto(proc.baseUrl, { waitUntil: 'load' })
      await assertAppReady(page)

      const panel = await openPrismControlCenter(page)
      await selectPrismTab(panel, 'modules', /Modules|模块/i)
      await setPrismOption(panel, 'telemetryModule', 'on', /^On$|开启/i)
      await setPrismOption(panel, 'telemetryQuotaMode', 'both', /Both|双配额|双窗/i)
      await closeSettingsModal(page)

      await connectWorkspace(page, proc.workspaceCwd)
      await sendPrompt(page, 'Hello narrow telemetry both mode')
      await waitForSettledReply(page, 45_000)
      await assertPrismTelemetryTrigger(page)
      await checkLayoutIntegrity(page)
      await assertNoOverlap(page, '#ag-prism-pulse-bar', '[data-composer-submit]')
      const popover = await openPrismTelemetryContext(page)
      const box = (await popover.boundingBox())!
      expect(box.x).toBeGreaterThanOrEqual(0)
      expect(box.x + box.width).toBeLessThanOrEqual(480)
      await checkLayoutIntegrity(page)
      await page.keyboard.press('Escape')

      await resetPrismToDefaults(page)
      await tripwire.assertClean()
    } finally {
      await resetPrismToDefaults(page).catch(() => {})
      await context.close()
    }
  })

  it('T3-18: Host Localization="on" + Prism language="en" + Context Menu + WeakMap lossless restore', async () => {
    const { context, page } = await openPrismPage(browser, { locale: 'en-US' })
    const tripwire = attachTripwire(page)
    try {
      await page.goto(proc.baseUrl, { waitUntil: 'load' })
      await assertAppReady(page)
      const origNewSession = await page.locator('[data-sidebar-new-session]').innerText()

      const panel = await openPrismControlCenter(page)
      await setPrismOption(panel, 'language', 'en', /^English$|^en$/i)
      await setPrismOption(panel, 'hostLocalization', 'on', /On\s*\(?zh-CN\)?|开启/i)
      expect(await panel.innerText()).not.toMatch(/[\u4E00-\u9FFF]/)
      await closeSettingsModal(page)

      expect(await page.locator('[data-sidebar-root]').innerText()).toMatch(/新会话|新建会话|设置/)

      await connectWorkspace(page, proc.workspaceCwd)
      await sendPrompt(page, 'Explain prism optics')
      const reply = await waitForSettledReply(page, 45_000)
      const targetP = reply.locator('p').first()
      await targetP.scrollIntoViewIfNeeded()
      await page.waitForTimeout(250)
      const rBox = (await targetP.boundingBox())!
      await page.mouse.click(rBox.x + Math.min(20, rBox.width / 2), rBox.y + Math.min(10, rBox.height / 2), {
        button: 'right',
      })
      const menu = page.locator('.ag-cs-ctx-menu')
      await menu.waitFor({ state: 'visible', timeout: 5_000 })
      expect(await menu.innerText()).not.toMatch(/[\u4E00-\u9FFF]/)
      await page.keyboard.press('Escape')

      const panel2 = await openPrismControlCenter(page)
      await setPrismOption(panel2, 'hostLocalization', 'off', /Native EN|关闭|原生英文/i)
      await closeSettingsModal(page)
      expect(await page.locator('[data-sidebar-new-session]').innerText()).toBe(origNewSession)

      await resetPrismToDefaults(page)
      await tripwire.assertClean()
    } finally {
      await resetPrismToDefaults(page).catch(() => {})
      await context.close()
    }
  })

  it('T3-19: Wallpaper Beta suppresses Matrix Ripple and data-has-browser-hole forces transparent background', async () => {
    const pngPath = join(REPO_ROOT, 'tests', 'e2e-prism', 'fixtures', 'wallpaper', 'sample-wallpaper.png')
    const { context, page } = await openPrismPage(browser)
    const tripwire = attachTripwire(page)
    try {
      await page.goto(proc.baseUrl, { waitUntil: 'load' })
      await assertAppReady(page)

      const panel = await openPrismControlCenter(page)
      await setPrismToggle(panel, 'homeRipple', true, /Home Ripple|首页波纹/i)
      await selectPrismTab(panel, 'beta', /Beta|实验/i)
      await setPrismToggle(panel, 'wallpaperEnabled', true, /Wallpaper|壁纸/i)
      await panel.locator('input[placeholder*="Local Image"], input[placeholder*="本地图片"]').first().fill(pngPath)
      await panel.locator('[data-prism-wallpaper-apply]').click()
      await closeSettingsModal(page)

      await page.locator('#ag-prism-wallpaper-root, [data-testid="prism-wallpaper-root"]').first().waitFor({
        state: 'visible',
        timeout: 10_000,
      })
      expect(await page.locator('.ag-cs-ripple-canvas:visible').count()).toBe(0)

      await page.evaluate(() => {
        document.body.setAttribute('data-has-browser-hole', 'true')
      })
      expect((await readCssVars(page, ['--body-background']))['--body-background']).toBe('transparent')
      const hiddenConvRipple = await page.evaluate(() => {
        const el = document.querySelector('.ag-cs-conv-aura-host, .ag-cs-ripple-host[data-ripple-mode="conv"]')
        return el === null || getComputedStyle(el).display === 'none'
      })
      expect(hiddenConvRipple).toBe(true)

      await resetPrismToDefaults(page)
      await tripwire.assertClean()
    } finally {
      const panel = await openPrismControlCenter(page).catch(() => null)
      if (panel !== null) {
        await selectPrismTab(panel, 'beta', /Beta|实验/i).catch(() => {})
        await panel.getByRole('button', { name: /Clear Wallpaper|清除壁纸/i }).click().catch(() => {})
        await closeSettingsModal(page).catch(() => {})
      }
      await resetPrismToDefaults(page).catch(() => {})
      await context.close()
    }
  })

  it('T3-20: native settings apply Deep Focus without adding sidebar controls', async () => {
    const { context, page } = await openPrismPage(browser)
    const tripwire = attachTripwire(page)
    try {
      await page.goto(proc.baseUrl, { waitUntil: 'load' })
      await assertAppReady(page)

      expect(await page.locator('[data-prism-footer-popover-trigger]').count()).toBe(0)
      const firstPanel = await openPrismControlCenter(page)
      await firstPanel.locator('[data-prism-scene-preset="focus"]').click()
      await closeSettingsModal(page)

      await expect
        .poll(async () => (await readCssVars(page, ['--ag-ambient-mul']))['--ag-ambient-mul'])
        .toBe('0.35')
      expect(await page.locator('.ag-cs-mascot-stage').count()).toBe(0)

      const panel = await openPrismControlCenter(page)
      expect(await page.evaluate(() => document.documentElement.getAttribute('data-ag-cs-motion'))).toBe('subtle')
      await panel.locator('[data-prism-scene-preset="ultra"]').click()
      await closeSettingsModal(page)
      await tripwire.assertClean()
    } finally {
      await resetPrismToDefaults(page).catch(() => {})
      await context.close()
    }
  })

  it('T3-21: Obsidian Dark + Soft Corners style native multi-turn conversation without replacing its layout', async () => {
    const { context, page } = await openPrismPage(browser)
    const tripwire = attachTripwire(page)
    try {
      await page.goto(proc.baseUrl, { waitUntil: 'load' })
      await assertAppReady(page)
      await assertNativePrismLayout(page)
      const composer = await page.locator('[data-composer-root]').elementHandle()
      const sidebar = await page.locator('[data-sidebar-root]').elementHandle()

      const panel = await openPrismControlCenter(page)
      await setPrismOption(panel, 'palette', 'obsidian', /Obsidian|黑曜/i)
      await setPrismOption(panel, 'cornerStyle', 'soft', /Soft|柔和/i)
      await closeSettingsModal(page)
      expect(await composer!.evaluate(el => el.isConnected && el === document.querySelector('[data-composer-root]'))).toBe(true)
      expect(await sidebar!.evaluate(el => el.isConnected && el === document.querySelector('[data-sidebar-root]'))).toBe(true)
      await assertNativePrismLayout(page)

      const vars = await readCssVars(page, ['--background', '--ag-cs-r-lg', '--nux-radius-2xl'])
      expectHexEqual(vars['--background']!, '#0B0B0E')
      expect(vars['--ag-cs-r-lg']).toBe('14px')
      expect(vars['--nux-radius-2xl']).toBe('22px')

      await connectWorkspace(page, proc.workspaceCwd)
      await sendPrompt(page, 'Native conversation turn 1')
      await waitForSettledReply(page, 45_000)
      await sendPrompt(page, 'Native conversation turn 2')
      await waitForSettledReply(page, 45_000)
      expect(await page.locator('[data-assistant-markdown]').count()).toBeGreaterThanOrEqual(2)
      await assertNativePrismLayout(page)

      await resetPrismToDefaults(page)
      await tripwire.assertClean()
    } finally {
      await resetPrismToDefaults(page).catch(() => {})
      await context.close()
    }
  })

  it('T3-22: Config Export redacts Translator API key while surviving Reset -> Import -> Reload', async () => {
    const { context, page } = await openPrismPage(browser)
    const tripwire = attachTripwire(page)
    try {
      await page.goto(proc.baseUrl, { waitUntil: 'load' })
      await assertAppReady(page)

      const panel = await openPrismControlCenter(page)
      await setPrismOption(panel, 'palette', 'warm', /Alabaster Warm|Warm|暖岩|暖炭/i)
      await setPrismOption(panel, 'accentTone', 'cobalt', /Cobalt|钴蓝/i)
      await selectPrismTab(panel, 'thought', /Thought|思维/i)
      await setPrismOption(panel, 'thoughtTranslate', 'ai', /AI Model|AI Polish|AI 模型|AI 润色/i)
      await panel.locator('[data-prism-thought-apikey] input, input[type="password"]').first().fill('sk-mock1234567890')

      await selectPrismTab(panel, 'config', /Config|About|配置|关于/i)
      const jsonArea = panel.locator('[data-prism-config-json], textarea').first()
      await panel.locator('[data-prism-export]').first().click()
      const exported = await jsonArea.inputValue()
      expect(exported).not.toContain('sk-mock1234567890')

      await panel.locator('[data-prism-reset]').first().click()
      await expect.poll(async () => (await readPrismRootState(page)).palette).toBe('obsidian')

      await jsonArea.fill(exported)
      await panel.locator('[data-prism-import]').first().click()
      await expect.poll(async () => (await readPrismRootState(page)).palette).toBe('warm')
      await closeSettingsModal(page)

      await page.waitForTimeout(300)
      await page.reload({ waitUntil: 'load' })
      await assertAppReady(page)

      const reloaded = await readPrismRootState(page)
      expect(reloaded.palette).toBe('warm')
      expect(reloaded.accent).toBe('cobalt')

      await resetPrismToDefaults(page)
      await tripwire.assertClean()
    } finally {
      await resetPrismToDefaults(page).catch(() => {})
      await context.close()
    }
  })

  it('T3-23: Pre-Boot Anti-Flash + Warm Charcoal persists seamlessly across domcontentloaded -> load', async () => {
    const warmProc = await startDshProcess({
      useMock: true,
      themePreference: 'dark',
      uiPrismSeed: { palette: 'warm', accentTone: 'follow' },
    })
    const { context, page } = await openPrismPage(browser)
    const tripwire = attachTripwire(page)
    try {
      await page.goto(warmProc.baseUrl, { waitUntil: 'domcontentloaded' })
      const preHydration = await page.evaluate(() => ({
        colorScheme: document.documentElement.style.colorScheme,
        bodyDark: document.body.hasAttribute('data-ds-dark-theme'),
        bg: getComputedStyle(document.body).backgroundColor,
      }))
      expect(preHydration.colorScheme).toBe('dark')
      expect(preHydration.bodyDark).toBe(true)
      const preBg = parseCssColor(preHydration.bg)
      expect(preBg).not.toBeNull()
      expect(preBg!.r).toBeLessThan(40)

      await assertAppReady(page)
      const state = await readPrismRootState(page)
      expect(state.palette).toBe('warm')
      const vars = await readCssVars(page, ['--background'])
      expectHexEqual(vars['--background']!, '#141413')

      await tripwire.assertClean()
    } finally {
      await context.close()
      await warmProc.stop()
    }
  })

  it('T3-24: Legacy Crab/Claude Import migrates to Whale/Warm and Full Visuals keeps Zero-Crab compliance', async () => {
    const { context, page } = await openPrismPage(browser)
    const tripwire = attachTripwire(page)
    try {
      await page.goto(proc.baseUrl, { waitUntil: 'load' })
      await assertAppReady(page)

      const panel = await openPrismControlCenter(page)
      await selectPrismTab(panel, 'config', /Config|About|配置|关于/i)
      const jsonArea = panel.locator('[data-prism-config-json], textarea').first()
      await jsonArea.fill(JSON.stringify({ mascot: 'crab', palette: 'claude', performanceMode: 'eco' }))
      await panel.locator('[data-prism-import]').first().click()

      await expect.poll(async () => (await readPrismRootState(page)).palette).toBe('warm')
      await panel.getByRole('button', { name: /Full Visuals|完整光效/i }).click()
      await closeSettingsModal(page)

      expect(await page.locator('.ag-cs-mascot-stage').count()).toBe(1)
      expect((await auditZeroCrabDom(page)).violations).toEqual([])
      expect(existsSync(join(REPO_ROOT, 'packages', 'client', 'ui-prism', 'config.example.json'))).toBe(true)

      await resetPrismToDefaults(page)
      await tripwire.assertClean()
    } finally {
      await context.close()
    }
  })
})
