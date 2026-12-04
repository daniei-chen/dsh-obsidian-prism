/** Compare native regions before and after the persisted Prism switch. */
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { launchPrismBrowser, openPrismPage, type Page } from '../../../tests/e2e-prism/helpers/browser.ts'
import { REPO_ROOT, startDshProcess } from '../../../tests/e2e-prism/helpers/dsh-process.ts'
import { connectWorkspace } from '../../../tests/e2e-prism/helpers/onboarding.ts'
import { compareOrRefreshGolden, webSnapshotMode } from './scaffold.ts'

const regions = ['[data-app-frame]', '[data-sidebar-col]', '[data-conversation-scroll]', '[data-composer-seat]']
const captureDir = join(REPO_ROOT, '.artifacts', 'prism-native-layout')
const composerSelector = '[data-composer-root] textarea'
const nativeStops = {
  permission: '[data-permission-trigger]',
  model: '[data-testid="model-selector-trigger"]',
  send: '[data-composer-submit]',
}

async function composerTabOrder(page: Page) {
  await page.locator(composerSelector).focus()
  const order: string[] = []
  for (let index = 0; index < 12; index += 1) {
    await page.keyboard.press('Tab')
    const control = await page.evaluate((stops) => {
      const active = document.activeElement
      return Object.entries(stops).find(([, selector]) => active?.matches(selector))?.[0]
    }, nativeStops)
    if (control !== undefined) order.push(control)
    if (control === 'send') break
  }
  return order
}

async function transcriptText(answer: ReturnType<Page['locator']>) {
  return answer.evaluate((element) => {
    const content = element.cloneNode(true) as HTMLElement
    for (const control of content.querySelectorAll('button')) control.remove()
    return content.textContent
  })
}

async function transcriptCodeMetrics(answer: ReturnType<Page['locator']>) {
  return answer.locator('pre').evaluateAll(blocks => blocks.map((block) => {
    const style = getComputedStyle(block)
    return { height: block.getBoundingClientRect().height, font: style.fontFamily, tabSize: style.tabSize }
  }))
}

async function transcriptScroll(page: Page) {
  return page.locator('[data-conversation-scroll]').evaluate(el => Math.round(el.scrollTop))
}

async function regionBoxes(page: Page) {
  return Promise.all(regions.map(selector => page.locator(selector).evaluate((element) => {
    const { x, y, width, height } = element.getBoundingClientRect()
    return [x, y, width, height].map(value => Math.round(value))
  })))
}

async function disablePrism(page: Page) {
  await page.locator('[data-settings-trigger]').click()
  await page.locator('[data-settings-nav-item="general"]').click()
  const toggle = page.locator('[data-prism-toggle]')
  expect(await toggle.getAttribute('aria-pressed')).toBe('true')
  await toggle.click()
  await expect.poll(() => toggle.getAttribute('aria-pressed')).toBe('false')
  await page.keyboard.press('Escape')
  await page.locator('[data-settings-panel]').waitFor({ state: 'detached' })
  await page.locator('html[data-ag-cs-style]').waitFor({ state: 'detached' })
}

it.each([
  { locale: 'en-US', theme: 'dark' as const, viewport: { width: 1440, height: 900 }, draft: 'Native draft stays in place' },
  { locale: 'zh-CN', theme: 'light' as const, viewport: { width: 390, height: 844 }, draft: '切换主题后保留原生草稿' },
])('preserves native regions and the current draft at $locale $theme', async ({ locale, theme, viewport, draft }) => {
  const host = await startDshProcess({
    useMock: true, useMockGtxProxy: false, themePreference: theme,
    uiPrismSeed: { enabled: true, homeLayout: 'classic', composerRestyle: false, hostLocalization: 'off' },
  })
  try {
    const browser = await launchPrismBrowser()
    try {
      const { page } = await openPrismPage(browser, { locale, viewport, reducedMotion: 'reduce' })
      await page.goto(host.baseUrl)
      await connectWorkspace(page, host.workspaceCwd)
      const composer = page.locator('[data-composer-root] textarea')
      const original = await composer.elementHandle()
      await composer.fill(draft)
      await page.locator('html[data-ag-cs-style]').waitFor()
      const enabled = await regionBoxes(page)
      mkdirSync(captureDir, { recursive: true })
      await page.screenshot({ path: join(captureDir, `${locale}-${theme}-on.png`) })

      await disablePrism(page)
      await page.screenshot({ path: join(captureDir, `${locale}-${theme}-off.png`) })
      expect(await composer.inputValue()).toBe(draft)
      expect(await composer.evaluate((current, previous) => current === previous, original)).toBe(true)
      expect(await regionBoxes(page)).toEqual(enabled)
    } finally {
      await browser.close()
    }
  } finally {
    await host.stop()
  }
})

