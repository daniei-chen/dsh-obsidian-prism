import { execFile } from 'node:child_process'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { promisify } from 'node:util'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { launchPrismBrowser, openPrismPage, type Browser, type Page } from '../helpers/browser.ts'
import {
  assertNoOverlap,
  assertWcagAA,
  auditZeroCrabDom,
  auditZeroCrabStatic,
  checkLayoutIntegrity,
  parseCssColor,
  readCssVars,
  readPrismRootState,
} from '../helpers/dom-inspect.ts'
import { REPO_ROOT, startDshProcess } from '../helpers/dsh-process.ts'
import {
  assertAppReady,
  assertNoCredentialBlocker,
  connectWorkspace,
  sendPrompt,
  waitForSettledReply,
} from '../helpers/onboarding.ts'
import {
  closeSettingsModal,
  openPrismControlCenter,
  selectPrismTab,
  setHostAppearanceTheme,
  setPrismOption,
  setPrismToggle,
} from '../helpers/prism-ui.ts'
import { artifactsRunDir, capturePrismScreenshot, resetArtifactsRunDir } from '../helpers/screenshot.ts'
import { attachTripwire } from '../helpers/tripwire.ts'

const execFileAsync = promisify(execFile)

async function runCmd(
  command: string,
  args: readonly string[],
  options: { readonly env?: NodeJS.ProcessEnv; readonly shell?: boolean } = {},
): Promise<{ readonly exitCode: number; readonly output: string }> {
  try {
    const res = await execFileAsync(command, [...args], {
      cwd: REPO_ROOT,
      env: options.env ?? process.env,
      shell: options.shell ?? false,
      encoding: 'utf8',
      maxBuffer: 25 * 1024 * 1024,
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

async function runPnpm(args: readonly string[]): Promise<{ readonly exitCode: number; readonly output: string }> {
  const pnpmCmd = process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm'
  return await runCmd(pnpmCmd, args, { shell: process.platform === 'win32' })
}

function expectHexEqual(actualCss: string, expectedHex: string): void {
  const actual = parseCssColor(actualCss)
  const expected = parseCssColor(expectedHex)
  expect(actual).not.toBeNull()
  expect(expected).not.toBeNull()
  expect(actual!.r).toBe(expected!.r)
  expect(actual!.g).toBe(expected!.g)
  expect(actual!.b).toBe(expected!.b)
}

async function assertTabsDisjoint(page: Page): Promise<void> {
  const overlap = await page.evaluate(() => {
    const tabs = Array.from(document.querySelectorAll('[data-settings-panel] [role="tab"]'))
    const rects = tabs
      .map((el) => {
        const cs = getComputedStyle(el)
        if (cs.display === 'none' || cs.visibility === 'hidden') return null
        const r = el.getBoundingClientRect()
        if (r.width === 0 || r.height === 0) return null
        return { label: (el.textContent ?? '').trim(), left: r.left, top: r.top, right: r.right, bottom: r.bottom }
      })
      .filter((r): r is NonNullable<typeof r> => r !== null)

    for (let i = 0; i < rects.length; i++) {
      for (let j = i + 1; j < rects.length; j++) {
        const a = rects[i]!
        const b = rects[j]!
        const intersects = !(a.right <= b.left + 1 || b.right <= a.left + 1 || a.bottom <= b.top + 1 || b.bottom <= a.top + 1)
        if (intersects) {
          return { a, b }
        }
      }
    }
    return null
  })
  expect(overlap, `Overlapping Control Center tabs: ${JSON.stringify(overlap)}`).toBeNull()
}

describe('Prism Tier 4 Real-World End-to-End Scenarios (T4-01..T4-07)', () => {
  let browser: Browser

  beforeAll(async () => {
    browser = await launchPrismBrowser()
  }, 120_000)

  afterAll(async () => {
    await browser?.close()
  }, 60_000)

  it('T4-01: Keyless First-Run Boot -> Studio Home -> Deepy Whale Interaction -> Multi-Turn Mock Conversation', async () => {
    const proc = await startDshProcess({
      useMock: true,
      seedCredentials: false,
      seedWelcomeNotice: true,
      themePreference: 'dark',
      sequence: ['interactive'],
      repeatLast: true,
    })
    const { context, page } = await openPrismPage(browser, { viewport: { width: 1440, height: 900 } })
    const tripwire = attachTripwire(page)
    try {
      await page.goto(proc.baseUrl, { waitUntil: 'load' })
      await assertAppReady(page)
      await assertNoCredentialBlocker(page)

      // Studio Home + Whale mark + Matrix Ripple + Deepy above composer
      await page.locator('.ag-cs-home-panel').waitFor({ state: 'visible', timeout: 10_000 })
      const brandSvgs = await page.locator('[data-sidebar-header] svg, [data-hero-shell] svg').count()
      expect(brandSvgs).toBeGreaterThanOrEqual(2)

      const rippleCanvas = page.locator('.ag-cs-ripple-canvas').first()
      await rippleCanvas.waitFor({ state: 'attached', timeout: 10_000 })
      const rBox = (await rippleCanvas.boundingBox())!
      const snapBefore = await rippleCanvas.evaluate(el => (el as HTMLCanvasElement).toDataURL())
      await page.mouse.click(rBox.x + rBox.width * 0.2, rBox.y + rBox.height * 0.2)
      await page.waitForTimeout(200)
      expect(await rippleCanvas.evaluate(el => (el as HTMLCanvasElement).toDataURL())).not.toBe(snapBefore)

      const stage = page.locator('.ag-cs-mascot-stage')
      await stage.waitFor({ state: 'visible', timeout: 10_000 })
      await assertNoOverlap(page, '.ag-cs-mascot-stage', '[data-composer-root] textarea')

      // Pet Deepy -> spout/happy, then drag horizontally
      const actor = page.locator('.ag-cs-mascot-stage canvas, .ag-cs-mascot-stage .ag-v2-mascot-actor, .ag-cs-mascot-stage [data-mascot-actor]').first()
      const aBox = (await actor.boundingBox())!
      await page.mouse.click(aBox.x + aBox.width / 2, aBox.y + aBox.height / 2)
      await page.waitForTimeout(180)
      await page.mouse.move(aBox.x + aBox.width / 2, aBox.y + aBox.height / 2)
      await page.mouse.down()
      await page.mouse.move(aBox.x + aBox.width / 2 + 100, aBox.y + aBox.height / 2, { steps: 10 })
      await page.mouse.up()
      expect((await actor.boundingBox())!.x).toBeGreaterThan(aBox.x + 30)

      // Multi-turn mock SSE conversation + simulated tool call
      await connectWorkspace(page, proc.workspaceCwd)
      await sendPrompt(page, 'Showcase markdown, tables, alerts, and long TypeScript code')
      await waitForSettledReply(page, 45_000)

      const sessionsTree = page.locator('[role="tree"][aria-label="Sessions"]')
      await expect
        .poll(async () => (await sessionsTree.innerText()).trim().length, { timeout: 10_000 })
        .toBeGreaterThan(0)
      expect(await page.locator('[data-assistant-markdown] table').count()).toBeGreaterThanOrEqual(1)
      expect(await page.locator('[data-assistant-markdown] .markdown-alert').count()).toBeGreaterThanOrEqual(1)

      await sendPrompt(page, 'List workspace files using glob')
      await waitForSettledReply(page, 45_000)
      expect((await auditZeroCrabDom(page)).violations).toEqual([])
      await tripwire.assertClean()
    } finally {
      await context.close()
      await proc.stop()
    }
  })

  it('T4-02: Power-User Coding Session — Code Fold, Outline Alt+Up/Down, /btw, Diff, Omni, 3D Picker & Vial', async () => {
    const proc = await startDshProcess({
      useMock: true,
      themePreference: 'dark',
      sequence: ['interactive'],
      repeatLast: true,
    })
    const { context, page } = await openPrismPage(browser, { viewport: { width: 1440, height: 900 } })
    const tripwire = attachTripwire(page)
    try {
      await page.goto(proc.baseUrl, { waitUntil: 'load' })
      await assertAppReady(page)
      await connectWorkspace(page, proc.workspaceCwd)

      await sendPrompt(page, 'Showcase markdown, tables, alerts, and long TypeScript code')
      await waitForSettledReply(page, 45_000)
      await sendPrompt(page, 'List workspace files using glob')
      await waitForSettledReply(page, 45_000)
      await sendPrompt(page, 'Explain prism optics second turn')
      await waitForSettledReply(page, 45_000)
      await sendPrompt(page, 'Showcase markdown, tables, alerts, and long TypeScript code')
      const lastReply = await waitForSettledReply(page, 45_000)

      // 1. Fold & Expand >=48-line code block
      const foldBtn = page.locator('.md-code-block .ag-cs-code-fold-btn').first()
      await foldBtn.waitFor({ state: 'visible', timeout: 10_000 })
      const block = foldBtn.locator('xpath=ancestor::*[contains(@class, "md-code-block")]').first()
      const expandedH = (await block.boundingBox())!.height
      await foldBtn.click()
      const expandBtn = block.getByRole('button', { name: /^(Expand|展开)\b/i }).first()
      await expandBtn.waitFor({ state: 'visible', timeout: 5_000 })
      expect((await block.boundingBox())!.height).toBeLessThan(expandedH)
      await expandBtn.click()

      // 2. Outline filter + Alt+ArrowUp/Down + Wheel interrupt on Scroll-to-Bottom
      await page.locator('[data-prism-outline-trigger], .ag-cs-nav-outline-trigger').first().click()
      const pop = page.locator('.ag-cs-nav-outline-popover')
      await pop.waitFor({ state: 'visible', timeout: 5_000 })
      await pop.locator('input').first().fill('Showcase')
      await page.keyboard.press('Alt+ArrowUp')
      await page.keyboard.press('Alt+ArrowDown')
      await page.keyboard.press('Escape')

      await page.locator('[data-conversation-scroll]').evaluate((el) => {
        el.scrollTop = 0
      })
      const scrollBtn = page.locator('[data-scroll-to-bottom]')
      await scrollBtn.waitFor({ state: 'visible', timeout: 10_000 })
      await scrollBtn.click()
      await page.mouse.wheel(0, -150)
      await page.waitForTimeout(200)
      const atBottom = await page.locator('[data-conversation-scroll]').evaluate(
        el => el.scrollTop + el.clientHeight >= el.scrollHeight - 5,
      )
      expect(atBottom).toBe(false)

      // 3. Selection + Right-Click /btw + Shift+Right-Click native bypass
      const targetP = lastReply.locator('p').first()
      await targetP.scrollIntoViewIfNeeded()
      const rBox = (await targetP.boundingBox())!
      await targetP.evaluate((el) => {
        const range = document.createRange()
        range.selectNodeContents(el)
        const sel = window.getSelection()
        sel?.removeAllRanges()
        sel?.addRange(range)
      })
      const clickX = rBox.x + Math.min(25, rBox.width / 2)
      const clickY = rBox.y + Math.min(10, rBox.height / 2)
      await page.mouse.click(clickX, clickY, { button: 'right' })
      const ctxMenu = page.locator('.ag-cs-ctx-menu')
      await ctxMenu.waitFor({ state: 'visible', timeout: 5_000 })
      await ctxMenu.getByRole('menuitem', { name: /\/btw|side chat/i }).click()
      expect(await page.locator('[data-composer-root] textarea').first().inputValue()).toContain('/btw')
      await page.locator('[data-composer-root] textarea').first().fill('')

      await page.keyboard.down('Shift')
      try {
        await page.mouse.click(clickX, clickY, { button: 'right' })
      } finally {
        await page.keyboard.up('Shift')
      }
      await page.waitForTimeout(150)
      expect(await page.locator('.ag-cs-ctx-menu').count()).toBe(0)

      // 4. Inline Diff + Omni Viewer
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

      // 5. 3D Periodic Picker + Effort Slider
      const modelBtn = page.locator('[data-testid="model-selector-trigger"]').first()
      const mBox = (await modelBtn.boundingBox())!
      await page.mouse.move(mBox.x + mBox.width / 2, mBox.y + mBox.height / 2)
      await page.mouse.down()
      await page.waitForTimeout(480)
      await page.mouse.up()
      const picker = page.locator('#ag-prism-periodic-picker-root')
      await picker.waitFor({ state: 'visible', timeout: 10_000 })
      await picker.locator('[data-periodic-card] button').first().click()
      await picker.waitFor({ state: 'detached', timeout: 10_000 })

      await modelBtn.click()
      const slider = page.locator('.ces-track.ag-cs-orch-track').first()
      await slider.waitFor({ state: 'visible', timeout: 5_000 })
      const sBox = (await slider.boundingBox())!
      await page.mouse.click(sBox.x + sBox.width * 0.85, sBox.y + sBox.height / 2)
      await page.keyboard.press('Escape')

      // 6. Water Vial popover + pointer slosh
      await page.locator('#ag-prism-pulse-bar [data-card="context"]').click()
      const popover = page.locator('#context-card[data-ag-pulse-vial-mode]')
      await popover.waitFor({ state: 'visible', timeout: 5_000 })
      const vialCanvas = popover.locator('canvas').first()
      const sloshHeader = popover.locator('[data-ag-pulse-vial-rail] > div > div').first()
      const hBox = (await sloshHeader.boundingBox())!
      const beforeSlosh = await vialCanvas.evaluate(el => (el as HTMLCanvasElement).toDataURL())
      await page.mouse.move(hBox.x + 8, hBox.y + hBox.height / 2)
      await page.mouse.down()
      await page.mouse.move(hBox.x + hBox.width - 8, hBox.y + hBox.height / 2, { steps: 8 })
      await page.mouse.up()
      await page.waitForTimeout(120)
      expect(await vialCanvas.evaluate(el => (el as HTMLCanvasElement).toDataURL())).not.toBe(beforeSlosh)

      await tripwire.assertClean()
    } finally {
      await context.close()
      await proc.stop()
    }
  })

  it('T4-03: Complete Prism Customization, Thought Translation, Redacted Export/Import & Pre-Boot Reload', async () => {
    const proc = await startDshProcess({
      useMock: true,
      themePreference: 'dark',
      sequence: ['interactive'],
      repeatLast: true,
    })
    const { context, page } = await openPrismPage(browser, { viewport: { width: 1440, height: 900 } })
    const tripwire = attachTripwire(page)
    try {
      await page.goto(proc.baseUrl, { waitUntil: 'load' })
      await assertAppReady(page)

      // Footer quick switcher presence
      await page.locator('[data-prism-footer-popover-trigger]').first().waitFor({
        state: 'visible',
        timeout: 10_000,
      })

      // Cycle 4 core themes
      await setHostAppearanceTheme(page, 'dark')
      let panel = await openPrismControlCenter(page)
      await setPrismOption(panel, 'palette', 'obsidian', /Obsidian|黑曜/i)
      expectHexEqual((await readCssVars(page, ['--background']))['--background']!, '#0B0B0E')

      await setPrismOption(panel, 'palette', 'warm', /Alabaster Warm|Warm|暖岩|暖炭/i)
      expectHexEqual((await readCssVars(page, ['--background']))['--background']!, '#141413')
      await closeSettingsModal(page)

      await setHostAppearanceTheme(page, 'light')
      panel = await openPrismControlCenter(page)
      await setPrismOption(panel, 'palette', 'obsidian', /Obsidian|黑曜/i)
      await setPrismOption(panel, 'lightPreset', 'crystal', /Daylight Crystal|日光晶透|晴空晶莹/i)
      expectHexEqual((await readCssVars(page, ['--background']))['--background']!, '#F4F7FB')

      await setPrismOption(panel, 'lightPreset', 'alabaster', /Warm Alabaster|暖雪花石|暖雪|暖石膏/i)
      expectHexEqual((await readCssVars(page, ['--background']))['--background']!, '#F6F4EE')

      // Accents + mono whale grayscale
      for (const [acc, re] of [
        ['cobalt', /Cobalt|钴蓝/i],
        ['iris', /Iris|鸢尾/i],
        ['amber', /Amber|琥珀/i],
        ['mono', /Monochrome|单色|灰阶/i],
      ] as const) {
        await setPrismOption(panel, 'accentTone', acc, re)
        expect((await readPrismRootState(page)).accent).toBe(acc)
      }
      const monoFilter = await page.evaluate(() => {
        const svg = document.querySelector('[data-ag-prism-whale-emblem]')
        return svg !== null ? getComputedStyle(svg).filter : ''
      })
      expect(monoFilter).toContain('grayscale')

      // Set final customization profile (Dark Warm Charcoal + Cobalt + Soft + Fonts + Ligatures)
      await closeSettingsModal(page)
      await setHostAppearanceTheme(page, 'dark')
      panel = await openPrismControlCenter(page)
      await setPrismOption(panel, 'palette', 'warm', /Alabaster Warm|Warm|暖岩|暖炭/i)
      await setPrismOption(panel, 'accentTone', 'cobalt', /Cobalt|钴蓝/i)
      await setPrismOption(panel, 'cornerStyle', 'soft', /Soft|柔和/i)
      await selectPrismTab(panel, 'workspace', /Workspace|工作区/i)
      await setPrismOption(panel, 'chatFont', 'noto-sans', /Noto Sans/i)
      await setPrismOption(panel, 'codeFont', 'jetbrains', /JetBrains/i)
      await setPrismToggle(panel, 'codeLigatures', true, /Ligatures|连字/i)

      // Bilingual thought translation (English -> zh-CN) + API key redaction on export
      await selectPrismTab(panel, 'appearance', /Appearance|外观/i)
      await setPrismOption(panel, 'language', 'zh-CN', /简体中文|zh-CN/i)
      await selectPrismTab(panel, 'thought', /Thought|思维/i)
      await setPrismOption(panel, 'thoughtTranslate', 'machine', /Free Machine|Machine|免费机翻/i)
      await setPrismOption(panel, 'thoughtView', 'bilingual', /Bilingual|双语/i)
      await panel.locator('[data-prism-thought-apikey] input, input[type="password"]').first().fill('sk-redactme1234567890')

      await selectPrismTab(panel, 'config', /Config|About|配置|关于/i)
      const jsonArea = panel.locator('[data-prism-config-json], textarea').first()
      await panel.locator('[data-prism-export]').first().click()
      const exported = await jsonArea.inputValue()
      expect(exported).not.toContain('sk-redactme1234567890')

      await panel.locator('[data-prism-reset]').first().click()
      await expect.poll(async () => (await readPrismRootState(page)).palette).toBe('obsidian')

      await jsonArea.fill(exported)
      await panel.locator('[data-prism-import]').first().click()
      await expect.poll(async () => (await readPrismRootState(page)).palette).toBe('warm')
      await closeSettingsModal(page)

      // Verify translated thought block in mock chat
      await connectWorkspace(page, proc.workspaceCwd)
      await sendPrompt(page, 'Explain prism optics with code')
      await waitForSettledReply(page, 45_000)
      await page.locator('[data-variant="think"]').first().click()
      const translatedThought = page.locator('.ag-prism-thought-translated, [data-testid="prism-thought-translated"]').first()
      await translatedThought.waitFor({
        state: 'visible',
        timeout: 10_000,
      })
      expect(await translatedThought.innerText()).toContain('[译:zh-CN]')

      // Reload & assert pre-boot anti-flash + persisted imported config
      await page.reload({ waitUntil: 'domcontentloaded' })
      const preBg = parseCssColor(await page.evaluate(() => getComputedStyle(document.body).backgroundColor))
      expect(preBg).not.toBeNull()
      expect(preBg!.r).toBeLessThan(40)
      await assertAppReady(page)
      const finalState = await readPrismRootState(page)
      expect(finalState.palette).toBe('warm')
      expect(finalState.accent).toBe('cobalt')
      expect((await readCssVars(page, ['--ag-cs-r-lg']))['--ag-cs-r-lg']).toBe('14px')

      await tripwire.assertClean()
    } finally {
      await context.close()
      await proc.stop()
    }
  })

  it('T4-04: Multilingual (zh-CN/ja/en/tr), Host Localization WeakMap Restore, Chat Mode Beta & Wallpaper Security', async () => {
    const proc = await startDshProcess({
      useMock: true,
      themePreference: 'light',
      sequence: ['interactive'],
      repeatLast: true,
    })
    const { context, page } = await openPrismPage(browser, {
      viewport: { width: 1440, height: 900 },
      locale: 'en-US',
    })
    const tripwire = attachTripwire(page, { allowConsoleError: () => true })
    try {
      await page.goto(proc.baseUrl, { waitUntil: 'load' })
      await assertAppReady(page)
      const origNewSession = await page.locator('[data-sidebar-new-session]').innerText()

      // 1. Multilingual cycle
      const panel = await openPrismControlCenter(page)
      await setPrismOption(panel, 'language', 'zh-CN', /简体中文|zh-CN/i)
      expect(await panel.innerText()).toMatch(/外观|工作区/)
      await setPrismOption(panel, 'language', 'ja', /日本語|^ja$/i)
      expect(await panel.innerText()).toMatch(/[\u3040-\u30FF]/)
      await setPrismOption(panel, 'language', 'en', /^English$|^en$/i)
      expect(await panel.innerText()).not.toMatch(/[\u4E00-\u9FFF]/)
      await setPrismOption(panel, 'language', 'tr', /Türkçe|^tr$/i)
      expect(await panel.innerText()).not.toMatch(/[\u4E00-\u9FFF]/)
      await setPrismOption(panel, 'language', 'en', /^English$|^en$/i)

      // 2. Host Localization on -> off WeakMap restore
      await setPrismOption(panel, 'hostLocalization', 'on', /On\s*\(?zh-CN\)?|开启/i)
      expect(await page.locator('[data-sidebar-root]').innerText()).toMatch(/新会话|新建会话|设置/)
      await setPrismOption(panel, 'hostLocalization', 'off', /Native EN|关闭|原生英文/i)
      expect(await page.locator('[data-sidebar-new-session]').innerText()).toBe(origNewSession)

      // 3. Chat Mode Beta on -> Chat -> off
      await selectPrismTab(panel, 'beta', /Beta|实验/i)
      await setPrismToggle(panel, 'sidebarStudio', true, /Chat Mode|聊天模式/i)
      await closeSettingsModal(page)

      const switcher = page.locator('[data-testid="prism-studio-mode-dock"], .ag-prism-mode-dock').first()
      await switcher.waitFor({ state: 'visible', timeout: 5_000 })
      await switcher.getByRole('button', { name: /Chat|对话/i }).click()
      expect(await page.evaluate(() => document.documentElement.getAttribute('data-ag-prism-mode'))).toBe('chat')

      const panel2 = await openPrismControlCenter(page)
      await selectPrismTab(panel2, 'beta', /Beta|实验/i)
      await setPrismToggle(panel2, 'sidebarStudio', false, /Chat Mode|聊天模式/i)
      expect(await page.locator('[data-testid="prism-studio-mode-dock"], .ag-prism-mode-dock').count()).toBe(0)

      // 4. Wallpaper Security rejections & valid PNG ripple yield
      await setPrismToggle(panel2, 'wallpaperEnabled', true, /Wallpaper|壁纸/i)
      const wpInput = panel2.locator('input[placeholder*="Local Image"], input[placeholder*="本地图片"]').first()
      const applyBtn = panel2.locator('[data-prism-wallpaper-apply]')
      const badSvg = join(REPO_ROOT, 'tests', 'e2e-prism', 'fixtures', 'wallpaper', 'bad.svg')
      const sshKey = join(homedir(), '.ssh', 'id_rsa')
      for (const unsafePath of [badSvg, sshKey]) {
        await wpInput.fill(unsafePath)
        await applyBtn.click()
        await expect
          .poll(async () => await panel2.innerText(), { timeout: 5_000 })
          .toMatch(/invalid|unsupported|blocked|rejected|拒绝|不支持|无效|error/i)
      }

      const goodPng = join(REPO_ROOT, 'tests', 'e2e-prism', 'fixtures', 'wallpaper', 'sample-wallpaper.png')
      await wpInput.fill(goodPng)
      await applyBtn.click()
      await closeSettingsModal(page)
      await page.locator('#ag-prism-wallpaper-root, [data-testid="prism-wallpaper-root"]').first().waitFor({
        state: 'visible',
        timeout: 10_000,
      })
      expect(await page.locator('.ag-cs-ripple-canvas:visible').count()).toBe(0)
      expect(tripwire.pageErrors).toEqual([])
    } finally {
      await context.close()
      await proc.stop()
    }
  })

  it('T4-05: Accessibility, Scene Presets, Window Blur, Browser Hole & Mock 429 / Cancel Recovery', async () => {
    const proc = await startDshProcess({
      useMock: true,
      themePreference: 'dark',
      uiPrismSeed: { palette: 'warm' },
      sequence: ['rate_limit', 'interactive'],
      repeatLast: true,
    })
    const { context, page } = await openPrismPage(browser, {
      viewport: { width: 1440, height: 900 },
      reducedMotion: 'reduce',
    })
    const tripwire = attachTripwire(page, {
      allowHttpResponse: (_url, status) => status === 429,
      allowConsoleError: () => true,
    })
    try {
      await page.goto(proc.baseUrl, { waitUntil: 'load' })
      await assertAppReady(page)

      // 1. Reduced motion precedence
      const initialEffective = await page.evaluate(
        () =>
          document.documentElement.getAttribute('data-ag-cs-effective-motion') ??
          document.documentElement.getAttribute('data-ag-cs-motion'),
      )
      expect(initialEffective).not.toBe('ultra')

      const panel = await openPrismControlCenter(page)
      await setPrismToggle(panel, 'ignoreReducedMotion', true, /Ignore Reduced Motion|忽略减弱动态/i)
      await setPrismOption(panel, 'motionLevel', 'standard', /Standard|标准/i)
      expect(await page.evaluate(() => document.documentElement.getAttribute('data-ag-cs-motion'))).toBe('standard')
      await setPrismOption(panel, 'motionLevel', 'off', /^Off$|关闭/i)
      expect(await page.evaluate(() => document.documentElement.getAttribute('data-ag-cs-motion'))).toBe('off')

      // 2. Scene presets + performanceMode + win-blur
      await panel.getByRole('button', { name: /Full Visuals|完整光效/i }).click()
      await panel.getByRole('button', { name: /Deep Focus|专注编码/i }).click()
      await panel.getByRole('button', { name: /Silent Eco|静默省电/i }).click()
      await panel.getByRole('button', { name: /Full Visuals|完整光效/i }).click()
      await setPrismOption(panel, 'performanceMode', 'performance', /Performance|性能/i)
      await closeSettingsModal(page)

      await page.evaluate(() => {
        const win = window as unknown as { __origHasFocus?: () => boolean }
        win.__origHasFocus = document.hasFocus.bind(document)
        document.hasFocus = () => false
        window.dispatchEvent(new Event('blur'))
      })
      await expect.poll(async () => (await readPrismRootState(page)).winBlur, { timeout: 5_000 }).toBe('1')
      await page.evaluate(() => {
        const win = window as unknown as { __origHasFocus?: () => boolean }
        if (win.__origHasFocus !== undefined) {
          document.hasFocus = win.__origHasFocus
        }
        window.dispatchEvent(new Event('focus'))
      })

      // 3. Browser hole transparency
      await page.evaluate(() => { document.body.setAttribute('data-has-browser-hole', 'true') })
      expect((await readCssVars(page, ['--body-background']))['--body-background']).toBe('transparent')
      await page.evaluate(() => { document.body.removeAttribute('data-has-browser-hole') })

      // 4. Mock 429 rate_limit -> retry succeeds -> mid-stream cancel recovers
      await connectWorkspace(page, proc.workspaceCwd)
      await sendPrompt(page, 'Trigger initial rate limit error')
      await expect
        .poll(() => proc.mockServer?.requests.some(r => r.behavior === 'rate_limit') ?? false, { timeout: 15_000 })
        .toBe(true)
      await expect
        .poll(async () => await page.locator('[data-composer-stop="true"]').count(), { timeout: 15_000 })
        .toBe(0)
      expect(await page.locator('[data-composer-root] textarea').first().isEnabled()).toBe(true)

      await sendPrompt(page, 'Retry after rate limit')
      await waitForSettledReply(page, 45_000)

      await sendPrompt(page, 'Showcase markdown, tables, alerts, and long TypeScript code')
      const stopBtn = page.locator('[data-composer-stop="true"]')
      await stopBtn.waitFor({ state: 'visible', timeout: 15_000 })
      await stopBtn.click()
      await expect.poll(async () => await page.locator('[data-composer-stop="true"]').count(), { timeout: 10_000 }).toBe(0)
      expect(await page.locator('[data-composer-root] textarea').first().isEnabled()).toBe(true)
      expect(tripwire.pageErrors).toEqual([])
    } finally {
      await context.close()
      await proc.stop()
    }
  })

  it('T4-06: Anthropological Multi-Viewport Visual, Geometry & Contrast Audit (4 Themes x 3 Viewports)', async () => {
    const proc = await startDshProcess({
      useMock: true,
      themePreference: 'dark',
      sequence: ['interactive'],
      repeatLast: true,
    })

    const themes = [
      { id: 'obsidian-dark', host: 'dark', palette: 'obsidian', paletteRe: /Obsidian|黑曜/i, lightPreset: null, lightPresetRe: null },
      { id: 'warm-charcoal', host: 'dark', palette: 'warm', paletteRe: /Alabaster Warm|Warm|暖岩|暖炭/i, lightPreset: null, lightPresetRe: null },
      { id: 'daylight-crystal', host: 'light', palette: 'obsidian', paletteRe: /Obsidian|黑曜/i, lightPreset: 'crystal', lightPresetRe: /Daylight Crystal|日光晶透|晴空晶莹/i },
      { id: 'warm-alabaster', host: 'light', palette: 'warm', paletteRe: /Alabaster Warm|Warm|暖岩|暖炭/i, lightPreset: 'alabaster', lightPresetRe: /Warm Alabaster|暖雪花石|暖雪|暖石膏/i },
    ] as const

    const viewports = [
      { name: 'desktop-1440', width: 1440, height: 900 },
      { name: 'tablet-768', width: 768, height: 1024 },
      { name: 'mobile-390', width: 390, height: 844 },
    ] as const

    const runId = 't4-06-audit'
    resetArtifactsRunDir(runId)
    const { context, page } = await openPrismPage(browser, { viewport: { width: 1440, height: 900 } })
    const tripwire = attachTripwire(page)
    try {
      await page.goto(proc.baseUrl, { waitUntil: 'load' })
      await assertAppReady(page)

      for (const theme of themes) {
        await setHostAppearanceTheme(page, theme.host)
        const panel = await openPrismControlCenter(page)
        await setPrismOption(panel, 'palette', theme.palette, theme.paletteRe)
        if (theme.lightPreset !== null && theme.lightPresetRe !== null) {
          await setPrismOption(panel, 'lightPreset', theme.lightPreset, theme.lightPresetRe)
        }
        await closeSettingsModal(page)

        for (const vp of viewports) {
          await page.setViewportSize({ width: vp.width, height: vp.height })
          await page.goto(proc.baseUrl, { waitUntil: 'load' })
          await assertAppReady(page)
          await page.locator('[data-sidebar-new-session]').first().click()
          await page.locator('.ag-cs-home-panel').waitFor({ state: 'visible', timeout: 10_000 })
          await page.waitForTimeout(150)

          // (a) Home Studio + Deepy + Matrix Ripple
          await checkLayoutIntegrity(page)
          await assertNoOverlap(page, '.ag-cs-mascot-stage', '[data-composer-root] textarea')
          await assertWcagAA(page, '--foreground', '--background', 4.5)
          await assertWcagAA(page, '--foreground', '--card', 4.5)
          expect((await auditZeroCrabDom(page)).violations).toEqual([])
          await capturePrismScreenshot(page, `${theme.id}-${vp.name}-home-studio`, { runId, theme: theme.id })

          // (b) Active Conversation (rich markdown + Water Vial + Deepy)
          await connectWorkspace(page, proc.workspaceCwd)
          await sendPrompt(page, 'Showcase markdown, tables, alerts, and long TypeScript code')
          await waitForSettledReply(page, 45_000)
          const pulseBar = page.locator('#ag-prism-pulse-bar')
          await pulseBar.waitFor({ state: 'visible', timeout: 10_000 })
          await pulseBar.locator('[data-card="context"]').click()
          await page.locator('#context-card[data-ag-pulse-vial-mode]').first().waitFor({
            state: 'visible',
            timeout: 5_000,
          })
          await checkLayoutIntegrity(page)
          await assertNoOverlap(page, '.ag-cs-mascot-stage', '[data-composer-root] textarea')
          await assertNoOverlap(page, '#context-card[data-ag-pulse-vial-mode]', '[data-composer-submit]')
          expect((await auditZeroCrabDom(page)).violations).toEqual([])
          await capturePrismScreenshot(page, `${theme.id}-${vp.name}-active-conv`, { runId, theme: theme.id })
          await page.keyboard.press('Escape')

          // (c) Prism Control Center
          await openPrismControlCenter(page)
          await assertTabsDisjoint(page)
          await checkLayoutIntegrity(page)
          expect((await auditZeroCrabDom(page)).violations).toEqual([])
          await capturePrismScreenshot(page, `${theme.id}-${vp.name}-control-center`, { runId, theme: theme.id })
          await closeSettingsModal(page)
        }
      }

      const indexPath = join(artifactsRunDir(runId), 'index.json')
      expect(existsSync(indexPath)).toBe(true)
      const manifest = JSON.parse(readFileSync(indexPath, 'utf8')) as Array<{ name: string; path: string }>
      expect(manifest.length).toBeGreaterThanOrEqual(themes.length * viewports.length * 3)
      for (const entry of manifest) {
        expect(existsSync(entry.path)).toBe(true)
        expect(statSync(entry.path).size).toBeGreaterThan(0)
      }

      await tripwire.assertClean()
    } finally {
      await context.close()
      await proc.stop()
    }
  }, 300_000)

  it('T4-07: OSS Packaging, Build/Typecheck/Lint/Purity/License Gates, Zero-Crab & No-Publish Audit', async () => {
    const uiPrismDir = join(REPO_ROOT, 'packages', 'client', 'ui-prism')

    // 1. Required OSS files & sanitized config.example.json
    for (const file of [
      'LICENSE',
      'NOTICE',
      'THIRD_PARTY_NOTICES.md',
      'README.md',
      'README.zh-CN.md',
      'CHANGELOG.md',
      'CONTRIBUTING.md',
      'SECURITY.md',
      'config.example.json',
    ]) {
      const fullPath = join(uiPrismDir, file)
      expect(existsSync(fullPath), `Missing OSS file: ${fullPath}`).toBe(true)
      expect(readFileSync(fullPath, 'utf8').trim().length).toBeGreaterThan(0)
    }
    const exampleCfg = JSON.parse(readFileSync(join(uiPrismDir, 'config.example.json'), 'utf8')) as Record<string, unknown>
    expect(exampleCfg.mascot).toBe('whale')

    // 2. Repo-wide static Zero-Crab audit across ui-prism and built web dist
    expect(auditZeroCrabStatic([uiPrismDir, join(REPO_ROOT, 'apps', 'web', 'dist')])).toEqual([])

    // 3. No-Publish hygiene (R3): zero external remotes & release:publish refuses without DSH_ALLOW_EXTERNAL_PUBLISH=1
    const remotes = await runCmd('git', ['remote', '-v'])
    expect(remotes.exitCode).toBe(0)
    expect(remotes.output.trim()).toBe('')

    const cleanEnv: NodeJS.ProcessEnv = { ...process.env }
    delete cleanEnv.DSH_ALLOW_EXTERNAL_PUBLISH
    const tsxLoaderUrl = pathToFileURL(join(REPO_ROOT, 'node_modules', 'tsx', 'dist', 'loader.mjs')).href
    const pubDry = await runCmd(
      process.execPath,
      ['--import', tsxLoaderUrl, join(REPO_ROOT, 'scripts', 'release', 'publish.ts'), '--family', 'dsh', '--from', '.'],
      { env: cleanEnv },
    )
    expect(pubDry.exitCode).not.toBe(0)
    expect(pubDry.output).toMatch(/R3 no-publish policy/i)

    // 4. Build, Typecheck, Lint, Client Bundle Purity & Package Licenses gates
    for (const script of ['build', 'typecheck', 'lint', 'verify-dsh-package-licenses'] as const) {
      const res = await runPnpm(['run', script])
      expect(res.exitCode, `${script} failed:\n${res.output}`).toBe(0)
    }

    const vitestBin = join(REPO_ROOT, 'node_modules', 'vitest', 'vitest.mjs')
    const purity = await runCmd(process.execPath, [vitestBin, 'run', 'scripts/client-bundle-purity.spec.ts'])
    expect(purity.exitCode, purity.output).toBe(0)
  }, 300_000)
})