it.each([
  { locale: 'en-US', theme: 'dark' as const, viewport: { width: 1440, height: 900 }, draft: 'Keep this draft in the active conversation' },
  { locale: 'zh-CN', theme: 'light' as const, viewport: { width: 390, height: 844 }, draft: '在当前会话中保留这条草稿' },
])('preserves the active conversation and native Tab order at $locale $theme', async ({ locale, theme, viewport, draft }) => {
  const host = await startDshProcess({
    useMock: true, useMockGtxProxy: false, themePreference: theme, chunkDelayMs: 0,
    uiPrismSeed: { enabled: true, homeLayout: 'classic', composerRestyle: false, hostLocalization: 'off' },
  })
  try {
    const browser = await launchPrismBrowser()
    try {
      const { page } = await openPrismPage(browser, { locale, viewport, reducedMotion: 'reduce' })
      await page.goto(host.baseUrl)
      await connectWorkspace(page, host.workspaceCwd)
      const composer = page.locator(composerSelector)
      await composer.fill('Showcase markdown, tables, alerts, and long TypeScript code')
      await composer.press('Enter')
      const answer = page.locator('[data-assistant-markdown]').last()
      await expect.poll(() => answer.innerText(), { timeout: 30_000 }).toContain('pnpm run dev:mock')
      await page.locator('[data-composer-stop]').waitFor({ state: 'detached' })
      await page.locator('html[data-ag-cs-style]').waitFor()
      await composer.fill(draft)
      const original = await composer.elementHandle()
      const transcript = await transcriptText(answer)
      const codeMetrics = await transcriptCodeMetrics(answer)
      expect(codeMetrics.length).toBeGreaterThan(0)
      const before = { boxes: await regionBoxes(page), order: await composerTabOrder(page) }
      expect(before.order).toEqual(['permission', 'model', 'send'])
      await composer.focus()
      const scrollToBottom = page.locator('[data-scroll-to-bottom]')
      const scrollport = page.locator('[data-conversation-scroll]')
      await scrollport.hover({ position: { x: 80, y: 100 } })
      await page.mouse.wheel(0, -360)
      await scrollToBottom.waitFor()
      const readingPosition = await transcriptScroll(page)
      expect(readingPosition).toBeGreaterThan(0)
      mkdirSync(captureDir, { recursive: true })
      await page.screenshot({ path: join(captureDir, `${locale}-${theme}-conversation-on.png`) })

      await disablePrism(page)
      await expect.poll(() => regionBoxes(page)).toEqual(before.boxes)
      await expect.poll(() => transcriptScroll(page)).toBe(readingPosition)
      expect(await composer.inputValue()).toBe(draft)
      expect(await composer.evaluate((current, previous) => current === previous, original)).toBe(true)
      expect(await transcriptText(answer)).toBe(transcript)
      await expect.poll(() => transcriptCodeMetrics(answer)).toEqual(codeMetrics)
      await page.getByTestId('model-selector-trigger').waitFor()
      const order = await composerTabOrder(page)
      expect(order).toEqual(before.order)
      await composer.focus()
      await page.screenshot({ path: join(captureDir, `${locale}-${theme}-conversation-off.png`) })

      const path = join(REPO_ROOT, 'apps/web/tests/snapshots/prism-native-layout', `${locale}-conversation.expected.json`)
      const snapshot = { draft, nativeTabOrder: order, transcriptRetained: true }
      await compareOrRefreshGolden(path, JSON.stringify(snapshot, null, 2), webSnapshotMode())
    } finally {
      await browser.close()
    }
  } finally {
    await host.stop()
  }
})
